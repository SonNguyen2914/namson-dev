import { test, expect, type Page } from "@playwright/test";
import { readsLanded, watchReads } from "./reads-landed";
import { HELD_UP_POLL_MS, afterStatus } from "../src/lib/friendlyState";
import { RETRY_AFTER_MAX_S, askedWaitMs, retryAfterSeconds } from "../src/lib/retryAfter";
import { proxyLeague } from "../src/lib/suggesterProxy";
import { delayAfter, MAX_SHARED_WAIT_MS, pollReads } from "../src/lib/usePoll";

// A REFUSAL THAT SAYS HOW LONG IS WAITED OUT, AND A MATCH THAT WILL NOT BE
// PLAYED IS NOT ASKED ABOUT (2026-12-22). The friendlies page stopped only
// at full time, so a postponed match left open spent the backend's 20
// lookups an hour; and the proxy dropped `Retry-After`, so no page could
// obey one.

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  ({ status, headers, contentType: "application/json", body: JSON.stringify(body) });

// ------------------------------------------------------------- the rules

test("Retry-After is read as seconds or a date, bounded, and never guessed", () => {
  const now = Date.parse("2026-12-22T12:00:00Z");
  expect(retryAfterSeconds("42", now)).toBe(42);
  expect(retryAfterSeconds("Tue, 22 Dec 2026 12:01:30 GMT", now)).toBe(90);
  expect(retryAfterSeconds("Tue, 22 Dec 2026 11:00:00 GMT", now)).toBe(1);
  expect(retryAfterSeconds("999999", now)).toBe(RETRY_AFTER_MAX_S);
  for (const bad of [null, undefined, "", "soon", "-5", "1.5"]) {
    expect(retryAfterSeconds(bad, now), String(bad)).toBeNull();
  }
});

test("only a 429 or a 503 asks for a wait; a 429 with none gets a minute", () => {
  const r = (status: number, h: Record<string, string> = {}) =>
    ({ status, headers: new Headers(h) });
  expect(askedWaitMs(r(429, { "retry-after": "7" }))).toBe(7_000);
  expect(askedWaitMs(r(503, { "retry-after": "1200" }))).toBe(1_200_000);
  expect(askedWaitMs(r(429))).toBe(60_000);
  expect(askedWaitMs(r(503))).toBe(0);
  expect(askedWaitMs(r(500, { "retry-after": "7" }))).toBe(0);
});

test("the wait asked for is a floor under the backoff, past its cap too", () => {
  const failed = (waitMs: number) => ({ failed: true as const, waitMs });
  expect(delayAfter(failed(1_200_000), 30_000, 1, () => 0)).toBe(1_200_000);
  expect(delayAfter(failed(1_200_000), 30_000, 1, () => 1)).toBe(1_320_000);
  expect(delayAfter(failed(5_000), 30_000, 1, () => 0)).toBe(30_000);
  expect(delayAfter(failed(0), 30_000, 1)).toBe(30_000);
  expect(delayAfter({ nextMs: 900_000 }, 30_000, 0)).toBe(900_000);
  expect(delayAfter("ok", 30_000, 0)).toBe(30_000);
});

test("reads fired side by side share a wait of five minutes at most", async () => {
  const real = globalThis.fetch;
  const round = async (seconds: string) => {
    globalThis.fetch = (async (u: string) => (String(u).includes("table")
      ? Response.json({}, { status: 429, headers: { "retry-after": seconds } })
      : Response.json([]))) as typeof fetch;
    const { get, settled } = pollReads(new AbortController().signal);
    void get("/table"); void get("/schedule");
    return settled();
  };
  try {
    expect(MAX_SHARED_WAIT_MS).toBe(300_000);
    expect(await round("3600")).toEqual({ failed: true, waitMs: 300_000 });
    expect(await round("42")).toEqual({ failed: true, waitMs: 42_000 });
  } finally { globalThis.fetch = real; }
});

test("a friendly's status decides whether it is asked again", () => {
  for (const s of ["FT", "AET", "PEN", "PST", "CANC", "ABD", "AWD", "WO"]) {
    expect(afterStatus(s), s).toBe("stop");
  }
  for (const s of ["SUSP", "INT"]) {
    expect(afterStatus(s), s).toEqual({ nextMs: HELD_UP_POLL_MS });
  }
  for (const s of ["NS", "TBD", "1H", "HT", "2H", "ET", "BT", "P", "LIVE", undefined, null]) {
    expect(afterStatus(s), String(s)).toBe("ok");
  }
});

// ------------------------------------------------------------- the proxy

for (const [status, sent, relayed] of [
  [429, "37", "37"], [503, "1800", "1800"], [429, "<b>1</b>", undefined], [200, "37", undefined],
] as const) {
  test(`the proxy, handed ${status} with Retry-After ${sent}, relays ${relayed ?? "none"}`,
    async () => {
      // the handler runs as a function with `fetch` replaced: no request
      // leaves this process
      const real = globalThis.fetch;
      globalThis.fetch = (async () => Response.json({ detail: "x" },
        { status, headers: { "retry-after": sent } })) as typeof fetch;
      const got: { status?: number; headers: Record<string, string> } = { headers: {} };
      const res = {
        setHeader(k: string, v: string) { got.headers[k.toLowerCase()] = v; return res; },
        status(n: number) { got.status = n; return res; },
        json() { return res; },
      };
      try {
        await proxyLeague({ method: "GET", headers: {}, url: "/api/friendlies/scoreboard",
          query: { path: ["scoreboard"] } } as never, res as never, "friendlies");
      } finally {
        globalThis.fetch = real;
      }
      expect(got.status).toBe(status);
      expect(got.headers["retry-after"]).toBe(relayed);
    });
}

// ------------------------------------------------------------- the pages

const FRIENDLY = "**/api/friendlies/fixtures/1234567**";
const fixture = (status: string) => ({ fixture: { fixture_id: 1234567, status,
  status_long: status, kickoff_utc: "2026-12-22T12:00:00Z",
  home: { name: "Alpha" }, away: { name: "Beta" }, goals: { home: null, away: null } } });

async function minutes(page: Page, n: number) {
  for (let i = 0; i < n; i += 1) {
    await readsLanded(page);
    await page.clock.runFor(60_000);
  }
  await readsLanded(page);
}

for (const status of ["PST", "CANC", "ABD"]) {
  test(`a friendly that is ${status} is read once`, async ({ page }) => {
    let asked = 0;
    await page.route(FRIENDLY, (r) => { asked += 1; return r.fulfill(json(fixture(status))); });
    await page.clock.install();
    await watchReads(page);
    await page.goto("/trivela/friendlies/1234567");
    await expect(page.getByTestId("fixture-title")).toBeAttached();
    await minutes(page, 60);
    expect(asked).toBe(1);
  });
}

test("a suspended friendly is asked about every quarter hour, and a live one "
  + "still every 30 s", async ({ page }) => {
    let asked = 0;
    let status = "SUSP";
    await page.route(FRIENDLY, (r) => { asked += 1; return r.fulfill(json(fixture(status))); });
    await page.clock.install();
    await watchReads(page);
    await page.goto("/trivela/friendlies/1234567");
    await expect(page.getByTestId("fixture-title")).toBeAttached();
    await minutes(page, 14);
    expect(asked).toBe(1);
    status = "2H";
    await minutes(page, 2);
    await expect.poll(() => asked).toBeGreaterThanOrEqual(2);
    const resumed = asked;
    await minutes(page, 2);
    expect(asked).toBeGreaterThan(resumed);
  });

for (const [name, url, api, wait] of [
  ["a friendly's page", "/trivela/friendlies/1234567", FRIENDLY, 10],
  ["a match hub", "/trivela/epl/740001", "**/api/epl/match/740001", 10],
  ["a competition page", "/trivela/comp/asean", "**/api/comp/asean/fixtures**", 10],
  // several reads in one round: the refused one may hold the rest five minutes
  ["a league page", "/trivela/leagues?league=epl", "**/api/epl/scoreboard", 5],
] as const) {
  test(`${name} told to wait ten minutes waits ${wait}`, async ({ page }) => {
    let asked = 0;
    await page.route("**/api/**", (r) => r.fulfill(json({ detail: "busy" }, 503)));
    await page.route(api, (r) => {
      asked += 1;
      return r.fulfill(json({ detail: "too many new lookups" }, 429, { "retry-after": "600" }));
    });
    await page.clock.install();
    await watchReads(page);
    await page.goto(url);
    await expect.poll(() => asked).toBe(1);
    await minutes(page, wait - 1);
    expect(asked, "asked again before the wait was over").toBe(1);
    await minutes(page, 3);
    await expect.poll(() => asked).toBe(2);
  });
}
