import { OFFLINE_ANSWER } from "../src/lib/backendOffline";
import { expect, test } from "@playwright/test";
import { readsLanded, watchReads } from "./reads-landed";
import fs from "node:fs";
import path from "node:path";

import { BOOKKEEPING_PAYLOAD_FIELDS, REDUNDANT_PAYLOAD_FIELDS,
  UNRENDERED_PAYLOAD_FIELDS } from "../src/components/SuggestionCard";

// The per-fixture SUGGESTION CARD (card-v1). Hermetic: every request is
// a recorded payload (the card is derived from the real
// /api/mls-2026/card/87 response — a settled fixture, so a full REFUSAL
// rendering), no backend involved.
//
// What is pinned here:
//  1. the board's per-fixture view reaches the card panel;
//  2. a REFUSED headline renders its reason text verbatim — refusals
//     are first-class content, never hidden;
//  3. style notes carry the measured non-predictive label, and the λ
//     number carries its display-only label, both verbatim;
//  4. a card fetch failure names its HTTP status — never a blank panel,
//     never invented content;
//  5. the LIVE BROADCAST: while the payload carries
//     layers.inplay_plan.live_now the card shows the minute, the score
//     and all three probabilities, re-fetches itself on the interval,
//     and holds the last good numbers (marked stale) when a refresh
//     fails. A live_now refusal renders the collector's own sentence
//     verbatim with no numbers behind it, and a payload WITHOUT
//     live_now — every pre and post card — renders no live block at
//     all.
//  6. the LIVE STATE readout under that bar: possession, shots, on
//     target, corners, cards, threat and ONE MATCH STATE PER SIDE
//     render what the tape carries — and a stat the tape does NOT
//     carry renders "—", never 0. A real 0 still prints as 0; the two
//     are different facts and this suite pins the difference. A
//     live_now with no state renders the block exactly as before.

const EVENT = "999999";

const MATCH_PAYLOAD = {
  match: {
    id: EVENT, date: "2026-08-19T23:30Z", state: "post",
    detail: "FT", venue: "Test Park",
    home: { name: "Columbus Crew", abbrev: "CLB", score: "0" },
    away: { name: "CF Montréal", abbrev: "MTL", score: "0" },
    stats: [], events: [],
    scouting: { last_five: [], head_to_head: [] },
  },
  book: null, books: [], model: null, lineups: null,
  generated_at: new Date().toISOString(),
};

// --- the ENTRY COST block (backend src/live/card.py _execution) ------
//
// What entering costs by each of the two routes: crossing the spread as
// a taker, or resting at the bid as a maker at a QUARTER of the fee.
// Recorded verbatim from the backend — every string here is the one
// src/live/execution_view.py emits, not a paraphrase, because these are
// the sentences the render is asserted to carry.
//
// Three legs on purpose, one per render path this file has to cover:
//   home  fully priced — both routes and the difference;
//   draw  a ONE-SIDED book. No bid, so the resting route and the
//         comparison refuse while crossing stays priced;
//   away  a spread too wide for the bid to be the same trade, which
//         refuses the comparison rather than reporting a "saving" that
//         is almost entirely spread.
const EXECUTION = {
  "clip_contracts": 100,
  "clip_basis": "EVERY FIGURE BELOW IS FOR THIS CLIP AND NO OTHER. Kalshi rounds the fee UP once per ORDER, so cost per contract is a function of order size and a saving quoted without a size is not a number. The clip is config.EXECUTION_VIEW_CLIP_CONTRACTS, defaulting to the paper policy's own target_contracts so a cost read here and a cost read off the paper ledger are the same clip. It is a reference size for arithmetic — not a suggested stake, and nothing on this card sizes anything.",
  "scope": "WHAT ENTERING COSTS, not whether to enter. Two routes into the same position priced side by side at a stated clip: crossing the spread as a taker, and resting at the bid as a maker at a QUARTER OF THE RATE — of the RATE, and never of the fee. The rate multiplies p·(1−p) and the two routes are quoted at two different prices, so a maker resting nearer the middle of the book can pay MORE in fee than a taker crossing nearer $1: it happens on seven books of the legal cent grid this project trades, and where it does the figures below report it as a NEGATIVE fee difference rather than hiding it. Every fee here is computed per leg from the price actually quoted; none is inferred from the ratio between the two rates. Nothing here places an order, sizes one, or recommends one — this repo has no order path — and the arithmetic is emitted with the two conditions that qualify it attached, never on its own.",
  "book_basis": "BOTH SIDES OFF ONE QUOTE ROW. The execution figures read the ask AND the bid from the SAME newest MarketQuote per leg (the `_quote_book` projection of the same approved regular_time mapping the ask column above is derived from), preferring the provider's exact dollar string over the derived integer cents (V9 eval F7, position.py's reader reused). One capture, one clock, two sides — a spread assembled from two different captures is not a spread, and a saving computed from one would be an artefact of the gap between them. Sub-penny prices therefore make these figures differ in the third decimal from the whole-cent asks above; that is the cent column rounding, not two books.",
  "fill_risk": "A RESTING ORDER IS NOT A CHEAPER POSITION UNTIL IT FILLS. The difference here is between two prices you might pay, and it becomes real only if the bid you joined gets hit. If it is not hit you hold nothing — not a cheaper position, no position — and the move you were pricing can happen without you, which costs nothing in fees and can cost the entire trade. A resting bid also fills preferentially when someone is willing to sell it to you, so the fills you get are not a random sample of the fills you wanted. None of that is measured here: this feed carries no fill data, so the probability of filling is not in any number on this block and cannot be read off it.",
  "not_an_edge": "PAYING LESS TO ENTER IS NOT INFORMATION ABOUT THE OUTCOME. This block compares the cost of two routes into the SAME position. It moves no probability, it makes no outcome more likely, and a cheaper entry does not make a losing position win. It claims no ledger row: the rest-versus-cross figure this surface exists for is filed in research_archive/TEST-LEDGER.md as an ADJACENT MEASUREMENT, listed there beside the fee constant precisely so nobody mistakes it for one of the edge tests — thirteen of which are dead.",
  "break_even_basis": "The break-even is this route's ALL-IN cost per contract — the model probability at which entering by it is EV-zero. It is CLIP-SPECIFIC because the fee rounds up once per order, so it moves with the size above it. The market block's own `break_even_fee_inclusive` is the size-free per-contract taker number from src/execution.py and will differ in the last digits; the two are not in conflict and neither is the other rounded.",
  "effective_rate_basis": "`effective_rate` is what this clip is CHARGED at the point of trade: the rounded per-order fee divided by C·p·(1−p). It is deliberately NOT called what the clip actually pays. The venue capture this repo cites carries a term this repo does not model — the round-up excess is refunded in the first week of the following month IF that month's cumulative excess exceeds $10 — so a clip small enough to show a large multiple here is also the clip least likely to reach the threshold, and may be charged this rate and refunded none of it. The clause and its condition ride in this block as `maker_rounding_reimbursement`. `rounding_multiple` is the charged rate over the headline rate, and it is 1 exactly when the raw fee already lands on a centicent. It rises as the clip shrinks because the round-up is charged once per ORDER — which is the regime a small bankroll trades in by construction. Quoted as a computed number rather than a remembered one so it can never disagree with the fee beside it.",
  "rounding_granularity": "ROUNDING GRANULARITY IS AN OPEN QUESTION, and its bound runs the OPPOSITE WAY from the figure this repo used to quote. Both fees here round UP once per order to the CENTICENT ($0.0001), this repo's implemented policy (paper.FEE_POLICY, V9.1 eval F3), while the archived venue capture (research_archive/rn1/venue_fee_params.json) states the form as ceil to the next CENT, 100x coarser. MEASURED over the whole cent price grid at one contract: cent rounding costs a MINIMUM of 2.2857x the raw headline fee, and that minimum is AT p=0.50 — p(1-p) peaks there, so it is the cheapest place the round-up can bite, not the dearest — rising steeply toward both extremes to 57.72x at p=0.01 and p=0.99. Against the centicent this repo actually charges, the same sweep runs 2.27x to 50.00x. The text this replaces said 'up to 2.3x on a small clip', which is a MINIMUM stated as a maximum and understates the question by about 22x, and which had no provenance for the purpose: the only 2.33x in research_archive is the KALSHI-taker vs POLYMARKET-taker fee ratio (7/3, at every price), an inter-venue comparison of fee LEVELS unrelated to any round-up. No archived source states a round-up penalty, so none is quoted from memory here and the figures above are recomputed by test. Partly — not wholly — defused by MAKER_ROUNDING_REIMBURSEMENT, which is what the venue says it refunds and on what condition. The effective rate quoted beside every figure here is computed under the CENTICENT, so if the venue rounds to the cent these charges are understated on small clips and correct at size. Unresolved on purpose — settling it by choosing the convenient reading is the error, and the fix is a fill receipt at a small clip, not an argument.",
  "maker_rounding_reimbursement": "THE VENUE SAYS IT GIVES SOME OF THE ROUND-UP BACK, ON A CONDITION A SMALL CLIP MAY NEVER MEET. The archived capture (research_archive/rn1/venue_fee_params.json, field `maker_rounding_reimbursement`) reads, verbatim: 'excess paid via round-up refunded first week of following month IF cumulative excess > $10'. So the excess is charged per order at the point of trade and returned only LATER, MONTHLY, and only once a calendar month's accumulated excess clears TEN DOLLARS. An operator trading small clips is the case that fails the condition: the round-up bites hardest on the smallest orders and those are the orders least likely to accumulate $10 of excess in a month, so the same operator can pay the excess every month and be refunded none of it. NOTHING IN THIS REPO MODELS IT — no figure on any surface is net of a refund, there is no accumulator (FEE_POLICY's `not_modeled` says so), and this constant adds none. It is stated because every rounding figure beside it is a CHARGE and not necessarily a final cost, and because a clause sitting unread in a source this project cites is the failure this project keeps cataloguing. ITS OWN EVIDENCE CLASS: the capture's `_caveat` says the formula text comes from the Feb 5 2026 PDF and that the CURRENT (July 2026) edition could not be downloaded — kalshi.com serves a bot challenge to every automated fetch and to web.archive.org. The rates were corroborated against the live fee page; this prose clause was not, so it is REPORTED as of Feb 2026 and may have changed. That cuts both ways and is stated rather than resolved.",
  "fee_helpers": "src.live.paper.order_fee_dollars (taker) and maker_fee_dollars (maker): Decimal, ceil to the centicent, computed ONCE on the whole order. src/execution.py's fee() is an unrounded float per-contract TAKER helper used by the gates; it is deliberately not used for any money figure here.",
  "routes": {
    "cross": "CROSS — a TAKER order that lifts the ask and fills now, at 0.07·p·(1−p) per contract rounded up once on the order.",
    "rest": "REST — a MAKER order that joins the best bid and waits, at 0.0175·p·(1−p) per contract, a quarter of the taker rate, rounded up once on the order. This prices JOINING the bid. Improving on it costs more per contract and is a different figure, not quoted here."
  },
  "outcomes": {
    "home": {
      "clip_contracts": "100",
      "book": {
        "ask": "0.45",
        "bid": "0.43",
        "spread_cents": "2.00"
      },
      "cross": {
        "price": "0.45",
        "contracts": "100",
        "gross_dollars": "45.0000",
        "fee_dollars": "1.7325",
        "all_in_dollars": "46.7325",
        "all_in_cents": 4673,
        "fee_cents": 173,
        "fee_cents_per_contract": "1.7325",
        "break_even": "0.467325",
        "headline_rate": "0.07",
        "effective_rate": "0.070000",
        "rounding_multiple": "1.0000"
      },
      "rest": {
        "price": "0.43",
        "contracts": "100",
        "gross_dollars": "43.0000",
        "fee_dollars": "0.4290",
        "all_in_dollars": "43.4290",
        "all_in_cents": 4343,
        "fee_cents": 43,
        "fee_cents_per_contract": "0.4290",
        "break_even": "0.434290",
        "headline_rate": "0.0175",
        "effective_rate": "0.017503",
        "rounding_multiple": "1.0002"
      },
      "difference": {
        "direction": "CROSSING COSTS MORE",
        "dollars": "3.3035",
        "cents": 330,
        "per_contract_dollars": "0.033035",
        "per_contract_cents": "3.3035",
        "of_which_fee_dollars": "1.3035",
        "of_which_spread_dollars": "2.0000",
        "says": "At 100 contracts, crossing at $0.45 costs $46.7325 all-in and resting at $0.43 costs $43.4290 all-in, a difference of $3.3035 ($1.3035 of it fee, $2.0000 of it spread) — IF the resting order fills, which is the whole condition and is not a number on this block."
      }
    },
    "draw": {
      "clip_contracts": "100",
      "book": {
        "ask": "0.30",
        "bid": null,
        "spread_cents": null
      },
      "cross": {
        "price": "0.30",
        "contracts": "100",
        "gross_dollars": "30.0000",
        "fee_dollars": "1.4700",
        "all_in_dollars": "31.4700",
        "all_in_cents": 3147,
        "fee_cents": 147,
        "fee_cents_per_contract": "1.4700",
        "break_even": "0.314700",
        "headline_rate": "0.07",
        "effective_rate": "0.070000",
        "rounding_multiple": "1.0000"
      },
      "rest": {
        "refused": "NO BID. The book is one-sided: an ask of $0.30 and nothing resting on the buy side to join. There is no resting price to quote, so what resting would cost is unknown rather than cheap, and the ask is never substituted for it. Crossing is priced above; the comparison is not."
      },
      "difference": {
        "refused": "NO BID. The book is one-sided: an ask of $0.30 and nothing resting on the buy side to join. There is no resting price to quote, so what resting would cost is unknown rather than cheap, and the ask is never substituted for it. Crossing is priced above; the comparison is not."
      }
    },
    "away": {
      "clip_contracts": "100",
      "book": {
        "ask": "0.60",
        "bid": "0.40",
        "spread_cents": "20.00"
      },
      "cross": {
        "price": "0.60",
        "contracts": "100",
        "gross_dollars": "60.0000",
        "fee_dollars": "1.6800",
        "all_in_dollars": "61.6800",
        "all_in_cents": 6168,
        "fee_cents": 168,
        "fee_cents_per_contract": "1.6800",
        "break_even": "0.616800",
        "headline_rate": "0.07",
        "effective_rate": "0.070000",
        "rounding_multiple": "1.0000"
      },
      "rest": {
        "refused": "SPREAD 20.00c IS WIDER THAN 8c, so resting at the bid is not the same trade as crossing at the ask. The two prices are far enough apart that a fill at $0.40 happens because the market moved to you, not because you saved a fee — the difference would be mostly spread and would read as a saving. 8c is EXEC_POLICY's max_spread_c, the widest book the paper policy treats as one price; measured median spreads on these series are 1-2c. Named rather than quoted."
      },
      "difference": {
        "refused": "SPREAD 20.00c IS WIDER THAN 8c, so resting at the bid is not the same trade as crossing at the ask. The two prices are far enough apart that a fill at $0.40 happens because the market moved to you, not because you saved a fee — the difference would be mostly spread and would read as a saving. 8c is EXEC_POLICY's max_spread_c, the widest book the paper policy treats as one price; measured median spreads on these series are 1-2c. Named rather than quoted."
      }
    }
  }
};

// Derived from the real GET /api/mls-2026/card/87 (trimmed, structure
// and every load-bearing sentence intact).
const CARD_PAYLOAD = {
  generated_at: "2026-08-21T01:19:15.837047+00:00",
  content_hash:
    "579542986a681a479d9fab35a95d3da9dccf43e45d7e2ee1f3049267281a036f",
  emission: "duplicate (already journaled)",
  prediction_run_id: "ce8944f6-f587-49a1-bd17-552eb1b02713",
  card: {
    card_version: "card-v1",
    competition: "mls-2026",
    fixture_id: 87,
    headline: {
      value: "REFUSED",
      reason: "edge -0.5288 on home_win below the fee floor +0.03 "
        + "(paper exec policy) — priced, and not worth the fee",
    },
    layers: {
      identity: {
        home: "Columbus Crew", away: "CF Montréal",
        kickoff_utc: "2026-08-19T23:30:00+00:00", venue: "Test Park",
        venue_class: "UNAVAILABLE (venue-class read not built on the "
          + "live plane yet — on the pre-pick reading list)",
        status: "post", espn_event_id: EVENT,
      },
      market: {
        source: "latest stored GAME-family ask book "
          + "(live_watch._game_books)",
        asks: { away: 1.0, home: 1.0, draw: 1.0 },
        devig: { away: 0.3333, home: 0.3333, draw: 0.3333 },
        break_even_fee_inclusive: { away: 1.0, home: 1.0, draw: 1.0 },
        fee_basis: "taker 0.07·p·(1−p) per contract (src/execution) "
          + "for the break-evens above; the maker rate is a QUARTER of "
          + "it, 0.0175·p·(1−p), and both round UP PER ORDER "
          + "(paper.MAKER_FEE_RATE, archived capture). What each route "
          + "costs at a stated clip is priced in `execution` below, "
          + "with the effective rate each actually pays",
        execution: EXECUTION,
      },
      pick: {
        model_outcomes: { home_win: 0.4712, draw: 0.2558,
          away_win: 0.273 },
        run_id: "ce8944f6-f587-49a1-bd17-552eb1b02713",
        run_type: "t10", canonical_t10_lock: true,
        captured_at: "2026-08-19T23:19:59.124578+00:00",
        lead: { outcome: "home_win", p: 0.4712 },
        gate: {
          ask: 1.0, all_in_cost: 1.0, edge_fee_inclusive: -0.5288,
          fee_floor: 0.03, verdict: "REFUSED",
          reason: "edge -0.5288 on home_win below the fee floor +0.03 "
            + "(paper exec policy) — priced, and not worth the fee",
        },
      },
      ftts: {
        backtest: "λ-ratio proxy LOSES to the constant even-cell "
          + "baseline (ftts-backtest-v1) — base rates are the standing "
          + "pick, λ is display-only",
        band: "even_lt75",
        band_basis: "de-vigged favourite 0.333 < 0.6 — price-native "
          + "even, the artifact's |elo_diff|<75 cell",
        base_rates: { n: 6226, home_first_pct: 47.4,
          away_first_pct: 44.8, no_goal_pct: 7.8 },
        standing_pick: "home_first",
        lambda_ratio: {
          p_home_first_lambda: 0.5977,
          basis: "simulator expected goals frozen on the run "
            + "(λh/(λh+λa), the backtest's proxy shape)",
          label: "unproven vs constant baseline (ftts-backtest-v1) — "
            + "display only, nothing prices off this number",
        },
      },
      splits: {
        source: "team-splits-v1 (window: last two seasons; raw "
          + "percentages with n and Wilson bands, no shrinkage)",
        home: {
          team: "Columbus Crew", n_total: 55,
          conditions: {
            home: { n: 27, w: 14, d: 7, l: 6, w_pct: 51.9, d_pct: 25.9,
              l_pct: 22.2, wdl: "52/26/22", wilson95_w: [34.0, 69.3],
              wilson95_d: [13.2, 44.7], wilson95_l: [10.6, 40.8] },
            away: { n: 28, w: 6, d: 10, l: 12, w_pct: 21.4, d_pct: 35.7,
              l_pct: 42.9, wdl: "21/36/43", wilson95_w: [10.2, 39.5],
              wilson95_d: [20.7, 54.2], wilson95_l: [26.5, 60.9] },
            favourite: { n: 44, w: 19, d: 13, l: 12, w_pct: 43.2,
              d_pct: 29.5, l_pct: 27.3, wdl: "43/30/27",
              wilson95_w: [29.7, 57.8], wilson95_d: [18.2, 44.2],
              wilson95_l: [16.3, 41.8] },
            underdog: { n: 11, w: 1, d: 4, l: 6, w_pct: 9.1,
              d_pct: 36.4, l_pct: 54.5, wdl: "9/36/55",
              wilson95_w: [1.6, 37.7], wilson95_d: [15.2, 64.6],
              wilson95_l: [28.0, 78.7] },
          },
          unrated: { n: 0, note: "fixtures with no corpus Elo row; in "
            + "home/away above, absent from fav/dog" },
        },
        away: {
          refused: "no splits row under 'CF Montréal' in team-splits-v1 "
            + "— identity mismatch or outside the two-season window, "
            + "and this card never fuzzy-matches a club name "
            + "(AGENTS.md §6)",
        },
      },
      precedents: {
        band: "0-75",
        band_basis: "price-native gap band from the de-vigged book "
          + "(fav 0.333; even<0.6, fav<0.65, heavy>=0.65)",
        cells: [
          { role: "scoreless_fav_decay_70",
            refused: "not a heavy favourite (de-vigged fav 0.333 < "
              + "0.65) — the decay grid is measured only at gap>=150" },
          { role: "comeback_dog_opener", grid: "comeback_by_strength",
            variant: "clean_11v11",
            source_cell: "comeback_by_strength/bands/0-75/dog_opener",
            n: 1199,
            equalized: { p: 57.5, n: 1199, wilson_low: 54.7,
              wilson_high: 60.3 },
            overturned: { p: 20.6, n: 1199, wilson_low: 18.4,
              wilson_high: 23.0 },
            definition: "opener at or before 30': P(equalized "
              + "eventually) and P(overturned at FT), by opener side "
              + "and gap band",
            examples: [
              { home: "FC Dallas", away: "Toronto FC",
                date: "2026-02-22", score: "3-2", source: "mls-2026" },
              { home: "Austin", away: "Minnesota United FC",
                date: "2026-02-22", score: "2-2", source: "mls-2026" },
            ] },
          { role: "late_opener", grid: "late_opener",
            variant: "clean_11v11", source_cell: "late_opener/0-75",
            n: 339,
            wdl: { fav_win: 81.4, draw: 16.8, dog_win: 1.8 },
            wilson_low: { fav_win: 76.9, draw: 13.2, dog_win: 0.8 },
            wilson_high: { fav_win: 85.2, draw: 21.2, dog_win: 3.8 },
            definition: "no goal before 61' and the favourite scores "
              + "first: W/D/L at FT by gap band",
            examples: [
              { home: "FC Cincinnati", away: "Atlanta United FC",
                date: "2026-02-21", score: "2-0", source: "mls-2026" },
            ] },
        ],
      },
      style_notes: {
        label: "context — measured non-predictive to date (styles-v1 "
          + "predictive_status: unproven-display-only)",
        axes: ["opening_intensity", "first_leader_rate", "chase",
          "front_runner_kill", "late_game", "overturn"],
        home: {
          team: "Columbus Crew", matches: 55,
          axes: {
            chase: { league_mean: 0.4235849056603774, n: 39,
              raw: 0.5384615384615384, reason: null, refused: false,
              shrunk: 0.5279433359246782 },
            first_leader_rate: { league_mean: 0.4703337453646477, n: 55,
              raw: 0.5272727272727272, reason: null, refused: false,
              shrunk: 0.5216721716752112 },
          },
        },
        away: {
          refused: "no style row under 'CF Montréal' in styles-v1 — "
            + "identity mismatch, never fuzzy-matched",
        },
      },
      inplay_plan: {
        danger_windows: {
          equalizer_hazard_peak: {
            bin: "75-90", p: 22.0, n: 4764, wilson_low: 20.8,
            wilson_high: 23.2,
            meaning: "P(a one-goal lead is equalized within 15') peaks "
              + "at 22.0% in the 75-90' window — leads never get safer "
              + "per-minute",
          },
          late_opener: { role: "late_opener_danger", grid: "late_opener",
            variant: "clean_11v11", source_cell: "late_opener/0-75",
            n: 339, wdl: { fav_win: 81.4, draw: 16.8, dog_win: 1.8 },
            wilson_low: { fav_win: 76.9, draw: 13.2, dog_win: 0.8 },
            wilson_high: { fav_win: 85.2, draw: 21.2, dog_win: 3.8 },
            definition: "no goal before 61' and the favourite scores "
              + "first: W/D/L at FT by gap band",
            examples: [] },
        },
        red_card_rule: "a red card VOIDS every grid number on this card "
          + "from first sighting — all priors were measured on 11-v-11 "
          + "play (clean_11v11), and the runtime gate refuses from the "
          + "first dismissal (src/live/patterns.py)",
        cash_out_ladder:
          "NOT BUILT, AND NOT COMING — this stage will not recommend a cash-out (docs/HOLD-EXIT-DESIGN.md, 'What this stage will not do'), and the one exit rule anyone tried here is recorded SUPPORTED BY TWO SLATES, BOTH OF WHICH WE LOST. NOT ADOPTED (research_archive/cashout_ripeness_2026-08-13.md). No exit policy is quoted anywhere on this card. The operator payload's fraction ladder prices what the book pays for a quarter, a half, three quarters and the whole, and recommends none of them",
      },
      evidence: {
        artifacts: {
          grids: { artifact: "inplay-lookup-grids", version: "grids-v1",
            built: "2026-08-20" },
          team_splits: { artifact: "team-splits", version: "1.0.0",
            built: "2026-08-20" },
          styles: { artifact: "team-temporal-style-profiles",
            version: "styles-v1", built: "2026-08-20T00:00:00+00:00" },
          ftts_backtest: { artifact: "ftts-backtest-v1",
            version: "ftts-backtest-v1",
            built: "2026-08-20T00:00:00+00:00" },
        },
        card_version: "card-v1",
        content_hash_basis: "sha256 over the sorted-key card payload "
          + "(this object included, hash excluded); stored on the "
          + "CardEmission row",
      },
    },
  },
};

// --- the live block (backend src/live/card.py _live_now) -------------
//
// Present ONLY while the fixture is in play. Both shapes below are the
// backend's own: the live triple, and a refusal carrying the
// collector's sentence (here live_watch.NO_LOCK, verbatim).
const LIVE_NOW = {
  minute: "63'",
  captured_at: "2026-08-21T19:53:02.114820+00:00",
  score: "1-0",
  // under the WIN column's key, declared -- `p` is the hazard column's
  // key on this payload and the backend no longer fills it here
  p_win: { home: 0.6412, draw: 0.2411, away: 0.1177 },
  quantity_key: "p_win",
  lambdas: { home: 1.4321, away: 1.0212 },
  basis: "inplay-wire-v1 | anchor: canonical T-10 lock ce8944f6 "
    + "de-vigged 3-way | calibration exact | state minute 63 score 1-0",
};

const LIVE_NOW_LATER = {
  minute: "78'",
  captured_at: "2026-08-21T20:08:04.551190+00:00",
  score: "2-1",
  p_win: { home: 0.5109, draw: 0.2203, away: 0.2688 },
  quantity_key: "p_win",
  lambdas: { home: 1.4321, away: 1.0212 },
  basis: "inplay-wire-v1 | anchor: canonical T-10 lock ce8944f6 "
    + "de-vigged 3-way | calibration exact | state minute 78 score 2-1",
};

const LIVE_REFUSAL = "no canonical T-10 lock with a complete frozen "
  + "3-way book — the engine anchors on the belief the lock froze at "
  + "T-10 and will not invent a kickoff belief after kickoff, so NO "
  + "NUMBER is written";

const LIVE_NOW_REFUSED = {
  minute: "45'", captured_at: "2026-08-21T19:35:11.902341+00:00",
  score: "0-0", refused: LIVE_REFUSAL,
};

// --- the state sub-block (live_now.state) ----------------------------
//
// FULL: every field the backend can attach. Note red.home is null while
// red.away is 1 — one side observed, the other not, on the same row.
//
// THE SAME MISTAKE, TWICE, AND THE THIRD TIME IS `states`.
//
// `tilt_label` sat here as the bare string `"SIEGE"` with a `tilt_note`
// sibling until 2026-08-21 — a shape card.py `_tilt` had no branch to
// return — so this suite was green while every real in-play card threw
// React #31 and blanked. `threat` was the same thing one field over: a
// bare `0.72` until 2026-08-24, while `_live_state` had emitted
// `{tilt, fav, basis}` since the block shipped.
//
// AND `tilt_label` ITSELF IS NOW A SHAPE THE BACKEND CANNOT EMIT.
// Backend `c3044d1` replaced it with `states` on 2026-09-07 — one word
// per SIDE, needing no favourite — and this fixture kept the dead key
// until 2026-09-08, so the suite went on certifying a chip that could
// never draw while the real payload's `states` was being named on
// screen as an unaccounted key. The lesson is the one the two comments
// above already record, so the fixture below is RECORDED OFF THE
// EMITTER: `card.live_states` called on a row carrying exactly the
// possession, shots and score printed beside it, not typed out by hand.
const STATE_CUTS_ARE_CONVENTIONS = "EXPLORATORY — NOT VALIDATED: the "
  + "share>=0.6 / share<=0.4 cut is a DECLARED CONVENTION and not a "
  + "fitted threshold. Nothing was preregistered, no holdout was held "
  + "out, and no measured edge is attached to any of these six words. "
  + "AND THE TWO AXES ARE NOT EQUALLY UNFITTABLE, which is the half a "
  + "reader would otherwise supply wrongly: the CHANCES cut COULD be "
  + "fitted, because M1's panel carries shot volume at four horizons "
  + "and measured it; the BALL cut could NOT, because possession is "
  + "not in that corpus at all (M1's own `possession_not_on_tape` — "
  + "refused rather than tested — and src/live/live_rates.py carries a "
  + "guard that it never reads a possession column). One cut is "
  + "unmeasured; the other is unmeasurable on the evidence this "
  + "project holds. Neither may be read as the measured one. The words "
  + "describe THIS row; they forecast nothing.";

const STATE_MISSING_IS_NEVER_EVEN = "MISSING IS NEVER AN EVEN MATCH. A "
  + "row without possession or without shots for BOTH sides has NO "
  + "state — not CONTEST, which would claim the two sides are level, "
  + "and not a zero share, which would claim one of them has done "
  + "nothing. The tape's own rule (src/live/models.py "
  + "LiveStatSnapshot: missing is never zero), read in the direction a "
  + "label makes it easy to break.";

const SIEGE_NOTE = "this side has the ball AND the chances (ball · "
  + "chances). " + STATE_CUTS_ARE_CONVENTIONS;
const PINNED_NOTE = "neither the ball nor the chances, and this side "
  + "is not ahead (no ball · no chances · behind). "
  + STATE_CUTS_ARE_CONVENTIONS;

/** `card.live_states` on possession 61.4/38.6, shots 14/6, score 1-0 —
 *  the very counts LIVE_STATE prints beside it, so the two words and
 *  the bars above them come off ONE set of numbers (AGENTS.md §3).
 *  Home 0.614 and 0.700 are both at or above the cut: SIEGE. Away is
 *  0.386 and 0.300, both at or below it, and BEHIND — which is the one
 *  cell the score splits, and the reason it reads PINNED and not LOW
 *  BLOCK. Trimmed to the keys this surface reads plus the two the
 *  refusal shape shares; nothing is REWORDED. */
const STATES_SIEGE = {
  home: {
    state: "SIEGE",
    cell: { ball: "has", chances: "has", score: "ahead",
            score_decides: false },
    cell_words: "ball · chances",
    shares: { ball: 0.614, chances: 0.7 },
    note: SIEGE_NOTE,
    conventions: STATE_CUTS_ARE_CONVENTIONS,
  },
  away: {
    state: "PINNED",
    cell: { ball: "against", chances: "against", score: "behind",
            score_decides: true },
    cell_words: "no ball · no chances · behind",
    shares: { ball: 0.386, chances: 0.3 },
    note: PINNED_NOTE,
    conventions: STATE_CUTS_ARE_CONVENTIONS,
  },
  counts: { possession: { home: 61.4, away: 38.6 },
            shots: { home: 14, away: 6 } },
  cut: { has_at_or_above: 0.6, against_at_or_below: 0.4 },
  vocabulary: ["BLUNT", "CONTEST", "COUNTER", "LOW BLOCK", "PINNED",
               "SIEGE"],
  conventions: STATE_CUTS_ARE_CONVENTIONS,
  shows_not_decides: "A STATE IS A DESCRIPTION OF THIS ROW AND "
    + "FORECASTS NOTHING. It shows; it does not decide.",
};

/** The same emitter on the GAPS row — no possession either side, no
 *  away shot count. BOTH names that fired, and the sentence saying a
 *  row without them has NO state rather than an even one. */
const STATES_REFUSED = {
  refused: "no_possession: the tape carries no possession and no shot "
    + "counts for one or both sides, so neither side has a state. "
    + STATE_MISSING_IS_NEVER_EVEN,
  refusal_codes: ["no_possession", "no_shot_evidence"],
  basis: STATE_MISSING_IS_NEVER_EVEN,
};

const THREAT_BASIS = "the favourite's share of shots + on-target + "
  + "corners (src/live/patterns.py threat_tilt — the pattern library's "
  + "own definition, called here rather than restated, so the card and "
  + "the triggers can never disagree). Favourite side is price-native: "
  + "the de-vigged GAME book, same convention as the bands.";

// 0.7568 is not a decorative number: it is (14+5+9) / (14+5+9+6+1+2),
// the favourite's share of the very counts recorded above it. A tilt
// that did not come off the numbers printed beside it would let this
// payload pin a rendering the backend could never produce (AGENTS.md
// §3, and the reason `threat` carries `fav` at all — a share belongs
// to a side).
const LIVE_STATE = {
  possession: { home: 61.4, away: 38.6 },
  shots: { home: 14, away: 6 },
  on_target: { home: 5, away: 1 },
  corners: { home: 9, away: 2 },
  cards: { yellow: { home: 1, away: 3 }, red: { home: null, away: 1 } },
  threat: { tilt: 0.7568, fav: "home", basis: THREAT_BASIS },
  states: STATES_SIEGE,
};

// GAPS: the case the readout exists for. possession is present but
// unknown on both sides; shots knows the home count (which is ZERO —
// a reading, not an absence) and not the away one; on_target is null
// outright; corners knows both, one of them a real 0; threat carries
// the collector's refusal instead of an index; no cards key at all.
//
// The refusal is card.py `_live_state`'s own, VERBATIM for exactly the
// gaps below — shots missing away, on-target missing outright — and it
// ends with the same THREAT_BASIS definition the success shape carries.
// The sentence that stood here before was invented ("no shot-location
// feed on this row"), and the backend has no such branch: nothing on
// this plane refuses for want of shot LOCATIONS, because the tilt is
// computed from counts.
const THREAT_REFUSAL = "the tape omits shots, on-target for one or "
  + "both sides; the tilt needs shots, on-target and corners for both "
  + "and missing is never zero. " + THREAT_BASIS;

const LIVE_STATE_GAPS = {
  possession: { home: null, away: null },
  shots: { home: 0, away: null },
  on_target: null,
  corners: { home: 3, away: 0 },
  threat: { refused: THREAT_REFUSAL },
  states: STATES_REFUSED,
};

function withState(live: Record<string, unknown>, state: unknown) {
  return { ...live, state };
}

function withHeadline(headline: unknown) {
  const c = JSON.parse(JSON.stringify(CARD_PAYLOAD));
  c.card.headline = headline;
  return c;
}

function withLiveNow(live: unknown) {
  const c = JSON.parse(JSON.stringify(CARD_PAYLOAD));
  c.card.layers.inplay_plan.live_now = live;
  return c;
}

// --- the ladder: exposure, the tick age, the position ----------------
//
// Every payload below is the backend's own bytes, taken from
// GET /api/admin/mls-2026/card/1 against a seeded 1-0 lead at 71'
// (trimmed; every load-bearing sentence intact).
//
// EXPOSURE rides on the PUBLIC card — it is a property of the MATCH,
// not of a holding, so a reader with no position still sees it.
// POSITIONS rides BESIDE `card` and only on the operator route, because
// size and position value are staking and the public card takes no
// credential. That split is what these tests pin.

const HONESTY = "A LEAD NEVER GETS SAFER PER MINUTE, AND THERE IS NO "
  + "SAFE WINDOW. grids-v1's equalizer hazard rises from its first "
  + "quotable bin to its 75-90 peak, which is also its maximum — no "
  + "minute of this grid reads as a lead being out of danger, and no "
  + "window in it is risk-free. The artifact's own checks block "
  + "(equalizer_hazard_never_falls) records the ONE interior fall, into "
  + "60-75, and publishes it rather than shipping the claim silently. "
  + "The figure beside this sentence is P(the lead survives the window) "
  + "with its Wilson band and its n — a measured frequency with an "
  + "interval on it, never a reassurance.";

const NOT_A_PLAN = "A MEASURED FREQUENCY, NOT A PLAN. grids-v1 counted "
  + "how often a one-goal lead standing at the start of this minute bin "
  + "had been equalized by the end of it, across the states corpus. It "
  + "describes what happened in those matches; it prescribes nothing, "
  + "prices nothing, and names no moment to do anything.";

const FT_REFUSAL = "comeback_by_strength conditions on an opener at or "
  + "before 30' and this state cannot establish one: the score is 1-0 "
  + "at 71'. The cell is not quoted rather than quoted against a "
  + "conditioning state that may not hold.";

const EXPOSURE = {
  applies: true, subject: "match", minute: 71, score: "1-0",
  lead_held_by: "home",
  next_15: {
    grid: "equalizer_hazard", variant: "clean_11v11",
    source_cell: "equalizer_hazard/60-75",
    n: 4992, p: 17.7, wilson_low: 16.7, wilson_high: 18.8,
    definition: "P(equalize within the next 15' | one-goal lead at the "
      + "bin's START minute); window (m, m+15] in recorded minutes",
  },
  survives: {
    p: 82.3, wilson_low: 81.2, wilson_high: 83.3, units: "percent",
    meaning: "P(the lead is still a lead at the end of this measured "
      + "15-minute window) — the complement of the equalizer cell "
      + "beside it, band reflected",
  },
  cell_window: {
    bin: "60-75", start_minute: 60, end_minute: 75, read_at_minute: 71,
    offset_from_cell_start: 11,
    note: "grids-v1 measures the lead AT THE BIN'S START minute (60') "
      + "over the window (60, 75] in recorded minutes. This read is "
      + "taken at 71', so the cell is the nearest measured conditioning "
      + "state and not a per-minute hazard; the 11-minute offset is "
      + "stated rather than interpolated away.",
  },
  to_full_time: { refused: FT_REFUSAL },
  band_note: "the 15-minute cell above is BAND-FREE: grids-v1's "
    + "equalizer_hazard pools every one-goal lead regardless of the "
    + "sides' strength, so no gap band enters it and none is invented "
    + "for it.",
  variant: "clean_11v11",
  honesty: HONESTY, not_a_plan: NOT_A_PLAN,
};

const RED_CARD_EXPOSURE_REFUSAL = "a dismissal has been seen — every "
  + "grid-derived number on this match refuses. A red card VOIDS every "
  + "grid-derived number from first sighting: the priors were measured "
  + "on eleven-a-side play (clean_11v11) and no ten-man adjustment has "
  + "been measured (grids-v1 red_card_rule, src/live/patterns.py).";

const EXPOSURE_RED_CARD = {
  applies: false, subject: "match",
  refused: RED_CARD_EXPOSURE_REFUSAL,
  honesty: HONESTY, not_a_plan: NOT_A_PLAN,
};

const LIVE_TICK = {
  captured_at: "2026-08-21T19:53:02.114820+00:00",
  age_seconds: 47.0, interval_seconds: 120,
  basis: "HOW OLD THE ARITHMETIC IS. Every live number on this card "
    + "was computed by the collector at the tick that wrote the state "
    + "row.",
};

const LATE_TICK_NOTE = "this state is 402s old against a 120s collector "
  + "interval — at least one tick has not landed, and every live number "
  + "on this card is that old";

const LIVE_TICK_LATE = { ...LIVE_TICK, age_seconds: 402.0,
                         note: LATE_TICK_NOTE };

const NOT_A_SIGNAL = "NO VALIDATED EDGE. This module prices a position "
  + "that is already on: it is fair value against a price, not a "
  + "signal, and no in-play entry edge has been measured on this "
  + "platform. Nothing in this payload is a recommendation and nothing "
  + "in it is an instruction.";

const ENTRY_IS_SUNK = "The entry price is carried for the record and is "
  + "NOT an input to the comparison. Settlement pays $1.00 a contract "
  + "and the exit pays the bid, whatever was paid to get on.";

const HELD_DEFINITION = "HELD means: a journal entry on this fixture "
  + "that resolved to `taken`, names one of the three GAME legs, is the "
  + "head of its correction chain, carries no settlement, and has not "
  + "been closed early.";

const HOLD_VS_EXIT_SAYS = "the live bid pays 5.5c per contract LESS "
  + "than holding is worth at the current read (220.9c across the "
  + "40-contract position)";

function heldPosition(over: Record<string, unknown> = {}) {
  return {
    journal_entry: {
      bet_id: 1, market_ticker: "KXMLSGAME-x-H",
      outcome_key: "home_win", stated_price_dollars: "0.62",
      stated_size: "40", price_basis: "observed_quote",
      executions: { rows: 0, note: "no execution row on this entry" },
    },
    position: {
      outcome_key: "home_win", side: "home", size: "40",
      entry_price: 0.62, entry_cost_dollars: "24.80",
      entry_note: ENTRY_IS_SUNK,
    },
    fair_now: { p: 0.72, source: "live_stat_snapshot#1.p_home" },
    value_now_cents: 2659.07,
    value_at_settlement_cents: 2880.0,
    hold_vs_exit: {
      difference_cents: -220.93,
      difference_cents_per_contract: -5.5232,
      direction: "LESS", says: HOLD_VS_EXIT_SAYS,
      certainty_vs_mean: "This compares a CERTAIN amount against a "
        + "MEAN. The exit figure is what the book pays now; the "
        + "settlement figure is an expected value at the current read.",
      not_a_recommendation: "Which way the arithmetic points is not "
        + "what to do. This states the difference between two figures; "
        + "the operator decides what to do about it.",
    },
    no_bid: null, thin_bid: null, stale_quote: null,
    exposure: EXPOSURE,
    red_card_void: { void: false, witness: null },
    policy: { not_a_signal: NOT_A_SIGNAL },
    ...over,
  };
}

const NO_BID_FINDING = "NO BID. The book is one-sided: an ask of $0.71 "
  + "and nothing resting on the buy side. This position CANNOT BE "
  + "EXITED at any price at this tick — that is the finding, not a "
  + "missing number, and the ask is never substituted for it "
  + "(src/execution.py sell_proceeds).";

const NO_BID_POSITION = heldPosition({
  value_now_cents: null,
  no_bid: { finding: NO_BID_FINDING, ask: 0.71,
    common_case: "A thin or absent bid is THE COMMON CASE in play." },
  hold_vs_exit: { refused: "there is no executable bid, so there is "
    + "nothing to compare holding against. See no_bid." },
});

const RED_CARD_RULE_TEXT = "A red card VOIDS every grid-derived number "
  + "from first sighting: the priors were measured on eleven-a-side "
  + "play (clean_11v11) and no ten-man adjustment has been measured.";

const RED_CARD_POSITION = heldPosition({
  exposure: EXPOSURE_RED_CARD,
  red_card_void: {
    void: true,
    witness: ["the collector's persisted refusal on this row "
      + "(inplay_basis names a dismissal)"],
    rule: RED_CARD_RULE_TEXT,
    survives: "the price arithmetic (bid, fee, exit value) is "
      + "unaffected and is still computed; every grid-derived number "
      + "refuses",
  },
});

function positionsBlock(held: unknown[], over: Record<string, unknown> = {}) {
  return { held, definition: HELD_DEFINITION,
           competition_scope: "mls-2026", ...over };
}

/** A live card: live_now + the PUBLIC exposure block + the tick age,
 *  plus the operator-only `positions` sibling when one is supplied.
 *  `exposure: null` drops the block entirely, which is what a card for
 *  a fixture that is not in play looks like. */
function withLadder(opts: {
  live?: unknown; exposure?: unknown; tick?: unknown;
  positions?: unknown;
} = {}) {
  const c = JSON.parse(JSON.stringify(CARD_PAYLOAD));
  c.card.layers.inplay_plan.live_now =
    opts.live ?? withState(LIVE_NOW, LIVE_STATE);
  if (opts.exposure !== null) {
    c.card.layers.inplay_plan.exposure = opts.exposure ?? EXPOSURE;
  }
  c.live_tick = opts.tick ?? LIVE_TICK;
  if (opts.positions !== undefined) c.positions = opts.positions;
  return c;
}

type Pg = import("@playwright/test").Page;

async function serveMatch(page: Pg) {
  await page.route(`**/api/mls/match/${EVENT}`, (r) =>
    r.fulfill({ status: 200, contentType: "application/json",
                body: JSON.stringify(MATCH_PAYLOAD) }));
}

async function serveCard(page: Pg, body: unknown = CARD_PAYLOAD,
                         status = 200) {
  await page.route(`**/api/card/mls-2026/${EVENT}`, (r) =>
    r.fulfill({ status, contentType: "application/json",
                body: JSON.stringify(body) }));
}

async function serveBoard(page: Pg) {
  await page.route("**/api/mls/scoreboard", (r) =>
    r.fulfill({ status: 200, contentType: "application/json",
                body: JSON.stringify({ fixtures: [{
                  id: EVENT, date: "2026-08-19T23:30Z", state: "pre",
                  detail: "Scheduled", venue: "Test Park",
                  home: { name: "Columbus Crew", abbrev: "CLB" },
                  away: { name: "CF Montréal", abbrev: "MTL" },
                }] }) }));
  for (const [path, body] of [
    ["**/api/mls/standings", { conferences: [] }],
    ["**/api/mls/schedule**", { fixtures: [] }],
    ["**/api/mls/markets", { games: [] }],
    ["**/api/mls/odds", { odds: [] }],
  ] as const) {
    await page.route(path, (r) =>
      r.fulfill({ status: 200, contentType: "application/json",
                  body: JSON.stringify(body) }));
  }
}

test.describe("suggestion card (recorded payloads)", () => {
  test("the board's per-fixture view reaches the card panel",
    async ({ page }) => {
      await serveBoard(page);
      await serveMatch(page);
      await serveCard(page);
      await page.goto("/trivela?league=mls");
      await page.getByText("Columbus Crew").first().click();
      await expect(page).toHaveURL(new RegExp(`/trivela/mls/${EVENT}`));
      await expect(page.getByText(/suggestion card/i).first())
        .toBeVisible();
      // headline first and dominant: the word REFUSED is on screen
      await expect(page.getByText("REFUSED").first()).toBeVisible();
    });

  test("a REFUSED headline renders its reason verbatim, and refused "
    + "blocks stay visible", async ({ page }) => {
      await serveMatch(page);
      await serveCard(page);
      await page.goto(`/trivela/mls/${EVENT}`);
      // the one number that orders action — here the word and its reason
      await expect(page.getByText(/below the fee floor \+0\.03/).first())
        .toBeVisible();
      // a refused block renders its words, never disappears
      await expect(
        page.getByText(/no splits row under 'CF Montréal'/).first())
        .toBeVisible();
      await expect(
        page.getByText(/never fuzzy-matched/).first()).toBeVisible();
      // the in-play plan carries the red-card void sentence and the
      // unshipped cash-out ladder as-is
      await expect(
        page.getByText(/a red card VOIDS every grid number/i).first())
        .toBeVisible();
      await expect(page.getByText(/NOT BUILT, AND NOT COMING/).first())
        .toBeVisible();
      // decision safety: shadow framing on the panel, never a bare TAKE
      await expect(page.getByText(/shadow · not advice/i).first())
        .toBeVisible();
      await expect(page.getByText(/^TAKE$/)).toHaveCount(0);
    });

  test("style notes carry the measured non-predictive label and λ its "
    + "display-only label", async ({ page }) => {
      await serveMatch(page);
      await serveCard(page);
      await page.goto(`/trivela/mls/${EVENT}`);
      await expect(
        page.getByText(/measured non-predictive to date/i).first())
        .toBeVisible();
      await expect(
        page.getByText(/display only, nothing prices off this number/i)
          .first()).toBeVisible();
      // base rates are the standing pick — visible with their n
      await expect(page.getByText(/standing pick/i).first())
        .toBeVisible();
    });

  test("a card fetch failure names its HTTP status — never a blank "
    + "panel, never invented content", async ({ page }) => {
      await serveMatch(page);
      await serveCard(page, { error: "card unavailable" }, 503);
      await page.goto(`/trivela/mls/${EVENT}`);
      await expect(page.getByText(/card unavailable/i).first())
        .toBeVisible();
      await expect(page.getByText(/http 503/i).first()).toBeVisible();
      // no invented card content behind the failure
      await expect(page.getByText("REFUSED")).toHaveCount(0);
      await expect(page.getByText(/fee floor/)).toHaveCount(0);
    });

  test("a stopped backend is named on the card, not numbered", async ({ page }) => {
    await serveMatch(page);
    await serveCard(page, OFFLINE_ANSWER, 503);
    await page.goto(`/trivela/mls/${EVENT}`);
    const card = page.locator("#card");
    await expect(card).toContainText("card unavailable — the server is offline right now");
    await expect(card).not.toContainText(/http 503/i);
  });

  test("a failed FIRST read is retried — the card does not stay "
    + "unavailable for the life of the tab", async ({ page }) => {
      // 2026-10-25: the card polled only while `live_now` was on the
      // payload, and a failed first read has no payload — so one 503 on
      // mount left "card unavailable" up until a reload. A pre or post
      // card, once read, is NOT polled again.
      await page.clock.install();
      await serveMatch(page);
      let hit = 0;
      await page.route(`**/api/card/mls-2026/${EVENT}`, (r) => {
        hit += 1;
        return hit === 1
          ? r.fulfill({ status: 503, contentType: "application/json",
                        body: JSON.stringify({ error: "card unavailable" }) })
          : r.fulfill({ status: 200, contentType: "application/json",
                        body: JSON.stringify(CARD_PAYLOAD) });
      });
      await page.goto(`/trivela/mls/${EVENT}`);
      await expect(page.getByText(/http 503/i).first()).toBeVisible();
      await page.clock.fastForward("01:05");
      await expect(page.getByText("REFUSED").first()).toBeVisible();
      await expect(page.getByText(/card unavailable/i)).toHaveCount(0);
      // read once and not live: no further reads
      const after = hit;
      await page.clock.fastForward("03:00");
      await page.clock.fastForward("03:00");
      expect(hit).toBe(after);
    });

  test("a pre-match card whose refresh fails says that it is old",
    async ({ page }) => {
      await page.clock.install({ time: new Date("2026-08-19T23:00:00Z") });
      await serveMatch(page);
      const pre = structuredClone(CARD_PAYLOAD);
      pre.card.layers.identity.status = "pre";
      let hit = 0;
      await page.route(`**/api/card/mls-2026/${EVENT}`, (r) => {
        hit += 1;
        return hit === 2 ? r.fulfill({ status: 500, contentType: "application/json", body: "{}" })
          : r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(pre) });
      });
      await page.goto(`/trivela/mls/${EVENT}`);
      await expect(page.getByText("REFUSED").first()).toBeVisible();
      await expect(page.getByTestId("card-stale")).toHaveCount(0);
      await page.clock.fastForward("31:00");
      await expect(page.getByTestId("card-stale")).toContainText("4:00:");
      await expect(page.getByText("REFUSED").first()).toBeVisible();
      await page.clock.fastForward("01:05");
      await expect.poll(() => hit).toBe(3);
      await expect(page.getByTestId("card-stale")).toHaveCount(0);
    });

  test("a tab opened before kickoff turns into the live card by itself",
    async ({ page }) => {
      // 2026-12-27: a pre-match card was read once and never again
      await watchReads(page);
      await page.clock.install({ time: new Date("2026-08-19T23:00:00Z") });
      await serveMatch(page);
      const pre = structuredClone(CARD_PAYLOAD);
      pre.card.layers.identity.status = "pre";
      let hit = 0;
      await page.route(`**/api/card/mls-2026/${EVENT}`, (r) => {
        hit += 1;
        return r.fulfill({ status: 200, contentType: "application/json",
          body: JSON.stringify(hit < 3 ? pre : withLiveNow(LIVE_NOW)) });
      });
      await page.goto(`/trivela/mls/${EVENT}`);
      await expect(page.getByText("REFUSED").first()).toBeVisible();
      await page.clock.fastForward("15:00");
      expect(hit, "nothing to read before the lock").toBe(1);
      await page.clock.fastForward("08:00");
      await expect.poll(() => hit).toBe(2);
      await readsLanded(page);
      await page.clock.fastForward("01:05");
      await expect(page.getByTestId("live-now")).toContainText("63'");
    });

  test("a card WITH live_now broadcasts the minute, the score and all "
    + "three probabilities, first in the in-play section",
    async ({ page }) => {
      await serveMatch(page);
      await serveCard(page, withLiveNow(LIVE_NOW));
      await page.goto(`/trivela/mls/${EVENT}`);
      const live = page.getByTestId("live-now");
      await expect(live).toBeVisible();
      // the state on the tape
      await expect(live).toContainText("63'");
      await expect(live).toContainText("1-0");
      // all three outcomes, exact, beneath their own bar segment
      await expect(live).toContainText("64.1%");
      await expect(live).toContainText("24.1%");
      await expect(live).toContainText("11.8%");
      // three segments, one per outcome, sized by the probabilities
      const widths = await live.locator("div.rounded-full > div")
        .evaluateAll((els) => els.map(
          (e) => Math.round(parseFloat((e as HTMLElement).style.width)
                            * 100) / 100));
      expect(widths).toEqual([64.12, 24.11, 11.77]);
      // where the number comes from, and when it was captured
      await expect(live).toContainText(/frozen T-10 lock/);
      await expect(live).toContainText("2026-08-21T19:53:02.114820+00:00");
      await expect(live).toContainText(/updated \d{1,2}:\d\d:\d\d [AP]M PT/);
      // decision safety travels with the live numbers
      await expect(live).toContainText(/shadow · not advice/);
      // FIRST in the in-play section — the readout, not a footnote
      expect(await live.evaluate(
        (el) => el.parentElement?.firstElementChild === el)).toBe(true);
    });

  test("live_now never reads 100.0% while the match runs", async ({ page }) => {
    await serveMatch(page);
    await serveCard(page, withLiveNow({ ...LIVE_NOW, minute: "88'",
      score: "4-0", p_win: { home: 0.99985, draw: 0.0001, away: 0.00005 } }));
    await page.goto(`/trivela/mls/${EVENT}`);
    const live = page.getByTestId("live-now");
    await expect(live).toContainText(">99.9%");
    await expect(live).not.toContainText("100.0%");
  });

  test("a live_now refusal renders the collector's words verbatim, with "
    + "no numbers behind it", async ({ page }) => {
      await serveMatch(page);
      await serveCard(page, withLiveNow(LIVE_NOW_REFUSED));
      await page.goto(`/trivela/mls/${EVENT}`);
      const live = page.getByTestId("live-now");
      await expect(live).toBeVisible();
      await expect(live).toContainText(LIVE_REFUSAL);
      // the state it refused at is still shown
      await expect(live).toContainText("45'");
      await expect(live).toContainText("0-0");
      // never a zero bar reading as a real forecast (AGENTS.md §2)
      await expect(live.locator("div.rounded-full > div")).toHaveCount(0);
      expect(await live.innerText()).not.toContain("%");
    });

  test("a card WITHOUT live_now renders no live block at all — pre and "
    + "post cards are untouched", async ({ page }) => {
      await serveMatch(page);
      await serveCard(page);          // the recorded settled-fixture card
      await page.goto(`/trivela/mls/${EVENT}`);
      // the in-play section is there, exactly as it always rendered
      await expect(
        page.getByText(/a red card VOIDS every grid number/i).first())
        .toBeVisible();
      await expect(page.getByTestId("live-now")).toHaveCount(0);
      await expect(page.getByText(/live now/i)).toHaveCount(0);
      await expect(page.getByText(/frozen T-10 lock/i)).toHaveCount(0);
      await expect(page.getByText(/updated \d{1,2}:\d\d:\d\d [AP]M PT/))
        .toHaveCount(0);
    });

  test("live_now.state renders the tape's own counts — possession as a "
    + "share, shots / on target / corners / cards as pairs, and one "
    + "match state per side", async ({ page }) => {
      await serveMatch(page);
      await serveCard(page, withLiveNow(withState(LIVE_NOW, LIVE_STATE)));
      await page.goto(`/trivela/mls/${EVENT}`);
      const live = page.getByTestId("live-now");
      const st = page.getByTestId("live-state");
      await expect(st).toBeVisible();
      // observation, said in words — this is not model output
      await expect(st).toContainText(/observed, not modelled/);

      // possession: the two shares, and a bar drawn from the SAME pair
      const poss = page.getByTestId("live-stat-possession");
      await expect(poss.locator("span.text-accent")).toHaveText("61.4%");
      await expect(poss.locator("span.text-sky-400")).toHaveText("38.6%");
      const posWidths = await page.getByTestId("possession-bar")
        .locator("div").evaluateAll((els) => els.map(
          (e) => Math.round(parseFloat((e as HTMLElement).style.width)
                            * 10) / 10));
      expect(posWidths).toEqual([61.4, 38.6]);

      // the count pairs, home in the accent and away in the sky — the
      // same two colours the probability bar gives the same two teams
      for (const [id, h, a] of [
        ["shots", "14", "6"], ["on-target", "5", "1"],
        ["corners", "9", "2"], ["yellow", "1", "3"],
      ] as const) {
        const row = page.getByTestId(`live-stat-${id}`);
        await expect(row.locator("span.text-accent")).toHaveText(h);
        await expect(row.locator("span.text-sky-400")).toHaveText(a);
      }
      // one side observed, the other not, on the SAME row
      const red = page.getByTestId("live-stat-red");
      await expect(red.locator("span.text-accent")).toHaveText("\u2014");
      await expect(red.locator("span.text-sky-400")).toHaveText("1");

      await expect(page.getByTestId("live-stat-threat"))
        .toContainText("0.76");

      // ONE WORD PER SIDE, both of them, and the cell that fired each.
      // The pair is the point: the label this replaced was computed on
      // the FAVOURITE alone, so an opponent holding the chances got
      // "neither side is tilting" — a sentence about a match that was
      // not on the row.
      const states = page.getByTestId("live-states");
      await expect(states).toHaveAttribute("data-home", "SIEGE");
      await expect(states).toHaveAttribute("data-away", "PINNED");
      await expect(states.getByTestId("live-states-home"))
        .toHaveText("SIEGE");
      await expect(states.getByTestId("live-states-away"))
        .toHaveText("PINNED");
      // the sub-line is the backend's own `cell_words`, which is what
      // lets a reader check the word against the bars above it without
      // taking this block's arithmetic on trust
      await expect(states).toContainText("ball · chances");
      await expect(states).toContainText("no ball · no chances · behind");
      // and the note that says the cut is a DECLARED CONVENTION travels
      // with the word rather than being left behind by it
      expect(await states.getByTestId("live-states-home")
        .getAttribute("title")).toBe(SIEGE_NOTE);

      // and the block above it is untouched: minute, score, the triple
      await expect(live).toContainText("63'");
      await expect(live).toContainText("64.1%");
      await expect(page.getByTestId("live-prob-bar").locator("div"))
        .toHaveCount(3);
    });

  // THE EM-DASH BUG, pinned. A computed threat reached the card as
  // `{tilt, fav, basis}` and the component asked whether it was a
  // number, so it printed — beside a confident SIEGE word on every
  // real in-play fixture. The assertion that matters is the PAIRING:
  // the number and the state word on screen together. A dash there is
  // not a cosmetic miss — a readout showing nothing next to a word
  // like SIEGE reads as broken, and a card that reads as broken gets
  // ignored, or gets its word believed on its own.
  test("a computed threat renders as its NUMBER beside the state word, "
    + "with the side it is a share of and the definition reachable",
    async ({ page }) => {
      await serveMatch(page);
      await serveCard(page, withLiveNow(withState(LIVE_NOW, LIVE_STATE)));
      await page.goto(`/trivela/mls/${EVENT}`);

      const threat = page.getByTestId("live-stat-threat");
      await expect(threat).toBeVisible();
      // the number itself, at the precision liveIndex prints an index
      await expect(threat).toContainText("0.76");
      // ...and NOT the dash it used to be. This is the whole bug.
      await expect(threat).not.toContainText("\u2014");
      // no refusal note stands where a real number exists
      await expect(threat.locator("p")).toHaveCount(0);

      // a share belongs to a side, and the side is on screen with it
      await expect(page.getByTestId("threat-fav")).toHaveText("home");

      // the definition is reachable rather than dropped — rendered
      // from the payload, never retyped in the component.
      //
      // CHANGED 2026-09-07, AND SAID OUT LOUD BECAUSE CHANGING A
      // STANDING PIN IS NOT A FREE MOVE. The intent of this line is
      // unchanged and is the same sentence as before: the definition
      // must be reachable. What changed is that "reachable" used to
      // mean a `title` attribute, and a title attribute is not in the
      // accessible tree, does not exist on touch, and never survives a
      // copy of the page — so the definition was reachable by mouse
      // users alone. It is now real text. The assertion moved with the
      // mechanism; it did not weaken, and the two pins below it (no
      // em-dash, no <p> in this subtree) are untouched, which is why
      // the definition renders as a sibling rather than inside.
      await expect(page.getByTestId("threat-basis"))
        .toHaveText(THREAT_BASIS);

      // the pairing: the number and the state word sit in the same
      // readout, which is precisely what read as broken while one was a
      // dash
      const state = page.getByTestId("live-state");
      await expect(state).toContainText("0.76");
      await expect(state.getByTestId("live-states-home"))
        .toHaveText("SIEGE");
    });

  // ...and the other half of the contract: a REFUSED threat still
  // renders the collector's words. `_live_state` emits one shape or the
  // other and never a bare index, so a fix that only handled the object
  // would be half a fix.
  test("a refused threat renders the collector's sentence, not a number "
    + "and not a blank", async ({ page }) => {
      await serveMatch(page);
      await serveCard(page,
        withLiveNow(withState(LIVE_NOW, LIVE_STATE_GAPS)));
      await page.goto(`/trivela/mls/${EVENT}`);

      const threat = page.getByTestId("live-stat-threat");
      await expect(threat).toBeVisible();
      // the row keeps its label, so a reader can see WHICH read
      // declined rather than finding a gap where one used to be
      await expect(threat).toContainText("threat");
      // the refusal verbatim and whole, definition included — that
      // trailing sentence is how a reader knows what was not computed
      await expect(threat).toContainText(THREAT_REFUSAL);
      // no index is stood up beside the words, and no side either: a
      // share that was never computed belongs to nobody
      await expect(threat).not.toContainText("0.7");
      await expect(page.getByTestId("threat-fav")).toHaveCount(0);
    });

  test("a stat the tape does not carry renders \u2014, never 0 — and a "
    + "real 0 still renders 0", async ({ page }) => {
      await serveMatch(page);
      await serveCard(page,
        withLiveNow(withState(LIVE_NOW, LIVE_STATE_GAPS)));
      await page.goto(`/trivela/mls/${EVENT}`);
      await expect(page.getByTestId("live-state")).toBeVisible();

      // possession unknown on both sides: dashes, no invented 50/50,
      // and NO BAR — a share cannot be drawn from numbers that are
      // not there
      const poss = page.getByTestId("live-stat-possession");
      await expect(poss.locator("span.text-accent")).toHaveText("\u2014");
      await expect(poss.locator("span.text-sky-400")).toHaveText("\u2014");
      await expect(poss).not.toContainText("0");
      await expect(page.getByTestId("possession-bar")).toHaveCount(0);

      // the distinction the block exists for, on two rows: shots knows
      // a real ZERO at home and knows NOTHING away...
      const shots = page.getByTestId("live-stat-shots");
      await expect(shots.locator("span.text-accent")).toHaveText("0");
      await expect(shots.locator("span.text-sky-400")).toHaveText("\u2014");
      // ...corners knows both, and its 0 is a reading that stays a 0
      const corners = page.getByTestId("live-stat-corners");
      await expect(corners.locator("span.text-accent")).toHaveText("3");
      await expect(corners.locator("span.text-sky-400")).toHaveText("0");

      // a null pair still says so rather than vanishing
      const ont = page.getByTestId("live-stat-on-target");
      await expect(ont.locator("span.text-accent")).toHaveText("\u2014");
      await expect(ont.locator("span.text-sky-400")).toHaveText("\u2014");

      // threat: the collector's refusal in its own words, no index
      await expect(page.getByTestId("live-stat-threat"))
        .toContainText(THREAT_REFUSAL);

      // absent keys render nothing at all — no phantom rows of zeroes
      await expect(page.getByTestId("live-stat-yellow")).toHaveCount(0);
      await expect(page.getByTestId("live-stat-red")).toHaveCount(0);

      // ...and the state block is PRESENT and REFUSED, which is not the
      // same thing as absent: a row with no possession has NO state,
      // and the two names that fired say which inputs it wanted. A
      // CONTEST here would claim the two sides are level.
      const states = page.getByTestId("live-states");
      await expect(states).toHaveAttribute("data-state", "absent");
      // the LEADING code and the sentence, which is what the emitter
      // puts in `refused`; the full `refusal_codes` list rides on the
      // payload and neither this surface nor the live card draws it.
      await expect(states).toContainText("no_possession");
      await expect(states).toContainText("no shot counts");
      await expect(states).toContainText("MISSING IS NEVER AN EVEN MATCH");
      // and NO word is drawn — not CONTEST, which would claim the two
      // sides are level on a row that carries neither share. (The
      // sentence above names CONTEST to say it is not one; the absence
      // that matters is the WORD, so it is asserted on the word.)
      await expect(page.getByTestId("live-states-home")).toHaveCount(0);
      await expect(page.getByTestId("live-states-away")).toHaveCount(0);
    });

  test("a live_now with NO state renders the block exactly as before — "
    + "no readout, no empty rows", async ({ page }) => {
      await serveMatch(page);
      await serveCard(page, withLiveNow(LIVE_NOW));
      await page.goto(`/trivela/mls/${EVENT}`);
      const live = page.getByTestId("live-now");
      await expect(live).toBeVisible();
      // the block that shipped before the readout existed, intact
      await expect(live).toContainText("63'");
      await expect(live).toContainText("1-0");
      await expect(live).toContainText("64.1%");
      await expect(live).toContainText("24.1%");
      await expect(live).toContainText("11.8%");
      await expect(live).toContainText(/frozen T-10 lock/);
      await expect(page.getByTestId("live-prob-bar").locator("div"))
        .toHaveCount(3);
      // ...and nothing of the state readout in the DOM
      await expect(page.getByTestId("live-state")).toHaveCount(0);
      await expect(page.getByTestId("possession-bar")).toHaveCount(0);
      await expect(page.getByText(/observed, not modelled/))
        .toHaveCount(0);
    });

  test("a REFUSED triple still shows the state the collector saw — the "
    + "refusal is about the number, not about the tape",
    async ({ page }) => {
      await serveMatch(page);
      await serveCard(page,
        withLiveNow(withState(LIVE_NOW_REFUSED, LIVE_STATE)));
      await page.goto(`/trivela/mls/${EVENT}`);
      const live = page.getByTestId("live-now");
      await expect(live).toContainText(LIVE_REFUSAL);
      // no probability bar and no triple behind the refusal
      await expect(page.getByTestId("live-prob-bar")).toHaveCount(0);
      await expect(live).not.toContainText(/frozen T-10 lock/);
      // but the observed counts are still observations
      await expect(page.getByTestId("live-stat-shots"))
        .toContainText("14");
      await expect(page.getByTestId("live-state"))
        .toContainText(/observed, not modelled/);
    });

  test("while live_now is present the card re-fetches itself and "
    + "updates in place; a failed refresh holds the last good numbers "
    + "and marks them stale", async ({ page }) => {
      await page.clock.install();
      await serveMatch(page);
      let hit = 0;
      await page.route(`**/api/card/mls-2026/${EVENT}`, (r) => {
        hit += 1;
        if (hit >= 3) {
          return r.fulfill({ status: 503,
            contentType: "application/json",
            body: JSON.stringify({ error: "card unavailable" }) });
        }
        return r.fulfill({ status: 200,
          contentType: "application/json",
          body: JSON.stringify(withLiveNow(
            hit === 1 ? LIVE_NOW : LIVE_NOW_LATER)) });
      });
      await page.goto(`/trivela/mls/${EVENT}`);
      const live = page.getByTestId("live-now");
      await expect(live).toContainText("63'");
      await expect(live).toContainText("64.1%");

      // one 60s tick later the card has re-fetched and moved on
      await page.clock.fastForward("01:05");
      await expect(live).toContainText("78'");
      await expect(live).toContainText("2-1");
      await expect(live).toContainText("51.1%");

      // the next refresh fails: the numbers stay, marked stale — a live
      // card that blanked would read as "the match stopped"
      await page.clock.fastForward("01:05");
      await expect(live).toContainText(/stale/);
      await expect(live).toContainText("78'");
      await expect(live).toContainText("51.1%");
      await expect(page.getByText(/card unavailable/i)).toHaveCount(0);
    });
});

test.describe("the ladder: exposure, tick age, and the position", () => {
  // Son's product: for a match he holds a position in, a constantly
  // updating read of what the position is worth now, whether the live
  // bid beats holding to settlement, and how exposed the lead is.
  //
  // The four honesty constraints are asserted ON SCREEN here, not only
  // in the payload: no window reads as safe, no string instructs, the
  // fee arithmetic is the backend's exact figure rendered unchanged,
  // and the entry-side is labelled as no validated edge.

  test("a REFUSED state renders its words and the card survives — the "
    + "block is an object, not a word", async ({ page }) => {
      // REGRESSION, found by rendering the backend's real bytes rather
      // than a hand-written stand-in. The key this replaces,
      // `tilt_label`, returned `{label, note}` or `{refused}` and had NO
      // string branch, so a string-typed renderer threw React #31 and
      // the whole card became a client-side exception — on every
      // in-play fixture, while this suite stayed green against a shape
      // nothing emits. `states` refuses the same way and is pinned the
      // same way.
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(String(e)));
      await serveMatch(page);
      await serveCard(page, withLadder({
        live: withState(LIVE_NOW, LIVE_STATE_GAPS) }));
      await page.goto(`/trivela/mls/${EVENT}`);
      // the card is ON SCREEN — this is the assertion that would have
      // caught it
      await expect(page.getByTestId("live-now")).toBeVisible();
      await expect(page.getByTestId("exposure")).toBeVisible();
      expect(errors).toEqual([]);
      // the refusal renders in the emitter's own words, and no word is
      // invented to stand in for a pair that was declined
      await expect(page.getByTestId("live-states"))
        .toContainText("no_possession");
      await expect(page.getByTestId("live-states-home")).toHaveCount(0);
    });

  test("a state that HAS both words renders them with their cells, and "
    + "throws nothing", async ({ page }) => {
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(String(e)));
      await serveMatch(page);
      await serveCard(page, withLadder());
      await page.goto(`/trivela/mls/${EVENT}`);
      await expect(page.getByTestId("live-states-home"))
        .toHaveText("SIEGE");
      await expect(page.getByTestId("live-states-away"))
        .toHaveText("PINNED");
      await expect(page.getByTestId("live-states"))
        .toContainText("no ball · no chances · behind");
      expect(errors).toEqual([]);
    });

  test("the exposure read renders for a fixture with NO position — it "
    + "is a property of the match", async ({ page }) => {
      await serveMatch(page);
      await serveCard(page, withLadder());   // no `positions` key at all
      await page.goto(`/trivela/mls/${EVENT}`);
      const exp = page.getByTestId("exposure");
      await expect(exp).toBeVisible();
      // the state the cell conditions on
      await expect(exp).toContainText("home lead 1-0 at 71'");
      // P(equalized) WITH its band and its denominator
      await expect(page.getByTestId("exposure-equalized"))
        .toContainText("17.7%");
      await expect(page.getByTestId("exposure-equalized"))
        .toContainText("[16.7–18.8]");
      await expect(page.getByTestId("exposure-equalized"))
        .toContainText("n=4992");
      // and P(survives) as the reflected complement, also banded
      await expect(page.getByTestId("exposure-survives"))
        .toContainText("82.3%");
      await expect(page.getByTestId("exposure-survives"))
        .toContainText("[81.2–83.3]");
      // the operator-only block is absent from the DOM entirely
      await expect(page.getByTestId("positions")).toHaveCount(0);
      await expect(page.getByTestId("held-position")).toHaveCount(0);
    });

  test("the NO SAFE WINDOW line renders verbatim beside the numbers",
    async ({ page }) => {
      await serveMatch(page);
      await serveCard(page, withLadder());
      await page.goto(`/trivela/mls/${EVENT}`);
      // verbatim, not paraphrased — this sentence is the constraint
      await expect(page.getByTestId("no-safe-window"))
        .toContainText(HONESTY);
      // and it is styled as a warning, never as a footnote the eye skips
      await expect(page.getByTestId("no-safe-window"))
        .toHaveClass(/text-warn/);
      // the measured-frequency label rides with it
      await expect(page.getByTestId("exposure")).toContainText(NOT_A_PLAN);
    });

  test("nothing on a live card tells the reader a lead is safe",
    async ({ page }) => {
      await serveMatch(page);
      await serveCard(page, withLadder({
        positions: positionsBlock([heldPosition()]) }));
      await page.goto(`/trivela/mls/${EVENT}`);
      // not vacuous: the position IS on screen before the scan runs
      await expect(page.getByTestId("held-position")).toBeVisible();
      const text = (await page.locator("#card").innerText()).toLowerCase();
      for (const claim of ["safe now", "risk-free window", "in the clear",
                           "out of the woods", "the lead is safe",
                           "danger has passed"]) {
        expect(text, claim).not.toContain(claim);
      }
      for (const order of ["cash out now", "sell now", "buy now",
                           "you should", "we recommend", "we advise",
                           "act now", "take profit"]) {
        expect(text, order).not.toContain(order);
      }
    });

  test("the refused to-full-time cell renders its words, never a blank",
    async ({ page }) => {
      await serveMatch(page);
      await serveCard(page, withLadder());
      await page.goto(`/trivela/mls/${EVENT}`);
      await expect(page.getByTestId("exposure")).toContainText(FT_REFUSAL);
      // the band-free fact is stated rather than a band being invented
      await expect(page.getByTestId("exposure"))
        .toContainText(/BAND-FREE/);
    });

  test("a position renders value now, value at settlement, and the "
    + "comparison in the backend's own words", async ({ page }) => {
      await serveMatch(page);
      await serveCard(page, withLadder({
        positions: positionsBlock([heldPosition()]) }));
      await page.goto(`/trivela/mls/${EVENT}`);
      const held = page.getByTestId("held-position");
      await expect(held).toBeVisible();
      // the position itself, named
      await expect(held).toContainText("40 × home");
      await expect(held).toContainText("journal #1");
      // 2659.07c and 2880.0c, rendered as dollars and NOT re-scaled
      await expect(page.getByTestId("value-now")).toContainText("$26.59");
      await expect(page.getByTestId("value-settlement"))
        .toContainText("$28.80");
      // the one comparison, verbatim, with its direction
      await expect(page.getByTestId("hold-vs-exit"))
        .toContainText(HOLD_VS_EXIT_SAYS);
      await expect(page.getByTestId("hold-vs-exit")).toContainText("LESS");
      // and the sentence that says the direction is not an instruction
      await expect(held).toContainText(/the operator decides what to do/);
      // constraint 4: in-play entry is not a validated edge
      await expect(page.getByTestId("not-a-signal"))
        .toContainText("NO VALIDATED EDGE");
      // the entry price is on the record AND labelled as not an input
      await expect(held).toContainText(ENTRY_IS_SUNK);
    });

  test("the exit figure is never painted as an opportunity — MORE and "
    + "LESS get no accent colour", async ({ page }) => {
      await serveMatch(page);
      await serveCard(page, withLadder({
        positions: positionsBlock([heldPosition({
          hold_vs_exit: { direction: "MORE",
            says: "the live bid pays 7.2c per contract MORE than "
              + "holding is worth at the current read",
            not_a_recommendation: "Which way the arithmetic points is "
              + "not what to do." } })]) }));
      await page.goto(`/trivela/mls/${EVENT}`);
      const line = page.getByTestId("hold-vs-exit");
      await expect(line).toContainText("MORE");
      // decision safety: the colour the eye reads as "take this" is
      // withheld from a number that orders no action
      await expect(line).not.toHaveClass(/text-accent/);
    });

  test("NO BID renders the finding verbatim and shows no exit value",
    async ({ page }) => {
      await serveMatch(page);
      await serveCard(page, withLadder({
        positions: positionsBlock([NO_BID_POSITION]) }));
      await page.goto(`/trivela/mls/${EVENT}`);
      await expect(page.getByTestId("no-bid")).toContainText(NO_BID_FINDING);
      // a null value is a DASH, never a zero — 0¢ would read as "this
      // position is worthless", which is a different claim entirely
      await expect(page.getByTestId("value-now")).toContainText("—");
      await expect(page.getByTestId("value-now")).not.toContainText("$0.00");
      // the ask is never substituted for the missing bid
      await expect(page.getByTestId("value-now")).not.toContainText("$0.71");
      // the comparison refuses in its own words rather than vanishing
      await expect(page.getByTestId("held-position"))
        .toContainText(/no executable bid/);
      await expect(page.getByTestId("hold-vs-exit")).toHaveCount(0);
      // holding is still priced — that half is not affected
      await expect(page.getByTestId("value-settlement"))
        .toContainText("$28.80");
    });

  test("a THIN BID prices the clip and names the per-order round-up",
    async ({ page }) => {
      await serveMatch(page);
      await serveCard(page, withLadder({
        positions: positionsBlock([heldPosition({
          thin_bid: {
            finding: "THIN BID: 3 contract(s) resting at the top of the "
              + "book against a position of 40. what is executable AT "
              + "THIS TICK is 3 contract(s) for 199.4c net.",
            top_of_book_size: "3", position_size: "40",
            clip_fee_warning: "the fee is charged per ORDER and rounded "
              + "UP to the centicent, so an exit dripped out in clips "
              + "pays that round-up once per clip",
          } })]) }));
      await page.goto(`/trivela/mls/${EVENT}`);
      const thin = page.getByTestId("thin-bid");
      await expect(thin).toContainText("THIN BID: 3 contract(s)");
      await expect(thin).toContainText(/once per clip/);
    });

  test("a RED CARD voids the grid numbers on screen and leaves the "
    + "price arithmetic standing", async ({ page }) => {
      await serveMatch(page);
      await serveCard(page, withLadder({
        exposure: EXPOSURE_RED_CARD,
        positions: positionsBlock([RED_CARD_POSITION]) }));
      await page.goto(`/trivela/mls/${EVENT}`);
      // the public block refuses in the backend's words...
      await expect(page.getByTestId("exposure"))
        .toContainText(RED_CARD_EXPOSURE_REFUSAL);
      // ...and NO grid figure is left on screen to be misread
      await expect(page.getByTestId("exposure-equalized")).toHaveCount(0);
      await expect(page.getByTestId("exposure-survives")).toHaveCount(0);
      // the honesty line survives the refusal — it is not a garnish on
      // the success case
      await expect(page.getByTestId("no-safe-window"))
        .toContainText(HONESTY);
      // the rule is on the position too, with the half that survives
      await expect(page.getByTestId("red-card-void"))
        .toContainText(RED_CARD_RULE_TEXT);
      await expect(page.getByTestId("red-card-void"))
        .toContainText(/the price arithmetic .* is unaffected/);
      // and the price arithmetic really is still there
      await expect(page.getByTestId("value-now")).toContainText("$26.59");
    });

  test("nothing held renders the backend's named refusal, not an empty "
    + "panel", async ({ page }) => {
      await serveMatch(page);
      await serveCard(page, withLadder({
        positions: positionsBlock([], {
          refused: "no journal entry on fixture 1 is still on. "
            + HELD_DEFINITION }) }));
      await page.goto(`/trivela/mls/${EVENT}`);
      await expect(page.getByTestId("positions"))
        .toContainText("no journal entry on fixture 1 is still on");
      await expect(page.getByTestId("positions"))
        .toContainText("HELD means");
      await expect(page.getByTestId("held-position")).toHaveCount(0);
    });

  test("the tick age says how old the STATE is and advances on its own",
    async ({ page }) => {
      await page.clock.install();
      await serveMatch(page);
      await serveCard(page, withLadder());
      await page.goto(`/trivela/mls/${EVENT}`);
      const age = page.getByTestId("tick-age");
      await expect(age).toContainText("state captured 47s ago");
      // the collector's own interval, quoted — this file picks no cadence
      await expect(age).toContainText("collector interval 120s");
      // ten seconds later it says so, without a re-fetch
      await page.clock.fastForward("00:10");
      await expect(age).toContainText(/state captured 5[67]s ago/);
    });

  test("a card shared between readers counts its age from when the backend "
    + "answered, not from when it arrived", async ({ page }) => {
      await page.clock.install();
      await serveMatch(page);
      const readAt = Date.now() - 4_000;
      await page.clock.pauseAt(readAt + 4_000);
      await page.route("**/api/card/**", (r) => r.fulfill({
        status: 200, contentType: "application/json",
        headers: { "x-read-at": `${readAt};max=5` },
        body: JSON.stringify(withLadder()) }));
      await page.goto(`/trivela/mls/${EVENT}`);
      await expect(page.getByTestId("tick-age")).toContainText("state captured 51s ago");
      const said = new Date(readAt).toLocaleTimeString("en-US", {
        timeZone: "America/Los_Angeles", hour: "numeric", minute: "2-digit",
        second: "2-digit" });
      await expect(page.getByText(`updated ${said} PT`)).toBeVisible();
    });

  test("a state older than the collector interval says a tick was "
    + "missed", async ({ page }) => {
      await serveMatch(page);
      await serveCard(page, withLadder({ tick: LIVE_TICK_LATE }));
      await page.goto(`/trivela/mls/${EVENT}`);
      const age = page.getByTestId("tick-age");
      await expect(age).toContainText("state captured 402s ago");
      await expect(age).toContainText("a tick has not landed");
      await expect(age).toHaveClass(/text-warn/);
    });

  test("a card with no live_tick renders no age claim at all",
    async ({ page }) => {
      await serveMatch(page);
      const c = withLadder();
      delete c.live_tick;
      await serveCard(page, c);
      await page.goto(`/trivela/mls/${EVENT}`);
      await expect(page.getByTestId("tick-age")).toHaveCount(0);
      await expect(page.getByText(/state captured/)).toHaveCount(0);
    });

  test("a pre or post card carries neither block and renders neither",
    async ({ page }) => {
      await serveMatch(page);
      await serveCard(page);      // the recorded settled-fixture card
      await page.goto(`/trivela/mls/${EVENT}`);
      await expect(page.getByTestId("exposure")).toHaveCount(0);
      await expect(page.getByTestId("positions")).toHaveCount(0);
      await expect(page.getByTestId("tick-age")).toHaveCount(0);
      // and the in-play section is otherwise exactly as it was
      await expect(
        page.getByText(/a red card VOIDS every grid number/i).first())
        .toBeVisible();
      await expect(
        page.getByText(/cash-out ladder: NOT BUILT, AND NOT COMING/))
        .toBeVisible();
    });
});

test.describe("the disagreement rail is visible, not just present", () => {
  // The rail exists because a LARGE model-market disagreement measured
  // WORSE (ledger row 8). A warned number painted in the accent colour
  // would read as "take this" — which is the exact inversion the rail
  // is there to prevent, so these tests guard the COLOUR as well as
  // the words.
  test("a warned headline shows its warning and drops the accent",
    async ({ page }) => {
      await serveMatch(page);
      await serveCard(page, withHeadline({
        value: 0.0933,
        warning: "WARNING — a disagreement this large measured WORSE, not better: the read sat above the market on 17 of 18 real-money legs and lost the Brier head-to-head (ledger row 8). Not an invitation.",
        disagreement_tvd: 0.1766,
        ledger_row: 8,
        meaning: "fee-inclusive edge on away_win — non-lead outcome",
      }));
      await page.goto(`/trivela/mls/${EVENT}`);
      const w = page.getByTestId("headline-warning");
      await expect(w).toBeVisible();
      await expect(w).toContainText("measured WORSE");
      await expect(w).toContainText("ledger row 8");
      await expect(w).toContainText("0.177");
      // the number is still shown — hiding it would hide information
      await expect(page.getByText("+0.0933")).toBeVisible();
      // ...but never in the accent colour
      const cls = await page.getByText("+0.0933").getAttribute("class");
      expect(cls).toContain("text-warn");
      expect(cls).not.toContain("text-accent");
    });

  test("an unwarned positive headline keeps the accent and shows no "
    + "warning block", async ({ page }) => {
      await serveMatch(page);
      await serveCard(page, withHeadline({
        value: 0.0412,
        meaning: "fee-inclusive edge on home_win",
      }));
      await page.goto(`/trivela/mls/${EVENT}`);
      await expect(page.getByTestId("headline-warning")).toHaveCount(0);
      const cls = await page.getByText("+0.0412").getAttribute("class");
      expect(cls).toContain("text-accent");
    });
});

/* ---------- the ENTRY COST block ---------- */

// The card has always quoted a fee-inclusive break-even and never said
// what entering COSTS, or that there are two prices for it — on series
// where a maker pays a QUARTER of a taker's fee. What is pinned here:
//
//  1. both costs render per outcome, with the difference and the
//     effective rate each route actually pays;
//  2. the FILL-RISK sentence renders verbatim and is styled as the
//     warning it is — a resting order that does not fill is no
//     position, so a saving read without it is the wrong number;
//  3. the NOT-AN-EDGE sentence renders verbatim — paying less to enter
//     moves no probability and claims no ledger row;
//  4. nothing reads as an instruction. The direction is a comparison
//     between two dollar figures and gets no accent colour, exactly as
//     the position ladder's MORE and LESS do not;
//  5. every refusal renders its own words — a one-sided book, a spread
//     too wide to be one trade, and a settled book that can no longer
//     be entered at all;
//  6. a card payload with NO execution key renders exactly what it
//     rendered before the block existed.

function withExecution(execution: unknown) {
  const c = JSON.parse(JSON.stringify(CARD_PAYLOAD));
  c.card.layers.market.execution = execution;
  return c;
}

test.describe("entry cost: what crossing costs and what resting costs",
  () => {
    test("both routes render per outcome with the difference and the "
      + "effective rate", async ({ page }) => {
        await serveMatch(page);
        await serveCard(page);
        await page.goto(`/trivela/mls/${EVENT}`);

        const home = page.getByTestId("exec-home");
        await expect(home).toBeVisible();
        // crossing at 45c and resting at 43c, all-in, as the backend
        // computed them — this file does no money arithmetic
        await expect(home).toContainText("$46.7325");
        await expect(home).toContainText("$43.4290");
        // the fee each route pays. NOT "a quarter apart": the RATES
        // are a quarter apart at the SAME price, and these two legs
        // are quoted at 45c and 43c, so the fees are whatever the two
        // prices make them — 4.038x here, and on some books the maker
        // fee is the LARGER of the two.
        await expect(home).toContainText("$1.7325");
        await expect(home).toContainText("$0.4290");
        // THE EFFECTIVE RATE EACH ROUTE IS CHARGED AT THIS CLIP.
        // Crossing lands exactly on the headline 0.07; the maker fee
        // at 43c does not land on a centicent, so the round-up makes
        // this clip pay 0.017503 — 1.0002x the headline — and the
        // multiple renders beside it rather than being left implicit.
        // That number is the whole reason the block quotes a computed
        // rate instead of restating the constant.
        await expect(home).toContainText("0.070000");
        await expect(home).toContainText("0.017503");
        await expect(home).toContainText("1.0002× headline");
        // and the break-even each implies
        await expect(home).toContainText("0.467325");
        await expect(home).toContainText("0.434290");

        // the difference, split into its fee half and its spread half
        const diff = page.getByTestId("exec-diff-home");
        await expect(diff).toContainText("CROSSING COSTS MORE");
        await expect(diff).toContainText("$3.3035");
        await expect(diff).toContainText("$1.3035 fee");
        await expect(diff).toContainText("$2.0000 spread");
        await expect(diff).toContainText("3.3035¢/contract");

        // the clip is on screen: a saving quoted without a size is not
        // a number, and this one is quoted at 100 contracts
        await expect(page.getByText(/at 100 contracts/i).first())
          .toBeVisible();
      });

    test("the fill-risk sentence renders verbatim and reads as a "
      + "warning, not a footnote", async ({ page }) => {
        await serveMatch(page);
        await serveCard(page);
        await page.goto(`/trivela/mls/${EVENT}`);
        const fr = page.getByTestId("fill-risk");
        await expect(fr).toBeVisible();
        await expect(fr).toContainText(
          "A RESTING ORDER IS NOT A CHEAPER POSITION UNTIL IT FILLS");
        await expect(fr).toContainText("you hold nothing");
        await expect(fr).toContainText("no fill data");
        // styled as the warning it is, like the no-safe-window line
        expect(await fr.getAttribute("class")).toContain("text-warn");
        // and the saving carries the condition inside its own sentence
        await expect(page.getByTestId("exec-diff-home"))
          .toContainText("IF the resting order fills");
      });

    test("the not-an-edge sentence renders verbatim", async ({ page }) => {
      await serveMatch(page);
      await serveCard(page);
      await page.goto(`/trivela/mls/${EVENT}`);
      const ne = page.getByTestId("not-an-edge");
      await expect(ne).toContainText(
        "PAYING LESS TO ENTER IS NOT INFORMATION ABOUT THE OUTCOME");
      await expect(ne).toContainText("moves no probability");
      await expect(ne).toContainText("claims no ledger row");
    });

    test("the corrected fee claims render, and the refund clause "
      + "renders beside the rounding figure it qualifies",
      async ({ page }) => {
        await serveMatch(page);
        await serveCard(page);
        await page.goto(`/trivela/mls/${EVENT}`);
        const block = page.getByTestId("execution");

        // THE SCOPE STRING. It used to say "a quarter of the fee",
        // which is false wherever b(1-b) > 4a(1-a) — the maker resting
        // at the bid then pays MORE fee than the taker crossing.
        await expect(block).not.toContainText("quarter of the fee");
        await expect(block).toContainText("QUARTER OF THE RATE");
        await expect(block).toContainText("can pay MORE in fee");

        // THE ROUNDING BOUND, in the direction it actually runs: 2.3x
        // was derived at p=0.50, where p(1-p) peaks and the round-up
        // therefore bites LEAST. It is the floor, not the ceiling.
        await expect(block).toContainText("MINIMUM of 2.2857x");
        await expect(block).toContainText("57.72x at p=0.01 and p=0.99");
        await expect(block).toContainText("MINIMUM stated as a maximum");

        // THE CLAUSE THAT WAS IN THE CITED CAPTURE AND IN NO CODE. It
        // renders, and it renders with its condition — the operator
        // reading a worst-case multiple has to see that the excess is
        // a CHARGE which may be refunded above a threshold small clips
        // can miss every month.
        await expect(block).toContainText(
          "excess paid via round-up refunded first week of following "
          + "month IF cumulative excess > $10");
        await expect(block).toContainText(
          "is CHARGED at the point of trade");
        await expect(block).not.toContainText(
          "is what this clip ACTUALLY pays");
      });

    test("nothing in the block reads as an instruction", async ({ page }) => {
      await serveMatch(page);
      await serveCard(page);
      await page.goto(`/trivela/mls/${EVENT}`);
      // the comparison gets no accent colour — MORE and LESS are
      // statements about two dollar figures, never a recommendation
      const cls = await page.getByTestId("exec-diff-home")
        .getAttribute("class");
      expect(cls).not.toContain("text-accent");
      // decision safety still holds over the new block
      await expect(page.getByText(/^TAKE$/)).toHaveCount(0);
      await expect(page.getByText(/shadow · not advice/i).first())
        .toBeVisible();
      const block = await page.getByTestId("execution").innerText();
      for (const word of ["you should", "we recommend", "rest this order",
                          "cross now", "best route"]) {
        expect(block.toLowerCase()).not.toContain(word);
      }
    });

    test("a one-sided book refuses the resting route in its own words "
      + "and still prices crossing", async ({ page }) => {
        await serveMatch(page);
        await serveCard(page);
        await page.goto(`/trivela/mls/${EVENT}`);
        // asserted on the REST CELL ITSELF, not on the row: the same
        // sentence also reaches the difference note, so a row-level
        // assertion stays green while this cell renders a dash
        const rest = page.getByTestId("exec-draw-rest");
        await expect(rest).toContainText("NO BID");
        await expect(rest).toContainText("The book is one-sided");
        await expect(rest).toContainText("never substituted for it");
        const draw = page.getByTestId("exec-draw");
        // crossing IS knowable on that leg and is not withheld
        await expect(draw).toContainText("$31.4700");
        // no comparison is drawn against a price that is not there
        await expect(page.getByTestId("exec-diff-draw")).toHaveCount(0);
        // ...and the one reason is stated ONCE. The backend gives the
        // leg and the comparison the same sentence; printing it twice
        // in a row buries what it is trying to say.
        expect((await draw.innerText()).split("NO BID").length - 1)
          .toBe(1);
      });

    test("a spread too wide to be one trade refuses the comparison "
      + "rather than reporting a saving", async ({ page }) => {
        await serveMatch(page);
        await serveCard(page);
        await page.goto(`/trivela/mls/${EVENT}`);
        const awayRest = page.getByTestId("exec-away-rest");
        await expect(awayRest).toContainText(
          "SPREAD 20.00c IS WIDER THAN 8c");
        await expect(awayRest).toContainText("not the same trade");
        const away = page.getByTestId("exec-away");
        await expect(away).toContainText("would read as a saving");
        await expect(page.getByTestId("exec-diff-away")).toHaveCount(0);
      });

    test("a settled book refuses the whole block in words",
      async ({ page }) => {
        await serveMatch(page);
        await serveCard(page, withExecution({
          refused: "NO EXECUTION COST IS QUOTED FOR A SETTLED BOOK. "
            + "Post-settlement the asks are pinned at payout, so there "
            + "is no trade to enter and no spread to cross or rest "
            + "inside — a cost quoted here would be the price of a "
            + "trade that cannot be made, which is worse than no "
            + "number at all.",
        }));
        await page.goto(`/trivela/mls/${EVENT}`);
        await expect(page.getByTestId("execution-refused"))
          .toContainText("NO EXECUTION COST IS QUOTED FOR A SETTLED BOOK");
        await expect(page.getByTestId("execution-refused"))
          .toContainText("cannot be made");
        // no cost figure survives the refusal
        await expect(page.getByTestId("exec-home")).toHaveCount(0);
        await expect(page.getByTestId("fill-risk")).toHaveCount(0);
      });

    test("a payload without the block renders exactly what it rendered "
      + "before the block existed", async ({ page }) => {
        await serveMatch(page);
        await serveCard(page, withExecution(undefined));
        await page.goto(`/trivela/mls/${EVENT}`);
        await expect(page.getByTestId("execution")).toHaveCount(0);
        await expect(page.getByTestId("execution-refused")).toHaveCount(0);
        await expect(page.getByTestId("fill-risk")).toHaveCount(0);
        // the market block itself is untouched
        await expect(page.getByText(/latest stored GAME-family ask book/)
          .first()).toBeVisible();
      });
  });

// ====================================================================
// THE OPEN REGISTER (2026-09-07)
// ====================================================================
//
// The rule this round set: either make a thing impossible by absence or
// by construction, or REGISTER it — and the guard must fail BOTH if a
// new hole appears unregistered AND if a registered one is closed
// without retiring its record.
//
// SuggestionCard declares 262 payload fields and draws 212. The other
// fifty were invisible: not refused, not dashed, not named. Two of them
// are why the register exists — `fair_now` is the probability the
// settlement value is computed FROM and carries its own `refused`, and
// `executions` is what actually filled. The rest are classified and the
// classification is checked here against the source, not asserted.
//
// DERIVED, NOT TYPED. The candidate set comes from the component's own
// text — the fields its types declare, minus the fields its code
// reads — so a field added to a type tomorrow and never drawn fails
// this test on the day it lands. A hand-typed list of the same fifty
// names would go stale silently, which is the failure the register
// exists to prevent and would be a fine joke to commit inside it.

const CARD_SRC = fs.readFileSync(
  path.join(__dirname, "../src/components/SuggestionCard.tsx"), "utf8");

/** A NAME IS NOT A READ, AND PROSE IS NOT CODE — this test learned both
 *  the hard way, in that order, and both are written down rather than
 *  quietly fixed, because a guard that cannot fail is the exact shape
 *  this register exists to catch.
 *
 *  FIRST: comments only. A bare `\bname\b` over the component's text
 *  matched `label="equalized in window"` and data-testid="no-safe-
 *  window" — two strings with nothing to do with `live_now.state.
 *  window` — so the register's `window` record read as DRAWN and the
 *  mutation that should have caught a deleted namer passed.
 *
 *  SECOND: strings out wholesale. That took the code with it. Template
 *  literals carry real expressions inside `${...}` (`venue_class` and
 *  `version` are drawn only from inside one), and a string that is
 *  EXACTLY a field name is a key, not prose — STAT_ROWS reads
 *  `shots`, `on_target` and `corners` through literal keys and nothing
 *  else. Dropping those made three drawn fields look like holes.
 *
 *  So: comments go; a template literal keeps its `${...}` and loses its
 *  text; a plain string survives only if the whole of it is a bare
 *  identifier. What is left is code, and a field name in it is a read.
 */
function stripProse(t: string): string {
  return t
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/(^|[^:])\/\/[^\n]*/g, "$1")
    // a template literal keeps its interpolations and loses its text
    .replace(/`(?:[^`\\]|\\.)*`/g, (lit) =>
      [...lit.matchAll(/\$\{([\s\S]*?)\}/g)].map((m) => m[1]).join(" "))
    // a plain string survives only when the WHOLE of it names a field
    .replace(/"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'/g, (lit) => {
      const inner = lit.slice(1, -1);
      return /^[A-Za-z_][A-Za-z0-9_]*$/.test(inner) ? inner : " ";
    });
}

const REGISTER_MARK = "/* ---------- THE OPEN REGISTER FOR THIS SURFACE";
const HELPERS_MARK = "/* ---------- small helpers";

function declaredFields(): string[] {
  const types = stripProse(CARD_SRC.slice(0, CARD_SRC.indexOf(REGISTER_MARK)));
  const out = new Set<string>();
  for (const m of types.matchAll(/([a-z_][a-z0-9_]*)\s*\??\s*:/gi)) out.add(m[1]);
  return [...out];
}

function readsField(name: string): boolean {
  const body = stripProse(CARD_SRC.slice(CARD_SRC.indexOf(HELPERS_MARK)));
  return new RegExp(`\\b${name}\\b`).test(body);
}

/** The three sets, read out of the component's own exports. */
function registerSets() {
  return {
    redundant: Object.keys(REDUNDANT_PAYLOAD_FIELDS),
    bookkeeping: [...BOOKKEEPING_PAYLOAD_FIELDS],
    registered: Object.keys(UNRENDERED_PAYLOAD_FIELDS),
  };
}

test.describe("the open register", () => {
  test("the three sets are disjoint, and every record carries its "
    + "closing condition", () => {
      const sets = Object.entries(registerSets());
      for (const [an, a] of sets) {
        for (const [bn, b] of sets) {
          if (an >= bn) continue;
          const both = a.filter((k) => b.includes(k));
          expect(both, `${an} and ${bn} both claim ${both.join(", ")}`)
            .toEqual([]);
        }
      }
      // A hole written down without a closing condition is prose, not a
      // record: it can never retire, so it never converges.
      for (const [k, v] of Object.entries(UNRENDERED_PAYLOAD_FIELDS)) {
        expect(v.finding.length, `${k} has no finding`).toBeGreaterThan(40);
        expect(v.closes_when.length, `${k} has no closes_when`)
          .toBeGreaterThan(40);
      }
      // and a redundancy claim has to name the field that carries the
      // fact instead — an unnamed one is an assertion, not a check.
      for (const [k, v] of Object.entries(REDUNDANT_PAYLOAD_FIELDS)) {
        expect(v.length, `${k} names no field that carries it`)
          .toBeGreaterThan(3);
      }
    });

  test("A NEW HOLE FAILS: every declared field this file does not draw "
    + "is accounted for by exactly one set", () => {
      const accounted = new Set(Object.values(registerSets()).flat());
      const undrawn = declaredFields().filter((f) => !readsField(f));
      const unaccounted = undrawn.filter((f) => !accounted.has(f)).sort();
      expect(unaccounted,
        "these payload fields are declared, never drawn, and in no set — "
        + "draw them, or register them with a closes_when: "
        + unaccounted.join(", ")).toEqual([]);
      // the derivation has to be finding something, or it proves nothing
      expect(undrawn.length).toBeGreaterThan(20);
    });

  test("A CLOSED HOLE FAILS: a registered field that starts being drawn "
    + "must have its record retired", () => {
      const stale: string[] = [];
      for (const k of Object.values(registerSets()).flat()) {
        if (!readsField(k)) continue;
        // reading a field only to NAME it on screen is not drawing it;
        // that case is declared on the record and checked below.
        if (UNRENDERED_PAYLOAD_FIELDS[k]?.named_on_surface) continue;
        stale.push(k);
      }
      expect(stale,
        "these fields are now drawn while their record still stands — "
        + "retire the record: " + stale.join(", ")).toEqual([]);
    });

  test("a record that claims to be NAMED on the surface really is",
    () => {
      const named = Object.entries(UNRENDERED_PAYLOAD_FIELDS)
        .filter(([, v]) => v.named_on_surface).map(([k]) => k);
      // otherwise the flag becomes a way to silence the staleness check
      expect(named.length).toBeGreaterThan(0);
      for (const k of named) {
        expect(readsField(k),
          `${k} claims named_on_surface and nothing reads it`).toBe(true);
      }
    });
});

// ====================================================================
// THE 2026-09-07 SWEEP — a failed read wearing the face of a good one
// ====================================================================
//
// Every payload below is the backend's own shape, taken from
// src/live/card.py rather than invented, because two incidents on this
// exact block came from hand-written fixtures that agreed with the
// frontend instead of with the emitter.

// card.TAPE_HISTORY_UNREADABLE_WORDS, verbatim (head of it — the whole
// sentence is long and the assertion below matches on its load-bearing
// clauses). It rides on `inplay_plan` ONLY when the whole-tape read
// FAILED, and nothing on this surface read it until this sweep.
const TAPE_HISTORY_WORDS = "the state-tape history could not be read, "
  + "so no earlier row can be shown not to hold a start — and none can "
  + "be shown not to hold a DISMISSAL either. FAIL-CLOSED ON BOTH: the "
  + "fixture is treated as started, no fee-inclusive edge is quoted, "
  + "and every number the dismissal witness governs is WITHDRAWN under "
  + "`tape_unreadable` rather than quoted.";

function withInplay(extra: Record<string, unknown>) {
  const c = JSON.parse(JSON.stringify(CARD_PAYLOAD));
  Object.assign(c.card.layers.inplay_plan, extra);
  return c;
}

test.describe("a failed read is not an empty one", () => {
  test("a FAILED tape-history read renders its own sentence — the "
    + "cause of every withdrawal below it", async ({ page }) => {
      await serveMatch(page);
      await serveCard(page, withInplay({
        tape_history: { unavailable: true,
                        consequence: TAPE_HISTORY_WORDS } }));
      await page.goto(`/trivela/mls/${EVENT}`);
      const note = page.getByTestId("tape-history-unreadable");
      await expect(note).toBeVisible();
      // the words, not a paraphrase — this is the distinction the whole
      // block exists to make, so it is asserted on the clauses that
      // make it: a READ that failed, failing CLOSED, withdrawing rather
      // than quoting.
      await expect(note).toContainText("could not be read");
      await expect(note).toContainText("FAIL-CLOSED ON BOTH");
      await expect(note).toContainText("WITHDRAWN");
      // and it is in the accessible tree as text, not on an attribute
      expect(await note.getAttribute("title")).toBeNull();
    });

  test("a card whose tape read WORKED renders no such note — the key's "
    + "absence is the finding", async ({ page }) => {
      await serveMatch(page);
      await serveCard(page);              // the recorded settled card
      await page.goto(`/trivela/mls/${EVENT}`);
      // the card rendered (the recorded settled card's in-play words)
      await expect(
        page.getByText(/a red card VOIDS every grid number/i).first())
        .toBeVisible();
      await expect(page.getByTestId("tape-history-unreadable"))
        .toHaveCount(0);
    });

  test("an in-play key this surface never declared is NAMED, not "
    + "dropped", async ({ page }) => {
      // THE WHOLE POINT. `tape_history` spent its life invisible
      // because it was on the payload and not on the type — the
      // register cannot see that class of hole, because it compares
      // this file to itself. The next one announces itself.
      await serveMatch(page);
      await serveCard(page, withInplay({
        some_new_block: { note: "unrecorded" } }));
      await page.goto(`/trivela/mls/${EVENT}`);
      const un = page.getByTestId("inplay-unaccounted-key");
      await expect(un).toHaveCount(1);
      await expect(un).toHaveAttribute("data-key", "some_new_block");
      await expect(un).toContainText("NOT shown");
    });

  test("a live-state key this surface never declared is NAMED too — "
    + "the level `window` was found hiding at", async ({ page }) => {
      await serveMatch(page);
      await serveCard(page, withLiveNow(
        withState(LIVE_NOW, { ...LIVE_STATE, another_axis: { p: 1 } })));
      await page.goto(`/trivela/mls/${EVENT}`);
      const un = page.getByTestId("live-state-unaccounted-key");
      await expect(un).toHaveCount(1);
      await expect(un).toHaveAttribute("data-key", "another_axis");
    });

  // THE OTHER DIRECTION OF THE SAME GUARD, and the one that was open.
  //
  // The namer is only worth having if it fires on a key nobody
  // declared. It is only worth TRUSTING if it stays silent on a payload
  // shaped the way the backend actually sends one — and it did not.
  // `states` replaced `tilt_label` in backend `c3044d1`, this file's
  // declared list kept the two dead names and never gained the live
  // one, and so from 2026-09-07 EVERY in-play card carried an amber
  // "this surface has no recorded shape for `states`" warning while the
  // sibling live card was drawing that very block. A warning that fires
  // on every card is a warning nobody reads.
  //
  // THE KEY LIST IS THE EMITTER'S, recorded 2026-09-08 by calling
  // `card._live_state(row, "home")` and sorting its keys — not copied
  // out of LIVE_STATE above, because a fixture that has drifted from
  // the wire is precisely what this catches.
  const LIVE_STATE_KEYS_ON_THE_WIRE = [
    "basis", "cards", "corners", "on_target", "possession", "shots",
    "states", "threat", "window",
  ];

  // the two keys LIVE_STATE does not carry, RECORDED off the same call.
  // A stand-in of the wrong TYPE would be its own defect: `basis` is a
  // string on the wire, and an object rendered as a React child is the
  // #31 blank card this file has already shipped once.
  const LIVE_STATE_BASIS = "the same state-tape row the triple above "
    + "was read from — no second query and no second provider call, so "
    + "the numbers and the state can never describe two different "
    + "minutes. A NULL is the provider's silence and renders as "
    + "unknown: missing is never zero (src/live/models.py "
    + "LiveStatSnapshot).";
  const NO_TAPE_HANDED = "no_tape_handed: the caller passed no tape at "
    + "all, so there is no earlier row to difference against. This is "
    + "not a failed read (that is tape_unreadable) and not a tape "
    + "without an old enough row (that is no_earlier_row): it is a "
    + "reader that never asked";
  const LIVE_STATE_WINDOW = {
    measured_over: { refused: NO_TAPE_HANDED },
    tilt: { refused: NO_TAPE_HANDED },
    event_density: { refused: NO_TAPE_HANDED },
    target_minutes: 15,
  };
  const RECORDED_ELSEWHERE: Record<string, unknown> = {
    basis: LIVE_STATE_BASIS, window: LIVE_STATE_WINDOW,
  };

  test("a live state carrying EVERY key the backend emits raises no "
    + "unaccounted-key warning at all", async ({ page }) => {
      // built FROM the recorded key list, so a name added to it that
      // the component never declared fails here
      const asEmitted: Record<string, unknown> = {};
      for (const k of LIVE_STATE_KEYS_ON_THE_WIRE) {
        asEmitted[k] = (LIVE_STATE as Record<string, unknown>)[k]
          ?? RECORDED_ELSEWHERE[k];
        expect(asEmitted[k], `${k} has no recorded value`)
          .not.toBeUndefined();
      }
      await serveMatch(page);
      await serveCard(page, withLiveNow(withState(LIVE_NOW, asEmitted)));
      await page.goto(`/trivela/mls/${EVENT}`);

      // the block DID render — without this the assertion below would
      // pass against a card that drew no state at all
      await expect(page.getByTestId("live-state")).toBeVisible();
      await expect(page.getByTestId("live-states-home"))
        .toHaveText("SIEGE");

      // and not one key on it was named as unrecorded
      await expect(page.getByTestId("live-state-unaccounted-key"))
        .toHaveCount(0);
      await expect(page.getByTestId("live-state-unaccounted"))
        .toHaveCount(0);
      // said again on the key that actually drifted, so a failure names
      // it rather than leaving a reader to diff two lists
      await expect(page.locator('[data-key="states"]')).toHaveCount(0);
    });

  test("the WINDOWED read is named with its record rather than "
    + "silently dropped", async ({ page }) => {
      // card.py attaches `window` to EVERY state it emits: a share of
      // the last few match-minutes, whose docstring says it rides
      // "BESIDE the cumulative one and NEVER IN ITS PLACE". This
      // surface draws the cumulative counts alone, which puts it
      // exactly in their place — so the payload's arrival is stated.
      await serveMatch(page);
      await serveCard(page, withLiveNow(withState(LIVE_NOW,
        { ...LIVE_STATE, window: { share: { refused: "n/a" } } })));
      await page.goto(`/trivela/mls/${EVENT}`);
      const w = page.getByTestId("live-window-registered");
      await expect(w).toBeVisible();
      await expect(w).toContainText("for the whole match");
      // it is REGISTERED, not unaccounted — the two must not collide
      await expect(page.getByTestId("live-state-unaccounted-key"))
        .toHaveCount(0);
    });
});

test.describe("gold is brand, never a verdict", () => {
  const withGate = (verdict: string) => {
    const c = JSON.parse(JSON.stringify(CARD_PAYLOAD));
    c.card.layers.pick = { run_type: "t10", canonical_t10_lock: true,
      gate: { ask: 0.42, all_in_cost: 0.4271, edge_fee_inclusive: 0.0121,
              fee_floor: 0.03, verdict } };
    return c;
  };

  test("WARNED — not an invitation is NOT painted in the accent",
    async ({ page }) => {
      // card.WARNED_VERDICT. HeadlineBlock already withholds the accent
      // from a warned number, in its own words, because "the accent
      // colour, which the eye reads as 'take this', is withheld and the
      // warning outranks the meaning" — and the fee gate one block over
      // gilded everything that was not the literal string "REFUSED".
      // One payload, two blocks, opposite colours, on the finding that
      // says in words it is not an invitation.
      await serveMatch(page);
      await serveCard(page, withGate("WARNED — not an invitation"));
      await page.goto(`/trivela/mls/${EVENT}`);
      const v = page.getByTestId("gate-verdict");
      await expect(v).toHaveText("WARNED — not an invitation");
      await expect(v).toHaveAttribute("data-ink", "warn");
      await expect(v).toHaveClass(/text-warn/);
      await expect(v).not.toHaveClass(/text-accent/);
    });

  test("a verdict this vocabulary does not know lands in the refusal "
    + "family, never in the GO one", async ({ page }) => {
      // an unrecognised value REFUSES; it does not fold into the class
      // that reads as an invitation.
      await serveMatch(page);
      await serveCard(page, withGate("SOMETHING_NEW"));
      await page.goto(`/trivela/mls/${EVENT}`);
      await expect(page.getByTestId("gate-verdict"))
        .toHaveAttribute("data-ink", "warn");
    });

  test("PLAYABLE is the one verdict that earns it", async ({ page }) => {
    // the control: without this the test above passes against a
    // component that paints everything amber, which proves nothing.
    await serveMatch(page);
    await serveCard(page, withGate("PLAYABLE"));
    await page.goto(`/trivela/mls/${EVENT}`);
    await expect(page.getByTestId("gate-verdict"))
      .toHaveAttribute("data-ink", "accent");
  });
});

test.describe("missing is never zero, on the bar as well as the digits", () => {
  test("a triple missing a member draws NO segment for it, and says the "
    + "widths do not sum", async ({ page }) => {
      // The header of the component forbids "a zero bar standing in for
      // a missing forecast" and the bar read `?? 0`, which is one. The
      // possession bar forty lines up already refuses to draw half a
      // split; this is the same rule, one function over.
      await serveMatch(page);
      await serveCard(page, withLiveNow({ ...LIVE_NOW,
        p_win: { home: 0.6412, away: 0.1177 } }));
      await page.goto(`/trivela/mls/${EVENT}`);
      const segs = page.getByTestId("live-prob-bar").locator("div");
      await expect(segs).toHaveCount(2);
      await expect(segs.nth(0)).toHaveAttribute("data-side", "home");
      await expect(segs.nth(1)).toHaveAttribute("data-side", "away");
      // the digits already said so; now the picture agrees with them
      const note = page.getByTestId("live-prob-incomplete");
      await expect(note).toContainText("draw");
      await expect(note).toContainText("not whole");
    });

  test("a complete triple draws all three and claims nothing missing",
    async ({ page }) => {
      await serveMatch(page);
      await serveCard(page, withLiveNow(LIVE_NOW));
      await page.goto(`/trivela/mls/${EVENT}`);
      await expect(page.getByTestId("live-prob-bar").locator("div"))
        .toHaveCount(3);
      await expect(page.getByTestId("live-prob-incomplete"))
        .toHaveCount(0);
    });

  test("a one-sided possession pair carries NO percent sign it has not "
    + "earned", async ({ page }) => {
      // With both sides present the printed pair IS the derived share,
      // so it is a percentage by construction. With one side missing it
      // is the raw tape value, and the block is deliberately
      // "indifferent to whether the tape counts possession 0-100 or
      // 0-1" — so a `%` glued onto it decides a scale question this
      // block declines to decide, and renders 0.62 as "0.6%".
      await serveMatch(page);
      await serveCard(page, withLiveNow(withState(LIVE_NOW,
        { possession: { home: 0.62, away: null } })));
      await page.goto(`/trivela/mls/${EVENT}`);
      const row = page.getByTestId("live-stat-possession");
      await expect(row).toContainText("0.62");
      await expect(row).not.toContainText("%");
      await expect(page.getByTestId("possession-unscaled"))
        .toContainText("without a unit");
      await expect(page.getByTestId("possession-bar")).toHaveCount(0);
    });

  test("both sides present still read as percentages", async ({ page }) => {
    await serveMatch(page);
    await serveCard(page, withLiveNow(withState(LIVE_NOW, LIVE_STATE)));
    await page.goto(`/trivela/mls/${EVENT}`);
    await expect(page.getByTestId("live-stat-possession"))
      .toContainText("61.4%");
    await expect(page.getByTestId("possession-unscaled")).toHaveCount(0);
  });
});

test.describe("a caveat lives in the accessible tree, not on a title", () => {
  test("LIVE_STATE_BASIS — the rule every dash in the block depends on "
    + "— is real text", async ({ page }) => {
      // card.LIVE_STATE_BASIS ends "A NULL is the provider's silence
      // and renders as unknown: missing is never zero". It rode on a
      // `title` attribute under a comment claiming the dashes "are only
      // honest if it is readable somewhere". A title attribute is not
      // somewhere.
      const BASIS = "the same state-tape row the triple above was read "
        + "from. A NULL is the provider's silence and renders as "
        + "unknown: missing is never zero.";
      await serveMatch(page);
      await serveCard(page, withLiveNow(
        withState(LIVE_NOW, { ...LIVE_STATE, basis: BASIS })));
      await page.goto(`/trivela/mls/${EVENT}`);
      const b = page.getByTestId("live-state-basis");
      await expect(b).toBeVisible();
      await expect(b).toContainText("missing is never zero");
      // the text is IN the node, not hanging off it
      expect(await b.innerText()).toContain("provider's silence");
    });

  test("the threat's own definition is beside the number, not in a "
    + "tooltip", async ({ page }) => {
      await serveMatch(page);
      await serveCard(page, withLiveNow(withState(LIVE_NOW, LIVE_STATE)));
      await page.goto(`/trivela/mls/${EVENT}`);
      const b = page.getByTestId("threat-basis");
      await expect(b).toBeVisible();
      await expect(b).toContainText("share of shots + on-target + corners");
      // and the row no longer hides it on an attribute
      expect(await page.getByTestId("live-stat-threat")
        .getAttribute("title")).toBeNull();
    });

  test("what CROSS and REST mean is on the page once, as text",
    async ({ page }) => {
      // Six cost cells carried these paragraphs on `title` attributes.
      // They define the two words the whole block compares.
      await serveMatch(page);
      await serveCard(page);              // the recorded card carries EXECUTION
      await page.goto(`/trivela/mls/${EVENT}`);
      await expect(page.getByTestId("exec-route-cross"))
        .toContainText("lifts the ask and fills now");
      await expect(page.getByTestId("exec-route-rest"))
        .toContainText("joins the best bid and waits");
      // once, not once per cell
      await expect(page.getByTestId("exec-route-cross")).toHaveCount(1);
      // and no cost cell hides a definition on an attribute any more
      expect(await page.getByTestId("exec-home-cross")
        .getAttribute("title")).toBeNull();
    });

  test("what the content hash COVERS is text, not a tooltip",
    async ({ page }) => {
      await serveMatch(page);
      await serveCard(page);
      await page.goto(`/trivela/mls/${EVENT}`);
      await expect(page.getByTestId("content-hash-basis"))
        .toContainText("sha256");
    });
});

test.describe("a label followed by nothing is not an absence", () => {
  test("every identity field that is missing renders a dash — including "
    + "venue_class, which is a REGISTERED backend absence",
    async ({ page }) => {
      // card.CARD_ABSENCES carries venue_class as "UNAVAILABLE (the
      // venue-class read is not built on the live plane yet)", so a
      // card with no venue class is the NORMAL case — and the line used
      // to end "venue class:" with white space after the colon.
      const c = JSON.parse(JSON.stringify(CARD_PAYLOAD));
      c.card.layers.identity = { home: "Columbus Crew", away: "CF Montréal",
        status: "post" };
      await serveMatch(page);
      await serveCard(page, c);
      await page.goto(`/trivela/mls/${EVENT}`);
      const id = page.getByTestId("identity");
      await expect(id).toContainText("venue class: — (not sent)");
      await expect(id).toContainText("kickoff —");
      await expect(id).toContainText("venue —");
    });
});

// --- the MLS hub's rich lineup block ---------------------------------
//
// This case needs a competition with `rich: true` (a per-player
// strength feed), which of the four hubs is MLS alone — EPL and La Liga
// have no xG/90 source and their config says so, so the absences block
// does not render there at all. It lives here because this file already
// serves the MLS match payload hermetically.

const SIDE_XI = (over: Record<string, unknown> = {}) => ({
  formation: "4-2-3-1", released: true, confirmed: true,
  starters: [{ name: "A. Player", position: "F", jersey: "9",
               xg90: 0.41, apps: 20 }],
  bench: [], key_absences: null, key_absences_reason: null, ...over });

test.describe("the MLS hub's team news", () => {
  async function openWithLineups(page: Pg, lineups: unknown) {
    const body = JSON.parse(JSON.stringify(MATCH_PAYLOAD));
    body.lineups = lineups;
    await page.route(`**/api/mls/match/${EVENT}`, (r) =>
      r.fulfill({ status: 200, contentType: "application/json",
                  body: JSON.stringify(body) }));
    await serveCard(page);
    await page.goto(`/trivela/mls/${EVENT}`);
  }

  test("key_absences [] is a MEASURED zero and says so; null keeps its "
    + "own, different words", async ({ page }) => {
      // The type's own comment has always said `[]` means "it computed
      // them and nobody is missing" and `null` means it could not — and
      // `[]` rendered as nothing at all, the same blank the not-rich
      // case and the never-computed case get. Three facts, one face.
      await openWithLineups(page, {
        home: SIDE_XI({ key_absences: [] }),
        away: SIDE_XI({ key_absences: null,
          key_absences_reason: "a club did not resolve" }),
        strength_available: true });
      await expect(page.getByTestId("absences-none"))
        .toContainText("checked — nobody of note is missing");
      await expect(
        page.getByText(/Players may be missing/).first())
        .toBeVisible();
    });

  test("a side the backend could not resolve does not read as awaiting "
    + "team news", async ({ page }) => {
      await openWithLineups(page, { home: null, away: SIDE_XI(),
                                    strength_available: true });
      await expect(page.getByTestId("xi-side-absent"))
        .toContainText("it may already be announced");
    });
});
