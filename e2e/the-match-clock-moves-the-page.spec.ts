import { expect, test, type Page } from "@playwright/test";
import { readsLanded, watchReads } from "./reads-landed";
import { nextCardRead } from "../src/lib/cardPoll";
import { isLiveStatus, liveLabel } from "../src/lib/liveStatus";
import { nothingSoon, paced, QUIET_POLL_MS } from "../src/lib/quietPace";
import { otherYear, restLine } from "../src/lib/offSeason";

// THE PAGE FOLLOWS THE MATCH (2026-12-27).
//   - a card read before kickoff is read again for the lock and the match;
//   - an answer cut off half-way is a failed read, and the page says so;
//   - extra time and a shootout are live on the friendlies pages too;
//   - a day in another year names its year.
// Hermetic: every read is mocked here.

const MIN = 60_000;
const KICK = Date.parse("2027-01-01T01:30:00Z"); // New Year's Eve in LA
const pre = { live: false, status: "pre", kickoff: "2027-01-01T01:30:00+00:00" };

test("the card is read after the lock, then each minute, then never again", () => {
  expect(nextCardRead(pre, KICK - 29 * MIN)).toEqual({ nextMs: 20 * MIN });
  // earlier: no wait is longer than half an hour, a kickoff can move
  expect(nextCardRead(pre, KICK - 60 * MIN)).toEqual({ nextMs: 30 * MIN });
  expect(nextCardRead(pre, KICK - 24 * 60 * MIN)).toEqual({ nextMs: 30 * MIN });
  expect(nextCardRead(pre, KICK - 9 * MIN)).toBe("ok");
  // the provider still says "pre" an hour in (seen 2026-08-11)
  expect(nextCardRead(pre, KICK + 60 * MIN)).toBe("ok");
  // half-time, or one answer without the live block
  expect(nextCardRead({ ...pre, status: "in" }, KICK + 50 * MIN)).toBe("ok");
  expect(nextCardRead({ ...pre, live: true }, KICK + 999 * MIN)).toBe("ok");
  expect(nextCardRead({ ...pre, status: "post" }, KICK + 120 * MIN)).toBe("stop");
  expect(nextCardRead(pre, KICK + 241 * MIN)).toBe("stop");
  expect(nextCardRead({ ...pre, kickoff: "UNAVAILABLE" }, KICK)).toBe("stop");
  expect(nextCardRead({ live: false }, KICK)).toBe("stop");
});

test("what is live has a label, and no minute is made up", () => {
  expect(liveLabel("1H", 12)).toBe("LIVE 12'");
  expect(liveLabel("2H", null)).toBe("LIVE");
  expect(liveLabel("HT", 45)).toBe("HALF TIME");
  expect(liveLabel("ET", 105)).toBe("LIVE ET 105'");
  expect(liveLabel("P", 120)).toBe("PENS");
  for (const s of ["NS", "FT", "PST", "", null, undefined, "constructor"]) {
    expect(liveLabel(s, 1), String(s)).toBeNull();
    expect(isLiveStatus(s), String(s)).toBe(false);
  }
});

test("the year turns at midnight in Los Angeles, not in London", () => {
  const eve = new Date("2027-01-01T07:59:00Z"); // 23:59 on 31 December, PT
  expect(otherYear(new Date("2027-01-01T07:30:00Z"), eve)).toBe("");
  expect(otherYear(new Date("2027-01-01T08:00:00Z"), eve)).toBe("2027");
  const label = () => "Thursday, Mar 25";
  expect(restLine("2027-03-25T19:45Z", false, label, eve))
    .toBe("next · thursday, mar 25, 2027");
  expect(restLine("2027-03-25T19:45Z", false, label, new Date("2027-01-01T08:00:00Z")))
    .toBe("next · thursday, mar 25");
});

test("a league at rest is read every five minutes, a near match every minute", () => {
  const at = (h: number, state = "pre") =>
    ({ state, date: new Date(KICK + h * 60 * MIN).toISOString() });
  // a scoreboard that could not be read is an empty list too
  expect(nothingSoon([], KICK)).toBe(false);
  expect(nothingSoon([at(900), at(25)], KICK)).toBe(true);
  expect(nothingSoon([at(900), at(23)], KICK)).toBe(false);
  expect(nothingSoon([at(-3, "post")], KICK)).toBe(false);
  expect(nothingSoon([at(900, "in")], KICK)).toBe(false);
  expect(nothingSoon([{ date: "soon" }], KICK)).toBe(false);
  expect(paced("ok", true)).toEqual({ nextMs: QUIET_POLL_MS });
  expect(paced("ok", false)).toBe("ok");
  expect(paced("failed", true)).toBe("failed");
});

for (const league of ["mls", "epl", "laliga", "ligamx"]) {
  test(`${league}: the page slows down while the next match is weeks away`,
    async ({ page }) => {
      await page.clock.install({ time: new Date("2026-12-27T18:00:00Z") });
      await watchReads(page);
      const at: number[] = [];
      let date = "2027-02-20T19:30Z";
      await page.route(`**/api/${league}/**`, (r) => {
        const board = r.request().url().includes("/scoreboard");
        if (board) at.push(1);
        return r.fulfill(json(board ? { fixtures: [{ id: "1", date, state: "pre",
          home: side("Columbus Crew", "CLB"), away: side("CF Montréal", "MTL") }] } : {}));
      });
      await page.goto(`/trivela/leagues?league=${league}`);
      await expect(page.getByText("Columbus Crew").first()).toBeVisible();
      await readsLanded(page);
      const n = at.length;
      await page.clock.fastForward("03:00");
      await readsLanded(page);
      expect(at.length, "quiet").toBe(n);
      date = "2026-12-27T19:30Z";
      await page.clock.fastForward("02:05");
      await expect.poll(() => at.length).toBe(n + 1);
      await readsLanded(page);
      await page.clock.fastForward("01:05");
      await expect.poll(() => at.length, "a match today").toBe(n + 2);
    });
}

test("one empty scoreboard in the middle of a match is made good a minute later",
  async ({ page }) => {
    await page.clock.install({ time: new Date("2026-12-27T20:00:00Z") });
    await watchReads(page);
    let n = 0;
    await page.route("**/api/epl/**", (r) => {
      if (!r.request().url().includes("/scoreboard")) return r.fulfill(json({}));
      n += 1;
      return r.fulfill(json({ fixtures: n === 2 ? [] : [{ id: "1", state: "in",
        date: "2026-12-27T19:30Z", detail: "30'",
        home: side("Arsenal", "ARS"), away: side("Everton", "EVE") }] }));
    });
    await page.goto("/trivela/leagues?league=epl");
    await expect(page.getByText("Arsenal").first()).toBeVisible();
    await readsLanded(page);
    await page.clock.fastForward("01:01");
    await expect.poll(() => n).toBe(2);
    await expect(page.getByText("Arsenal")).toHaveCount(0);
    await readsLanded(page);
    await page.clock.fastForward("01:01");
    await expect(page.getByText("Arsenal").first()).toBeVisible();
  });

test("a page that slept through its wait reads as soon as it is seen again",
  async ({ page }) => {
    // a device asleep stops its timers and not its clock: setSystemTime moves
    // the time without firing a timer
    await page.clock.install({ time: new Date("2026-12-27T10:00:00Z") });
    await watchReads(page);
    let n = 0;
    await page.route("**/api/epl/**", (r) => {
      if (!r.request().url().includes("/scoreboard")) return r.fulfill(json({}));
      n += 1;
      return r.fulfill(json({ fixtures: [{ id: "1", state: n === 1 ? "pre" : "in",
        date: "2026-12-28T19:30Z", detail: "x",
        home: side("Arsenal", "ARS"), away: side("Everton", "EVE") }] }));
    });
    await page.goto("/trivela/leagues?league=epl");
    await expect(page.getByText("Arsenal").first()).toBeVisible();
    await readsLanded(page);
    expect(n).toBe(1);
    await page.clock.setSystemTime(new Date("2026-12-28T20:00:00Z"));
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await expect.poll(() => n).toBe(2);
  });

const json = (body: unknown) =>
  ({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
const EVENT = "401700001";
const side = (name: string, abbrev: string) => ({ name, abbrev, score: "0" });
const MATCH = { match: { id: EVENT, date: "2027-01-01T01:30Z", state: "pre",
  detail: "Scheduled", venue: "Test Park",
  home: side("Columbus Crew", "CLB"), away: side("CF Montréal", "MTL") },
  book: null, books: [], model: null, lineups: null };
const CUT = { status: 200, contentType: "application/json", body: '{"match": {"id"' };

test("a hub answer cut off half-way is said, first and later", async ({ page }) => {
  await page.clock.install();
  let n = 0;
  await page.route(`**/api/ligamx/match/${EVENT}`, (r) => {
    n += 1;
    return r.fulfill(n === 2 ? json(MATCH) : CUT);
  });
  await page.goto(`/trivela/ligamx/${EVENT}`);
  await expect(page.getByTestId("feed-failed")).toContainText("the answer was cut off");
  await page.clock.fastForward("00:31");
  await expect(page.getByTestId("hub-title")).toBeAttached();
  await expect(page.getByTestId("feed-stale")).toHaveCount(0);
  await page.clock.fastForward("00:31");
  await expect(page.getByTestId("feed-stale")).toContainText("the answer was cut off");
});

const friendly = (status: string) => ({
  fixture_id: 77, kickoff_utc: "2026-12-27T20:00:00Z", status, elapsed: 105,
  home: { name: "Ajax" }, away: { name: "Porto" } });

async function friendlies(page: Page, answer: () => object) {
  await page.route("**/api/friendlies/**", (r) => r.fulfill(json({ fixtures: [] })));
  await page.route("**/api/xg/**", (r) => r.fulfill(json({ fixtures: [] })));
  await page.route("**/api/friendlies/fixtures?**", (r) => r.fulfill(answer()));
}

test("a friendly in extra time is live in the list, and old rows are called old",
  async ({ page }) => {
    await page.clock.install();
    let n = 0;
    await friendlies(page, () => (n++ === 0 ? json({ count: 1,
      fixtures: [{ ...friendly("ET"), strength: { available: true } }] }) : CUT));
    await page.goto("/trivela/friendlies");
    await expect(page.getByText("LIVE ET 105'")).toBeVisible();
    await page.clock.fastForward("01:01");
    await expect(page.getByText(/the matches below are old, not current/)).toBeVisible();
    await expect(page.getByText("LIVE ET 105'")).toBeVisible();
  });

test("a friendly in its shootout is live on its own page", async ({ page }) => {
  await page.route("**/api/friendlies/fixtures/77", (r) => r.fulfill(json({
    fixture: { ...friendly("P"), goals: { home: 1, away: 1 } } })));
  await page.goto("/trivela/friendlies/77");
  await expect(page.getByText("PENS", { exact: true })).toBeVisible();
});
