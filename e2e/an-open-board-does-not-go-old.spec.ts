import { test, expect, type Page } from "@playwright/test";
import { boardFrom } from "../src/lib/boardAge";
import { BOARD_EIGHT, REVIEW_EIGHT, routeEight } from "./eight-columns";

// A TAB LEFT OPEN SAYS HOW OLD ITS BOARD IS (2026-12-22), and asks for a new
// one only when the reader presses refresh. It never asks by itself: a board
// read captures snapshots (a-live-minute-has-an-age.spec.ts holds that rule;
// this file holds the age, the button and what a failed press leaves).

const json = (body: unknown, status = 200) =>
  ({ status, contentType: "application/json", body: JSON.stringify(body) });
const START = "2026-09-15T12:00:00Z";
const later = (min: number) => new Date(Date.parse(START) + min * 60_000).toISOString();

async function setHidden(page: Page, hidden: boolean) {
  await page.evaluate((h) => {
    Object.defineProperty(document, "visibilityState",
      { configurable: true, get: () => (h ? "hidden" : "visible") });
    document.dispatchEvent(new Event("visibilitychange"));
  }, hidden);
}

/** the board and its tail, counted, each answered by `answer(n)` */
async function open(page: Page, answer: (n: number) => ReturnType<typeof json>) {
  const seen = { board: 0, review: 0 };
  await page.clock.install({ time: new Date(START) });
  await routeEight(page);
  await page.route("**/api/picker/board**", (r) => {
    seen.board += 1;
    return r.fulfill(answer(seen.board));
  });
  await page.route("**/api/picker/review**", (r) => {
    seen.review += 1;
    return r.fulfill(json(REVIEW_EIGHT));
  });
  await page.goto("/trivela");
  await page.getByTestId("league-col").first().waitFor();
  return seen;
}
const board = (min: number) => json({ ...BOARD_EIGHT, generated_at: later(min) });

const age = (page: Page) => page.getByTestId("board-age");
const refresh = (page: Page) => age(page).getByRole("button", { name: "refresh" });
/** Forward, then one tick of the age's own clock. */
async function pass(page: Page, ms: number) {
  await page.clock.fastForward(ms);
  await page.clock.runFor(31_000);
}

test("the stamp gives the board's age from ten minutes on, and time or a return "
  + "to the tab asks for nothing", async ({ page }) => {
    const seen = await open(page, () => board(0));
    await pass(page, 8 * 60_000);
    await expect(age(page)).toHaveCount(0);
    await pass(page, 2 * 60_000);
    await expect(age(page)).toHaveText(/ 1[01] min old · refresh/);
    await setHidden(page, true);
    await pass(page, 26 * 3_600_000);
    await setHidden(page, false);
    await page.clock.runFor(120_000);
    await expect(age(page)).toContainText("26 h old");
    expect(seen).toEqual({ board: 1, review: 1 });
  });

for (const width of [320, 390, 430]) {
  test(`at ${width} px the age and its button are inside the screen`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await open(page, () => board(0));
    await pass(page, 26 * 3_600_000);
    await expect(age(page)).toContainText("26 h old");
    const box = (await refresh(page).boundingBox())!;
    expect(box.x + box.width).toBeLessThanOrEqual(width);
    const line = (await page.getByTestId("board-provenance").boundingBox())!;
    expect(box.y + box.height).toBeLessThanOrEqual(line.y + line.height);
    expect(line.height, "still one line").toBeLessThan(40);
  });
}

test("pressing refresh reads the board once, with the old one on screen until "
  + "the new one lands", async ({ page }) => {
    const seen = await open(page, (n) => board(n === 1 ? 0 : 11));
    await page.evaluate(() => {
      const w = window as unknown as { __gone?: boolean };
      new MutationObserver(() => {
        if (!document.querySelector('[data-testid="league-col"]')) w.__gone = true;
      }).observe(document, { childList: true, subtree: true });
    });
    await pass(page, 10 * 60_000);
    await refresh(page).click();
    await expect(page.getByText(/^built /)).toContainText("5:11:00 AM");
    await expect(age(page)).toHaveCount(0);
    expect(seen).toEqual({ board: 2, review: 2 });
    expect(await page.evaluate(() => (window as unknown as { __gone?: boolean }).__gone))
      .toBeUndefined();
  });

test("the age counts from the older of the read and the build", () => {
  const read = Date.parse(later(20));
  expect(boardFrom(read, later(9))).toBe(Date.parse(later(9)));
  expect(boardFrom(read, later(25))).toBe(read);   // built "ahead": a clock that is off
  for (const none of ["", "soon", null, undefined]) expect(boardFrom(read, none)).toBe(read);
});

test("a press answered with an eleven-minute-old copy does not look fresh", async ({ page }) => {
  // the second read, about 11 minutes in, gets the board built at the start
  const seen = await open(page, () => board(0));
  await pass(page, 11 * 60_000);
  await refresh(page).click();
  await expect.poll(() => seen.board).toBe(2);
  await expect(refresh(page)).toBeVisible();
  await expect(age(page)).toContainText(/1[12] min old/);
});

for (const [name, bad] of [
  ["a 503", json({ detail: "picker board unavailable" }, 503)],
  ["an answer that is not a board", json(null)],
] as const) {
  test(`${name} after a press keeps the board and says how old it is, with its day`,
    async ({ page }) => {
      await open(page, (n) => (n === 1 ? board(0) : bad));
      await pass(page, 26 * 3_600_000);
      await refresh(page).click();
      const stale = page.getByTestId("board-stale");
      await expect(stale).toContainText("showing data from Sep 15, 5:00 AM");
      await expect(page.getByTestId("league-col").first()).toBeVisible();
      await expect(page.getByTestId("board-error")).toHaveCount(0);
    });
}
