import { expect, test } from "@playwright/test";
import statusHandler, { STATUS_CACHE_CONTROL } from "../src/pages/api/analyst/status";
import { noteError, resetErrors } from "../src/lib/analyst/health";
import { resetLimits, takeDailyCall } from "../src/lib/analyst/limits";

/* VAR'S INTERNALS ARE THE OPERATOR'S (website review S6, 2026-12-21).
   /api/analyst/status used to hand every visitor the LLM budget, the
   daily cap, the cache counters and the last error's text. Hermetic: the
   route is called as a function and `fetch` is replaced. */

type Out = { code: number; body: Record<string, unknown>; headers: Record<string, string> };
async function call(o: { view?: string; token?: string; method?: string } = {}): Promise<Out> {
  const out: Out = { code: 200, body: {}, headers: {} };
  const res = {
    setHeader(k: string, v: string) { out.headers[k.toLowerCase()] = v; },
    status(c: number) { out.code = c; return res; },
    json(b: Record<string, unknown>) { out.body = b; return res; },
  };
  await statusHandler({
    method: o.method ?? "GET", query: o.view ? { view: o.view } : {},
    headers: o.token ? { "x-admin-token": o.token } : {},
  } as never, res as never);
  return out;
}

const realFetch = globalThis.fetch;
let asked: { url: string; token: string | null }[] = [];
let backend: () => Response = () => new Response("{}", { status: 200 });
test.beforeEach(() => {
  process.env.ANALYST_ENABLED = "true";
  resetErrors(); resetLimits();
  noteError("preview", "the language model did not answer (Claude API 529)");
  takeDailyCall();
  asked = [];
  backend = () => new Response('{"secret":"trading figures"}', { status: 200 });
  globalThis.fetch = (async (u: string | URL | Request, init?: RequestInit) => {
    asked.push({ url: String(u), token: new Headers(init?.headers).get("x-admin-token") });
    return backend();
  }) as typeof fetch;
});
test.afterEach(() => {
  globalThis.fetch = realFetch;
  delete process.env.ANALYST_ENABLED;
  resetErrors(); resetLimits();
});

test("an anonymous read is the switch and the leagues, nothing else, and may sit at the edge for a minute", async () => {
  const r = await call();
  expect(r.code).toBe(200);
  expect(Object.keys(r.body).sort()).toEqual(["enabled", "leagues"]);
  expect(r.headers["cache-control"]).toBe(STATUS_CACHE_CONTROL);
  expect(STATUS_CACHE_CONTROL).toContain("s-maxage=60");
  expect(asked).toEqual([]);
  // a token on the shared address changes nothing: its body is everyone's
  expect(Object.keys((await call({ token: "t" })).body).sort()).toEqual(["enabled", "leagues"]);
  expect(asked).toEqual([]);
});

test("the counters without a token: refused, uncached, and the backend is not asked", async () => {
  const r = await call({ view: "health" });
  expect(r.code).toBe(401);
  expect(Object.keys(r.body)).toEqual(["error"]);
  expect(r.headers["cache-control"]).toBe("private, no-store");
  expect(asked).toEqual([]);
});

test("the counters with a token the backend does not accept, or cannot check: refused, uncached", async () => {
  for (const [status, code] of [[403, 403], [401, 403], [503, 502], [500, 502]]) {
    backend = () => new Response("{}", { status });
    const r = await call({ view: "health", token: "wrong" });
    expect(r.code, `backend ${status}`).toBe(code);
    expect(Object.keys(r.body)).toEqual(["error"]);
    expect(r.headers["cache-control"]).toBe("private, no-store");
  }
  backend = () => { throw new TypeError("fetch failed"); };
  expect((await call({ view: "health", token: "wrong" })).code).toBe(502);
});

test("the counters with an accepted token: budget, cache, errors, uncached, and no trading figure", async () => {
  const r = await call({ view: "health", token: "good" });
  expect(r.code).toBe(200);
  expect(r.body).toMatchObject({ enabled: true, budget: { calls: 1 }, cache: {}, errors: { total: 1, last: { kind: "preview" } } });
  expect(JSON.stringify(r.body)).not.toContain("trading figures");
  expect(r.headers["cache-control"]).toBe("private, no-store");
  expect(asked).toHaveLength(1);
  expect(asked[0].url).toMatch(/\/api\/admin\/trading\/status$/);
  expect(asked[0].token).toBe("good");
});

test("switched off: the plain read says so, and a wrong verb is never cached", async () => {
  process.env.ANALYST_ENABLED = "false";
  expect((await call()).body).toEqual({ enabled: false });
  expect((await call({ view: "health", token: "good" })).body).toEqual({ enabled: false });
  const post = await call({ method: "POST" });
  expect([post.code, post.headers["cache-control"]]).toEqual([405, "private, no-store"]);
});
