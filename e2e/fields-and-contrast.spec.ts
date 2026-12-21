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

// THE LEAGUE PAGES' EMPTY LINES AND KICKOFF DATES ARE BODY TEXT, and at
// --ink-faint they were 3.02:1 against the 4.5:1 body-text bar.
for (const league of ["epl", "mls", "laliga", "ligamx"]) {
  test(`${league}: a message and a kickoff date clear 4.5:1`, async ({ page }) => {
    const side = (name: string) => ({ name, short: name, score: "" });
    const fixtures = [{ id: "1", date: "2030-01-05T20:00Z", state: "pre",
      venue: "V", home: side("HOME FC"), away: side("AWAY FC") }];
    await offline(page);
    for (const sub of ["scoreboard", "schedule**"]) {
      await page.route(`**/api/${league}/${sub}`, (r) => r.fulfill({
        contentType: "application/json", body: JSON.stringify({ fixtures }) }));
    }
    await page.goto(`/trivela/leagues?league=${league}`);
    const row = page.locator(`a[href="/trivela/${league}/1"]`);
    await expect(row).toHaveCount(2);              // the card and the week list
    for (const l of [page.getByText(/standings feed unavailable/),
                     row.nth(0).getByText(/jan 5|1\/5/i), row.nth(1).getByText(/jan 5|1\/5/i)]) {
      const ratio = await l.evaluate((e) => {
        const lum = (c: string) => c.match(/\d+(\.\d+)?/g)!.slice(0, 3)
          .map((v) => Number(v) / 255)
          .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
          .reduce((a, v, i) => a + v * [0.2126, 0.7152, 0.0722][i], 0);
        return (lum(getComputedStyle(e).color) + 0.05) / (lum("rgb(5, 5, 7)") + 0.05);
      });
      expect(ratio).toBeGreaterThanOrEqual(4.5);
    }
  });
}
