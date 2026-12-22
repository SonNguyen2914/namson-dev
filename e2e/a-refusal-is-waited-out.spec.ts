import http from "node:http";
import type { AddressInfo } from "node:net";
import type { NextApiRequest, NextApiResponse } from "next";
import { test, expect, type Page } from "@playwright/test";
import { HELD_UP_POLL_MS, afterStatus } from "../src/lib/friendlyState";
import { RETRY_AFTER_MAX_S, askedWaitMs, retryAfterSeconds } from "../src/lib/retryAfter";
import { delayAfter } from "../src/lib/usePoll";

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
      const upstream = http.createServer((_q, s) => {
        s.writeHead(status, { "content-type": "application/json", "retry-after": sent });
        s.end(JSON.stringify({ detail: "x" }));
      });
      await new Promise<void>((ok) => upstream.listen(0, "127.0.0.1", ok));
      const before = process.env.SUGGESTER_BACKEND_URL;
      process.env.SUGGESTER_BACKEND_URL =
        `http://127.0.0.1:${(upstream.address() as AddressInfo).port}`;
      try {
        // the backend's address is read when the module loads
        const id = require.resolve("../src/lib/suggesterProxy");
        delete require.cache[id];
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const { proxyLeague } = require("../src/lib/suggesterProxy") as
          typeof import("../src/lib/suggesterProxy");
        delete require.cache[id];
        const got: { status?: number; headers: Record<string, unknown> } = { headers: {} };
        const res = {
          setHeader: (k: string, v: unknown) => { got.headers[k.toLowerCase()] = v; },
          status(n: number) { got.status = n; return res; },
          json() { return res; },
        };
        await proxyLeague(
          { method: "GET", headers: {}, url: "/api/friendlies/scoreboard",
            query: { path: ["scoreboard"] } } as unknown as NextApiRequest,
          res as unknown as NextApiResponse, "friendlies");
        expect(got.status).toBe(status);
        expect(got.headers["retry-after"]).toBe(relayed);
      } finally {
        if (before === undefined) delete process.env.SUGGESTER_BACKEND_URL;
        else process.env.SUGGESTER_BACKEND_URL = before;
        upstream.close();
      }
    });
}

// ------------------------------------------------------------- the pages

const FRIENDLY = "**/api/friendlies/fixtures/1234567**";
const fixture = (status: string) => ({ fixture: { fixture_id: 1234567, status,
  status_long: status, kickoff_utc: "2026-12-22T12:00:00Z",
  home: { name: "Alpha" }, away: { name: "Beta" }, goals: { home: null, away: null } } });

async function minutes(page: Page, n: number) {
  for (let i = 0; i < n; i += 1) await page.clock.runFor(60_000);
}

for (const status of ["PST", "CANC", "ABD"]) {
  test(`a friendly that is ${status} is read once`, async ({ page }) => {
    let asked = 0;
    await page.route(FRIENDLY, (r) => { asked += 1; return r.fulfill(json(fixture(status))); });
    await page.clock.install();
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

for (const [name, url, api] of [
  ["a friendly's page", "/trivela/friendlies/1234567", FRIENDLY],
  ["a match hub", "/trivela/epl/740001", "**/api/epl/match/740001"],
  ["a competition page", "/trivela/comp/asean", "**/api/comp/asean/fixtures**"],
  ["a league page", "/trivela/leagues?league=epl", "**/api/epl/scoreboard"],
] as const) {
  test(`${name} told to wait ten minutes waits ten minutes`, async ({ page }) => {
    let asked = 0;
    await page.route("**/api/**", (r) => r.fulfill(json({ detail: "busy" }, 503)));
    await page.route(api, (r) => {
      asked += 1;
      return r.fulfill(json({ detail: "too many new lookups" }, 429, { "retry-after": "600" }));
    });
    await page.clock.install();
    await page.goto(url);
    await expect.poll(() => asked).toBe(1);
    await minutes(page, 9);
    expect(asked, "asked again before the wait was over").toBe(1);
    await minutes(page, 3);
    await expect.poll(() => asked).toBe(2);
  });
}
