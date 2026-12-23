import { expect, test, type Page, type Route } from "@playwright/test";

// MODEL vs MARKET, minute by minute — the match hub's round-5 section
// (components/ModelVsMarket.tsx), approved by Son on 2026-10-01.
//
// HERMETIC, every test: the hub's match feed, its card and the series
// itself are served with page.route, and the fixture is INVENTED
// ("HAR v RDG", illustrative numbers, not a real match and not model
// output). Nothing here reaches a backend.
//
// What is pinned:
//   1. live — the time row, the pill, one chart with six lines and
//      their line-end gaps, three rows;
//   2. ONE cursor — the minute, the chart's cursor and the rows move
//      together, by stepper, by key and by a tap on the chart;
//   3. the gap at each line end is the SAME number as its row, and is
//      green when +, red when −, neutral at 0.0 or "—";
//   4. a missed tape minute dims the model and names the minute it is
//      held from; a late feed is HELD, with a hatched no-data stretch;
//      a half-time reading (`model_at`) is not live, says when it was
//      read, and is never called a missed refresh;
//   5. before kickoff — steps, the T−10 padlock, the fee-floor band and
//      the per-row floor;
//   6. absent, refused, failed and malformed series are NAMED states,
//      never a crash;
//   7. at 375 and 1280 px: no horizontal scroll, no page error.

const EVENT = "401999123";
const MINUS = "−";

type Tri = { home: number; draw: number; away: number };
const r1 = (v: number) => Math.round(v * 10) / 10;
const tri = (h: number, d: number): Tri =>
  ({ home: r1(h), draw: r1(d), away: r1(100 - r1(h) - r1(d)) });

/** An invented match: home scores at 28′, the tape misses 27′, and the
 *  three gaps are deliberately one positive, one negative and one level
 *  at the end so every colour is exercised. */
function liveSeries(opts: { last: number; tapeAgeS: number }) {
  const now = Date.now();
  const lastAt = now - opts.tapeAgeS * 1000;
  const kick = lastAt - opts.last * 60_000 - 40_000;
  const minutes = [];
  let held: Tri | null = null;
  for (let m = 0; m <= opts.last; m++) {
    const goal = m >= 28 ? 6 : 0;
    const model = tri(58 - 0.1 * m + goal, 25.5 + 0.08 * m - goal / 2);
    const market = m === opts.last
      ? { home: r1(model.home - 3.6), draw: r1(model.draw + 3.6), away: model.away }
      : tri(55 - 0.08 * m + goal, 27 + 0.05 * m - goal / 2);
    const tape = m !== 27;
    if (tape) held = model;
    minutes.push({
      m, at: new Date(kick + m * 60_000 + 40_000).toISOString(), tape,
      score: { home: m >= 28 ? 1 : 0, away: 0 },
      model: tape ? model : held, model_from: tape ? m : 26,
      market, market_at: new Date(kick + m * 60_000 + 30_000).toISOString(),
    });
  }
  return {
    available: true, competition: "mls", event_id: EVENT,
    kickoff_utc: new Date(kick).toISOString(), state: "in",
    label: "shadow · not advice", note: "a read, not a signal",
    fee_floor: { home: 5.16, draw: 3.0, away: 4.59 },
    lock: { t: -10, at: new Date(kick - 600_000).toISOString(),
            model: tri(58, 25.5) },
    pre: { runs: [], market: [] },
    minutes,
    events: [{ m: 28, type: "goal", team: "home",
               score: { home: 1, away: 0 } }],
    latest: { captured_at: new Date(lastAt).toISOString(),
              minute: opts.last, age_seconds: opts.tapeAgeS },
    generated_at: new Date(now).toISOString(),
  };
}

function preSeries() {
  const now = Date.now();
  const kick = now + 6 * 60_000 + 20_000;
  const at = (t: number) => new Date(kick + t * 60_000).toISOString();
  return {
    available: true, competition: "mls", event_id: EVENT,
    kickoff_utc: new Date(kick).toISOString(), state: "pre",
    label: "shadow · not advice",
    fee_floor: { home: 5.16, draw: 3.0, away: 4.59 },
    lock: { t: -10, at: at(-10), model: { home: 33.8, draw: 24.8, away: 41.4 } },
    pre: {
      runs: [
        { t: -55, at: at(-55), lock: false, run_type: "scheduled",
          model: { home: 34.1, draw: 24.9, away: 41.0 } },
        { t: -10, at: at(-10), lock: true, run_type: "t10",
          model: { home: 33.8, draw: 24.8, away: 41.4 } },
      ],
      market: [
        { t: -60, at: at(-60), market: { home: 34.1, draw: 26.6, away: 39.3 } },
        { t: -30, at: at(-30), market: { home: 35.2, draw: 26.8, away: 38.0 } },
        { t: -8, at: at(-8), market: { home: 36.0, draw: 27.0, away: 37.0 } },
      ],
    },
    minutes: [], events: [], latest: null,
    generated_at: new Date(now).toISOString(),
  };
}

function matchPayload(state: "pre" | "in", minute?: string) {
  return {
    match: {
      id: EVENT,
      date: state === "pre"
        ? new Date(Date.now() + 6 * 60_000).toISOString()
        : new Date(Date.now() - 70 * 60_000).toISOString(),
      state, detail: state === "pre" ? "Scheduled" : minute, minute,
      venue: "Illustrative Ground",
      home: { name: "Harbour (illustrative)", abbrev: "HAR", color: "4f7be8" },
      away: { name: "Redgate (illustrative)", abbrev: "RDG", color: "b65fd6" },
      stats: [], events: [],
      scouting: { last_five: [], head_to_head: [] },
    },
    book: null, books: [], model: null, lineups: null,
    generated_at: new Date().toISOString(),
  };
}

async function serve(page: Page, opts: {
  state: "pre" | "in"; minute?: string;
  series: unknown;
}) {
  await page.route(`**/api/mls/match/${EVENT}`, (r) =>
    r.fulfill({ json: matchPayload(opts.state, opts.minute) }));
  await page.route("**/api/card/**", (r) =>
    r.fulfill({ status: 503, json: { detail: "not served in this test" } }));
  await page.route(`**/api/minutes/mls/${EVENT}`, (r) =>
    typeof opts.series === "function"
      ? (opts.series as (x: typeof r) => Promise<void>)(r)
      : r.fulfill({ json: opts.series }));
}

function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  return errors;
}

async function noHorizontalScroll(page: Page) {
  const [sw, iw] = await page.evaluate(() =>
    [document.documentElement.scrollWidth, window.innerWidth]);
  expect(sw, "the page scrolls sideways").toBeLessThanOrEqual(iw);
}

/** Every outcome: the row's gap, the line end's gap and its colour agree. */
async function expectGapsAgree(page: Page) {
  for (const o of ["home", "draw", "away"]) {
    const rowGap = await page.getByTestId(`mvm-row-gap-${o}`).textContent();
    const end = page.getByTestId(`mvm-end-gap-${o}`);
    await expect(end, `${o}: line end equals row`).toHaveText(rowGap ?? "");
    const sign = await end.getAttribute("data-sign");
    const fill = await end.getAttribute("fill");
    const t = (rowGap ?? "").trim();
    const want = t === "—" ? "none" : t.startsWith("+") ? "pos"
      : t.startsWith(MINUS) ? "neg" : "zero";
    expect(sign, `${o}: sign of ${t}`).toBe(want);
    expect(fill, `${o}: colour of ${t}`).toBe(
      want === "pos" ? "var(--up)" : want === "neg" ? "var(--neg)" : "var(--ink-mid)");
  }
}

for (const width of [375, 1280]) {
  test.describe(`model vs market @ ${width}px`, () => {
    test.use({ viewport: { width, height: 900 } });

    test("live: time row, one chart, three rows, gaps in colour", async ({ page }) => {
      const errors = watchErrors(page);
      await serve(page, { state: "in", minute: "63'",
        series: liveSeries({ last: 63, tapeAgeS: 12 }) });
      await page.goto(`/trivela/mls/${EVENT}`);
      const root = page.getByTestId("mvm-root");
      await expect(root).toHaveAttribute("data-mode", "live");
      await expect(page.getByTestId("mvm-minute")).toHaveText("63′");
      await expect(page.getByTestId("mvm-fresh")).toContainText("tape");
      await expect(page.getByTestId("mvm-live")).toHaveText(/live/i);
      await expect(page.getByTestId("mvm")).toContainText("shadow · not advice");
      await expect(page.getByTestId("mvm")).toContainText("A read, not a signal");
      for (const o of ["home", "draw", "away"])
        await expect(page.getByTestId(`mvm-lines-${o}`).locator("path")).toHaveCount(2);
      // at now: home +3.6 (green), draw −3.6 (red), away 0.0 (neutral)
      await expect(page.getByTestId("mvm-end-gap-home")).toHaveText("+3.6");
      await expect(page.getByTestId("mvm-end-gap-draw")).toHaveText(`${MINUS}3.6`);
      await expect(page.getByTestId("mvm-end-gap-away")).toHaveText("0.0");
      await expectGapsAgree(page);
      // the row's gap is PLAIN ink, never the traffic light
      const rowInk = await page.getByTestId("mvm-row-gap-home").evaluate(
        (el) => getComputedStyle(el).color);
      const upInk = await page.evaluate(() => {
        const d = document.createElement("span");
        d.style.color = "var(--up)"; document.body.appendChild(d);
        const c = getComputedStyle(d).color; d.remove(); return c;
      });
      expect(rowInk).not.toBe(upInk);
      await expect(page.getByTestId("mvm-ev-goal")).toHaveCount(1);
      await noHorizontalScroll(page);
      expect(errors).toEqual([]);
    });

    test("one cursor: minute, chart and rows move together", async ({ page }) => {
      const errors = watchErrors(page);
      await serve(page, { state: "in", minute: "63'",
        series: liveSeries({ last: 63, tapeAgeS: 12 }) });
      await page.goto(`/trivela/mls/${EVENT}`);
      const root = page.getByTestId("mvm-root");
      await expect(root).toHaveAttribute("data-cursor", "63");
      // stepper
      await page.getByTestId("mvm-prev").click();
      await expect(root).toHaveAttribute("data-cursor", "62");
      await expect(page.getByTestId("mvm-minute")).toHaveText("62′");
      await expect(page.getByTestId("mvm-cursor")).toHaveAttribute("data-t", "62");
      await expect(page.getByTestId("mvm-live")).toHaveText(/back to live/i);
      await expectGapsAgree(page);
      // keys
      await page.getByTestId("mvm-chart").focus();
      await page.keyboard.press("Home");
      await expect(root).toHaveAttribute("data-cursor", "0");
      await expect(page.getByTestId("mvm-minute")).toHaveText("0′");
      await expectGapsAgree(page);
      // a tap on the chart, ON the drawn 30′ tick: the tap point is read
      // from the rendered plot, never assumed. (It was once a raw
      // page.mouse.click at the scrub rect's mid-height; at 375px that
      // point sits a few px either side of the 900px fold depending on
      // the platform's font metrics, so on macOS the tap fell off-screen,
      // never arrived, and read as "minute 0".) locator.click scrolls
      // the rect into view and fails if anything else takes the tap.
      const scrub = page.getByTestId("mvm-scrub");
      await scrub.scrollIntoViewIfNeeded();
      const box = await scrub.boundingBox();
      const tick = await page.getByTestId("mvm-chart-svg")
        .locator("text", { hasText: /^30′$/ }).boundingBox();
      if (!box || !tick) throw new Error("no scrub area or no 30′ tick");
      const tapX = tick.x + tick.width / 2;
      await scrub.click({ position: { x: tapX - box.x, y: box.height / 2 } });
      // the minute under the finger is the minute the cursor shows
      await expect(root).toHaveAttribute("data-cursor", "30");
      await expect(page.getByTestId("mvm-minute")).toHaveText("30′");
      await expect(page.getByTestId("mvm-cursor")).toHaveAttribute("data-t", "30");
      const line = await page.getByTestId("mvm-cursor").locator(":scope > line").boundingBox();
      if (!line) throw new Error("no cursor line");
      // within half a minute's width of where the finger landed
      expect(Math.abs(line.x + line.width / 2 - tapX)).toBeLessThan(box.width / 63 / 2);
      // the six cursor dots sit on the cursor's x
      const cx = await page.getByTestId("mvm-cursor").locator("circle").evaluateAll(
        (cs) => [...new Set(cs.map((c) => c.getAttribute("cx")))]);
      expect(cx).toHaveLength(1);
      await expect(page.getByTestId("mvm-cursor").locator("circle")).toHaveCount(6);
      await expectGapsAgree(page);
      // back to live
      await page.getByTestId("mvm-live").click();
      await expect(root).toHaveAttribute("data-cursor", "63");
      await expect(page.getByTestId("mvm-end-gap-home")).toHaveText("+3.6");
      expect(errors).toEqual([]);
    });

    test("a missed tape minute is held and names its minute", async ({ page }) => {
      await serve(page, { state: "in", minute: "63'",
        series: liveSeries({ last: 63, tapeAgeS: 12 }) });
      await page.goto(`/trivela/mls/${EVENT}`);
      await page.getByTestId("mvm-chart").focus();
      await page.keyboard.press("Home");
      for (let i = 0; i < 27; i++) await page.keyboard.press("ArrowRight");
      await expect(page.getByTestId("mvm-root")).toHaveAttribute("data-cursor", "27");
      await expect(page.getByTestId("mvm-held-home")).toHaveText("model held 26′");
      await expect(page.getByTestId("mvm-dot-model-home")).toHaveAttribute("stroke", "var(--warn)");
      await expectGapsAgree(page);
    });

    // a competition without a model draws an engine, and says "engine"
    for (const [word, label] of [["model", null], ["engine", "NO MODEL"]] as const)
    test(`half-time: the last ${word} reading is not live and says when it was read`, async ({ page }) => {
      const errors = watchErrors(page);
      const series = { ...liveSeries({ last: 46, tapeAgeS: 12 }), model_label: label };
      // 45′: the newest row is the break's, the model an earlier row's;
      // 46′: never taped, holding that same reading
      const readAt = new Date(new Date(series.minutes[45].at).getTime() - 9 * 60_000);
      const held = series.minutes[45].model;
      Object.assign(series.minutes[45], { model_at: readAt.toISOString() });
      Object.assign(series.minutes[46], { model: held, model_from: 45, tape: false,
        model_at: readAt.toISOString() });
      const said = readAt.toLocaleTimeString("en-US",
        { timeZone: "America/Los_Angeles", hour: "numeric", minute: "2-digit" });
      await serve(page, { state: "in", minute: "45'+2'", series });
      await page.goto(`/trivela/mls/${EVENT}`);
      const root = page.getByTestId("mvm-root");
      for (const m of ["46", "45"]) {
        await expect(root).toHaveAttribute("data-cursor", m);
        for (const o of ["home", "draw", "away"]) {
          await expect(page.getByTestId(`mvm-read-at-${o}`)).toHaveText(`${word} read at ${said}`);
          await expect(page.getByTestId(`mvm-held-${o}`)).toHaveCount(0);
          await expect(page.getByTestId(`mvm-dot-model-${o}`)).toHaveAttribute("stroke", "var(--warn)");
        }
        // at 45′ the Kalshi price is that instant's too, dimmed with the
        // reading; at 46′ it is the minute's own
        await expect(page.getByTestId("mvm-note")).toContainText(m === "45"
          ? `Not live: the ${word} and Kalshi are both from ${said}.`
          : `Not live: the ${word} was read at ${said}.`);
        await expect(page.getByTestId("mvm-mkt-home")).toHaveText(
          series.minutes[Number(m)].market.home.toFixed(1));
        const ink = (id: string) => page.getByTestId(id).evaluate((el) => getComputedStyle(el).color);
        const [mkt, read] = [await ink("mvm-mkt-home"), await ink("mvm-model-home")];
        if (m === "45") expect(mkt).toBe(read); else expect(mkt).not.toBe(read);
        await expect(page.getByTestId("mvm-note")).not.toContainText("Missed refresh");
        await expectGapsAgree(page);
        await page.getByTestId("mvm-prev").click();
      }
      // 44′ is an ordinary reading again
      await expect(page.getByTestId("mvm-note")).not.toContainText("Not live");
      await expect(root).toHaveAttribute("data-cursor", "44");
      await expect(page.getByTestId("mvm-read-at-home")).toHaveCount(0);
      await noHorizontalScroll(page);
      expect(errors).toEqual([]);
    });

    test("held: a late feed is held, hatched and not current", async ({ page }) => {
      const errors = watchErrors(page);
      await serve(page, { state: "in", minute: "63'",
        series: liveSeries({ last: 60, tapeAgeS: 600 }) });
      await page.goto(`/trivela/mls/${EVENT}`);
      await expect(page.getByTestId("mvm-root")).toHaveAttribute("data-mode", "held");
      await expect(page.getByTestId("mvm-pill")).toHaveText(`held · 60′, not current`);
      await expect(page.getByTestId("mvm-live")).toHaveText(/held 60/i);
      await expect(page.getByTestId("mvm-hatch")).toHaveCount(1);
      await expect(page.getByTestId("mvm-fresh")).toContainText("not current");
      await expectGapsAgree(page);
      await noHorizontalScroll(page);
      expect(errors).toEqual([]);
    });

    test("pre-kickoff: steps, padlock, fee floor", async ({ page }) => {
      const errors = watchErrors(page);
      await serve(page, { state: "pre", series: preSeries() });
      await page.goto(`/trivela/mls/${EVENT}`);
      const root = page.getByTestId("mvm-root");
      await expect(root).toHaveAttribute("data-mode", "pre");
      await expect(page.getByTestId("mvm-minute")).toHaveText(new RegExp(`^T${MINUS}\\d+$`));
      await expect(page.getByTestId("mvm-pill")).toHaveText(/model locked T.10/i);
      await expect(page.getByTestId("mvm-lock")).toHaveCount(1);
      // away: model 41.4 above market 37.0, so its floor band is drawn
      await expect(page.getByTestId("mvm-floor-away").first()).toBeAttached();
      await expect(page.getByTestId("mvm-floor-row-away")).toContainText("floor +4.6");
      await expect(page.getByTestId("mvm-end-gap-away")).toHaveText("+4.4");
      await expect(page.getByTestId("mvm")).toContainText("0.2 short");
      await expectGapsAgree(page);
      // step back before the lock: the model is the scheduled run
      await page.getByTestId("mvm-chart").focus();
      await page.keyboard.press("Home");
      await expect(page.getByTestId("mvm-minute")).toHaveText(`T${MINUS}60`);
      // no model run yet at T−60: a dash and a neutral "—", never a zero
      await expect(page.getByTestId("mvm-model-away")).toHaveText("\u2014");
      await expect(page.getByTestId("mvm-end-gap-away")).toHaveText("\u2014");
      await expectGapsAgree(page);
      for (let i = 0; i < 5; i++) await page.keyboard.press("ArrowRight");
      await expect(page.getByTestId("mvm-minute")).toHaveText(`T${MINUS}55`);
      await expect(page.getByTestId("mvm-model-away")).toHaveText("41.0");
      await expectGapsAgree(page);
      await noHorizontalScroll(page);
      expect(errors).toEqual([]);
    });
  });
}

// REVIEW FINDING 3 (2026-10-25): "● live" on stale data. The age of the
// tape was judged against the time of the last SUCCESSFUL read, so a feed
// that stopped answering stayed "live" for as long as it kept failing,
// and a series with no tape clock at all (latest: null) read as fresh.
test.describe("a feed that stops is not live", () => {
  test("failing reads age the tape into held, with a stale banner", async ({ page }) => {
    const errors = watchErrors(page);
    await page.clock.install({ time: Date.now() });
    let calls = 0;
    const first = liveSeries({ last: 63, tapeAgeS: 12 });
    await serve(page, { state: "in", minute: "63'", series: (r: Route) => {
      calls += 1;
      return calls === 1 ? r.fulfill({ json: first })
        : r.fulfill({ status: 503, json: { detail: "the feed stopped" } });
    } });
    await page.goto(`/trivela/mls/${EVENT}`);
    await expect(page.getByTestId("mvm-root")).toHaveAttribute("data-mode", "live");
    await page.clock.runFor(180_000);
    await expect.poll(() => calls).toBeGreaterThan(1);
    await expect(page.getByTestId("mvm-root")).toHaveAttribute("data-mode", "held");
    await expect(page.getByTestId("mvm-live")).not.toHaveText(/● live/);
    await expect(page.getByTestId("mvm-stale")).toContainText("The last refresh failed");
    expect(errors).toEqual([]);
  });

  test("a series with no tape clock (latest: null) is held, not live", async ({ page }) => {
    await serve(page, { state: "in", minute: "63'",
      series: { ...liveSeries({ last: 63, tapeAgeS: 12 }), latest: null } });
    await page.goto(`/trivela/mls/${EVENT}`);
    await expect(page.getByTestId("mvm-root")).toHaveAttribute("data-mode", "held");
    await expect(page.getByTestId("mvm-live")).not.toHaveText(/● live/);
  });
});

// REVIEW FINDING 6 (2026-10-25): the chart's clock is the site's zone.
test.describe("the clock in Los Angeles time", () => {
  test.use({ timezoneId: "Asia/Tokyo", locale: "en-US" });
  test("the tape time is printed in America/Los_Angeles, not the viewer's zone", async ({ page }) => {
    const s = liveSeries({ last: 63, tapeAgeS: 12 });
    await serve(page, { state: "in", minute: "63'", series: s });
    await page.goto(`/trivela/mls/${EVENT}`);
    const la = new Date(s.latest.captured_at).toLocaleTimeString("en-US",
      { timeZone: "America/Los_Angeles", hour: "numeric", minute: "2-digit" });
    await expect(page.getByTestId("mvm-fresh")).toHaveText(new RegExp(`^tape ${la.replace(/\s/g, "\\s")}$`));
  });
});

test.describe("named absences, never a crash", () => {
  test("refused by the backend", async ({ page }) => {
    const errors = watchErrors(page);
    await serve(page, { state: "in", minute: "63'", series: {
      available: false, code: "no_fixture",
      reason: "this match is not on the live plane, so no minute-by-minute read was recorded for it" } });
    await page.goto(`/trivela/mls/${EVENT}`);
    await expect(page.getByTestId("mvm-absent")).toContainText(
      "No minute-by-minute read for this match.");
    await expect(page.getByTestId("mvm-absent")).toContainText("not on the live plane");
    expect(errors).toEqual([]);
  });

  // 2026-12-22: a tab open through a backend restart kept "not running" for good
  for (const [code, again] of [["plane_dark", true], ["no_live_plane", false]] as const) {
    test(`a refusal with ${code} is ${again ? "asked again" : "final"}`, async ({ page }) => {
      let asked = 0;
      await page.clock.install();
      await serve(page, { state: "in", minute: "63'", series: (r: Route) => {
        asked += 1;
        return r.fulfill({ json: { available: false, code, reason: "WHY" } });
      } });
      await page.goto(`/trivela/mls/${EVENT}`);
      await expect(page.getByTestId("mvm-absent")).toContainText("WHY");
      expect(asked).toBe(1);
      await page.clock.runFor(31_000);
      await expect.poll(() => asked).toBe(again ? 2 : 1);
    });
  }

  test("a live match whose tape is empty", async ({ page }) => {
    const s = { ...liveSeries({ last: 10, tapeAgeS: 5 }), minutes: [] };
    await serve(page, { state: "in", minute: "63'", series: s });
    await page.goto(`/trivela/mls/${EVENT}`);
    await expect(page.getByTestId("mvm")).toHaveAttribute("data-state", "empty");
    await expect(page.getByTestId("mvm-absent")).toContainText("No readings were recorded");
  });

  test("a failed read is named, not empty", async ({ page }) => {
    await serve(page, { state: "in", minute: "63'", series: (r: Route) =>
      r.fulfill({ status: 503, json: { detail: "busy" } }) });
    await page.goto(`/trivela/mls/${EVENT}`);
    await expect(page.getByTestId("mvm")).toHaveAttribute("data-state", "failed");
    await expect(page.getByTestId("mvm-absent")).toContainText("The read failed");
  });

  test("a malformed series costs this section only", async ({ page }) => {
    await serve(page, { state: "in", minute: "63'", series: {
      ...liveSeries({ last: 10, tapeAgeS: 5 }), events: "not a list" } });
    await page.goto(`/trivela/mls/${EVENT}`);
    await expect(page.getByTestId("mvm")).toHaveAttribute("data-state", "crashed");
    await expect(page.getByTestId("mvm-absent")).toContainText(
      "No minute-by-minute read for this match.");
    // the rest of the hub still drew
    await expect(page.getByText("Harbour (illustrative)").first()).toBeVisible();
  });
});
