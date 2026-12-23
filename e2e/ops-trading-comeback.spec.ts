import { expect, test, type Page } from "@playwright/test";
import { OFFLINE_ANSWER } from "../src/lib/backendOffline";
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
/** what the proxy sends for a stopped app (src/lib/backendOffline.ts), and
 *  the 503 the backend itself sends when its database is off: the CODE tells
 *  them apart, so the words here are swapped on purpose in one test below */
const OFFLINE = { status: 503, body: { ...OFFLINE_ANSWER } };
const DB_OFF = { status: 503, body: { detail: "the trading agent lives on the live plane, which is not configured here" } };
const OUTAGES: [string, Answer][] = [
  ["the app offline (503 backend_unreachable)", OFFLINE],
  ["its database off (503)", DB_OFF],
  ["never reached (502)", { status: 502, body: { error: "proxy_unreachable", detail: "never reached" } }],
  ["no answer in time (504)", { status: 504, body: { error: "backend_timeout", reason: "backend_timeout" } }],
];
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
      await expect(page.getByTestId("safety-trading")).toContainText(
        outcome === "locked_by_another_process" ? "Other copy may be trading" : "On, not trading");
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
    const b = page.getByTestId(`menu-emergency-${name}`);
    await b.click();
    await expect(b).toHaveText(/^Confirm/);
    await b.click();
  };
  for (const [what, answer] of [
    ["a 200 with no end time", { body: { ok: true } }],
    ["a 200 that says ok:false", { body: { ok: false, until: at(60) } }],
    ["a 200 whose body is not JSON", null],
    ["an app without the route (404)", { status: 404, body: { available: false } }],
    ["a 502", { status: 502, body: { error: "proxy_unreachable", detail: "never reached" } }],
    ["a 504", { status: 504, body: { error: "backend_timeout" } }],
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
        const said = page.getByTestId("menu-emergency-result");
        await expect(said).toContainText(name === "kill" ? "KILL" : "HALT");
        await expect(said).toHaveAttribute("data-ok", "false");
        await expect(said).toContainText(/press (KILL|HALT) again/i);
        await expect(said).not.toContainText(/(KILL|HALT) set/);
        await expect(said).toContainText(/NOT (CONFIRMED|SENT|set)/);
      }
    });
  }

  test("a stop that is set says what happens to the resting orders, and when", async ({ page }) => {
    // the status shows a kill once one is sent, as the backend's does: a
    // status that never shows it is said as NOT CONFIRMED (ops-trading-truth)
    let killed = false;
    await open(page, () => ({ body: st(killed ? { kill: true, kill_until: at(60) } : {}) }));
    await page.getByTestId("rail-controls").locator("summary").click();
    await page.route("**/api/ops/trading-kill", (r) => { killed = true; return r.fulfill(json({ body: { ok: true, kill: true, until: at(60), source: "operator" } })); });
    await press(page, "kill");
    await expect(page.getByTestId("menu-emergency-result")).toHaveAttribute("data-ok", "true");
    await expect(page.getByTestId("menu-emergency-result")).toContainText("next tick cancels its resting orders");
  });

  test("four fast taps send one KILL", async ({ page }) => {
    let sent = 0;
    await open(page, () => ({ body: st(sent ? { kill: true, kill_until: at(60) } : {}) }));
    await page.getByTestId("rail-controls").locator("summary").click();
    await page.route("**/api/ops/trading-kill", async (r) => {
      sent += 1;
      await new Promise((ok) => setTimeout(ok, 400));
      await r.fulfill(json({ body: { ok: true, kill: true, until: at(60) } }));
    });
    // real pointer events, no pause between them: arm, send, and two more
    await page.getByTestId("menu-emergency-kill").click({ clickCount: 4 });
    await expect(page.getByTestId("menu-emergency-result")).toContainText("KILL set");
    expect(sent).toBe(1);
  });

  test("a halt lift whose answer cannot be read is not a lift", async ({ page }) => {
    await open(page, () => ({ body: st({ operator_halt: { until: at(50), set_at: at(-5) } }) }));
    await page.route("**/api/ops/trading-halt-lift", (r) => r.fulfill({ status: 200, contentType: "text/html", body: "<html>" }));
    await page.getByTestId("halt-lift").click();
    await page.getByTestId("halt-lift-confirm").click();
    await expect(page.getByTestId("emergency-result")).toContainText("Lift not confirmed. The trader may be running again.");
    await expect(page.getByTestId("emergency-result")).toHaveAttribute("data-ok", "false");
  });
});

test("a kill lifted: the lift's answer stays, and 'KILL set' does not", async ({ page }) => {
  let killed = false;
  await open(page, () => ({ body: st(killed ? { kill: true, kill_until: at(60), last_tick: tick(-0.1, "killed") } : {}) }));
  await page.route("**/api/ops/trading-kill", (r) => { killed = true; return r.fulfill(json({ body: { ok: true, until: at(60) } })); });
  await page.route("**/api/ops/trading-kill-lift", (r) => { killed = false; return r.fulfill(json({ body: { ok: true, lifted: true, kill_until: null, env_kill: false } })); });
  await page.getByTestId("rail-controls").locator("summary").click();
  await page.getByTestId("menu-emergency-kill").click();
  await page.getByTestId("menu-emergency-kill").click();
  await expect(page.getByTestId("rail-trading")).toContainText("KILLED");
  await expect(page.getByTestId("emergency-result")).toContainText("KILL set");
  await page.getByTestId("kill-lift").getByRole("button", { name: "Lift operator kill" }).click();
  await page.getByTestId("kill-lift-confirm").click();
  await expect(page.getByTestId("rail-trading")).toContainText("LIVE");
  await page.getByTestId("rail-controls").locator("summary").click();
  await expect(page.getByTestId("menu-kill-lift-result")).toContainText("Operator kill lifted");
  await expect(page.getByTestId("menu-emergency-result")).toHaveCount(0);
});

test.describe("the app away, and back", () => {
  for (const [what, answer, id, words] of [
    ["the app offline (503 backend_unreachable)", OFFLINE, "ops-error", "The trading app is offline"],
    ["too slow (504)", { status: 504, body: { error: "backend_timeout" } }, "ops-error", "The trading app is not answering"],
    ["never reached (502)", { status: 502, body: { error: "proxy_unreachable", detail: "never reached" } }, "ops-error", "The trading app is not answering"],
    ["no database (503)", { status: 503, body: { detail: "the trading agent lives on the live plane" } }, "ops-not-ready", "usually its database is not connected"],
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

  for (const [what, answer] of OUTAGES) {
    test(`${what} for ten minutes, then back: the console opens by itself within a minute, the token still typed`, async ({ page }) => {
      await page.clock.install();
      let up = false;
      await open(page, () => (up ? { body: st() } : answer), true);
      await page.clock.runFor(700);
      await expect(page.getByTestId("ops-error").or(page.getByTestId("ops-not-ready"))).toBeVisible();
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

    test(`${what} with the console open: every read says so, a stop is not claimed, and all of it comes back`, async ({ page }) => {
      await page.clock.install();
      let up = true;
      const now = (good: unknown): Answer => (up ? { body: good } : answer);
      const said = page.getByTestId("ops-error").or(page.getByTestId("ops-not-ready"));
      await open(page, () => now(st()), true);
      for (const [n, good] of [["book", qaBook()], ["candidates", qaCandidates()], ["ledger**", qaLedger()]] as const) {
        await page.route(`**/api/ops/trading-${n}`, (r) => r.fulfill(json(now(good))));
      }
      const posts: string[] = [];
      for (const n of ["kill", "halt"]) {
        await page.route(`**/api/ops/trading-${n}`, (r) => { posts.push(n); return r.fulfill(json(answer)); });
      }
      await page.clock.runFor(700);
      await expect(page.getByTestId("rail-trading")).toContainText("LIVE");
      up = false;
      for (let i = 0; i < 10; i++) {
        await page.clock.runFor(8_000);
        await page.waitForTimeout(40);
      }
      await expect(said).toBeVisible();
      // the two 503s: only a database that is off is "not ready"
      await expect(page.getByTestId("ops-not-ready")).toHaveCount(answer === DB_OFF ? 1 : 0);
      await expect(page.getByTestId("rail-trading")).toContainText("NOT CONFIRMED");
      for (const id of ["candidates-error", "book-error", "ledger-error"]) {
        await expect(page.locator(`[data-testid="attention-item"][data-id="${id}"]`)).toContainText(`HTTP ${answer.status}`);
      }
      for (const name of ["kill", "halt"] as const) {
        const b = page.getByTestId(`emergency-${name}`);
        await expect(b, "a stop can still be pressed").toBeEnabled();
        await b.click();
        await b.click();
        await expect(page.getByTestId("emergency-result")).toContainText(
          answer === OFFLINE ? `${name.toUpperCase()} NOT SENT: the trading app is offline` : `${name.toUpperCase()} NOT CONFIRMED`);
        await expect(page.getByTestId("emergency-result")).toHaveAttribute("data-ok", "false");
      }
      expect(posts).toEqual(["kill", "halt"]);
      up = true;
      for (let i = 0; i < 9; i++) {
        await page.clock.runFor(8_000);
        await page.waitForTimeout(40);
      }
      await expect(said).toHaveCount(0);
      await expect(page.getByTestId("rail-trading")).not.toContainText("NOT CONFIRMED");
      // the ledger's own cadence is a minute, and it may just have failed:
      // its turn comes at most a minute later
      await expect.poll(async () => {
        await page.clock.runFor(8_000);
        return page.locator('[data-testid="attention-item"][data-id$="-error"]').count();
      }, { intervals: [50], timeout: 10_000 }).toBe(0);
      await expect(page.locator("#watch-token")).toHaveValue(TOKEN);
    });
  }

  test("the code decides, never the words", async ({ page }) => {
    let body: Obj = { error: "backend_unreachable", detail: "the live plane is not configured here" };
    await open(page, () => ({ status: 503, body }));
    await expect(page.getByTestId("ops-error")).toContainText("The trading app is offline");
    body = { detail: "the server is offline right now" };
    await page.reload();
    await hydrated(page);
    await page.locator("#watch-token").fill(TOKEN);
    await expect(page.getByTestId("ops-not-ready")).toContainText("usually its database");
  });

  test("lifts, a hand-over and a competition switch pressed while it is offline: said as not sent", async ({ page }) => {
    await open(page, () => ({ body: st({ kill: true, kill_until: at(60), operator_halt: { until: at(50), set_at: at(-5) } }) }));
    for (const n of ["kill-lift", "halt-lift", "handover", "careful"]) {
      await page.route(`**/api/ops/trading-${n}`, (r) => r.fulfill(json(OFFLINE)));
    }
    await page.getByTestId("halt-lift").click();
    await page.getByTestId("halt-lift-confirm").click();
    await expect(page.getByTestId("emergency-result")).toContainText("Halt lift NOT SENT");
    await expect(page.getByTestId("emergency-result")).not.toContainText("HALTED");
    await page.getByTestId("kill-lift").getByRole("button", { name: "Lift operator kill" }).click();
    await page.getByTestId("kill-lift-confirm").click();
    await expect(page.getByTestId("kill-lift-result")).toContainText("not sent — the trading app is offline");
    await page.evaluate(() => { window.location.hash = "#portfolio"; });
    await page.getByTestId("book-positions").getByRole("button", { name: /hand/i }).first().click();
    await page.getByTestId("book-confirm").click();
    await expect(page.getByTestId("book-outcome")).toContainText("not sent — the trading app is offline");
    await page.evaluate(() => { window.location.hash = "#model"; });
    await page.getByTestId("careful-comp").first().click();
    await expect(page.getByTestId("careful-said")).toContainText("was not sent: the trading app is offline");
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
    halt: { active: true, reason: "drawdown_halt", since: at(-3), rearm: "change TRADING_REARM_TOKEN to a value never used before" } }) }));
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

test.describe("the emergency buttons are always one tap away", () => {
  const halt = (reason: string) => ({ halt: { active: true, reason, since: at(-3), rearm: "x" }, last_tick: tick(-0.1, "halted") });
  const STATES: [string, Obj][] = [
    ["before the first tick", { last_tick: tick(WEEK, "traded") }],
    ...["fill_gap_open", "pnl_unreadable", "reconcile_failed", "journal_unwritable", "locked_by_another_process",
      "halted", "some_new_code"].map((o): [string, Obj] => [o, { last_tick: tick(-0.1, o) }]),
    ["kill unreadable", { kill: true, kill_until: null, kill_unreadable: true, last_tick: tick(-0.1, "killed") }],
    ["a kill", { kill: true, kill_until: at(42), last_tick: tick(-0.1, "killed") }],
    ["an operator halt", { operator_halt: { until: at(50), set_at: at(-5) } }],
    ["a drawdown halt", halt("drawdown_halt")],
    ["a daily loss halt", halt("daily_loss_halt")],
    ["trading disabled", { enabled: false, last_tick: tick(WEEK, "traded") }],
    ["trading", {}],
  ];
  for (const width of [375, 320]) {
    test(`${width}x667, every state: Controls in view with no scrolling, KILL one tap behind it`, async ({ page }) => {
      test.setTimeout(120_000);
      await page.setViewportSize({ width, height: 667 });
      let status: Obj = st();
      await open(page, () => ({ body: status }));
      const box = async (id: string) => (await page.getByTestId(id).boundingBox())!;
      for (const [what, over] of STATES) {
        status = st({ ...over, version: `state: ${what}` });
        // a new token is a new read at once: no waiting out the cadence
        await page.locator("#watch-token").fill(`${TOKEN}-${what}`);
        await expect(page.getByText(`state: ${what} ·`), "this state is the one drawn").toHaveCount(1);
        // open for every state but trading itself: the case that hid Controls
        await expect(page.getByTestId("ops-safety"), what).toHaveCount(what === "trading" ? 0 : 1);
        await page.evaluate(() => window.scrollTo(0, 0));
        const c = page.getByTestId("rail-controls").locator("summary");
        await expect(c, what).toBeInViewport({ ratio: 1 });
        const b = (await c.boundingBox())!;
        expect(b.x + b.width, what).toBeLessThanOrEqual(width);
        // the pills give way, never the button
        expect((await box("rail-trading")).x, what).toBeLessThan(b.x);
        await c.click();
        const kill = page.getByTestId("menu-emergency-kill");
        await expect(kill, what).toBeInViewport({ ratio: 1 });
        await expect(kill, what).toBeEnabled();
        await expect(page.getByTestId("menu-emergency-halt"), what).toBeInViewport({ ratio: 1 });
        await c.click();
        await expect(kill, what).toBeHidden();
        // no id twice on the page
        expect(await page.evaluate(() => {
          const ids = [...document.querySelectorAll('[data-testid*="emergency"], [data-testid*="kill-lift"], [data-testid*="halt-lift"], [data-testid*="ops-stop"]')]
            .map((e) => e.getAttribute("data-testid")!);
          const dom = [...document.querySelectorAll("[id]")].map((e) => e.id);
          return [ids, dom].flatMap((l) => l.filter((x, i) => l.indexOf(x) !== i));
        }), what).toEqual([]);
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    });
  }

  test("two copies, one state: armed in one is armed in the other, one send, one answer", async ({ page }) => {
    const sent: unknown[] = [];
    await open(page, () => ({ body: st({ last_tick: tick(-0.1, "fill_gap_open"),
      ...(sent.length ? { kill: true, kill_until: at(1440) } : {}) }) }));
    let answer: () => void = () => {};
    await page.route("**/api/ops/trading-kill", async (r) => {
      sent.push(r.request().postDataJSON());
      await new Promise<void>((ok) => { answer = ok; });
      await r.fulfill(json({ body: { ok: true, kill: true, until: at(1440) } }));
    });
    const panel = page.getByTestId("emergency-kill");
    const menu = page.getByTestId("menu-emergency-kill");
    await page.getByTestId("rail-controls").locator("summary").click();
    // the length is one choice
    await page.getByTestId("menu-emergency-dur-day").click();
    await expect(page.getByTestId("emergency-dur-day")).toHaveAttribute("data-checked", "true");
    await menu.click();
    await expect(menu).toHaveText(/^Confirm KILL/);
    await expect(panel).toHaveText(/^Confirm KILL/);
    // both let go together after five seconds
    await expect(panel).toHaveText("KILL", { timeout: 7_000 });
    await expect(menu).toHaveText("KILL");
    expect(sent).toEqual([]);
    // armed in the menu, sent from the panel: both wait, neither can send again
    await menu.click();
    await panel.click();
    await expect(menu).toHaveText("Sending KILL…");
    await expect(menu).toBeDisabled();
    await expect(panel).toBeDisabled();
    await expect.poll(() => sent.length).toBe(1);
    await page.evaluate(() => {
      for (const id of ["emergency-kill", "menu-emergency-kill"]) {
        const b = document.querySelector<HTMLButtonElement>(`[data-testid="${id}"]`)!;
        b.disabled = false;
        b.click();
      }
    });
    answer();
    await expect(page.getByTestId("emergency-result")).toContainText("KILL set");
    await expect(page.getByTestId("menu-emergency-result")).toContainText("KILL set");
    await expect(panel).toHaveText("KILL");
    await expect(menu).toHaveText("KILL");
    expect(sent).toEqual([{ minutes: 1440 }]);
  });

  test("two copies of a lift: one question, one send", async ({ page }) => {
    await open(page, () => ({ body: st({ kill: true, kill_until: at(60), operator_halt: { until: at(50), set_at: at(-5) } }) }));
    const sent: string[] = [];
    for (const n of ["kill-lift", "halt-lift"]) {
      await page.route(`**/api/ops/trading-${n}`, async (r) => {
        sent.push(n);
        await new Promise((ok) => setTimeout(ok, 300));
        await r.fulfill(json({ status: 403, body: { detail: "operator credentials required" } }));
      });
    }
    await page.getByTestId("rail-controls").locator("summary").click();
    await page.getByTestId("menu-halt-lift").click();
    await expect(page.getByTestId("halt-lift-confirm")).toBeVisible();
    await page.getByTestId("halt-lift-confirm").click();
    await expect(page.getByTestId("emergency-result")).toContainText("Halt lift refused");
    await expect(page.getByTestId("menu-halt-lift-confirm")).toHaveCount(0);
    await page.getByTestId("kill-lift").getByRole("button", { name: "Lift operator kill" }).click();
    await expect(page.getByTestId("menu-kill-lift-confirm")).toHaveCount(1);
    await page.getByTestId("kill-lift-confirm").click();
    await expect(page.getByTestId("kill-lift-result")).toContainText("token rejected");
    await expect(page.getByTestId("menu-kill-lift-confirm")).toHaveCount(0);
    expect(sent).toEqual(["halt-lift", "kill-lift"]);
  });
});
