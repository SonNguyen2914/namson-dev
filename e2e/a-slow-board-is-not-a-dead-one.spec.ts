/** A SLOW BOARD IS NOT A DEAD ONE (2026-09-26).
 *
 *  At 03:45 PT the Championships board showed "the board could not be
 *  built: the backend did not answer within 15s" on a healthy backend.
 *  Its provider cache expires every five minutes (the club board's every
 *  90s) and the next reader pays for the rebuild ON THE REQUEST PATH:
 *  measured 3.0s, 4.9s and 8.5s cold, and past 15s under Kalshi
 *  throttling. The proxy's 15s clock (fe#95) then failed the page while
 *  the backend finished moments later.
 *
 *  So: the two board routes wait 45s and every other route keeps 15s,
 *  and the page asks ONCE more after a proxy timeout, showing a quiet
 *  building state instead of the red card. Since audit C-19 a second
 *  timeout is asked again on a bounded backoff under a retrying line
 *  before the red card, and a stale board is never drawn in the meantime.
 *
 *  HERMETIC. The slow backend is the stand-in (`__standin_delay_ms`,
 *  e2e/stand-in-backend.mjs) reached through the app's REAL proxy; the
 *  board payload itself is the recorded one, served with page.route. */
import { test, expect, type APIRequestContext, type Page, type Route }
  from "@playwright/test";
import { CHAMP_BOARD, CHAMP_CLOCK } from "./championships-recorded";
import { routeEight } from "./eight-columns";
import * as proxyLib from "../src/lib/suggesterProxy";

const json = (body: unknown, status = 200) => ({
  status, contentType: "application/json", body: JSON.stringify(body),
});

/** The proxy's own 504 body, word for word — the page must recognise
 *  exactly this, not any 504. */
const TIMEOUT_504 = json(proxyLib.timeoutAnswer(), 504);

/** Record whether the red card was EVER attached, not just whether it is
 *  there when the test looks. */
async function watchForErrorCard(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { __boardErrorSeen?: boolean };
    new MutationObserver(() => {
      if (document.querySelector('[data-testid="board-error"]'))
        w.__boardErrorSeen = true;
    }).observe(document, { childList: true, subtree: true });
  });
}
const errorCardSeen = (page: Page) => page.evaluate(
  () => Boolean((window as unknown as { __boardErrorSeen?: boolean })
    .__boardErrorSeen));

async function onChampionships(page: Page) {
  // the club board is routed too, though this mode never asks it: a
  // board GET that slipped through would WRITE a snapshot
  // (e2e/the-board-writes-nothing.spec.ts)
  await routeEight(page);
  await page.clock.install({ time: new Date(CHAMP_CLOCK) });
  await page.addInitScript(() => {
    try { window.localStorage.setItem("board-mode", "championships"); } catch { /* none */ }
  });
}

// ------------------------------------------------ the proxy's clocks

/** THE FIVE SLOW READS, ASKED TOGETHER (2026-12-22). Each test below waits
 *  out a real 15 to 60 seconds, and one after another that was 135 s of a
 *  worker doing nothing: the longest file in the suite by a minute. The
 *  waits are independent (five routes, one async stand-in), so they start
 *  at once and each test reads its own answer, with its own clock. */
type Slow = { status: number; text: string; took: number };
type SlowRead = "champBoard" | "review" | "compFixtures" | "hub" | "other";
/** [what is asked, how long this test waits for it at most] */
const SLOW_READS: Record<SlowRead, [string, number]> = {
  champBoard: ["/api/championships/board?days=8&__standin_delay_ms=20000", 50_000],
  review: ["/api/picker/review?back=8&__standin_delay_ms=60000", 80_000],
  compFixtures: ["/api/comp/ucl/fixtures?days=3&__standin_delay_ms=20000", 50_000],
  hub: ["/api/comp/ucl/match/401915416?__standin_delay_ms=20000", 50_000],
  other: ["/api/mls/scoreboard?__standin_delay_ms=20000", 50_000],
};

test.describe("the proxy's clock, per route", () => {
  const reads = {} as Record<SlowRead, Promise<Slow | Error>>;
  let api: APIRequestContext | undefined;
  test.beforeAll(async ({ playwright, baseURL }) => {
    api = await playwright.request.newContext({ baseURL });
    for (const k of Object.keys(SLOW_READS) as SlowRead[]) {
      const [path, timeout] = SLOW_READS[k];
      const started = Date.now();
      reads[k] = api.get(path, { timeout })
        .then(async (r) => ({ status: r.status(), text: await r.text(),
          took: Date.now() - started }))
        .catch((e: Error) => e);     // thrown by the test that asks for it
    }
  });
  test.afterAll(async () => { await api?.dispose(); });
  const answer = async (k: SlowRead): Promise<Slow> => {
    const r = await reads[k];
    if (r instanceof Error) throw r;
    return r;
  };

  test("a championships board that takes 20s is answered, not timed out",
    async () => {
      test.setTimeout(60_000);
      const r = await answer("champBoard");
      expect(r.status, r.text).toBe(200);
      expect(JSON.parse(r.text).delayed_ms).toBe(20_000);
      expect(r.took).toBeGreaterThanOrEqual(19_000);
    });

  test("the picker's finished tail that takes 60s is answered, not timed out",
    async () => {
      // 2026-11-15: a cold club board build took ~80s in prod and the old
      // 45s clock showed "the board could not be built" every time. The
      // board itself is refused by the hold-out (it writes), so its tail,
      // which shares the board's 110s clock and proxy file, stands in.
      test.setTimeout(90_000);
      const r = await answer("review");
      expect(r.status, r.text).toBe(200);
      expect(JSON.parse(r.text).delayed_ms).toBe(60_000);
      expect(r.took).toBeGreaterThanOrEqual(59_000);
    });

  test("a competition fixture list that takes 20s is answered, not timed out",
    async () => {
      test.setTimeout(60_000);
      const r = await answer("compFixtures");
      expect(r.status, r.text).toBe(200);
      expect(JSON.parse(r.text).delayed_ms).toBe(20_000);
      expect(r.took).toBeGreaterThanOrEqual(19_000);
    });

  test("a match hub that takes 20s is answered, not timed out",
    async () => {
      // 2026-10-14: prod cut /api/comp/ucl/match/401915416 at 14.9s on its
      // first (cold) build; the same hub answered in 1.4s 30s later
      test.setTimeout(60_000);
      const r = await answer("hub");
      expect(r.status, r.text).toBe(200);
      expect(JSON.parse(r.text).delayed_ms).toBe(20_000);
      expect(r.took).toBeGreaterThanOrEqual(19_000);
    });

  test("every other route still stops waiting at 15s", async () => {
    test.setTimeout(60_000);
    const r = await answer("other");
    expect(r.status).toBe(504);
    const body = JSON.parse(r.text);
    expect(body.reason).toBe("backend_timeout");
    expect(body.detail).toMatch(/did not answer within 15s/);
    expect(r.took).toBeGreaterThanOrEqual(14_000);
    expect(r.took).toBeLessThan(19_000);
  });

  test("the table gives 110s to the picker board and its tail, 45s to the championships board and tail, every comp fixture list and every comp match hub, 15s to everything else",
    () => {
      // Read through the namespace so this file still loads — and this
      // test fails by name — on a tree that has no table.
      const at = (proxyLib as Record<string, unknown>).proxyTimeoutMs as
        ((route: string) => number) | undefined;
      expect(typeof at, "no per-route timeout table").toBe("function");
      if (!at) return;
      expect(at("championships/board")).toBe(45_000);
      expect(at("picker/board")).toBe(110_000);
      expect(at("picker/review")).toBe(110_000);
      expect(at("championships/review")).toBe(45_000);
      // every competition's fixture list, by key (2026-10-14: prod cut
      // comp/ucl/fixtures at 15s on a cold load)
      for (const key of ["ucl", "leagues-cup", "asean", "eflcup"]) {
        expect(at(`comp/${key}/fixtures`), key).toBe(45_000);
      }
      // every match hub on the comp route, COMP_KEY or a board-column
      // hub key COMP_KEY does not admit (2026-10-14: prod cut
      // comp/ucl/match/401915416 at 14.9s on its first build)
      for (const hub of ["comp/ucl/match/401915417", "comp/eflcup/match/1",
                         "comp/ligue1/match/401915417",
                         "comp/bundesliga/match/12"]) {
        expect(at(hub), hub).toBe(45_000);
      }
      for (const other of ["mls/scoreboard", "epl/schedule",
                           "comp/ucl/markets", "comp/ucl/match/x1",
                           "comp/ucl/match/401915417/x",
                           "comp/ucl/fixtures/x", "comp/UCL/fixtures",
                           "mls/match/761864", "friendlies/markets"]) {
        expect(at(other), other).toBe(proxyLib.PROXY_TIMEOUT_MS);
      }
      expect(proxyLib.PROXY_TIMEOUT_MS).toBe(15_000);
    });
});

// ------------------------------------------------------- the page

test.describe("the board page on a slow rebuild", () => {
  test("a 20s board read through the real proxy draws the board, no red card",
    async ({ page }) => {
      test.setTimeout(90_000);
      await watchForErrorCard(page);
      await onChampionships(page);
      const upstream: number[] = [];
      await page.route("**/api/championships/board**", async (r: Route) => {
        // the SAME request, sent through the app's own proxy to a
        // stand-in that takes 20s; the proxy's verdict decides what the
        // page gets
        const resp = await r.fetch({
          url: `${r.request().url()}&__standin_delay_ms=20000`,
          timeout: 60_000,
        });
        upstream.push(resp.status());
        if (resp.status() === 200) return r.fulfill(json(CHAMP_BOARD));
        return r.fulfill({ response: resp });
      });
      await page.goto("/trivela");
      await page.locator('[data-testid="league-col"][data-league="unl"]')
        .waitFor({ timeout: 70_000 });
      expect(upstream[0], "the proxy stopped waiting on a 20s board").toBe(200);
      expect(await errorCardSeen(page)).toBe(false);
    });

  for (const mode of ["championships", "leagues"] as const) {
    test(`${mode}: one proxy timeout shows the building state, then the board`,
      async ({ page }) => {
        await watchForErrorCard(page);
        let asked = 0;
        if (mode === "championships") {
          await onChampionships(page);
          await page.route("**/api/championships/board**", (r) => {
            asked += 1;
            return r.fulfill(asked === 1 ? TIMEOUT_504 : json(CHAMP_BOARD));
          });
        } else {
          await routeEight(page);
          // registered last, so asked first; the second read falls back
          // to the recorded eight-column board
          await page.route("**/api/picker/board**", (r) => {
            asked += 1;
            return asked === 1 ? r.fulfill(TIMEOUT_504) : r.fallback();
          });
        }
        await page.goto("/trivela");
        const building = page.getByTestId("board-building");
        await expect(building).toBeVisible();
        await expect(building).toContainText("Building the board");
        // nothing stale stands in for the board while it is rebuilt
        await expect(page.locator('[data-testid="league-col"]')).toHaveCount(0);
        await page.locator('[data-testid="league-col"]').first().waitFor();
        await expect(building).toHaveCount(0);
        expect(asked).toBe(2);
        expect(await errorCardSeen(page)).toBe(false);
      });
  }

  test("two proxy timeouts become a bounded retry, then the red card, and only then",
    async ({ page }) => {
    // audit C-19 (2026-11-15): after the one quiet re-ask, a retryable
    // failure with no board yet is asked again on REFRESH_BACKOFF_MS
    // (15s, 30s, 60s) under a retrying line — and only then the card.
    await onChampionships(page);
    let asked = 0;
    await page.route("**/api/championships/board**", (r) => {
      asked += 1;
      return r.fulfill(TIMEOUT_504);
    });
    await page.goto("/trivela");
    await expect(page.getByTestId("board-building")).toBeVisible();
    await expect(page.getByTestId("board-error")).toHaveCount(0);
    await expect(page.getByTestId("board-retrying")).toBeVisible();
    expect(asked).toBe(2);
    await expect(page.getByTestId("board-error")).toHaveCount(0);
    for (const [i, wait] of [15_000, 30_000, 60_000].entries()) {
      // the wait starts when the last refusal is read, not when it is sent
      await expect(page.getByTestId("board-retrying"))
        .toContainText(`asking again in ${wait / 1000}s`);
      await page.clock.fastForward(wait + 1_000);
      await expect.poll(() => asked).toBe(3 + i);
    }
    const card = page.getByTestId("board-error");
    await expect(card).toBeVisible();
    await expect(card).toContainText(/the board could not be built/i);
    await expect(card).toContainText("try again");
    await expect(page.locator('[data-testid="league-col"]')).toHaveCount(0);
    expect(asked).toBe(5);
    // bounded, not a loop
    await page.clock.fastForward(120_000);
    await page.waitForTimeout(1_000);
    expect(asked).toBe(5);
  });
});
