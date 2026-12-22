import { test, expect, type Page } from "@playwright/test";
import { BOARD_REFRESH_MS } from "../src/lib/pickerApi";
import { BOARD_EIGHT, REVIEW_EIGHT, routeEight } from "./eight-columns";

// A TAB LEFT OPEN ASKS FOR ITS BOARD AGAIN (2026-12-22). It used to keep the
// board it was opened with until a reload, with only a "built" stamp to say
// so. The board on screen stays through a refresh; nothing is asked while
// the tab is hidden.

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

test("in view: asked again after ten minutes, no sooner, and the columns never "
  + "leave", async ({ page }) => {
    const seen = await open(page, (n) => board(n === 1 ? 0 : 10));
    const stamp = page.getByText(/^built /);
    await expect(stamp).toContainText("5:00:00 AM");
    await page.evaluate(() => {
      const w = window as unknown as { __gone?: boolean };
      new MutationObserver(() => {
        if (!document.querySelector('[data-testid="league-col"]')) w.__gone = true;
      }).observe(document, { childList: true, subtree: true });
    });
    await page.clock.runFor(BOARD_REFRESH_MS - 30_000);
    expect(seen).toEqual({ board: 1, review: 1 });
    await page.clock.runFor(60_000);
    await expect(stamp).toContainText("5:10:00 AM");
    await expect(stamp).not.toContainText("refreshing");
    expect(seen).toEqual({ board: 2, review: 2 });
    expect(await page.evaluate(() => (window as unknown as { __gone?: boolean }).__gone))
      .toBeUndefined();
  });

test("hidden: nothing is asked, however long; the first look asks at once",
  async ({ page }) => {
    const seen = await open(page, (n) => board(n === 1 ? 0 : 180));
    await setHidden(page, true);
    for (let i = 0; i < 18; i += 1) await page.clock.runFor(10 * 60_000);
    expect(seen.board).toBe(1);
    await setHidden(page, false);
    await expect.poll(() => seen.board).toBe(2);
    await expect(page.getByText(/^built /)).toContainText("8:00:00 AM");
    // a second glance is not a second read
    await setHidden(page, true);
    await setHidden(page, false);
    await page.clock.runFor(60_000);
    expect(seen.board).toBe(2);
  });

for (const [name, bad] of [
  ["a 503", json({ detail: "picker board unavailable" }, 503)],
  ["an answer that is not a board", json(null)],
] as const) {
  test(`${name} on a refresh keeps the board and says how old it is, with its day`,
    async ({ page }) => {
      await open(page, (n) => (n === 1 ? board(0) : bad));
      await setHidden(page, true);
      await page.clock.fastForward(26 * 3_600_000);
      await setHidden(page, false);
      const stale = page.getByTestId("board-stale");
      await expect(stale).toContainText("showing data from Sep 15, 5:00 AM");
      await expect(page.getByTestId("league-col").first()).toBeVisible();
      await expect(page.getByTestId("board-error")).toHaveCount(0);
    });
}

test("an older copy from another edge does not replace a newer board", async ({ page }) => {
  const seen = await open(page, (n) => board(n === 1 ? 0 : -5));
  await page.clock.runFor(BOARD_REFRESH_MS + 30_000);
  await expect.poll(() => seen.board).toBe(2);
  await expect(page.getByText(/^built /)).toContainText("5:00:00 AM");
});
