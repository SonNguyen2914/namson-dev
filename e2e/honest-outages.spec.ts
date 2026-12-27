import { expect, test, type Page } from "@playwright/test";
import { readsLanded, watchReads } from "./reads-landed";

// WHAT A PAGE SAYS WHILE A READ IS DOWN, AND AFTER IT COMES BACK
// (website review 2026-12-21). Every read is served here; none reaches a
// backend.

const json = (body: unknown, status = 200) => ({
  status, contentType: "application/json", body: JSON.stringify(body),
});
/** lib/backendOffline's answer for a stopped backend. */
const OFFLINE = json({ error: "backend_unreachable",
  reason: "backend_unreachable", detail: "the server is offline right now" }, 503);
const NOT_FOUND = json({ detail: "Not Found" }, 404);

/** Everything under /api/ is `first` until `up()` is called; then each
 *  pattern in `payloads` is served and the rest stays as it was. */
async function outage(page: Page, first: ReturnType<typeof json>,
                      payloads: Record<string, unknown>) {
  let up = false;
  await page.route("**/api/**", (r) => r.fulfill(first));
  for (const [glob, body] of Object.entries(payloads)) {
    await page.route(glob, (r) => r.fulfill(up ? json(body) : first));
  }
  return { up: () => { up = true; } };
}

const UCL = { key: "ucl", display: "Champions League", count: 0, fixtures: [],
  tournament_surface: false, model: { state: "no_model_by_design", why: "WHY" } };

// ------------------------------------------- 1. offline is not "not here"

test("a competition page says the server is offline, and comes back",
  async ({ page }) => {
    const api = await outage(page, OFFLINE, { "**/api/comp/ucl/fixtures**": UCL });
    await page.clock.install();
    await watchReads(page);
    await page.goto("/trivela/comp/ucl");
    await expect(page.getByTestId("comp-read-failed"))
      .toContainText("the server is offline right now");
    await expect(page.getByText("not served here")).toHaveCount(0);
    await readsLanded(page);
    api.up();
    await page.clock.runFor(61_000);
    await expect(page.locator("main h1")).toHaveText("Champions League");
    await expect(page.getByTestId("comp-read-failed")).toHaveCount(0);
  });

test("the board says the server is offline while it asks again",
  async ({ page }) => {
    await outage(page, OFFLINE, {});
    await page.clock.install();
    await watchReads(page);
    await page.goto("/trivela");
    const retrying = page.getByTestId("board-retrying");
    await expect(retrying).toContainText("The server is offline right now");
    await expect(retrying).toContainText("asking again in 15s");
  });

test("a match page whose feed is offline still has its one heading",
  async ({ page }) => {
    await outage(page, OFFLINE, {});
    for (const path of ["/trivela/epl/740000", "/trivela/friendlies/12345"]) {
      await page.goto(path);
      await expect(page.getByTestId("feed-failed"))
        .toContainText("the server is offline right now");
      await expect(page.locator("h1")).toHaveCount(1);
    }
  });

test("a competition page that read a 404 recovers when a later read answers",
  async ({ page }) => {
    const api = await outage(page, NOT_FOUND, { "**/api/comp/ucl/fixtures**": UCL });
    await page.clock.install();
    await watchReads(page);
    await page.goto("/trivela/comp/ucl");
    await expect(page.getByText("not served here")).toBeVisible();
    await readsLanded(page);
    api.up();
    await page.clock.runFor(61_000);
    await expect(page.locator("main h1")).toHaveText("Champions League");
    await expect(page.getByText("not served here")).toHaveCount(0);
  });

test("the friendlies page clears 'not served yet' when the feed answers",
  async ({ page }) => {
    const api = await outage(page, NOT_FOUND,
      { "**/api/friendlies/scoreboard": { fixtures: [] } });
    await page.clock.install();
    await watchReads(page);
    await page.goto("/trivela/friendlies");
    await expect(page.getByText(/not available from the server yet/i))
      .toBeVisible();
    await readsLanded(page);
    api.up();
    await page.clock.runFor(61_000);
    await expect(page.getByText("no club friendlies listed by ESPN"))
      .toBeVisible();
  });

test("a tournament read that met a 404 from in front of the backend is "
  + "asked again", async ({ page }) => {
    let asked = 0;
    await outage(page, OFFLINE, {});
    await page.route("**/api/comp/asean/tournament", (r) => {
      asked += 1;
      return r.fulfill(asked === 1 ? json({ message: "gone" }, 404)
        : json({ available: false, reason: "THE FORECAST IS BACK" }));
    });
    await page.clock.install();
    await watchReads(page);
    await page.goto("/trivela/comp/asean");
    await expect.poll(() => asked).toBe(1);
    await readsLanded(page);
    await page.clock.runFor(301_000);
    await expect(page.getByText(/THE FORECAST IS BACK/)).toBeVisible();
  });

// ---------------------------- 2. a failed slow read is asked again

const SLOW = [
  { name: "epl", path: "/trivela/leagues?league=epl", reads: 2 },
  { name: "mls", path: "/trivela/leagues?league=mls", reads: 2 },
  { name: "ligamx", path: "/trivela/leagues?league=ligamx", reads: 2 },
  { name: "laliga", path: "/trivela/leagues?league=laliga", reads: 2 },
  { name: "friendlies", path: "/trivela/friendlies", reads: 1 },
];
const SHOWN: Record<string, string> = { epl: "Premier League", mls: "MLS",
  ligamx: "Liga MX", laliga: "La Liga" };
for (const { name, path, reads } of SLOW) {
  test(`${name}: a failed week or table is asked again in five minutes, `
    + "and not in a hidden tab", async ({ page }) => {
      let week = 0;
      await page.route("**/api/**", (r) => r.fulfill(OFFLINE));
      // the friendlies page draws its sections only off a scoreboard
      await page.route("**/api/friendlies/scoreboard",
        (r) => r.fulfill(json({ fixtures: [] })));
      await page.route(`**/api/${name}/schedule**`, (r) => {
        week += 1;
        return r.fulfill(OFFLINE);
      });
      await page.clock.install();
      await watchReads(page);
      await page.goto(path);
      // the carousel's first paint is MLS whatever the link asks for (see
      // failed-read-is-not-empty's openHub): without this the two failure
      // lines counted below could be MLS's, before this league had read
      if (path.includes("?league=")) {
        await expect(page.locator('button[aria-current="true"]'))
          .toHaveAttribute("aria-label", `switch to ${SHOWN[name]}`);
      }
      // every page names the outage (2026-12-22, lib/feedRead)
      await expect(page.getByText(
        /server is offline right now — .*(schedule|standings) feed not read/))
        .toHaveCount(reads);
      expect(week).toBe(1);
      await readsLanded(page);
      await page.clock.runFor(200_000);
      expect(week, "asked before its five minutes").toBe(1);
      await page.clock.runFor(101_000);
      await expect.poll(() => week).toBe(2);
      await readsLanded(page);
      await page.evaluate(() => {
        Object.defineProperty(document, "visibilityState",
          { configurable: true, get: () => "hidden" });
        document.dispatchEvent(new Event("visibilitychange"));
      });
      await page.clock.runFor(900_000);
      expect(week, "a hidden tab kept asking").toBe(2);
    });
}

// A stopped backend is named on every section of a league page; a feed that
// failed while the backend is up is still called that feed's failure.
for (const league of ["epl", "laliga", "mls", "ligamx"]) {
  test(`${league}: a stopped backend is named, and a failed feed is not `
    + "called one", async ({ page }) => {
      let answer = OFFLINE;
      await page.route("**/api/**", (r) => r.fulfill(answer));
      const main = page.locator(".mode-stage");
      await page.goto(`/trivela/leagues?league=${league}`);
      await expect(main.getByText(/the server is offline right now — .* feed not read, asking again/))
        .toHaveCount(4);
      await expect(main).not.toContainText(/feed unavailable/);
      answer = json({ detail: "the database is busy" }, 503);
      await page.reload();
      await expect(main.getByText(/feed unavailable — retrying/)).toHaveCount(4);
      await expect(main).not.toContainText(/server is offline/);
    });
}

// ----------------------- 3. an empty feed is not a season that has not begun

for (const league of ["epl", "laliga", "mls", "ligamx"]) {
  test(`${league}: empty answers are named, and the season is not guessed at`,
    async ({ page }) => {
      await page.route("**/api/**", (r) => r.fulfill(OFFLINE));
      const at = (sub: string, body: unknown) =>
        page.route(`**/api/${league}/${sub}`, (r) => r.fulfill(json(body)));
      await at("scoreboard", { fixtures: [] });
      await at("schedule**", { fixtures: [] });
      await at("standings", { tables: [], conferences: [], preseason: false });
      await at("markets", { games: [],
        kalshi: { series: "KX", series_exists: true, open_events: 0 } });
      await at("markets/discovery", { game_series: "KX", series_exists: true });
      await at("odds", { odds: [], model_state: "dark" });
      await page.goto(`/trivela/leagues?league=${league}`);
      const main = page.locator(".mode-stage");
      await expect(main).toContainText(/no (mls )?fixtures (in the next|inside) seven days/);
      await expect(main).toContainText(/no table sent/);
      await expect(main).toContainText(/no open .* books right now/i);
      await expect(main).toContainText("This page places no orders.");
      await expect(main).not.toContainText(
        /season starts|not started|2026-27 events|kicks off mid|tonight|produced a result yet|don't exist yet/i);
    });
}

// ------------- 4. the league title says nothing it would have to be told

for (const league of ["mls", "ligamx"]) {
  test(`${league}: the title makes no claim about the season or tonight`,
    async ({ page }) => {
      await page.route("**/api/**", (r) => r.fulfill(OFFLINE));
      await page.goto(`/trivela/leagues?league=${league}`);
      const head = page.locator(".mode-stage header");
      await expect(head).toContainText("engine adaptation");
      await expect(head).not.toContainText(/in season|apertura|tonight/i);
    });
}

// ---------------- 6. "nothing scheduled" is an answer, so it waits for one

const NONE = [
  { name: "a competition", path: "/trivela/comp/ucl", none: "comp-no-fixtures",
    glob: "**/api/comp/ucl/fixtures**", body: UCL, all: "all",
    unrated: { ...UCL, count: 1, fixtures: [{ fixture_id: 1,
      kickoff_utc: "2030-01-01T12:00:00Z", home: { name: "A" }, away: { name: "B" } }] } },
  { name: "the friendlies slate", path: "/trivela/friendlies", none: "friendlies-none",
    glob: "**/api/friendlies/fixtures**", body: { fixtures: [], count: 0 }, all: "",
    unrated: { count: 1, fixtures: [{ fixture_id: 1,
      kickoff_utc: "2030-01-01T12:00:00Z", home: { name: "A" }, away: { name: "B" } }] } },
];
for (const c of NONE) {
  test(`${c.name}: nothing is counted or called empty before the read answers`,
    async ({ page }) => {
      await page.route("**/api/**", (r) => r.fulfill(OFFLINE));
      await page.route("**/api/friendlies/scoreboard",
        (r) => r.fulfill(json({ fixtures: [] })));
      let release = () => {};
      const held = new Promise<void>((ok) => { release = ok; });
      await page.route(c.glob, async (r) => {
        await held;
        await r.fulfill(json(c.body));
      });
      await page.goto(c.path);
      const none = page.getByTestId(c.none);
      await expect(none).toHaveText("reading fixtures…");
      await expect(page.getByText("fixture counts not read")).toBeVisible();
      await expect(page.locator("body")).not.toContainText(/(?<!\d)0 upcoming\b/);
      release();
      await expect(none).toContainText(/no upcoming (fixtures|friendlies) in this window/);
      await expect(page.locator("body")).toContainText(/(?<!\d)0 upcoming\b/);
    });

  test(`${c.name}: a failed read counts nothing`, async ({ page }) => {
    await page.route("**/api/**", (r) => r.fulfill(OFFLINE));
    await page.route("**/api/friendlies/scoreboard",
      (r) => r.fulfill(json({ fixtures: [] })));
    await page.goto(c.path);
    await expect(page.getByText(/not (be loaded|read): HTTP 503 — the server is offline/).first())
      .toBeVisible();
    await expect(page.getByTestId(c.none)).toHaveCount(0);
    await expect(page.getByText("fixture counts not read")).toBeVisible();
    await expect(page.locator("body")).not.toContainText(/(?<!\d)0 upcoming\b/);
  });

  test(`${c.name}: a filter that hides every fixture is not an empty window`,
    async ({ page }) => {
      await page.route("**/api/**", (r) => r.fulfill(OFFLINE));
      await page.route("**/api/friendlies/scoreboard",
        (r) => r.fulfill(json({ fixtures: [] })));
      await page.route(c.glob, (r) => r.fulfill(json(c.unrated)));
      await page.goto(c.path);
      // the friendlies slate opens filtered; the competition page does not
      if (c.all) await page.getByRole("button", { name: /rated only/ }).click();
      await expect(page.getByTestId(c.none)).toContainText(/has a strength read/);
      await expect(page.getByText(/^1 upcoming/)).toBeVisible();
    });
}

// ------------------- 7. the model paragraph follows the state that was read

for (const [league, version] of [["laliga", "laliga-2026-v0"],
                                 ["ligamx", "liga-mx-2026-v0"]]) {
  const CASES: [string, ReturnType<typeof json>, RegExp][] = [
    ["dark", json({ odds: [], model_state: "dark" }),
      new RegExp(`${version} is dark: not approved`)],
    ["approved", json({ odds: [], model_state: "approved" }),
      new RegExp(`Model numbers are ${version} shadow output`)],
    ["approved_no_runs", json({ odds: [], model_state: "approved_no_runs" }),
      new RegExp(`${version} has no complete run yet`)],
    ["failed", OFFLINE, /model's state could not be read/],
  ];
  for (const [name, odds, says] of CASES) {
    test(`${league}: a ${name} model read is what the market section says`,
      async ({ page }) => {
        await page.route("**/api/**", (r) => r.fulfill(OFFLINE));
        await page.route(`**/api/${league}/odds`, (r) => r.fulfill(odds));
        await page.goto(`/trivela/leagues?league=${league}`);
        const stage = page.locator(".mode-stage");
        await expect(stage).toContainText(says);
        if (name !== "dark") {
          await expect(stage).not.toContainText(/is dark|stays dark|until it earns/);
        }
      });
  }
}

// -------- 8. only a one-finger swipe that scrolls nothing switches league

type Pt = [number, number];
/** One gesture, as the touch events a phone sends: every finger down in
 *  turn, then the first one up at `to` (or taken away by the browser). */
async function gesture(page: Page, selector: string, o: {
  fingers?: Pt[]; to: Pt; end?: "touchend" | "touchcancel";
}) {
  await page.locator(selector).first().evaluate((el, g) => {
    const at = ([x, y]: Pt, identifier: number) =>
      new Touch({ identifier, target: el, clientX: x, clientY: y });
    const fire = (type: string, touches: Touch[], changedTouches: Touch[]) =>
      el.dispatchEvent(new TouchEvent(type,
        { bubbles: true, cancelable: true, touches, changedTouches }));
    const down: Touch[] = [];
    for (const [i, p] of (g.fingers ?? [[300, 400]] as Pt[]).entries()) {
      down.push(at(p, i));
      fire("touchstart", [...down], [down[i]]);
    }
    if (g.end === "touchcancel") fire("touchcancel", [], [down[0]]);
    fire("touchend", down.slice(1), [at(g.to, 0)]);
  }, o);
}

test("a sideways table scroll, a pinch or a cancelled touch leaves the "
  + "league alone; a plain swipe still switches it", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 800 });
    await page.route("**/api/**", (r) => r.fulfill(OFFLINE));
    await page.route("**/api/epl/standings", (r) => r.fulfill(json({ tables: [{
      table: "Table", entries: [{ team: "A Club With A Very Long Name Indeed",
        rank: 1, played: 3, wins: 3, losses: 0, ties: 0, points: 9, goal_diff: 6 }] }] })));
    await page.goto("/trivela/leagues?league=epl");
    const h1 = page.locator(".mode-stage h1");
    await expect(h1).toHaveText("Premier League");
    await expect(page.locator(".fxx")).toHaveCount(0);   // the intro is over
    const table = ".mode-stage table";
    await expect(page.locator(table)).toBeVisible();
    // made to overflow whatever the font metrics are, so the case is real
    await page.addStyleTag({ content: `${table} { min-width: 900px; }` });

    await gesture(page, `${table} td`, { to: [100, 400] });
    await gesture(page, ".mode-stage h1",
      { fingers: [[300, 400], [100, 400]], to: [150, 400] });
    await gesture(page, ".mode-stage h1", { to: [100, 400], end: "touchcancel" });
    await gesture(page, ".mode-stage h1", { to: [200, 200] });  // a scroll
    await page.waitForTimeout(300);
    await expect(h1).toHaveText("Premier League");

    await gesture(page, ".mode-stage h1", { to: [100, 400] });
    await expect(h1).toHaveText("La Liga");
  });
