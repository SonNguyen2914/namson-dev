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

async function open(page: Page, status: () => Answer, fakeClock = false) {
  await page.route("**/api/ops/trading-status", (r) => {
    const a = status();
    return a.abort ? r.abort() : r.fulfill(json(a));
  });
  await page.route("**/api/ops/trading-book", (r) => r.fulfill(json({ body: qaBook() })));
  await page.route("**/api/ops/trading-candidates", (r) => r.fulfill(json({ body: qaCandidates() })));
  await page.route("**/api/ops/trading-ledger**", (r) => r.fulfill(json({ body: qaLedger() })));
  await page.goto("/ops/trading");
  await hydrated(page, fakeClock);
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

test.describe("a stop that failed never reads as set", () => {
  const press = async (page: Page, name: "kill" | "halt") => {
    const b = page.getByTestId(`emergency-${name}`);
    await b.click();
    await expect(b).toHaveText(/^Confirm/);
    await b.click();
  };
  for (const [what, answer] of [
    ["a 200 with no end time", { body: { ok: true } }],
    ["a 200 that says ok:false", { body: { ok: false, until: at(60) } }],
    ["a 200 whose body is not JSON", null],
    ["the app off (404)", { status: 404, body: { available: false } }],
    ["a 500", { status: 500, body: { detail: "Internal Server Error" } }],
    ["a 503", { status: 503, body: { detail: "the trading agent lives on the live plane" } }],
    ["no answer", { abort: true }],
  ] as [string, Answer | null][]) {
    test(`KILL and HALT, ${what}: not ok, and it says to press again`, async ({ page }) => {
      await open(page, () => ({ body: st() }));
      await page.getByTestId("rail-controls").locator("summary").click();
      for (const name of ["kill", "halt"] as const) {
        await page.route(`**/api/ops/trading-${name}`, (r) => !answer
          ? r.fulfill({ status: 200, contentType: "text/html", body: "<html>ok</html>" })
          : answer.abort ? r.abort() : r.fulfill(json(answer)));
        await press(page, name);
        const said = page.getByTestId("emergency-result");
        await expect(said).toContainText(name === "kill" ? "KILL" : "HALT");
        await expect(said).toHaveAttribute("data-ok", "false");
        await expect(said).toContainText("press again");
        await expect(said).not.toContainText(/(KILL|HALT) set/);
      }
    });
  }

  test("a stop that is set says what happens to the resting orders, and when", async ({ page }) => {
    await open(page, () => ({ body: st() }));
    await page.getByTestId("rail-controls").locator("summary").click();
    await page.route("**/api/ops/trading-kill", (r) => r.fulfill(json({ body: { ok: true, kill: true, until: at(60), source: "operator" } })));
    await press(page, "kill");
    await expect(page.getByTestId("emergency-result")).toHaveAttribute("data-ok", "true");
    await expect(page.getByTestId("emergency-result")).toContainText("next tick cancels its resting orders");
  });

  test("four fast taps send one KILL", async ({ page }) => {
    await open(page, () => ({ body: st() }));
    await page.getByTestId("rail-controls").locator("summary").click();
    let sent = 0;
    await page.route("**/api/ops/trading-kill", async (r) => {
      sent += 1;
      await new Promise((ok) => setTimeout(ok, 400));
      await r.fulfill(json({ body: { ok: true, kill: true, until: at(60) } }));
    });
    // real pointer events, no pause between them: arm, send, and two more
    await page.getByTestId("emergency-kill").click({ clickCount: 4 });
    await expect(page.getByTestId("emergency-result")).toContainText("KILL set");
    expect(sent).toBe(1);
  });

  test("a halt lift whose answer cannot be read is not a lift", async ({ page }) => {
    await open(page, () => ({ body: st({ operator_halt: { until: at(50), set_at: at(-5) } }) }));
    await page.route("**/api/ops/trading-halt-lift", (r) => r.fulfill({ status: 200, contentType: "text/html", body: "<html>" }));
    await page.getByTestId("halt-lift").click();
    await page.getByTestId("halt-lift-confirm").click();
    await expect(page.getByTestId("emergency-result")).toContainText("Halt lift not confirmed");
    await expect(page.getByTestId("emergency-result")).toHaveAttribute("data-ok", "false");
  });
});

test("a kill lifted: the lift's answer stays, and 'KILL set' does not", async ({ page }) => {
  let killed = false;
  await open(page, () => ({ body: st(killed ? { kill: true, kill_until: at(60) } : {}) }));
  await page.route("**/api/ops/trading-kill", (r) => { killed = true; return r.fulfill(json({ body: { ok: true, until: at(60) } })); });
  await page.route("**/api/ops/trading-kill-lift", (r) => { killed = false; return r.fulfill(json({ body: { ok: true, lifted: true, kill_until: null, env_kill: false } })); });
  await page.getByTestId("rail-controls").locator("summary").click();
  await page.getByTestId("emergency-kill").click();
  await page.getByTestId("emergency-kill").click();
  await expect(page.getByTestId("rail-trading")).toContainText("KILLED");
  await expect(page.getByTestId("emergency-result")).toContainText("KILL set");
  await page.getByRole("button", { name: "Lift operator kill" }).click();
  await page.getByTestId("kill-lift-confirm").click();
  await expect(page.getByTestId("rail-trading")).toContainText("LIVE");
  await page.getByTestId("rail-controls").locator("summary").click();
  await expect(page.getByTestId("kill-lift-result")).toContainText("Operator kill lifted");
  await expect(page.getByTestId("emergency-result")).toHaveCount(0);
});

test.describe("the app away, and back", () => {
  for (const [what, answer, id, words] of [
    ["the app off (Railway's 404)", { status: 404, body: { status: "error", code: 404, message: "Application not found" } }, "ops-error", "The trading app is not answering"],
    ["never reached (502)", { status: 502, body: { error: "proxy_unreachable", detail: "never reached" } }, "ops-error", "The trading app is not answering"],
    ["no database (503)", { status: 503, body: { detail: "the trading agent lives on the live plane" } }, "ops-not-ready", "its database is not connected"],
    ["no signal", { abort: true }, "ops-error", "Nothing answered"],
  ] as [string, Answer, string, string][]) {
    test(`first look, ${what}: said in words, with no need to reload`, async ({ page }) => {
      await open(page, () => answer);
      await expect(page.getByTestId(id)).toContainText(words);
      await expect(page.getByTestId(id)).toContainText("no need to reload or type the token again");
      await expect(page.getByTestId("ops-state")).not.toContainText("reading");
      await expect(page.getByTestId("ops-error").or(page.getByTestId("ops-not-ready"))).not.toContainText("HTTP 0");
    });
  }

  test("ten minutes off, then back: the console opens by itself within a minute, the token still typed", async ({ page }) => {
    await page.clock.install();
    let up = false;
    await page.route("**/api/ops/trading-*", (r) => r.fulfill(json({ status: 503, body: { detail: "x" } })));
    await page.route("**/api/ops/trading-status", (r) => r.fulfill(json(up ? { body: st() } : { status: 502, body: { detail: "down" } })));
    await page.goto("/ops/trading");
    await hydrated(page, true);
    await page.locator("#watch-token").fill(TOKEN);
    await page.clock.runFor(700);
    await expect(page.getByTestId("ops-error")).toBeVisible();
    // each failed read has to land before the next is scheduled
    for (let i = 0; i < 40; i++) {
      await page.clock.runFor(15_000);
      await page.waitForTimeout(25);
    }
    up = true;
    for (let i = 0; i < 4; i++) {
      await page.clock.runFor(15_000);
      await page.waitForTimeout(50);
    }
    await expect(page.getByTestId("ops-console")).toBeVisible({ timeout: 2_000 });
    await expect(page.locator("#watch-token")).toHaveValue(TOKEN);
  });

  test("it goes away while open: after 45 s the rail no longer says LIVE", async ({ page }) => {
    await page.clock.install();
    let up = true;
    await open(page, () => (up ? { body: st() } : { status: 502, body: { detail: "down" } }), true);
    await page.clock.runFor(700);
    await expect(page.getByTestId("rail-trading")).toContainText("LIVE");
    up = false;
    for (let i = 0; i < 5; i++) {
      await page.clock.runFor(12_000);
      await page.waitForTimeout(50);
    }
    await expect(page.getByTestId("rail-trading")).toContainText("NOT CONFIRMED");
    await expect(page.getByTestId("ops-error")).toContainText("The trading app is not answering");
  });
});

test.describe("how old the money is", () => {
  test("before the first tick: last week's figures say so, and are not called today's", async ({ page }) => {
    await open(page, () => ({ body: st({ last_tick: tick(WEEK, "traded"), account_read_at: at(WEEK), account_at: at(WEEK), risk_at: at(WEEK) }) }));
    await expect(page.getByTestId("money-old")).toContainText("not today's");
    await expect(page.getByTestId("cap-today")).toContainText(/last measured day/i);
  });
  test("a fresh read says nothing extra", async ({ page }) => {
    await open(page, () => ({ body: st({ account_read_at: at(-0.2), risk_at: at(-0.2) }) }));
    await expect(page.getByTestId("cap-today")).toContainText(/today/i);
    await expect(page.getByTestId("money-old")).toHaveCount(0);
  });
});

test.describe("the two secret fields on a phone", () => {
  test("16 px, so iPhone Safari does not zoom the page in; the second factor is not a password to save", async ({ page }) => {
    await open(page, () => ({ body: st() }));
    for (const id of ["#watch-token", "#trading-secret"]) {
      expect(await page.locator(id).evaluate((e) => parseFloat(getComputedStyle(e).fontSize)), id).toBeGreaterThanOrEqual(16);
    }
    await expect(page.locator("#trading-secret")).toHaveAttribute("autocomplete", "one-time-code");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  });
  test("clearing the token clears the second factor with it", async ({ page }) => {
    await open(page, () => ({ body: st() }));
    await page.locator("#trading-secret").fill("made-up-second-factor");
    await page.locator("#watch-token").fill("");
    await expect(page.locator("#trading-secret")).toHaveValue("");
  });
});

test("before the first tick the live feed is not called healthy from last week's read", async ({ page }) => {
  const s = st({ last_tick: tick(WEEK, "traded") });
  await open(page, () => ({ body: { ...s, in_play_trading: { ...(s.in_play_trading as Obj), at: at(WEEK) } } }));
  await expect(page.getByTestId("rail-feed")).toContainText("NOT READ YET");
  await expect(page.getByTestId("rail-inplay")).not.toContainText("ACTIVE");
});

test("a drawdown halt says to check the settled markets before how to lift it", async ({ page }) => {
  await open(page, () => ({ body: st({ last_tick: tick(-0.1, "halted"), drawdown: { used: "25.40", limit: "25" },
    halt: { active: true, reason: "drawdown_halt", since: at(-3), rearm: "change TRADING_REARM_TOKEN" } }) }));
  await expect(page.getByTestId("safety-halt")).toContainText("Check that every settled market is counted before lifting it");
  await expect(page.locator('[data-testid="attention-item"][data-id="halt"]')).toContainText(/Check that every settled market.*TRADING_REARM_TOKEN/);
});

test("the hand-over question, its market and its buttons are in view on a phone, wherever the table is scrolled", async ({ page }) => {
  await open(page, () => ({ body: st() }));
  await expect(page.getByTestId("ops-console")).toBeVisible();
  await page.evaluate(() => { window.location.hash = "#portfolio"; });
  await page.getByTestId("book-positions").getByRole("button", { name: /hand/i }).first().click();
  const row = page.getByTestId("book-edit");
  await expect(row).toContainText(/ vs .* · YES/);
  for (const left of [0, 9_999]) {
    await page.getByTestId("book-positions").evaluate((t, x) => { t.parentElement!.scrollLeft = x; }, left);
    for (const el of [row.getByText(/how many of/), page.getByTestId("book-confirm"), page.getByTestId("book-cancel")]) {
      const b = (await el.boundingBox())!;
      expect(b.x, `scrolled ${left}`).toBeGreaterThanOrEqual(0);
      expect(b.x + b.width, `scrolled ${left}`).toBeLessThanOrEqual(375);
    }
  }
});
