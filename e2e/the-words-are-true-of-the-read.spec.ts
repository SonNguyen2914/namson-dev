import { test, expect } from "@playwright/test";
import { feedDown, slateHeading } from "../src/lib/feedRead";
import { OFFLINE_ANSWER } from "../src/lib/backendOffline";

// WHAT A PAGE SAYS OF A READ IS TRUE OF THAT READ (2026-12-22): "Today's
// slate · live data · 60s poll" stood over a scoreboard nobody had read, and
// "retrying every 60s" over a wait that had grown to five minutes.

const json = (body: unknown, status = 200) =>
  ({ status, contentType: "application/json", body: JSON.stringify(body) });

test("the slate's heading claims a day and a pace only of a scoreboard that was read", () => {
  const ok = { s: "ok" } as const, bad = { s: "error" } as const;
  for (const s of ["loading", "error"] as const) {
    expect(slateHeading({ s }, [ok], true, "F")).toEqual({ live: "", title: "Matches", note: null });
  }
  expect(slateHeading(ok, [ok, { s: "loading" }], true, "F"))
    .toEqual({ live: " · live data", title: "Today's slate", note: "· F, 60s poll" });
  expect(slateHeading(ok, [ok, bad], false, "F")).toEqual({ live: " · live data",
    title: "Next matchday", note: "· F, read less often while another read fails" });
});

test("a failed feed names no pace, and an outage is the outage", () => {
  expect(feedDown({ s: "error" }, "epl")).not.toMatch(/\d/);
  expect(feedDown({ s: "error", offline: true }, "epl")).toContain("server is offline");
});

for (const [league, shown] of [["epl", "Premier League"], ["laliga", "La Liga"],
  ["mls", "MLS"], ["ligamx", "Liga MX"]]) {
  test(`${league}: nothing read, nothing claimed about today`, async ({ page }) => {
    await page.route("**/api/**", (r) => r.fulfill(json(OFFLINE_ANSWER, 503)));
    await page.goto(`/trivela/leagues?league=${league}`);
    // the carousel's first paint is MLS whatever the link asks for
    await expect(page.locator('button[aria-current="true"]'))
      .toHaveAttribute("aria-label", `switch to ${shown}`);
    const main = page.locator(".mode-stage");
    await expect(main.getByText(/fixture feed not read/)).toBeVisible();
    await expect(main).not.toContainText(/Today's slate|live data|60s/i);
  });
}

test("the friendlies hub names the outage, whole and by section", async ({ page }) => {
  await page.route("**/api/**", (r) => r.fulfill(json(OFFLINE_ANSWER, 503)));
  await page.goto("/trivela/friendlies");
  await expect(page.getByText(/The server is offline right now — no fixtures or books/)).toBeVisible();
  await page.route("**/api/friendlies/scoreboard", (r) => r.fulfill(json({ fixtures: [] })));
  await page.reload();
  await expect(page.getByText(/server is offline right now — friendlies schedule feed not read/i))
    .toBeVisible();
});
