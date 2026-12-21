/** EVERY MATCH CARD, ON ALL THREE TABS, OPENS A MATCH HUB (Son, 2026-10-13:
 *  "all matches should have a match hub, currently cups matches don't have
 *  it").
 *
 *  Leagues, Cups (both recorded cup boards, so the continental cups, the
 *  EFL Cup and the Finals & Super Cups column are all drawn) and Nations:
 *  every card on the board and in its finished tail carries a link of the
 *  hub shape `/trivela/<competition>/<event id>`, and the running app
 *  answers 200 for every one. A competition page is not a hub, and a card
 *  drawn unlinked fails here.
 *
 *  HERMETIC. Every /api/ read is answered in the page from RECORDED boards
 *  (e2e/eight-columns.ts, e2e/cups-board.ts, e2e/cups-rules-recorded.ts,
 *  e2e/championships-recorded.ts, e2e/nations-review-recorded.ts); the app
 *  server's own backend is the local stand-in. */
import { test, expect, type Page } from "@playwright/test";
import { BOARD_EIGHT, REVIEW_EIGHT } from "./eight-columns";
import { CHAMP_BOARD, CHAMP_CLOCK } from "./championships-recorded";
import { CUPS_BOARD, CUPS_CLOCK, CUPS_REVIEW } from "./cups-board";
import {
  CUPS_RULES_BOARD, CUPS_RULES_REVIEW, RULES_CLOCK,
} from "./cups-rules-recorded";
import { NATIONS_REVIEW } from "./nations-review-recorded";
import { ALL_CUPS } from "../src/lib/cupsTab";

const json = (b: unknown, status = 200) => ({
  status, contentType: "application/json", body: JSON.stringify(b),
});

/** `finished`: how many finished cards the tab's recorded review holds,
 *  every one of them drawn. Written out, not derived, so a recording that
 *  loses its rows fails here instead of checking nothing. */
type Tab = { name: string; mode: string; clock: string; board: unknown;
             review: unknown; finished: number };
const TABS: Tab[] = [
  { name: "Leagues", mode: "leagues", clock: "2026-09-15T11:32:30Z",
    board: BOARD_EIGHT, review: REVIEW_EIGHT, finished: 8 },
  { name: "Cups (UCL, EFL Cup, Finals & Super Cups)", mode: "cups",
    clock: CUPS_CLOCK, board: CUPS_BOARD, review: CUPS_REVIEW,
    finished: 0 /* every cup read, none finished in its window */ },
  { name: "Cups (UCL, Europa, Conference)", mode: "cups",
    clock: RULES_CLOCK, board: CUPS_RULES_BOARD, review: CUPS_RULES_REVIEW,
    finished: 2 },
  { name: "Nations", mode: "nations", clock: CHAMP_CLOCK,
    board: CHAMP_BOARD, review: NATIONS_REVIEW, finished: 10 },
];

async function open(page: Page, t: Tab) {
  await page.clock.install({ time: new Date(t.clock) });
  await page.addInitScript((m) => {
    try { window.localStorage.setItem("board-mode", m); } catch { /* none */ }
  }, t.mode);
  await page.route("**/api/**", (r) => r.fulfill(json({ detail: "hermetic" }, 503)));
  await page.route("**/api/picker/board**", (r) => r.fulfill(json(t.board)));
  await page.route("**/api/picker/review**", (r) => r.fulfill(json(t.review)));
  await page.route("**/api/championships/board**", (r) =>
    r.fulfill(json(t.mode === "nations" ? t.board : {}, t.mode === "nations" ? 200 : 503)));
  /* THE NATIONS TAB ASKS ITS OWN REVIEW ROUTE. Left to the 503 above, the
     page does what it should with a failing read: it keeps "reading the
     last 8 days…" up and asks again after 15, 30 and 60 s
     (REFRESH_BACKOFF_MS), so the three national tails never finished
     loading inside this test and their finished cards were never checked. */
  await page.route("**/api/championships/review**", (r) =>
    r.fulfill(json(t.mode === "nations" ? t.review : {}, t.mode === "nations" ? 200 : 503)));
  await page.goto("/trivela");
  await page.waitForSelector('[data-testid="picker-row"]');
  const toggles = page.getByTestId("review-toggle");
  const tails = await toggles.count();
  expect(tails, `${t.name} drew finished tails`).toBeGreaterThan(0);
  await toggles.evaluateAll((bs) => bs.forEach((x) => (x as HTMLButtonElement).click()));
  await expect(page.locator('[data-testid="review-toggle"][aria-expanded="true"]'),
    `${t.name}: every tail is open`).toHaveCount(tails);
  // The rows are a read and their cards are a separate download. Count the
  // finished cards once both are in, or this test silently checks the
  // ranked cards alone.
  await expect(page.getByTestId("review-loading"),
    `${t.name}: the finished-match read answered`).toHaveCount(0);
  await expect(page.getByTestId("review-code-loading"),
    `${t.name}: the finished card's code arrived`).toHaveCount(0);
  await expect(page.getByTestId("review-row"),
    `${t.name}: every recorded finished match is drawn`).toHaveCount(t.finished);
}

const HUB = /^\/trivela\/([a-z0-9]+)\/(\d{1,12})$/;

test("every card on the Leagues, Cups and Nations tabs links to a match hub that resolves",
  async ({ browser, page }) => {
    test.setTimeout(180_000);
    const hrefs = new Map<string, string>();
    const comps = new Set<string>();
    const bad: string[] = [];
    for (const t of TABS) {
      const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      const p = await ctx.newPage();
      await open(p, t);
      // ranked cards, finished cards AND refused cards: a fixture the
      // board declined to rank is still a match with a hub
      const cards = p.locator('[data-testid="picker-row"], [data-testid="review-row"], '
        + '[data-testid="picker-refusal"]');
      const n = await cards.count();
      expect(n, `${t.name} drew cards`).toBeGreaterThan(0);
      const seen = await cards.evaluateAll((els) => els.map((e) =>
        (e.matches("a[href]") ? e : e.querySelector("a[href]"))
          ?.getAttribute("href") ?? null));
      for (const href of seen) {
        const m = href ? HUB.exec(href) : null;
        if (!m) { bad.push(`${t.name}: ${href ?? "unlinked card"}`); continue; }
        comps.add(m[1]);
        hrefs.set(href!, t.name);
      }
      await ctx.close();
    }
    expect(bad, "cards with no hub link").toEqual([]);
    const dead: string[] = [];
    for (const [href, from] of hrefs) {
      const res = await page.request.get(href, { maxRedirects: 0 });
      if (res.status() !== 200) dead.push(`${res.status()} ${href} (from ${from})`);
    }
    expect(dead, "hub links that do not resolve").toEqual([]);
    // non-vacuity: league, cup (continental, domestic, one-match) and nation
    for (const c of ["ucl", "uel", "eflcup", "campeones", "epl", "unl"]) {
      expect([...comps], `a ${c} card was walked`).toContain(c);
    }
  });

test("all 22 cups have a hub page at /trivela/<cup>/<event id>", async ({ page }) => {
  expect(ALL_CUPS.length).toBe(22);
  const dead: string[] = [];
  for (const c of ALL_CUPS) {
    const res = await page.request.get(`/trivela/${c.key}/401915417`, { maxRedirects: 0 });
    if (res.status() !== 200) dead.push(`${res.status()} ${c.key}`);
  }
  expect(dead).toEqual([]);
});
