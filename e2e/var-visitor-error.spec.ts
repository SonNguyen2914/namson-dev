import { expect, test } from "@playwright/test";
import askHandler from "../src/pages/api/analyst/ask";
import previewHandler from "../src/pages/api/analyst/preview";
import { LLM_REASONS } from "../src/lib/analyst/llm";
import { cacheClear } from "../src/lib/analyst/cache";
import { errorStats, resetErrors } from "../src/lib/analyst/health";
import { resetLimits } from "../src/lib/analyst/limits";

/* A REFUSED KEY IS THE OPERATOR'S NEWS (2026-12-20). The live site printed
   "Claude API 401: invalid x-api-key" to every visitor of the VAR page.
   The visitor reads one plain sentence; the health view keeps the reason.
   Hermetic: the routes are called as functions and `fetch` is replaced. */

const ENV = ["ANALYST_ENABLED", "LLM_PROVIDER", "ANTHROPIC_API_KEY"] as const;
const saved = ENV.map((k) => [k, process.env[k]] as const);
const realFetch = globalThis.fetch;
test.beforeEach(() => {
  process.env.ANALYST_ENABLED = "true";
  process.env.LLM_PROVIDER = "claude";
  process.env.ANTHROPIC_API_KEY = "not-a-key";
  resetErrors(); resetLimits(); cacheClear();
  globalThis.fetch = (async () => new Response(
    '{"error":{"message":"invalid x-api-key"}}', { status: 401 })) as typeof fetch;
});
test.afterEach(() => {
  globalThis.fetch = realFetch;
  for (const [k, v] of saved) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  resetErrors(); resetLimits(); cacheClear();
});

for (const [name, handler, req] of [
  ["preview", previewHandler, { method: "GET", query: { demo: "arsenal-everton" } }],
  ["ask", askHandler, { method: "POST", query: {}, body: { demo: "arsenal-everton", question: "Who wins?" } }],
] as const) {
  test(`${name}: a visitor never reads the provider's own error; the health view does`, async () => {
    let body: Record<string, unknown> = {};
    const res = { setHeader() {}, status() { return res; }, json(b: Record<string, unknown>) { body = b; return res; } };
    await handler({ headers: {}, socket: {}, ...req } as never, res as never);
    expect(body).toMatchObject({ ok: false, fallbackReason: LLM_REASONS.setup });
    expect(JSON.stringify(body)).not.toMatch(/x-api-key|Claude API/);
    expect(JSON.stringify(errorStats())).toContain("Claude API 401: invalid x-api-key");
  });
}
