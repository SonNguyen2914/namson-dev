import { Readable } from "node:stream";
import { expect, test, type Page } from "@playwright/test";
import { hydrated, view } from "./operator-console";
import { qaBook, qaCandidates, qaLedger, qaStatusWithCareful } from "./console-fixtures";
import {
  CAREFUL_RISK_UP_OPS, OPERATOR_WRITE_PATHS, SECOND_FACTOR_HEADER,
  SECOND_FACTOR_PATHS, needsSecondFactor,
} from "../src/lib/operatorRelay";
import {
  SECOND_FACTOR_MESSAGE, secondFactorHeader, secondFactorRefusal,
} from "../src/lib/tradingSecondFactor";
import handover from "../src/pages/api/ops/trading-handover";
import careful from "../src/pages/api/ops/trading-careful";
import killLift from "../src/pages/api/ops/trading-kill-lift";
import haltLift from "../src/pages/api/ops/trading-halt-lift";
import kill from "../src/pages/api/ops/trading-kill";
import halt from "../src/pages/api/ops/trading-halt";
import book from "../src/pages/api/ops/trading-book";
import candidates from "../src/pages/api/ops/trading-candidates";
import ledger from "../src/pages/api/ops/trading-ledger";
import status from "../src/pages/api/ops/trading-status";

// THE SECOND FACTOR ON THE WRITES THAT RAISE RISK (Son, 2026-12-20,
// security item 8; backend docs/TRADING-AGENT.md, api/main.py
// `_require_trading_second_factor`, `CAREFUL_RISK_UP_OPS`).
//
//   - THE PROXY forwards `x-trading-operator-secret` upstream ONLY for the
//     hand-over, careful promote / competition_on, kill-lift and halt-lift;
//     every other route — the risk-lowering writes and every read — drops
//     it, even when the caller sent it. Checked by calling the real
//     handlers with `fetch` replaced: nothing leaves this process.
//   - THE CONSOLE sends it only on those presses, typed into its own
//     field, held in React state only (never storage, a cookie or the URL).
//   - A 403 naming the missing factor reads "This action needs the trading
//     operator secret", not "token rejected".
// Hermetic: every console POST is page.route'd.

const TOKEN = "ops-2f-token-typed-by-a-person";
const SECRET = "ops-2f-secret-typed-by-a-person";
const REFUSAL = "this route raises the trader's risk and needs the operator's "
  + "second factor in X-Trading-Operator-Secret as well as the admin token";
const UNSET = "TRADING_OPERATOR_SECRET is not set on this server: the routes "
  + "that raise the trader's risk are refused until it is (they never fall "
  + "back to the admin token alone)";

// ------------------------------------------------- the proxy, as functions

type Res = {
  statusCode: number; body: unknown; headers: Record<string, string>;
  status(c: number): Res; json(b: unknown): Res; send(b: unknown): Res;
  setHeader(k: string, v: string): void;
};
function mockRes(): Res {
  const r: Res = {
    statusCode: 200, body: undefined, headers: {},
    status(c) { r.statusCode = c; return r; },
    json(b) { r.body = b; return r; },
    send(b) { r.body = b; return r; },
    setHeader(k, v) { r.headers[k.toLowerCase()] = v; },
  };
  return r;
}
const req = (method: string, body?: unknown, query: Record<string, string> = {}) =>
  // a readable request, because the lift routes read the body themselves
  Object.assign(Readable.from(body === undefined ? [] : [JSON.stringify(body)]), { method, query, body, socket: {},
    headers: { "x-admin-token": TOKEN, [SECOND_FACTOR_HEADER]: SECRET } }) as never;

type Handler = (req: never, res: never) => Promise<unknown>;
const realFetch = globalThis.fetch;
let sent: { url: string; headers: Record<string, string> }[] = [];

test.describe("the proxy forwards the second factor only to its allowlist", () => {
  test.beforeEach(() => {
    sent = [];
    globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
      sent.push({ url: String(url),
        headers: Object.fromEntries(new Headers(init?.headers).entries()) });
      return new Response(JSON.stringify({ ok: true }),
        { status: 200, headers: { "content-type": "application/json" } });
    }) as typeof fetch;
  });
  test.afterEach(() => { globalThis.fetch = realFetch; });

  const RAISE: { name: string; h: Handler; body?: unknown; path: string }[] = [
    { name: "hand-over", h: handover as Handler, path: "/api/admin/trading/handover",
      body: { action: "handover", ticker: "KXEPL-A", side: "yes", contracts: 1 } },
    { name: "careful promote", h: careful as Handler, path: "/api/admin/trading/careful",
      body: { op: "promote", ground: "family:SPREAD" } },
    { name: "careful competition_on", h: careful as Handler, path: "/api/admin/trading/careful",
      body: { op: "competition_on", competition: "epl" } },
    { name: "kill lift", h: killLift as Handler, path: "/api/admin/trading/kill/lift" },
    { name: "halt lift", h: haltLift as Handler, path: "/api/admin/trading/halt/lift" },
  ];
  for (const c of RAISE) {
    test(`${c.name}: the token AND the second factor cross`, async () => {
      const res = mockRes();
      await c.h(req("POST", c.body), res as never);
      expect(res.statusCode).toBe(200);
      expect(sent).toHaveLength(1);
      expect(new URL(sent[0].url).pathname).toBe(c.path);
      expect(sent[0].headers["x-admin-token"]).toBe(TOKEN);
      expect(sent[0].headers[SECOND_FACTOR_HEADER]).toBe(SECRET);
    });
  }

  const LOWER: { name: string; h: Handler; method: string; body?: unknown; query?: Record<string, string> }[] = [
    { name: "take-back", h: handover as Handler, method: "POST",
      body: { action: "takeback", ticker: "KXEPL-A", side: "yes", contracts: 1 } },
    { name: "careful demote", h: careful as Handler, method: "POST",
      body: { op: "demote", ground: "family:SPREAD" } },
    { name: "careful competition_off", h: careful as Handler, method: "POST",
      body: { op: "competition_off", competition: "epl" } },
    { name: "kill", h: kill as Handler, method: "POST", body: { minutes: 60 } },
    { name: "halt", h: halt as Handler, method: "POST", body: { minutes: 60 } },
    { name: "book (read)", h: book as Handler, method: "GET" },
    { name: "candidates (read)", h: candidates as Handler, method: "GET" },
    { name: "ledger (read)", h: ledger as Handler, method: "GET" },
    { name: "status (read)", h: status as Handler, method: "GET" },
  ];
  for (const c of LOWER) {
    test(`${c.name}: the token crosses, the second factor does NOT`, async () => {
      const res = mockRes();
      await c.h(req(c.method, c.body, c.query), res as never);
      expect(sent.length, "the backend was asked").toBeGreaterThan(0);
      for (const s of sent) {
        expect(s.headers["x-admin-token"]).toBe(TOKEN);
        expect(s.headers[SECOND_FACTOR_HEADER], s.url).toBeUndefined();
      }
    });
  }

  test("no second factor sent: none is invented", async () => {
    const res = mockRes();
    await (killLift as Handler)(Object.assign(Readable.from([]), { method: "POST", query: {}, socket: {},
      headers: { "x-admin-token": TOKEN } }) as never, res as never);
    expect(sent).toHaveLength(1);
    expect(Object.keys(sent[0].headers)).not.toContain(SECOND_FACTOR_HEADER);
  });

  test("the allowlist: exactly the backend's risk-raising routes", () => {
    expect([...SECOND_FACTOR_PATHS].sort()).toEqual([
      OPERATOR_WRITE_PATHS.careful, "/api/admin/trading/drawdown/restart",
      OPERATOR_WRITE_PATHS.haltLift, OPERATOR_WRITE_PATHS.handover,
      OPERATOR_WRITE_PATHS.killLift,
    ].sort());
    expect([...CAREFUL_RISK_UP_OPS].sort()).toEqual(["competition_on", "promote"]);
    for (const p of [OPERATOR_WRITE_PATHS.kill, OPERATOR_WRITE_PATHS.halt,
      OPERATOR_WRITE_PATHS.takeback]) expect(needsSecondFactor(p), p).toBe(false);
    expect(needsSecondFactor(OPERATOR_WRITE_PATHS.careful)).toBe(false);
    expect(needsSecondFactor(OPERATOR_WRITE_PATHS.careful, "demote")).toBe(false);
    expect(needsSecondFactor(OPERATOR_WRITE_PATHS.careful, "promote")).toBe(true);
  });

  test("the console's words for the refusal", () => {
    expect(secondFactorRefusal(403, { detail: REFUSAL }, false)).toContain(SECOND_FACTOR_MESSAGE);
    expect(secondFactorRefusal(403, { detail: REFUSAL }, true)).toContain("not accepted");
    expect(secondFactorRefusal(403, { detail: UNSET }, true)).toContain("not set on this server");
    // the admin token's own 403 is not the second factor's
    expect(secondFactorRefusal(403, { detail: "operator credentials required" }, true)).toBeNull();
    expect(secondFactorRefusal(500, { detail: REFUSAL }, true)).toBeNull();
    expect(secondFactorHeader("  ")).toEqual({});
    expect(secondFactorHeader(` ${SECRET} `)).toEqual({ [SECOND_FACTOR_HEADER]: SECRET });
  });
});

// ------------------------------------------------- the console's presses

const json = (s: number, body: unknown) => ({ status: s, contentType: "application/json", body: JSON.stringify(body) });
type Obj = Record<string, unknown>;
type Seen = { route: string; body: unknown; token?: string; secret?: string };

async function open(page: Page, st: Obj, hash = "") {
  await page.route("**/api/ops/trading-status", (r) => r.fulfill(json(200, st)));
  await page.route("**/api/ops/trading-book", (r) => r.fulfill(json(200, qaBook())));
  await page.route("**/api/ops/trading-candidates", (r) => r.fulfill(json(200, qaCandidates())));
  await page.route("**/api/ops/trading-ledger**", (r) => r.fulfill(json(200, qaLedger())));
  page.on("dialog", (d) => { throw new Error(`a dialog opened: ${d.message()}`); });
  await page.goto(`/ops/trading${hash}`);
  await hydrated(page);
  await page.locator("#watch-token").fill(TOKEN);
  await expect(page.getByTestId("ops-console")).toBeVisible();
}
/** every POST to the operator writes, with what it carried */
async function capture(page: Page, answer: (route: string) => { status: number; body: unknown }) {
  const seen: Seen[] = [];
  for (const route of ["trading-handover", "trading-careful", "trading-kill-lift",
    "trading-halt-lift", "trading-kill", "trading-halt"]) {
    await page.route(`**/api/ops/${route}`, async (r) => {
      const h = r.request().headers();
      seen.push({ route, body: r.request().postDataJSON(), token: h["x-admin-token"],
        secret: h[SECOND_FACTOR_HEADER] });
      const a = answer(route);
      await r.fulfill(json(a.status, a.body));
    });
  }
  return seen;
}
const HALT_AND_KILL = { operator_halt: { until: "2099-01-01T00:00:00Z", set_at: null },
  kill: true, kill_until: "2099-01-01T00:00:00Z" };

test.describe("the console sends the second factor on the risk-raising presses only", () => {
  test("kill-lift and halt-lift carry it; KILL does not; it is in no storage or URL", async ({ page }) => {
    await open(page, qaStatusWithCareful(HALT_AND_KILL));
    const seen = await capture(page, (route) => ({ status: 200,
      body: route === "trading-kill" ? { kill_until: "2099-01-01T00:00:00Z" } : { lifted: true, kill_until: null } }));
    await page.getByTestId("trading-secret").fill(SECRET);

    const lift = page.getByTestId("kill-lift").first();
    await lift.getByRole("button", { name: "Lift operator kill" }).click();
    await lift.getByTestId("kill-lift-confirm").click();
    await expect.poll(() => seen.length).toBe(1);

    // used once: a lift that worked drops it
    await expect(page.getByTestId("trading-secret")).toHaveValue("");
    await page.getByTestId("trading-secret").fill(SECRET);
    const safety = page.getByTestId("ops-safety");
    await safety.getByTestId("halt-lift").click();
    await safety.getByTestId("halt-lift-confirm").click();
    await expect.poll(() => seen.length).toBe(2);

    await safety.getByTestId("emergency-kill").click();
    await safety.getByTestId("emergency-kill").click();
    await expect.poll(() => seen.length).toBe(3);

    expect(seen.map((s) => [s.route, s.token, s.secret])).toEqual([
      ["trading-kill-lift", TOKEN, SECRET],
      ["trading-halt-lift", TOKEN, SECRET],
      ["trading-kill", TOKEN, undefined],
    ]);
    // held in React state only
    const where = await page.evaluate(() => JSON.stringify([
      { ...localStorage }, { ...sessionStorage }, document.cookie, location.href]));
    expect(where).not.toContain(SECRET);
    expect(page.url()).not.toContain(SECRET);
  });

  test("competition on carries it; competition off does not", async ({ page }) => {
    await open(page, qaStatusWithCareful(), "#model");
    const seen = await capture(page, () => ({ status: 200, body: { ok: true } }));
    await page.getByTestId("trading-secret").fill(SECRET);
    const off = page.locator('[data-testid="careful-comp"][data-on="false"]').first();
    const comp = await off.getAttribute("data-competition");
    await off.click();                                    // paper -> real: raises risk
    await expect.poll(() => seen.length).toBe(1);
    const back = page.locator(`[data-testid="careful-comp"][data-competition="${comp}"]`);
    await expect(back).toHaveAttribute("data-on", "true");
    await back.click();                                   // real -> paper: lowers it
    await expect.poll(() => seen.length).toBe(2);
    expect(seen.map((s) => [s.body, s.secret])).toEqual([
      [{ op: "competition_on", competition: comp }, SECRET],
      [{ op: "competition_off", competition: comp }, undefined],
    ]);
  });

  test("a hand-over carries it; a take-back does not", async ({ page }) => {
    await open(page, qaStatusWithCareful(), "#portfolio");
    const seen = await capture(page, () => ({ status: 200,
      body: { ok: true, handed_over: 1, managed: 1, manual: 1 } }));
    await page.getByTestId("trading-secret").fill(SECRET);
    const row = (t: string) => page.locator(`[data-testid="book-position"][data-ticker="${t}"]`);
    await row("KXUNLGAME-26OCT07SYNTH13SPAPOR-SPA").getByTestId("hand-over").click();
    await page.getByTestId("book-count").fill("1");
    await page.getByTestId("book-confirm").click();
    await expect.poll(() => seen.length).toBe(1);
    await row("KXLALIGAGAME-26OCT07SYNTH05REABAR-REA").getByTestId("take-back").click();
    await page.getByTestId("book-count").fill("1");
    await page.getByTestId("book-confirm").click();
    await expect.poll(() => seen.length).toBe(2);
    expect(seen.map((s) => [(s.body as Obj).action, s.token, s.secret])).toEqual([
      ["handover", TOKEN, SECRET], ["takeback", TOKEN, undefined],
    ]);
  });
});

test.describe("a 403 for the missing second factor is said plainly", () => {
  const refuse = () => ({ status: 403, body: { detail: REFUSAL } });

  test("kill-lift and halt-lift, no secret typed", async ({ page }) => {
    await open(page, qaStatusWithCareful(HALT_AND_KILL));
    const seen = await capture(page, refuse);
    const lift = page.getByTestId("kill-lift").first();
    await lift.getByRole("button", { name: "Lift operator kill" }).click();
    await lift.getByTestId("kill-lift-confirm").click();
    const said = page.getByTestId("kill-lift-result").first();
    await expect(said).toContainText(SECOND_FACTOR_MESSAGE);
    await expect(said).toContainText("enter it");
    await expect(said).not.toContainText("token rejected");
    await expect(said).toHaveAttribute("data-ok", "false");

    const safety = page.getByTestId("ops-safety");
    await safety.getByTestId("halt-lift").click();
    await safety.getByTestId("halt-lift-confirm").click();
    await expect(page.getByTestId("emergency-result").first()).toContainText(SECOND_FACTOR_MESSAGE);
    expect(seen.map((s) => s.secret)).toEqual([undefined, undefined]);
  });

  test("a hand-over with a wrong secret, and competition on", async ({ page }) => {
    await open(page, qaStatusWithCareful(), "#portfolio");
    await capture(page, refuse);
    await page.getByTestId("trading-secret").fill("not-the-secret");
    await page.locator('[data-testid="book-position"][data-ticker="KXUNLGAME-26OCT07SYNTH13SPAPOR-SPA"]')
      .getByTestId("hand-over").click();
    await page.getByTestId("book-confirm").click();
    const out = page.getByTestId("book-outcome");
    await expect(out).toContainText(SECOND_FACTOR_MESSAGE);
    await expect(out).toContainText("not accepted");
    await expect(out).not.toContainText("token rejected");

    await view(page, "#model");
    const off = page.locator('[data-testid="careful-comp"][data-on="false"]').first();
    await off.click();
    await expect(page.getByTestId("careful-said")).toContainText(SECOND_FACTOR_MESSAGE);
    await expect(off).toHaveAttribute("data-on", "false");     // not flipped
  });

  test("the admin token's own 403 still reads as token rejected", async ({ page }) => {
    await open(page, qaStatusWithCareful(HALT_AND_KILL));
    await capture(page, () => ({ status: 403, body: { detail: "operator credentials required" } }));
    const lift = page.getByTestId("kill-lift").first();
    await lift.getByRole("button", { name: "Lift operator kill" }).click();
    await lift.getByTestId("kill-lift-confirm").click();
    const said = page.getByTestId("kill-lift-result").first();
    await expect(said).toContainText("token rejected");
    await expect(said).not.toContainText(SECOND_FACTOR_MESSAGE);
  });
});
