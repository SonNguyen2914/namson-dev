import { expect, test } from "@playwright/test";
import { qaBook, qaCandidates, qaLedger, qaStatusWithCareful } from "./console-fixtures";
import { hydrated, view } from "./operator-console";

// Found by a crawl at 375 px with axe-core (2026-12-27): the console's Model
// view was 647 px wide on a phone; a table that scrolls sideways had no
// keyboard stop; the archived match page had no main landmark. Hermetic.
const json = (b: unknown) =>
  ({ status: 200, contentType: "application/json", body: JSON.stringify(b) });

test("no console view is wider than a phone, and its table takes the keyboard",
  async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.route("**/api/ops/trading-status", (r) => r.fulfill(json(qaStatusWithCareful())));
    await page.route("**/api/ops/trading-book", (r) => r.fulfill(json(qaBook())));
    await page.route("**/api/ops/trading-candidates", (r) => r.fulfill(json(qaCandidates())));
    await page.route("**/api/ops/trading-ledger**", (r) => r.fulfill(json(qaLedger())));
    await page.goto("/ops/trading");
    await hydrated(page);
    await page.locator("#watch-token").fill("typed-by-a-person");
    await expect(page.getByTestId("ops-console")).toBeVisible();
    for (const h of ["overview", "trading", "portfolio", "trades", "performance", "model", "system"]) {
      await view(page, `#${h}`);
      if (h === "model") await expect(page.getByTestId("learning-comps")).toBeVisible();
      await expect.poll(() => page.evaluate(() =>
        document.scrollingElement!.scrollWidth), h).toBeLessThanOrEqual(375);
    }
    await view(page, "#overview");
    const table = page.getByRole("group", { name: "open positions" });
    await table.focus();
    await expect(table).toBeFocused();
  });

test("the archived match page has one main part and one banner", async ({ page }) => {
  await page.goto("/trivela/market/PAR_FRA");
  await expect(page.getByRole("main")).toHaveCount(1);
  await expect(page.getByRole("banner")).toHaveCount(1);
  await expect(page.getByRole("heading", { level: 2, name: /all kalshi markets/i })).toBeVisible();
});
