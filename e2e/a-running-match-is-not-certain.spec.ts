import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { notYetCertain } from "../src/lib/runningCertainty";

// A MATCH STILL BEING PLAYED IS NEVER 100% (src/lib/runningCertainty.ts).
//
// The model's number is under 100 until the final whistle, and rounding
// must not finish the match for it. Here: the rule itself, and the hub
// chart's row, running, finished and before kickoff. The live card, the
// suggestion card and the watched strip hold the same rule in their own
// specs, on their own recorded fixtures.
//
// A KALSHI PRICE IS NEVER REWRITTEN: every payload below carries a market
// at 100.0 beside the model, and it is drawn as it was sent.

const EVENT = "401999123";

test("the rule: only a number that would print 100, only while it runs", () => {
  expect(notYetCertain(99.4, 0, true)).toBeNull();
  expect(notYetCertain(99.5, 0, true)).toBe(">99");
  expect(notYetCertain(99.9, 0, true)).toBe(">99");
  expect(notYetCertain(100, 0, true)).toBe(">99");
  expect(notYetCertain(99.9, 1, true)).toBeNull();
  expect(notYetCertain(99.96, 1, true)).toBe(">99.9");
  expect(notYetCertain(100, 1, true)).toBe(">99.9");
  // a finished or a pre-match number keeps its own text
  expect(notYetCertain(100, 0, false)).toBeNull();
  expect(notYetCertain(99.9, 0, false)).toBeNull();
  // and nothing is invented for a number that is not one
  expect(notYetCertain(Number.NaN, 0, true)).toBeNull();
});

/** One tape row at 88', the model and the market both at 100.0. */
function series(state: "in" | "post") {
  const now = Date.now();
  const kick = now - 105 * 60_000;
  const at = new Date(now - 10_000).toISOString();
  const sure = { home: 100.0, draw: 0.0, away: 0.0 };
  return {
    available: true, competition: "mls", event_id: EVENT,
    kickoff_utc: new Date(kick).toISOString(), state,
    label: "shadow · not advice", fee_floor: {}, lock: null,
    pre: { runs: [], market: [] },
    minutes: [{ m: 88, at, tape: true, score: { home: 4, away: 0 },
      model: sure, model_from: 88, market: sure, market_at: at }],
    events: [],
    latest: { captured_at: at, minute: 88, age_seconds: 10 },
    generated_at: new Date(now).toISOString(),
  };
}

/** Before kickoff: one model run and one market step. */
function preSeries() {
  const now = Date.now();
  const kick = now + 6 * 60_000;
  const at = (t: number) => new Date(kick + t * 60_000).toISOString();
  const sure = { home: 100.0, draw: 0.0, away: 0.0 };
  return {
    ...series("in"), kickoff_utc: new Date(kick).toISOString(), state: "pre",
    lock: { t: -10, at: at(-10), model: sure },
    pre: { runs: [{ t: -10, at: at(-10), lock: true, run_type: "t10",
                    model: sure }],
           market: [{ t: -30, at: at(-30), market: sure }] },
    minutes: [], latest: null,
  };
}

async function openHub(page: Page, state: "pre" | "in" | "post") {
  const minute = state === "in" ? "88'" : undefined;
  await page.route(`**/api/mls/match/${EVENT}`, (r) => r.fulfill({ json: {
    match: {
      id: EVENT, state, minute,
      detail: state === "pre" ? "Scheduled" : state === "in" ? minute : "FT",
      date: new Date(Date.now()
        + (state === "pre" ? 6 : -105) * 60_000).toISOString(),
      venue: "Illustrative Ground",
      home: { name: "Harbour (illustrative)", abbrev: "HAR", color: "4f7be8" },
      away: { name: "Redgate (illustrative)", abbrev: "RDG", color: "b65fd6" },
      stats: [], events: [], scouting: { last_five: [], head_to_head: [] },
    },
    book: null, books: [], model: null, lineups: null,
    generated_at: new Date().toISOString(),
  } }));
  await page.route("**/api/card/**", (r) =>
    r.fulfill({ status: 503, json: { detail: "not served in this test" } }));
  await page.route(`**/api/minutes/mls/${EVENT}`, (r) =>
    r.fulfill({ json: state === "pre" ? preSeries() : series(state) }));
  await page.goto(`/trivela/mls/${EVENT}`);
}

for (const [state, mode, model] of [
  ["in", "live", ">99.9"],
  ["post", "post", "100.0"],
  ["pre", "pre", "100.0"],
] as const) {
  test(`hub chart, ${mode}: the model reads ${model}, Kalshi reads 100.0`,
    async ({ page }) => {
      await openHub(page, state);
      await expect(page.getByTestId("mvm-root"))
        .toHaveAttribute("data-mode", mode);
      await expect(page.getByTestId("mvm-model-home")).toHaveText(model);
      await expect(page.getByTestId("mvm-mkt-home")).toHaveText("100.0");
    });
}
