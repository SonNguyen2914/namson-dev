import { expect, test, type Page } from "@playwright/test";

// A LEAGUE TABLE FROM EARLIER SAYS SO, AND ONE NOBODY COULD READ IS NOT AN
// EMPTY ONE (2026-12-22). The backend used to answer a failed first read
// with an empty table; it now sends the last good one with its age, or a
// named 503 (its src/standings_last_good.py). Every read is served here.

const json = (body: unknown, status = 200) => ({
  status, contentType: "application/json", body: JSON.stringify(body),
});
const ROW = { team: "Club One", rank: 1, played: 15, wins: 10, losses: 2,
  ties: 3, points: 33, goal_diff: 12 };
const LEAGUES = [
  { id: "epl", name: "Premier League", feed: "premier league standings",
    body: { tables: [{ table: "Table", entries: [ROW] }] } },
  { id: "laliga", name: "La Liga", feed: "la liga standings",
    body: { preseason: false, tables: [{ conference: "Table", entries: [ROW] }] } },
  { id: "ligamx", name: "Liga MX", feed: "liga mx standings",
    body: { tables: [{ table: "Clausura", tournament: "Clausura", entries: [ROW] }] } },
  { id: "mls", name: "MLS", feed: "mls standings",
    body: { conferences: [{ conference: "East", entries: [ROW] }] } },
];
const WHY = "we held this read back because our own limit on ESPN reads is "
  + "used up for the moment";

async function open(page: Page, l: (typeof LEAGUES)[number],
                    answer: ReturnType<typeof json>) {
  await page.route("**/api/**", (r) => r.fulfill(json({})));
  await page.route(`**/api/${l.id}/standings`, (r) => r.fulfill(answer));
  await page.goto(`/trivela/leagues?league=${l.id}`);
  // the carousel paints MLS first, whatever the link asks for
  await expect(page.locator('button[aria-current="true"]'))
    .toHaveAttribute("aria-label", `switch to ${l.name}`);
  return page.locator(".mode-stage");
}

for (const l of LEAGUES) {
  test(`${l.id}: a table from earlier is drawn with its age and the reason`,
    async ({ page }) => {
      const main = await open(page, l, json({ ...l.body, stale: true,
        age_seconds: 7200, stale_reason: WHY }));
      await expect(main.getByTestId("table-age"))
        .toHaveText(`this table is from 2 h ago, not the latest — ${WHY}`);
      await expect(main.getByText("Club One").first()).toBeVisible();
    });

  test(`${l.id}: a fresh table says nothing about its age`, async ({ page }) => {
    const main = await open(page, l, json(l.body));
    await expect(main.getByText("Club One").first()).toBeVisible();
    await expect(main.getByTestId("table-age")).toHaveCount(0);
  });

  test(`${l.id}: a table nobody could read says why, and is not called empty`,
    async ({ page }) => {
      const main = await open(page, l, json({ error: "league_table_unavailable",
        reason: "league_table_unavailable", league: l.id, detail: WHY }, 503));
      await expect(main).toContainText(
        `${l.feed} feed unavailable — ${WHY} — retrying, less often while it keeps failing`);
      await expect(main).not.toContainText(/carried no table|no standings yet/);
    });
}

// BETWEEN TWO SEASONS there is no table yet, and the backend says so
// (2026-12-22): MLS until its first match, Liga MX between two tournaments.
for (const { l, none, why } of [
  { l: LEAGUES[3], none: { conferences: [] },
    why: "no result in the 2027 season yet" },
  { l: LEAGUES[2], none: { tables: [] },
    why: "the new season's table is not there yet" },
]) {
  test(`${l.id}: an empty table gives the backend's reason`, async ({ page }) => {
    const main = await open(page, l, json({ ...none, empty_reason: why }));
    await expect(main).toContainText(why);
    await expect(main).not.toContainText(/carried no table/);
  });

  test(`${l.id}: an empty table without a reason says only that`,
    async ({ page }) => {
      for (const odd of [undefined, "", 7, "x".repeat(201)]) {
        const main = await open(page, l, json({ ...none, empty_reason: odd }));
        await expect(main).toContainText("the standings feed carried no table");
        await page.unrouteAll({ behavior: "ignoreErrors" });
      }
    });
}
