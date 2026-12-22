import { expect, test, type Page } from "@playwright/test";
import { hydrated } from "./operator-console";
import { at, qaBook, qaCandidates, qaLedger, qaStatusWithCareful } from "./console-fixtures";
import { attention, pendingWords } from "../src/lib/consoleModel";
import { railItems } from "../src/components/console/shell";
import { answerNow, describeEmergency, describeHaltLift } from "../src/components/console/Emergency";
import { describeLift } from "../src/components/TradingKillLift";

// A STOP THAT IS NOT SAVED, AND A LIFT THAT MAY HAVE WORKED (2026-12-22).
//
// The backend's kill and halt hold in the app process at the press, before
// their journal row is written. Until it is, the status carries them in
// `pending_stops`: the pill turns, and a restart forgets them. Each state is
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

const HOLDS_HERE = "Holds in this app process only: not recorded yet. A restart forgets it.";
const SELLS_TOO = "While it cannot be saved, every trader order is withdrawn, protective sells too.";
const AGAIN = "Press again until it says it is recorded, or set TRADING_KILL.";
const UNSURE = "Lift not confirmed: it may have taken effect. Look at the pill, then press again if needed.";

const rail = (d: Obj) => Object.fromEntries(railItems(d, Date.now()).map((i) => [i.key, i]));
const alarm = (d: Obj, id: string) => attention({ now: Date.now(), status: d, statusAgeMs: 0, statusRead: { kind: "ok" },
  candidates: null, candidatesRead: { kind: "ok" }, book: null, bookRead: { kind: "ok" }, ledger: null, ledgerRead: { kind: "ok" } }).find((a) => a.id === id)!;

test.describe("a stop that is not recorded yet", () => {
  test("KILL: the pill, its words and the attention line", () => {
    const d = st(killWaits());
    expect(pendingWords(d, "kill")).toBe(HOLDS_HERE);
    expect(rail(d).kill.value).toMatch(/^ACTIVE · until .* PT · not recorded$/);
    expect(rail(d).kill.title).toContain(HOLDS_HERE);
    expect(alarm(d, "kill").title).toBe("Kill switch active, not recorded yet");
    expect(alarm(d, "kill").detail).toContain(HOLDS_HERE);
  });

  test("HALT: the same, and no word says that protective sells continue", () => {
    const d = st(haltWaits());
    expect(pendingWords(d, "halt")).toBe(`${HOLDS_HERE} ${SELLS_TOO}`);
    expect(rail(d).halt.value).toMatch(/^ACTIVE · until .* PT · not recorded$/);
    expect(alarm(d, "operator-halt").title).toMatch(/^Operator halt active until .* PT, not recorded yet: no new buys$/);
    for (const words of [rail(d).trading.title, rail(d).halt.title, alarm(d, "operator-halt").detail!]) {
      expect(words).toContain(`${HOLDS_HERE} ${SELLS_TOO}`);
      expect(words).not.toMatch(/sells continue/);
    }
  });

  test("a HALT that waits under a loss halt is still said", () => {
    const d = st({ ...haltWaits(), halt: { active: true, reason: "daily_loss_halt", since: at(-3), rearm: "x" } });
    expect(rail(d).halt.title).toContain(SELLS_TOO);
  });

  test("a longer, recorded stop holds as well: a restart does not end that one", () => {
    const d = st({ kill: true, kill_until: at(300), pending_stops: { ...NONE, kill: wait(60) } });
    expect(pendingWords(d, "kill")).toBe("A longer one is recorded and holds; a shorter one pressed here is not recorded yet.");
    expect(rail(d).kill.value).not.toContain("not recorded");
    expect(alarm(d, "kill").title).toBe("Kill switch active");
  });

  test("recorded, or a backend that sends no pending_stops: the words of before", () => {
    const halt = { operator_halt: { until: at(60), set_at: at(-1) } };
    for (const base of [st, before]) {
      const d = base({ kill: true, kill_until: at(60), ...halt });
      expect(pendingWords(d, "kill")).toBeNull();
      expect(rail(d).kill.value).toMatch(/^ACTIVE · until .* PT$/);
      expect(alarm(d, "kill").title).toBe("Kill switch active");
      expect(rail(base(halt)).trading.title).toContain("protective sells continue");
      expect(rail(base(halt)).halt.title).toContain("protective sells continue");
      expect(alarm(base(halt), "operator-halt").detail).toContain("protective sells continue");
    }
  });
});

test.describe("what a press of KILL or HALT answers", () => {
  test("503 not_confirmed: where it holds, until when, and press again whatever the pill says", () => {
    for (const kind of ["kill", "halt"] as const) {
      const o = describeEmergency(kind, 503, notSaved(kind));
      expect(o.ok).toBe(false);
      expect(o.text).toMatch(new RegExp(`^${kind.toUpperCase()} NOT CONFIRMED: not recorded yet\\. It holds in this app process only, until .* PT; a restart forgets it\\.`));
      expect(o.text).toContain(AGAIN);
      expect(o.text).not.toContain("If the first pill");
      expect(o.text.includes("protective sells too")).toBe(kind === "halt");
      const nowhere = describeEmergency(kind, 503, notSaved(kind, false));
      expect(nowhere).toMatchObject({ ok: false, text: `${kind.toUpperCase()} NOT CONFIRMED: it was not recorded and may not hold anywhere. ${AGAIN}` });
    }
  });

  test("any other 503 (the backend before) keeps its words", () => {
    expect(describeEmergency("kill", 503, { detail: "the live plane is not configured" }).text)
      .toContain("If the first pill at the top does not turn to KILL SET or KILLED, press again.");
  });

  test("409 not_in_force: a lift came after it", () => {
    const o = describeEmergency("kill", 409, { ok: false, error: "not_in_force", kind: "kill", until: null, detail: "…" });
    expect(o).toMatchObject({ ok: false, text: "KILL NOT in force: it was recorded, but a lift came after it. Press again, or set TRADING_KILL." });
    expect(describeEmergency("halt", 409, { ok: false, error: "not_in_force", until: at(5) }).text)
      .toMatch(/^HALT NOT in force: .* Another one holds only until .* PT\. Press again/);
  });

  test("200: recorded; and when an earlier, longer one is what holds, that is said", () => {
    const same = at(60);
    for (const body of [{ ok: true, until: same }, { ok: true, until: same, this_until: same }]) {
      const o = describeEmergency("kill", 200, body);
      expect(o.text).toMatch(/^KILL set — until .* PT\. Recorded\. The trader's next tick/);
      expect(o.text).not.toContain("earlier");
    }
    const longer = describeEmergency("halt", 200, { ok: true, until: at(300), this_until: at(60) });
    expect(longer.ok).toBe(true);
    expect(longer.text).toMatch(/^HALT set — until .* PT: an earlier, longer one is in force\. This press is recorded until .* PT\./);
    expect(describeEmergency("kill", 200, { ok: true, until: at(300), this_until: at(60), source: "pending" }).text)
      .toContain("an earlier, longer one is in force, but not recorded yet");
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
      expect(saved.text).toMatch(new RegExp(`^${NAME} is recorded now — in force until .* PT\\.$`));
      // a restart forgot it
      expect(answerNow(said, st(), 2_000, now)).toMatchObject({ ok: false,
        text: `${NAME} NOT CONFIRMED: it was not recorded, and the newest status does not show it. ${AGAIN}` });
      expect(answerNow({ ...said, seen: true }, st(), 2_000, now), "recorded once, then lifted").toBeNull();
      expect(answerNow(said, st(), 2_000, now + 61 * 60_000), "past its end").toBeNull();
    }
    const kill = { ...describeEmergency("kill", 503, notSaved("kill")), at: 1_000, seen: false };
    expect(answerNow(kill, st({ kill: true, kill_until: null, kill_unreadable: true }), 2_000, now),
      "a kill switch that cannot be read proves nothing").toBe(kill);
    expect(answerNow(kill, st({ kill: true, kill_until: at(5) }), 2_000, now)?.ok, "a shorter kill is not this one").toBe(false);
  });
});

test.describe("what a lift answers", () => {
  test("TRADING_KILL is blamed only when the backend says so", () => {
    const newer = describeLift(200, { ok: true, lifted: true, kill_until: at(30), env_kill: false }, true);
    expect(newer.ok).toBe(false);
    expect(newer.text).toMatch(/^Lifted, but a newer operator kill is still in force until .* PT\. Lift again to end it\.$/);
    expect(describeLift(200, { ok: true, lifted: false, kill_until: at(30), env_kill: false }, true).text)
      .toMatch(/^A newer operator kill is still in force until/);
    const env = describeLift(200, { ok: true, lifted: true, kill_until: at(5), env_kill: true }, true);
    expect(env.ok).toBe(false);
    expect(env.text).toContain("TRADING_KILL on Railway");
    expect(env.text).not.toContain("Lift again");
  });

  test("nothing to lift here: recorded all the same, and claimed only of a backend that does it", () => {
    const k = { ok: true, lifted: false, kill_until: null, env_kill: false };
    const h = { ok: true, lifted: false, operator_halt: null, automatic_halt: null, kill: false };
    expect(describeLift(200, k, true)).toEqual({ ok: true, text: "No operator kill was in force here. The lift was recorded, and ends any earlier kill another container still holds." });
    expect(describeHaltLift(200, h, true)).toEqual({ ok: true, text: "No operator halt was in force here. The lift was recorded, and ends any earlier halt another container still holds." });
    // the backend before writes nothing then
    expect(describeLift(200, k).text).toBe("Nothing to lift — no operator kill was in force.");
    expect(describeHaltLift(200, h).text).toBe("Nothing to lift — no operator halt was in force.");
  });

  test("a newer halt outlives the lift", () => {
    const halt = { until: at(30), set_at: at(0) };
    const o = describeHaltLift(200, { ok: true, lifted: true, operator_halt: halt }, true);
    expect(o.ok).toBe(false);
    expect(o.text).toMatch(/^Lifted, but a newer operator halt holds until .* PT\. Lift again to end it\.$/);
    expect(describeHaltLift(200, { ok: true, lifted: false, operator_halt: halt }, true).text).toMatch(/^A newer operator halt holds until/);
    expect(describeHaltLift(200, { ok: true, lifted: true, operator_halt: null }, true)).toMatchObject({ ok: true });
  });

  test("503 not_confirmed: it may have worked; any other 503 as before", () => {
    expect(describeLift(503, liftUnsure("kill"), true)).toEqual({ ok: false, text: UNSURE });
    expect(describeHaltLift(503, liftUnsure("halt"), true)).toEqual({ ok: false, text: UNSURE });
    expect(describeLift(503, { detail: "no plane" }).text).toBe("Lift failed: HTTP 503 — no plane.");
    expect(describeHaltLift(503, { detail: "no plane" }).text).toContain("Halt lift not confirmed: HTTP 503 — no plane");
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
    test(`${kind.toUpperCase()} not saved, pressed again, recorded: every step is said beside the buttons`, async ({ page }) => {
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
      await expect(said).toContainText(`${kind.toUpperCase()} NOT CONFIRMED: not recorded yet.`);
      await expect(said).toHaveAttribute("data-ok", "false");
      await expect(said).toContainText(AGAIN);
      // the pill has turned all the same, and the page says why that is not enough
      await expect(page.getByTestId(`rail-${kind}`)).toContainText("not recorded");
      await expect(waits).toContainText(HOLDS_HERE);
      await expect(waits).toContainText(AGAIN);
      if (kind === "halt") await expect(waits).toContainText(SELLS_TOO);
      else await expect(page.getByTestId("kill-pending")).toHaveText(HOLDS_HERE);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= 375)).toBe(true);
      answer = () => [200, { ok: true, [kind]: true, until: at(60), this_until: at(60) }];
      await button.click();
      await button.click();
      await expect(said).toContainText("Recorded.");
      await expect(said).toHaveAttribute("data-ok", "true");
      await expect(waits).toHaveCount(0);
      await expect(page.getByTestId(`rail-${kind}`)).not.toContainText("not recorded");
    });
  }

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
    await expect(page.getByTestId("kill-lift-result")).toContainText("The lift was recorded, and ends any earlier kill");
    await expect(page.getByTestId("emergency-result")).toContainText("The lift was recorded, and ends any earlier halt");
  });
});
