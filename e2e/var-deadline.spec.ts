import { expect, test } from "@playwright/test";
import { buildFactSheet } from "../src/lib/analyst/factSheet";
import { loadMatch, runAsk, runPreview } from "../src/lib/analyst/analyst";
import { getClient, type LlmClient, type LlmResult } from "../src/lib/analyst/llm";
import {
  MIN_LLM_MS, OUT_OF_TIME, ROUTE_BUDGET_MS, roomForCall, startDeadline, timeLeft, withinDeadline,
} from "../src/lib/analyst/deadline";
import { cacheClear, cacheKey, inflightRun } from "../src/lib/analyst/cache";
import { runIdOf } from "../src/lib/analyst/analyst";
import { resetLimits } from "../src/lib/analyst/limits";
import previewHandler, { config as previewConfig } from "../src/pages/api/analyst/preview";
import { config as askConfig } from "../src/pages/api/analyst/ask";
import { demoPayload, EPL_EVENT } from "./analyst-fixtures";

/* ONE CLOCK FOR ONE VAR REQUEST (website review S8, 2026-12-21). The match
   read, the rung read and both LLM calls share one deadline under the
   function's 60 s; past it VAR says so instead of being killed.

   Hermetic: module-level, no page; `fetch` is replaced in every test, the
   clients are scripted, and nothing waits on a real timeout of seconds. */

const demo = buildFactSheet("epl", EPL_EVENT, demoPayload("arsenal-everton"));
const BAD = JSON.stringify({ headline: "Arsenal win 88% of the time.", why: [], risks: [], market_view: "", confidence: "low" });
const timeout = () => Object.assign(new Error("The operation was aborted due to timeout"), { name: "TimeoutError" });

/** A client that answers from a script and records the time it was given. */
function scripted(...steps: (string | Error)[]) {
  const given: (number | undefined)[] = [];
  const client: LlmClient = {
    name: "scripted",
    async complete(_s, _m, _t, timeoutMs): Promise<LlmResult> {
      const s = steps[given.length];
      given.push(timeoutMs);
      if (s instanceof Error) throw s;
      return { text: s, provider: "scripted", model: "scripted" };
    },
  };
  return { client, given };
}

const realFetch = globalThis.fetch;
let fetched: string[] = [];
test.beforeEach(() => {
  fetched = [];
  globalThis.fetch = (async (u: string | URL | Request) => { fetched.push(String(u)); throw new TypeError("fetch failed"); }) as typeof fetch;
});
test.afterEach(() => { globalThis.fetch = realFetch; });

test("the clock ends inside the function's own limit", () => {
  for (const c of [previewConfig, askConfig]) {
    expect(ROUTE_BUDGET_MS).toBeLessThan(c.maxDuration * 1000);
    expect(c.maxDuration * 1000 - ROUTE_BUDGET_MS).toBeGreaterThanOrEqual(3_000);
  }
  expect(startDeadline(1_000)).toBe(1_000 + ROUTE_BUDGET_MS);
  expect(timeLeft(500, 1_000)).toBe(0);
  expect(timeLeft(undefined)).toBe(Infinity);
});

test("a retry needs as long as the first call took, and never less than the floor", () => {
  expect(roomForCall(20_000, 0, 0)).toBe(true);
  expect(roomForCall(20_000, 25_000, 0)).toBe(false);
  expect(roomForCall(MIN_LLM_MS - 1, 0, 0)).toBe(false);
  expect(roomForCall(undefined, 99_999)).toBe(true);
});

test("out of time before the first call: a clear refusal, no call and no charge", async () => {
  let charged = 0;
  const opts = { charge: () => { charged += 1; return true; }, deadlineAt: Date.now() + 1_000 };
  const p = scripted(BAD), a = scripted("x");
  const preview = await runPreview(demo, p.client, opts);
  const ask = await runAsk(demo, "draw?", a.client, opts);
  expect([preview.ok, preview.fallbackReason]).toEqual([false, OUT_OF_TIME]);
  expect([ask.ok, ask.fallbackReason]).toEqual([false, OUT_OF_TIME]);
  expect(p.given.length + a.given.length + charged).toBe(0);
});

test("the first call is given what is left, not its own 55 s", async () => {
  const { client, given } = scripted("{{F1}}. Confidence: low");
  await runAsk(demo, "?", client, { deadlineAt: Date.now() + 12_000 });
  expect(given[0]).toBeGreaterThan(11_000);
  expect(given[0]).toBeLessThanOrEqual(12_000);
});

test("no room for the retry: the first reply is shown, stripped and flagged", async () => {
  const now = Date.now;
  let t = 1_000_000;
  Date.now = () => t;
  try {
    // the first call takes 30 of the 50 s, so a second one would not fit
    const slow = (text: string) => {
      const s = scripted(text, text);
      const client: LlmClient = { name: "slow", complete: async (...a) => { const r = await s.client.complete(...a); t += 30_000; return r; } };
      return { client, given: s.given };
    };
    const p = slow(BAD);
    const preview = await runPreview(demo, p.client, { deadlineAt: t + 50_000 });
    expect(p.given).toHaveLength(1);
    expect(preview.ok).toBe(true);
    expect(preview.preview!.headline.flagged).toBe(1);
    const a = slow("Arsenal win 88% of the time.");
    const ask = await runAsk(demo, "?", a.client, { deadlineAt: t + 50_000 });
    expect(a.given).toHaveLength(1);
    expect([ask.ok, ask.answer!.flagged]).toEqual([true, 1]);
  } finally { Date.now = now; }
});

test("a call that runs out of time: the first reply when there is one, else the refusal", async () => {
  const opts = { deadlineAt: Date.now() + 50_000 };
  expect(await runPreview(demo, scripted(timeout()).client, opts)).toMatchObject({ ok: false, fallbackReason: OUT_OF_TIME });
  const p = await runPreview(demo, scripted(BAD, timeout()).client, opts);
  expect([p.ok, p.preview!.headline.flagged]).toEqual([true, 1]);
  const a = await runAsk(demo, "?", scripted("88%", timeout()).client, opts);
  expect([a.ok, a.answer!.flagged]).toEqual([true, 1]);
  // any other failure still names itself
  expect((await runAsk(demo, "?", scripted(new Error("Claude API 529")).client, opts)).fallbackReason).toContain("Claude API 529");
});

test("the real adapter stops at the time it is given", async () => {
  process.env.LLM_PROVIDER = "claude";
  process.env.ANTHROPIC_API_KEY = "test-key-not-real";
  try {
    // a stand-in for a model that never answers: it ends only on abort
    globalThis.fetch = ((_u: unknown, init?: RequestInit) => new Promise((_r, reject) => {
      init!.signal!.addEventListener("abort", () => reject(init!.signal!.reason));
    })) as typeof fetch;
    const keep = setTimeout(() => {}, 10_000);   // AbortSignal.timeout alone does not hold node open
    await expect(getClient().complete("s", [], 10, 40)).rejects.toMatchObject({ name: "TimeoutError" });
    clearTimeout(keep);
  } finally { delete process.env.LLM_PROVIDER; delete process.env.ANTHROPIC_API_KEY; }
});

test("with no time left the backend is not read, and the refusal is a 504", async () => {
  await expect(loadMatch("epl", EPL_EVENT, undefined, Date.now() - 1)).rejects.toMatchObject({ status: 504, message: OUT_OF_TIME });
  expect(fetched).toEqual([]);
});

test("waiting on another visitor's preview stops at this request's deadline", async () => {
  expect(await withinDeadline(Promise.resolve("done"), Date.now() + 1_000)).toBe("done");
  expect(await withinDeadline(new Promise(() => {}), Date.now() + 30)).toBeNull();

  // through the route: a clock already past its budget, a run that never ends
  process.env.ANALYST_ENABLED = "true";
  resetLimits(); cacheClear();
  const d = demoPayload("arsenal-everton");
  void inflightRun(cacheKey(`demo-${d._demo.league}`, String(d._demo.event_id), runIdOf(d)), () => new Promise(() => {}));
  const now = Date.now;
  let first = true;
  Date.now = () => { if (first) { first = false; return now() - ROUTE_BUDGET_MS; } return now(); };
  try {
    const out: { body?: { ok: boolean; fallbackReason: string; sheet: unknown }; code?: number } = {};
    const res = { setHeader() {}, status(c: number) { out.code = c; return res; }, json(b: never) { out.body = b; return res; } };
    await previewHandler({ method: "GET", query: { demo: "arsenal-everton" }, headers: {}, socket: {} } as never, res as never);
    expect(out.code).toBe(200);
    expect(out.body).toMatchObject({ ok: false, fallbackReason: OUT_OF_TIME });
    expect(out.body!.sheet).toBeTruthy();
  } finally { Date.now = now; delete process.env.ANALYST_ENABLED; cacheClear(); }
});
