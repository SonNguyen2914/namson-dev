import { expect, test, type Page } from "@playwright/test";
import { hydrated } from "./operator-console";
import { at, qaBook, qaCandidates, qaLedger, qaStatusWithCareful } from "./console-fixtures";

// THE TRADER COMES BACK AFTER A WEEK OFF (2026-12-24, checked 2026-12-21).
//
// What the operator reads on a phone in the first minutes, for every way a
// tick can end (backend src/trading/agent.py `_finish`) and every way the
// app can be missing. The rule: "on" is never drawn as "trading" unless the
// newest tick ended `traded`; a stop is never said to be set unless the
// backend named its end; and the page finds its way back by itself.
//
// Hermetic: every read and every POST is page.route'd, the token is made up.

type Obj = Record<string, unknown>;
type Answer = { status?: number; body?: unknown; abort?: boolean };
const TOKEN = "comeback-token-made-up";
const json = (a: Answer) => ({ status: a.status ?? 200, contentType: "application/json", body: JSON.stringify(a.body ?? null) });
const HALT_SERVED = { operator_halt: { until: null, set_at: null }, kill_unreadable: false };
const WEEK = -164 * 60;
const tick = (minutes: number, outcome: string): Obj => ({ at: at(minutes), outcome, elapsed_s: 9.1,
  schedule: null, truncated: false, shed: {} });
const st = (over: Obj = {}) => qaStatusWithCareful({ ...HALT_SERVED, last_tick: tick(-0.1, "traded"), ...over });

async function open(page: Page, status: () => Answer) {
  await page.route("**/api/ops/trading-status", (r) => {
    const a = status();
    return a.abort ? r.abort() : r.fulfill(json(a));
  });
  await page.route("**/api/ops/trading-book", (r) => r.fulfill(json({ body: qaBook() })));
  await page.route("**/api/ops/trading-candidates", (r) => r.fulfill(json({ body: qaCandidates() })));
  await page.route("**/api/ops/trading-ledger**", (r) => r.fulfill(json({ body: qaLedger() })));
  await page.goto("/ops/trading");
  await hydrated(page);
  await page.locator("#watch-token").fill(TOKEN);
}

test.use({ viewport: { width: 375, height: 740 } });

test.describe("on is not trading", () => {
  for (const [outcome, pill, words] of [
    ["fill_gap_open", "CATCHING UP", "reading the fills made while the app was off"],
    ["pnl_unreadable", "CATCHING UP", "the trader's own P&L is not complete"],
    ["reconcile_failed", "KALSHI NOT READ", "the Kalshi account could not be read"],
    ["journal_unwritable", "CAN'T SAVE", "cannot write to its database"],
    ["locked_by_another_process", "OTHER COPY", "another copy of the app holds the trader's lock"],
    ["halted", "HOLDING", "stopped at the loss limits, and no halt is recorded"],
    ["a_code_nobody_wrote_words_for", "NOT CONFIRMED", 'ended "a_code_nobody_wrote_words_for"'],
  ] as const) {
    test(`newest tick ${outcome}: the rail, Safety and a sentence on the page say it did not trade`, async ({ page }) => {
      await open(page, () => ({ body: st({ last_tick: tick(-0.1, outcome) }) }));
      const trading = page.getByTestId("rail-trading");
      await expect(trading).toContainText(pill);
      await expect(trading).not.toContainText("LIVE");
      await expect(trading).not.toHaveAttribute("data-state", "info");
      await expect(page.getByTestId("safety-trading")).toContainText("On, not trading");
      const said = page.getByTestId("tick-hold");
      await expect(said).toContainText(words);
      await expect(said).toBeInViewport();
      await expect(page.locator('[data-testid="attention-item"][data-id="tick-outcome"]')).toContainText(words);
    });
  }

  for (const outcome of ["fill_gap_open", "pnl_unreadable", "halted"]) {
    test(`${outcome}: the page says not to start the drawdown fresh`, async ({ page }) => {
      await open(page, () => ({ body: st({ last_tick: tick(-0.1, outcome), drawdown: { used: "26.10", limit: "25" } }) }));
      await expect(page.getByTestId("tick-hold")).toContainText("don't start the drawdown fresh");
    });
  }

  test("before the first tick: the last one is a week old, said in days, and nothing reads LIVE", async ({ page }) => {
    await open(page, () => ({ body: st({ last_tick: tick(WEEK, "traded") }) }));
    await expect(page.getByTestId("rail-trading")).toContainText("NO RECENT TICK");
    await expect(page.getByTestId("tick-hold")).toContainText("last tick was 6 days ago");
    await expect(page.getByTestId("tick-hold")).toContainText("about 4 minutes");
    await expect(page.locator('[data-testid="attention-item"][data-id="tick-old"]')).toContainText("Last tick 6 days ago");
  });

  test("a tick that traded: LIVE, and no sentence", async ({ page }) => {
    await open(page, () => ({ body: st() }));
    await expect(page.getByTestId("rail-trading")).toContainText("LIVE");
    await expect(page.getByTestId("tick-hold")).toHaveCount(0);
    await expect(page.getByTestId("ops-safety")).toHaveCount(0);
  });
});

test.describe("a kill nobody pressed", () => {
  test("kill_unreadable: said as not read, never as a kill switch someone set", async ({ page }) => {
    await open(page, () => ({ body: st({ kill: true, kill_until: null, kill_unreadable: true, last_tick: tick(-0.1, "killed") }) }));
    await expect(page.getByTestId("rail-trading")).toContainText("STOPPED");
    await expect(page.getByTestId("rail-trading")).toHaveAttribute("data-state", "bad");
    await expect(page.getByTestId("rail-kill")).toContainText("NOT READ");
    await expect(page.getByTestId("safety-kill")).toContainText("Could not be read");
    await expect(page.getByTestId("safety-kill")).toContainText("Nobody pressed it");
    await expect(page.getByTestId("safety-kill")).toContainText("lifting the kill does not help");
    await expect(page.getByTestId("ops-console")).not.toContainText("Kill switch active");
  });

  test("a kill the journal names stays a kill, whatever the last read said", async ({ page }) => {
    await open(page, () => ({ body: st({ kill: true, kill_until: at(42), kill_unreadable: true, last_tick: tick(-0.1, "killed") }) }));
    await expect(page.getByTestId("rail-trading")).toContainText("KILLED");
    await expect(page.getByTestId("rail-kill")).toContainText("ACTIVE · until");
  });
});
