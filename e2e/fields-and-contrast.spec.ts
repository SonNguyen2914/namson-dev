import { devices, expect, test, type Locator, type Page } from "@playwright/test";
import { analystOn, hermetic, json, previewFor } from "./analyst-fixtures";
import { LEAGUES as FIELD_LEAGUES } from "./field-page-recorded";

// iOS ZOOMS IN ON A FIELD SMALLER THAN 16px (2026-12-21). On a touch screen
// every field is 16px, and none of them pushes its page sideways at 375px.

const size = (l: Locator) => l.evaluate((e) => getComputedStyle(e).fontSize);

const FIELDS: { name: string; path: string; field: string;
  mock: (p: Page) => Promise<unknown> }[] = [
  { name: "the ratings search", path: "/trivela/ratings",
    mock: async (p) => {
      await offline(p);
      await p.route("**/api/field/leagues", (r) => r.fulfill(json(FIELD_LEAGUES)));
    },
    field: 'input[type="search"]' },
  { name: "the VAR question", path: "/trivela/var",
    mock: async (p) => {
      const preview = await previewFor("arsenal-everton");
      await hermetic(p);
      await analystOn(p);
      await p.route("**/api/analyst/preview**", (r) => r.fulfill(json(preview)));
    },
    field: '[data-testid="ask-analyst"] input' },
  { name: "the market fund", path: "/trivela/market/FINAL", mock: offline,
    field: "#market-fund" },
];

async function offline(page: Page) {
  await page.route("**/api/**", (r) => r.fulfill({ status: 503,
    contentType: "application/json", body: '{"detail":"not served"}' }));
}

const { userAgent, deviceScaleFactor, isMobile, hasTouch } = devices["iPhone 13"];
test.describe("on a 375px phone", () => {
  test.use({ userAgent, deviceScaleFactor, isMobile, hasTouch,
    viewport: { width: 375, height: 812 } });
  for (const { name, path, field, mock } of FIELDS) {
    test(`${name} is 16px and fits`, async ({ page }) => {
      await mock(page);
      // none of these is the board, but the repo's guard cannot read a
      // computed path
      await page.route("**/api/picker/board**", (r) => r.abort());
      await page.goto(path);
      const f = page.locator(field).first();
      await expect(f).toBeVisible();
      expect(await size(f)).toBe("16px");
      expect(await page.evaluate(() =>
        document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
      const box = (await f.boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(375);
      if (field === "#market-fund") {
        // its own maximum, read whole
        await f.fill("1000000");
        expect(await f.evaluate((e) => e.scrollWidth - e.clientWidth))
          .toBeLessThanOrEqual(0);
      }
    });
  }
});

test("a mouse-only screen keeps the sizes it had", async ({ page }) => {
  await offline(page);
  await page.goto("/trivela/market/FINAL");
  expect(await size(page.locator("#market-fund"))).toBe("14px");
});
