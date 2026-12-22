import { test, expect, type Page } from "@playwright/test";
import { tabStep } from "../src/lib/tabKeys";
import { routeEight, serveEight } from "./eight-columns";

// WHAT A KEYBOARD AND A SCREEN READER FIND (2026-12-22): one main landmark a
// page, headings that skip no level, and a row of tabs that is one Tab stop
// moved through with the arrows. Read at 375 and 1280 px.

const offline = (page: Page) => page.route("**/api/**", (r) => r.fulfill({
  status: 503, contentType: "application/json", body: JSON.stringify({ detail: "none" }) }));

test("the arrows wrap, Home and End do not, and no other key moves", () => {
  expect([tabStep("ArrowRight", 2, 3), tabStep("ArrowLeft", 0, 3)]).toEqual([0, 2]);
  expect([tabStep("Home", 1, 3), tabStep("End", 1, 3)]).toEqual([0, 2]);
  expect([tabStep("Tab", 1, 3), tabStep("ArrowRight", 0, 0)]).toEqual([null, null]);
});

for (const path of ["/", "/trivela", "/trivela/leagues", "/trivela/friendlies", "/trivela/ratings",
  "/trivela/leagues-cup", "/trivela/wc26", "/trivela/bots", "/trivela/var",
  "/trivela/comp/asean", "/trivela/friendlies/1234567", "/trivela/epl/740001", "/no-such-page"]) {
  test(`${path} has one main landmark and skips no heading level`, async ({ page }) => {
    await offline(page);
    await routeEight(page);
    await page.goto(path);
    await expect(page.getByRole("main")).toHaveCount(1);
    await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
    const levels = await page.evaluate(() =>
      [...document.querySelectorAll("h1,h2,h3,h4,h5,h6")]
        .filter((h) => h.checkVisibility()).map((h) => Number(h.tagName[1])));
    levels.forEach((l, i) => expect(l, `${levels}`).toBeLessThanOrEqual((levels[i - 1] ?? 0) + 1));
  });
}

test("the Leagues Cup seasons are one Tab stop, moved through with the arrows",
  async ({ page }) => {
    await page.goto("/trivela/leagues-cup");
    const tabs = page.getByTestId("lc-season-tab");
    const n = await tabs.count();
    expect(n).toBeGreaterThan(1);
    await tabs.first().focus();
    await page.keyboard.press("ArrowRight");
    await expect(tabs.nth(1)).toBeFocused();
    await expect(tabs.nth(1)).toHaveAttribute("aria-selected", "true");
    const season = (await tabs.nth(1).textContent())!.slice(0, 4);
    await expect(page.getByRole("tabpanel").getByRole("region", { name: `${season} bracket` }))
      .toBeVisible();
    await page.keyboard.press("End");
    await expect(tabs.nth(n - 1)).toBeFocused();
    expect(await tabs.evaluateAll((t) => t.filter((x) => (x as HTMLElement).tabIndex >= 0).length))
      .toBe(1);
  });

test("on a phone a league's tab names its column only while that column is drawn",
  async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await serveEight(page);
    const dangling = await page.getByTestId("league-tab").evaluateAll((t) => t
      .map((x) => x.getAttribute("aria-controls"))
      .filter((id) => id !== null && !document.getElementById(id)));
    expect(dangling).toEqual([]);
    await expect(page.locator('[data-testid="league-tab"][aria-controls]')).toHaveCount(1);
  });
