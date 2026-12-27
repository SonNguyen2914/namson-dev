/** THE NIGHT THE YEAR CHANGES (2026-12-27).
 *
 *  1 January arrives in Tokyo, then in UTC (16:00 Pacific), then in New
 *  York, and last on this site, which keeps Pacific days for everybody.
 *  So for sixteen hours a reader's own calendar, the server's and the
 *  site's name different YEARS, and a day built from the wrong one is off
 *  by a year, not by a day. Here the clock stands on each side of those
 *  midnights, in a Pacific and in a Tokyo browser: the days, their order,
 *  "today" and the year on a return date are the site's.
 *
 *  Hermetic: every league read is answered from this file. */
import { expect, test, type Page } from "@playwright/test";
import { groupByDay, localDay, nextDayKey } from "../src/lib/matchday";
import { offSeasonWhen, returnDate } from "../src/lib/offSeason";

const json = (body: unknown) => ({
  status: 200, contentType: "application/json", body: JSON.stringify(body),
});
const fixture = (id: string, date: string) => ({
  id, date, state: "pre", detail: "Scheduled", venue: "Test Ground",
  home: { name: `Home ${id}` }, away: { name: `Away ${id}` },
});

/** Pacific evening of 31 December (already 2027 in UTC), both ends of
 *  1 January, and 2 January; served out of order. */
const SLATE = [
  fixture("d", "2027-01-02T12:30:00Z"), fixture("a", "2027-01-01T03:30:00Z"),
  fixture("c", "2027-01-02T07:30:00Z"), fixture("b", "2027-01-01T08:30:00Z"),
];
const DAYS = ["Thursday, Dec 31", "Friday, Jan 1", "Saturday, Jan 2"];

/** [Pacific time, the same instant in UTC, the site's day] */
const CLOCKS = [
  ["31 Dec 15:59", "2026-12-31T23:59:00Z", "2026-12-31"],
  ["31 Dec 16:01", "2027-01-01T00:01:00Z", "2026-12-31"],
  ["31 Dec 23:59", "2027-01-01T07:59:00Z", "2026-12-31"],
  ["1 Jan 00:01", "2027-01-01T08:01:00Z", "2027-01-01"],
  ["2 Jan 08:00", "2027-01-02T16:00:00Z", "2027-01-02"],
] as const;

test("the day after 31 December is 1 January of the next year", () => {
  expect(nextDayKey("2026-12-31")).toBe("2027-01-01");
  for (const [, at, day] of CLOCKS) expect(localDay(at)).toBe(day);
  expect(groupByDay(SLATE).map((g) => [g.key, g.list.map((f) => f.id).join("")]))
    .toEqual([["2026-12-31", "a"], ["2027-01-01", "bc"], ["2027-01-02", "d"]]);
});

test("a return date carries its year until the site's own year is that one", () => {
  for (const [when, at, day] of CLOCKS) {
    const old = day.startsWith("2026");
    expect(returnDate("2027-01-16", new Date(at)), when)
      .toBe(old ? "Sat Jan 16, 2027" : "Sat Jan 16");
    // a Pacific evening of 31 December is still the old year
    expect(offSeasonWhen("2027-01-01T03:30:00Z", new Date(at)), when)
      .toBe(old ? "returns Thu Dec 31" : "returns Thu Dec 31, 2026");
  }
});

async function open(page: Page, lg: string, at: string, fixtures: unknown[]) {
  await page.clock.install({ time: new Date(at) });
  const bodies: Record<string, unknown> = {
    standings: { tables: [] }, "schedule**": { fixtures: [] },
    markets: { games: [] },
    "markets/discovery": { game_series: "X", series_exists: true, open_events: 0 },
    odds: { odds: [], shadow: true, model_dark: true, model_state: "dark" },
    scoreboard: { fixtures },
  };
  for (const [path, body] of Object.entries(bodies)) {
    await page.route(`**/api/${lg}/${path}`, (r) => r.fulfill(json(body)));
  }
  await page.goto(`/trivela/leagues?league=${lg}`);
  const sec = page.locator("section").filter({ hasText: "ESPN live feed" }).first();
  await expect(sec.getByText(/^Home /).first()).toBeVisible();
  return sec;
}

for (const [zone, offset] of [["America/Los_Angeles", 480], ["Asia/Tokyo", -540]] as const) {
  test.describe(`a reader in ${zone}`, () => {
    test.use({ timezoneId: zone, locale: "en-US" });

    for (const [when, at, day] of CLOCKS) {
      test(`${when} Pacific: the days stand in order across the year`, async ({ page }) => {
        const sec = await open(page, "epl", at, SLATE);
        expect(await page.evaluate(() => new Date().getTimezoneOffset())).toBe(offset);
        const heads = sec.locator("h3");
        await expect(heads).toHaveCount(DAYS.length);
        for (const [i, d] of DAYS.entries()) await expect(heads.nth(i)).toContainText(d);
        const jan1 = heads.nth(1).locator("xpath=..");
        await expect(jan1).toContainText("Home b");
        await expect(jan1).toContainText("Home c");
      });

      test(`${when} Pacific: "today" is the site's day`, async ({ page }) => {
        // one match, on the Pacific 1 January
        const sec = await open(page, "ligamx", at, [SLATE[2]]);
        await expect(sec).toContainText(day === "2027-01-01" ? "Today's slate" : "Next matchday");
        // a day that is not today is named by its heading
        await expect(sec.locator("h3")).toHaveCount(day === "2027-01-01" ? 0 : 1);
      });
    }
  });
}
