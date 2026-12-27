import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { routeEight } from "./eight-columns";
import { readsLanded, watchReads } from "./reads-landed";

// WHAT A VISIT DOWNLOADS (website review 2026-12-21: P2, P4, P5, P7).
// Hermetic: every /api/ read is served here, and ESPN's crest host too.

const PUBLIC = join(__dirname, "..", "public");
const CREST = readFileSync(join(PUBLIC, "leagues", "epl.png"));

const side = (n: string) => ({ id: n, name: n, short: n, abbrev: n.slice(0, 3),
  score: "0", record: "", logo: `https://a.espncdn.com/${n}.png` });
const fixture = (i: number) => ({ id: String(100 + i), date: "2026-12-21T19:30Z",
  state: "pre", status: "STATUS_SCHEDULED", detail: "", venue: "",
  home: side(`Home${i}`), away: side(`Away${i}`) });

/** Serve the league boards and count what La Liga's asks for. */
async function serveLeague(page: Page, fixtures = 3) {
  const asked: Record<string, number> = {};
  await page.route("https://a.espncdn.com/**", (r) =>
    r.fulfill({ contentType: "image/png", body: CREST }));
  await page.route("**/api/**", (r) => {
    const { pathname } = new URL(r.request().url());
    const name = pathname.split("/").pop()!;
    // the carousel mounts its first league (MLS) before the query is
    // readable, so only the league under test is counted
    if (pathname.startsWith("/api/laliga/")) asked[name] = (asked[name] ?? 0) + 1;
    const body = {
      scoreboard: { fixtures: Array.from({ length: fixtures }, (_, i) => fixture(i)) },
      schedule: { fixtures: [] },
      standings: { tables: [], preseason: true },
      markets: { games: [] },
      odds: { odds: [], model_state: "dark" },
      status: { counts: { blockers: ["served-blocker"] } },
    }[name];
    return r.fulfill({ status: body ? 200 : 503, contentType: "application/json",
      body: JSON.stringify(body ?? { detail: "not served" }) });
  });
  return asked;
}

test("P4: La Liga polls the live three every minute, the slow three every five",
  async ({ page }) => {
    await page.clock.install({ time: new Date("2026-12-21T12:00:00Z") });
    await watchReads(page);
    const asked = await serveLeague(page);
    await page.goto("/trivela/leagues?league=laliga");
    await expect(page.getByText("served-blocker")).toBeVisible();
    await expect.poll(() => asked.odds).toBe(1);
    expect(asked).toMatchObject({ scoreboard: 1, markets: 1, odds: 1,
                                  schedule: 1, standings: 1, status: 1 });
    for (let n = 2; n <= 4; n += 1) {
      await readsLanded(page);
      await page.clock.runFor(61_000);
      await expect.poll(() => asked.odds).toBe(n);
      await expect.poll(() => asked.scoreboard).toBe(n);
      await expect.poll(() => asked.markets).toBe(n);
    }
    expect(asked, "a slow read rode the 60s poll")
      .toMatchObject({ schedule: 1, standings: 1, status: 1 });
    await page.clock.runFor(130_000);
    for (const slow of ["schedule", "standings", "status"]) {
      await expect.poll(() => asked[slow], slow).toBe(2);
    }
  });

test("P5: the home page preloads the headline's own font file, once",
  async ({ page }) => {
    const fonts: string[] = [];
    page.on("request", (r) => {
      if (/archivo.*\.woff2/.test(r.url())) fonts.push(new URL(r.url()).pathname);
    });
    const html = await (await page.request.get("/")).text();
    const href = /<link rel="preload" as="font"[^>]*href="([^"]*archivo-latin-wdth[^"]*)"/
      .exec(html)?.[1];
    expect(href, "no preload for the headline's face").toBeTruthy();
    await page.goto("/");
    await page.evaluate(() => document.fonts.ready);
    // the stylesheet names the same URL, so the face is one request
    expect(fonts.filter((f) => f.includes("latin-wdth"))).toEqual([href]);
    expect(await page.evaluate(() =>
      document.fonts.check("800 40px 'Archivo Variable'"))).toBe(true);
  });

test("P5: a league page downloads its own wordmark face and no other league's",
  async ({ page }) => {
    await serveLeague(page);
    const html = await (await page.request.get("/trivela/leagues")).text();
    // only the two app-wide Geist faces are preloaded
    const preloads = [...html.matchAll(/<link rel="preload"[^>]*as="font"[^>]*>/g)]
      .map((m) => m[0]);
    expect(preloads.length).toBeGreaterThan(0);
    for (const p of preloads) expect(p).toMatch(/Geist/);

    await page.goto("/trivela/leagues?league=ligamx");
    const title = page.locator(".league-title");
    await expect(title).toHaveText("Liga MX");
    const face = await title.evaluate((e) => {
      const c = getComputedStyle(e);
      return [c.fontFamily.split(",")[0].replace(/"/g, ""), c.fontWeight, c.fontStretch];
    });
    expect(face).toEqual(["Archivo Variable", "800", "100%"]);
  });

test("P7: a crest keeps its 20px box, and one below the fold waits",
  async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 700 });
    await serveLeague(page, 60);
    const crests: string[] = [];
    page.on("request", (r) => {
      if (r.url().includes("espncdn")) crests.push(r.url());
    });
    await page.goto("/trivela/leagues?league=mls");
    const imgs = page.locator('img[src*="espncdn"]');
    await expect(imgs).toHaveCount(120);
    await expect.poll(() => crests.length).toBeGreaterThan(0);
    const first = await imgs.first().evaluate((e: HTMLImageElement) => {
      const b = e.getBoundingClientRect();
      return [Math.round(b.width), Math.round(b.height), e.loading, e.decoding, e.alt];
    });
    expect(first).toEqual([20, 20, "lazy", "async", ""]);
    expect(crests.length, "every crest was fetched on load").toBeLessThan(120);
    await imgs.last().scrollIntoViewIfNeeded();
    await expect.poll(() => crests.some((u) => u.endsWith("/Away59.png"))).toBe(true);
  });

test("P7: ESPN crests are drawn through the one component", () => {
  const dir = join(__dirname, "..", "src", "components");
  for (const f of readdirSync(dir).filter((n) => n.endsWith(".tsx"))) {
    if (f === "CrestImage.tsx") continue;
    expect(readFileSync(join(dir, f), "utf8"), f).not.toMatch(/<img[^>]*\.logo\b/);
  }
});

// 2026-12-21: the friendly match page drew its two crests with a bare
// <img> (no width/height, eager). Pages are read too, for `.crest`.
test("P7: no page draws an ESPN crest with a bare <img>", () => {
  const walk = (d: string): string[] => readdirSync(d, { withFileTypes: true })
    .flatMap((e) => e.isDirectory() ? walk(join(d, e.name))
      : e.name.endsWith(".tsx") ? [join(d, e.name)] : []);
  for (const f of walk(join(__dirname, "..", "src", "pages"))) {
    expect(readFileSync(f, "utf8"), f).not.toMatch(/<img[^>]*\.crest\b/);
  }
});

test("P2: the World Cup watermark is drawn, and is under 60 KB",
  async ({ page }) => {
    await page.goto("/trivela/wc26");
    const mark = page.locator("img.league-glyph");
    const src = await mark.getAttribute("src");
    expect(existsSync(join(PUBLIC, src!))).toBe(true);
    expect(statSync(join(PUBLIC, src!)).size).toBeLessThan(60_000);
    // twice the largest box it is drawn in (340px)
    await expect.poll(() => mark.evaluate((e: HTMLImageElement) => e.naturalHeight))
      .toBe(680);
  });

// THE BOARD'S CARD CODE COMES BESIDE THE BOARD (2026-12-22). The skeleton
// stands until both are here, and a code file that never arrives is said.
/** Every script the page's own HTML names: the first-load JS. */
async function firstLoad(page: Page, path: string) {
  const html = await (await page.request.get(path)).text();
  return new Set([...html.matchAll(/\/_next\/static\/[^"?]+\.js/g)].map((m) => m[0]));
}
const later = (first: Set<string>) => (u: URL) =>
  /^\/_next\/static\/chunks\/.*\.js$/.test(u.pathname) && !first.has(u.pathname);

test("P3: a board that answers before its cards' code keeps the skeleton",
  async ({ page }) => {
    let release = () => {};
    const held = new Promise<void>((r) => { release = r; });
    await page.route(later(await firstLoad(page, "/trivela")),
      async (r) => { await held; await r.continue(); });
    await routeEight(page);
    const answered = page.waitForResponse("**/api/picker/board**");
    await page.goto("/trivela");
    await answered;
    await expect(page.getByTestId("board-frame")).toHaveCount(0);
    release();
    await expect(page.getByTestId("league-col").first()).toBeVisible();
  });

test("P3: cards' code that cannot be downloaded is said, not left loading",
  async ({ page }) => {
    await page.route(later(await firstLoad(page, "/trivela")), (r) => r.abort());
    await routeEight(page);
    await page.goto("/trivela");
    await expect(page.getByTestId("board-error"))
      .toContainText("did not load. Reload the page");
  });
