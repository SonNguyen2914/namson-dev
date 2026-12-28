import { expect, test, type Page } from "@playwright/test";
import { hydrated } from "./operator-console";
import { readsLanded, watchReads } from "./reads-landed";
import { qaBook, qaCandidates, qaLedger, qaStatusWithCareful } from "./console-fixtures";

// WHAT IS BEING TYPED STAYS WHILE THE PAGE CHANGES AROUND IT (2026-12-28).
// The first status opens the console, a refusal closes it. The two token
// fields used to be drawn anew each time: the caret was gone and the rest of
// a secret went nowhere. Hermetic; every token here is made up.

type Answer = { status?: number; body?: unknown };
const json = (a: Answer) => ({ status: a.status ?? 200, contentType: "application/json", body: JSON.stringify(a.body ?? null) });
const GOOD: Answer = { body: qaStatusWithCareful({ operator_halt: { until: null, set_at: null } }) };
const BAD: [string, Answer][] = [
  ["a 502", { status: 502, body: {} }],
  ["not ready", { status: 503, body: { detail: "the live plane is not configured" } }],
  ["refused", { status: 403, body: { detail: "made up: refused" } }],
];

/** The page with `token` typed. A status answer waits until `answer` is
 *  called, and each call answers one read. */
async function open(page: Page, token = "made-up-token") {
  await page.clock.install();
  await watchReads(page);
  const asked: (() => Promise<void>)[] = [];
  let next: Answer = GOOD;
  await page.route("**/api/ops/trading-status", (r) => { asked.push(() => r.fulfill(json(next))); });
  await page.route("**/api/ops/trading-book", (r) => r.fulfill(json({ body: qaBook() })));
  await page.route("**/api/ops/trading-candidates", (r) => r.fulfill(json({ body: qaCandidates() })));
  await page.route("**/api/ops/trading-ledger**", (r) => r.fulfill(json({ body: qaLedger() })));
  await page.goto("/ops/trading");
  await hydrated(page, true);
  await page.locator("#watch-token").pressSequentially(token);
  await page.clock.runFor(700);
  return async (a: Answer) => {
    next = a;
    await expect.poll(async () => {
      if (asked.length === 0) await page.clock.runFor(1_000);
      return asked.length;
    }).toBeGreaterThan(0);
    await asked.shift()!();
    await readsLanded(page);
  };
}
const console_ = (page: Page) => page.getByTestId("ops-console");

for (const id of ["#watch-token", "#trading-secret"]) {
  test(`${id}: typed on while the console opens, and the caret stays in its place`, async ({ page }) => {
    const answer = await open(page, "made-up-tken");
    const field = page.locator(id);
    if (id !== "#watch-token") await field.pressSequentially("made-up-tken");
    for (let i = 0; i < 3; i += 1) await field.press("ArrowLeft");
    await answer(GOOD);
    await expect(console_(page)).toBeVisible();
    await expect(field).toBeFocused();
    await page.keyboard.type("o");
    await expect(field).toHaveValue("made-up-token");
  });
}

for (const [what, bad] of BAD) {
  test(`${what} first, then good answers, then ${what} again: the secret is typed through all of it`, async ({ page }) => {
    const answer = await open(page);
    const field = page.locator("#trading-secret");
    await field.focus();
    let typed = "";
    const on = async (t: string) => {
      await page.keyboard.type(t);
      typed += t;
      await expect(field).toHaveValue(typed);
      await expect(field).toBeFocused();
    };
    await on("one");
    await answer(bad);
    await expect(console_(page)).toHaveCount(0);
    await on("-two");
    if (bad.status === 403) {
      // a refused token is not asked again by itself
      await page.getByTestId("ops-try-again").click();
      await field.focus();
      await page.keyboard.press("End");
    }
    await answer(GOOD);
    await expect(console_(page)).toBeVisible();
    await on("-three");
    await answer(GOOD);
    await on("-four");
    await answer(bad);
    await expect(console_(page)).toHaveCount(bad.status === 403 ? 0 : 1);
    await on("-five");
    await expect(page.locator("#watch-token")).toHaveValue("made-up-token");
  });
}

test("a console that cannot be drawn leaves the fields alone too", async ({ page }) => {
  await page.addInitScript(() => {
    const Real = window.URLSearchParams;
    window.URLSearchParams = new Proxy(Real, { construct(t, a) {
      if ((window as unknown as { breakIt?: boolean }).breakIt) throw new Error("made up: the console cannot be drawn");
      return new t(...a);
    } });
  });
  const answer = await open(page);
  const field = page.locator("#trading-secret");
  await field.focus();
  await page.keyboard.type("one");
  await page.evaluate(() => { (window as unknown as { breakIt: boolean }).breakIt = true; });
  await answer(GOOD);
  await expect(page.getByTestId("stops-only")).toContainText("The console failed to load");
  await page.keyboard.type("-two");
  await page.evaluate(() => { (window as unknown as { breakIt: boolean }).breakIt = false; });
  await answer(GOOD);
  await expect(console_(page)).toBeVisible();
  await page.keyboard.type("-three");
  await expect(field).toHaveValue("one-two-three");
});

test("what is typed goes into no address, no storage and no log", async ({ page }) => {
  const said: string[] = [];
  const urls: string[] = [];
  page.on("console", (m) => said.push(m.text()));
  page.on("request", (r) => urls.push(r.url()));
  const answer = await open(page);
  await page.locator("#trading-secret").focus();
  await page.keyboard.type("made-up-");
  await answer(GOOD);
  await expect(console_(page)).toBeVisible();
  await page.keyboard.type("secret");
  await expect(page.locator("#trading-secret")).toHaveValue("made-up-secret");
  const kept = await page.evaluate(() => JSON.stringify([
    { ...localStorage }, { ...sessionStorage }, document.cookie, location.href, history.state]));
  for (const text of [kept, ...said, ...urls]) {
    expect(text).not.toContain("made-up-secret");
    expect(text).not.toContain("made-up-token");
  }
});
