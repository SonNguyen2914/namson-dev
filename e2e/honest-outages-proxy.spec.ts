import { expect, test } from "@playwright/test";
import * as proxyLib from "../src/lib/suggesterProxy";
import { OFFLINE_DETAIL, saysNoApplication } from "../src/lib/backendOffline";
import cardHandler from "../src/pages/api/card/[competition]/[eventId]";
import liveWatchlist from "../src/pages/api/bet-suggester/live-watchlist/index";
import watchedStrip from "../src/pages/api/bet-suggester/watched-strip";
import tapeNow from "../src/pages/api/bet-suggester/tape-now";
import tradingBook from "../src/pages/api/ops/trading-book";
import tradingCandidates from "../src/pages/api/ops/trading-candidates";
import tradingHalt from "../src/pages/api/ops/trading-halt";
import tradingKill from "../src/pages/api/ops/trading-kill";
import tradingLedger from "../src/pages/api/ops/trading-ledger";
import tradingStatus from "../src/pages/api/ops/trading-status";
import { LoadError, loadMatch } from "../src/lib/analyst/analyst";

// A STOPPED BACKEND IS NOT A MISSING ROUTE (2026-12-21). Railway's edge
// answers 404 "Application not found" for a service with nothing running,
// and the pages read that as "not served here" and "nothing is broken".
// Every proxy path turns exactly that body into a named, uncached 503; a
// 404 the backend itself sent stays a 404.
//
// HERMETIC AND BROWSERLESS: the handlers run as functions with `fetch`
// replaced, so no request leaves this process.

const EDGE = { status: "error", code: 404, message: "Application not found",
  request_id: "abc-123" };
const FASTAPI = { detail: "Not Found" };

type Out = { status: number; body: unknown; headers: Record<string, string> };

async function call(h: (q: never, s: never) => unknown, o: {
  method?: string; url?: string; query?: Record<string, unknown>; body?: unknown;
}): Promise<Out> {
  const out: Out = { status: 200, body: undefined, headers: {} };
  const res = {
    status(c: number) { out.status = c; return res; },
    json(b: unknown) { out.body = b; return res; },
    send(b: unknown) { out.body = JSON.parse(String(b)); return res; },
    setHeader(k: string, v: string) { out.headers[k.toLowerCase()] = v; return res; },
  };
  await h({ method: o.method ?? "GET", url: o.url ?? "", query: o.query ?? {}, body: o.body,
    headers: { "x-admin-token": "t" }, socket: {} } as never, res as never);
  return out;
}

const realFetch = globalThis.fetch;
/** What the backend's address answers, by path. */
let answer: (path: string) => Response;
test.beforeEach(() => {
  answer = () => Response.json(EDGE, { status: 404 });
  globalThis.fetch = (async (url: string | URL | Request) =>
    answer(new URL(String(url)).pathname)) as typeof fetch;
});
test.afterEach(() => { globalThis.fetch = realFetch; });

const CARD = { query: { competition: "epl-2026", eventId: "123" } };
const DECLARE = { method: "POST",
  query: { event_id: "123", action: "add", actor: "x" } };
const ROUTES: [string, () => Promise<Out>][] = [
  ["the league proxy", () => call((q, s) => proxyLib.proxyLeague(q, s, "comp"),
    { url: "/api/comp/ucl/fixtures?days=14", query: { path: ["ucl", "fixtures"] } })],
  ["a card", () => call(cardHandler, CARD)],
  ["the watchlist read", () => call(liveWatchlist, {})],
  ["a watchlist declaration", () => call(liveWatchlist, DECLARE)],
  ["the watched strip", () => call(watchedStrip, {})],
  ["a tape press", () => call(tapeNow, { method: "POST" })],
  ["the trading book", () => call(tradingBook, {})],
  ["the trading status", () => call(tradingStatus, {})],
  ["the trading candidates", () => call(tradingCandidates, {})],
  ["the trading ledger", () => call(tradingLedger, {})],
  ["a KILL press", () => call(tradingKill, { method: "POST", body: { minutes: 60 } })],
  ["a HALT press", () => call(tradingHalt, { method: "POST", body: { minutes: 60 } })],
];

for (const [name, ask] of ROUTES) {
  test(`${name}: a stopped backend is the named 503, never held`, async () => {
    const r = await ask();
    expect(r.status).toBe(503);
    expect(r.body).toMatchObject({
      reason: "backend_unreachable", detail: OFFLINE_DETAIL });
    expect(r.headers["cache-control"]).toMatch(/no-store/);
  });

  test(`${name}: the backend's own 404 stays a 404`, async () => {
    answer = () => Response.json(FASTAPI, { status: 404 });
    expect((await ask()).status).toBe(404);
  });
}

// the backend can stop between a route's two reads
const RESOLVED = { resolved_fixture: { fixture_id: 7, competition: "epl-2026" } };
for (const [name, h, o] of [["a card", cardHandler, CARD],
  ["a watchlist declaration", liveWatchlist, DECLARE]] as const) {
  test(`${name}: a backend that stops after the resolver answered is the `
    + "same 503", async () => {
      answer = (p) => (p.startsWith("/api/news/")
        ? Response.json(RESOLVED) : Response.json(EDGE, { status: 404 }));
      const r = await call(h, o);
      expect(r.status).toBe(503);
      expect(r.body).toMatchObject({ detail: OFFLINE_DETAIL });
      expect(r.headers["cache-control"]).toMatch(/no-store/);
    });
}

test("Trivela VAR says the server is offline, not that it answered 404",
  async () => {
    const e = await loadMatch("epl", "123").catch((x: unknown) => x);
    expect(e).toBeInstanceOf(LoadError);
    expect(e).toMatchObject({ status: 503, message: OFFLINE_DETAIL });
  });

test("only that exact shape counts", () => {
  const says = (b: unknown, status = 404) =>
    saysNoApplication(status, typeof b === "string" ? b : JSON.stringify(b));
  expect(says(EDGE)).toBe(true);
  expect(says(EDGE, 502)).toBe(false);
  expect(says({ ...EDGE, detail: "x" })).toBe(false);
  expect(says({ ...EDGE, message: "Not Found" })).toBe(false);
  expect(says({ ...EDGE, code: 500 })).toBe(false);
  expect(says(FASTAPI)).toBe(false);
  expect(says("<html>404</html>")).toBe(false);
  expect(says("null")).toBe(false);
});
