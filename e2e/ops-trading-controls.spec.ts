import { expect, test, type Page } from "@playwright/test";
import { hydrated, view } from "./operator-console";
import { at, qaBook, qaCandidates, qaLedger, qaStatusWithCareful } from "./console-fixtures";
import { SEND_MS } from "../src/lib/consoleSend";

// THE CONTROLS THEMSELVES (2026-12-22, for the owner's yes): KILL and HALT
// without a status, 24 hours first and 44 px tall; a lift's question that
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
    await page.getByTestId("rail-controls").locator("summary").click();
    await expect(page.getByTestId("menu-emergency-result")).toContainText("KILL NOT CONFIRMED");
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

test("24 hours is chosen first, and every control is at least 44 px (M2)", async ({ page }) => {
  await type(page, () => ({ body: st({ kill: true, kill_until: at(300), operator_halt: { until: at(300), set_at: at(-5) } }) }));
  const sent = await capture(page, "trading-kill", () => ({ body: { ok: true, until: at(1440) } }));
  await page.getByTestId("rail-controls").locator("summary").click();
  await expect(page.getByTestId("menu-emergency-dur-day")).toHaveAttribute("data-checked", "true");
  await page.getByTestId("menu-halt-lift").click();
  await page.getByTestId("menu-kill-lift").getByRole("button", { name: "Lift operator kill" }).click();
  for (const id of ["emergency-kill", "emergency-halt", "emergency-dur-hour", "emergency-dur-today", "emergency-dur-day",
    "halt-lift-confirm", "kill-lift-confirm", "kill-lift-cancel"]) {
    const b = (await page.getByTestId(`menu-${id}`).boundingBox())!;
    expect(b.height, id).toBeGreaterThanOrEqual(44);
    expect(b.width, id).toBeGreaterThanOrEqual(44);
  }
  await page.getByTestId("menu-emergency-kill").click();
  await page.getByTestId("menu-emergency-kill").click();
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0].body).toEqual({ minutes: 1440 });
});

test.describe("a lift's question lapses (M6)", () => {
  const both = (kill = at(300), halt = at(300)) => st({ kill: true, kill_until: kill, operator_halt: { until: halt, set_at: at(-5) } });
  const ask = async (page: Page) => {
    await page.getByTestId("kill-lift").getByRole("button", { name: "Lift operator kill" }).click();
    await page.getByTestId("halt-lift").click();
    await expect(page.getByTestId("kill-lift-confirm")).toBeVisible();
    await expect(page.getByTestId("halt-lift-confirm")).toBeVisible();
  };
  test("after 15 seconds, and when the page is hidden; nothing is sent", async ({ page }) => {
    await page.clock.install();
    const s = both();
    await type(page, () => ({ body: s }), true);
    const sent = [await capture(page, "trading-kill-lift", () => ({})), await capture(page, "trading-halt-lift", () => ({}))];
    await ask(page);
    await page.clock.runFor(12_000);
    await expect(page.getByTestId("kill-lift-confirm")).toBeVisible();
    await page.clock.runFor(4_000);
    await expect(page.getByTestId("kill-lift-confirm")).toHaveCount(0);
    await expect(page.getByTestId("halt-lift-confirm")).toHaveCount(0);
    await ask(page);
    await page.evaluate(() => {
      Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await expect(page.getByTestId("kill-lift-confirm")).toHaveCount(0);
    await expect(page.getByTestId("halt-lift-confirm")).toHaveCount(0);
    expect(sent.flat()).toEqual([]);
  });
  test("when the stop it was asked of changes, that question alone", async ({ page }) => {
    await page.clock.install();
    const k = at(300), h = at(300);
    let s = both(k, h);
    await type(page, () => ({ body: s }), true);
    await page.clock.runFor(10_000);
    await ask(page);
    s = both(at(900), h);
    await page.clock.runFor(6_500);
    await expect(page.getByTestId("kill-lift-confirm")).toHaveCount(0);
    await expect(page.getByTestId("halt-lift-confirm")).toBeVisible();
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
  await expect(page.getByTestId("book-outcome")).toContainText("no answer came back");
  await view(page, "#model");
  await page.getByTestId("careful-comp").first().click();
  await expect(page.getByTestId("careful-said")).toContainText("may or may not have changed");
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
