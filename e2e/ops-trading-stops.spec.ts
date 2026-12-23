import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { hydrated } from "./operator-console";
import { at, qaBook, qaCandidates, qaLedger, qaStatusWithCareful } from "./console-fixtures";
import { attention, pendingWords, rearmTokenWords } from "../src/lib/consoleModel";
import { railItems } from "../src/components/console/shell";
import { answerNow, describeEmergency, describeHaltLift } from "../src/components/console/Emergency";
import { REGISTRY_WORDS } from "../src/lib/tradingConsole";
import { describeLift } from "../src/components/TradingKillLift";

// A STOP THAT IS NOT SAVED, AND A LIFT THAT MAY HAVE WORKED (2026-12-22).
//
// The backend's kill and halt hold in the app process at the press, before
// their journal row is written. Until it is, the status carries them in
// `pending_stops`: the pill turns, and a restart loses them. Each state is
// checked here by what the operator reads, from answers of the backend's
// shape; and the same page is checked against the backend before it, which
// sends neither `pending_stops` nor `this_until`.
//
// Hermetic: every read and POST is page.route'd; tokens and figures made up.

type Obj = Record<string, unknown>;
const TOKEN = "stops-token-made-up";
const json = (status: number, body: unknown) => ({ status, contentType: "application/json", body: JSON.stringify(body) });

const NONE = { kill: null, halt: null };
const wait = (minutes: number, count = 1): Obj => ({ until: at(minutes), at: at(-1), journaled: false, this_process_only: true, count });
/** the backend before: no `pending_stops` */
const before = (over: Obj = {}): Obj => qaStatusWithCareful({ operator_halt: { until: null, set_at: null },
  kill_unreadable: false, last_tick: { at: at(-0.1), outcome: "traded", elapsed_s: 9.1, schedule: null, truncated: false, shed: {} }, ...over });
const st = (over: Obj = {}): Obj => before({ pending_stops: NONE, ...over });
const killWaits = (): Obj => ({ kill: true, kill_until: at(60), pending_stops: { ...NONE, kill: wait(60) } });
const haltWaits = (): Obj => ({ operator_halt: { until: at(60), set_at: at(-1) }, pending_stops: { ...NONE, halt: wait(60) } });
/** a 503 to a KILL or HALT the database did not confirm */
const notSaved = (kind: "kill" | "halt", pending = true): Obj => ({ ok: false, error: "not_confirmed", kind,
  pending: pending ? { until: at(60), at: at(0), journaled: false } : null, detail: `the database did not confirm this ${kind}: …` });
const liftUnsure = (kind: "kill" | "halt"): Obj => ({ ok: false, error: "not_confirmed", kind: `${kind}_lift`,
  detail: "the database did not confirm this lift: …" });

const NOT_SAVED = "Not saved yet. A restart loses it.";
const WITHDRAWN = "Until saved, all trader orders are withdrawn, protective sells too.";
const RAILWAY = "set TRADING_KILL = true on Railway";
const UNSURE = "Lift not confirmed. The trader may be running again. To keep it stopped, press KILL. "
  + "To lift it: if the first pill still shows the stop, press Lift again.";
const shorter = (NAME: string) => `This shorter ${NAME} is not saved, but a longer saved one holds. Nothing more to do.${NAME === "HALT" ? ` ${WITHDRAWN}` : ""}`;
const lookFirst = (NAME: string) => `If the first pill is not ${NAME === "KILL" ? "KILL SET or KILLED" : "HALTED"}, or this page says 'not saved', press ${NAME} again.`;

const rail = (d: Obj) => Object.fromEntries(railItems(d, Date.now()).map((i) => [i.key, i]));
const alarm = (d: Obj, id: string) => attention({ now: Date.now(), status: d, statusAgeMs: 0, statusRead: { kind: "ok" },
  candidates: null, candidatesRead: { kind: "ok" }, book: null, bookRead: { kind: "ok" }, ledger: null, ledgerRead: { kind: "ok" } }).find((a) => a.id === id)!;

const KILLED = { last_tick: { at: at(-0.1), outcome: "killed" } };

test.describe("a stop that is not saved yet", () => {
  test("KILL: the first pill says it, and so do its own pill and the attention line", () => {
    const d = st(killWaits());
    expect(pendingWords(d, "kill")).toBe(NOT_SAVED);
    expect(rail(d).trading.value).toBe("KILL SET, NOT SAVED");
    expect(rail(st({ ...killWaits(), ...KILLED })).trading.value).toBe("KILLED, NOT SAVED");
    expect(rail(st({ ...killWaits(), enabled: false })).trading.value).toBe("KILL SET, NOT SAVED");
    expect(rail(d).trading.title).toContain(NOT_SAVED);
    expect(rail(d).kill.value).toMatch(/^ACTIVE · until .* PT · not saved$/);
    expect(rail(d).kill.title).toContain(NOT_SAVED);
    expect(alarm(d, "kill").title).toBe("Kill switch active, not saved yet");
    expect(alarm(d, "kill").detail).toContain(NOT_SAVED);
  });

  test("HALT: the same, and no word says that protective sells continue", () => {
    const d = st(haltWaits());
    expect(rail(d).trading.value).toBe("HALTED, NOT SAVED");
    expect(rail(d).halt.value).toMatch(/^ACTIVE · until .* PT · not saved$/);
    expect(alarm(d, "operator-halt").title).toMatch(/^Operator halt active until .* PT, not saved yet: no new buys$/);
    for (const words of [rail(d).trading.title, rail(d).halt.title, alarm(d, "operator-halt").detail!]) {
      expect(words).toContain("Positions stay open.");
      expect(words).toContain(`${NOT_SAVED} ${WITHDRAWN}`);
      expect(words).not.toMatch(/sells continue/);
    }
  });

  test("a HALT that waits under a loss halt is still said", () => {
    const d = st({ ...haltWaits(), halt: { active: true, reason: "daily_loss_halt", since: at(-3), rearm: "x" } });
    expect(rail(d).trading.value).toBe("HALTED, NOT SAVED");
    expect(rail(d).halt.title).toContain(WITHDRAWN);
  });

  test("a longer, saved stop holds as well: nothing is alarmed", () => {
    const d = st({ kill: true, kill_until: at(300), pending_stops: { ...NONE, kill: wait(60) } });
    expect(pendingWords(d, "kill")).toBe(shorter("KILL"));
    expect(rail(d).trading.value).toBe("KILL SET, WAITING");
    expect(rail(d).kill.value).not.toContain("not saved");
    expect(alarm(d, "kill").title).toBe("Kill switch active");
  });

  test("saved, or a backend that sends no pending_stops: the words of before", () => {
    const halt = { operator_halt: { until: at(60), set_at: at(-1) } };
    for (const base of [st, before]) {
      const d = base({ kill: true, kill_until: at(60), ...halt });
      expect(pendingWords(d, "kill")).toBeNull();
      expect(rail(d).trading.value).toBe("KILL SET, WAITING");
      const done = rail(base({ kill: true, kill_until: at(60), ...KILLED })).trading;
      expect(done.value).toBe("KILLED");
      expect(done.title).toContain("Open positions stay open, with no protective sells.");
      expect(rail(d).kill.value).toMatch(/^ACTIVE · until .* PT$/);
      expect(alarm(d, "kill").title).toBe("Kill switch active");
      expect(rail(base(halt)).trading.value).toBe("HALTED");
      expect(rail(base(halt)).trading.title).toContain("protective sells continue");
      expect(rail(base(halt)).halt.title).toContain("protective sells continue");
      expect(alarm(base(halt), "operator-halt").detail).toContain("protective sells continue");
    }
  });
});

test.describe("what a press of KILL or HALT answers", () => {
  test("no answer, an error, or no end time: the first pill, unless the page says not saved", () => {
    for (const [kind, NAME] of [["kill", "KILL"], ["halt", "HALT"]] as const) {
      for (const [code, body, why] of [
        [504, { error: "backend_timeout" }, "no answer in time"],
        [500, { detail: "Internal Server Error" }, "the app answered with error 500"],
        [502, { error: "proxy_unreachable" }, "the app answered with error 502"],
        [503, { detail: "the live plane is not configured" }, "the app answered with error 503"],
        [200, { ok: true }, "the answer named no end time"],
        [200, null, "the answer named no end time"],
      ] as [number, unknown, string][]) {
        expect(describeEmergency(kind, code, body)).toEqual({ ok: false, text: `${NAME} NOT CONFIRMED: ${why}. ${lookFirst(NAME)}` });
      }
    }
  });

  test("503 not_confirmed: press once more, then what else stops it", () => {
    const k = describeEmergency("kill", 503, notSaved("kill"));
    expect(k.ok).toBe(false);
    expect(k.text).toMatch(/^KILL IS NOT SAVED\. Press KILL once more now\. Still not saved\? Set TRADING_KILL = true on Railway\. It holds until .* PT, but a restart of the app loses it\.$/);
    expect(describeEmergency("halt", 503, notSaved("halt"))).toMatchObject({ ok: false,
      text: `HALT IS NOT SAVED. Press HALT once more now. Still not saved? Press KILL, or ${RAILWAY}. ${WITHDRAWN}` });
    for (const kind of ["kill", "halt"] as const) {
      expect(describeEmergency(kind, 503, notSaved(kind, false))).toEqual({ ok: false,
        text: `${kind.toUpperCase()} DID NOT WORK: nothing is stopped. Set TRADING_KILL = true on Railway now.` });
    }
  });

  test("409 not_in_force, and a refused token", () => {
    for (const [kind, NAME] of [["kill", "KILL"], ["halt", "HALT"]] as const) {
      expect(describeEmergency(kind, 409, { ok: false, error: "not_in_force", kind, until: null, detail: "…" }).text)
        .toBe(`${NAME} IS NOT ON: a lift was pressed after it. Press ${NAME} again.`);
      expect(describeEmergency(kind, 403, { detail: "operator credentials required" }).text)
        .toBe(`${NAME} NOT SET: the operator token was refused. Set TRADING_KILL = true on Railway.`);
    }
  });

  test("200: saved; and when an earlier, longer one is what holds, that is said", () => {
    const same = at(60);
    for (const body of [{ ok: true, until: same }, { ok: true, until: same, this_until: same }]) {
      expect(describeEmergency("kill", 200, body).text).toMatch(/^KILL set — until .* PT\. Saved\. The trader's next tick/);
    }
    const longer = describeEmergency("halt", 200, { ok: true, until: at(300), this_until: at(60) });
    expect(longer.ok).toBe(true);
    expect(longer.text).toMatch(/^HALT set — until .* PT: a longer one holds\. This press is saved until .* PT\.$/);
    expect(describeEmergency("kill", 200, { ok: true, until: at(300), this_until: at(60), source: "pending" }).text)
      .toMatch(/^KILL set — until .* PT\. Saved\. A longer one \(until .* PT\) is not saved yet\.$/);
  });

  test("the answer to an unsaved stop follows the newest status", () => {
    const now = Date.now();
    for (const kind of ["kill", "halt"] as const) {
      const NAME = kind.toUpperCase();
      const said = { ...describeEmergency(kind, 503, notSaved(kind)), at: 1_000, seen: false };
      const held = kind === "kill" ? { kill: true, kill_until: at(60) } : { operator_halt: { until: at(60), set_at: at(0) } };
      expect(answerNow(said, st(held), 900, now), "an earlier read").toBe(said);
      expect(answerNow(said, st(kind === "kill" ? killWaits() : haltWaits()), 2_000, now), "still waits").toBe(said);
      expect(answerNow(said, before(held), 2_000, now), "a status that does not say").toBe(said);
      const saved = answerNow(said, st(held), 2_000, now)!;
      expect(saved.ok).toBe(true);
      expect(saved.text).toMatch(new RegExp(`^${NAME} is saved now\\. It holds until .* PT\\.$`));
      const long = kind === "kill" ? { kill: true, kill_until: at(300) } : { operator_halt: { until: at(300), set_at: at(0) } };
      expect(answerNow(said, st({ ...long, pending_stops: { ...NONE, [kind]: wait(60) } }), 2_000, now), "a longer one is saved")
        .toMatchObject({ ok: true, text: shorter(NAME) });
      expect(answerNow(said, st(), 2_000, now), "a restart lost it").toMatchObject({ ok: false,
        text: `${NAME} IS GONE: it was never saved. Press ${NAME} again, or ${RAILWAY}.` });
      expect(answerNow(said, st({ kill: true, kill_until: at(5) }), 2_000, now), "TRADING_KILL and a redeploy").toMatchObject({ ok: false,
        text: `Your ${NAME} press was not saved, but a kill is in force (TRADING_KILL or another press). If you set TRADING_KILL, you are done.` });
      expect(answerNow(said, st({ kill: true, kill_until: null, kill_unreadable: true }), 2_000, now), "an unread kill proves nothing").toBe(said);
      expect(answerNow({ ...said, seen: true }, st(), 2_000, now)!.text, "saved once, then over").toContain(`${NAME} HAS ENDED EARLY`);
      expect(answerNow(said, st(), 2_000, now + 61 * 60_000), "past its end").toBeNull();
    }
  });
});

test.describe("what a lift answers", () => {
  test("TRADING_KILL is blamed only when the backend says so", () => {
    const newer = describeLift(200, { ok: true, lifted: true, kill_until: at(30), env_kill: false }, true);
    expect(newer).toMatchObject({ ok: false, mayHaveLifted: true });
    expect(newer.text).toMatch(/^Lifted, but another operator kill is still in force until .* PT\. Lift again to end it\.$/);
    expect(describeLift(200, { ok: true, lifted: false, kill_until: at(30), env_kill: false }, true).text)
      .toMatch(/^Another operator kill is still in force until/);
    const env = describeLift(200, { ok: true, lifted: true, kill_until: at(5), env_kill: true }, true);
    expect(env.ok).toBe(false);
    expect(env.text).toMatch(/^Operator kill lifted, but a kill is still in force until .* PT: TRADING_KILL on Railway\. Unset it there; it ends within 5 minutes\.$/);
  });

  test("nothing to lift here: saved all the same, and claimed only of a backend that does it", () => {
    const k = { ok: true, lifted: false, kill_until: null, env_kill: false };
    const h = { ok: true, lifted: false, operator_halt: null, automatic_halt: null, kill: false };
    expect(describeLift(200, k, true)).toEqual({ ok: true, text: "No operator kill was in force here. The lift is saved and ends any earlier kill in another copy of the app." });
    expect(describeHaltLift(200, h, true)).toEqual({ ok: true, text: "No operator halt was in force here. The lift is saved and ends any earlier halt in another copy of the app." });
    // the backend before writes nothing then
    expect(describeLift(200, k).text).toBe("Nothing to lift: no operator kill.");
    expect(describeHaltLift(200, h).text).toBe("Nothing to lift: no operator halt.");
  });

  test("another halt outlives the lift", () => {
    const halt = { until: at(30), set_at: at(0) };
    const o = describeHaltLift(200, { ok: true, lifted: true, operator_halt: halt }, true);
    expect(o.ok).toBe(false);
    expect(o.text).toMatch(/^Lifted, but another operator halt holds until .* PT\. Lift again to end it\.$/);
    expect(describeHaltLift(200, { ok: true, lifted: false, operator_halt: halt }, true).text).toMatch(/^Another operator halt holds until/);
    expect(describeHaltLift(200, { ok: true, lifted: true, operator_halt: null }, true)).toMatchObject({ ok: true });
  });

  test("not confirmed: the trader may be running; 'nothing was changed' only where that is known", () => {
    for (const [code, body] of [[503, liftUnsure("kill")], [503, { detail: "no plane" }], [504, { error: "backend_timeout" }],
      [500, null], [502, { error: "proxy_unreachable" }], [200, null]] as [number, unknown][]) {
      expect(describeLift(code, body, true), String(code)).toEqual({ ok: false, text: UNSURE, mayHaveLifted: true });
      expect(describeHaltLift(code, body, true), String(code)).toEqual({ ok: false, text: UNSURE });
    }
    const offline = { error: "backend_unreachable", reason: "backend_unreachable" };
    for (const o of [describeLift(503, offline), describeHaltLift(503, offline), describeLift(403, null), describeHaltLift(403, null)]) {
      expect(o.text).toMatch(/nothing was changed/i);
      expect(o.mayHaveLifted).toBeUndefined();
    }
  });
});

test("no answer is a paragraph: about 160 characters, two exact texts and the shorter HALT apart", () => {
  const now = Date.now();
  const all: string[] = [];
  const late = at(1440);                         // "Dec 23 14:05 PT", the longest time
  const offline = { error: "backend_unreachable", reason: "backend_unreachable" };
  for (const kind of ["kill", "halt"] as const) {
    const waits = { ok: false, error: "not_confirmed", pending: { until: late } };
    for (const [code, body] of [[200, { until: late }], [200, { until: late, this_until: at(1000) }], [200, null],
      [200, { until: late, this_until: at(1000), source: "pending" }], [401, null], [403, null], [404, { available: false }],
      [409, { error: "not_in_force" }], [500, null], [503, offline], [503, waits], [503, { error: "not_confirmed", pending: null }], [504, null],
    ] as [number, unknown][]) all.push(describeEmergency(kind, code, body).text);
    const said = { ...describeEmergency(kind, 503, waits), at: 1, seen: false };
    for (const d of [st(), st({ kill: true, kill_until: at(5) }), st({ kill: true, kill_until: late, operator_halt: { until: late } }),
      st({ kill: true, kill_until: at(1500), operator_halt: { until: at(1500) }, pending_stops: { kill: wait(1440), halt: wait(1440) } })]) {
      all.push(answerNow(said, d, 2, now)!.text);
    }
  }
  for (const lifted of [true, false]) {
    for (const kill_until of [null, late]) for (const env_kill of [true, false]) all.push(describeLift(200, { lifted, kill_until, env_kill }, true).text);
    for (const operator_halt of [null, { until: late }]) all.push(describeHaltLift(200, { lifted, operator_halt }, true).text);
  }
  for (const [code, body] of [[403, null], [404, { available: false }], [503, offline], [504, null]] as [number, unknown][]) {
    all.push(describeLift(code, body, true).text, describeHaltLift(code, body, true).text);
  }
  const longest = [...new Set(all)].sort((a, b) => b.length - a.length);
  if (process.env.SHOW_LENGTHS) console.log(longest.slice(0, 14).map((t) => `${t.length} ${t}`).join("\n"));
  for (const t of longest) {
    expect(t).not.toMatch(/app process|recorded|container/);
    // the brief's own words for these three
    if (t === UNSURE || t.startsWith("HALT IS NOT SAVED.") || t === shorter("HALT")) expect(t.length, t).toBeLessThanOrEqual(190);
    else expect(t.length, t).toBeLessThanOrEqual(165);
  }
});

test.describe("the loss halt's two later fields", () => {
  const halt = (over: Obj, active = true): Obj => ({ halt: { active, reason: active ? "drawdown_halt" : null, since: active ? at(-3) : null, rearm: active ? "change TRADING_REARM_TOKEN to a value never used before" : null, ...over } });
  test("the re-arm token: said when it cannot lift the halt", () => {
    const USED = "This re-arm token was used before. Set a value never used before.";
    expect(rearmTokenWords(st(halt({ token: "used_before" })))).toBe(USED);
    expect(alarm(st(halt({ token: "used_before" })), "halt").detail).toContain(USED);
    expect(rearmTokenWords(st(halt({ token: "empty" })))).toBe("The re-arm token is empty. Set a value never used before.");
    for (const token of ["unchanged", "new", undefined, null, 7]) expect(rearmTokenWords(st(halt({ token }))), String(token)).toBeNull();
    expect(rearmTokenWords(st(halt({ token: "used_before" }, false))), "no halt to lift").toBeNull();
    expect(alarm(before(halt({})), "halt").detail).not.toContain("token was used");
  });

  test("a drawdown halt ends only with a value never used before, wherever it is said", () => {
    const RULE = "until TRADING_REARM_TOKEN is set to a value never used before.";
    expect(REGISTRY_WORDS.drawdown_halted).toBe(`A drawdown halt holds ${RULE}`);
    const overview = readFileSync(join(__dirname, "..", "src", "components", "console", "Overview.tsx"), "utf8");
    expect(overview).toContain(`Halts ${RULE}`);
    expect(overview).not.toContain("TRADING_REARM_TOKEN changes");
  });

  test("waiting for results: why nothing is placed", () => {
    const tick = { last_tick: { at: at(-0.1), outcome: "halted" } };
    const WAITS = "Waiting for results: nothing is placed until they are in.";
    const d = st({ ...halt({ pending_settlement: true }, false), ...tick });
    expect(rail(d).trading).toMatchObject({ value: "HOLDING", state: "warn" });
    expect(rail(d).trading.title).toContain(WAITS.slice(0, -1));
    expect(alarm(d, "tick-outcome").title).toBe(WAITS);
    for (const pending_settlement of [false, null, undefined]) {
      expect(alarm(st({ ...halt({ pending_settlement }, false), ...tick }), "tick-outcome").title).toContain("stopped at the loss limits");
    }
  });
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 375, height: 667 } });

  async function open(page: Page, status: () => Obj) {
    await page.route("**/api/ops/trading-status", (r) => r.fulfill(json(200, status())));
    await page.route("**/api/ops/trading-book", (r) => r.fulfill(json(200, qaBook())));
    await page.route("**/api/ops/trading-candidates", (r) => r.fulfill(json(200, qaCandidates())));
    await page.route("**/api/ops/trading-ledger**", (r) => r.fulfill(json(200, qaLedger())));
    await page.goto("/ops/trading");
    await hydrated(page);
    await page.locator("#watch-token").fill(TOKEN);
    await expect(page.getByTestId("ops-console")).toBeVisible();
  }

  for (const kind of ["kill", "halt"] as const) {
    test(`${kind.toUpperCase()} not saved, pressed again, saved: every step is said, once`, async ({ page }) => {
      const NAME = kind.toUpperCase();
      let d: () => Obj = () => st();
      let answer: () => [number, Obj] = () => [503, notSaved(kind)];
      await open(page, () => d());
      await page.route(`**/api/ops/trading-${kind}`, (r) => {
        const [code, body] = answer();
        d = () => st(code === 503 ? (kind === "kill" ? killWaits() : haltWaits())
          : kind === "kill" ? { kill: true, kill_until: at(60) } : { operator_halt: { until: at(60), set_at: at(0) } });
        return r.fulfill(json(code, body));
      });
      await page.getByTestId("rail-controls").locator("summary").click();
      const button = page.getByTestId(`menu-emergency-${kind}`);
      const said = page.getByTestId("menu-emergency-result");
      const waits = page.getByTestId(`menu-emergency-${kind}-pending`);
      await expect(waits).toHaveCount(0);
      await button.click();
      await button.click();
      await expect(said).toContainText(`${NAME} IS NOT SAVED. Press ${NAME} once more now.`);
      await expect(said).toHaveAttribute("data-ok", "false");
      // the first pill says it too, and is whole on the phone
      const first = page.getByTestId("rail-trading");
      await expect(first).toContainText(kind === "kill" ? "KILL SET, NOT SAVED" : "HALTED, NOT SAVED");
      const box = (await first.boundingBox())!;
      const controls = (await page.getByTestId("rail-controls").locator("summary").boundingBox())!;
      expect(box.x + box.width).toBeLessThanOrEqual(controls.x);
      await expect(page.getByTestId(`rail-${kind}`)).toContainText("not saved");
      // one sentence once: the line beside the buttons waits while the answer says it
      await expect(waits).toHaveCount(0);
      if (kind === "kill") await expect(page.getByTestId("kill-pending")).toHaveText(NOT_SAVED);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= 375)).toBe(true);
      answer = () => [200, { ok: true, [kind]: true, until: at(60), this_until: at(60) }];
      await button.click();
      await button.click();
      await expect(said).toContainText("Saved.");
      await expect(said).toHaveAttribute("data-ok", "true");
      await expect(waits).toHaveCount(0);
      await expect(first).not.toContainText("NOT SAVED");
    });

    test(`${kind.toUpperCase()} not saved, and the page opened afterwards: the line beside the buttons`, async ({ page }) => {
      await open(page, () => st(kind === "kill" ? killWaits() : haltWaits()));
      await page.getByTestId("rail-controls").locator("summary").click();
      await expect(page.getByTestId("menu-emergency-result")).toHaveCount(0);
      await expect(page.getByTestId(`menu-emergency-${kind}-pending`)).toHaveText(
        `◆ ${kind.toUpperCase()} is not saved yet. A restart loses it. Press once more, or ${RAILWAY}.${kind === "halt" ? ` ${WITHDRAWN}` : ""}`);
    });
  }

  test("a kill lift nobody confirmed clears an older KILL answer, and leaves a HALT's", async ({ page }) => {
    let d: Obj = {};
    await open(page, () => st(d));
    await page.route("**/api/ops/trading-kill-lift", (r) => r.fulfill(json(504, { error: "backend_timeout" })));
    for (const kind of ["kill", "halt"] as const) {
      await page.route(`**/api/ops/trading-${kind}`, (r) => {
        d = { kill: true, kill_until: at(60), operator_halt: { until: at(60), set_at: at(0) } };
        return r.fulfill(json(200, { ok: true, until: at(60) }));
      });
    }
    await page.getByTestId("rail-controls").locator("summary").click();
    const menu = page.getByTestId("rail-controls");
    const said = page.getByTestId("menu-emergency-result");
    for (const [kind, left] of [["kill", 0], ["halt", 1]] as const) {
      await page.getByTestId(`menu-emergency-${kind}`).click();
      await page.getByTestId(`menu-emergency-${kind}`).click();
      await expect(said).toContainText(`${kind.toUpperCase()} set — until`);
      await menu.getByRole("button", { name: "Lift operator kill" }).click();
      await page.getByTestId("menu-kill-lift-confirm").click();
      await expect(page.getByTestId("menu-kill-lift-result")).toHaveText(UNSURE);
      await expect(said).toHaveCount(left);
    }
  });

  test("the Safety panel names a used re-arm token, and results still out", async ({ page }) => {
    let halt: Obj = { active: true, reason: "drawdown_halt", since: at(-3), rearm: "x", token: "used_before" };
    await open(page, () => st({ halt, last_tick: { at: at(-0.1), outcome: "halted" } }));
    await expect(page.getByTestId("halt-token")).toHaveText("This re-arm token was used before. Set a value never used before.");
    halt = { active: false, reason: null, since: null, rearm: null, token: "unchanged", pending_settlement: true };
    await page.reload();
    await hydrated(page);
    await page.locator("#watch-token").fill(TOKEN);
    await expect(page.getByTestId("halt-waits")).toHaveText("Waiting for results: nothing is placed until they are in.");
  });

  test("the lifts: not confirmed, then nothing here to lift, on the page", async ({ page }) => {
    let code = 503;
    await open(page, () => st({ kill: true, kill_until: at(60), operator_halt: { until: at(60), set_at: at(-5) } }));
    await page.route("**/api/ops/trading-kill-lift", (r) => r.fulfill(json(code, code === 503 ? liftUnsure("kill")
      : { ok: true, lifted: false, kill_until: null, env_kill: false })));
    await page.route("**/api/ops/trading-halt-lift", (r) => r.fulfill(json(code, code === 503 ? liftUnsure("halt")
      : { ok: true, lifted: false, operator_halt: null, automatic_halt: null, kill: false })));
    const lift = async () => {
      await page.getByTestId("kill-lift").getByRole("button", { name: "Lift operator kill" }).click();
      await page.getByTestId("kill-lift-confirm").click();
      await page.getByTestId("halt-lift").click();
      await page.getByTestId("halt-lift-confirm").click();
    };
    await lift();
    await expect(page.getByTestId("kill-lift-result")).toHaveText(UNSURE);
    await expect(page.getByTestId("emergency-result")).toHaveText(UNSURE);
    code = 200;
    await lift();
    await expect(page.getByTestId("kill-lift-result")).toContainText("The lift is saved and ends any earlier kill");
    await expect(page.getByTestId("emergency-result")).toContainText("The lift is saved and ends any earlier halt");
  });
});
