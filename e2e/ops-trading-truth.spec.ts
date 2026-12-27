import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { readsLanded, watchReads } from "./reads-landed";
import { hydrated, view } from "./operator-console";
import { EMPTY_BOOK, at, qaBook, qaCandidates, qaLedger, qaStatusWithCareful } from "./console-fixtures";
import { attention, safetyTriggers, tickHold } from "../src/lib/consoleModel";
import { railItems } from "../src/components/console/shell";
import { answerNow, describeEmergency } from "../src/components/console/Emergency";
import { serverNow, whenShort } from "../src/lib/consoleTime";
import { countOf, parseBook } from "../src/components/TradingBook";

// THE CONSOLE SAYS ONLY WHAT IT KNOWS (review, 2026-12-22). Every state of
// the first pill by its exact words, fresh and from an old read; and every
// place where a missing, old or unconfirmed figure used to read as a fact.
//
// Hermetic: every read and POST is page.route'd; tokens and figures made up.
// CONSOLE_SHOTS_DIR=<dir> also writes a picture of each state at 375 px.

type Obj = Record<string, unknown>;
type Answer = { status?: number; body?: unknown };
const TOKEN = "truth-token-made-up";
const json = (a: Answer) => ({ status: a.status ?? 200, contentType: "application/json", body: JSON.stringify(a.body ?? null) });
const tick = (minutes: number, outcome: string | null): Obj => ({ at: at(minutes), outcome, elapsed_s: 9.1,
  schedule: null, truncated: false, shed: {} });
const st = (over: Obj = {}): Obj => qaStatusWithCareful({ operator_halt: { until: null, set_at: null },
  kill_unreadable: false, last_tick: tick(-0.1, "traded"), ...over });
const KILL = { kill: true, kill_until: at(300) };
const LOSS = { halt: { active: true, reason: "daily_loss_halt", since: at(-3), rearm: "x" }, last_tick: tick(-0.1, "halted") };
const OPHALT = { operator_halt: { until: at(300), set_at: at(-5) } };

/** [the state, what the status says, the first pill's exact words] */
const STATES: [string, Obj, string][] = [
  ["traded", {}, "LIVE"],
  ["no tick on record", { last_tick: null }, "NO RECENT TICK"],
  ["no recent tick", { last_tick: tick(-9, "traded") }, "NO RECENT TICK"],
  ["fill_gap_open", { last_tick: tick(-0.1, "fill_gap_open") }, "CATCHING UP"],
  ["pnl_unreadable", { last_tick: tick(-0.1, "pnl_unreadable") }, "CATCHING UP"],
  ["reconcile_failed", { last_tick: tick(-0.1, "reconcile_failed") }, "KALSHI NOT READ"],
  ["holding", { last_tick: tick(-0.1, "halted") }, "HOLDING"],
  ["other copy", { last_tick: tick(-0.1, "locked_by_another_process") }, "OTHER COPY"],
  ["no outcome", { last_tick: tick(-0.1, null) }, "NOT CONFIRMED"],
  ["traded, no clock", { last_tick: { outcome: "traded" } }, "NOT CONFIRMED"],
  ["kill unreadable", { kill: true, kill_until: null, kill_unreadable: true, last_tick: tick(-0.1, "killed") }, "STOPPED"],
  ["kill set, waiting", { ...KILL, open_agent_orders: 2 }, "KILL SET, WAITING"],
  ["kill set, Kalshi not read", { ...KILL, last_tick: tick(-0.1, "reconcile_failed") }, "KILL SET, WAITING"],
  ["kill set, trading off", { ...KILL, enabled: false, last_tick: tick(-0.1, "cancel_only") }, "KILL SET, TRADING OFF"],
  ["killed", { ...KILL, last_tick: tick(-0.1, "killed"), open_agent_orders: 0 }, "KILLED"],
  ["kill being read", { ...KILL, kill: false }, "KILL SET, BEING READ"],
  ["kill being read, no tick", { ...KILL, kill: false, last_tick: tick(-9, "traded") }, "KILL SET, BEING READ"],
  ["kill being read, trading off", { ...KILL, kill: false, enabled: false }, "KILL SET, BEING READ"],
  ["kill being read, halted", { ...KILL, ...OPHALT, kill: false }, "KILL SET, BEING READ"],
  ["kill not saved", { ...KILL, pending_stops: { kill: { until: at(300), at: at(0) }, halt: null } }, "KILL SET, NOT SAVED"],
  ["killed, not saved", { ...KILL, pending_stops: { kill: { until: at(300), at: at(0) }, halt: null }, last_tick: tick(-0.1, "killed") }, "KILLED, NOT SAVED"],
  ["halt not saved", { ...OPHALT, pending_stops: { kill: null, halt: { until: at(300), at: at(0) } } }, "HALTED, NOT SAVED"],
  ["killed and halted", { ...KILL, ...LOSS, ...OPHALT, last_tick: tick(-0.1, "killed") }, "KILLED"],
  ["halted by the operator", OPHALT, "HALTED"],
  ["halted by a loss", LOSS, "HALTED"],
];

async function open(page: Page, status: () => Answer, o: { fakeClock?: boolean; book?: () => unknown; hash?: string } = {}) {
  await page.route("**/api/ops/trading-status", (r) => r.fulfill(json(status())));
  await page.route("**/api/ops/trading-book", (r) => r.fulfill(json({ body: o.book ? o.book() : qaBook() })));
  await page.route("**/api/ops/trading-candidates", (r) => r.fulfill(json({ body: qaCandidates() })));
  await page.route("**/api/ops/trading-ledger**", (r) => r.fulfill(json({ body: qaLedger() })));
  await watchReads(page);
  await page.goto(`/ops/trading${o.hash ?? ""}`);
  await hydrated(page, o.fakeClock);
  await page.locator("#watch-token").fill(TOKEN);
  if (o.fakeClock) await page.clock.runFor(700);
  await expect(page.getByTestId("ops-console")).toBeVisible();
}
async function shot(page: Page, name: string) {
  const dir = process.env.CONSOLE_SHOTS_DIR;
  if (!dir) return;
  mkdirSync(dir, { recursive: true });
  await page.screenshot({ path: join(dir, `${name.replace(/[^a-z0-9]+/gi, "-")}.png`) });
}
const item = (page: Page, id: string) => page.locator(`[data-testid="attention-item"][data-id="${id}"]`);

test.use({ viewport: { width: 375, height: 667 } });

test.describe("the first pill, every state", () => {
  test("its exact words, from a fresh read and from an old one", () => {
    for (const [what, over, pill] of STATES) {
      const d = st(over);
      const fresh = railItems(d, Date.now());
      expect(fresh[0].value, what).toBe(pill);
      expect(fresh.some((i) => i.value.includes("(old)")), what).toBe(false);
      const old = railItems(d, Date.now() + 60_000, true);
      expect(old[0], what).toMatchObject({ key: "trading", value: "NOT CONFIRMED", state: "warn" });
      for (const i of old.slice(1)) {
        expect(i.value, `${what}: ${i.key}`).toMatch(/ \(old\)$/);
        expect(i.state, `${what}: ${i.key}`).not.toBe("bad");
      }
    }
  });

  // `kill` is the process's memory, empty after a start until a tick has read
  // the journal; `kill_until` comes from the journal with every status
  test("after a restart a kill still set is never live or off, in any words", async ({ page }) => {
    const d = st({ ...KILL, kill: false });
    const now = Date.now();
    const items = Object.fromEntries(railItems(d, now).map((i) => [i.key, i]));
    expect(items.trading).toMatchObject({ value: "KILL SET, BEING READ", state: "bad" });
    expect(items.kill.value).toMatch(/^SET, BEING READ · until .* PT$/);
    expect(items.kill.state).toBe("bad");
    expect(safetyTriggers(d, { now, statusFailed: false, statusStale: false, readsFailed: [] })).toEqual(["kill set, being read"]);
    // its end passed, or no end at all: that one is off
    for (const kill_until of [at(-1), null, undefined]) {
      expect(railItems(st({ kill: false, kill_until }), now)[0].value, String(kill_until)).toBe("LIVE");
    }

    let status = d;
    await page.setViewportSize({ width: 375, height: 667 });
    await open(page, () => ({ body: status }));
    await expect(page.getByTestId("rail-trading")).toHaveText("TradingKILL SET, BEING READ");
    await expect(page.getByTestId("rail-kill")).toContainText("SET, BEING READ · until");
    await expect(page.getByTestId("safety-trading")).toContainText("Kill set, being read");
    await expect(page.getByTestId("safety-kill")).toContainText("Set, being read");
    await expect(page.getByTestId("safety-kill")).toHaveAttribute("data-state", "bad");
    await expect(page.locator('[data-testid="attention-item"][data-id="kill"]')).toContainText("Kill set, being read again");
    await expect(page.getByTestId("ops-strip")).not.toContainText(/LIVE|all clear/);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
    // the first tick has read it
    status = st({ ...KILL, last_tick: tick(-0.1, "killed") });
    await page.locator("#watch-token").fill(`${TOKEN}-2`);
    await expect(page.getByTestId("rail-trading")).toHaveText("TradingKILLED");
  });

  test("an old read names the kill or the halt it last saw, as past", () => {
    const old = (over: Obj) => Object.fromEntries(railItems(st(over), Date.now() + 60_000, true).map((i) => [i.key, i]));
    expect(old({ ...KILL, last_tick: tick(-0.1, "killed") }).trading.title).toContain("Last read: a kill was set");
    expect(old({ ...KILL, last_tick: tick(-0.1, "killed") }).kill.value).toMatch(/^ACTIVE · until .* PT \(old\)$/);
    expect(old(OPHALT).trading.title).toContain("Last read: an operator halt held");
    expect(old(OPHALT).halt.value).toMatch(/^ACTIVE · until .* PT \(old\)$/);
    expect(old(LOSS).trading.title).toContain("Last read: a loss halt held");
    expect(old(LOSS).halt.value).toBe("DAILY LOSS HALT (old)");
    // no read for minutes is not a trader that stopped ticking
    expect(railItems(st(), Date.now() + 600_000, true).find((i) => i.key === "agent")!.value).toBe("RUNNING (old)");
  });

  test("375 px, every state: the pill whole, KILL one tap behind Controls, nothing scrolled sideways", async ({ page }) => {
    test.setTimeout(150_000);
    let status = st();
    await open(page, () => ({ body: status }));
    for (const [what, over, pill] of STATES) {
      status = st({ ...over, version: `state: ${what}` });
      await page.locator("#watch-token").fill(`${TOKEN}-${what}`);
      await expect(page.getByText(`state: ${what} ·`)).toHaveCount(1);
      await page.evaluate(() => window.scrollTo(0, 0));
      const p = page.getByTestId("rail-trading");
      await expect(p, what).toHaveText(`Trading${pill}`);
      const box = (await p.boundingBox())!;
      const summary = page.getByTestId("rail-controls").locator("summary");
      const c = (await summary.boundingBox())!;
      expect(box.x, what).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width, `${what}: the pill ends before Controls`).toBeLessThanOrEqual(c.x);
      expect(c.x + c.width, what).toBeLessThanOrEqual(375);
      // how old it all is, on the phone too
      await expect(page.getByTestId("fresh-status"), what).toBeInViewport({ ratio: 1 });
      await shot(page, `state-${what}`);
      await summary.click();
      const kill = page.getByTestId("menu-emergency-kill");
      await expect(kill, what).toBeInViewport({ ratio: 1 });
      await expect(kill, what).toBeEnabled();
      const k = (await kill.boundingBox())!;
      expect(k.x >= 0 && k.x + k.width <= 375, what).toBe(true);
      await expect(p, what).toBeInViewport({ ratio: 1 });
      expect(await page.evaluate(() => [document.documentElement.scrollWidth <= 375, window.scrollX,
        document.querySelector('[aria-label="operator status"]')!.scrollLeft]), what).toEqual([true, 0, 0]);
      if (what === "killed") await shot(page, "controls-open-killed");
      await summary.click();
    }
  });

  for (const [what, over, kill, halt] of [
    ["killed", { ...KILL, last_tick: tick(-0.1, "killed") }, /^KillACTIVE · until .* PT \(old\)$/, "HaltNONE (old)"],
    ["halted", OPHALT, "KillOFF (old)", /^HaltACTIVE · until .* PT \(old\)$/],
  ] as [string, Obj, string | RegExp, string | RegExp][]) {
    test(`${what}, then no read for a minute: nothing still says so as if it were now`, async ({ page }) => {
      await page.clock.install();
      let up = true;
      await open(page, () => (up ? { body: st(over) } : { status: 502, body: { detail: "down" } }), { fakeClock: true });
      await expect(page.getByTestId("rail-trading")).toHaveText(`Trading${what.toUpperCase()}`);
      up = false;
      for (let i = 0; i < 5; i++) {
        await page.clock.runFor(13_000);
        await readsLanded(page);
      }
      await expect(page.getByTestId("rail-trading")).toHaveText("TradingNOT CONFIRMED");
      await expect(page.getByTestId("rail-kill")).toHaveText(kill);
      await expect(page.getByTestId("rail-halt")).toHaveText(halt);
      await expect(page.getByTestId("safety-trading")).toContainText("Not confirmed");
      await expect(page.getByTestId("safety-kill")).toContainText("(old)");
      await expect(page.getByTestId("safety-halt")).toContainText("(old)");
      await expect(page.getByTestId("safety-why")).toContainText(what === "killed" ? "kill on (old)" : "operator halt (old)");
      await expect(item(page, what === "killed" ? "kill" : "operator-halt")).toContainText("(old)");
      // the controls are untouched by any of it
      await expect(page.getByTestId("emergency-kill")).toBeEnabled();
      if (what === "halted") await expect(page.getByTestId("halt-lift")).toBeVisible();
      await page.evaluate(() => window.scrollTo(0, 0));
      await shot(page, `old-${what}`);
    });
  }

  test("a kill just pressed: KILL SET, WAITING until a tick ends killed, then KILLED", async ({ page }) => {
    await page.clock.install();
    let s = st({ ...KILL, open_agent_orders: 2 });
    await open(page, () => ({ body: s }), { fakeClock: true });
    await expect(page.getByTestId("rail-trading")).toHaveText("TradingKILL SET, WAITING");
    await expect(page.getByTestId("safety-trading")).toContainText("Kill set, waiting");
    await expect(page.getByTestId("kill-waiting")).toContainText("an order may still rest or go out");
    await expect(item(page, "kill-orders")).toContainText(/Killed, but 2 of the trader's orders were still resting at the last account read \(\d\d:\d\d PT\)/);
    s = st({ ...KILL, open_agent_orders: 0, last_tick: tick(0, "killed") });
    await page.clock.runFor(16_000);
    await expect(page.getByTestId("rail-trading")).toHaveText("TradingKILLED");
    await expect(page.getByTestId("safety-trading")).toContainText("Blocked");
    await expect(page.getByTestId("kill-waiting")).toHaveCount(0);
    await expect(item(page, "kill-orders")).toHaveCount(0);
  });

  test("the other copy: it says that copy may be trading", async ({ page }) => {
    await open(page, () => ({ body: st({ last_tick: tick(-0.1, "locked_by_another_process") }) }));
    await expect(page.getByTestId("safety-trading")).toContainText("Other copy may be trading");
    await expect(page.getByTestId("tick-hold")).toContainText("The other copy may be trading");
    await expect(page.getByTestId("tick-hold")).toContainText("may be placing real orders right now");
  });
});

test.describe("attention and Safety", () => {
  const base = { statusRead: { kind: "ok" as const }, statusAgeMs: null, candidates: null, candidatesRead: { kind: "ok" as const },
    bookRead: { kind: "ok" as const }, book: null, ledgerRead: { kind: "ok" as const }, ledger: null };
  const ids = (over: Obj) => attention({ ...base, status: st(over), now: Date.now() });
  const why = (over: Obj) => safetyTriggers(st(over), { now: Date.now(), statusFailed: false, statusStale: false, readsFailed: [] });

  test("orders resting under a kill, an operator halt: critical; a count that was not sent claims nothing", () => {
    const find = (over: Obj, id: string) => ids(over).find((i) => i.id === id);
    expect(find({ ...KILL, open_agent_orders: 1 }, "kill-orders")).toMatchObject({ severity: "critical" });
    expect(find({ ...KILL, open_agent_orders: 1 }, "kill-orders")!.title).toContain("1 of the trader's order was still resting");
    expect(find({ ...KILL, open_agent_orders: 0 }, "kill-orders")).toBeUndefined();
    expect(find({ ...KILL, open_agent_orders: null }, "kill-orders")).toBeUndefined();
    expect(find({ open_agent_orders: 3 }, "kill-orders")).toBeUndefined();
    expect(find(OPHALT, "operator-halt")).toMatchObject({ severity: "critical", title: expect.stringMatching(/^Operator halt active until .* PT: no new buys$/) });
    expect(find({}, "operator-halt")).toBeUndefined();
    expect(find({ operator_halt: { until: at(-1), set_at: at(-60) } }, "operator-halt")).toBeUndefined();
  });

  test("a failed settlement check and a missing drawdown are not normal", async ({ page }) => {
    const settle = { ...(st().settlement_reads as Obj), latest: { outcome: "error", at: at(-0.1) } };
    expect(why({})).toEqual([]);
    expect(why({ settlement_reads: settle })).toEqual(["settlement check failed"]);
    for (const drawdown of [undefined, null, {}, { used: null, limit: "25" }]) {
      expect(why({ drawdown })).toEqual(["drawdown not measured"]);
    }
    expect(why({ drawdown: { used: "0", limit: "25" } })).toEqual([]);
    await open(page, () => ({ body: st({ settlement_reads: settle, drawdown: { used: null, limit: "25" } }) }));
    await expect(page.getByTestId("safety-why")).toContainText("drawdown not measured · settlement check failed");
    await expect(item(page, "settle-pass")).toContainText("Newest settlement check failed");
    await expect(item(page, "drawdown-missing")).toContainText("Drawdown not measured");
    await expect(page.getByTestId("meter-drawdown")).toContainText("not zero");
    await expect(page.getByTestId("rail-trading")).toHaveText("TradingLIVE");
  });
});

test.describe("KILL set is said only while it is so", () => {
  const until = new Date(Date.now() + 60 * 60_000).toISOString();
  const said = { ...describeEmergency("kill", 200, { until }), at: 1_000, seen: false };
  const now = Date.now();
  test("its end, a later status, and a status that never showed it", () => {
    expect(answerNow(said, st(), 900, now)?.text, "an earlier read says nothing about it").toContain("KILL set — until");
    expect(answerNow(said, st(KILL), 2_000, now)?.text).toContain("KILL set — until");
    expect(answerNow({ ...said, seen: true }, st(), 2_000, now), "over before its end").toEqual({ ok: false,
      text: "KILL HAS ENDED EARLY: the newest status no longer shows it. If you did not lift it, press KILL again." });
    expect(answerNow(said, st(KILL), 2_000, Date.parse(until)), "its end has passed").toBeNull();
    const never = answerNow(said, st(), 2_000, now)!;
    expect(never).toMatchObject({ ok: false });
    expect(never.text).toContain("KILL NOT CONFIRMED");
    expect(never.text).toContain("Press KILL again, or set TRADING_KILL = true on Railway.");
    const { kill: _k, ...silent } = st();
    void _k;
    expect(answerNow(said, silent, 2_000, now)?.text, "a status that does not say").toContain("KILL set");
    // a failure is never hidden by a status
    const failed = { ...describeEmergency("halt", 504, null), at: 1_000, seen: false };
    expect(answerNow(failed, st(), 2_000, now)).toBe(failed);
  });

  test("on the page: a kill that is over before its end is said, not only gone", async ({ page }) => {
    await page.clock.install();
    let killed = false;
    await open(page, () => ({ body: st(killed ? { ...KILL, last_tick: tick(0, "killed") } : {}) }), { fakeClock: true });
    await page.route("**/api/ops/trading-kill", (r) => { killed = true; return r.fulfill(json({ body: { ok: true, until: at(300) } })); });
    await page.getByTestId("rail-controls").locator("summary").click();
    await page.getByTestId("menu-emergency-kill").click();
    await page.getByTestId("menu-emergency-kill").click();
    await expect(page.getByTestId("menu-emergency-result")).toContainText(/KILL set — until .* PT/);
    await page.clock.runFor(16_000);
    await expect(page.getByTestId("rail-trading")).toHaveText("TradingKILLED");
    await expect(page.getByTestId("menu-emergency-result")).toContainText("KILL set");
    killed = false;
    await page.clock.runFor(16_000);
    await expect(page.getByTestId("rail-trading")).toHaveText("TradingLIVE");
    await expect(page.getByTestId("menu-emergency-result")).toContainText("KILL HAS ENDED EARLY");
    await expect(page.getByTestId("rail-stop-alert")).toContainText("KILL HAS ENDED EARLY");
  });
});

test.describe("the account and the hand-over", () => {
  const UNREAD = { ...EMPTY_BOOK, account_read_at: null };
  test("not read yet is never an empty account", async ({ page }) => {
    await open(page, () => ({ body: st() }), { book: () => UNREAD });
    const snap = page.getByTestId("ops-book-snapshot");
    await expect(snap.getByTestId("account-unread")).toContainText("Account NOT READ yet, not zero");
    await expect(snap).not.toContainText("No open positions");
    await expect(page.getByTestId("nav-portfolio")).toHaveText("Portfolio");
    await snap.scrollIntoViewIfNeeded();
    await shot(page, "account-not-read-overview");
    await view(page, "#portfolio");
    const book = page.getByTestId("ops-book");
    await expect(book.getByTestId("account-unread")).toBeVisible();
    await expect(book.getByTestId("book-positions-unread")).toBeVisible();
    await expect(book.getByTestId("book-orders-unread")).toBeVisible();
    await expect(book).not.toContainText(/No (open positions|resting orders)|\b0 positions/);
    await shot(page, "account-not-read-portfolio");
    // folded, its one line says the same
    await book.getByTestId("panel-toggle").first().click();
    await expect(book).toContainText("Account NOT READ yet, not zero");
  });

  test("a Kalshi read over two minutes old is said in amber, a newer one is not", async ({ page }) => {
    let min = -3;
    await open(page, () => ({ body: st() }), { book: () => ({ ...qaBook(), account_read_at: at(min) }) });
    await expect(page.getByTestId("ops-book-snapshot").getByTestId("account-old")).toContainText(/last read 3 min ago \(.* PT\)/);
    await expect(page.getByTestId("ops-book-snapshot").getByTestId("account-old")).toHaveClass(/text-warn/);
    await view(page, "#portfolio");
    await expect(page.getByTestId("ops-book").getByTestId("account-old")).toBeVisible();
    min = -1;
    await page.locator("#watch-token").fill(`${TOKEN}-2`);
    await expect(page.getByTestId("account-old")).toHaveCount(0);
  });

  test("a take-back that only ended a queued hand-over says NOTHING was taken back", async ({ page }) => {
    await open(page, () => ({ body: st() }), { hash: "#portfolio" });
    const sent: unknown[] = [];
    await page.route("**/api/ops/trading-handover", (r) => {
      sent.push(r.request().postDataJSON());
      return r.fulfill(json({ body: { ok: true, pending_cancelled: 41, words: "the queued handover is cancelled; nothing was taken back" } }));
    });
    await page.getByTestId("take-back").first().click();
    await page.getByTestId("book-confirm").click();
    const out = page.getByTestId("book-outcome");
    await expect(out).toContainText("NOTHING was taken back");
    await expect(out).toContainText("press Take back again");
    await expect(out).not.toContainText(/Took back|0 are yours|manages 0/);
    await expect(out).toHaveAttribute("data-ok", "false");
    expect(sent).toHaveLength(1);
    await out.scrollIntoViewIfNeeded();
    await shot(page, "take-back-nothing");
  });

  test("a count that was not sent is not 0, and nothing can be pressed on it", async ({ page }) => {
    const b = qaBook();
    const [p, ...rest] = b.positions as Obj[];
    const { contracts: _c, manual: _m, ...bare } = p;
    const { remaining: _r, ...order } = (b.orders as Obj[])[0];
    void _c; void _m; void _r;
    const body = { ...b, positions: [bare, ...rest], orders: [order, ...(b.orders as Obj[]).slice(1)], totals: {} };
    const parsed = parseBook(body);
    expect(countOf(parsed.positions[0], "contracts")).toBe("—");
    expect(parsed.totals.manual).toBeNull();
    await open(page, () => ({ body: st() }), { hash: "#portfolio", book: () => body });
    const row = page.locator(`[data-testid="book-position"][data-ticker="${p.ticker}"]`);
    await expect(row.getByTestId("chip-unsent")).toHaveText("◆ manual not sent");
    await expect(row.locator("td").nth(4)).toHaveText("—");
    await expect(row.getByTestId("hand-over")).toHaveCount(0);
    await expect(page.locator(`[data-testid="book-order"][data-ticker="${order.ticker}"]`).locator("td").nth(3)).toHaveText("—");
  });
});

test("the competition switches say they stop no Picker or signal bet while their strategy is off", async ({ page }) => {
  let careful = st().careful as Obj;
  await open(page, () => ({ body: st({ careful }) }), { hash: "#model" });
  await expect(page.getByTestId("careful-comp").first()).toBeVisible();
  await expect(page.getByTestId("careful-archived")).toHaveCount(0);
  for (const enabled of [false, undefined]) {
    careful = { ...careful, enabled };
    await page.locator("#watch-token").fill(`${TOKEN}-${enabled}`);
    await expect(page.getByTestId("careful-archived")).toContainText("do NOT stop Picker or signal bets");
    await expect(page.getByTestId("careful-archived")).toContainText("use HALT or KILL");
    // the switches themselves are as they were
    await expect(page.getByTestId("careful-comp").first()).toBeEnabled();
  }
  await page.getByTestId("careful-archived").scrollIntoViewIfNeeded();
  await shot(page, "careful-switches");
});

test.describe("clocks and the token", () => {
  test("a device clock ten minutes off changes no age", async ({ page }) => {
    for (const [off, over, pill] of [[10, {}, "LIVE"], [-10, { last_tick: tick(-5, "traded") }, "NO RECENT TICK"]] as [number, Obj, string][]) {
      await page.clock.setFixedTime(Date.now() + off * 60_000);
      await page.unrouteAll({ behavior: "ignoreErrors" });
      await open(page, () => ({ body: st(over) }));
      await expect(page.getByTestId("rail-trading"), `${off} min`).toHaveText(`Trading${pill}`);
    }
    const g = "2026-12-22T10:00:00Z", ms = Date.parse(g);
    expect(serverNow(g, 500, 3_500)).toBe(ms + 3_000);
    expect(serverNow(g, 500, 400)).toBe(ms);
    for (const bad of [undefined, null, "", "soon"]) expect(serverNow(bad, 500, 700)).toBe(700);
  });

  test("every time says PT, and is", () => {
    const noon = Date.parse("2026-12-22T20:05:00Z");
    expect(whenShort("2026-12-22T20:05:00Z", noon)).toBe("12:05 PT");
    // 02:00 UTC on the 23rd is still the 22nd here
    expect(whenShort("2026-12-23T02:00:00Z", noon)).toBe("18:00 PT");
    expect(whenShort("2026-12-23T08:30:00Z", noon)).toMatch(/23.* 00:30 PT$/);
  });

  test("a tick that did not say how it ended is not a trade", () => {
    for (const outcome of [null, undefined, ""]) {
      expect(tickHold({ last_tick: { at: at(-0.1), outcome } }, Date.now())).toMatchObject({ code: "no_outcome", value: "NOT CONFIRMED" });
    }
  });

  test("a pasted character that cannot be sent is named by its place, not as a dead connection", async ({ page }) => {
    await page.route("**/api/ops/**", (r) => r.fulfill(json({ body: st() })));
    await page.goto("/ops/trading");
    await hydrated(page);
    await page.locator("#watch-token").fill("made-up\u201dtoken");
    const said = page.getByTestId("bad-character");
    await expect(said).toContainText("Operator token: character 8 cannot be sent");
    await expect(said).not.toContainText("\u201d");
    await page.waitForTimeout(900);
    await expect(page.getByTestId("ops-error")).toHaveCount(0);
    await shot(page, "bad-character");
    await page.locator("#watch-token").fill(TOKEN);
    await expect(page.getByTestId("ops-console")).toBeVisible();
    await expect(said).toHaveCount(0);
    await page.locator("#trading-secret").fill("made\u200bup");
    await expect(said).toContainText("Trading secret: character 5");
  });
});
