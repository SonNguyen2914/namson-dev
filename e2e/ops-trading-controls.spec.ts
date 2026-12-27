import { expect, test, type Page } from "@playwright/test";
import { hydrated, view } from "./operator-console";
import { at, qaBook, qaCandidates, qaLedger, qaStatusWithCareful } from "./console-fixtures";
import { SEND_MS, cannotBeSent } from "../src/lib/consoleSend";
import { secretNotSent } from "../src/lib/tradingSecondFactor";
import { steadyClock } from "../src/lib/consoleTime";
import { answerNow, describeEmergency, minutesToDayEnd } from "../src/components/console/Emergency";

// THE CONTROLS THEMSELVES (2026-12-22, for the owner's yes): KILL and HALT
// without a status, 24 hours first, the buttons 44 px; a lift's question that
// lapses; a limit on every send; the second factor dropped on leaving.
// Hermetic: every read and POST is page.route'd, tokens made up.

type Obj = Record<string, unknown>;
type Answer = { status?: number; body?: unknown };
const TOKEN = "controls-token-made-up";
const json = (a: Answer) => ({ status: a.status ?? 200, contentType: "application/json", body: JSON.stringify(a.body ?? null) });
const st = (over: Obj = {}): Obj => qaStatusWithCareful({ operator_halt: { until: null, set_at: null }, ...over });

async function type(page: Page, status: () => Answer | "hang", fakeClock = false) {
  await page.route("**/api/ops/trading-status", (r) => {
    const a = status();
    return a === "hang" ? undefined : r.fulfill(json(a));
  });
  await page.route("**/api/ops/trading-book", (r) => r.fulfill(json({ body: qaBook() })));
  await page.route("**/api/ops/trading-candidates", (r) => r.fulfill(json({ body: qaCandidates() })));
  await page.route("**/api/ops/trading-ledger**", (r) => r.fulfill(json({ body: qaLedger() })));
  await page.goto("/ops/trading");
  await hydrated(page, fakeClock);
  await page.locator("#watch-token").fill(TOKEN);
  if (fakeClock) await page.clock.runFor(700);
}
/** the page is put away, or looked at again */
async function see(page: Page, state: "hidden" | "visible") {
  await page.evaluate((v) => {
    Object.defineProperty(document, "visibilityState", { value: v, configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
  }, state);
}
async function capture(page: Page, route: string, answer: () => Answer) {
  const sent: { body: unknown; headers: Record<string, string> }[] = [];
  await page.route(`**/api/ops/${route}`, (r) => {
    sent.push({ body: r.request().postDataJSON(), headers: r.request().headers() });
    return r.fulfill(json(answer()));
  });
  return sent;
}

test.use({ viewport: { width: 375, height: 667 } });

test.describe("the stops do not wait for the status (H6)", () => {
  for (const [what, answer] of [
    ["502", { status: 502, body: { error: "proxy_unreachable", detail: "never reached" } }],
    ["500", { status: 500, body: { detail: "status fell over" } }],
    ["503 not ready", { status: 503, body: { detail: "the live plane is not configured" } }],
  ] as [string, Answer][]) {
    test(`status ${what}: KILL and HALT send, two presses each, never with the second factor`, async ({ page }) => {
      await type(page, () => answer);
      await page.locator("#trading-secret").fill("made-up-second-factor");
      const stops = page.getByTestId("stops-only");
      await expect(stops).toBeVisible();
      // before any scroll or press, both buttons whole on the screen at once,
      // and above the words and the lengths
      expect(await page.evaluate(() => window.scrollY)).toBe(0);
      const top = async (id: string) => (await page.getByTestId(id).boundingBox())!;
      for (const id of ["emergency-kill", "emergency-halt"]) {
        const b = await top(id);
        expect(b.y, id).toBeGreaterThanOrEqual(0);
        expect(b.y + b.height, id).toBeLessThanOrEqual(667);
        expect(b.y, id).toBeLessThan((await top("emergency-dur-hour")).y);
      }
      for (const name of ["kill", "halt"]) {
        const sent = await capture(page, `trading-${name}`, () => ({ body: { ok: true, until: at(1440) } }));
        const b = page.getByTestId(`emergency-${name}`);
        await expect(b).toBeInViewport({ ratio: 1 });
        await b.click();
        await expect(b).toHaveText(/^Confirm/);
        expect(sent).toEqual([]);
        await b.click();
        await expect(page.getByTestId("emergency-result")).toContainText(`${name.toUpperCase()} set — until`);
        expect(sent).toHaveLength(1);
        expect(sent[0].body).toEqual({ minutes: 1440 });
        expect(sent[0].headers["x-admin-token"]).toBe(TOKEN);
        expect(sent[0].headers["x-trading-operator-secret"]).toBeUndefined();
      }
      // nothing that raises risk is offered blind
      await expect(page.getByRole("button", { name: /lift/i })).toHaveCount(0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
    });
  }

  test("a HALT answered 404 while nothing can be read can be pressed again", async ({ page }) => {
    await type(page, () => ({ status: 404, body: {} }));
    const sent = await capture(page, "trading-halt", () => ({ status: 404, body: { available: false } }));
    const halt = page.getByTestId("emergency-halt");
    for (const n of [1, 2]) {
      await halt.click();
      await halt.click();
      await expect.poll(() => sent.length).toBe(n);
      await expect(page.getByTestId("emergency-result")).toContainText("HALT was NOT set");
      await expect(halt).toHaveText("HALT");
      await expect(halt).toBeEnabled();
    }
  });

  test("a status that never answers: offered after five seconds", async ({ page }) => {
    await page.clock.install();
    await type(page, () => "hang", true);
    await expect(page.getByTestId("stops-only")).toHaveCount(0);
    await page.clock.runFor(5_500);
    await expect(page.getByTestId("emergency-kill")).toBeEnabled();
  });

  test("the answer is still there when the console opens; a refused token is offered nothing", async ({ page }) => {
    await page.clock.install();
    let status: Answer = { status: 502, body: {} };
    await type(page, () => status, true);
    await capture(page, "trading-kill", () => ({ status: 504, body: { error: "backend_timeout" } }));
    await page.getByTestId("emergency-kill").click();
    await page.getByTestId("emergency-kill").click();
    await expect(page.getByTestId("emergency-result")).toContainText("KILL NOT CONFIRMED");
    status = { body: st() };
    await page.clock.runFor(61_000);
    await expect(page.getByTestId("ops-console")).toBeVisible();
    // its Controls menu is open by itself: a calm pill must not be all he sees
    await expect(page.getByTestId("menu-emergency-result")).toBeVisible();
    await expect(page.getByTestId("menu-emergency-result")).toContainText("KILL NOT CONFIRMED");
    await expect(page.getByTestId("menu-emergency-result")).toContainText("If the first pill is not");
    // clearing the token clears it
    status = { status: 403, body: { detail: "operator credentials required" } };
    await page.locator("#watch-token").fill("");
    await page.locator("#watch-token").fill("another");
    await page.clock.runFor(700);
    await expect(page.getByTestId("ops-refused")).toBeVisible();
    await expect(page.getByTestId("stops-only")).toHaveCount(0);
    await expect(page.getByText("KILL NOT CONFIRMED")).toHaveCount(0);
  });
});

test("24 hours is chosen first; KILL, HALT, the lengths and the lifts' own buttons measure 44 px (M2)", async ({ page }) => {
  await type(page, () => ({ body: st({ kill: true, kill_until: at(300), operator_halt: { until: at(300), set_at: at(-5) } }) }));
  const sent = await capture(page, "trading-kill", () => ({ body: { ok: true, until: at(1440) } }));
  await page.getByTestId("rail-controls").locator("summary").click();
  await expect(page.getByTestId("menu-emergency-dur-day")).toHaveAttribute("data-checked", "true");
  const measure = async (ids: string[]) => {
    for (const id of ids) {
      const b = (await page.getByTestId(`menu-${id}`).boundingBox())!;
      expect(b.height, id).toBeGreaterThanOrEqual(44);
      expect(b.width, id).toBeGreaterThanOrEqual(44);
    }
  };
  await measure(["emergency-kill", "emergency-halt", "emergency-dur-hour", "emergency-dur-today", "emergency-dur-day", "halt-lift"]);
  await page.getByTestId("menu-halt-lift").click();
  await measure(["halt-lift-confirm"]);
  await expect(page.getByTestId("menu-halt-lift-confirm")).toHaveText("Confirm: lift HALT");
  await page.getByTestId("menu-kill-lift").getByRole("button", { name: "Lift operator kill" }).click();
  await measure(["kill-lift-confirm", "kill-lift-cancel"]);
  await expect(page.getByTestId("menu-kill-lift-confirm")).toHaveText("Confirm: lift KILL");
  // one question at a time
  await expect(page.getByTestId("menu-halt-lift-confirm")).toHaveCount(0);
  await page.getByTestId("menu-emergency-kill").click();
  await page.getByTestId("menu-emergency-kill").click();
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0].body).toEqual({ minutes: 1440 });
});

test.describe("a lift's question lapses (M6)", () => {
  const both = (kill = at(300), halt = at(300)) => st({ kill: true, kill_until: kill, operator_halt: { until: halt, set_at: at(-5) } });
  const LIFTS = ["kill", "halt"] as const;
  const ask = async (page: Page, of: "kill" | "halt") => {
    await (of === "kill" ? page.getByTestId("kill-lift").getByRole("button", { name: "Lift operator kill" })
      : page.getByTestId("halt-lift")).click();
    await expect(page.getByTestId(`${of}-lift-confirm`)).toBeVisible();
  };
  test("after 15 seconds, and when the page is hidden; nothing is sent", async ({ page }) => {
    await page.clock.install();
    const s = both();
    await type(page, () => ({ body: s }), true);
    const sent = [await capture(page, "trading-kill-lift", () => ({})), await capture(page, "trading-halt-lift", () => ({}))];
    for (const of of LIFTS) {
      const q = page.getByTestId(`${of}-lift-confirm`);
      await ask(page, of);
      await page.clock.runFor(12_000);
      await expect(q).toBeVisible();
      await page.clock.runFor(4_000);
      await expect(q).toHaveCount(0);
      await ask(page, of);
      await see(page, "hidden");
      await expect(q).toHaveCount(0);
      await see(page, "visible");
    }
    expect(sent.flat()).toEqual([]);
  });
  test("when the stop it was asked of changes, and not when the other does", async ({ page }) => {
    await page.clock.install();
    let k = at(300);
    const h = at(300);
    await type(page, () => ({ body: both(k, h) }), true);
    for (const [of, left] of [["kill", 0], ["halt", 1]] as const) {
      await ask(page, of);
      k = at(of === "kill" ? 900 : 1_000);
      // another token is a new read at once
      await page.locator("#watch-token").fill(`${TOKEN}-${of}`);
      await page.clock.runFor(700);
      await expect(page.getByTestId("rail-kill")).toContainText("ACTIVE");
      await page.clock.runFor(300);
      await expect(page.getByTestId(`${of}-lift-confirm`)).toHaveCount(left);
    }
  });
});

test("no send waits for ever: lifts, a hand-over and a switch give up after 20 seconds (M7)", async ({ page }) => {
  // AbortSignal.timeout runs on the browser's own clock: shortened here, and
  // the length each send asked for is checked
  await page.addInitScript(() => {
    const real = AbortSignal.timeout.bind(AbortSignal);
    const asked: number[] = [];
    (window as unknown as { asked: number[] }).asked = asked;
    AbortSignal.timeout = (ms: number) => { asked.push(ms); return real(300); };
  });
  await type(page, () => ({ body: st({ kill: true, kill_until: at(300), operator_halt: { until: at(300), set_at: at(-5) } }) }));
  for (const n of ["kill-lift", "halt-lift", "handover", "careful"]) {
    await page.route(`**/api/ops/trading-${n}`, () => { /* never answered */ });
  }
  await page.getByTestId("halt-lift").click();
  await page.getByTestId("halt-lift-confirm").click();
  await expect(page.getByTestId("emergency-result")).toContainText("Lift not confirmed");
  await page.getByTestId("kill-lift").getByRole("button", { name: "Lift operator kill" }).click();
  await page.getByTestId("kill-lift-confirm").click();
  await expect(page.getByTestId("kill-lift-result")).toContainText("Lift not confirmed");
  await view(page, "#portfolio");
  await page.getByTestId("hand-over").first().click();
  await page.getByTestId("book-confirm").click();
  await expect(page.getByTestId("book-outcome")).toContainText("no answer");
  await view(page, "#model");
  await page.getByTestId("careful-comp").first().click();
  await expect(page.getByTestId("careful-said")).toContainText("may have changed");
  await expect(page.getByTestId("careful-comp").first()).toBeEnabled();
  expect(await page.evaluate(() => (window as unknown as { asked: number[] }).asked)).toEqual([SEND_MS, SEND_MS, SEND_MS, SEND_MS]);
  expect(SEND_MS).toBe(20_000);
});

test("leaving the page drops the second factor and keeps the token", async ({ page }) => {
  await type(page, () => ({ body: st() }));
  await expect(page.getByTestId("ops-console")).toBeVisible();
  await page.locator("#trading-secret").fill("made-up-second-factor");
  // the logo's client-side hop: the same tab, the same app shell
  await page.getByTestId("home-logo").first().click();
  await expect(page.locator("#trading-secret")).toHaveCount(0);
  await page.goBack();
  await expect(page.locator("#watch-token")).toHaveValue(TOKEN);
  await expect(page.locator("#trading-secret")).toHaveValue("");
});

// ONE PERSON, AT NIGHT, ON A PHONE (2026-12-22): the five parts read together.
test.describe("the joined page in an emergency", () => {
  test("words: no pill is named where there is none; no stop of one minute; what cannot be sent", () => {
    for (const kind of ["kill", "halt"] as const) {
      const NAME = kind.toUpperCase();
      const said = { ...describeEmergency(kind, 504, null), about: kind, at: 1_000, seen: false };
      const blind = answerNow(said, {}, 0, 2_000)!;
      expect(blind).toEqual({ ok: false, text: `${NAME} NOT CONFIRMED: no answer in time. This page cannot show whether it holds. Press ${NAME} again, or set TRADING_KILL = true on Railway.` });
      expect(blind.text.length).toBeLessThanOrEqual(165);
      // once a status was read there is a pill
      expect(answerNow(said, st(), 2_000, 3_000)!.text).toContain("If the first pill is not");
    }
    const now = Date.now();
    const day = (ms: number) => ({ trading_day: { ends_at: new Date(now + ms).toISOString() } });
    expect(minutesToDayEnd(day(90 * 60_000), now)).toBe(90);
    expect(minutesToDayEnd(day(-60_000), now), "an old status: that day is over").toBeNull();
    for (const bad of ["\u201cabc\u201d", "ab\u200bc", "a\nb"]) {
      expect(cannotBeSent(bad)).toBe(true);
      expect(secretNotSent(bad)).toContain("Nothing was changed");
    }
    for (const good of ["", " abc ", "a b~!"]) {
      expect(cannotBeSent(good)).toBe(false);
      expect(secretNotSent(good)).toBeNull();
    }
  });

  test("a status that comes back between the two presses does not move the page away", async ({ page }) => {
    let status: Answer | "hang" = { status: 502, body: {} };
    await type(page, () => status);
    const sent = await capture(page, "trading-kill", () => ({ status: 503,
      body: { ok: false, error: "not_confirmed", pending: { until: at(1440) } } }));
    const kill = page.getByTestId("emergency-kill");
    await expect(kill).toBeEnabled();
    let served = 0;
    await page.route("**/api/ops/trading-status", (r) => { served += 1; return r.fulfill(json({ body: st() })); });
    status = { body: st() };
    // another token of the same operator: the status is asked at once
    await page.locator("#watch-token").fill(`${TOKEN}-2`);
    await kill.click();
    await expect.poll(() => served).toBeGreaterThan(0);
    await expect(kill).toHaveText(/^Confirm KILL/);
    await expect(page.getByTestId("ops-console")).toHaveCount(0);
    // and it no longer says that the status could not be read
    await expect(page.getByTestId("stops-only")).toContainText("The status is back");
    await expect(page.getByTestId("stops-only")).not.toContainText("could not be read");
    await kill.click();
    await expect.poll(() => sent.length).toBe(1);
    // then the console, with what the press answered in sight
    await expect(page.getByTestId("ops-console")).toBeVisible();
    await expect(page.getByTestId("menu-emergency-result")).toBeVisible();
    await expect(page.getByTestId("menu-emergency-result")).toHaveAttribute("data-ok", "false");
  });

  test("a HALT that is set does not hide a KILL that is not saved", async ({ page }) => {
    await type(page, () => ({ status: 502, body: {} }));
    let kill: Answer = { status: 503, body: { ok: false, error: "not_confirmed", pending: { until: at(1440) } } };
    await capture(page, "trading-kill", () => kill);
    await capture(page, "trading-halt", () => ({ body: { ok: true, until: at(1440) } }));
    const press = async (n: string) => { for (let i = 0; i < 2; i++) await page.getByTestId(`emergency-${n}`).click(); };
    await press("kill");
    await expect(page.getByTestId("emergency-result")).toContainText("KILL IS NOT SAVED");
    await press("halt");
    await expect(page.getByTestId("emergency-result")).toContainText("HALT set — until");
    await expect(page.getByTestId("emergency-kill-open")).toContainText("KILL IS NOT SAVED");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
    kill = { body: { ok: true, until: at(1440) } };
    await press("kill");
    await expect(page.getByTestId("emergency-result")).toContainText("KILL set — until");
    await expect(page.getByTestId("emergency-kill-open")).toHaveCount(0);
  });

  test("'until end of today' chosen, then no status: KILL still works, for 24 hours", async ({ page }) => {
    let status: Answer = { body: st() };
    await type(page, () => status);
    await page.getByTestId("rail-controls").locator("summary").click();
    await page.getByTestId("menu-emergency-dur-today").click();
    status = { status: 403, body: { detail: "operator credentials required" } };
    await page.locator("#watch-token").fill("wrong");
    await expect(page.getByTestId("ops-refused")).toBeVisible();
    status = { status: 502, body: {} };
    await page.locator("#watch-token").fill(TOKEN);
    const sent = await capture(page, "trading-kill", () => ({ body: { ok: true, until: at(1440) } }));
    await expect(page.getByTestId("emergency-dur-day")).toHaveAttribute("data-checked", "true");
    await page.getByTestId("emergency-kill").click();
    await page.getByTestId("emergency-kill").click();
    await expect.poll(() => sent.length).toBe(1);
    expect(sent[0].body).toEqual({ minutes: 1440 });
  });

  test("a refused token corrected while the status hangs: the stops after five seconds", async ({ page }) => {
    await page.clock.install();
    let status: Answer | "hang" = { status: 403, body: { detail: "operator credentials required" } };
    await type(page, () => status, true);
    await expect(page.getByTestId("ops-refused")).toBeVisible();
    status = "hang";
    await page.locator("#watch-token").fill(`${TOKEN}-2`);
    await page.clock.runFor(700);
    await expect(page.getByTestId("ops-refused")).toHaveCount(0);
    await page.clock.runFor(5_500);
    await expect(page.getByTestId("emergency-kill")).toBeEnabled();
  });

  test("HALT answered 404, then no status at all: it is offered again within a minute", async ({ page }) => {
    await page.clock.install();
    let status: Answer = { body: st() };
    await type(page, () => status, true);
    await expect(page.getByTestId("ops-console")).toBeVisible();
    await page.getByTestId("rail-controls").locator("summary").click();
    await capture(page, "trading-halt", () => ({ status: 404, body: { available: false } }));
    status = { status: 404, body: {} };
    const halt = page.getByTestId("menu-emergency-halt");
    await halt.click();
    await halt.click();
    await expect(page.getByTestId("menu-emergency-result")).toContainText("HALT was NOT set");
    await expect(halt).toBeDisabled();
    await page.clock.runFor(50_000);
    await expect(halt).toBeEnabled();
  });

  test("one double tap on a lift sends nothing; pressing a stop takes the question back", async ({ page }) => {
    await page.clock.install();
    await type(page, () => ({ body: st({ kill: true, kill_until: at(300), operator_halt: { until: at(300), set_at: at(-5) } }) }), true);
    await expect(page.getByTestId("ops-console")).toBeVisible();
    // the page's clock stands still: the half second has not passed
    await page.clock.pauseAt(await page.evaluate(() => Date.now()) + 10_000);
    const lifts = [await capture(page, "trading-kill-lift", () => ({})), await capture(page, "trading-halt-lift", () => ({}))];
    for (const of of ["kill", "halt"]) {
      await (of === "kill" ? page.getByTestId("kill-lift").getByRole("button", { name: "Lift operator kill" })
        : page.getByTestId("halt-lift")).click();
      const confirm = page.getByTestId(`${of}-lift-confirm`);
      await expect(confirm).toBeDisabled();
      await confirm.click({ force: true });
      await page.clock.runFor(600);
      await expect(confirm).toBeEnabled();
      await page.getByTestId("emergency-kill").click();
      await expect(page.getByTestId("emergency-kill")).toHaveText(/^Confirm KILL/);
      await expect(confirm).toHaveCount(0);
      await page.clock.runFor(5_100);
      await expect(page.getByTestId("emergency-kill")).toHaveText("KILL");
    }
    expect(lifts.flat()).toEqual([]);
  });

  test("a secret that cannot be sent: the lift says so, and not that the trader may be running", async ({ page }) => {
    await type(page, () => ({ body: st({ kill: true, kill_until: at(300) }) }));
    const sent = await capture(page, "trading-kill-lift", () => ({}));
    await expect(page.getByTestId("ops-console")).toBeVisible();   // it draws the field anew
    await page.locator("#trading-secret").fill("\u201cmade-up\u201d");
    await page.getByTestId("kill-lift").getByRole("button", { name: "Lift operator kill" }).click();
    await page.getByTestId("kill-lift-confirm").click();
    await expect(page.getByTestId("kill-lift-result")).toContainText("Not sent: the trading secret has a character");
    expect(sent).toEqual([]);
  });
});

// WHAT THE REVIEW OF THE JOINED PAGE ASKED FOR (2026-12-22)
test.describe("the answer finds him", () => {
  // Safety & control is drawn for this one, and not for a normal status
  const odd = () => st({ last_tick: { at: at(-0.1), outcome: "fill_gap_open" } });
  const kill = (page: Page, idp = "") => page.getByTestId(`${idp}emergency-kill`);
  /** another token is a new read at once */
  async function readAgain(page: Page, n: number) {
    const answered = page.waitForResponse("**/api/ops/trading-status");
    await page.locator("#watch-token").fill(`${TOKEN}-${n}`);
    await answered;
  }

  test("the panel does not fold between the two presses, nor after a KILL that failed", async ({ page }) => {
    let status = odd();
    await type(page, () => ({ body: status }));
    const sent = await capture(page, "trading-kill", () => ({ status: 504, body: { error: "backend_timeout" } }));
    await expect(page.getByTestId("ops-safety")).toBeVisible();
    await kill(page).click();
    status = st();
    await readAgain(page, 2);
    await expect(page.getByTestId("rail-trading")).toContainText("LIVE");
    await expect(kill(page)).toHaveText(/^Confirm KILL 24 h/);
    await kill(page).click();
    await expect.poll(() => sent.length).toBe(1);
    await expect(page.getByTestId("emergency-result")).toContainText("KILL NOT CONFIRMED");
    await readAgain(page, 3);
    await expect(page.getByTestId("ops-safety")).toBeVisible();
    await expect(page.getByTestId("emergency-result")).toBeVisible();
    // read: it folds, and the answer stays in the menu
    await page.getByTestId("rail-stop-alert-ok").click();
    await expect(page.getByTestId("ops-safety")).toHaveCount(0);
    await expect(page.getByTestId("rail-stop-alert")).toHaveCount(0);
    await page.getByTestId("rail-controls").locator("summary").click();
    await expect(page.getByTestId("menu-emergency-result")).toContainText("KILL NOT CONFIRMED");
  });

  test("the menu closed by a tap outside while sending: the answer is in the rail, on every view", async ({ page }) => {
    await type(page, () => ({ body: st() }));
    let answer: () => void = () => {};
    await page.route("**/api/ops/trading-kill", async (r) => {
      await new Promise<void>((ok) => { answer = ok; });
      await r.fulfill(json({ status: 504, body: { error: "backend_timeout" } }));
    });
    await page.getByTestId("rail-controls").locator("summary").click();
    await kill(page, "menu-").click();
    await expect(page.getByTestId("stop-spoken")).toHaveText("KILL armed. Press again within 5 seconds to send.");
    await kill(page, "menu-").click();
    await expect(kill(page, "menu-")).toHaveText("Sending KILL…");
    // it keeps the focus while it waits
    await expect(kill(page, "menu-")).toHaveAttribute("aria-disabled", "true");
    await expect(kill(page, "menu-")).toBeFocused();
    await page.mouse.click(8, 640);
    await expect(kill(page, "menu-")).toBeHidden();
    answer();
    const alert = page.getByTestId("rail-stop-alert");
    await expect(alert).toContainText("KILL NOT CONFIRMED");
    await expect(page.getByTestId("stop-spoken")).toContainText("KILL NOT CONFIRMED");
    for (const v of ["#trades", "#system"]) {
      await view(page, v);
      await expect(alert).toBeInViewport({ ratio: 1 });
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  });

  test("a 403 during a press: KILL stays until it is answered; then the answer, what to do, and try again", async ({ page }) => {
    let status: Answer = { body: st() };
    await type(page, () => status);
    const sent = await capture(page, "trading-kill", () => ({ status: 403, body: { detail: "operator credentials required" } }));
    await page.getByTestId("rail-controls").locator("summary").click();
    await kill(page, "menu-").click();
    status = { status: 403, body: { detail: "operator credentials required" } };
    await readAgain(page, 2);
    await expect(kill(page, "menu-")).toHaveText(/^Confirm KILL/);
    await kill(page, "menu-").click();
    await expect.poll(() => sent.length).toBe(1);
    await expect(page.getByTestId("ops-refused")).toContainText("set TRADING_KILL = true on Railway");
    await expect(page.getByTestId("ops-console")).toHaveCount(0);
    await expect(page.getByTestId("emergency-result")).toContainText("KILL NOT SET");
    status = { body: st() };
    await page.getByTestId("ops-try-again").click();
    await expect(page.getByTestId("ops-console")).toBeVisible();
    await expect(page.getByTestId("rail-stop-alert")).toContainText("KILL NOT SET");
  });

  test("a 403 that is not the backend's own is a failed read: the stops are offered", async ({ page }) => {
    await type(page, () => ({ status: 403, body: { message: "blocked on the way" } }));
    await expect(page.getByTestId("ops-error")).toContainText("HTTP 403");
    await expect(kill(page)).toBeEnabled();
    await expect(page.getByTestId("ops-refused")).toHaveCount(0);
  });

  test("a read that hangs with the console open is a failed one after 20 seconds, and the next is made", async ({ page }) => {
    await page.clock.install();
    let status: Answer | "hang" = { body: st() };
    let asked = 0;
    await type(page, () => { asked += 1; return status; }, true);
    await expect(page.getByTestId("ops-console")).toBeVisible();
    status = "hang";
    const before = asked;
    await page.clock.runFor(16_000);
    await expect.poll(() => asked).toBe(before + 1);
    await expect(page.getByTestId("ops-error")).toHaveCount(0);
    await page.clock.runFor(20_500);
    await expect(page.getByTestId("ops-error")).toContainText("no answer came back");
    status = { body: st() };
    await page.clock.runFor(16_000);
    await expect.poll(() => asked).toBe(before + 2);
    await expect(page.getByTestId("ops-error")).toHaveCount(0);
  });

  test("the page's clock: a step back is ignored, sleep is not", () => {
    let date = 1_000_000, run = 0;
    const now = steadyClock(() => date, () => run);
    const t0 = now();
    const step = (d: number, r: number) => { date += d; run += r; return now() - t0; };
    expect(step(1_000, 1_000)).toBe(1_000);
    expect(step(-3_600_000, 1_000), "set back an hour").toBe(2_000);
    expect(step(-3_600_000, 5_000), "and again").toBe(7_000);
    expect(step(600_000, 0), "asleep: the running time stood still").toBe(607_000);
  });
  test("a device clock set back does not make an old status new, nor keep a button armed", async ({ page }) => {
    await page.clock.install();
    let status: Answer = { body: st() };
    await type(page, () => status, true);
    await expect(page.getByTestId("rail-trading")).toContainText("LIVE");
    await page.getByTestId("rail-controls").locator("summary").click();
    await kill(page, "menu-").click();
    status = { status: 502, body: {} };
    await page.clock.setSystemTime(await page.evaluate(() => Date.now()) - 3_600_000);
    await page.clock.runFor(5_500);
    await expect(kill(page, "menu-")).toHaveText("KILL");
    await page.clock.runFor(60_000);
    await expect(page.getByTestId("rail-trading")).toContainText("NOT CONFIRMED");
  });

  test("a length is chosen for one press: 24 hours again after an answer, and after the page was hidden", async ({ page }) => {
    await type(page, () => ({ status: 502, body: {} }));
    const sent = await capture(page, "trading-kill", () => ({ body: { ok: true, until: at(60) } }));
    const day = page.getByTestId("emergency-dur-day");
    await page.getByTestId("emergency-dur-hour").click();
    await expect(day).not.toHaveAttribute("data-checked", "true");
    await kill(page).click();
    await expect(kill(page)).toHaveText(/^Confirm KILL 1 h · \d$/);
    await kill(page).click();
    await expect(page.getByTestId("emergency-result")).toContainText("KILL set — until");
    await expect(day).toHaveAttribute("data-checked", "true");
    await page.getByTestId("emergency-dur-hour").click();
    await kill(page).click();
    await see(page, "hidden");
    await see(page, "visible");
    await expect(kill(page)).toHaveText("KILL");
    await expect(day).toHaveAttribute("data-checked", "true");
    expect(sent.map((s) => s.body)).toEqual([{ minutes: 60 }]);
  });

  test("a HALT does not take away that the kill's lift is not confirmed; a KILL does", async ({ page }) => {
    await type(page, () => ({ body: st({ kill: true, kill_until: at(300), operator_halt: { until: at(300), set_at: at(-5) } }) }));
    await capture(page, "trading-kill-lift", () => ({ status: 504, body: { error: "backend_timeout" } }));
    for (const n of ["kill", "halt"]) await capture(page, `trading-${n}`, () => ({ body: { ok: true, until: at(300) } }));
    await page.getByTestId("kill-lift").getByRole("button", { name: "Lift operator kill" }).click();
    await page.getByTestId("kill-lift-confirm").click();
    const lift = page.getByTestId("kill-lift-result");
    await expect(lift).toContainText("Lift not confirmed");
    for (const [n, left] of [["halt", 1], ["kill", 0]] as const) {
      await page.getByTestId(`emergency-${n}`).click();
      await page.getByTestId(`emergency-${n}`).click();
      await expect(page.getByTestId("emergency-result")).toContainText(`${n.toUpperCase()} set — until`);
      await expect(lift).toHaveCount(left);
      await expect(page.getByTestId("rail-stop-alert")).toHaveCount(left);
    }
  });

  test("a console that cannot be drawn: KILL and HALT are, and the next status is tried", async ({ page }) => {
    await page.addInitScript(() => {
      const Real = window.URLSearchParams;
      window.URLSearchParams = new Proxy(Real, { construct(t, a) {
        if ((window as unknown as { breakIt?: boolean }).breakIt) throw new Error("made up: the console cannot be drawn");
        return new t(...a);
      } });
    });
    await type(page, () => ({ status: 502, body: {} }));
    await expect(kill(page)).toBeVisible();
    await page.evaluate(() => { (window as unknown as { breakIt: boolean }).breakIt = true; });
    await page.route("**/api/ops/trading-status", (r) => r.fulfill(json({ body: st() })));
    const sent = await capture(page, "trading-kill", () => ({ status: 504, body: {} }));
    await readAgain(page, 2);
    await expect(page.getByTestId("stops-only")).toContainText("The console failed to load");
    await kill(page).click();
    await kill(page).click();
    await expect.poll(() => sent.length).toBe(1);
    await expect(page.getByTestId("emergency-result")).toContainText("This page cannot show whether it holds");
    // tried again by itself once; after that only by his own press
    await expect(page.getByTestId("stops-only")).toContainText("The console failed twice");
    await page.evaluate(() => { (window as unknown as { breakIt: boolean }).breakIt = false; });
    await readAgain(page, 3);
    await page.waitForTimeout(1_500);
    await expect(kill(page)).toBeVisible();
    await expect(page.getByTestId("ops-console")).toHaveCount(0);
    await page.getByTestId("ops-redraw").click();
    await expect(page.getByTestId("ops-console")).toBeVisible();
  });

  test("the page keeps still for a second after a touch", async ({ page }) => {
    await page.clock.install();
    let status: Answer = { status: 502, body: {} };
    await type(page, () => status, true);
    await expect(kill(page)).toBeVisible();
    await page.clock.pauseAt(await page.evaluate(() => Date.now()) + 5_000);
    status = { body: st() };
    await page.locator("#watch-token").fill(`${TOKEN}-2`);
    await page.clock.runFor(400);
    await page.getByRole("heading", { name: "Trading console" }).click();
    const answered = page.waitForResponse("**/api/ops/trading-status");
    await page.clock.runFor(300);
    await answered;
    await page.clock.runFor(300);
    await expect(kill(page)).toBeVisible();
    await page.clock.runFor(1_000);
    await expect(page.getByTestId("ops-console")).toBeVisible();
  });

  test("the second factor is dropped after two minutes out of sight", async ({ page }) => {
    await page.clock.install();
    await type(page, () => ({ body: st() }), true);
    // the console opening draws this field anew: typed before that, the
    // text can go to the field that is on its way out
    await expect(page.getByTestId("ops-console")).toBeVisible();
    const secret = page.locator("#trading-secret");
    await secret.fill("made-up-second-factor");
    await see(page, "hidden");
    await page.clock.runFor(100_000);
    await see(page, "visible");
    await expect(secret).toHaveValue("made-up-second-factor");
    await see(page, "hidden");
    await page.clock.runFor(121_000);
    await see(page, "visible");
    await expect(secret).toHaveValue("");
    await expect(page.locator("#watch-token")).toHaveValue(TOKEN);
  });

  test("a KILL not confirmed is settled for good by a kill that lasts as long, not by a shorter one", async ({ page }) => {
    let over: Obj = { kill: true, kill_until: at(5) };
    await type(page, () => ({ body: st(over) }));
    await capture(page, "trading-kill", () => ({ status: 504, body: { error: "backend_timeout" } }));
    const said = page.getByTestId("emergency-result");
    const alert = page.getByTestId("rail-stop-alert");
    await kill(page).click();
    await kill(page).click();
    await expect(said).toContainText("KILL NOT CONFIRMED");
    // the kill of before still holds, and it is not the one he asked for
    await readAgain(page, 2);
    await expect(page.getByTestId("rail-kill")).toContainText("ACTIVE");
    await expect(alert).toContainText("KILL NOT CONFIRMED");
    over = { kill: true, kill_until: at(1440) };
    await readAgain(page, 3);
    await expect(said).toHaveCount(0);
    await expect(alert).toHaveCount(0);
    // over later: the old answer does not come back
    over = { version: "after the kill" };
    await readAgain(page, 4);
    await expect(page.getByText("after the kill ·")).toHaveCount(1);
    await page.getByTestId("rail-controls").locator("summary").click();
    await expect(kill(page, "menu-")).toBeVisible();
    await expect(page.getByTestId("menu-emergency-result")).toHaveCount(0);
    await expect(alert).toHaveCount(0);
  });

  test("an older answer names no pill where none is drawn, aloud neither", async ({ page }) => {
    let status: Answer = { body: st() };
    await type(page, () => status);
    await capture(page, "trading-kill", () => ({ status: 504, body: { error: "backend_timeout" } }));
    await page.getByTestId("rail-controls").locator("summary").click();
    await kill(page, "menu-").click();
    await kill(page, "menu-").click();
    await expect(page.getByTestId("stop-spoken")).toContainText("If the first pill is not");
    status = { status: 403, body: { detail: "operator credentials required" } };
    await readAgain(page, 2);
    await expect(page.getByTestId("ops-refused")).toBeVisible();
    for (const id of ["emergency-result", "stop-spoken"]) {
      await expect(page.getByTestId(id)).toContainText("This page cannot show whether it holds");
      await expect(page.getByTestId(id)).not.toContainText("first pill");
    }
  });

  test("an app that has just started does not say that a kill is over", () => {
    const now = Date.now();
    const said = { ...describeEmergency("kill", 200, { until: at(300) }), about: "kill" as const, at: 1_000, seen: true };
    expect(answerNow(said, st({ kill: false, kill_until: at(300) }), 2_000, now)?.text).toContain("KILL set — until");
    expect(answerNow({ ...said, seen: false }, st({ kill: false, kill_until: at(300) }), 2_000, now)?.text).toContain("KILL set — until");
    expect(answerNow(said, st({ kill: false, kill_until: null }), 2_000, now)?.text).toContain("KILL HAS ENDED EARLY");
    expect(answerNow(said, st({ kill: false, kill_until: at(-1) }), 2_000, now)?.text).toContain("KILL HAS ENDED EARLY");
  });

  test("a press that lapses is said as not sent, and the old answer is not read again", async ({ page }) => {
    await page.clock.install();
    await type(page, () => ({ status: 502, body: {} }), true);
    const sent = await capture(page, "trading-halt", () => ({ body: { ok: true, until: at(1440) } }));
    const halt = page.getByTestId("emergency-halt");
    const spoken = page.getByTestId("stop-spoken");
    await halt.click();
    await halt.click();
    await expect(spoken).toContainText("HALT set — until");
    await kill(page).click();
    await expect(spoken).toHaveText("KILL armed. Press again within 5 seconds to send.");
    await page.clock.runFor(5_500);
    await expect(spoken).toHaveText("KILL not sent.");
    expect(sent).toHaveLength(1);
  });

  test("a failed HALT stays known after a KILL that is set", async ({ page }) => {
    await type(page, () => ({ status: 502, body: {} }));
    await capture(page, "trading-halt", () => ({ status: 504, body: { error: "backend_timeout" } }));
    await capture(page, "trading-kill", () => ({ body: { ok: true, until: at(1440) } }));
    for (const id of ["emergency-halt", "emergency-halt", "emergency-kill", "emergency-kill"]) await page.getByTestId(id).click();
    await expect(page.getByTestId("emergency-result")).toContainText("KILL set — until");
    await expect(page.getByTestId("emergency-halt-open")).toContainText("HALT NOT CONFIRMED");
  });

  test("an answer that arrives does not change the length of the stop armed since", async ({ page }) => {
    await type(page, () => ({ status: 502, body: {} }));
    let answer: () => void = () => {};
    await page.route("**/api/ops/trading-kill", async (r) => {
      await new Promise<void>((ok) => { answer = ok; });
      await r.fulfill(json({ body: { ok: true, until: at(60) } }));
    });
    const halts = await capture(page, "trading-halt", () => ({ body: { ok: true, until: at(60) } }));
    const halt = page.getByTestId("emergency-halt");
    await page.getByTestId("emergency-dur-hour").click();
    await kill(page).click();
    await kill(page).click();
    await expect(kill(page)).toHaveText("Sending KILL…");
    await halt.click();
    answer();
    await expect(page.getByTestId("emergency-result")).toContainText("KILL set — until");
    await expect(halt).toHaveText(/^Confirm HALT 1 h · \d$/);
    await halt.click();
    await expect.poll(() => halts.map((h) => h.body)).toEqual([{ minutes: 60 }]);
    await expect(page.getByTestId("emergency-dur-day")).toHaveAttribute("data-checked", "true");
  });

  test("the rail's answer waits for the finger: nothing moves within a second of a touch", async ({ page }) => {
    await page.clock.install();
    await type(page, () => ({ body: odd() }), true);
    await capture(page, "trading-kill", () => ({ status: 504, body: { error: "backend_timeout" } }));
    await expect(page.getByTestId("ops-safety")).toBeVisible();
    await page.clock.pauseAt(await page.evaluate(() => Date.now()) + 2_000);
    await kill(page).click();
    await kill(page).click();
    await expect(page.getByTestId("emergency-result")).toContainText("KILL NOT CONFIRMED");
    const y = (await kill(page).boundingBox())!.y;
    await expect(page.getByTestId("rail-stop-alert")).toHaveCount(0);
    await page.clock.runFor(800);
    await expect(page.getByTestId("rail-stop-alert")).toHaveCount(0);
    expect((await kill(page).boundingBox())!.y).toBe(y);
    await page.clock.runFor(400);
    await expect(page.getByTestId("rail-stop-alert")).toContainText("KILL NOT CONFIRMED");
  });
});
