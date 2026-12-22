import { expect, test } from "@playwright/test";
import { armToken } from "./operator-token";
import { liveGet, unanswered } from "./live-read";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
// STATIC, not `await import(...)` inside the test. A dynamic import is
// executed by Node at RUNTIME and bypasses Playwright's TypeScript
// transform, so Node reads the .tsx source itself and dies on
// "Cannot use import statement outside a module". It passed locally on a
// warm transform cache and failed on the clean CI checkout, which is the
// only honest signal of the two.
import {
  CONSUMED_ENVELOPE_KEYS, BOOKKEEPING_ENVELOPE_KEYS,
  REQUIRED_LISTS, UNCODED_ABSENCE_KEYS,
  UNRENDERED_ENVELOPE_KEYS, UNRENDERED_PAYLOAD_KEYS,
} from "../src/components/WatchedStrip";
// THE ABSENT-CLOCK WORDS ARE THE READER'S, NOT THIS FILE'S. Typing the
// sentence here would let the surface and the guard drift apart and
// still agree — which is what a fixture speaking the reader's
// vocabulary always does.
import { CLOCK_ABSENT_WORDS } from "../src/lib/suggesterApi";
// THE HOIST, AND THE TWO SHAPES THIS SURFACE HAS TO READ. Backend
// #129 moves the standing prose off every match onto the envelope and
// bumps the contract to `watched-strip-v2`. `toV2` applies the ROUTE'S
// OWN transformation to the payloads recorded below, so the v2 shape
// under test is a real payload transformed rather than a v2 payload
// typed into this file — which is how two of #129's own tests passed
// vacuously before falsification caught them. The recorded v1 payloads
// stay exactly as they were and are served UNTOUCHED by the v1 tests,
// because production answers v1 until #129 deploys and the two
// repositories deploy independently.
import {
  DECLARED, PERIOD_STAYS_ON_THE_STRIP, STANDING_RIDES_ONCE,
  WATCHED_STRIP_V1, WATCHED_STRIP_V2, movedBy, toV2,
} from "./standing";
// THE DECLARATION AS THE EMITTER PUBLISHES IT — key names recorded off
// production's own `standing_blocks`, which carries the registry
// verbatim rather than the subset that moved. It is the one source
// `DECLARED` can be checked against without being checked against
// itself.
import {
  WIRE, backendSkipReason, readBackendDeclaration, resolveBackend,
} from "./standing-wire";

// ---------------------------------------------------------------------
// WHERE THE STRIP IS DRAWN — READ OUT OF THE TREE, NEVER TYPED HERE
// (2026-09-15).
//
// `<WatchedStrip />` came off /trivela. The read is
// operator-gated, and with no token held in an ordinary tab it could
// only ever draw its own refusal — permanently, to a reader who cannot
// fix it. `components/WatchedStrip.tsx` is UNTOUCHED, and so is every
// claim in this file: what moved is the SURFACE the claims are made
// against, not one word of what they say about the component.
//
// SO THE ROUTE IS FOUND RATHER THAN WRITTEN DOWN. A mount that moves to
// another page moves these guards with it on the next run, with nothing
// to drift; a mount that exists NOWHERE stops them BY NAME rather than
// letting them assert against a page that cannot draw the thing. That
// is this surface's own rule applied to itself — an absence is named,
// never folded into a pass — and it is the reason none of these tests
// is deleted: the day any page mounts the strip again, every one of
// them comes back and has to pass, with no edit here.
//
// AND THE REMOVAL IS PINNED, not merely worked around: "the landing
// page draws the DECLARATION panel and not the watched-strip READ" in
// e2e/watched-strip.spec.ts asserts it at both levels, so a skip here
// can never be the suite quietly losing a surface.
// ---------------------------------------------------------------------

const SRC_DIR = join(__dirname, "..", "src");
const PAGES_DIR = join(SRC_DIR, "pages");

function tsxUnder(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir).sort()) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) tsxUnder(p, out);
    else if (name.endsWith(".tsx")) out.push(p);
  }
  return out;
}

/** The page route that renders `<WatchedStrip />`, or `null` when no
 *  page does. A mount that is NOT a page RAISES rather than returning
 *  null: the section would then be on screen somewhere these guards
 *  cannot see, and skipping quietly is the one answer that would be
 *  wrong. */
function watchedStripRoute(): string | null {
  const MOUNT = /<WatchedStrip[\s/>]/;
  const mounts = tsxUnder(SRC_DIR)
    .filter((p) => MOUNT.test(readFileSync(p, "utf8")));
  const onPages = mounts.filter((p) => p.startsWith(PAGES_DIR + sep)
    && !/(^|[\\/])_/.test(relative(PAGES_DIR, p)));
  if (mounts.length > 0 && onPages.length === 0) {
    throw new Error(
      `<WatchedStrip /> is mounted in ${mounts.join(", ")} — not a page. `
      + "Name the route that reaches it here: these guards must not skip "
      + "while the section is on screen.");
  }
  if (onPages.length === 0) return null;
  const route = `/${relative(PAGES_DIR, onPages[0]).split(sep).join("/")}`
    .replace(/\.tsx$/, "").replace(/\/index$/, "");
  return route === "" ? "/" : route;
}

const STRIP_ROUTE = watchedStripRoute();

/** The route the strip draws on, or a NAMED skip carrying the condition
 *  that retires it. Called FIRST by every entry point below — before a
 *  route is registered and before a response is waited on — so a skipped
 *  test leaves nothing in flight. */
function stripSurface(): string {
  test.skip(STRIP_ROUTE === null,
    "no page mounts <WatchedStrip />: the read came off /trivela on "
    + "2026-09-15 and was not remounted anywhere. This claim is still true "
    + "of the component and is KEPT, not deleted — it re-arms at whatever "
    + "route mounts the strip next, with no edit to this file.");
  return STRIP_ROUTE!;
}

/** A payload MINUS one key — the shape a route that stopped sending it
 *  produces. Written as a helper so the served object is the real thing
 *  with a hole in it, not a hand-built lookalike. */
function omit<T extends object>(o: T, key: string): Record<string, unknown> {
  const out: Record<string, unknown> = { ...(o as Record<string, unknown>) };
  delete out[key];
  return out;
}

// The watched strip — the HOLD/EXIT stage's surface. It was drawn above
// the league columns on /trivela until 2026-09-15; the route it is
// drawn on now is found in the tree (see WHERE THE STRIP IS DRAWN
// above), never written down here, and today there is none.
//
// Hermetic: every test serves a RECORDED SHAPE of
// GET /api/bet-suggester/watched-strip, plus the board and review reads
// the page makes anyway, so none of it depends on the weather. The one
// unmocked test is the first: with the endpoint as it really is today
// (no route yet — a 404 through the proxy), the strip must be ABSENT and
// the board unharmed.
//
// FIXTURES SPEAK THE PROVIDER'S VOCABULARY. Every key and every sentence
// below is copied from the shape the backend actually emits —
// position.evaluate()'s payload as card.operator_view re-flattens it,
// watchlist.coverage(), live_read.read_for_fixture() — including the
// exact `refused` wording ("code: reason", from position._coded) and the
// components riding under their OWN names rather than a shared `value`
// key. Twelve green tests once certified a venue bug because the
// fixtures used the code's vocabulary where the feed sends the
// provider's; these fixtures are written the other way round.
//
// WHAT IS AT STAKE, and it is not pixels:
//
//   - ABSENT, NOT EMPTY. On an ordinary pre-match board there is no
//     strip at all, exactly as LiveScoreboard is absent when no match is
//     live. The one exception is an open position on a fixture nobody
//     declared, which is a finding and renders on its own.
//   - THE ORDER A READER NEEDS. state, then position, then branches,
//     then certainty, then the refusals — asserted as DOM order, not as
//     "all five are somewhere on the page".
//   - P&L IS SEPARATED FROM THE ARITHMETIC. It is the number the
//     operator computes anyway and the one that should least influence
//     the decision, so it must never share a block with the hold and
//     sell figures.
//   - G1 RIDES ON EVERY POSITION. Certainty is cheap when winning and
//     dear when losing. A behind position must SAY so; an unknown one
//     must fail closed and say that instead of assuming a lead.
//   - EVERY REFUSAL BY NAME. The expected set is DERIVED from the
//     payload's own registry (position.REFUSAL_CODES rides on the
//     response) and from the codes the served payload actually carries —
//     never from a list typed into this file, which is how a guard that
//     names a rule and checks one case lets the rest drift.
//   - CAVEATS ARE IN THE ACCESSIBLE TREE. This project has a live defect
//     where a table's caveats ride only on `title=` on non-focusable
//     spans, so an assistive-tech reader gets the number and loses the
//     warning. The strip must carry no `title` at all.
//   - NOTHING HERE DECIDES. It shows; it does not decide.

const json = (body: unknown, status = 200) => ({
  status,
  contentType: "application/json",
  body: JSON.stringify(body),
});

// ---------------------------------------------------------------- board
// The page under the strip. Empty but VALID, so these tests exercise the
// strip and not the columns (picker.spec.ts owns those).

const BOARD = {
  generated_at: "2026-09-04T12:00:00Z",
  date: "20260904", days: 7,
  leagues: {
    mls: { src: "current", min_current_gp: 21, clubs: 30 },
    epl: { src: "current", min_current_gp: 12, clubs: 20 },
    laliga: { src: "current", min_current_gp: 12, clubs: 20 },
    ligamx: { src: "current", min_current_gp: 12, clubs: 18 },
  },
  rows: [], refusals: [],
};

const REVIEW = {
  generated_at: "2026-09-04T12:00:00Z",
  date: "20260904", back: 7,
  window: { from: "20260828", to: "20260904" },
  store: { backend: "postgres", writable: true },
  leagues: {}, finished: [], refusals: [],
};

// --------------------------------------------------------- the payload
//
// position.REFUSAL_CODES, verbatim — the registry the surface names its
// refusals out of. The strip walks THIS to find them, so a tenth code
// added to the backend needs no edit here or there.
const REFUSAL_CODES: Record<string, string> = {
  no_bid: "no resting bid at all — no quote for the leg, a one-sided "
    + "book, or a price with ZERO contracts behind it. The position "
    + "cannot be exited at any size",
  thin_bid: "a bid exists but it cannot absorb the position — fewer "
    + "contracts resting than are held, or a size the provider did not "
    + "send at all (missing is never zero, and an unknown size is not "
    + "an executable one)",
  thin_book: "a book needed to condition a measured cell is not there — "
    + "for the leader arm that is the PRE-KICKOFF book, whose absence "
    + "is the collector's own no-lock refusal",
  thin_cell_floor: "the grid measured no quotable cell for this state, "
    + "or measured one under its own n floor. THE TRUE MEANING OF THIS "
    + "LABEL, and nothing else may borrow it",
  stale_quote: "the book the exit is priced off is past the live "
    + "plane's age ceiling, or carries no capture time at all, so "
    + "nothing computed from it is current",
  dismissal: "a red card has been seen: every grid-derived number voids "
    + "from first sighting (the price arithmetic survives)",
  not_in_play: "the tape row is not an in-play state, so there is no "
    + "minute and no live scoreline to condition on",
  no_minute: "the tape carries no parseable minute — and half-time is "
    + "not minute 45 by assumption",
  no_score: "the tape carries no score for this tick — missing is never "
    + "zero-zero",
  read_collision: "two measured reads claim the SAME conditioning "
    + "minute, so which one describes this state is undefined. "
    + "Insertion order is not an answer",
};

// watchlist.POLICY_CODES — a DIFFERENT vocabulary. A policy code names a
// decision about the monitored SET; a refusal code names a number that
// could not be PRODUCED. The two are disjoint by construction and the
// surface must never count one as the other.
const POLICY_CODES: Record<string, string> = {
  joined_in_play: "this watch began after the ball was already in play, "
    + "so the tape before it does not exist for this watch",
  not_watched: "this fixture is not in the declared monitored set",
};

const POSSESSION_DISTRUSTED =
  "POSSESSION IS THE INPUT THIS PROJECT DISTRUSTS BY NAME: a side can "
  + "hold 65% and threaten nothing. It is stored so that M1 can find it "
  + "useless on the record rather than by assumption.";

const NO_COMPOSITE =
  "NO COMPOSITE BEFORE M1: the weights have not been fitted, and a "
  + "number made out of these four would be a claim.";

const NO_HISTORY_IS_NOT_QUIET =
  "NO HISTORY IS NOT A QUIET MATCH: a decaying read that starts at zero "
  + "at minute 63 is arithmetically indistinguishable from a side that "
  + "had done nothing for an hour, and they are different matches.";

const BRANCHES_NOT_AVERAGES =
  "THE CARD SHOWS AN AVERAGE; THE OPERATOR EXPERIENCES A BRANCH. A "
  + "binary contract never pays its expected value: it pays $1.00 or it "
  + "pays $0.00.";

const CERTAINTY_IS_ASYMMETRIC =
  "CERTAINTY IS CHEAP EXACTLY WHEN YOU ARE WINNING AND DEAR EXACTLY "
  + "WHEN YOU ARE LOSING, AND THAT IS STRUCTURAL, NOT A SETTING. The "
  + "taker fee peaks at 50c and the bid-ask spread is a fixed number of "
  + "cents, so both are enormous in PROPORTION to a position trading at "
  + "13c and trivial against one trading at 79c. So this block PROTECTS "
  + "GAINS AND STRUCTURALLY CANNOT PROTECT LOSSES.";

// ------------------------------------------------- the RECORDED blocks
//
// EVERYTHING BETWEEN HERE AND `function component(` WAS RUN, NOT WRITTEN.
// On 2026-09-06 the backend's own emitters were called on the committed
// tree at /Users/ns/dev/TRIVELA/backend and their output was dumped to
// JSON:
//
//   REC_PE_*        src/live/position.py `evaluate(...)["partial_exit"]`,
//                   through tests/test_certainty_premium.py's `_evaluate`
//                   and tests/test_partial_exit.py's `_ladder` / `_lvl`
//                   helpers — the 100-contract home_win position at 65',
//                   2-1, against the ladder 60@79c / 30@78c / 50@77c.
//                     pe_full          the full book (250 at the top)
//                     pe_depth_failed  the depth read RAISED, so the
//                                      ladder is the top of book alone
//                     pe_stale         a book past the age ceiling
//                     pe_tiny          a 3-contract position, where 25%
//                                      is 0.75 of a contract
//                     pe_shared_a      card._shared_exit_book's own
//                                      withdrawal on a leg held twice
//                                      (two 100s against 150 resting)
//   REC_MAP_*       src/live/entry_map.py `build(fixture, position,
//                   favourite)` at minute 0, read off the committed
//                   research_archive/grids/grids-v1.json and -v2.json.
//                     map_mixed    band 0-75: the two opener branches
//                                  price, the two scoreless branches
//                                  refuse thin_cell_floor because
//                                  scoreless_fav_decay measures a HEAVY
//                                  favourite only
//                     map_refused  no pre-kickoff favourite at all
//
// PRUNED, NEVER REWRITTEN. Whole subtrees this surface does not read
// were dropped; no key was renamed and no value was edited. What went:
//   - per-fraction `executability.rule` and `realises.fee_basis`, both
//     of which the block carries once at its own level, where the strip
//     renders them;
//   - on the map: `timing` (the branch's own `reached` carries the bins
//     it is composed from), `from_here`, `lead_hazard_by_window`,
//     `then_the_favourite_opens`, `partition`, `payload_wall`, and the
//     long per-quantity `category_rule` on all but the first — the
//     map's OWN refusal tally is kept intact, which is why it counts
//     more refusals than this surface draws, and the strip prints both
//     numbers rather than passing the visible ones off as all of them.
//
// RE-RECORDED 2026-09-09 for the first-goal grid's refused clean
// variant (backend 595c31b). That grid now serves `all` rather than
// clean_11v11, so every composed tail's p / band / n / k and its
// `source_cell` MOVED, and each carries `variant` + the reason. The
// numbers below are the emitter's on the committed artifact, not the
// old ones with two keys bolted on: a fixture that kept clean_11v11's
// figures under an `all` label would be the exact fold this surface
// exists against.
//
// Long prose that occurs more than once is hoisted into a const and
// referenced; the VALUE each key receives is byte-identical to what the
// emitter produced.
//
// WHAT IS STILL HAND-WRITTEN, and it is said here rather than implied:
// the STRIP ENVELOPE itself (version / matches / monitored_by_source /
// the per-match state and coverage blocks, and the certainty and branch
// blocks on the pre-kickoff matches below). There is no
// /api/bet-suggester/watched-strip route on the backend yet, so no
// emitter exists to record it from; those are the proposal this file has
// always carried. The two blocks this round added — `partial_exit` and
// `entry_map` — are recorded, and the main session can re-verify them
// against the tree by re-running the emitters named above.

const A_CLIP_IS_A =
  "A CLIP IS A DIFFERENT TRADE FROM THE WHOLE POSITION AND IS "
  + "NEVER PRESENTED AS ITS EXIT. Every row below walks the bid "
  + "ladder for a stated number of contracts and pays the exact "
  + "per-order fee once per level walked; the whole-position "
  + "figures elsewhere on this payload (value_now_cents, "
  + "arithmetic.exit, certainty_premium.sell) price ONE order at "
  + "the TOP of the book and are refused where the top cannot "
  + "absorb the position. Those refusals stand. Where the 100% row "
  + "lands on the same numbers as the whole-position figure it says "
  + "so, derived from the two figures beside it; where it does not, "
  + "the difference is stated. No row here is put in a refused "
  + "figure's place, no fraction is recommended, and no row is a "
  + "certainty: it is what the book, as captured, pays for that "
  + "many contracts.";

const A_FRACTION_IS_PRICED =
  "A FRACTION IS PRICED IN WHOLE CONTRACTS, ROUNDED DOWN. A "
  + "quarter of a 3-contract position is 0.75 of a contract, and "
  + "0.75 of a contract is not an order this block will price: the "
  + "row states that it holds no whole contract and prices nothing, "
  + "rather than pricing a quantity the venue may not accept. The "
  + "rounding is stated on every row it changes.";

const A_HAZARD_AND_A =
  "A HAZARD AND A WIN PROBABILITY ARE NOT THE SAME QUANTITY AND "
  + "ARE NOT COMPARABLE. An equaliser hazard answers 'is this match "
  + "ever LEVEL again'; a de-vigged match-winner price answers "
  + "'does this side WIN'. A lead levelled at 71' and RESTORED at "
  + "80' still wins the market and still counts as an equalisation "
  + "in the grid \u2014 so 1 - hazard is a LOWER BOUND on P(win) and "
  + "never an estimate of it. On 2026-09-02 the two were compared "
  + "directly and manufactured a 13-point edge out of nothing "
  + "(research_archive/grids/NOTES-v2.md, "
  + "two_errors_are_separable). They are different Python types "
  + "here, they ride under different payload keys, and any attempt "
  + "to add, subtract, order or flatten one against the other "
  + "raises position.CategoryError.";

const A_MAP_NOT_A =
  "A MAP, NOT A VERDICT. Each branch below is a match state that "
  + "may arise, the measured frequency of what happened from that "
  + "state in the corpus (with its n and its Wilson band), and what "
  + "the held position settles at in each outcome. Which branch "
  + "this match takes is not known at minute 0 and nothing here "
  + "claims to know it. No figure is a recommendation and no minute "
  + "is a moment to do anything.";

const A_THIN_OR_ABSENT =
  "A thin or absent bid is THE COMMON CASE in play, not an edge "
  + "case: the slate measured a median in-play bid size of 0-1 "
  + "contracts. A position that cannot be exited at size is the "
  + "finding itself and is stated by name here, never left to be "
  + "inferred from a missing number.";

const CERTAIN_MEANS_OBTAINABLE_AND =
  "\"CERTAIN\" MEANS OBTAINABLE, AND IT MEANS THAT UNDER EVERY KEY "
  + "ON THIS PAYLOAD. A certainty is a claim about what the "
  + "operator can really have at this tick, so the same three "
  + "findings gate every block that asserts one \u2014 no_bid (nothing "
  + "resting), thin_bid (a book that cannot absorb the position, or "
  + "a size the provider never sent) and stale_quote (a book past "
  + "the live plane's age ceiling, or of unknown age). One payload "
  + "cannot refuse a certainty under one key and assert it under "
  + "another: the operator reads whichever one renders. No partial "
  + "is priced in their place \u2014 no clip enters these figures: a "
  + "clip is a different trade, priced under its own key "
  + "(partial_exit) against the actual book, and never presented as "
  + "the whole position's exit.";

const CONTRACTS_X_THE_ENGINE =
  "contracts x the engine's persisted P(win) for the held leg x "
  + "$1.00, read off the tape row (fair_now) \u2014 the same read "
  + "value_at_settlement_cents uses for the whole position, and a "
  + "MEAN the remainder never actually pays";

const EVERY_REFUSAL_HERE_CARRIES =
  "EVERY REFUSAL HERE CARRIES A CODE FROM position.REFUSAL_CODES "
  + "BESIDE ITS WORDS. The words say which absence it is; the code "
  + "is what a counter can group by, so 'the grid has no cell for "
  + "this state' and 'a dismissal voided it' can never again arrive "
  + "as one number. A code is never imputed and no cause borrows "
  + "another's label.";

const IT_SHOWS_IT_DOES =
  "IT SHOWS; IT DOES NOT DECIDE. Four sizes of one trade, each "
  + "with what it realises and what it leaves exposed, in the order "
  + "the design listed them. Nothing here ranks them, prefers one, "
  + "or names a moment to do anything. The operator decides.";

const M_MEASURED_NO_RESPONSE =
  "M0 MEASURED NO RESPONSE WINDOW, so this map models none. There "
  + "is no minute by which anything should be done, no price at "
  + "which anything should happen, and no key on this payload names "
  + "one. The hazard windows below are the grid's 15-minute "
  + "MEASUREMENT bins, which is a different thing from a window to "
  + "act in.";

const NEITHER_THE_FIXTURE_ROW =
  "neither the fixture row nor any state-tape row says a ball has "
  + "been kicked \u2014 this map is current as far as those two "
  + "witnesses can say; the calendar is not consulted (see "
  + "witnesses.open)";

const NOT_THE_WHOLE_POSITION =
  "NOT the whole-position figure: that prices 100 contract(s) in "
  + "one order at the top of the book (net $77.84, which the top "
  + "cannot absorb \u2014 see thin_bid); this row nets $19.46 for 25 "
  + "contract(s) across 1 level(s), -$58.38 against it. Two "
  + "different trades.";

const NOT_THE_WHOLE_POSITION_2 =
  "NOT the whole-position figure: that prices 100 contract(s) in "
  + "one order at the top of the book (net $77.84, which the top "
  + "cannot absorb \u2014 see thin_bid); this row nets $38.92 for 50 "
  + "contract(s) across 1 level(s), -$38.92 against it. Two "
  + "different trades.";

const NO_STATE_TAPE_ROW =
  "no state-tape row for this fixture: no dismissal has been "
  + "witnessed, and none is assumed. A dismissal after this map is "
  + "drawn voids every grid-derived number on it from first "
  + "sighting";

const NO_VALIDATED_EDGE_THIS =
  "NO VALIDATED EDGE. This module prices a position that is "
  + "already on: it is fair value against a price, not a signal, "
  + "and no in-play entry edge has been measured on this platform. "
  + "The ledger's in-play-adjacent rows are dead (excursions track "
  + "the martingale; the read lost to the ask it disagreed with, "
  + "row 8), and the one cash-out rule tried here is recorded NOT "
  + "ADOPTED (research_archive/cashout_ripeness_2026-08-13.md: it "
  + "paid on two slates, both of which we lost). Nothing in this "
  + "payload is a recommendation and nothing in it is an "
  + "instruction.";

const ONE_FLOOR_FOR_EVERY =
  "ONE FLOOR FOR EVERY CELL ON THIS MAP, v1 and v2 alike: the "
  + "stricter of grids-v2's own min_n_floor and "
  + "precedents.MIN_CELL_N \u2014 the expression "
  + "position._conditioned_fair uses. A cell under it refuses the "
  + "RATE by name (thin_cell_floor), keeps its n, and publishes no "
  + "p and no band, because a thin percentage gets BELIEVED.";

const STALE_QUOTE_NO_FRACTION =
  "stale_quote: no fraction is current. evaluate()'s own words: "
  + "STALE QUOTE: captured 2400s ago (40.0 minutes), past the 600s "
  + "ceiling. Every price figure in this payload is computed from "
  + "that book and inherits its age; the market has had 2400s to "
  + "move away from it.";

const THE_CARD_SHOWS_AN =
  "THE CARD SHOWS AN AVERAGE; THE OPERATOR EXPERIENCES A BRANCH. "
  + "A binary contract never pays its expected value: it pays $1.00 "
  + "or it pays $0.00. On 2026-09-02 at 81' holding was worth "
  + "$23.30 \u2014 which is 23.3% of $100.00 and 76.7% of nothing \u2014 and "
  + "it printed as '$3.46 more than selling', which collapsed a "
  + "cliff into a difference. Same arithmetic; this is its honest "
  + "shape.";

const THE_ENTRY_FEE_CHARGED =
  "The entry fee charged here is the venue's exact per-order "
  + "TAKER fee on the price the operator says they paid, computed "
  + "once on the whole order and rounded UP to the centicent (B8, "
  + "src.live.paper.order_fee_dollars). An entry that RESTED and "
  + "was lifted paid the maker rate instead (a quarter of it, "
  + "paper.MAKER_FEE_RATE); the map cannot tell which from the "
  + "price alone and charges the taker form, so `at_risk_dollars` "
  + "is exact for a crossed entry and an upper bound for a rested "
  + "one.";

const THE_FEE_IS_CHARGED =
  "THE FEE IS CHARGED PER LEVEL WALKED, EXACT AND ROUNDED UP, "
  + "THEN SUMMED. Each allocation is charged at ITS OWN price under "
  + "src.live.paper.order_fee_dollars \u2014 Decimal, ceil to the "
  + "centicent, computed on that allocation's contracts \u2014 and the "
  + "row's fee is the sum (src.live.paper.allocation_fees, V9.3 "
  + "eval F2). It is never one fee at the blended average price: "
  + "the general schedule is 0.07 x C x P x (1-P), non-linear in P, "
  + "so a single fee at the average UNDER-states a walk that spans "
  + "prices. A fraction that fills at one level pays exactly what "
  + "one order of that size at that price pays. src/execution.py's "
  + "float fee() is not used here (B8).";

const THE_LADDER_IS_THE =
  "THE LADDER IS THE YES-SIDE DEPTH CAPTURED WITH THE SAME QUOTE "
  + "ROW THE WHOLE-POSITION FIGURE READS \u2014 resting YES bids, best "
  + "(highest) first, exact provider price and size strings "
  + "preferred over the derived integers (V9 eval F7). Where no "
  + "depth was captured for that quote the ladder is the quote's "
  + "own top of book, and only that: one level, one size, and every "
  + "fraction it cannot hold refuses thin_bid. A level belonging to "
  + "ANOTHER quote row is never read \u2014 a second book is not this "
  + "book. A depth level is not a fresher fact than the quote it "
  + "rides on: staleness is the quote's and every level inherits "
  + "it.";

const THIN_CELL_FLOOR_NO =
  "thin_cell_floor: no grid measures WHICH SIDE scores the opener "
  + "\u2014 first_goal_timing partitions the corpus by first-goal MINUTE "
  + "and gap band, not by scorer \u2014 so the probability of THIS "
  + "branch arising (as opposed to the other side opening) is "
  + "refused, not split by guesswork. The figure beside it is the "
  + "probability of an opener by EITHER side in the window.";

const THIN_CELL_FLOOR_SCORELESS =
  "thin_cell_floor: scoreless_fav_decay/clean_11v11/gap_0_75/45 "
  + "is not a cell: grids-v1 measures scoreless_fav_decay for "
  + "gap_150plus, gap_200plus only \u2014 a HEAVY favourite \u2014 and this "
  + "fixture's band is 0-75. The cell was never measured and no "
  + "pooled or neighbouring one is substituted";

const THIN_CELL_FLOOR_SCORELESS_2 =
  "thin_cell_floor: scoreless_fav_decay/clean_11v11/gap_0_75/60 "
  + "is not a cell: grids-v1 measures scoreless_fav_decay for "
  + "gap_150plus, gap_200plus only \u2014 a HEAVY favourite \u2014 and this "
  + "fixture's band is 0-75. The cell was never measured and no "
  + "pooled or neighbouring one is substituted";

const REC_PE_FULL = {
    applies: true,
    rule: A_CLIP_IS_A,
    fractions: [
      {
        fraction: 0.25,
        label: "25%",
        contracts: "25",
        of_contracts: "100",
        executability: {
          consulted: [
            "no_bid",
            "thin_bid",
            "stale_quote"
          ],
          refused_under: []
        },
        obtainable: true,
        realises: {
          contracts: "25",
          average_price_dollars: "0.79",
          average_price_cents: 79.0,
          worst_level_price_dollars: "0.79",
          gross_dollars: "19.75",
          fee_dollars: "0.2904",
          fee_cents: 29.04,
          net_dollars: "19.4596",
          net_cents: 1945.96,
          levels_walked: 1,
          allocations: [
            {
              seq: 1,
              price: "0.79",
              qty: "25",
              fee: "0.2904"
            }
          ]
        },
        remains: {
          contracts: "75",
          settles_yes_dollars: "75.00",
          settles_no_dollars: "0.00",
          outcome_if_remainder_settles_yes_dollars: "94.4596",
          outcome_if_remainder_settles_no_dollars: "19.4596",
          expected_at_engine_read_dollars: "59.25",
          expected_at_engine_read_cents: 5925.0,
          expected_basis: CONTRACTS_X_THE_ENGINE,
          says: "75 contract(s) remain exposed, settling at $75.00 or $0.00"
        },
        matches_whole_position_exit: false,
        vs_whole_position: "NOT the whole-position figure: that prices 100 contract(s) in one order at the top of the book (net $77.84); this row nets $19.46 for 25 contract(s) across 1 level(s), -$58.38 against it. Two different trades.",
        says: "25% (25 of 100 contracts): the ladder pays 79.0c average across 1 level(s), fee $0.29, net $19.46; 75 contract(s) remain exposed, settling at $75.00 or $0.00"
      },
      {
        fraction: 0.5,
        label: "50%",
        contracts: "50",
        of_contracts: "100",
        executability: {
          consulted: [
            "no_bid",
            "thin_bid",
            "stale_quote"
          ],
          refused_under: []
        },
        obtainable: true,
        realises: {
          contracts: "50",
          average_price_dollars: "0.79",
          average_price_cents: 79.0,
          worst_level_price_dollars: "0.79",
          gross_dollars: "39.50",
          fee_dollars: "0.5807",
          fee_cents: 58.07,
          net_dollars: "38.9193",
          net_cents: 3891.93,
          levels_walked: 1,
          allocations: [
            {
              seq: 1,
              price: "0.79",
              qty: "50",
              fee: "0.5807"
            }
          ]
        },
        remains: {
          contracts: "50",
          settles_yes_dollars: "50.00",
          settles_no_dollars: "0.00",
          outcome_if_remainder_settles_yes_dollars: "88.9193",
          outcome_if_remainder_settles_no_dollars: "38.9193",
          expected_at_engine_read_dollars: "39.50",
          expected_at_engine_read_cents: 3950.0,
          expected_basis: CONTRACTS_X_THE_ENGINE,
          says: "50 contract(s) remain exposed, settling at $50.00 or $0.00"
        },
        matches_whole_position_exit: false,
        vs_whole_position: "NOT the whole-position figure: that prices 100 contract(s) in one order at the top of the book (net $77.84); this row nets $38.92 for 50 contract(s) across 1 level(s), -$38.92 against it. Two different trades.",
        says: "50% (50 of 100 contracts): the ladder pays 79.0c average across 1 level(s), fee $0.58, net $38.92; 50 contract(s) remain exposed, settling at $50.00 or $0.00"
      },
      {
        fraction: 0.75,
        label: "75%",
        contracts: "75",
        of_contracts: "100",
        executability: {
          consulted: [
            "no_bid",
            "thin_bid",
            "stale_quote"
          ],
          refused_under: []
        },
        obtainable: true,
        realises: {
          contracts: "75",
          average_price_dollars: "0.788",
          average_price_cents: 78.8,
          worst_level_price_dollars: "0.78",
          gross_dollars: "59.10",
          fee_dollars: "0.8770",
          fee_cents: 87.7,
          net_dollars: "58.2230",
          net_cents: 5822.3,
          levels_walked: 2,
          allocations: [
            {
              seq: 1,
              price: "0.79",
              qty: "60",
              fee: "0.6968"
            },
            {
              seq: 2,
              price: "0.78",
              qty: "15",
              fee: "0.1802"
            }
          ]
        },
        remains: {
          contracts: "25",
          settles_yes_dollars: "25.00",
          settles_no_dollars: "0.00",
          outcome_if_remainder_settles_yes_dollars: "83.2230",
          outcome_if_remainder_settles_no_dollars: "58.2230",
          expected_at_engine_read_dollars: "19.75",
          expected_at_engine_read_cents: 1975.0,
          expected_basis: CONTRACTS_X_THE_ENGINE,
          says: "25 contract(s) remain exposed, settling at $25.00 or $0.00"
        },
        matches_whole_position_exit: false,
        vs_whole_position: "NOT the whole-position figure: that prices 100 contract(s) in one order at the top of the book (net $77.84); this row nets $58.22 for 75 contract(s) across 2 level(s), -$19.62 against it. Two different trades.",
        says: "75% (75 of 100 contracts): the ladder pays 78.8c average across 2 level(s), fee $0.88, net $58.22; 25 contract(s) remain exposed, settling at $25.00 or $0.00"
      },
      {
        fraction: 1.0,
        label: "100%",
        contracts: "100",
        of_contracts: "100",
        executability: {
          consulted: [
            "no_bid",
            "thin_bid",
            "stale_quote"
          ],
          refused_under: []
        },
        obtainable: true,
        realises: {
          contracts: "100",
          average_price_dollars: "0.785",
          average_price_cents: 78.5,
          worst_level_price_dollars: "0.77",
          gross_dollars: "78.50",
          fee_dollars: "1.1812",
          fee_cents: 118.12,
          net_dollars: "77.3188",
          net_cents: 7731.88,
          levels_walked: 3,
          allocations: [
            {
              seq: 1,
              price: "0.79",
              qty: "60",
              fee: "0.6968"
            },
            {
              seq: 2,
              price: "0.78",
              qty: "30",
              fee: "0.3604"
            },
            {
              seq: 3,
              price: "0.77",
              qty: "10",
              fee: "0.1240"
            }
          ]
        },
        remains: {
          contracts: "0",
          settles_yes_dollars: "0.00",
          settles_no_dollars: "0.00",
          outcome_if_remainder_settles_yes_dollars: "77.3188",
          outcome_if_remainder_settles_no_dollars: "77.3188",
          says: "nothing remains exposed \u2014 the whole position is out"
        },
        matches_whole_position_exit: false,
        vs_whole_position: "NOT the whole-position figure: that prices 100 contract(s) in one order at the top of the book (net $77.84); this row nets $77.32 for 100 contract(s) across 3 level(s), -$0.52 against it. Two different trades.",
        says: "100% (100 of 100 contracts): the ladder pays 78.5c average across 3 level(s), fee $1.18, net $77.32; nothing remains exposed \u2014 the whole position is out"
      }
    ],
    fractions_priced: 4,
    book: {
      source: "yes_side_depth",
      quote_id: 7,
      captured_at: "2026-09-06T17:05:32+00:00",
      levels: [
        {
          price_dollars: "0.79",
          size: "60"
        },
        {
          price_dollars: "0.78",
          size: "30"
        },
        {
          price_dollars: "0.77",
          size: "50"
        }
      ],
      resting_total: "140",
      depth_levels_available: 3,
      levels_from_another_quote_dropped: 0,
      top_of_book: {
        bid_dollars: "0.79",
        size: "250"
      },
      best_level_matches_top_of_book: false,
      depth_read: null,
      basis: THE_LADDER_IS_THE
    },
    executability: {
      consulted: [
        "no_bid",
        "thin_bid",
        "stale_quote"
      ],
      order_basis: "position.REFUSAL_CODES' own order \u2014 the same three findings, the same codes and the same order the whole-position figure and the certainty premium consult",
      refused_under_by_fraction: {
        "25%": [],
        "50%": [],
        "75%": [],
        "100%": []
      },
      rule: CERTAIN_MEANS_OBTAINABLE_AND
    },
    fee_basis: THE_FEE_IS_CHARGED,
    whole_contracts: A_FRACTION_IS_PRICED,
    not_a_recommendation: IT_SHOWS_IT_DOES,
    common_case: A_THIN_OR_ABSENT
  };

const REC_PE_DEPTH_FAILED = {
    applies: true,
    rule: A_CLIP_IS_A,
    fractions: [
      {
        fraction: 0.25,
        label: "25%",
        contracts: "25",
        of_contracts: "100",
        executability: {
          consulted: [
            "no_bid",
            "thin_bid",
            "stale_quote"
          ],
          refused_under: []
        },
        obtainable: true,
        realises: {
          contracts: "25",
          average_price_dollars: "0.79",
          average_price_cents: 79.0,
          worst_level_price_dollars: "0.79",
          gross_dollars: "19.75",
          fee_dollars: "0.2904",
          fee_cents: 29.04,
          net_dollars: "19.4596",
          net_cents: 1945.96,
          levels_walked: 1,
          allocations: [
            {
              seq: 1,
              price: "0.79",
              qty: "25",
              fee: "0.2904"
            }
          ]
        },
        remains: {
          contracts: "75",
          settles_yes_dollars: "75.00",
          settles_no_dollars: "0.00",
          outcome_if_remainder_settles_yes_dollars: "94.4596",
          outcome_if_remainder_settles_no_dollars: "19.4596",
          expected_at_engine_read_dollars: "59.25",
          expected_at_engine_read_cents: 5925.0,
          expected_basis: CONTRACTS_X_THE_ENGINE,
          says: "75 contract(s) remain exposed, settling at $75.00 or $0.00"
        },
        matches_whole_position_exit: false,
        vs_whole_position: NOT_THE_WHOLE_POSITION,
        says: "25% (25 of 100 contracts): the ladder pays 79.0c average across 1 level(s), fee $0.29, net $19.46; 75 contract(s) remain exposed, settling at $75.00 or $0.00"
      },
      {
        fraction: 0.5,
        label: "50%",
        contracts: "50",
        of_contracts: "100",
        executability: {
          consulted: [
            "no_bid",
            "thin_bid",
            "stale_quote"
          ],
          refused_under: []
        },
        obtainable: true,
        realises: {
          contracts: "50",
          average_price_dollars: "0.79",
          average_price_cents: 79.0,
          worst_level_price_dollars: "0.79",
          gross_dollars: "39.50",
          fee_dollars: "0.5807",
          fee_cents: 58.07,
          net_dollars: "38.9193",
          net_cents: 3891.93,
          levels_walked: 1,
          allocations: [
            {
              seq: 1,
              price: "0.79",
              qty: "50",
              fee: "0.5807"
            }
          ]
        },
        remains: {
          contracts: "50",
          settles_yes_dollars: "50.00",
          settles_no_dollars: "0.00",
          outcome_if_remainder_settles_yes_dollars: "88.9193",
          outcome_if_remainder_settles_no_dollars: "38.9193",
          expected_at_engine_read_dollars: "39.50",
          expected_at_engine_read_cents: 3950.0,
          expected_basis: CONTRACTS_X_THE_ENGINE,
          says: "50 contract(s) remain exposed, settling at $50.00 or $0.00"
        },
        matches_whole_position_exit: false,
        vs_whole_position: NOT_THE_WHOLE_POSITION_2,
        says: "50% (50 of 100 contracts): the ladder pays 79.0c average across 1 level(s), fee $0.58, net $38.92; 50 contract(s) remain exposed, settling at $50.00 or $0.00"
      },
      {
        fraction: 0.75,
        label: "75%",
        contracts: "75",
        of_contracts: "100",
        executability: {
          consulted: [
            "no_bid",
            "thin_bid",
            "stale_quote"
          ],
          refused_under: [
            "thin_bid"
          ]
        },
        obtainable: false,
        refusal_code: "thin_bid",
        refused: "thin_bid: the 75% fraction (75 contract(s)) prints no figure: the ladder holds 60 contract(s) against the 75 this fraction asks for (60 resting across 1 level(s), source top_quote_only) \u2014 it cannot absorb this fraction at this tick, and the part it could absorb is not priced in its place",
        also_refused_under: null,
        refusals: {
          thin_bid: "thin_bid: the ladder holds 60 contract(s) against the 75 this fraction asks for (60 resting across 1 level(s), source top_quote_only) \u2014 it cannot absorb this fraction at this tick, and the part it could absorb is not priced in its place"
        },
        remains: {
          contracts: "100",
          says: "nothing is exited under this row; all 100 contract(s) remain exposed"
        },
        says: "75% (75 contracts): REFUSED thin_bid \u2014 no figure"
      },
      {
        fraction: 1.0,
        label: "100%",
        contracts: "100",
        of_contracts: "100",
        executability: {
          consulted: [
            "no_bid",
            "thin_bid",
            "stale_quote"
          ],
          refused_under: [
            "thin_bid"
          ]
        },
        obtainable: false,
        refusal_code: "thin_bid",
        refused: "thin_bid: the 100% fraction (100 contract(s)) prints no figure: the ladder holds 60 contract(s) against the 100 this fraction asks for (60 resting across 1 level(s), source top_quote_only) \u2014 it cannot absorb this fraction at this tick, and the part it could absorb is not priced in its place",
        also_refused_under: null,
        refusals: {
          thin_bid: "thin_bid: the ladder holds 60 contract(s) against the 100 this fraction asks for (60 resting across 1 level(s), source top_quote_only) \u2014 it cannot absorb this fraction at this tick, and the part it could absorb is not priced in its place"
        },
        remains: {
          contracts: "100",
          says: "nothing is exited under this row; all 100 contract(s) remain exposed"
        },
        says: "100% (100 contracts): REFUSED thin_bid \u2014 no figure"
      }
    ],
    fractions_priced: 2,
    book: {
      source: "top_quote_only",
      quote_id: 7,
      captured_at: "2026-09-06T17:08:12+00:00",
      levels: [
        {
          price_dollars: "0.79",
          size: "60"
        }
      ],
      resting_total: "60",
      depth_levels_available: 0,
      levels_from_another_quote_dropped: 0,
      top_of_book: {
        bid_dollars: "0.79",
        size: "60"
      },
      best_level_matches_top_of_book: true,
      depth_read: "the depth read raised: OperationalError('server closed the connection')",
      basis: THE_LADDER_IS_THE,
      depth_read_note: "the depth read for this quote FAILED, so the ladder is the quote's top of book alone \u2014 not because no depth exists, but because it could not be read. Every fraction the top cannot hold refuses thin_bid against a book this payload could not see in full."
    },
    executability: {
      consulted: [
        "no_bid",
        "thin_bid",
        "stale_quote"
      ],
      order_basis: "position.REFUSAL_CODES' own order \u2014 the same three findings, the same codes and the same order the whole-position figure and the certainty premium consult",
      refused_under_by_fraction: {
        "25%": [],
        "50%": [],
        "75%": [
          "thin_bid"
        ],
        "100%": [
          "thin_bid"
        ]
      },
      rule: CERTAIN_MEANS_OBTAINABLE_AND
    },
    fee_basis: THE_FEE_IS_CHARGED,
    whole_contracts: A_FRACTION_IS_PRICED,
    not_a_recommendation: IT_SHOWS_IT_DOES,
    common_case: A_THIN_OR_ABSENT
  };

const REC_PE_STALE = {
    applies: false,
    rule: A_CLIP_IS_A,
    fractions: [
      {
        fraction: 0.25,
        label: "25%",
        contracts: "25",
        of_contracts: "100",
        executability: {
          consulted: [
            "no_bid",
            "thin_bid",
            "stale_quote"
          ],
          refused_under: [
            "stale_quote"
          ]
        },
        obtainable: false,
        refusal_code: "stale_quote",
        refused: "stale_quote: the 25% fraction (25 contract(s)) prints no figure: no fraction is current. evaluate()'s own words: STALE QUOTE: captured 2400s ago (40.0 minutes), past the 600s ceiling. Every price figure in this payload is computed from that book and inherits its age; the market has had 2400s to move away from it.",
        also_refused_under: null,
        refusals: {
          stale_quote: STALE_QUOTE_NO_FRACTION
        },
        remains: {
          contracts: "100",
          says: "nothing is exited under this row; all 100 contract(s) remain exposed"
        },
        says: "25% (25 contracts): REFUSED stale_quote \u2014 no figure"
      },
      {
        fraction: 0.5,
        label: "50%",
        contracts: "50",
        of_contracts: "100",
        executability: {
          consulted: [
            "no_bid",
            "thin_bid",
            "stale_quote"
          ],
          refused_under: [
            "stale_quote"
          ]
        },
        obtainable: false,
        refusal_code: "stale_quote",
        refused: "stale_quote: the 50% fraction (50 contract(s)) prints no figure: no fraction is current. evaluate()'s own words: STALE QUOTE: captured 2400s ago (40.0 minutes), past the 600s ceiling. Every price figure in this payload is computed from that book and inherits its age; the market has had 2400s to move away from it.",
        also_refused_under: null,
        refusals: {
          stale_quote: STALE_QUOTE_NO_FRACTION
        },
        remains: {
          contracts: "100",
          says: "nothing is exited under this row; all 100 contract(s) remain exposed"
        },
        says: "50% (50 contracts): REFUSED stale_quote \u2014 no figure"
      },
      {
        fraction: 0.75,
        label: "75%",
        contracts: "75",
        of_contracts: "100",
        executability: {
          consulted: [
            "no_bid",
            "thin_bid",
            "stale_quote"
          ],
          refused_under: [
            "stale_quote"
          ]
        },
        obtainable: false,
        refusal_code: "stale_quote",
        refused: "stale_quote: the 75% fraction (75 contract(s)) prints no figure: no fraction is current. evaluate()'s own words: STALE QUOTE: captured 2400s ago (40.0 minutes), past the 600s ceiling. Every price figure in this payload is computed from that book and inherits its age; the market has had 2400s to move away from it.",
        also_refused_under: null,
        refusals: {
          stale_quote: STALE_QUOTE_NO_FRACTION
        },
        remains: {
          contracts: "100",
          says: "nothing is exited under this row; all 100 contract(s) remain exposed"
        },
        says: "75% (75 contracts): REFUSED stale_quote \u2014 no figure"
      },
      {
        fraction: 1.0,
        label: "100%",
        contracts: "100",
        of_contracts: "100",
        executability: {
          consulted: [
            "no_bid",
            "thin_bid",
            "stale_quote"
          ],
          refused_under: [
            "stale_quote"
          ]
        },
        obtainable: false,
        refusal_code: "stale_quote",
        refused: "stale_quote: the 100% fraction (100 contract(s)) prints no figure: no fraction is current. evaluate()'s own words: STALE QUOTE: captured 2400s ago (40.0 minutes), past the 600s ceiling. Every price figure in this payload is computed from that book and inherits its age; the market has had 2400s to move away from it.",
        also_refused_under: null,
        refusals: {
          stale_quote: STALE_QUOTE_NO_FRACTION
        },
        remains: {
          contracts: "100",
          says: "nothing is exited under this row; all 100 contract(s) remain exposed"
        },
        says: "100% (100 contracts): REFUSED stale_quote \u2014 no figure"
      }
    ],
    fractions_priced: 0,
    book: {
      source: "yes_side_depth",
      quote_id: 7,
      captured_at: "2026-09-06T16:25:52+00:00",
      levels: [
        {
          price_dollars: "0.79",
          size: "60"
        },
        {
          price_dollars: "0.78",
          size: "30"
        },
        {
          price_dollars: "0.77",
          size: "50"
        }
      ],
      resting_total: "140",
      depth_levels_available: 3,
      levels_from_another_quote_dropped: 0,
      top_of_book: {
        bid_dollars: "0.79",
        size: "250"
      },
      best_level_matches_top_of_book: false,
      depth_read: null,
      basis: THE_LADDER_IS_THE
    },
    executability: {
      consulted: [
        "no_bid",
        "thin_bid",
        "stale_quote"
      ],
      order_basis: "position.REFUSAL_CODES' own order \u2014 the same three findings, the same codes and the same order the whole-position figure and the certainty premium consult",
      refused_under_by_fraction: {
        "25%": [
          "stale_quote"
        ],
        "50%": [
          "stale_quote"
        ],
        "75%": [
          "stale_quote"
        ],
        "100%": [
          "stale_quote"
        ]
      },
      rule: CERTAIN_MEANS_OBTAINABLE_AND
    },
    fee_basis: THE_FEE_IS_CHARGED,
    whole_contracts: A_FRACTION_IS_PRICED,
    not_a_recommendation: IT_SHOWS_IT_DOES,
    common_case: A_THIN_OR_ABSENT,
    refusal_code: "stale_quote",
    refused: "stale_quote: no fraction of this position prints a figure \u2014 every row refuses (stale_quote); each names its own absence above"
  };

const REC_PE_TINY = {
    applies: true,
    rule: A_CLIP_IS_A,
    fractions: [
      {
        fraction: 0.25,
        label: "25%",
        contracts: "0",
        of_contracts: "3",
        executability: {
          consulted: [
            "no_bid",
            "thin_bid",
            "stale_quote"
          ],
          refused_under: []
        },
        obtainable: false,
        rounded_down_from: "0.75",
        rounding: A_FRACTION_IS_PRICED,
        no_whole_contract: "25% of 3 contract(s) is 0.75 of a contract \u2014 no whole contract, so there is no order here and nothing is priced. A FRACTION IS PRICED IN WHOLE CONTRACTS, ROUNDED DOWN. A quarter of a 3-contract position is 0.75 of a contract, and 0.75 of a contract is not an order this block will price: the row states that it holds no whole contract and prices nothing, rather than pricing a quantity the venue may not accept. The rounding is stated on every row it changes.",
        says: "25%: no whole contract to price; all 3 remain exposed"
      },
      {
        fraction: 0.5,
        label: "50%",
        contracts: "1",
        of_contracts: "3",
        executability: {
          consulted: [
            "no_bid",
            "thin_bid",
            "stale_quote"
          ],
          refused_under: []
        },
        obtainable: true,
        rounded_down_from: "1.5",
        rounding: A_FRACTION_IS_PRICED,
        realises: {
          contracts: "1",
          average_price_dollars: "0.79",
          average_price_cents: 79.0,
          worst_level_price_dollars: "0.79",
          gross_dollars: "0.79",
          fee_dollars: "0.0117",
          fee_cents: 1.17,
          net_dollars: "0.7783",
          net_cents: 77.83,
          levels_walked: 1,
          allocations: [
            {
              seq: 1,
              price: "0.79",
              qty: "1",
              fee: "0.0117"
            }
          ]
        },
        remains: {
          contracts: "2",
          settles_yes_dollars: "2.00",
          settles_no_dollars: "0.00",
          outcome_if_remainder_settles_yes_dollars: "2.7783",
          outcome_if_remainder_settles_no_dollars: "0.7783",
          expected_at_engine_read_dollars: "1.58",
          expected_at_engine_read_cents: 158.0,
          expected_basis: CONTRACTS_X_THE_ENGINE,
          says: "2 contract(s) remain exposed, settling at $2.00 or $0.00"
        },
        matches_whole_position_exit: false,
        vs_whole_position: "NOT the whole-position figure: that prices 3 contract(s) in one order at the top of the book (net $2.34); this row nets $0.78 for 1 contract(s) across 1 level(s), -$1.56 against it. Two different trades.",
        says: "50% (1 of 3 contracts): the ladder pays 79.0c average across 1 level(s), fee $0.01, net $0.78; 2 contract(s) remain exposed, settling at $2.00 or $0.00"
      },
      {
        fraction: 0.75,
        label: "75%",
        contracts: "2",
        of_contracts: "3",
        executability: {
          consulted: [
            "no_bid",
            "thin_bid",
            "stale_quote"
          ],
          refused_under: []
        },
        obtainable: true,
        rounded_down_from: "2.25",
        rounding: A_FRACTION_IS_PRICED,
        realises: {
          contracts: "2",
          average_price_dollars: "0.79",
          average_price_cents: 79.0,
          worst_level_price_dollars: "0.79",
          gross_dollars: "1.58",
          fee_dollars: "0.0233",
          fee_cents: 2.33,
          net_dollars: "1.5567",
          net_cents: 155.67,
          levels_walked: 1,
          allocations: [
            {
              seq: 1,
              price: "0.79",
              qty: "2",
              fee: "0.0233"
            }
          ]
        },
        remains: {
          contracts: "1",
          settles_yes_dollars: "1.00",
          settles_no_dollars: "0.00",
          outcome_if_remainder_settles_yes_dollars: "2.5567",
          outcome_if_remainder_settles_no_dollars: "1.5567",
          expected_at_engine_read_dollars: "0.79",
          expected_at_engine_read_cents: 79.0,
          expected_basis: CONTRACTS_X_THE_ENGINE,
          says: "1 contract(s) remain exposed, settling at $1.00 or $0.00"
        },
        matches_whole_position_exit: false,
        vs_whole_position: "NOT the whole-position figure: that prices 3 contract(s) in one order at the top of the book (net $2.34); this row nets $1.56 for 2 contract(s) across 1 level(s), -$0.78 against it. Two different trades.",
        says: "75% (2 of 3 contracts): the ladder pays 79.0c average across 1 level(s), fee $0.02, net $1.56; 1 contract(s) remain exposed, settling at $1.00 or $0.00"
      },
      {
        fraction: 1.0,
        label: "100%",
        contracts: "3",
        of_contracts: "3",
        executability: {
          consulted: [
            "no_bid",
            "thin_bid",
            "stale_quote"
          ],
          refused_under: []
        },
        obtainable: true,
        realises: {
          contracts: "3",
          average_price_dollars: "0.79",
          average_price_cents: 79.0,
          worst_level_price_dollars: "0.79",
          gross_dollars: "2.37",
          fee_dollars: "0.0349",
          fee_cents: 3.49,
          net_dollars: "2.3351",
          net_cents: 233.51,
          levels_walked: 1,
          allocations: [
            {
              seq: 1,
              price: "0.79",
              qty: "3",
              fee: "0.0349"
            }
          ]
        },
        remains: {
          contracts: "0",
          settles_yes_dollars: "0.00",
          settles_no_dollars: "0.00",
          outcome_if_remainder_settles_yes_dollars: "2.3351",
          outcome_if_remainder_settles_no_dollars: "2.3351",
          says: "nothing remains exposed \u2014 the whole position is out"
        },
        matches_whole_position_exit: true,
        vs_whole_position: "the same numbers as the whole-position figure: one level absorbs the whole position, so walking the ladder for all of it IS one order at the top of the book (net $2.34 both ways)",
        says: "100% (3 of 3 contracts): the ladder pays 79.0c average across 1 level(s), fee $0.03, net $2.34; nothing remains exposed \u2014 the whole position is out"
      }
    ],
    fractions_priced: 3,
    book: {
      source: "yes_side_depth",
      quote_id: 7,
      captured_at: "2026-09-06T17:08:12+00:00",
      levels: [
        {
          price_dollars: "0.79",
          size: "60"
        },
        {
          price_dollars: "0.78",
          size: "30"
        },
        {
          price_dollars: "0.77",
          size: "50"
        }
      ],
      resting_total: "140",
      depth_levels_available: 3,
      levels_from_another_quote_dropped: 0,
      top_of_book: {
        bid_dollars: "0.79",
        size: "250"
      },
      best_level_matches_top_of_book: false,
      depth_read: null,
      basis: THE_LADDER_IS_THE
    },
    executability: {
      consulted: [
        "no_bid",
        "thin_bid",
        "stale_quote"
      ],
      order_basis: "position.REFUSAL_CODES' own order \u2014 the same three findings, the same codes and the same order the whole-position figure and the certainty premium consult",
      refused_under_by_fraction: {
        "25%": [],
        "50%": [],
        "75%": [],
        "100%": []
      },
      rule: CERTAIN_MEANS_OBTAINABLE_AND
    },
    fee_basis: THE_FEE_IS_CHARGED,
    whole_contracts: A_FRACTION_IS_PRICED,
    not_a_recommendation: IT_SHOWS_IT_DOES,
    common_case: A_THIN_OR_ABSENT
  };

// THE ONE GRID WHOSE CLEAN FILTER IS ITS OWN AXIS
// (entry_map.FIRST_GOAL_TIMING_CLEAN_REFUSED, 2026-09-09). The map's
// first-goal figures are grids-v1's `all`; its other four grids read
// clean_11v11. The emitter hangs this same string on FOURTEEN nodes —
// the timing panel, each of its seven bin rows, each branch's composed
// tail, and once on the grids block — so a figure lifted out on its own
// still carries its provenance. Hoisted here for the same reason the
// other long prose is: the VALUE each key receives is byte-identical to
// what the emitter produced.
const CLEAN_VARIANT_REFUSED =
  "CLEAN VARIANT REFUSED FOR THIS GRID. The first-goal figures on "
  + "this map are grids-v1's `all` — every fixture in the corpus — "
  + "and the map's other four grids still read clean_11v11. "
  + "first_goal_timing is the one grid whose clean filter's WINDOW "
  + "END IS THE AXIS IT BINS: a fixture is kept if it was "
  + "eleven-a-side through its first goal, so bin '1-15' is "
  + "conditioned on no dismissal in about fifteen minutes and 'none' "
  + "on no dismissal in ninety. Retention falls monotonically across "
  + "the bins — 99.1% to 83.5% pooled, and a 12.9-20.7pp spread in "
  + "EVERY gap band this map serves (measured 2026-09-09 against the "
  + "shipped artifact) — so the clean sample is SHIFTED EARLY rather "
  + "than rescaled. Seven bins conditioned on seven different events "
  + "and normalised to sum to 100% are not a distribution, and a "
  + "caveat could not repair it here, because this map SUMS BINS: the "
  + "branch tails it prints are exactly the operation a 'read it as a "
  + "conditional' note would license. Reweighting by the per-bin "
  + "retention would rebuild the `all` counts that sit in the same "
  + "file, as an estimator with no honest Wilson band standing where "
  + "an exact number already is. And `all` is the question THIS map "
  + "asks: it is drawn at MINUTE 0 and uses this grid only for how "
  + "likely each state is to arise at all, before any dismissal is "
  + "known — conditioning that on 'no red before the opener' would be "
  + "conditioning on the future, which is OPEN-PROBLEMS #3's defect "
  + "and not its fix. `all` is the larger sample in every band and "
  + "clears the floor in all of them.";

const REC_MAP_MIXED = {
    version: "entry-map-v1",
    charter: "IT SHOWS; IT DOES NOT DECIDE (src/live/position.py)",
    a_map_not_a_verdict: A_MAP_NOT_A,
    not_a_signal: NO_VALIDATED_EDGE_THIS,
    no_response_window: M_MEASURED_NO_RESPONSE,
    drawn_from: "minute 0 \u2014 at purchase",
    fixture: {
      id: 1,
      competition_slug: "mls-2026"
    },
    position: {
      outcome_key: "home_win",
      side: "home",
      contracts: "100",
      price_paid: "0.46",
      gross_dollars: "46.00",
      entry_fee_dollars: "1.7388",
      at_risk_dollars: "47.7388",
      pays_if_your_side_wins_dollars: "100",
      max_gain_dollars: "52.2612",
      max_loss_dollars: "-47.7388",
      fee_model: "src.live.paper.order_fee_dollars",
      entry_fee_note: THE_ENTRY_FEE_CHARGED
    },
    grids: {
      variant: "clean_11v11",
      variant_by_grid: {
        first_goal_timing: "all",
        comeback_by_strength: "clean_11v11",
        scoreless_fav_decay: "clean_11v11",
        late_opener: "clean_11v11",
        equalizer_hazard: "clean_11v11"
      },
      variant_exception: CLEAN_VARIANT_REFUSED,
      min_n_floor: 100,
      floor_rule: ONE_FLOOR_FOR_EVERY
    },
    favourite: {
      fav_side: "home",
      fav_p: 0.72,
      band: "0-75",
      triple: {
        home: 0.72,
        draw: 0.18,
        away: 0.1
      },
      source: "test",
      read_from: "test"
    },
    red_card: {
      void: false,
      withdraws: false,
      withdrawal: null,
      witness: null,
      tape_note: NO_STATE_TAPE_ROW
    },
    match_now: {
      started: false,
      note: NEITHER_THE_FIXTURE_ROW
    },
    you_are: {
      role: "favourite",
      side: "home",
      says: "you hold the favourite (home)"
    },
    voided: false,
    branches: {
      favourite_opens_by_30: {
        state: "the favourite scores the opener at or before 30'",
        grid: "comeback_by_strength",
        opener: {
          role: "favourite",
          side: "home"
        },
        relation_to_you: "you score first",
        reached: {
          state: "an opener by either side at or before 30'",
          p_first_goal_percent: 52.0,
          p_first_goal_wilson_band_percent: [
            50.7,
            53.2
          ],
          n: 6226,
          k: 3235,
          composed_from: [
            "1-15",
            "16-30"
          ],
          source_cell: "first_goal_timing/all/bands/0-75/bins",
          variant: "all",
          clean_variant_refused: CLEAN_VARIANT_REFUSED,
          either_side: "by either side \u2014 the partition is by MINUTE, not by scorer",
          by_side: {
            refusal_code: "thin_cell_floor",
            refused: THIN_CELL_FLOOR_NO
          }
        },
        your_contract: {
          contract: "home",
          held: true,
          quantity: {
            quantity: "lower_bound_on_p_win",
            answers: "is this lead never levelled \u2014 a LOWER BOUND on P(win), not an estimate of it",
            quantity_key: "lower_bound_on_p_win",
            lower_bound_on_p_win: 0.511,
            lower_bound_on_p_win_percent: 51.1,
            n: 1709,
            lower_bound_on_p_win_wilson_band_percent: [
              48.7,
              53.4
            ],
            source_cell: "comeback_by_strength/clean_11v11/bands/0-75/fav_opener/equalized",
            note: "1 - P(equalised eventually | the favourite opens by 30'): P(this lead is NEVER levelled) \u2014 a LOWER BOUND on P(home wins), not an estimate of it. A lead levelled and restored fails this number and still wins the market",
            category_rule: A_HAZARD_AND_A
          }
        },
        dollars: {
          settles: {
            if_your_side_wins_dollars: "100",
            otherwise_dollars: "0"
          },
          pnl: {
            if_your_side_wins_dollars: "52.2612",
            otherwise_dollars: "-47.7388"
          },
          branches_not_averages: THE_CARD_SHOWS_AN,
          expected: {
            priced: false,
            quantity_key: "lower_bound_on_p_win",
            not_priced: "NOT PRICED. The held contract's number in this branch is a LOWER BOUND on P(win) \u2014 1 minus 'ever level again' \u2014 and an expectation priced off a bound would be the 2026-09-02 substitution in dollars. position.hold_expected_dollars refuses a HazardLowerBound by type and this module does not hand it one. The two settlement outcomes beside this are exact; the probability between them is bounded, not estimated.",
            category_rule: A_HAZARD_AND_A
          }
        }
      },
      underdog_opens_by_30: {
        state: "the underdog scores the opener at or before 30'",
        grid: "comeback_by_strength",
        opener: {
          role: "underdog",
          side: "away"
        },
        relation_to_you: "they score first",
        reached: {
          state: "an opener by either side at or before 30'",
          p_first_goal_percent: 52.0,
          p_first_goal_wilson_band_percent: [
            50.7,
            53.2
          ],
          n: 6226,
          k: 3235,
          composed_from: [
            "1-15",
            "16-30"
          ],
          source_cell: "first_goal_timing/all/bands/0-75/bins",
          variant: "all",
          clean_variant_refused: CLEAN_VARIANT_REFUSED,
          either_side: "by either side \u2014 the partition is by MINUTE, not by scorer",
          by_side: {
            refusal_code: "thin_cell_floor",
            refused: THIN_CELL_FLOOR_NO
          }
        },
        your_contract: {
          contract: "home",
          held: true,
          quantity: {
            quantity: "win_probability",
            answers: "does this side win the market",
            quantity_key: "p_win",
            p_win: 0.209,
            p_win_percent: 20.9,
            n: 1476,
            p_win_wilson_band_percent: [
              18.9,
              23.0
            ],
            source_cell: "comeback_by_strength/clean_11v11/bands/0-75/dog_opener/overturned",
            note: "P(overturned at FT | the underdog opens by 30') = P(home, the side that CONCEDED, is AHEAD at full time) \u2014 the trailing side's win probability, measured directly",
            category_rule: A_HAZARD_AND_A
          }
        },
        dollars: {
          settles: {
            if_your_side_wins_dollars: "100",
            otherwise_dollars: "0"
          },
          pnl: {
            if_your_side_wins_dollars: "52.2612",
            otherwise_dollars: "-47.7388"
          },
          branches_not_averages: THE_CARD_SHOWS_AN,
          expected: {
            quantity_key: "p_win",
            settlement_dollars: "20.900",
            settlement_dollars_wilson_band: [
              "18.9000",
              "23.0000"
            ],
            pnl_dollars: "-26.8388",
            pnl_dollars_wilson_band: [
              "-28.8388",
              "-24.7388"
            ],
            n: 1476,
            certainty_vs_mean: "This compares a CERTAIN amount against a MEAN. The exit figure is what the book pays now; the settlement figure is an expected value at the current read, and the position actually settles at $1.00 or $0.00. The difference says nothing about variance, and an operator who cares about the spread of outcomes is looking at a number that does not contain it."
          }
        }
      },
      still_0_0_at_45: {
        state: "no goal has been scored by minute 45",
        grid: "scoreless_fav_decay",
        minute: 45,
        relation_to_you: "nobody has scored \u2014 neither side is ahead",
        reached: {
          state: "no goal by minute 45 (first goal after 45', or none)",
          p_first_goal_percent: 31.2,
          p_first_goal_wilson_band_percent: [
            30.1,
            32.4
          ],
          n: 6226,
          k: 1945,
          composed_from: [
            "46-60",
            "61-75",
            "76-90+",
            "none"
          ],
          source_cell: "first_goal_timing/all/bands/0-75/bins",
          variant: "all",
          clean_variant_refused: CLEAN_VARIANT_REFUSED,
          either_side: "by either side \u2014 the partition is by MINUTE, not by scorer"
        },
        your_contract: {
          contract: "home",
          held: true,
          refusal_code: "thin_cell_floor",
          refused: THIN_CELL_FLOOR_SCORELESS
        },
        dollars: {
          settles: {
            if_your_side_wins_dollars: "100",
            otherwise_dollars: "0"
          },
          pnl: {
            if_your_side_wins_dollars: "52.2612",
            otherwise_dollars: "-47.7388"
          },
          branches_not_averages: THE_CARD_SHOWS_AN,
          expected: {
            refusal_code: "thin_cell_floor",
            refused: THIN_CELL_FLOOR_SCORELESS
          }
        }
      },
      still_0_0_at_60: {
        state: "no goal has been scored by minute 60",
        grid: "scoreless_fav_decay",
        minute: 60,
        relation_to_you: "nobody has scored \u2014 neither side is ahead",
        reached: {
          state: "no goal by minute 60 (first goal after 60', or none)",
          p_first_goal_percent: 19.9,
          p_first_goal_wilson_band_percent: [
            18.9,
            20.9
          ],
          n: 6226,
          k: 1238,
          composed_from: [
            "61-75",
            "76-90+",
            "none"
          ],
          source_cell: "first_goal_timing/all/bands/0-75/bins",
          variant: "all",
          clean_variant_refused: CLEAN_VARIANT_REFUSED,
          either_side: "by either side \u2014 the partition is by MINUTE, not by scorer"
        },
        your_contract: {
          contract: "home",
          held: true,
          refusal_code: "thin_cell_floor",
          refused: THIN_CELL_FLOOR_SCORELESS_2
        },
        dollars: {
          settles: {
            if_your_side_wins_dollars: "100",
            otherwise_dollars: "0"
          },
          pnl: {
            if_your_side_wins_dollars: "52.2612",
            otherwise_dollars: "-47.7388"
          },
          branches_not_averages: THE_CARD_SHOWS_AN,
          expected: {
            refusal_code: "thin_cell_floor",
            refused: THIN_CELL_FLOOR_SCORELESS_2
          }
        }
      }
    },
    refusals: {
      count_by_code: {
        thin_cell_floor: 17
      },
      total: 17,
      rule: EVERY_REFUSAL_HERE_CARRIES,
      codes: {
        thin_cell_floor: "the grid measured no quotable cell for this state, or measured one under its own n floor. THE TRUE MEANING OF THIS LABEL, and nothing else may borrow it"
      }
    }
  };

const REC_MAP_REFUSED = {
    version: "entry-map-v1",
    charter: "IT SHOWS; IT DOES NOT DECIDE (src/live/position.py)",
    a_map_not_a_verdict: A_MAP_NOT_A,
    not_a_signal: NO_VALIDATED_EDGE_THIS,
    no_response_window: M_MEASURED_NO_RESPONSE,
    drawn_from: "minute 0 \u2014 at purchase",
    fixture: {
      id: 1,
      competition_slug: "mls-2026"
    },
    position: {
      outcome_key: "home_win",
      side: "home",
      contracts: "100",
      price_paid: "0.46",
      gross_dollars: "46.00",
      entry_fee_dollars: "1.7388",
      at_risk_dollars: "47.7388",
      pays_if_your_side_wins_dollars: "100",
      max_gain_dollars: "52.2612",
      max_loss_dollars: "-47.7388",
      fee_model: "src.live.paper.order_fee_dollars",
      entry_fee_note: THE_ENTRY_FEE_CHARGED
    },
    grids: {
      variant: "clean_11v11",
      min_n_floor: 100,
      floor_rule: ONE_FLOOR_FOR_EVERY
    },
    favourite: {
      refusal_code: "thin_book",
      refused: "thin_book: no lock in this test"
    },
    red_card: {
      void: false,
      withdraws: false,
      withdrawal: null,
      witness: null,
      tape_note: NO_STATE_TAPE_ROW
    },
    match_now: {
      started: false,
      note: NEITHER_THE_FIXTURE_ROW
    },
    you_are: null,
    branches: {
      favourite_opens_by_30: {
        refusal_code: "thin_book",
        refused: "thin_book: every banded cell on this map conditions on the pre-kickoff favourite and its gap band, and none could be read \u2014 see favourite.refused"
      },
      underdog_opens_by_30: {
        refusal_code: "thin_book",
        refused: "thin_book: every banded cell on this map conditions on the pre-kickoff favourite and its gap band, and none could be read \u2014 see favourite.refused"
      },
      still_0_0_at_45: {
        refusal_code: "thin_book",
        refused: "thin_book: every banded cell on this map conditions on the pre-kickoff favourite and its gap band, and none could be read \u2014 see favourite.refused"
      },
      still_0_0_at_60: {
        refusal_code: "thin_book",
        refused: "thin_book: every banded cell on this map conditions on the pre-kickoff favourite and its gap band, and none could be read \u2014 see favourite.refused"
      }
    },
    refusals: {
      count_by_code: {
        thin_book: 6
      },
      total: 6,
      rule: EVERY_REFUSAL_HERE_CARRIES,
      codes: {
        thin_book: "a book needed to condition a measured cell is not there \u2014 for the leader arm that is the PRE-KICKOFF book, whose absence is the collector's own no-lock refusal"
      }
    }
  };

const REC_PE_SHARED_A = {
    applies: true,
    rule: A_CLIP_IS_A,
    fractions: [
      {
        fraction: 0.25,
        label: "25%",
        contracts: "25",
        of_contracts: "100",
        executability: {
          consulted: [
            "no_bid",
            "thin_bid",
            "stale_quote"
          ],
          refused_under: []
        },
        obtainable: true,
        realises: {
          contracts: "25",
          average_price_dollars: "0.79",
          average_price_cents: 79.0,
          worst_level_price_dollars: "0.79",
          gross_dollars: "19.75",
          fee_dollars: "0.2904",
          fee_cents: 29.04,
          net_dollars: "19.4596",
          net_cents: 1945.96,
          levels_walked: 1,
          allocations: [
            {
              seq: 1,
              price: "0.79",
              qty: "25",
              fee: "0.2904"
            }
          ]
        },
        remains: {
          contracts: "75",
          settles_yes_dollars: "75.00",
          settles_no_dollars: "0.00",
          outcome_if_remainder_settles_yes_dollars: "94.4596",
          outcome_if_remainder_settles_no_dollars: "19.4596",
          expected_at_engine_read_dollars: "59.25",
          expected_at_engine_read_cents: 5925.0,
          expected_basis: CONTRACTS_X_THE_ENGINE,
          says: "75 contract(s) remain exposed, settling at $75.00 or $0.00"
        },
        matches_whole_position_exit: false,
        vs_whole_position: NOT_THE_WHOLE_POSITION,
        says: "25% (25 of 100 contracts): the ladder pays 79.0c average across 1 level(s), fee $0.29, net $19.46; 75 contract(s) remain exposed, settling at $75.00 or $0.00",
        leg_consult: {
          positions_on_leg: 2,
          combined_contracts: "50",
          ladder_resting_total: "150",
          holds: true,
          says: "2 positions ask 50 contract(s) between them at 25% against 150 resting on the ladder \u2014 enough for all of them at this tick. Still priced independently; the ladder is still shared."
        }
      },
      {
        fraction: 0.5,
        label: "50%",
        contracts: "50",
        of_contracts: "100",
        executability: {
          consulted: [
            "no_bid",
            "thin_bid",
            "stale_quote"
          ],
          refused_under: []
        },
        obtainable: true,
        realises: {
          contracts: "50",
          average_price_dollars: "0.79",
          average_price_cents: 79.0,
          worst_level_price_dollars: "0.79",
          gross_dollars: "39.50",
          fee_dollars: "0.5807",
          fee_cents: 58.07,
          net_dollars: "38.9193",
          net_cents: 3891.93,
          levels_walked: 1,
          allocations: [
            {
              seq: 1,
              price: "0.79",
              qty: "50",
              fee: "0.5807"
            }
          ]
        },
        remains: {
          contracts: "50",
          settles_yes_dollars: "50.00",
          settles_no_dollars: "0.00",
          outcome_if_remainder_settles_yes_dollars: "88.9193",
          outcome_if_remainder_settles_no_dollars: "38.9193",
          expected_at_engine_read_dollars: "39.50",
          expected_at_engine_read_cents: 3950.0,
          expected_basis: CONTRACTS_X_THE_ENGINE,
          says: "50 contract(s) remain exposed, settling at $50.00 or $0.00"
        },
        matches_whole_position_exit: false,
        vs_whole_position: NOT_THE_WHOLE_POSITION_2,
        says: "50% (50 of 100 contracts): the ladder pays 79.0c average across 1 level(s), fee $0.58, net $38.92; 50 contract(s) remain exposed, settling at $50.00 or $0.00",
        leg_consult: {
          positions_on_leg: 2,
          combined_contracts: "100",
          ladder_resting_total: "150",
          holds: true,
          says: "2 positions ask 100 contract(s) between them at 50% against 150 resting on the ladder \u2014 enough for all of them at this tick. Still priced independently; the ladder is still shared."
        }
      },
      {
        fraction: 0.75,
        label: "75%",
        contracts: "75",
        of_contracts: "100",
        executability: {
          consulted: [
            "no_bid",
            "thin_bid",
            "stale_quote"
          ],
          refused_under: []
        },
        obtainable: true,
        realises: {
          contracts: "75",
          average_price_dollars: "0.788",
          average_price_cents: 78.8,
          worst_level_price_dollars: "0.78",
          gross_dollars: "59.10",
          fee_dollars: "0.8770",
          fee_cents: 87.7,
          net_dollars: "58.2230",
          net_cents: 5822.3,
          levels_walked: 2,
          allocations: [
            {
              seq: 1,
              price: "0.79",
              qty: "60",
              fee: "0.6968"
            },
            {
              seq: 2,
              price: "0.78",
              qty: "15",
              fee: "0.1802"
            }
          ]
        },
        remains: {
          contracts: "25",
          settles_yes_dollars: "25.00",
          settles_no_dollars: "0.00",
          outcome_if_remainder_settles_yes_dollars: "83.2230",
          outcome_if_remainder_settles_no_dollars: "58.2230",
          expected_at_engine_read_dollars: "19.75",
          expected_at_engine_read_cents: 1975.0,
          expected_basis: CONTRACTS_X_THE_ENGINE,
          says: "25 contract(s) remain exposed, settling at $25.00 or $0.00"
        },
        matches_whole_position_exit: false,
        vs_whole_position: "NOT the whole-position figure: that prices 100 contract(s) in one order at the top of the book (net $77.84, which the top cannot absorb \u2014 see thin_bid); this row nets $58.22 for 75 contract(s) across 2 level(s), -$19.62 against it. Two different trades.",
        says: "75% (75 of 100 contracts): the ladder pays 78.8c average across 2 level(s), fee $0.88, net $58.22; 25 contract(s) remain exposed, settling at $25.00 or $0.00",
        leg_consult: {
          positions_on_leg: 2,
          combined_contracts: "150",
          ladder_resting_total: "150",
          holds: true,
          says: "2 positions ask 150 contract(s) between them at 75% against 150 resting on the ladder \u2014 enough for all of them at this tick. Still priced independently; the ladder is still shared."
        }
      },
      {
        fraction: 1.0,
        label: "100%",
        contracts: "100",
        of_contracts: "100",
        executability: {
          consulted: [
            "no_bid",
            "thin_bid",
            "stale_quote"
          ],
          refused_under: [
            "thin_bid"
          ],
          refused_by: "shared_exit_book"
        },
        obtainable: false,
        remains: {
          contracts: "100",
          says: "nothing is exited under this row; all 100 contract(s) remain exposed"
        },
        matches_whole_position_exit: null,
        says: "100% (100 contracts): REFUSED thin_bid on a ladder shared by 2 positions \u2014 no figure",
        obtainable_alone: true,
        realises_alone_withdrawn: {
          contracts: "100",
          average_price_dollars: "0.786",
          average_price_cents: 78.6,
          worst_level_price_dollars: "0.78",
          gross_dollars: "78.60",
          fee_dollars: "1.1773",
          fee_cents: 117.73,
          net_dollars: "77.4227",
          net_cents: 7742.27,
          levels_walked: 2,
          allocations: [
            {
              seq: 1,
              price: "0.79",
              qty: "60",
              fee: "0.6968"
            },
            {
              seq: 2,
              price: "0.78",
              qty: "40",
              fee: "0.4805"
            }
          ]
        },
        vs_whole_position_alone: "NOT the whole-position figure: that prices 100 contract(s) in one order at the top of the book (net $77.84, which the top cannot absorb \u2014 see thin_bid); this row nets $77.42 for 100 contract(s) across 2 level(s), -$0.42 against it. Two different trades.",
        refusal_code: "thin_bid",
        refused: "thin_bid: the 100% row is WITHDRAWN on a leg held 2 times: 2 positions on home_win ask 200 contract(s) between them at this fraction against 150 resting on the ladder, and the ladder cannot pay them all. This row was priced as if this position were the only one on the leg; which of them the ladder pays first is not decided here."
      }
    ],
    fractions_priced: 3,
    book: {
      source: "yes_side_depth",
      quote_id: 7,
      captured_at: "2026-09-06T17:05:32+00:00",
      levels: [
        {
          price_dollars: "0.79",
          size: "60"
        },
        {
          price_dollars: "0.78",
          size: "90"
        }
      ],
      resting_total: "150",
      depth_levels_available: 2,
      levels_from_another_quote_dropped: 0,
      top_of_book: {
        bid_dollars: "0.79",
        size: "60"
      },
      best_level_matches_top_of_book: true,
      depth_read: null,
      basis: THE_LADDER_IS_THE
    },
    executability: {
      consulted: [
        "no_bid",
        "thin_bid",
        "stale_quote"
      ],
      order_basis: "position.REFUSAL_CODES' own order \u2014 the same three findings, the same codes and the same order the whole-position figure and the certainty premium consult",
      refused_under_by_fraction: {
        "25%": [],
        "50%": [],
        "75%": [],
        "100%": [
          "thin_bid"
        ]
      },
      rule: CERTAIN_MEANS_OBTAINABLE_AND
    },
    fee_basis: THE_FEE_IS_CHARGED,
    whole_contracts: A_FRACTION_IS_PRICED,
    not_a_recommendation: IT_SHOWS_IT_DOES,
    common_case: A_THIN_OR_ABSENT,
    withdrawn_on_shared_ladder: [
      "100%"
    ],
    withdrawn_on_shared_ladder_rule: "THE FRACTION ROWS READ THE LADDER, AND THE LADDER IS ONE POOL. partial_exit prices each position on its own against the yes-side depth, so on a leg held twice every fraction row on BOTH positions claimed `obtainable` against one shared ladder (S1, 2026-09-05: two 100% rows, 200 contracts, against 150 resting). This block asks the ladder the same question the whole-position leg asks the top of the book \u2014 can it pay every position this fraction at once \u2014 reading the ladder OFF THE POSITIONS' OWN partial_exit.book (no second reader), and where it cannot, each such row is withdrawn under thin_bid in the registry's own words. The 25% rows of two positions that fit together stand; which position the ladder pays first is not decided here."
  };

function component(key: string, value: number | null, unit: string,
                   kind: string, extra: Record<string, unknown> = {}) {
  const valueKey = `${key}_${kind === "level" ? "percent" : "per_90"}`;
  return {
    component: key, component_key: key,
    // THE VALUE RIDES UNDER A KEY THAT CARRIES ITS UNIT, and the block
    // names it. The fixture speaks the BACKEND's vocabulary — this is
    // live_read.COMPONENTS[key]["payload_key"], not a spelling invented
    // here, or the mock would certify a reader that cannot read the
    // real payload.
    value_key: valueKey,
    [valueKey]: value,
    kind, kind_meaning: kind === "rate"
      ? "an amount per unit of match time" : "a level, not an amount",
    unit,
    meaning: `${key} — persisted at the tick, decaying`,
    observed_seconds: 1440.0, observed_intervals: 12,
    note: null,
    no_composite_before_m1: NO_COMPOSITE,
    ...extra,
  };
}

/** live_read._Fold.read(), VERBATIM: the note a component carries when
 *  its denominator never moved. ONE wording shared by all four, which
 *  is why `_basis` can dedupe it into a single sentence on the row.
 *
 *  THE FILE THAT READS THIS USED TO WRITE ITS OWN. Beside every null
 *  component the strip printed "the provider did not send it, and
 *  missing is never zero" — a CAUSE, and on the live payload of
 *  2026-09-11 a false one: `states.counts` on the same response carried
 *  shots 6/7 and possession 42.5/57.5 for the fixture whose eight
 *  components were all null. The provider sent them. The reason was
 *  this sentence, on `read.sides.*.basis`, and no surface drew it. */
const NO_ELAPSED_TIME =
  "no elapsed match time observed yet — NULL, not a zero; input absent "
  + "on 12 tick(s)";

// live_read.BASELINE_IS_JOINED, VERBATIM off the emitter.
//
// It rode here as `baseline_is_not_built`, carrying a sentence saying
// the baseline "is not built", until 2026-09-08. Backend `6a3771d`
// renamed the key WITH the claim — the join exists now, M1's state-path
// rate table read at run time — and ../backend/tests/test_live_read.py
// asserts the old name is ABSENT from the payload. A fixture asserting
// the opposite of the emitter is the venue-bug shape: green tests
// certifying a reader that cannot read the real thing.
const BASELINE_IS_JOINED = "A COMPONENT IS A NUMBER, NOT A FINDING — AND SINCE "
  + "2026-09-08 IT CARRIES THE COMPARISON THAT LETS IT BECOME "
  + "ONE. The question that matters is whether a side is doing "
  + "MORE THAN A TRAILING SIDE NORMALLY DOES at this scoreline "
  + "and this minute — a trailing side always shoots more, that "
  + "is what trailing is. M1's state-path rate table answers it: "
  + "120 cells, lead(-2..2) x favourite x venue x minute bucket, "
  + "pooled prior 30, published by the 2026-09-07 re-run and READ "
  + "HERE AT RUN TIME from "
  + "results.<variant>.m<m>.state_path_rate_table by way of "
  + "design.state_path_key_order. Nothing is re-fitted, nothing "
  + "is interpolated, no cell is chosen locally, and a cell the "
  + "archive refused under its own exposure floor stays refused "
  + "by that name rather than being filled in from a neighbour. "
  + "THE GAIN IS BOUNDED AND THE BOUNDS ARE ON THIS SAME PAYLOAD: "
  + "the table was fitted against corpus Elo plus prior shot form "
  + "and never against the T-10 price "
  + "(price_baseline_unmeasured), the favourite coordinate this "
  + "plane can fix is price-native where M1's was Elo-native, and "
  + "the read beside the cell is a decaying rate across every "
  + "state its minutes crossed while the cell is one state's "
  + "average. 'Four on target in fifteen minutes' is now a "
  + "measurement of this match beside what the corpus ran in the "
  + "same cell; it is not yet a finding, and no arithmetic "
  + "between the two is done here.";

function side(name: string, over: Record<string, unknown> = {}) {
  return {
    side: name,
    captured_at: "2026-09-04T21:05:00Z",
    live_stat_snapshot_id: 9001,
    half_life_seconds: 600.0,
    observed_since: "2026-09-04T20:00:00Z",
    observed_from_kickoff: true,
    state: {
      side: name, minute: 65, score_home: 2, score_away: 1,
      goal_difference: name === "home" ? 1 : -1,
      score_state: name === "home" ? "leading" : "trailing",
      conditionable: true,
      read_version: "live-read-components-v1",
      half_life_seconds: 600.0, observed_from_kickoff: true,
      baseline_is_joined: BASELINE_IS_JOINED,
    },
    components: {
      shot_read: component("shot_read", 14.2, "shots per 90 match-minutes", "rate"),
      on_target_read: component("on_target_read", 5.6,
        "shots on target per 90 match-minutes", "rate"),
      corner_read: component("corner_read", 3.1,
        "corners per 90 match-minutes", "rate"),
      possession_read: component("possession_read", 58.4,
        "percent of possession", "level",
        { possession_is_distrusted: POSSESSION_DISTRUSTED }),
    },
    basis: "shot=12i/1440s on_target=12i/1440s corner=12i/1440s possession=12i/1440s",
    ...over,
  };
}

// --- M1: the clean case. Ahead, complete history, everything priced.
const AHEAD = {
  fixture_id: 101, competition_slug: "mls-2026",
  home: "Austin FC", away: "St. Louis City SC",
  state: {
    in_play: true, minute: 65, score_home: 2, score_away: 1,
    clock_display: "65'", match_state: "in", refusals: [],
    captured_at: "2026-09-04T21:05:00Z",
  },
  coverage: {
    monitored: true, complete_history: true,
    history: "declared before kickoff — the read spans the whole match "
      + "and nothing before it is missing",
    joined_phase: "pre_kickoff", joined_minute: null,
    unobserved_before_minute: null,
    watching_since: "2026-09-04T19:30:00Z",
    source: "manual",
    source_meaning: "a human declared this fixture watched; the set "
      + "carries selection bias by construction",
    actor: "son",
    no_history_is_not_quiet: NO_HISTORY_IS_NOT_QUIET,
  },
  read: {
    version: "live-read-v1", read_version: "live-read-components-v1",
    fixture_id: 101, monitored: true,
    coverage: { monitored: true, complete_history: true,
                no_history_is_not_quiet: NO_HISTORY_IS_NOT_QUIET },
    components_registry: {}, kinds: {},
    sides: { home: side("home"), away: side("away") },
  },
  positions: [{
    journal_entry: { bet_id: 41, outcome_key: "home_win",
      market_ticker: "KXMLSGAME-SAMPLE-ATX",
      stated_price_dollars: "0.46", stated_size: "100" },
    position: {
      outcome_key: "home_win", side: "home", size: "100",
      entry_price: 0.46, entry_cost_dollars: "46.00",
      entry_note: "THE ENTRY IS SUNK: what was paid is not a reason to "
        + "hold and not a reason to sell",
    },
    value_now_cents: 7784.0,
    value_at_settlement_cents: 7770.0,
    exit_is_obtainable: {
      obtainable: true,
      consulted: ["no_bid", "thin_bid", "stale_quote"],
      refusal_code: null, refused: null, withdrawn: [],
    },
    branch_view: {
      why: BRANCHES_NOT_AVERAGES,
      sell: {
        label: "sell into the live bid",
        branches: [{ outcome: "certain — the bid is hit at this tick",
                     probability: 1.0, percent: 100.0,
                     dollars: "77.84", cents: 7784.0 }],
        expectation_dollars: "77.84", expectation_cents: 7784.0,
        says: "selling is $77.84 with no branches — one outcome, net of "
          + "the exact per-order fee",
      },
      hold: {
        conditioned_grid: {
          label: "hold to settlement, conditioned grid cell",
          source: "grids-v2 equalizer_hazard, favourite arm",
          expectation_dollars: "77.70", expectation_cents: 7770.0,
          // RECORDED OFF `position.WinProbability.as_payload()`, not
          // written here. It rode as `{ kind, n, band }` until
          // 2026-09-09 — two invented key names — and the reader under
          // test spelled those same two, so the fixture and the reader
          // agreed with each other and neither agreed with the wire:
          // the band never drew in production and this file's own
          // NON-VACUITY assertion passed anyway. The emitter names the
          // category under `quantity`, declares where its number lives
          // in `quantity_key`, and names the interval FOR that
          // category — `<quantity_key>_wilson_band_percent` — so a
          // lower bound's band and an estimate's band can never be
          // lined up under one key. The map's own
          // `your_contract.quantity` fixture above was recorded
          // correctly all along, so this file carried both
          // vocabularies for one emitter.
          quantity: {
            quantity: "win_probability",
            answers: "does this contract settle YES",
            quantity_key: "p_win",
            p_win: 0.777, p_win_percent: 77.7,
            n: 2800,
            p_win_wilson_band_percent: [76.1, 79.2],
            source_cell: "grids-v2 equalizer_hazard, favourite arm",
          },
          branches: [
            { outcome: "settles YES — $1.00 a contract", probability: 0.777,
              percent: 77.7, dollars: "100.00", cents: 10000.0 },
            { outcome: "settles NO — $0.00 a contract", probability: 0.223,
              percent: 22.3, dollars: "0.00", cents: 0.0 },
          ],
          says: "holding is 77.7% of $100.00 and 22.3% of $0.00; the "
            + "expectation is $77.70, which is a figure the position "
            + "never actually pays",
          why: BRANCHES_NOT_AVERAGES,
        },
      },
    },
    certainty_premium: {
      applies: true,
      line: "65' · 2-1 home-away · holding home, 1 up · 100 contracts | "
        + "hold 77.7% x $100.00 expected $77.70 (n=2,800, [76.1, 79.2]) | "
        + "sell 79c bid, net certain $77.84 | taking it costs -$0.14 and "
        + "removes a 22.3% chance of $0",
      minute: 65, score: "2-1",
      held: { side: "home", goals_for: 2, goals_against: 1, state: "1 up",
              derived_from: "the two numbers printed beside it (2-1 "
                + "home-away) and the side held" },
      contracts: "100",
      cost_of_certainty_dollars: "-0.14",
      cost_of_certainty_cents: -14.0,
      cost_of_certainty_fraction_of_hold_ev: -0.0018,
      removes: { probability_of_zero: 0.223, percent: 22.3,
                 says: "selling removes a 22.3% chance of $0.00 and a "
                   + "77.7% chance of $100.00" },
      premium: { setting_fraction_of_hold_ev: 0.0,
                 cost_is_at_or_below_setting: true,
                 says: "the cost of certainty is -0.2% of hold EV, which "
                   + "is at or below the 0.0% premium this operator has set",
                 dial: "THE PREMIUM IS THE OPERATOR'S NUMBER, NOT A "
                   + "MODEL OUTPUT." },
      asymmetry: {
        rule: CERTAINTY_IS_ASYMMETRIC,
        position_is_ahead: true,
        protects: "gains", cannot_protect: "losses",
      },
      not_a_recommendation: "This states what the market pays to end the "
        + "exposure and what that costs against a measured base rate. It "
        + "is not a recommendation, it names no moment to do anything, "
        + "and the operator decides.",
    },
    // RECORDED: every fraction prices, the 100% row lands on the
    // whole-position figure and says so derived from the two numbers.
    partial_exit: REC_PE_FULL,
  }],
};

// --- M2: BEHIND, joined at 63', and a book that cannot absorb it.
// This is the 2026-09-02 shape: the equaliser has landed, the position
// is level-or-worse, and certainty has gone from -0.2% to expensive.
const BEHIND = {
  fixture_id: 202, competition_slug: "la-liga-2026",
  home: "Rayo Vallecano", away: "Getafe",
  state: {
    in_play: true, minute: 81, score_home: 2, score_away: 2,
    clock_display: "81'", match_state: "in",
    refusals: [{ code: "no_score",
      refused: "no_score: the tape carries no score for the away side's "
        + "latest tick — missing is never zero-zero" }],
  },
  coverage: {
    monitored: true, complete_history: false,
    history: "declared at phase 'in_play', minute 63. The tape before "
      + "that instant does not exist for this watch",
    joined_phase: "in_play", joined_minute: 63,
    joined_score_home: 2, joined_score_away: 1,
    unobserved_before_minute: 63,
    watching_since: "2026-09-04T21:03:00Z",
    source: "open_position",
    source_meaning: "the journal holds an open position on this fixture; "
      + "this set is mechanical and carries no selection bias",
    actor: "sync-positions",
    policy: "joined_in_play: this watch began after the ball was already "
      + "in play",
    policy_code: "joined_in_play",
    no_history_is_not_quiet: NO_HISTORY_IS_NOT_QUIET,
  },
  read: {
    version: "live-read-v1", read_version: "live-read-components-v1",
    fixture_id: 202, monitored: true,
    coverage: { monitored: true, complete_history: false,
                no_history_is_not_quiet: NO_HISTORY_IS_NOT_QUIET },
    components_registry: {}, kinds: {},
    sides: {
      home: side("home", {
        observed_from_kickoff: false,
        // live_read._basis, in its own order: version and half-life,
        // the join and its PARTIAL mark, the per-component window, the
        // names whose value is NULL, then the deduped notes. This is
        // where the reason for a null actually ships, and it is the
        // string the surface now draws instead of one of its own.
        basis: "live-read-components-v1 half_life=600s match-clock | "
          + "joined in_play PARTIAL | shot=12i/1440s on_target=12i/1440s "
          + "corner=0i/0s possession=12i/1440s | NULL: corner_read | "
          + NO_ELAPSED_TIME + " | " + NO_HISTORY_IS_NOT_QUIET,
        state: {
          side: "home", minute: 81, score_home: 2, score_away: 2,
          goal_difference: 0, score_state: "level", conditionable: true,
          read_version: "live-read-components-v1",
          half_life_seconds: 600.0, observed_from_kickoff: false,
          baseline_is_joined: BASELINE_IS_JOINED,
        },
        components: {
          shot_read: component("shot_read", 9.4,
            "shots per 90 match-minutes", "rate"),
          on_target_read: component("on_target_read", 2.1,
            "shots on target per 90 match-minutes", "rate"),
          // MISSING IS NEVER ZERO: the provider omitted wonCorners on
          // these ticks, so the column is NULL and the row says so —
          // and the PAYLOAD says WHY, in `_Fold.read()`'s own words,
          // with the observed window that produced it beside them. A
          // fold that never accumulated reports 0i/0s, NOT the 12i/1440s
          // its three siblings carry, which is the fixture speaking the
          // emitter's language rather than the reader's.
          corner_read: component("corner_read", null,
            "corners per 90 match-minutes", "rate", {
              observed_seconds: 0.0, observed_intervals: 0,
              note: NO_ELAPSED_TIME,
            }),
          possession_read: component("possession_read", 41.9,
            "percent of possession", "level",
            { possession_is_distrusted: POSSESSION_DISTRUSTED }),
        },
      }),
      away: side("away", {
        observed_from_kickoff: false,
        state: {
          side: "away", minute: null, score_home: 2, score_away: 2,
          goal_difference: 0, score_state: "level", conditionable: false,
          read_version: "live-read-components-v1",
          half_life_seconds: 600.0, observed_from_kickoff: false,
          baseline_is_joined: BASELINE_IS_JOINED,
          refusal_code: "no_minute",
          refusal: "no_minute: no minute was on the tape at this tick, "
            + "so this row cannot be placed in a minute-conditioned cell",
        },
      }),
    },
  },
  positions: [{
    journal_entry: { bet_id: 58, outcome_key: "home_win",
      market_ticker: "KXLALIGAGAME-SAMPLE-RAY",
      stated_price_dollars: "0.46", stated_size: "100" },
    position: {
      outcome_key: "home_win", side: "home", size: "100",
      entry_price: 0.46, entry_cost_dollars: "46.00",
      entry_note: "THE ENTRY IS SUNK",
    },
    // WITHDRAWN, not missing: card._withdraw_unobtainable_exit took it
    // because the book cannot absorb the position.
    value_now_cents: null,
    value_now_withdrawn: "thin_bid: the exit figure was withdrawn "
      + "because the bid cannot absorb this position",
    exit_is_obtainable: {
      obtainable: false,
      consulted: ["no_bid", "thin_bid", "stale_quote"],
      refusal_code: "thin_bid",
      refused: "thin_bid: THIN BID: 3 contract(s) resting at the top of "
        + "the book against a position of 100",
      withdrawn: ["value_now_cents", "arithmetic.exit"],
      rule: "a figure the book will not pay is withdrawn, not qualified",
    },
    thin_bid: {
      finding: "THIN BID: 3 contract(s) resting at the top of the book "
        + "against a position of 100. What is executable AT THIS TICK is "
        + "3 contract(s) for 38.7c net.",
      top_of_book_size: "3", position_size: "100",
    },
    branch_view: {
      why: BRANCHES_NOT_AVERAGES,
      sell: {
        refused: "thin_bid: the bid cannot absorb this position, so the "
          + "exit side has no CERTAIN figure for it. Showing the whole "
          + "position at the top of the book would state a certainty the "
          + "operator cannot obtain, and no clip is priced in its place "
          + "— no clip enters this branch; a clip is a different trade "
          + "under partial_exit.",
        refusal_code: "thin_bid",
        certain_means_obtainable: "CERTAIN MEANS OBTAINABLE",
      },
      hold: {
        conditioned_grid: {
          refused: "thin_book: the leader-conditioned cell needs to know "
            + "whether the side ahead was the favourite AT KICKOFF, and "
            + "this row cannot say",
          refusal_code: "thin_book",
        },
      },
    },
    certainty_premium: {
      applies: false,
      refused: "thin_bid: the bid cannot absorb this position, so no "
        + "CERTAIN figure exists for it.",
      refusal_code: "thin_bid",
      asymmetry: {
        rule: CERTAINTY_IS_ASYMMETRIC,
        position_is_ahead: false,
        protects: "gains", cannot_protect: "losses",
        finding: "THIS POSITION IS NOT AHEAD (side home, score 2-2). The "
          + "certainty premium is at its most expensive here and is "
          + "least able to help: the fee peaks at 50c and the spread is "
          + "a fixed number of cents, so both are largest in proportion "
          + "exactly when the position is cheap. Nothing in this block "
          + "is downside protection.",
      },
      premium: { setting_fraction_of_hold_ev: 0.0,
                 says: "no cost can be expressed while the exit refuses",
                 dial: "THE PREMIUM IS THE OPERATOR'S NUMBER" },
    },
    exposure: {
      applies: false,
      refused: "thin_cell_floor: the grid measured no quotable cell for "
        + "2-2 at 81' with this side chasing",
      refusal_code: "thin_cell_floor",
    },
    // RECORDED: the depth read FAILED, so the ladder is the quote's top
    // of book alone — named as a read failure, never folded into "no
    // depth" — and the two fractions the top cannot hold refuse.
    partial_exit: REC_PE_DEPTH_FAILED,
  }],
};

// --- M3: a red card, a one-sided book, a stale quote, and NO asymmetry
// block at all — the fail-closed case for G1.
const UNKNOWN_SIDE = {
  fixture_id: 303, competition_slug: "epl-2026",
  home: "Brentford", away: "Everton",
  state: {
    in_play: true, minute: null, score_home: 1, score_away: 1,
    clock_display: "HT", match_state: "in",
    refusals: [{ code: "not_in_play",
      refused: "not_in_play: the tape row is not an in-play state, so "
        + "there is no minute and no live scoreline to condition on" }],
  },
  coverage: {
    monitored: true, complete_history: true,
    history: "declared before kickoff",
    joined_phase: "pre_kickoff", source: "manual", actor: "son",
    no_history_is_not_quiet: NO_HISTORY_IS_NOT_QUIET,
  },
  read: {
    version: "live-read-v1", read_version: "live-read-components-v1",
    fixture_id: 303, monitored: true,
    coverage: { monitored: true, complete_history: true,
                no_history_is_not_quiet: NO_HISTORY_IS_NOT_QUIET },
    components_registry: {}, kinds: {}, sides: {},
    words: "no component read has been persisted for this fixture. That "
      + "is a fixture nobody declared, or one whose tape has not yet "
      + "carried an in-play tick under its watch — it is not a match in "
      + "which nothing has happened",
  },
  positions: [{
    journal_entry: { bet_id: 77, outcome_key: "away_win",
      stated_price_dollars: "0.31", stated_size: "40" },
    position: {
      outcome_key: "away_win", side: "away", size: "40",
      entry_price: 0.31, entry_cost_dollars: "12.40",
      entry_note: "THE ENTRY IS SUNK",
    },
    value_now_cents: null,
    exit_is_obtainable: {
      obtainable: false, consulted: ["no_bid", "thin_bid", "stale_quote"],
      refusal_code: "no_bid",
      refused: "no_bid: the book is one-sided and nothing is resting on "
        + "the buy side",
      withdrawn: ["value_now_cents", "arithmetic.exit"],
    },
    no_bid: {
      finding: "NO BID. The book is one-sided: an ask of $0.34 and "
        + "nothing resting on the buy side. This position CANNOT BE "
        + "EXITED at any price at this tick — that is the finding, not a "
        + "missing number, and the ask is never substituted for it.",
      ask: 0.34,
    },
    stale_quote: {
      finding: "computed from a STALE book: the bid was captured 412s "
        + "ago, past the 120s ceiling",
      age_seconds: 412, ceiling_seconds: 120,
    },
    red_card_void: {
      refused: "dismissal: a red card has been seen at 58', so every "
        + "grid-derived number voids from first sighting",
      refusal_code: "dismissal",
    },
    branch_view: {
      why: BRANCHES_NOT_AVERAGES,
      sell: {
        refused: "no_bid: there is no executable bid at this tick, so "
          + "the exit side has no branch and no certain figure.",
        refusal_code: "no_bid",
      },
      hold: {
        conditioned_grid: {
          refused: "dismissal: a red card has been seen; every "
            + "grid-derived number voids from first sighting",
          refusal_code: "dismissal",
        },
      },
    },
    // NO `asymmetry` KEY AT ALL — the fail-closed case. The strip must
    // not read a missing block as "ahead".
    certainty_premium: {
      applies: false,
      refused: "no_bid: there is no executable bid at this tick, so the "
        + "market is offering no certainty to buy.",
      refusal_code: "no_bid",
    },
    // RECORDED: a book past the age ceiling — EVERY fraction refuses and
    // not one of them prints a figure.
    partial_exit: REC_PE_STALE,
  }],
};

// --- M4: DECLARED, NOT YET KICKED OFF. The minute-0 map's own case:
// the position was taken at purchase, the map is drawn from minute 0,
// and no ball has been kicked — which is the payload's OWN answer under
// `match_now`, from the tape and the fixture row, never from a clock in
// the browser. The read has persisted nothing because there is nothing
// in play to persist, and that is said rather than drawn as quiet.
const NOT_STARTED = {
  fixture_id: 404, competition_slug: "mls-2026",
  home: "Portland Timbers", away: "Seattle Sounders FC",
  state: {
    in_play: false, minute: null, score_home: null, score_away: null,
    clock_display: null, match_state: "pre",
    captured_at: "2026-09-06T17:00:00Z",
    refusals: [
      { code: "not_in_play",
        refused: "not_in_play: the tape row is not an in-play state, so "
          + "there is no minute and no live scoreline to condition on" },
      { code: "no_score",
        refused: "no_score: the tape carries no score for this tick — "
          + "missing is never zero-zero" },
    ],
  },
  coverage: {
    monitored: true, complete_history: true,
    history: "declared before kickoff — the read spans the whole match "
      + "and nothing before it is missing",
    joined_phase: "pre_kickoff", joined_minute: null,
    unobserved_before_minute: null,
    watching_since: "2026-09-06T15:00:00Z",
    source: "open_position",
    source_meaning: "the journal holds an open position on this fixture; "
      + "this set is mechanical and carries no selection bias",
    actor: "sync-positions",
    no_history_is_not_quiet: NO_HISTORY_IS_NOT_QUIET,
  },
  read: {
    version: "live-read-v1", read_version: "live-read-components-v1",
    fixture_id: 404, monitored: true,
    coverage: { monitored: true, complete_history: true,
                no_history_is_not_quiet: NO_HISTORY_IS_NOT_QUIET },
    components_registry: {}, kinds: {}, sides: {},
    words: "no component read has been persisted for this fixture. That "
      + "is a fixture nobody declared, or one whose tape has not yet "
      + "carried an in-play tick under its watch — it is not a match in "
      + "which nothing has happened",
  },
  positions: [{
    journal_entry: { bet_id: 84, outcome_key: "home_win",
      market_ticker: "KXMLSGAME-SAMPLE-POR",
      stated_price_dollars: "0.46", stated_size: "100" },
    position: {
      outcome_key: "home_win", side: "home", size: "100",
      entry_price: 0.46, entry_cost_dollars: "46.00",
      entry_note: "THE ENTRY IS SUNK",
    },
    value_now_cents: null,
    value_now_withdrawn: "not_in_play: nothing is priced off a book "
      + "before kickoff on this surface",
    // RECORDED. Band 0-75: the two opener branches price (one of them a
    // WIN probability, the other a LOWER BOUND — they are not the same
    // quantity and never share a bar), and the two scoreless branches
    // refuse thin_cell_floor because scoreless_fav_decay measures a
    // HEAVY favourite only. No neighbouring cell is substituted.
    entry_map: REC_MAP_MIXED,
    // NO `partial_exit` KEY AT ALL — the absent-block case. Absent is
    // not "no clip is obtainable" and the strip must say which it is.
    certainty_premium: {
      applies: false,
      refused: "not_in_play: the tape row is not an in-play state, so "
        + "there is no minute and no live scoreline to condition on",
      refusal_code: "not_in_play",
      asymmetry: {
        rule: CERTAINTY_IS_ASYMMETRIC,
        position_is_ahead: null,
        protects: "gains", cannot_protect: "losses",
      },
    },
  }, {
    journal_entry: { bet_id: 85, outcome_key: "draw",
      stated_price_dollars: "0.27", stated_size: "3" },
    position: {
      outcome_key: "draw", side: "draw", size: "3",
      entry_price: 0.27, entry_cost_dollars: "0.81",
      entry_note: "THE ENTRY IS SUNK",
    },
    value_now_cents: null,
    // RECORDED on a 3-contract position: 25% of 3 is 0.75 of a contract,
    // which is not an order this block will price. The row says so in
    // its own words and BORROWS NO REGISTRY CODE for it — a fraction of
    // a contract is arithmetic about the position, not a finding about
    // the book.
    partial_exit: REC_PE_TINY,
    certainty_premium: {
      applies: false,
      refused: "not_in_play: the tape row is not an in-play state, so "
        + "there is no minute and no live scoreline to condition on",
      refusal_code: "not_in_play",
      asymmetry: {
        rule: CERTAINTY_IS_ASYMMETRIC,
        position_is_ahead: null,
        protects: "gains", cannot_protect: "losses",
      },
    },
  }],
};

// --- M5: ONE LEG HELD TWICE. The ladder is one pool: 60@79c + 90@78c =
// 150 resting against two 100-contract positions on home_win. The 25/50
// /75 rows fit together and stand; the two 100% rows ask 200 between
// them and are WITHDRAWN in place by card._shared_exit_book, each
// keeping what it would have realised alone under its own key. And the
// map refuses outright here: no pre-kickoff favourite could be read, so
// every banded cell on it refuses thin_book rather than banding off the
// live book.
const SHARED_LEG = {
  fixture_id: 505, competition_slug: "epl-2026",
  home: "Arsenal", away: "Aston Villa",
  state: {
    in_play: false, minute: null, score_home: null, score_away: null,
    clock_display: null, match_state: "pre",
    captured_at: "2026-09-06T17:00:00Z",
    refusals: [{ code: "not_in_play",
      refused: "not_in_play: the tape row is not an in-play state, so "
        + "there is no minute and no live scoreline to condition on" }],
  },
  coverage: {
    monitored: true, complete_history: true,
    history: "declared before kickoff",
    joined_phase: "pre_kickoff", source: "open_position",
    actor: "sync-positions",
    no_history_is_not_quiet: NO_HISTORY_IS_NOT_QUIET,
  },
  read: {
    version: "live-read-v1", read_version: "live-read-components-v1",
    fixture_id: 505, monitored: true,
    coverage: { monitored: true, complete_history: true,
                no_history_is_not_quiet: NO_HISTORY_IS_NOT_QUIET },
    components_registry: {}, kinds: {}, sides: {},
    words: "no component read has been persisted for this fixture. That "
      + "is a fixture nobody declared, or one whose tape has not yet "
      + "carried an in-play tick under its watch — it is not a match in "
      + "which nothing has happened",
  },
  positions: [1, 2].map((n) => ({
    journal_entry: { bet_id: 90 + n, outcome_key: "home_win",
      stated_price_dollars: "0.46", stated_size: "100" },
    position: {
      outcome_key: "home_win", side: "home", size: "100",
      entry_price: 0.46, entry_cost_dollars: "46.00",
      entry_note: "THE ENTRY IS SUNK",
    },
    value_now_cents: null,
    partial_exit: REC_PE_SHARED_A,
    entry_map: REC_MAP_REFUSED,
    certainty_premium: {
      applies: false,
      refused: "not_in_play: the tape row is not an in-play state, so "
        + "there is no minute and no live scoreline to condition on",
      refusal_code: "not_in_play",
      asymmetry: {
        rule: CERTAINTY_IS_ASYMMETRIC,
        position_is_ahead: null,
        protects: "gains", cannot_protect: "losses",
      },
    },
  })),
};

// THE RECORDED PAYLOADS STAY v1 AND ARE NOT REWRITTEN IN PLACE. They
// are the shape this route was recorded emitting; `open`/`openSettled`
// serve them through the route's own hoist (`toV2`), and the handful of
// tests that must see v1 on the wire serve them AS SENT. Editing the
// version here instead would have left this file with no recorded copy
// of the shape production still answers with.
const STRIP = {
  version: WATCHED_STRIP_V1,
  generated_at: "2026-09-04T21:05:11Z",
  matches: [AHEAD, BEHIND, UNKNOWN_SIDE, NOT_STARTED, SHARED_LEG],
  monitored_by_source: { manual: [101, 303], open_position: [202, 404, 505] },
  open_positions_not_monitored: [],
  refusal_codes: REFUSAL_CODES,
  policy_codes: POLICY_CODES,
};

const EMPTY = {
  version: WATCHED_STRIP_V1,
  generated_at: "2026-09-04T12:00:00Z",
  matches: [],
  monitored_by_source: { manual: [], open_position: [] },
  open_positions_not_monitored: [],
  refusal_codes: REFUSAL_CODES,
  policy_codes: POLICY_CODES,
};

// ------------------------------------------------------------- helpers

type Page = import("@playwright/test").Page;

const STRIP_URL = "/api/bet-suggester/watched-strip";

/** A recorded payload, as #129's route now emits it: the standing
 *  prose hoisted onto `standing_blocks` and the version at v2. Every
 *  helper below serves through this, so the DEFAULT shape under test is
 *  the one production will answer with. A body that is not an object —
 *  a 404 detail, a bare string — is served as it is. */
const asV2 = (b: unknown): unknown =>
  b != null && typeof b === "object" && !Array.isArray(b)
    ? toV2(b as object) : b;

async function routes(page: Page, strip: unknown, status = 200) {
  await routesAsSent(page, asV2(strip), status);
}

/** THE PAYLOAD EXACTLY AS WRITTEN — no hoist, no version rewritten.
 *
 *  For the tests that are ABOUT the version string, and for the v1
 *  payload production answers with today: this frontend ships before
 *  #129 merges and the two repositories deploy independently, so there
 *  is a window in which a v1 backend feeds a v2 client. A helper that
 *  quietly upgraded every fixture would leave that window untested. */
async function routesAsSent(page: Page, strip: unknown, status = 200) {
  await page.route("**/api/picker/board**", (r) => r.fulfill(json(BOARD)));
  await page.route("**/api/picker/review**", (r) => r.fulfill(json(REVIEW)));
  if (strip !== undefined) {
    await page.route(`**${STRIP_URL}**`,
      (r) => r.fulfill(json(strip, status)));
  }
}

/** THE COLLAPSE IS A DISPLAY DISCLOSURE, AND THESE SPECS ASSERT
 *  CONTENT. Since 2026-09-06 every declared match whose state block
 *  does NOT say in_play is drawn inside one `<details>` — the record is
 *  untouched, the backend still sends all of them and this surface
 *  still renders all of them, but a closed disclosure hides the cards
 *  from a visibility assertion. So both entry helpers OPEN it, and the
 *  collapse itself is pinned by its own tests below ("the not-in-play
 *  group is COLLAPSED …") rather than by every assertion in this file
 *  accidentally depending on it. */
async function expandCollapsed(page: Page) {
  // The response has landed; React may not have committed yet. A bare
  // count() here would read 0 for the wrong reason and every later
  // visibility assertion would fail against a closed disclosure.
  await page.getByTestId("watched-collapsed")
    .first().waitFor({ state: "attached", timeout: 3000 })
    .catch(() => { /* no collapsed group on this payload */ });
  const d = page.getByTestId("watched-collapsed");
  if (await d.count() === 0) return;
  if (await d.first().getAttribute("data-open") === "true") return;
  // DIRECT CHILD ONLY. Every card inside this group now carries its
  // own <details> for method, definitions and refusals, so a descendant
  // `summary` here matches the group's summary AND each card's.
  await d.first().locator("> summary").click();
  await expect(d.first()).toHaveAttribute("data-open", "true");
}

/** THE CARD'S ONE DISCLOSURE, OPENED — for the same reason
 *  `expandCollapsed` exists.
 *
 *  Since the live card was rebuilt, everything that is a DEFINITION
 *  rather than a figure — a refusal's own sentence, the registry's
 *  gloss on its name, the standing rules the payload writes on every
 *  block — lives inside one <details> per card. The operator asked for
 *  that: "a refusal renders ONCE, as a short chip, its sentence behind
 *  a disclosure", and "method and definitions move behind one
 *  disclosure per card". These specs assert CONTENT, so they open it,
 *  and the collapse itself is pinned by its own tests rather than by
 *  every assertion in this file accidentally depending on it. */
async function openNotes(page: Page) {
  const d = page.getByTestId("watched-card-notes");
  await d.first().waitFor({ state: "attached", timeout: 3000 })
    .catch(() => { /* no card on this payload carries notes */ });
  const n = await d.count();
  for (let i = 0; i < n; i += 1) {
    const one = d.nth(i);
    if (await one.evaluate((e) => (e as HTMLDetailsElement).open)) continue;
    await one.locator("> summary").click();
  }
}

async function open(page: Page, strip: unknown, status = 200) {
  const at = stripSurface();
  await routes(page, strip, status);
  const settled = page.waitForResponse(
    (r) => r.url().includes(STRIP_URL)).catch(() => null);
  await page.goto(at);
  await settled;
  await expandCollapsed(page);
  await openNotes(page);
}

/** `open`, with the payload served EXACTLY as written — see
 *  `routesAsSent`. */
async function openAsSent(page: Page, strip: unknown, status = 200) {
  const at = stripSurface();
  await routesAsSent(page, strip, status);
  const settled = page.waitForResponse(
    (r) => r.url().includes(STRIP_URL)).catch(() => null);
  await page.goto(at);
  await settled;
  await expandCollapsed(page);
  await openNotes(page);
}

/** Open the board and wait until the strip has DECIDED.
 *
 *  `toHaveCount(0)` is VACUOUS on a client-fetched component: it passes
 *  the instant the page loads, before the request has even resolved, so
 *  an absence assertion written that way is true for the wrong reason.
 *  The mutation pass caught exactly this — deleting the absence rule
 *  outright left three guards GREEN, including this one. So every
 *  assertion that something is NOT on the page first waits for the
 *  strip's own response and lets React commit.
 *
 *  Returns the response, so a test can also pin WHY it was absent (a
 *  404 from the route that does not exist yet is a different absence
 *  from an empty watchlist). */
async function openSettled(page: Page, strip: unknown, status = 200) {
  const at = stripSurface();
  await routes(page, strip, status);
  const settled = page.waitForResponse((r) => r.url().includes(STRIP_URL));
  await page.goto(at);
  const resp = await settled;
  await page.waitForTimeout(1000);
  await expandCollapsed(page);
  await openNotes(page);
  return resp;
}

const strip = (page: Page) => page.getByTestId("watched-strip");
/** The one disclosure a card carries: method, definitions, and every
 *  refusal's own sentence with the registry's gloss on its name. */
const notes = (page: Page, fixture: number) =>
  match(page, fixture).getByTestId("watched-card-notes");
const match = (page: Page, fixture: number) =>
  page.locator(`[data-testid="watched-match"][data-fixture="${fixture}"]`);

/** Every refusal code the SERVED payload carries, wherever it carries
 *  one. Derived by walking the payload — this is what the surface must
 *  name, and it is never a list typed out beside the assertion. */
function codesIn(node: unknown, found = new Set<string>()): Set<string> {
  if (Array.isArray(node)) {
    for (const x of node) codesIn(x, found);
    return found;
  }
  if (node && typeof node === "object") {
    for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
      // `refusal_codes` is the REGISTRY riding on the payload (every
      // code, defined) — not a claim that any of them fired here.
      if (k === "refusal_codes") continue;
      if ((k === "refusal_code" || k === "code") && typeof v === "string" && v) {
        found.add(v);
        continue;
      }
      // THE SECOND SHAPE, and leaving it out is what let a crippled
      // registry walk stay green: an executability finding rides under
      // its OWN registry name at the top of a position (`no_bid`,
      // `thin_bid`, `stale_quote`) and carries a `finding` rather than a
      // `refusal_code`. Recognised BY THE REGISTRY, never by a list
      // typed here.
      if (k in REFUSAL_CODES && v && typeof v === "object"
          && typeof (v as Record<string, unknown>).finding === "string") {
        found.add(k);
      }
      codesIn(v, found);
    }
  }
  return found;
}

// -------------------------------------------------- absent, not empty

// THIS TEST PINNED THE DEFECT, AND IT HAD TO CHANGE. Say it loudly,
// because a test that changes is the one place a regression hides.
//
// It used to read: "with the endpoint as it really is today, the strip
// is absent and the board is unharmed", and it asserted
// `toHaveCount(0)` on a non-200. That was TRUE and it was the bug. The
// backend route existed; there was no proxy in front of it; every poll
// in production 404'd; the component's single catch drew nothing for
// "no route, no credential, or a dead backend" alike — so this section
// has never once rendered on namson.dev, and the blank space where it
// should be reads to any operator as "no match is live". It was a claim
// about a set nobody had counted, and this test certified it.
//
// The proxy exists now and the endpoint is operator-gated, so the
// honest answer to an unauthenticated poll is a REFUSAL WITH WORDS. The
// replacement is stricter, not looser: it still runs unmocked against
// the real proxy and the real backend, it still requires the board to
// be unharmed, and it now also requires the section to say what
// happened and to derive the status it prints from the response that
// actually came back.
test("with the endpoint as it really is today, the strip is REFUSED in "
   + "words rather than absent, and the board is unharmed",
  async ({ page }) => {
    // UNMOCKED ON PURPOSE — the real Next proxy and the real backend.
    const resp = await openSettled(page, undefined);
    await expect(page.getByRole("heading", { name: "Every fixture, ranked" }))
      .toBeVisible();
    // NON-VACUITY: it really did ask, and really was refused.
    expect(resp.status()).not.toBe(200);

    const section = strip(page);
    await expect(section).toBeVisible();
    await expect(section).toHaveAttribute("data-state", "refused");

    const gate = page.getByTestId("watched-strip-gate");
    // THE STATUS IS DERIVED FROM THE RESPONSE, not typed here. A number
    // written into this file would go on passing the day the route
    // starts answering something else.
    await expect(gate).toHaveAttribute("data-status", String(resp.status()));
    // No token was typed on this page, and the section says so rather
    // than blaming the backend for it.
    await expect(gate).toHaveAttribute("data-token-held", "false");

    // AND IT MAY NOT CLAIM THE THING IT COULD NOT MEASURE.
    const text = (await section.innerText()).toLowerCase();
    expect(text).toContain("has not been read");
    for (const lie of ["no live matches", "no matches are live",
                       "nothing is live", "no declared match"]) {
      expect(text, `a section that was refused must not claim "${lie}"`)
        .not.toContain(lie);
    }
  });

test("the proxy route exists and relays the BACKEND's answer, not "
   + "Next's 404", async ({ request }) => {
    // The whole defect in one assertion. Before this round
    // /api/bet-suggester/watched-strip was not a route at all, so this
    // returned Next's own 404 page — HTML, authored by the framework,
    // with nothing of the backend in it. Now the status and the body
    // are the backend's.
    // BOUNDED, BECAUSE THIS ROUTE IS THE SLOW ONE. It was measured at
    // 32s before its four indexes landed and at 1.6-3.3s after, so it
    // is the read in this suite most likely to be mid-recovery when a
    // worker asks for it — and on 2026-09-23 it spent the whole 45s
    // budget, twice, and printed "the proxy route exists" under
    // "failed". The route not answering is not the route not existing;
    // the claim is read off the answer, so no answer is a skip with its
    // reason named. Every assertion below is unchanged.
    const r = await liveGet(request, "/api/bet-suggester/watched-strip");
    test.skip(!r, unanswered("/api/bet-suggester/watched-strip"));
    if (!r) return;
    expect(r.headers()["content-type"]).toContain("application/json");
    const body = await r.json();
    // A refusal is FIRST-CLASS: it arrives with the refusing layer's own
    // sentence under `detail` (FastAPI) or `error` (this proxy, and only
    // when the backend was never reached).
    expect(typeof (body.detail ?? body.error)).toBe("string");
    expect((body.detail ?? body.error).length).toBeGreaterThan(0);
    // and the proxy holds no credential of its own: an unauthenticated
    // call is NOT quietly upgraded into a payload
    expect(r.status()).not.toBe(200);
  });

test("nothing declared, nothing rendered — absent, not empty",
  async ({ page }) => {
    const resp = await openSettled(page, EMPTY);
    await expect(page.getByRole("heading", { name: "Every fixture, ranked" }))
      .toBeVisible();
    expect(resp.status()).toBe(200);          // it asked, and it was told
    await expect(strip(page)).toHaveCount(0); // and it drew nothing
  });

// THIS GUARD USED TO PIN THE BLANK, AND THE BLANK WAS THE DEFECT.
//
// It read: "a dormant live plane renders nothing rather than a plausible
// empty set", and asserted `toHaveCount(0)` on the whole section. Half
// of that is right and is kept below — a dormant plane must not be
// drawn as an empty watchlist. The other half was pinning the bug: the
// backend answers `dormant: true` WITH ITS OWN SENTENCE under `detail`
// precisely because a plane that is not configured and a board with
// nothing declared are indistinguishable to a reader who is shown
// neither, and `if (data.dormant) return null` threw away the sentence,
// the finding, and every match on the payload. The component's own
// registry recorded the first half of that and not the second, and the
// second is the operator's reported symptom: "live matches disappeared".
//
// So the guard is REPLACED rather than deleted. What it pins now is
// that the two cases are told apart, in words, and that nothing the
// payload carried is deleted along the way.

/** THE DORMANT ANSWER AS api/main.py BUILDS IT — `{**envelope,
 *  dormant, detail, matches: [], ...}`, with the route's own sentence
 *  verbatim. */
const DORMANT_SAID = "the live plane is not configured, so no "
  + "declaration can be read and no position can be priced";

const DORMANT = {
  version: WATCHED_STRIP_V1,
  generated_at: "2026-09-04T12:00:00Z",
  dormant: true, detail: DORMANT_SAID, matches: [],
  monitored_by_source: {}, open_positions_not_monitored: [],
  monitored_not_described: [],
  refusal_codes: REFUSAL_CODES,
};

test("a dormant live plane says so IN ITS OWN WORDS, and is never drawn "
   + "as a watchlist with nothing in it", async ({ page }) => {
  const resp = await openSettled(page, DORMANT);
  expect(resp.status()).toBe(200);
  // IT IS DRAWN. A blank here and a blank for "nothing is declared" are
  // the same blank, which is the whole finding.
  await expect(strip(page)).toBeVisible();
  await expect(strip(page)).toHaveAttribute("data-dormant", "true");
  const said = page.getByTestId("watched-dormant");
  await expect(said).toBeVisible();
  // THE BACKEND'S OWN SENTENCE, TRAVELLED. Asserted from the constant
  // the fixture was built from, so this proves the words arrived rather
  // than proving two copies of a string match.
  await expect(said).toContainText(DORMANT_SAID);
  // AND IT IS NOT AN EMPTY SET. The section must not claim a count it
  // never made.
  const text = (await strip(page).innerText()).toLowerCase();
  for (const lie of ["no live matches", "nothing is live",
                     "no match is live", "0 declared"]) {
    expect(text, `a dormant plane must not claim "${lie}"`)
      .not.toContain(lie);
  }
});

test("a dormant answer does not delete the matches it arrived with",
  async ({ page }) => {
    // THE HALF THE RETIRED GUARD DID NOT COVER, and the half that is
    // the operator's reported symptom. `return null` on `dormant` drops
    // EVERY DECLARED MATCH FROM THE DOM, which breaks the invariant
    // this whole surface is responsible for — every declared match is
    // drawn. The shape is adversarial on today's backend, which sends
    // `matches: []` with `dormant`, and that is the point: the rule is
    // "nothing this payload carried is deleted", not "today's emitter
    // happens not to carry any".
    await open(page, { ...DORMANT, matches: STRIP.matches,
                       monitored_by_source: STRIP.monitored_by_source });
    await expect(strip(page)).toBeVisible();
    await expect(page.getByTestId("watched-dormant")).toBeVisible();
    await expect(page.getByTestId("watched-match"))
      .toHaveCount(STRIP.matches.length);
  });

test("a dormant plane that sent no `detail` says the reason is absent "
   + "rather than inventing one", async ({ page }) => {
    await openSettled(page, omit(DORMANT, "detail"));
    const said = page.getByTestId("watched-dormant");
    await expect(said).toBeVisible();
    await expect(said).toHaveAttribute("data-said", "false");
    await expect(said).toContainText("carried no");
    // AND NO SENTENCE IS BORROWED. The route's own words are not typed
    // into the component as a fallback.
    expect(await said.innerText()).not.toContain(DORMANT_SAID);
  });

// --------------------------- the contract, when it changes underneath

test("a payload announcing a contract this surface was not built "
   + "against says so, and keeps drawing", async ({ page }) => {
    // `data.version` WAS READ NOWHERE AT ALL until 2026-09-11: a payload
    // announcing another contract rendered as this one, silently, with
    // every figure below taken out of it by key name against meanings
    // this contract gives those names. What the surface DOES about that
    // is a decision, and it is written out beside the notice that makes
    // it (WatchedStrip's `ContractNotice`): it draws what it can read
    // and names the mismatch, because a section that vanishes on a
    // version bump reads as "nothing is declared".
    //
    // THE EXAMPLE MOVED WITH THE CONTRACT, 2026-09-14. This test used
    // `watched-strip-v2` as its off-contract payload, and v2 is now the
    // contract this surface reads — leaving the string here would have
    // turned the guard into an assertion that the CURRENT contract
    // draws a mismatch notice, which is the opposite rule. The example
    // is a version nobody has emitted, served AS SENT so no helper can
    // quietly rewrite the one field under test.
    await openAsSent(page, { ...STRIP, version: "watched-strip-v3" });
    const note = page.getByTestId("watched-contract");
    await expect(note).toBeVisible();
    await expect(note).toHaveAttribute("data-got", "watched-strip-v3");
    await expect(note).toContainText(WATCHED_STRIP_V2);
    // IT KEEPS DRAWING. Every declared match is still on the page.
    await expect(page.getByTestId("watched-match"))
      .toHaveCount(STRIP.matches.length);
  });

test("a payload that names no contract at all is named too, and the "
   + "contract this surface reads is not claimed for it", async ({ page }) => {
    await openAsSent(page, omit(STRIP, "version"));
    const note = page.getByTestId("watched-contract");
    await expect(note).toBeVisible();
    await expect(note).toHaveAttribute("data-got", "");
    await expect(note).toContainText("names no contract version");
  });

test("the contract this surface reads draws NO notice — the notice is a "
   + "finding, not furniture", async ({ page }) => {
    // `open` serves the recorded payload through the route's own hoist,
    // so this is the v2 shape production will answer with.
    await open(page, STRIP);
    await expect(strip(page)).toBeVisible();
    await expect(page.getByTestId("watched-contract")).toHaveCount(0);
  });

test("an open position on a fixture nobody declared renders even with no "
   + "live match — a census of nothing is the one thing absence may not "
   + "hide", async ({ page }) => {
  await open(page, { ...EMPTY, open_positions_not_monitored: [909] });
  await expect(strip(page)).toBeVisible();
  const orphans = page.getByTestId("watched-orphans");
  await expect(orphans).toBeVisible();
  await expect(orphans).toContainText("909");
  await expect(orphans).toContainText("census of nothing");
});

// --------------------------------- where it is, and where it is not

// THE GUARD THAT STOOD HERE IS DELETED, AND SAYING SO IS THE POINT.
//
// It read "the strip mounts ABOVE the league columns" and compared the
// section's document position against `[data-testid="league-col"]`. Of
// everything in this file it was the ONE claim genuinely about THE
// LANDING PAGE CARRYING THE STRIP rather than about the strip: the
// operator took the read off /trivela on 2026-09-15, so a guard
// pinning where it sits among the league columns pins a layout that has
// been decided against. Nothing else covered that ordering and nothing
// else needs to — it no longer exists to be got wrong.
//
// WHAT REPLACES IT IS THE OPPOSITE ASSERTION, and it is deliberately as
// pinned as the behaviour was. A removal that only shows up as guards
// quietly not running is a removal nobody is holding to.

test("the landing page draws the DECLARATION panel and not the "
   + "watched-strip READ", async ({ page }) => {
  // ONE FACT, ASSERTED AT BOTH LEVELS, and the two cannot drift: the
  // route above is READ OUT OF THE TREE, so this is the same lookup
  // every gated guard in this file makes. If a page mounts the strip
  // again, this goes red and those come back on the same run.
  expect(STRIP_ROUTE,
    "a page mounts <WatchedStrip /> again — if that page is the board, "
    + "the 2026-09-15 removal has been reversed and this guard is the "
    + "conversation about it")
    .not.toBe("/trivela");

  // AND ON THE PAGE ITSELF, against a payload with plenty to draw. The
  // panel's own reads are served too, so nothing here reaches a real
  // backend.
  await watchlistRoutes(page);
  await routes(page, STRIP);
  const settled = page.waitForResponse((r) => r.url().includes(STRIP_URL));
  await page.goto("/trivela");
  // THE TOKEN IS HELD (since audit F4, 2026-09-25): the read is
  // operator-only and the page no longer makes it without one.
  const panel = page.getByTestId("watch-panel");
  await expect(panel).toBeVisible();
  await expect(panel).toContainText("matches to watch");
  await expect(page.getByTestId("watch-panel-chip"))
    .toContainText("operator only");
  await armToken(page);
  await expect(page.locator("#watch-token")).toBeVisible();
  const resp = await settled;

  // NON-VACUITY, AND IT IS THE WHOLE DIFFICULTY HERE. `toHaveCount(0)`
  // on a client-fetched section passes the instant the page loads —
  // before the request has even resolved — so an absence asserted that
  // way is true for the wrong reason, and this file's own helpers exist
  // because the mutation pass caught exactly that. So the read is
  // proved to have LANDED and to have been CONSUMED by this page before
  // anything is called absent: the live surface draws the very payload
  // the strip would have drawn.
  expect(resp.status()).toBe(200);
  await expect(page.getByTestId("live-section"))
    .toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("live-tape").first()).toBeVisible();

  // THE READ IS NOT DRAWN — not as a section, not as a gate, and not as
  // a boundary. All three, because the point of the removal is that a
  // reader with no token stopped being shown a box explaining why it is
  // empty: a refusal notice standing in for the strip would be the
  // thing that was taken away, still there.
  await expect(strip(page)).toHaveCount(0);
  await expect(page.getByTestId("watched-strip-gate")).toHaveCount(0);
  await expect(page.getByTestId("watched-strip-boundary")).toHaveCount(0);

  // AND THE DECLARATION PANEL STILL OPENS FOR WHOEVER HOLDS THE TOKEN —
  // asserted above, before the token was typed into it. Only the read
  // went; the operator's way in did not. It names itself as operator-
  // only rather than hiding — absent-by-design must not read as
  // vanished.
});

test("every declared match is drawn, and each block appears in the order "
   + "a reader needs it", async ({ page }) => {
  await open(page, STRIP);
  // DERIVED FROM THE SERVED PAYLOAD. A number typed here goes on being
  // green while a match added to the fixture never renders.
  await expect(page.getByTestId("watched-match"))
    .toHaveCount(STRIP.matches.length);

  // state -> position -> branches -> certainty -> refusals, as DOM
  // order and not as "all five are somewhere on the page".
  const seq = await match(page, 202).evaluate((el) => {
    const want = ["watched-read", "watched-ledger", "watched-branches",
                  "watched-certainty", "watched-position-refusals"];
    const seen: string[] = [];
    el.querySelectorAll("[data-testid]").forEach((n) => {
      const t = n.getAttribute("data-testid")!;
      if (want.includes(t) && !seen.includes(t)) seen.push(t);
    });
    return seen;
  });
  expect(seq).toEqual(["watched-read", "watched-ledger", "watched-branches",
                       "watched-certainty", "watched-position-refusals"]);
});

// ------------------------------------------------------------ 1. state

test("the live read shows four separately named components per side, and "
   + "never one number made out of them", async ({ page }) => {
  await open(page, STRIP);
  const home = match(page, 101)
    .locator('[data-testid="watched-read-side"][data-side="home"]');
  await expect(home).toBeVisible();
  for (const [label, value] of [["shot", "14.20"], ["on target", "5.60"],
                                ["corner", "3.10"], ["possession", "58.40"]]) {
    await expect(home).toContainText(label);
    await expect(home).toContainText(value);
  }
  // each carries its OWN unit — a rate and a level are not the same kind
  // of number, and four values under one column header is the composite
  // with the types filed off
  await expect(home).toContainText("shots per 90 match-minutes");
  await expect(home).toContainText("percent of possession");
  await expect(home).toContainText("never combined into one number");
});

test("possession carries the sentence that distrusts it, in the "
   + "accessible tree", async ({ page }) => {
    await open(page, STRIP);
    const caveat = match(page, 101).getByTestId("watched-possession-caveat")
      .first();
    await expect(caveat).toBeVisible();
    await expect(caveat).toContainText("DISTRUSTS BY NAME");
  });

test("a component with no number reads as absent, never as zero — and "
   + "the reason drawn is the PAYLOAD'S, not this surface's",
  async ({ page }) => {
  await open(page, STRIP);
  const home = match(page, 202)
    .locator('[data-testid="watched-read-side"][data-side="home"]');
  const nulls = home.getByTestId("watched-component-null");
  await expect(nulls).toHaveCount(1);
  await expect(nulls).toContainText("not read this tick");
  // THE ROW ITSELF prints no number for it — not a 0, not a 0.00, not a
  // dash standing in for one. Addressed by the component's own name,
  // which is also how the payload keys it.
  const row = home.locator('[data-component="corner_read"]');
  await expect(row).toHaveCount(1);
  await expect(row).not.toContainText("0.0");

  /* THE SENTENCE THIS REPLACED, AND WHY IT HAD TO GO. Until 2026-09-11
     this assertion read `toContainText("missing is never zero")`, and
     what it was pinning was the SECOND HALF of a sentence this file
     wrote beside every null component: "the provider did not send it,
     and missing is never zero". The second half is the project's rule
     and stands. The FIRST half is a cause, and on the live payload that
     morning it was false — `states.counts` on the same response carried
     shots 6/7 and possession 42.5/57.5 for a fixture whose eight
     components were all null, and the admin tape held 36 snapshots with
     possession on 33 of them. A guard that asserts the true half of a
     false sentence pins the false half too.

     WHAT IS ASSERTED INSTEAD: that the words on screen are the ones the
     PAYLOAD sent, byte for byte, and that the surface names which part
     of the payload they came off. */
  const why = home.getByTestId("watched-component-null-reason");
  await expect(why).toHaveCount(1);
  await expect(why).toHaveAttribute("data-source", "basis");
  await expect(why).toContainText(NO_ELAPSED_TIME);
  // it names WHICH component has no number, so the reason cannot be
  // read as a fact about the three that do
  await expect(why).toContainText("corner_read is null");
  // and the cause this file used to invent is nowhere on the card
  expect(await match(page, 202).innerText())
    .not.toContain("the provider did not send it");
  // THE EVIDENCE BEHIND EACH NUMBER, which also ships and was drawn
  // nowhere: a rate over no observed time and one over twenty-four
  // minutes are not the same evidence, and the fold that produced no
  // number says 0i/0s rather than borrowing its siblings' window.
  await expect(row.getByTestId("watched-component-window"))
    .toHaveText(/0i\/0s/);
  await expect(home.locator('[data-component="shot_read"]')
    .getByTestId("watched-component-window")).toHaveText(/12i\/1440s/);
  // every component the payload served has a row of its own, keyed by
  // its own name — four values under one shared key is the composite
  // with the types filed off
  const served = Object.keys(
    (BEHIND.read.sides.home as { components: Record<string, unknown> })
      .components);
  await expect(home.getByTestId("watched-component"))
    .toHaveCount(served.length);
  for (const key of served) {
    await expect(home.locator(`[data-component="${key}"]`)).toHaveCount(1);
  }
});

test("a refusal code this file has never heard of is named from the "
   + "payload's OWN registry, and glossed with the registry's words",
  async ({ page }) => {
    /* THE RULE, AND WHY IT IS TESTED WITH A CODE THAT DOES NOT EXIST
       HERE YET. Backend PR #125 adds `thin_observed_window` to
       position.REFUSAL_CODES: live_read withholds a RATE until one
       half-life of match time is behind it, because on a fold's first
       usable interval one event IS the whole number (one shot over 30s
       reads 180 per 90). It lands as a NULL component with a coded
       sentence — exactly the cell that used to print "the provider did
       not send it", which that refusal is not.

       The strip must draw it WITHOUT AN EDIT the day it ships. So the
       code is served only on this payload's own `refusal_codes`, and
       the assertion below first proves this file's own registry const
       does not carry it: if the surface can name it here, it named it
       off the payload and nowhere else. */
    const CODE = "thin_observed_window";
    expect(REFUSAL_CODES, "this test proves a code is read off the "
      + "PAYLOAD's registry. If the file's own const carries it, the "
      + "surface could have learned it here and the test proves nothing")
      .not.toHaveProperty(CODE);
    const DEFINED = "a RATE was asked for before enough match time had "
      + "passed under it. It is NULL with the observed window stated "
      + "beside it, never a zero and never a silent absence";
    const SAID = `${CODE}: 120s of match time is behind this rate and `
      + "none is printed under 600s "
      + "(live_read.MIN_RATE_OBSERVED_SECONDS, one half-life)";

    /* TWO SHAPES, BOTH REAL. The fold writes the coded sentence into
       the component's own `note`; `read_for_fixture` projects a generic
       coverage note and the coded sentence survives on the ROW'S
       `basis`, which is where the live payload actually carries it
       (live_read.REGISTERED_HOLES['observed_window_is_prose_on_the_row']
       is the backend's own record of why). A reader that only knew one
       of the two would go blind the moment the other shipped. */
    const gated = { ...AHEAD, read: { ...AHEAD.read, sides: {
      home: side("home", {
        components: { shot_read: component("shot_read", null,
          "shots per 90 match-minutes", "rate", {
            observed_seconds: 120.0, observed_intervals: 4,
            note: SAID,
          }) },
      }),
      away: side("away", {
        basis: "live-read-components-v1 half_life=600s match-clock | "
          + "joined pre_kickoff | shot=4i/120s | NULL: shot_read | "
          + SAID,
        components: { shot_read: component("shot_read", null,
          "shots per 90 match-minutes", "rate", {
            observed_seconds: null, observed_intervals: null,
            note: "the evidence behind this number was counted at the "
              + "tick and is on the row's basis",
          }) },
      }),
    } } };
    await open(page, { ...EMPTY, matches: [gated],
                       refusal_codes: { ...REFUSAL_CODES, [CODE]: DEFINED },
                       monitored_by_source: { manual: [101] } });

    // ON THE COMPONENT'S OWN NOTE: the cell names the code, so a reader
    // knows WHICH row the refusal belongs to.
    const home = match(page, 101)
      .locator('[data-testid="watched-read-side"][data-side="home"]');
    await expect(home.getByTestId("watched-component-null"))
      .toHaveAttribute("data-code", CODE);
    const homeWhy = home.getByTestId("watched-component-null-reason");
    await expect(homeWhy).toHaveAttribute("data-source", "refusal");
    await expect(homeWhy).toContainText(SAID);
    // AND GLOSSED WITH THE REGISTRY'S OWN DEFINITION — the name plus
    // what the name means, neither of them written in this repo.
    await expect(homeWhy).toContainText(DEFINED);

    // ON THE ROW'S BASIS ONLY: the side still names it, and the cell
    // does not — the payload attributed it to the row, not to the
    // component, and the surface does not move it.
    const away = match(page, 101)
      .locator('[data-testid="watched-read-side"][data-side="away"]');
    const awayWhy = away.getByTestId("watched-component-null-reason");
    await expect(awayWhy).toHaveAttribute("data-source", "refusal");
    await expect(awayWhy).toHaveAttribute("data-codes", CODE);
    await expect(awayWhy).toContainText(SAID);
    await expect(away.getByTestId("watched-component-null"))
      .toHaveAttribute("data-code", "");
  });

test("a mid-way join says so, and says the tape before it does not exist",
  async ({ page }) => {
    await open(page, STRIP);
    // THE ANSWER IS ON THE FACE OF THE CARD, THE WORDS ARE BEHIND ITS
    // ONE DISCLOSURE. `complete_history` is what a reader needs at a
    // glance and it is derived from the payload's own boolean; the
    // coverage prose is method.
    const cover = match(page, 202).getByTestId("watched-coverage");
    await expect(cover).toHaveAttribute("data-complete", "false");
    await expect(cover).toContainText("PARTIAL");
    await expect(cover).toContainText("minute 63");
    await expect(cover).toContainText("policy joined_in_play");
    await expect(notes(page, 202))
      .toContainText("NO HISTORY IS NOT A QUIET MATCH");
    // and the policy code rides under the POLICY vocabulary, not as a
    // refusal — a decision about the set is not a missing number
    await expect(notes(page, 202).getByTestId("watched-coverage-policy"))
      .toHaveAttribute("data-code", "joined_in_play");
    await expect(match(page, 202).getByTestId("watched-match-refusals"))
      .not.toContainText("joined_in_play");
  });

test("a fixture with no persisted read says so, and does not read as a "
   + "quiet match", async ({ page }) => {
    await open(page, STRIP);
    const absent = match(page, 303).getByTestId("watched-read-absent");
    await expect(absent).toBeVisible();
    await expect(absent).toContainText("not a match in which nothing has happened");
  });

// --------------------------------------------------------- 2. position

test("contracts, at risk and P&L are their own block, never on a line "
   + "with the hold and sell figures", async ({ page }) => {
    await open(page, STRIP);
    const m = match(page, 101);
    const ledger = m.getByTestId("watched-ledger");
    await expect(ledger.getByTestId("watched-contracts")).toHaveText("100");
    await expect(ledger.getByTestId("watched-at-risk")).toContainText("$46.00");
    await expect(ledger.getByTestId("watched-pnl")).toContainText("$31.84");

    // SEPARATION IS THE POINT: the P&L must not live inside the branch
    // or certainty blocks, and those blocks must hold no P&L.
    await expect(m.getByTestId("watched-branches")
      .getByTestId("watched-pnl")).toHaveCount(0);
    await expect(m.getByTestId("watched-certainty")
      .getByTestId("watched-pnl")).toHaveCount(0);
    await expect(ledger.getByTestId("watched-branches")).toHaveCount(0);
    await expect(ledger).toContainText("least influence the decision");
  });

test("when the exit is withdrawn the P&L is withheld BY NAME, never "
   + "shown as a dash", async ({ page }) => {
    await open(page, STRIP);
    const pnl = match(page, 202).getByTestId("watched-pnl");
    await expect(pnl).toContainText("thin_bid");
    await expect(pnl).not.toContainText("$");
    await expect(match(page, 202).getByTestId("watched-ledger"))
      .toContainText("withheld · thin_bid");
    await expect(match(page, 202).getByTestId("watched-pnl-withheld-why"))
      .toContainText("the exit it would be marked against was withdrawn");
  });

// --------------------------------------------------------- 3. branches

test("the expectation is shown WITH the two outcomes behind it",
  async ({ page }) => {
    await open(page, STRIP);
    const br = match(page, 101).getByTestId("watched-branches");
    await expect(br).toContainText("$77.70");          // the expectation
    await expect(br).toContainText("77.7%");           // and its branches
    await expect(br).toContainText("settles YES — $1.00 a contract");
    await expect(br).toContainText("22.3%");
    await expect(br).toContainText("settles NO — $0.00 a contract");
    // THE RULE THAT NAMES WHAT THE EXPECTATION IS — the same sentence
    // under every position ever priced — is in the card's one
    // disclosure. The branches themselves, which are the thing the
    // 2026-09-02 card collapsed into a difference, are NOT.
    await expect(notes(page, 101))
      .toContainText("a figure the position never actually pays");
    // the sell side: ONE branch, and it says so
    await expect(br).toContainText("$77.84");
    await expect(br).toContainText("certain — the bid is hit at this tick");
    await expect(br).toContainText("100.0%");
    // n and band travel with the base rate
    await expect(br).toContainText("n=2,800");
    await expect(br).toContainText("76.1");
  });

test("a sell branch the book cannot pay refuses by name instead of "
   + "printing a certain figure", async ({ page }) => {
    await open(page, STRIP);
    const refused = match(page, 202).getByTestId("watched-sell-refused");
    await expect(refused).toHaveAttribute("data-code", "thin_bid");
    await expect(refused).toContainText("thin_bid");
    // THE NAME IS ON THE BLOCK, THE SENTENCE IS ONCE IN THE LEDGER.
    // Printing it here as well is the duplication this card was rebuilt
    // to end.
    await expect(notes(page, 202).locator(
      '[data-testid="watched-refusal-detail"][data-code="thin_bid"]'))
      .toContainText("no clip is priced in its place");
    // and no whole-position certainty is printed anywhere beside it
    await expect(match(page, 202).getByTestId("watched-branches"))
      .not.toContainText("certain — the bid is hit at this tick");
  });

// -------------------------------------------------------- 4. certainty

test("certainty states what the market pays and what it costs, and calls "
   + "itself no recommendation", async ({ page }) => {
    await open(page, STRIP);
    const c = match(page, 101).getByTestId("watched-certainty");
    await expect(c.getByTestId("watched-certainty-cost"))
      .toContainText("$0.14");
    await expect(c.getByTestId("watched-certainty-cost"))
      .toContainText("cost of certainty");
    // THE LINE STAYS ON THE FACE OF THE CARD: it is made of THIS
    // position's own numbers, so the ahead/behind word can be checked
    // against them. The standing sentences — the dial's own reading and
    // "this is not a recommendation" — are the same on every position
    // and are in the card's one disclosure.
    await expect(c.getByTestId("watched-certainty-line"))
      .toContainText("removes a 22.3% chance of $0");
    await expect(notes(page, 101))
      .toContainText("at or below the 0.0% premium");
    await expect(notes(page, 101)).toContainText("is not a recommendation");
  });

test("a certainty that cannot be priced refuses by name and prices no "
   + "partial in its place", async ({ page }) => {
    await open(page, STRIP);
    const c = match(page, 202).getByTestId("watched-certainty-refused");
    await expect(c).toContainText("thin_bid");
    await expect(match(page, 202).getByTestId("watched-certainty"))
      .not.toContainText("cost of certainty");
  });

// ---------------------------------------------------------------- G1

test("a position that is BEHIND says certainty is expensive there",
  async ({ page }) => {
    await open(page, STRIP);
    const g1 = match(page, 202).getByTestId("watched-g1");
    await expect(g1).toHaveAttribute("data-ahead", "false");
    await expect(g1).toContainText("Certainty is at its most expensive here");
    await expect(g1).toContainText("THIS POSITION IS NOT AHEAD");
    // the payload's own standing RULE is one sentence under every
    // position ever priced, so it is in the card's one disclosure
    await expect(notes(page, 202))
      .toContainText("STRUCTURALLY CANNOT PROTECT LOSSES");
  });

test("a position that is AHEAD still carries the asymmetry — it is "
   + "structural, not a setting", async ({ page }) => {
    await open(page, STRIP);
    const g1 = match(page, 101).getByTestId("watched-g1");
    await expect(g1).toHaveAttribute("data-ahead", "true");
    // G1 STILL RIDES HERE — one line, derived, on a position that is
    // winning — and the payload's own paragraph is in the disclosure.
    await expect(g1).toContainText("cheap when you are winning");
    await expect(g1).not.toContainText("Certainty is at its most expensive here");
    await expect(notes(page, 101))
      .toContainText("CHEAP EXACTLY WHEN YOU ARE WINNING");
  });

test("a payload with no asymmetry block FAILS CLOSED — a missing block "
   + "is not a lead", async ({ page }) => {
    await open(page, STRIP);
    const g1 = match(page, 303).getByTestId("watched-g1");
    await expect(g1).toHaveAttribute("data-ahead", "unknown");
    await expect(g1).toContainText("not on this payload");
    await expect(g1).toContainText("does not assume it is");
  });

test("G1 rides on every position, on every card", async ({ page }) => {
  await open(page, STRIP);
  // DERIVED FROM THE SERVED PAYLOAD, not from a list of matches typed
  // here. The hand-listed version went on being green the moment a
  // fourth match joined the fixture and its positions carried no G1 —
  // the exact shape of a guard that names a rule and checks a subset.
  const served = STRIP.matches
    .reduce((n, m) => n + m.positions.length, 0);
  expect(served).toBeGreaterThan(3);                  // non-vacuity
  await expect(page.getByTestId("watched-g1")).toHaveCount(served);
});

// --------------------------------------------------------- 5. refusals

test("every refusal code the payload carries is named on the surface, in "
   + "the registry's own words", async ({ page }) => {
    await open(page, STRIP);
    // evaluateAll does NOT auto-wait, so the strip must be up first —
    // an empty array from a page that had not fetched yet would make
    // this guard pass for the wrong reason.
    await expect(strip(page)).toBeVisible();
    await expect(page.getByTestId("watched-refusal").first()).toBeVisible();
    // DERIVED FROM THE PAYLOAD, both ways: the set to look for is walked
    // out of the served bytes, and each one's gloss is compared against
    // the served REGISTRY rather than against a sentence typed here. A
    // guard that names a rule and then hand-lists a subset is how La
    // Liga disarmed itself on every boot.
    const expected = [...codesIn(STRIP)].sort();
    expect(expected.length).toBeGreaterThanOrEqual(6);   // non-vacuity
    const shown = await page.getByTestId("watched-refusal")
      .evaluateAll((els) => els.map((e) => e.getAttribute("data-code")!));
    for (const code of expected) {
      expect(shown, `refusal ${code} must be named on the strip`)
        .toContain(code);
    }
    // AND THE REGISTRY'S DEFINITION RIDES WITH THE NAME — ONCE. It
    // used to be printed beside every chip, so a code that fired on
    // four fractions and the whole position carried five copies of the
    // same paragraph. It now sits in the card's ledger, one row per
    // code, and the chip carries the name and how many sites produced
    // it.
    for (const code of new Set(shown)) {
      await expect(page.locator(
        `[data-testid="watched-refusal-detail"][data-code="${code}"]`).first())
        .toContainText(REFUSAL_CODES[code]!.slice(0, 40));
    }
    // A CHIP IS A CHIP: the definition is NOT repeated on it.
    for (const code of new Set(shown)) {
      await expect(page.locator(
        `[data-testid="watched-refusal"][data-code="${code}"]`).first())
        .not.toContainText(REFUSAL_CODES[code]!.slice(0, 40));
    }
  });

test("every refusal a POSITION carries is named ON THAT POSITION",
  async ({ page }) => {
    // THE STRONGER HALF OF THE RULE ABOVE. Asking only that each code
    // appear SOMEWHERE on the strip is satisfied by a neighbour: the
    // mutation pass showed that dropping every refusal inside
    // `partial_exit` and `entry_map` left that guard green, because
    // thin_bid, stale_quote, thin_cell_floor and thin_book all also
    // appear on other blocks. A refusal belongs to the position whose
    // number could not be produced, and it is named there.
    await open(page, STRIP);
    await expect(page.getByTestId("watched-refusal").first()).toBeVisible();
    let checked = 0;
    for (const m of STRIP.matches) {
      for (const pos of m.positions) {
        const bet = (pos.journal_entry as { bet_id: number }).bet_id;
        const want = [...codesIn(pos)].sort();
        const el = position(page, bet);
        await expect(el).toHaveCount(1);
        const shown = new Set(await el.getByTestId("watched-refusal")
          .evaluateAll((els) => els.map((e) => e.getAttribute("data-code")!)));
        for (const code of want) {
          expect([...shown], `position #${bet} must name ${code} itself`)
            .toContain(code);
          checked += 1;
        }
      }
    }
    expect(checked, "non-vacuity: some position must carry a refusal")
      .toBeGreaterThan(5);
  });

test("a clean position lists no refusals at all — a refusal is a finding, "
   + "not decoration", async ({ page }) => {
    await open(page, STRIP);
    // the anchor: this card IS drawn, and its neighbour DOES refuse — so
    // the two counts below are an absence and not an unrendered page
    await expect(match(page, 101).getByTestId("watched-certainty-cost"))
      .toBeVisible();
    await expect(match(page, 202).getByTestId("watched-refusal").first())
      .toBeVisible();
    await expect(match(page, 101).getByTestId("watched-position-refusals"))
      .toHaveCount(0);
    await expect(match(page, 101).getByTestId("watched-match-refusals"))
      .toHaveCount(0);
  });

test("the two vocabularies stay disjoint: a policy code is never counted "
   + "as a refusal", async ({ page }) => {
    await open(page, STRIP);
    await expect(page.getByTestId("watched-refusal").first()).toBeVisible();
    const shown = new Set(await page.getByTestId("watched-refusal")
      .evaluateAll((els) => els.map((e) => e.getAttribute("data-code")!)));
    for (const policy of Object.keys(POLICY_CODES)) {
      expect([...shown]).not.toContain(policy);
    }
  });

test("the source counts are split and never totalled", async ({ page }) => {
  await open(page, STRIP);
  const src = page.getByTestId("watched-sources");
  const by = STRIP.monitored_by_source as Record<string, number[]>;
  for (const key of Object.keys(by)) {
    await expect(src).toContainText(`${key.replace(/_/g, " ")} ${by[key].length}`);
  }
  // THE SUM IS THE NUMBER NOBODY MAY PRINT, and it is derived from the
  // served payload rather than typed beside the assertion — a total
  // written here would stop being the total the moment the fixture grew.
  const total = Object.values(by).reduce((n, ids) => n + ids.length, 0);
  expect(Object.keys(by).map((k) => by[k].length)).not.toContain(total);
  await expect(src).not.toContainText(String(total));
});

// -------------------------------------------- 6. B4, the partial exit
//
// Four sizes of one trade, walked down the ACTUAL ladder. What is at
// stake here is the same thing that was at stake for the whole position:
// a figure the operator cannot obtain must never be printed as one, and
// nothing on this surface may look like the answer.

const peOf = (m: { positions: { partial_exit?: unknown }[] }, i = 0) =>
  m.positions[i].partial_exit as {
    fractions: { label: string; obtainable: boolean; refusal_code?: string;
                 realises?: { net_dollars: string };
                 realises_alone_withdrawn?: { net_dollars: string } }[];
    fractions_priced: number; refusal_code?: string | null;
  };

const position = (page: Page, bet: number) =>
  page.locator(`[data-testid="watched-position"][data-bet="${bet}"]`);

test("every fraction the payload carries is drawn, in the payload's own "
   + "order, with what it realises and what it leaves exposed",
  async ({ page }) => {
    await open(page, STRIP);
    const block = position(page, 41).getByTestId("watched-partial-exit");
    await expect(block).toBeVisible();
    // DERIVED FROM THE SERVED BLOCK — the labels, the order and the
    // count all come out of the bytes, never out of a list typed here.
    const served = peOf(AHEAD).fractions;
    const rows = position(page, 41).getByTestId("watched-fraction");
    await expect(rows).toHaveCount(served.length);
    const labels = await rows.evaluateAll((els) =>
      els.map((e) => e.getAttribute("data-label")!));
    expect(labels).toEqual(served.map((f) => f.label));
    for (const f of served) {
      const row = position(page, 41)
        .locator(`[data-testid="watched-fraction"][data-label="${f.label}"]`);
      // what it realises — the payload's own net, to the cent
      await expect(row.getByTestId("watched-fraction-realises"))
        .toContainText(`$${Number(f.realises!.net_dollars).toFixed(2)}`);
      // and what it LEAVES EXPOSED, which is the half a clip hides
      await expect(row.getByTestId("watched-fraction-remains")).toBeVisible();
    }
    // the fee is stated per level walked, not as one fee at the average
    // — in the card's one disclosure, because it is the same sentence
    // under every position on every card
    await expect(notes(page, 101)).toContainText("PER LEVEL WALKED");
    await expect(notes(page, 101))
      .toContainText("never one fee at the blended average");
  });

test("no fraction is highlighted as a suggestion", async ({ page }) => {
  await open(page, STRIP);
  const rows = position(page, 41).getByTestId("watched-fraction");
  await expect(rows.first()).toBeVisible();
  // IDENTICAL CHROME, ACROSS EVERY ROW ON THE PAGE. Scoped to one
  // position this was vacuous: that position's four rows are all
  // obtainable, so a rule that painted obtainable rows green left them
  // identical to each other and the guard stayed green. The set below
  // spans priced rows, refused rows and withdrawn rows together, and
  // the non-vacuity check proves it does.
  const all = page.getByTestId("watched-fraction");
  const states = new Set(await all.evaluateAll((els) =>
    els.map((e) => e.getAttribute("data-obtainable")!)));
  expect(states, "the page must carry both obtainable and refused rows "
    + "or this guard proves nothing").toEqual(new Set(["true", "false"]));
  const classes = await all.evaluateAll((els) =>
    els.map((e) => e.getAttribute("class")));
  expect(new Set(classes).size).toBe(1);
  // and the block says, in the backend's words, that it ranks none
  const block = position(page, 41).getByTestId("watched-partial-exit");
  await expect(block.getByTestId("watched-partial-exit-not-a-recommendation"))
    .toContainText("Nothing here ranks them, prefers one, or names a moment");
  // No ordering word, no crown, no preference key on any ROW. Scoped to
  // the rows on purpose: the block's own provenance line says "the best
  // level on the ladder does not match the quote's top of book", which
  // is a fact about the book and not a preference between fractions.
  for (const t of await rows.allInnerTexts()) {
    const text = t.toLowerCase();
    for (const word of ["best", "optimal", "suggested", "preferred",
                        "recommended", "you should", "take this"]) {
      expect(text, `no row may say "${word}"`).not.toContain(word);
    }
  }
});

test("a fraction the ladder cannot pay refuses by name and prints no "
   + "figure", async ({ page }) => {
    await open(page, STRIP);
    const served = peOf(BEHIND).fractions;
    const refused = served.filter((f) => f.refusal_code);
    expect(refused.length).toBeGreaterThan(0);         // non-vacuity
    for (const f of refused) {
      const row = position(page, 58)
        .locator(`[data-testid="watched-fraction"][data-label="${f.label}"]`);
      await expect(row).toHaveAttribute("data-obtainable", "false");
      await expect(row.getByTestId("watched-fraction-refused"))
        .toHaveAttribute("data-code", f.refusal_code!);
      // NO FIGURE. Not a dash, not a smaller number, not the part the
      // ladder could have absorbed — the row prices nothing.
      await expect(row.getByTestId("watched-fraction-realises"))
        .toHaveCount(0);
      await expect(row).not.toContainText("net $");
    }
    // the ones that fit still price — this is a refusal, not a blackout
    for (const f of served.filter((x) => !x.refusal_code)) {
      await expect(position(page, 58).locator(
        `[data-testid="watched-fraction"][data-label="${f.label}"]`)
        .getByTestId("watched-fraction-realises")).toBeVisible();
    }
  });

test("a depth read that FAILED is named as a failure, never folded into "
   + "'no depth'", async ({ page }) => {
    await open(page, STRIP);
    const note = position(page, 58)
      .getByTestId("watched-partial-exit-depth-failed");
    await expect(note).toBeVisible();
    await expect(note).toContainText("The depth read failed");
    await expect(note).toContainText("OperationalError");
    await expect(note).toContainText("not because no depth exists");
    // and the ladder says which book it actually walked
    await expect(position(page, 58)
      .getByTestId("watched-partial-exit-book"))
      .toHaveAttribute("data-source", "top_quote_only");
  });

test("a stale book refuses every fraction, and the block says so at its "
   + "own level", async ({ page }) => {
    await open(page, STRIP);
    const pe = peOf(UNKNOWN_SIDE);
    expect(pe.fractions_priced).toBe(0);              // non-vacuity
    const block = position(page, 77).getByTestId("watched-partial-exit");
    await expect(block.getByTestId("watched-partial-exit-refused"))
      .toHaveAttribute("data-code", pe.refusal_code!);
    await expect(block.getByTestId("watched-fraction-realises"))
      .toHaveCount(0);
    const rows = block.getByTestId("watched-fraction");
    await expect(rows).toHaveCount(pe.fractions.length);
    const obtainable = await rows.evaluateAll((els) =>
      els.map((e) => e.getAttribute("data-obtainable")));
    expect(new Set(obtainable)).toEqual(new Set(["false"]));
  });

test("a fraction with no whole contract says so and borrows no registry "
   + "code", async ({ page }) => {
    await open(page, STRIP);
    const row = position(page, 85)
      .locator('[data-testid="watched-fraction"][data-label="25%"]');
    const note = row.getByTestId("watched-fraction-no-whole");
    await expect(note).toBeVisible();
    await expect(note).toContainText("0.75 of a contract");
    // A CODE IS NEVER IMPUTED. This is arithmetic about the position,
    // not a finding about the book, so no refusal element sits on it and
    // no registry name is borrowed for it.
    await expect(row.getByTestId("watched-fraction-refused")).toHaveCount(0);
    // and the rows that DO hold a whole contract still price
    await expect(position(page, 85).locator(
      '[data-testid="watched-fraction"][data-label="100%"]')
      .getByTestId("watched-fraction-realises")).toBeVisible();
  });

test("a row withdrawn on the shared ladder says so, and the figure it "
   + "would have had alone is kept under that name", async ({ page }) => {
    await open(page, STRIP);
    const served = peOf(SHARED_LEG).fractions;
    const withdrawn = served.filter((f) => f.realises_alone_withdrawn);
    expect(withdrawn.length).toBeGreaterThan(0);      // non-vacuity
    for (const bet of [91, 92]) {
      for (const f of withdrawn) {
        const row = position(page, bet).locator(
          `[data-testid="watched-fraction"][data-label="${f.label}"]`);
        await expect(row).toHaveAttribute("data-withdrawn-by",
          "shared_exit_book");
        await expect(row).toHaveAttribute("data-obtainable", "false");
        await expect(row.getByTestId("watched-fraction-refused"))
          .toContainText("withdrawn");
        await expect(notes(page, 505)).toContainText("held 2 times");
        // THE ALONE FIGURE IS VISIBLE AND LABELLED AS WITHDRAWN — it is
        // history, not an exit this position can take.
        const alone = row.getByTestId("watched-fraction-realises-withdrawn");
        await expect(alone).toContainText("withdrawn");
        await expect(alone).toContainText(
          `$${Number(f.realises_alone_withdrawn!.net_dollars).toFixed(2)}`);
        // and it is NOT the row's own claim
        await expect(row.getByTestId("watched-fraction-realises"))
          .toHaveCount(0);
      }
      // the rows the one ladder CAN pay together still stand, each with
      // the leg's consult beside it
      for (const f of served.filter((x) => !x.realises_alone_withdrawn)) {
        const row = position(page, bet).locator(
          `[data-testid="watched-fraction"][data-label="${f.label}"]`);
        await expect(row).toHaveAttribute("data-obtainable", "true");
        await expect(row.getByTestId("watched-fraction-leg-consult"))
          .toHaveAttribute("data-holds", "true");
      }
    }
  });

test("an absent partial-exit block is named as absent, not as an "
   + "unobtainable clip", async ({ page }) => {
    await open(page, STRIP);
    // the anchor: this position IS drawn, and its sibling DOES carry a
    // block — so the absence below is an absence and not a dead page
    await expect(position(page, 84).getByTestId("watched-g1")).toBeVisible();
    await expect(position(page, 85).getByTestId("watched-partial-exit"))
      .toBeVisible();
    await expect(position(page, 84).getByTestId("watched-partial-exit"))
      .toHaveCount(0);
    const note = position(page, 84)
      .getByTestId("watched-partial-exit-absent");
    await expect(note).toContainText("ABSENT from this payload");
    // ABSENT IS NOT REFUSED, and the distinction is in the accessible
    // tree rather than on a colour or a dash.
    await expect(note).toContainText("not a finding that a clip is unobtainable");
  });

// ------------------------------------------- 7. B2, the minute-0 map

const mapOf = (m: { positions: { entry_map?: unknown }[] }, i = 0) =>
  m.positions[i].entry_map as {
    branches: Record<string, Record<string, unknown>>;
    refusals: { total: number };
    match_now: { started: boolean };
    grids: { variant: string; variant_by_grid: Record<string, string>;
             variant_exception: string };
  };

test("a watched fixture that has not kicked off carries the minute-0 "
   + "map, with every branch the payload holds", async ({ page }) => {
    await open(page, STRIP);
    const map = position(page, 84).getByTestId("watched-entry-map");
    await expect(map).toBeVisible();
    // THE FIXTURE'S OWN WITNESS, not a clock in the browser
    await expect(map).toHaveAttribute("data-started", "false");
    await expect(map.getByTestId("watched-map-when"))
      .toContainText("neither the fixture row nor any state-tape row");
    // DERIVED: every branch on the payload is drawn, none is dropped and
    // none is invented. (The brief for this surface said three; the
    // backend's registry carries four, and the payload is what is drawn.)
    const names = Object.keys(mapOf(NOT_STARTED).branches);
    expect(names.length).toBeGreaterThanOrEqual(3);
    const rows = map.getByTestId("watched-map-branch");
    await expect(rows).toHaveCount(names.length);
    const drawn = await rows.evaluateAll((els) =>
      els.map((e) => e.getAttribute("data-branch")!));
    expect(drawn.sort()).toEqual([...names].sort());
    // and it calls itself a map rather than a verdict
    await expect(map.getByTestId("watched-map-not-a-verdict"))
      .toContainText("A MAP, NOT A VERDICT");
    await expect(map.getByTestId("watched-map-no-window"))
      .toContainText("M0 MEASURED NO RESPONSE WINDOW");
  });

test("every branch that carries a number carries its n and its band",
  async ({ page }) => {
    await open(page, STRIP);
    const map = position(page, 84).getByTestId("watched-entry-map");
    const branches = mapOf(NOT_STARTED).branches;
    let checked = 0;
    for (const name of Object.keys(branches)) {
      const row = map.locator(
        `[data-testid="watched-map-branch"][data-branch="${name}"]`);
      // the rate for REACHING the state
      await expect(row.getByTestId("watched-map-reached"))
        .toContainText("n=");
      await expect(row.getByTestId("watched-map-reached"))
        .toContainText("band [");
      // and the held contract's own number, where the cell exists
      const contract = row.getByTestId("watched-map-contract");
      if (await contract.count()) {
        await expect(contract).toContainText("n=");
        await expect(contract).toContainText("band [");
        checked += 1;
      }
    }
    expect(checked, "at least one branch must actually price").toBeGreaterThan(0);
  });

test("a win probability and a lower bound never share a bar",
  async ({ page }) => {
    await open(page, STRIP);
    const map = position(page, 84).getByTestId("watched-entry-map");
    // DERIVED FROM THE PAYLOAD'S OWN `quantity_key`, which is how the
    // backend keeps the two apart: they answer different questions, they
    // are not comparable, and they carry their numbers under different
    // keys. On 2026-09-02 comparing them directly manufactured a
    // 13-point edge out of nothing.
    const branches = mapOf(NOT_STARTED).branches;
    const kinds = new Set<string>();
    for (const [name, b] of Object.entries(branches)) {
      const q = (b.your_contract as { quantity?: { quantity_key?: string } }
        | undefined)?.quantity;
      if (!q?.quantity_key) continue;
      kinds.add(q.quantity_key);
      await expect(map.locator(
        `[data-testid="watched-map-branch"][data-branch="${name}"]`))
        .toHaveAttribute("data-quantity", q.quantity_key);
    }
    expect(kinds.size, "the fixture must carry BOTH quantities or this "
      + "guard proves nothing").toBeGreaterThan(1);
    // THE WORD BESIDE EACH NUMBER, read off the LABEL and not off the
    // paragraph. The payload's own `answers` sentence beside the number
    // also says "LOWER BOUND", so a scan of the whole block would keep
    // passing while the label itself drifted to calling a bound an
    // estimate — the mutation pass caught exactly that.
    const words = map.getByTestId("watched-map-quantity-word");
    const byKey: Record<string, string[]> = {};
    for (const el of await words.all()) {
      const key = (await el.getAttribute("data-quantity-key"))!;
      (byKey[key] ??= []).push((await el.innerText()).trim());
    }
    expect(Object.keys(byKey).sort())
      .toEqual([...kinds].sort());
    for (const [key, labels] of Object.entries(byKey)) {
      expect(new Set(labels).size,
        `every ${key} must be labelled the same way`).toBe(1);
    }
    // the two labels must DIFFER, and only the bound may call itself one
    expect(new Set(Object.values(byKey).map((l) => l[0])).size)
      .toBe(Object.keys(byKey).length);
    expect(byKey["lower_bound_on_p_win"][0]).toContain("LOWER BOUND");
    expect(byKey["p_win"][0]).not.toContain("LOWER BOUND");
    // and the wall's own sentence rides on the map
    await expect(map.getByTestId("watched-map-category-rule"))
      .toContainText("NOT THE SAME QUANTITY AND ARE NOT COMPARABLE");
  });

// ------------------- the grid that refuses the map's clean variant
//
// A FACT ABOUT THE WHOLE SURFACE, DRAWN ONCE, AT THE TOP.
//
// Four of the map's five grids read `clean_11v11`; first_goal_timing
// reads `all` and the backend says why in ~1,500 characters
// (entry_map.FIRST_GOAL_TIMING_CLEAN_REFUSED: that grid's clean
// filter's window end IS the axis it bins). Every "reaching this state"
// figure the strip prints is summed out of that grid, so an operator
// reading them on the same basis as the other four is reading them
// wrong — and until 2026-09-09 nothing on this surface said so.
//
// THE PAYLOAD CARRIES THE SENTENCE FOURTEEN TIMES ON PURPOSE, because a
// row is what an operator reads and a number lifted out on its own must
// carry its provenance. THAT IS A RULE ABOUT THE PAYLOAD. Printing it
// fourteen times is "remove this warning in each match card, it is so
// annoying and repetitive, put it ontop with the 'prior szn' label and
// hide it inside the circle with the letter 'i' in the middle, only
// show the message when the mouse hover on in" — the operator, on the
// board, about this exact shape. So: once, in the header, behind the
// circled `i`, on hover.

test("the refused clean variant is stated ONCE, in the map header, and "
   + "never on a row", async ({ page }) => {
    await open(page, STRIP);
    const map = position(page, 84).getByTestId("watched-entry-map");
    const grids = mapOf(NOT_STARTED).grids;
    // DERIVED FROM THE PAYLOAD'S OWN PER-GRID TABLE, so a second
    // deviating grid is covered without an edit here.
    const off = Object.keys(grids.variant_by_grid)
      .filter((g) => grids.variant_by_grid[g] !== grids.variant).sort();
    expect(off.length, "the fixture must carry a deviating grid or this "
      + "guard proves nothing").toBeGreaterThan(0);

    // ONE circle, in the header, naming the grids it speaks for
    const trigger = map.getByTestId("watched-map-variant-open");
    await expect(trigger).toHaveCount(1);
    await expect(trigger).toHaveAttribute("data-grids", off.join("+"));
    // and the deviation is LABELLED beside the basis line, not hidden
    await expect(map.getByTestId("watched-map-variant-exception"))
      .toHaveAttribute("data-grids", off.join("+"));

    // THE WORDS ARE BEHIND IT — not on the card, not on a row, not
    // fourteen times. Nothing of the paragraph is on screen until it is
    // asked for.
    await expect(map.getByTestId("watched-map-variant-note"))
      .toHaveCount(0);
    const opening = grids.variant_exception.slice(0, 60);
    await expect(page.getByText(opening, { exact: false })).toHaveCount(0);

    // …AND IT OPENS ON HOVER, which is what the operator asked for.
    await trigger.hover();
    const note = map.getByTestId("watched-map-variant-note");
    await expect(note).toBeVisible();
    // the backend's own words, WHOLE — not summarised, not truncated
    await expect(note.getByTestId("watched-map-variant-words"))
      .toHaveText(grids.variant_exception);
    // ONCE on the whole page, however many nodes the payload hangs it on
    await expect(page.getByText(opening, { exact: false })).toHaveCount(1);
  });

test("the header speaks for every figure drawn under it", async ({ page }) => {
    await open(page, STRIP);
    const map = position(page, 84).getByTestId("watched-entry-map");
    const grids = mapOf(NOT_STARTED).grids;
    const off = Object.keys(grids.variant_by_grid)
      .filter((g) => grids.variant_by_grid[g] !== grids.variant)
      .map((g) => grids.variant_by_grid[g]);
    // EVERY drawn tail carries the variant it was summed out of, as
    // DATA rather than prose. A tail on a variant the header does not
    // name is a figure on an unannounced basis — which is the defect,
    // pointing the other way.
    const named = new Set([grids.variant, ...off]);
    const rows = await map.getByTestId("watched-map-reached").all();
    expect(rows.length).toBeGreaterThan(0);
    let carried = 0;
    for (const r of rows) {
      const v = (await r.getAttribute("data-variant")) ?? "";
      if (v === "") continue;             // a refused tail sums nothing
      carried += 1;
      expect(named, `a tail is drawn on '${v}', which the header does `
        + "not name").toContain(v);
    }
    expect(carried, "no drawn tail carries a variant at all")
      .toBeGreaterThan(0);
  });

test("the reason is not told twice — the header's words stay out of the "
   + "card's disclosure", async ({ page }) => {
    // The card's one disclosure collects payload prose by LENGTH, and
    // this paragraph is ~1,500 characters on fourteen nodes. Without
    // being declared as face-said it lands there too, and one fact is
    // told twice on one card — which is the whole reason that
    // disclosure excludes what the face already says.
    await open(page, STRIP);
    // the disclosure is ONE PER CARD, and the card is the match
    const notes = match(page, NOT_STARTED.fixture_id)
      .getByTestId("watched-card-notes");
    const opening = mapOf(NOT_STARTED).grids.variant_exception.slice(0, 60);
    await expect(notes).toHaveCount(1);
    await expect(notes.getByText(opening, { exact: false })).toHaveCount(0);
    // the disclosure IS collecting payload prose — so the absence above
    // is an exclusion and not an empty block
    await expect(notes.getByTestId("watched-note").first()).toBeVisible();
  });

test("a map that names a deviation and carries no reason says so, "
   + "rather than drawing a circle over nothing", async ({ page }) => {
    // MISSING IS NEVER ZERO. An absent explanation is not an absent
    // exception: the figures are still on a basis the map's other grids
    // do not share, and an affordance must never be an empty promise.
    const thin = JSON.parse(JSON.stringify(STRIP));
    const m = thin.matches.find(
      (x: { fixture_id: number }) => x.fixture_id === NOT_STARTED.fixture_id)
      .positions[0].entry_map;
    delete m.grids.variant_exception;
    for (const b of Object.values(m.branches) as Record<string, unknown>[]) {
      const r = b.reached as Record<string, unknown> | undefined;
      if (r) delete r.clean_variant_refused;
    }
    await open(page, thin);
    const map = position(page, 84).getByTestId("watched-entry-map");
    // the deviation is STILL named — that fact is on the payload
    await expect(map.getByTestId("watched-map-variant-exception"))
      .toBeVisible();
    // …and the missing reason is named as missing, with no circle to press
    await expect(map.getByTestId("watched-map-variant-open")).toHaveCount(0);
    await expect(map.getByTestId("watched-map-variant-unexplained"))
      .toContainText("no reason on this payload");
  });

test("a map whose grids all read one variant draws no exception at all",
  async ({ page }) => {
    // The affordance is never an empty promise in the other direction
    // either: with nothing deviating there is no label and no circle.
    const same = JSON.parse(JSON.stringify(STRIP));
    const g = same.matches.find(
      (x: { fixture_id: number }) => x.fixture_id === NOT_STARTED.fixture_id)
      .positions[0].entry_map.grids;
    for (const name of Object.keys(g.variant_by_grid)) {
      g.variant_by_grid[name] = g.variant;
    }
    await open(page, same);
    const map = position(page, 84).getByTestId("watched-entry-map");
    await expect(map.getByTestId("watched-map-variant-exception"))
      .toHaveCount(0);
    await expect(map.getByTestId("watched-map-variant-open")).toHaveCount(0);
    await expect(map.getByTestId("watched-map-variant-unexplained"))
      .toHaveCount(0);
    // THE FIGURES ARE UNTOUCHED — this moves an explanation, never a
    // number.
    await expect(map.getByTestId("watched-map-reached").first())
      .toContainText("reaching this state:");
  });

test("no expectation is priced off a lower bound", async ({ page }) => {
  await open(page, STRIP);
  const map = position(page, 84).getByTestId("watched-entry-map");
  const bound = map.locator('[data-quantity="lower_bound_on_p_win"]');
  await expect(bound.first()).toBeVisible();
  const notPriced = bound.getByTestId("watched-map-expected-not-priced");
  await expect(notPriced.first()).toContainText("NOT PRICED");
  // the two settlement figures beside it are exact and still shown
  await expect(bound.getByTestId("watched-map-dollars").first())
    .toContainText("settles $100.00 or $0.00");
  // and no expectation figure sits on that branch
  await expect(bound.getByTestId("watched-map-expected")).toHaveCount(0);
});

test("a cell the grid never measured refuses by name and shows no "
   + "number in its place", async ({ page }) => {
    await open(page, STRIP);
    const map = position(page, 84).getByTestId("watched-entry-map");
    const branches = mapOf(NOT_STARTED).branches;
    const refusedNames = Object.keys(branches).filter((k) =>
      (branches[k].your_contract as { refusal_code?: string } | undefined)
        ?.refusal_code);
    expect(refusedNames.length).toBeGreaterThan(0);    // non-vacuity
    for (const name of refusedNames) {
      const row = map.locator(
        `[data-testid="watched-map-branch"][data-branch="${name}"]`);
      await expect(row.getByTestId("watched-map-contract")).toHaveCount(0);
      // ADDRESSED BY WHERE IT REFUSED, not by "some element in this
      // branch carries this code". The branch's expectation refuses
      // under the same code and the same sentence, so a search by code
      // alone stayed green when the CONTRACT's own code was replaced
      // with a guess — the mutation pass caught it.
      const served = (branches[name].your_contract as
        { refusal_code: string }).refusal_code;
      const at = row.locator(
        `[data-testid="watched-map-refusal"][data-where="${name}.your_contract"]`);
      await expect(at).toHaveCount(1);
      await expect(at).toHaveAttribute("data-code", served);
      await expect(at).toContainText(served);
      await expect(notes(page, 404))
        .toContainText("no pooled or neighbouring one is substituted");
    }
  });

test("when the map refuses, the branch numbers are absent and the "
   + "refusal is named", async ({ page }) => {
    await open(page, STRIP);
    const map = position(page, 91).getByTestId("watched-entry-map");
    await expect(map).toBeVisible();
    const names = Object.keys(mapOf(SHARED_LEG).branches);
    await expect(map.getByTestId("watched-map-branch"))
      .toHaveCount(names.length);
    // ABSENT: no branch prices anything
    await expect(map.getByTestId("watched-map-contract")).toHaveCount(0);
    await expect(map.getByTestId("watched-map-reached")).toHaveCount(0);
    // NAMED: the favourite's own refusal, and each branch's
    await expect(map.locator(
      '[data-testid="watched-map-refusal"][data-where="favourite"]'))
      .toContainText("thin_book");
    for (const name of names) {
      await expect(map.locator(
        `[data-testid="watched-map-refusal"][data-where="${name}.branch"]`))
        .toContainText("thin_book");
    }
    await expect(notes(page, 505))
      .toContainText("conditions on the pre-kickoff favourite");
  });

test("the map states how many refusals it counts on itself and how many "
   + "of them this surface drew", async ({ page }) => {
    await open(page, STRIP);
    for (const [bet, fixture] of [[84, NOT_STARTED], [91, SHARED_LEG]] as
        [number, typeof NOT_STARTED][]) {
      const map = position(page, bet).getByTestId("watched-entry-map");
      const line = map.getByTestId("watched-map-refusal-count");
      // the map's OWN tally, quoted
      await expect(line).toContainText(`${mapOf(fixture).refusals.total} refusal`);
      // and the number said to be drawn is the number actually drawn —
      // derived from the DOM, so a surface that quietly dropped one
      // could not keep claiming it had drawn it
      const drawn = await map.getByTestId("watched-map-refusal").count();
      await expect(line).toContainText(`${drawn} drawn above`);
      await expect(line).toHaveAttribute("data-drawn", String(drawn));
      await expect(line).toContainText("this surface does not draw");
    }
  });

test("a position with no map carries no map block at all",
  async ({ page }) => {
    await open(page, STRIP);
    // absent, not empty — and the sibling proves the block can render
    await expect(position(page, 84).getByTestId("watched-entry-map"))
      .toBeVisible();
    await expect(position(page, 85).getByTestId("watched-entry-map"))
      .toHaveCount(0);
  });

// --------------------------------- 8. B3: registered, not pretended

test("no blended rate is drawn, and the strip does not imply one",
  async ({ page }) => {
    await open(page, STRIP);
    // B3 (src/live/live_rates.py) is not in the backend tree this
    // surface was built against, so no payload carries a blended rate,
    // nothing is drawn beside the engine's read, and nothing stands in
    // for it.
    await expect(strip(page).getByTestId("watched-blended-rate"))
      .toHaveCount(0);
    await expect(strip(page).getByTestId("watched-unrendered"))
      .toHaveCount(0);
    // The word alone proves nothing — B4's own fee rule says a fee is
    // "never one fee at the blended average price", which is arithmetic
    // about an order and not a rate. What must be absent is a blended
    // RATE offered as a reading of the match.
    const text = (await strip(page).innerText()).toLowerCase();
    expect(text).not.toContain("blended rate");
    expect(text).not.toContain("second opinion");
    expect(text).not.toContain("live_rates");
  });

test("a payload key this surface has no recorded shape for is NAMED, "
   + "never silently dropped", async ({ page }) => {
    // THE RECORD, PROVEN BOTH WAYS. The strip carries a registry of keys
    // it knows it cannot draw, each with the condition that closes it.
    // Here one of them ARRIVES: the surface must not draw it against a
    // shape nobody recorded, and must not swallow it either.
    const withKey = {
      ...STRIP,
      matches: STRIP.matches.map((m) => m.fixture_id !== 101 ? m : {
        ...m,
        positions: m.positions.map((p) => ({ ...p, blended_rate: {
          note: "a shape this surface has never been shown" } })),
      }),
    };
    await open(page, withKey);
    // NAMED, AND NOT ON THE OPERATOR'S SURFACE. The record is still
    // proven both ways — it is in the DOM, keyed, so a guard fails the
    // day a key arrives with no record — but the finding and its
    // `closes_when` are bookkeeping about this repo's own unfinished
    // business and they no longer sit under a live match. They are read
    // from the exported record instead, which is where they belong.
    const named = match(page, 101).getByTestId("watched-unrendered-key");
    await expect(named).toHaveCount(1);
    await expect(named).toHaveAttribute("data-key", "blended_rate");
    await expect(named).not.toBeVisible();
    expect(UNRENDERED_PAYLOAD_KEYS.blended_rate.finding.length)
      .toBeGreaterThan(40);
    expect(UNRENDERED_PAYLOAD_KEYS.blended_rate.closes_when)
      .toContain("BESIDE the engine's read");
    // NOT ONE WORD OF THE RECORD IS ON THE CARD
    const card = await match(page, 101).innerText();
    expect(card).not.toContain("Closes when");
    expect(card).not.toContain("m1_conversion_unpublished");
    // and it is still not DRAWN — naming is not rendering
    await expect(match(page, 101).getByTestId("watched-blended-rate"))
      .toHaveCount(0);
  });

// ------------------------------------- the order the new blocks sit in

test("the partial exit and the map sit after the certainty block and "
   + "before the refusals", async ({ page }) => {
    await open(page, STRIP);
    const seq = await position(page, 84).evaluate((el) => {
      const want = ["watched-ledger", "watched-branches", "watched-certainty",
                    "watched-partial-exit-absent", "watched-entry-map",
                    "watched-position-refusals"];
      const seen: string[] = [];
      el.querySelectorAll("[data-testid]").forEach((n) => {
        const t = n.getAttribute("data-testid")!;
        if (want.includes(t) && !seen.includes(t)) seen.push(t);
      });
      return seen;
    });
    expect(seq).toEqual(["watched-ledger", "watched-branches",
                         "watched-certainty", "watched-partial-exit-absent",
                         "watched-entry-map", "watched-position-refusals"]);
  });

// -------------------------------------------------- decision safety

test("every caveat is in the accessible tree — nothing rides on a title "
   + "attribute", async ({ page }) => {
    await open(page, STRIP);
    // NON-VACUITY FIRST. `count()` does not auto-wait, so counting zero
    // `[title]` on a page that has not drawn the strip yet is true for
    // the wrong reason — the mutation pass caught exactly that. Anchor
    // on the caveats that MUST be present, then prove none of them is
    // hiding on a title attribute.
    const caveats = strip(page).getByTestId("watched-possession-caveat");
    await expect(caveats.first()).toBeVisible();
    expect(await caveats.count()).toBeGreaterThanOrEqual(2);
    await expect(caveats.first()).toContainText("DISTRUSTS BY NAME");
    // The live defect this guards against: a table whose caveats ride
    // only on `title=` attached to non-focusable spans, so an
    // assistive-tech reader gets the number and loses the warning.
    const titled = await strip(page).locator("[title]").count();
    expect(titled).toBe(0);
    // the strip is a landmark with a name, and each match is an article
    // labelled by its own heading
    await expect(strip(page)).toHaveAttribute("aria-labelledby",
      "watched-strip-h");
    const articles = await strip(page).locator("article[aria-labelledby]")
      .count();
    expect(articles).toBe(STRIP.matches.length);
  });

test("the ahead/behind word is shown beside the numbers it was derived "
   + "from", async ({ page }) => {
    await open(page, STRIP);
    // The winner-first-score-string lesson: a rendered word must be
    // checkable against the numbers printed next to it.
    const m = match(page, 101);
    await expect(m.getByTestId("watched-scoreline")).toContainText("2–1");
    await expect(m.getByTestId("watched-certainty-line"))
      .toContainText("holding home, 1 up");
    await expect(m.locator('[data-testid="watched-read-side"][data-side="home"]'))
      .toContainText("leading");
    await expect(m.locator('[data-testid="watched-read-side"][data-side="away"]'))
      .toContainText("trailing");
  });

test("a score the tape did not carry is named, never rendered 0–0",
  async ({ page }) => {
    await open(page, STRIP);
    const line = match(page, 303).getByTestId("watched-scoreline");
    await expect(line).toContainText("1–1");
    // and the minute it could not read is words, not minute 0
    await expect(line).toContainText("HT");
    await expect(line).not.toContainText("0'");
    // DRAWN FROM `clock_display`, and it says so. This fixture has
    // `minute: null`, which is the ONLY case this test exercised until
    // 2026-09-11 — see the test below for the case that shipped a bug.
    await expect(match(page, 303).getByTestId("watched-clock"))
      .toHaveAttribute("data-source", "clock_display");
  });

test("with BOTH a clock and a minute the provider's clock wins — the "
   + "ordinary case, which is the one that was untested", async ({ page }) => {
    /* THE GAP THIS CLOSES. The guard above pinned `minute: null`, so the
       only branch it ever took was the fallback. The ORDINARY case —
       both fields present, and disagreeing, which is every minute of
       stoppage time in every match — was exercised by nothing, and the
       strip shipped for months preferring `state.minute` while LiveCard
       one section down preferred `clock_display`. On 2026-09-11 that
       printed 45' in the strip over 45'+5' on the card, for one fixture,
       off one response.

       `clock_display` IS THE PROVIDER'S STRING; `minute` is what
       patterns._minute PARSED out of it, and stoppage time exists only
       in the first. Drawing the parse in front of the thing it was
       parsed from is AGENTS.md §3 one plane over. */
    const stoppage = { ...AHEAD, state: { ...AHEAD.state,
      minute: 45, clock_display: "45'+5'" } };
    await open(page, { ...EMPTY, matches: [stoppage],
                       monitored_by_source: { manual: [101] } });
    const clock = match(page, 101).getByTestId("watched-clock");
    await expect(clock).toHaveText("45'+5'");
    await expect(clock).toHaveAttribute("data-source", "clock_display");
    // and the parse is NOT what is shown — a bare 45' here is the defect
    expect((await clock.innerText()).trim()).not.toBe("45'");
  });

test("an EMPTY clock string is not a clock — the minute answers, and the "
   + "surface says which field did", async ({ page }) => {
    /* THE LIVE SHAPE THIS IS TAKEN FROM. Fixture 994 on 2026-09-11
       carried `clock_display: ""` beside `minute: null` — the provider
       sends an empty string at full time, not a null. An empty string
       is falsy, so it must fall THROUGH to the minute rather than print
       as a clock; a reader that tested `!= null` would have drawn an
       empty span where the clock goes. */
    const empty = { ...AHEAD, state: { ...AHEAD.state,
      minute: 73.4, clock_display: "" } };
    await open(page, { ...EMPTY, matches: [empty],
                       monitored_by_source: { manual: [101] } });
    const clock = match(page, 101).getByTestId("watched-clock");
    // rounded, because a clock is not a decimal
    await expect(clock).toHaveText("73'");
    await expect(clock).toHaveAttribute("data-source", "minute");

    // AND WITH NEITHER, THE ABSENCE IS NAMED — never minute 0, and
    // never a blank span, which reads as a rendering failure.
    const none = { ...AHEAD, state: { ...AHEAD.state,
      minute: null, clock_display: null } };
    await open(page, { ...EMPTY, matches: [none],
                       monitored_by_source: { manual: [101] } });
    const gone = match(page, 101).getByTestId("watched-clock");
    await expect(gone).toHaveAttribute("data-source", "unstated");
    await expect(gone).toHaveText(CLOCK_ABSENT_WORDS);
    expect((await gone.innerText()).trim()).not.toBe("0'");
  });

test("the read's per-side row draws its conditioning minute through the "
   + "SAME reader, and names it as a minute", async ({ page }) => {
    /* THE THIRD RAW SITE. A LiveReadState carries a `minute` and no
       `clock_display` — it is the coordinate the row was CONDITIONED
       in, not the clock — and this block spelled `{st.minute}'` inline.
       One more place free to drift from the other two. It reads through
       the shared reader now, which on a state with no clock falls to
       the minute by the same rule rather than by a second one, and the
       source attribute is what makes the two checkable against each
       other rather than merely different. */
    await open(page, STRIP);
    const home = match(page, 202)
      .locator('[data-testid="watched-read-side"][data-side="home"]');
    const clock = home.getByTestId("watched-read-clock");
    await expect(clock).toHaveText("81'");
    await expect(clock).toHaveAttribute("data-source", "minute");
    // the AWAY side of the same read has NO minute (its state row
    // refused `no_minute`), so nothing is drawn there — an absent
    // coordinate is not minute 0 and not an empty slot either.
    await expect(match(page, 202)
      .locator('[data-testid="watched-read-side"][data-side="away"]')
      .getByTestId("watched-read-clock")).toHaveCount(0);
  });

test("nothing on the strip tells the operator what to do",
  async ({ page }) => {
    await open(page, STRIP);
    const text = (await strip(page).innerText()).toLowerCase();
    // IT SHOWS; IT DOES NOT DECIDE. Note "sell" alone is not on this
    // list: "sell into the live bid" is the NAME of a branch and
    // "selling removes a 22.3% chance of $0.00" is arithmetic. What may
    // never appear is an instruction.
    for (const phrase of ["you should", "cash out", "take the money",
                          "we recommend", "advise",
                          "best to sell", "time to sell", "hold on to",
                          "don't sell", "do not sell"]) {
      expect(text, `the strip must not say "${phrase}"`)
        .not.toContain(phrase);
    }
    // A PIN THAT HAD TO CHANGE, AND IT SAYS SO. "recommended" used to be
    // banned outright, which cost nothing while no payload carried the
    // word. B4's block says "no fraction is recommended" — the negation
    // is the point of the block — so the flat ban would now fail on the
    // backend's own charter sentence. The replacement is STRICTER, not
    // looser: every sentence that mentions recommending must carry a
    // negator, so an un-negated recommendation still fails, and the
    // explicit imperatives above stay banned whatever they sit beside.
    const sentences = text.split(/(?<=[.!?])\s+/);
    const recommending = sentences.filter((x) => x.includes("recommend"));
    expect(recommending.length,
      "non-vacuity: the payload's own no-recommendation sentences must "
      + "actually be on the page").toBeGreaterThan(0);
    for (const line of recommending) {
      expect(line, `"${line}" recommends something`)
        .toMatch(/\b(no|not|never|nothing|neither)\b/);
    }
    // and it says whose call it is
    expect(text).toContain("you decide");
  });

test("a failed poll leaves the figures up and dated, never silently "
   + "current", async ({ page }) => {
    // The first read succeeds; every later one fails. The strip keeps
    // what it had — a book with an age ceiling behind it — and SAYS the
    // numbers are from the earlier read rather than passing them off as
    // now.
    let served = 0;
    await page.route("**/api/picker/board**", (r) => r.fulfill(json(BOARD)));
    await page.route("**/api/picker/review**", (r) => r.fulfill(json(REVIEW)));
    await page.route("**/api/bet-suggester/watched-strip**", (r) =>
      served++ === 0 ? r.fulfill(json(STRIP)) : r.abort());
    await page.goto(stripSurface());
    await expect(strip(page)).toBeVisible();
    await expect(page.getByTestId("watched-stale")).toHaveCount(0);
    const stale = page.getByTestId("watched-stale");
    await expect(stale).toBeVisible({ timeout: 25_000 });
    await expect(stale).toContainText("2026-09-04T21:05:11Z");
    await expect(stale).toContainText("has been refreshed");
    // and the figures are still there — blanking them would be worse
    await expect(match(page, 101).getByTestId("watched-pnl"))
      .toContainText("$31.84");
  });

test("one column on a phone: the strip stacks and the page does not "
   + "scroll sideways", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await open(page, STRIP);
    await expect(strip(page)).toBeVisible();
    const overflow = await page.evaluate(() =>
      document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(1);
  });

// ======================================================================
// THE LIVE SECTION CAN RENDER AT ALL
// ======================================================================
//
// Son's invariant, in his words: "any matches that is selected at any
// moment while it is still in play to be in the Live section". Three
// things broke it and this file owns the first: the section could NEVER
// render. The read is operator-gated, there was no proxy route in front
// of it, and the component's fetch sent no token — so every poll in
// production 404'd and the surface stayed absent. A blank Live section
// reads as "nothing is live", and that was never measured.
//
// What is at stake in this block:
//   - ABSENT AND REFUSED ARE DIFFERENT FACTS. Five rounds have been
//     spent on that distinction and this is the surface where it is
//     most expensive to get wrong.
//   - ONE TOKEN, TWO SURFACES. The token the watch toggle already holds
//     is the token this read sends, as ONE header. A second field for
//     the same secret would be the page inventing a credential.
//   - IN PLAY FIRST AND UNMISTAKABLE, and NOTHING IS FILTERED. The two
//     groups add back to the payload's own set, exactly.

/** The watch panel's own reads, so a token can be typed without the
 *  panel reaching a real backend. Registered by the caller BEFORE the
 *  strip's route, since Playwright matches routes in reverse order. */
async function watchlistRoutes(page: Page) {
  await page.route("**/api/bet-suggester/live-watchlist**", (r) =>
    r.fulfill(json({
      version: "watchlist-v1",
      generated_at: "2026-09-04T12:00:00Z",
      monitored_fixture_ids: [], monitored_by_source: {},
      coverage: [], open_positions_not_monitored: [], log: [],
      registries: { actions: {}, sources: {}, policy_codes: {}, phases: {} },
    })));
}

/** Type an operator token into the watch panel — the SAME field the
 *  watch toggle uses. Nothing in the bundle knows this value. */
async function typeToken(page: Page, token: string) {
  await page.getByTestId("watch-panel").locator("summary").click();
  await page.locator("#watch-token").fill(token);
}

const gate = (page: Page) => page.getByTestId("watched-strip-gate");

// ------------------------------------------------- refused, not absent

test("with no token typed, the Live section SAYS it needs one — it does "
   + "not vanish", async ({ page }) => {
    // The backend's own refusal shape: FastAPI's HTTPException(403,
    // "operator credentials required"), which is what
    // api/main.py's bet_suggester_watched_strip raises.
    await openSettled(page, { detail: "operator credentials required" }, 403);
    await expect(strip(page)).toBeVisible();
    await expect(gate(page)).toHaveAttribute("data-kind", "needs_token");
    await expect(gate(page)).toHaveAttribute("data-token-held", "false");
    await expect(gate(page)).toHaveAttribute("data-status", "403");
    // the reader is told the section exists, what it needs and where
    await expect(gate(page)).toContainText("no token is held in this tab");
    await expect(gate(page)).toContainText("watch panel");
    // THE BACKEND'S OWN SENTENCE, verbatim — never a paraphrase
    await expect(gate(page)).toContainText("operator credentials required");
    // and no match block is drawn against a payload that never arrived
    await expect(page.getByTestId("watched-match")).toHaveCount(0);
  });

test("a token that the backend refuses is reported as a REFUSED TOKEN, "
   + "not as a missing one", async ({ page }) => {
    // Two states that look identical if the surface only counts blanks:
    // "you have typed nothing" and "what you typed was refused". The
    // second is the one that needs a different action from the reader.
    await watchlistRoutes(page);
    await routes(page, { detail: "operator credentials required" }, 403);
    await page.goto(stripSurface());
    await expect(gate(page)).toHaveAttribute("data-kind", "needs_token");
    await typeToken(page, "a-token-the-backend-does-not-like");
    await expect(gate(page)).toHaveAttribute("data-kind", "token_refused");
    await expect(gate(page)).toHaveAttribute("data-token-held", "true");
    await expect(gate(page)).toContainText("was refused by the read");
  });

test("a missing route is named as a missing route, never as an empty "
   + "watchlist", async ({ page }) => {
    await openSettled(page, { error: "not found" }, 404);
    await expect(gate(page)).toHaveAttribute("data-kind", "no_route");
    await expect(gate(page)).toContainText("is not there");
    await expect(gate(page)).toContainText("not an empty watchlist");
    await expect(gate(page)).toContainText("404");
  });

test("a backend that was never reached is named as that, and not as a "
   + "refusal", async ({ page }) => {
    await openSettled(page, {
      error: "proxy_unreachable",
      detail: "the strip's backend was never reached, so there is no "
        + "answer to relay — this is not a refusal and not an empty "
        + "watchlist" }, 502);
    await expect(gate(page)).toHaveAttribute("data-kind", "unreachable");
    await expect(gate(page)).toContainText("never reached");
  });

test("a refused section never claims that nothing is live", async ({ page }) => {
    // THE WHOLE POINT. The set it would have counted is exactly the
    // thing it could not read, so it has no evidence for the sentence a
    // blank space was saying on its behalf.
    for (const [body, status] of [
      [{ detail: "operator credentials required" }, 403],
      [{ error: "not found" }, 404],
      [{ error: "proxy_unreachable" }, 502],
    ] as [unknown, number][]) {
      // Playwright matches routes in reverse registration order, so
      // each pass's handler wins over the last.
      await openSettled(page, body, status);
      const text = (await strip(page).innerText()).toLowerCase();
      expect(text).toContain("has not been read");
      for (const lie of ["no live matches", "no matches are live",
                         "nothing is live", "no declared match",
                         "no match is live"]) {
        expect(text, `status ${status} must not claim "${lie}"`)
          .not.toContain(lie);
      }
    }
  });

test("a 200 that says nothing is declared is still ABSENT — the refusal "
   + "render never swallows the empty case", async ({ page }) => {
    // NON-VACUITY FOR THE OTHER DIRECTION. Now that a failed read draws
    // a section, the honest empty answer must still draw none, or this
    // round would have traded one wrong blank for one wrong box.
    const resp = await openSettled(page, EMPTY);
    expect(resp.status()).toBe(200);
    await expect(strip(page)).toHaveCount(0);
  });

// ------------------------------------------------- one token, one header

test("the read carries the operator token the watch toggle holds, as ONE "
   + "header, and only once a person has typed it", async ({ page }) => {
    const seen: (string | undefined)[] = [];
    const otherCreds: string[] = [];
    await watchlistRoutes(page);
    await page.route("**/api/picker/board**", (r) => r.fulfill(json(BOARD)));
    await page.route("**/api/picker/review**", (r) => r.fulfill(json(REVIEW)));
    await page.route(`**${STRIP_URL}**`, (r) => {
      const h = r.request().headers();
      seen.push(h["x-admin-token"]);
      for (const k of Object.keys(h)) {
        if (/authorization|cookie|api[-_]?key|token/i.test(k)
            && k !== "x-admin-token") otherCreds.push(k);
      }
      return r.fulfill(json(seen.length === 1 ? EMPTY : STRIP));
    });
    await page.goto(stripSurface());
    await expect
      .poll(() => seen.length, { timeout: 15_000 }).toBeGreaterThan(0);
    // BEFORE a token is typed: no header. The site holds no credential
    // and never sends one it does not have.
    expect(seen[0]).toBeUndefined();

    await typeToken(page, "operator-token-typed-by-a-person");
    // Typing it RE-READS — the operator does not reload the page to see
    // the section they were just told needs a credential.
    await expect(strip(page)).toBeVisible();
    await expect(page.getByTestId("watched-match").first()).toBeVisible();
    expect(seen[seen.length - 1]).toBe("operator-token-typed-by-a-person");
    // and nothing else that could be a credential rode along
    expect(otherCreds).toEqual([]);
  });

// ---------------------------------------------- in play first, and marked

/** The payload with its matches in the WORST possible order for this
 *  rule: every not-in-play fixture ahead of every in-play one. The
 *  recorded STRIP already happens to list the live ones first, so a
 *  surface that did no ordering at all would pass against it. */
const REORDERED = {
  ...STRIP,
  matches: [...STRIP.matches].sort(
    (a, b) => Number(a.state.in_play) - Number(b.state.in_play)),
};

test("every in-play match is drawn before every match that is not",
  async ({ page }) => {
    await open(page, REORDERED);
    await expect(strip(page)).toBeVisible();
    // NON-VACUITY: the served order really is the wrong one, so an
    // unordered surface fails here.
    expect(REORDERED.matches.map((m) => m.state.in_play))
      .not.toEqual(REORDERED.matches.map((m) => m.state.in_play).sort(
        (a, b) => Number(b) - Number(a)));

    const drawn = await page.getByTestId("watched-match")
      .evaluateAll((els) => els.map((e) => ({
        fixture: Number(e.getAttribute("data-fixture")),
        live: e.getAttribute("data-in-play") === "true",
      })));
    // EVERY declared match is still here — the ordering filters nothing
    expect(drawn.length).toBe(REORDERED.matches.length);
    expect(new Set(drawn.map((d) => d.fixture)))
      .toEqual(new Set(REORDERED.matches.map((m) => m.fixture_id)));
    // and the live ones are a PREFIX of the drawn order
    const liveFlags = drawn.map((d) => d.live);
    expect(liveFlags).toEqual([...liveFlags].sort(
      (a, b) => Number(b) - Number(a)));
    // DERIVED FROM THE PAYLOAD, never a number typed here
    const expected = REORDERED.matches.filter((m) => m.state.in_play);
    expect(drawn.filter((d) => d.live).map((d) => d.fixture))
      .toEqual(expected.map((m) => m.fixture_id));
  });

test("the two groups partition the declared set — nothing is filtered "
   + "and nothing is counted twice", async ({ page }) => {
    await open(page, REORDERED);
    // Wait for the strip to have DECIDED. `evaluateAll` on an empty
    // locator returns [] and would make every count below vacuously
    // agree with zero.
    await expect(strip(page)).toBeVisible();
    await expect(page.getByTestId("watched-group").first()).toBeVisible();
    const groups = await page.getByTestId("watched-group")
      .evaluateAll((els) => els.map((e) => ({
        group: e.getAttribute("data-group"),
        count: Number(e.getAttribute("data-count")),
      })));
    const total = groups.reduce((n, g) => n + g.count, 0);
    expect(total).toBe(REORDERED.matches.length);
    const live = groups.find((g) => g.group === "in_play");
    expect(live?.count).toBe(
      REORDERED.matches.filter((m) => m.state.in_play).length);
    // the in-play heading is the FIRST of the two in the DOM
    expect(groups[0].group).toBe("in_play");
  });

// ------------------------------------------- the collapse (2026-09-06)
//
// THE LIVE SECTION WAS CLUTTERED BY DEAD RECORDS. Of 38 declared, 17
// carried a coverage row that says in its own words "there is no read
// left to run", 20 had no establishable phase, and ONE had the ball
// moving in it. Son: "I just want it to be the only match to watch".
// The DISPLAY collapses; the RECORD does not. What these tests hold:
// every declared match is still in the DOM, the count is visible
// WITHOUT opening anything, the summary says what those matches are in
// the tape's own words, and the in-play ones are never inside it.

/** Open WITHOUT the helper's expand step, so the default state is what
 *  is under test. */
async function openCollapsed(page: Page, strip: unknown) {
  const at = stripSurface();
  await routes(page, strip, 200);
  const settled = page.waitForResponse(
    (r) => r.url().includes(STRIP_URL)).catch(() => null);
  await page.goto(at);
  await settled;
  await expect(page.getByTestId("watched-strip")).toBeVisible();
}

test("the not-in-play group is COLLAPSED while a match is in play, and "
   + "its count is visible without opening it", async ({ page }) => {
    await openCollapsed(page, STRIP);
    // NON-VACUITY: the served payload really does have both halves.
    const liveIds = STRIP.matches.filter((m) => m.state.in_play)
      .map((m) => m.fixture_id);
    const restIds = STRIP.matches.filter((m) => !m.state.in_play)
      .map((m) => m.fixture_id);
    expect(liveIds.length).toBeGreaterThan(0);
    expect(restIds.length).toBeGreaterThan(0);

    const d = page.getByTestId("watched-collapsed");
    await expect(d).toHaveAttribute("data-open", "false");
    // THE COUNT IS VISIBLE CLOSED. Nothing silently vanishes.
    const heading = d.getByTestId("watched-group");
    await expect(heading).toBeVisible();
    await expect(heading).toHaveAttribute("data-count", String(restIds.length));
    await expect(heading).toContainText(String(restIds.length));
    // and the in-play ones are OUTSIDE it, still drawn in full
    for (const id of liveIds) {
      await expect(match(page, id)).toBeVisible();
      expect(await d.locator(`[data-fixture="${id}"]`).count()).toBe(0);
    }
  });

test("collapsed is not omitted — every declared match is still in the "
   + "DOM and one click draws it in full", async ({ page }) => {
    await openCollapsed(page, STRIP);
    // ABSENT, COLLAPSED AND OMITTED ARE THREE DIFFERENT THINGS. Closed,
    // every card is still THERE — this is the assertion that separates
    // a disclosure from a filter, and a filter would turn it red.
    const drawn = await page.getByTestId("watched-match")
      .evaluateAll((els) => els.map(
        (e) => Number(e.getAttribute("data-fixture"))));
    expect(new Set(drawn))
      .toEqual(new Set(STRIP.matches.map((m) => m.fixture_id)));

    // DIRECT CHILD, which is what "the group's own control" means. The
    // cards inside the group now carry their own disclosure (a line's
    // two sentences had nowhere else to go), so a descendant selector
    // matches those summaries too. This is the same `> summary` the
    // disclosure guard below already uses, and it clicks the same
    // element it always did.
    await page.getByTestId("watched-collapsed").locator("> summary").click();
    await expect(page.getByTestId("watched-collapsed"))
      .toHaveAttribute("data-open", "true");
    for (const m of STRIP.matches) {
      await expect(match(page, m.fixture_id)).toBeVisible();
    }
  });

test("the summary says WHAT the collapsed matches are, in the tape's "
   + "own words, and the tally partitions them exactly",
  async ({ page }) => {
    // THE BATTERY INCLUDES A ROW WITH NO WORD ON IT. The recorded
    // fixture's not-in-play matches all carry a match_state, so a fold
    // of the absent case into a meaningful one would never fire against
    // it — that is exactly how a guard names a rule and then exercises
    // a subset of it. One row is bent to carry none.
    const blank = STRIP.matches.filter((m) => !m.state.in_play)[0];
    const served = {
      ...STRIP,
      matches: STRIP.matches.map((m) => m.fixture_id !== blank.fixture_id
        ? m : { ...m, state: { ...m.state, match_state: null } }),
    };
    await openCollapsed(page, served);
    const rest = served.matches.filter((m) => !m.state.in_play);
    expect(rest.some((m) => m.state.match_state == null)).toBe(true);
    expect(rest.some((m) => typeof m.state.match_state === "string")).toBe(true);
    // DERIVED FROM THE PAYLOAD. The expected tally is counted off the
    // served match_state values here; the ONE string typed below is the
    // label for "the tape row carried no word at all", which is the
    // thing that must not become a word the provider used.
    const expected = new Map<string, number>();
    for (const m of rest) {
      const w = (typeof m.state.match_state === "string"
                 && m.state.match_state !== "")
        ? m.state.match_state : "(no match_state on the tape row)";
      expected.set(w, (expected.get(w) ?? 0) + 1);
    }
    const tally = page.getByTestId("watched-collapsed-tally");
    await expect(tally).toBeVisible();
    const raw = await tally.getAttribute("data-tally");
    const got = new Map((raw ?? "").split(",").filter(Boolean).map((kv) => {
      const i = kv.lastIndexOf("=");
      return [kv.slice(0, i), Number(kv.slice(i + 1))] as [string, number];
    }));
    expect(got).toEqual(expected);
    // the tally adds back to the heading's count — nothing is bucketed
    // twice and nothing falls out of every bucket
    expect([...got.values()].reduce((a, b) => a + b, 0)).toBe(rest.length);
    for (const w of expected.keys()) await expect(tally).toContainText(w);
  });

test("a failed tape read is counted apart as a REFUSAL and is not a "
   + "seventh bucket in the tape's vocabulary", async ({ page }) => {
    // The two vocabularies stay disjoint one layer down. A match whose
    // read FAILED carries no match_state and the `tape_unreadable`
    // refusal; it belongs in the "(no match_state on the tape row)"
    // bucket ONCE, with the refusal counted beside it as a subset.
    const target = STRIP.matches.find((m) => !m.state.in_play)!;
    const bent = {
      ...STRIP,
      matches: STRIP.matches.map((m) => m.fixture_id !== target.fixture_id
        ? m : { ...m, state: {
            ...m.state, in_play: false, match_state: null,
            refusals: [{ code: "tape_unreadable",
              refused: "tape_unreadable: the state-tape read for this "
                + "response FAILED, so nothing was read" }] } }),
    };
    await openCollapsed(page, bent);
    const un = page.getByTestId("watched-collapsed-unreadable");
    await expect(un).toBeVisible();
    await expect(un).toHaveAttribute("data-count", "1");
    await expect(un).toContainText("tape_unreadable");
    // and the tally still partitions the whole group exactly once
    const rest = bent.matches.filter((m) => !m.state.in_play);
    const raw = await page.getByTestId("watched-collapsed-tally")
      .getAttribute("data-tally");
    const buckets = (raw ?? "").split(",").filter(Boolean).map((kv) => {
      const i = kv.lastIndexOf("=");
      return { word: kv.slice(0, i), n: Number(kv.slice(i + 1)) };
    });
    expect(buckets.reduce((n, b) => n + b.n, 0)).toBe(rest.length);
    // AN UNRECOGNISED VALUE NEVER FOLDS INTO A MEANINGFUL CLASS. The
    // row with NO match_state gets a bucket of its own, and that bucket
    // is not one of the words the provider actually wrote on the OTHER
    // rows of this same payload — derived from the served values, so a
    // fold into any of them turns this red whatever the fold picks.
    const provider = new Set(rest
      .map((m) => m.state.match_state)
      .filter((w): w is string => typeof w === "string" && w !== ""));
    expect(provider.size).toBeGreaterThan(0);
    const own = buckets.filter((b) => !provider.has(b.word));
    expect(own.length).toBe(1);
    expect(own[0].n).toBe(1);
  });

test("with NO match in play the collapse opens itself — the section "
   + "never shrinks to a summary line", async ({ page }) => {
    const none = {
      ...STRIP,
      matches: STRIP.matches.map((m) => ({
        ...m, state: { ...m.state, in_play: false, match_state: "post" } })),
    };
    await openCollapsed(page, none);
    await expect(page.getByTestId("watched-collapsed"))
      .toHaveAttribute("data-open", "true");
    for (const m of none.matches) {
      await expect(match(page, m.fixture_id)).toBeVisible();
    }
  });

test("an in-play match is marked in real text, and the mark cites the "
   + "value it was derived from", async ({ page }) => {
    await open(page, STRIP);
    for (const m of STRIP.matches) {
      const card = match(page, m.fixture_id);
      const mark = card.getByTestId("watched-in-play");
      if (m.state.in_play) {
        await expect(mark).toBeVisible();
        // THE WORD IS DERIVED FROM THE VALUE BESIDE IT: `in_play` is
        // `match_state == "in"` upstream, so the mark carries the raw
        // match_state it was computed from and a reader can check one
        // against the other.
        await expect(mark).toHaveAttribute(
          "data-match-state", m.state.match_state ?? "absent");
        // real text in the accessible tree, never a title= attribute
        await expect(mark).toContainText("in play");
        await expect(card).toHaveAttribute("data-in-play", "true");
      } else {
        await expect(mark).toHaveCount(0);
        await expect(card).toHaveAttribute("data-in-play", "false");
      }
    }
    // and the mark carries NOTHING on a title
    expect(await strip(page).locator("[title]").count()).toBe(0);
  });

test("a payload whose in_play disagrees with the match_state it is "
   + "computed from says so, and is still drawn", async ({ page }) => {
    // in_play IS match_state == "in" upstream and is computed from
    // nothing else, so these two cannot disagree on a payload from that
    // emitter. If one ever arrives, the surface may not smooth it over —
    // and it may not drop the fixture either.
    const bent = {
      ...STRIP,
      // THE REGISTRY RIDES ON THE PAYLOAD, and the surface reads it from
      // there. api/main.py publishes `in_play_states` off watchlist's
      // PHASE_OF_STARTED_STATE — it replaced its own `== "in"` with that
      // lookup, so a second started state can join the class in ONE
      // place. A string typed into this file would go on passing while
      // the surface lit a false contradiction on every half-time card.
      in_play_not_declared: { in_play_states: ["in"] },
      matches: STRIP.matches.map((m) => m.fixture_id !== 101 ? m : {
        ...m, state: { ...m.state, match_state: "post" },
      }),
    };
    await open(page, bent);
    const card = match(page, 101);
    await expect(card).toBeVisible();
    await expect(card).toHaveAttribute("data-in-play", "true");
    await expect(card.getByTestId("watched-in-play"))
      .toHaveAttribute("data-derived", "disagrees");
    await expect(card.getByTestId("watched-in-play-disagrees"))
      .toContainText("post");
    // every other card is unaffected — one bent row is not a reason to
    // annotate the rest
    await expect(page.getByTestId("watched-in-play-disagrees"))
      .toHaveCount(1);
  });

// ------------------------------------ a match may never drop off silently

test("a monitored fixture whose read REFUSES is still drawn, with the "
   + "refusal in its own words", async ({ page }) => {
    // The read is the block most likely to be missing on a live match,
    // and a surface that hid the match when the read failed would lose
    // exactly the fixture Son is asking never to lose.
    const readless = {
      ...STRIP,
      matches: STRIP.matches.map((m) => m.fixture_id !== 202 ? m : {
        ...m,
        read: { version: "live-read-v1", sides: {},
          words: "the live read for this fixture FAILED (relation "
            + "\"live_read\" does not exist), so nothing was read — this "
            + "is not a match in which nothing has happened" },
      }),
    };
    await open(page, readless);
    const card = match(page, 202);
    await expect(card).toBeVisible();
    // still in the in-play group, still first
    await expect(card).toHaveAttribute("data-in-play", "true");
    await expect(card.getByTestId("watched-read-absent"))
      .toContainText("this is not a match in which nothing has happened");
    // and the rest of the set is untouched
    await expect(page.getByTestId("watched-match"))
      .toHaveCount(STRIP.matches.length);
  });

test("a declared fixture the route could not describe is drawn by id "
   + "rather than dropped", async ({ page }) => {
    // api/main.py registers this hole itself
    // (WATCHED_STRIP_OPEN["no_identity_row"]): a monitored fixture with
    // no `fixture` row gets no entry in `matches`, because WatchedMatch
    // needs competition_slug / home / away and the plane holds them
    // nowhere else. The backend's own record says an operator watching
    // the strip alone would not see it. This is the half that closes.
    const undescribed = {
      ...EMPTY,
      monitored_not_described: [{
        fixture_id: 777,
        policy_code: "unknown_fixture",
        refused: "unknown_fixture: this fixture id is not one this live "
          + "plane holds a row for",
        registered: {
          finding: "a monitored fixture whose `fixture` row is not there "
            + "gets no entry in `matches`",
          closes_when: "the strip gains a recorded shape for a declared "
            + "match with no identity row",
        },
      }],
    };
    await open(page, undescribed);
    // it renders even though NOTHING else is on this payload — a
    // declared match missing from the strip is the defect the stage was
    // reported for
    await expect(strip(page)).toBeVisible();
    const row = page.getByTestId("watched-undescribed-row");
    await expect(row).toHaveAttribute("data-fixture", "777");
    await expect(row).toContainText("unknown_fixture");
    // THE RECORD COMES OFF THE SURFACE. `registered.closes_when` is
    // bookkeeping about the route's own unfinished business; the
    // operator's fact — the id, the policy code and its sentence — is
    // what stays.
    await expect(row).not.toContainText("Closes when:");
    await expect(row).toContainText("not one this live plane holds a row for");
    // THE TWO VOCABULARIES STAY DISJOINT: this is a POLICY code about
    // the monitored set, and it is never counted with the refusals.
    await expect(page.getByTestId("watched-undescribed"))
      .toContainText("policy unknown_fixture");
    await expect(page.getByTestId("watched-refusal")).toHaveCount(0);
  });

test("when the newest poll fails, the stale banner says WHY, not just "
   + "that it did", async ({ page }) => {
    // A refused credential and a dead backend leave the same stale
    // figures on the page and are not the same problem.
    let served = 0;
    await page.route("**/api/picker/board**", (r) => r.fulfill(json(BOARD)));
    await page.route("**/api/picker/review**", (r) => r.fulfill(json(REVIEW)));
    await page.route(`**${STRIP_URL}**`, (r) =>
      served++ === 0 ? r.fulfill(json(STRIP))
        : r.fulfill(json({ detail: "operator credentials required" }, 403)));
    await page.goto(stripSurface());
    await expect(strip(page)).toBeVisible();
    const why = page.getByTestId("watched-stale-why");
    await expect(why).toBeVisible({ timeout: 25_000 });
    await expect(why).toContainText("403");
    await expect(why).toContainText("operator credentials required");
    // and the figures are still there
    await expect(match(page, 101).getByTestId("watched-pnl"))
      .toContainText("$31.84");
  });

test("the refused section takes no role=status — the board's skeleton "
   + "count is not this section's to change", async ({ page }) => {
    // A REGRESSION THIS ROUND ACTUALLY CAUSED, kept as a guard. The
    // picker board draws one role="status" skeleton PER LEAGUE while it
    // loads and e2e/restructure.spec.ts asserts `toHaveCount(4)` on
    // them. The refusal notice first shipped with role="status" on it,
    // so the moment this section started rendering at all — which is the
    // whole point of this round — a guard in another file went red for a
    // reason that had nothing to do with the board. The notice is a live
    // region by `aria-live` instead: same announcement, no borrowed
    // role.
    await openSettled(page, { detail: "operator credentials required" }, 403);
    await expect(gate(page)).toBeVisible();
    expect(await strip(page).getByRole("status").count()).toBe(0);
    // and it is STILL announced — dropping the role must not have
    // dropped the announcement
    await expect(gate(page)).toHaveAttribute("aria-live", "polite");
  });

test("a state the payload's own registry does not call in play is NOT "
   + "flagged as a contradiction — the class is read, never guessed",
  async ({ page }) => {
    // THE OTHER DIRECTION OF THE SAME RULE, and the one a hand-listed
    // "in" would fail. The backend's in-play class comes from
    // watchlist.PHASE_OF_STARTED_STATE, so a SECOND started state can
    // join it without a line changing here. A surface that tested
    // `match_state !== "in"` would light a false contradiction on every
    // card carrying that new state.
    const twoStates = {
      ...STRIP,
      in_play_not_declared: { in_play_states: ["in", "ht"] },
      matches: STRIP.matches.map((m) => m.fixture_id !== 101 ? m : {
        ...m, state: { ...m.state, match_state: "ht" },
      }),
    };
    await open(page, twoStates);
    const card = match(page, 101);
    await expect(card.getByTestId("watched-in-play")).toBeVisible();
    await expect(card.getByTestId("watched-in-play"))
      .toHaveAttribute("data-derived", "agrees");
    await expect(page.getByTestId("watched-in-play-disagrees"))
      .toHaveCount(0);
  });

test("with no in-play registry on the payload, the surface makes NO "
   + "claim about the class", async ({ page }) => {
    // The recorded STRIP publishes no `in_play_states`. Absent evidence
    // is not evidence of agreement OR of contradiction, so nothing is
    // asserted either way — and the fixture is still drawn and still
    // marked off its own flag.
    const bent = {
      ...STRIP,
      matches: STRIP.matches.map((m) => m.fixture_id !== 101 ? m : {
        ...m, state: { ...m.state, match_state: "post" },
      }),
    };
    await open(page, bent);
    await expect(match(page, 101).getByTestId("watched-in-play"))
      .toBeVisible();
    await expect(page.getByTestId("watched-in-play-disagrees"))
      .toHaveCount(0);
  });

// -------------------------- the live card the operator asked for
//
// WHAT WAS REPORTED, IN HIS WORDS: "this is the intended live card?" It
// was not. On a match with NO tape the surface drew four paragraphs and
// three refusals, EVERY refusal twice — once as the route's coded
// sentence and once as the registry's definition — and closed with the
// payload's own registered holes, `closes_when` and all, under a live
// match. These are the guards for the four things that changed.

/** A declared fixture whose tape read FAILED, with nothing else on it.
 *  Recorded off api/main.py's own `_state` under `tape_failed`: every
 *  field withdrawn, `in_play` FAIL-CLOSED false, and the one coded
 *  refusal it emits. */
const TAPE_FAILED = {
  fixture_id: 606, competition_slug: "mls-2026",
  home: "Portland Timbers", away: "Vancouver Whitecaps",
  state: {
    in_play: false, minute: null, score_home: null, score_away: null,
    clock_display: null, match_state: null, captured_at: null,
    refusals: [{ code: "tape_unreadable",
      refused: "tape_unreadable: the state-tape read for this response "
        + "FAILED (OperationalError), so nothing above was read: "
        + "`in_play` is FAIL-CLOSED false and is not a measurement. This "
        + "says nothing about whether the match is running — only that "
        + "we could not look" }],
    basis: "NO STATE WAS READ FOR THIS RESPONSE. Every field above is "
      + "withdrawn, not measured.",
  },
  coverage: { monitored: true, complete_history: true,
              history: "declared before kickoff",
              no_history_is_not_quiet: NO_HISTORY_IS_NOT_QUIET },
  read: { version: "live-read-v1", fixture_id: 606, monitored: true,
          sides: {},
          words: "no component read has been persisted for this fixture" },
  positions: [],
};

/** A declared fixture in a competition the state collector does not
 *  fold over: the read SUCCEEDED and there is no row. Every field the
 *  route fills off the row is null and there is NO `tape_unreadable`. */
const NO_TAPE_COMP = {
  ...TAPE_FAILED,
  fixture_id: 707, competition_slug: "liga-mx-2026",
  home: "Cruz Azul", away: "Santos",
  state: {
    in_play: false, minute: null, score_home: null, score_away: null,
    clock_display: null, match_state: null, captured_at: null,
    refusals: [
      { code: "not_in_play",
        refused: "not_in_play: the tape says this fixture is None, not "
          + "in play (no state-tape row for this fixture)" },
      { code: "no_minute",
        refused: "no_minute: the tape carries no parseable minute "
          + "(clock_display=None, no state-tape row for this fixture)" },
      { code: "no_score",
        refused: "no_score: the tape carries no score for this tick "
          + "(score_home=None score_away=None) — missing is never "
          + "zero-zero" },
    ],
    basis: "no state-tape row for this fixture",
  },
};

/** The collector's own competition fold, where the route publishes it. */
const FOLD = {
  in_play_not_declared: {
    matches: [], counts: { in_play: 0 },
    coverage: {
      rows_in_window: 0, fixtures_in_window: 0,
      collector_folds_over: ["mls-2026", "epl-2026"],
      models_computed_for: ["mls-2026"],
    },
  },
};

const UNREADABLE = {
  ...EMPTY, ...FOLD,
  matches: [TAPE_FAILED, NO_TAPE_COMP],
  monitored_by_source: { manual: [606, 707] },
};

test("a match the tape cannot read is ONE LINE, not a card", async ({ page }) => {
  await open(page, UNREADABLE);
  await expect(strip(page)).toBeVisible();
  // BOTH ARE STILL DRAWN AND STILL IN THE RECORD — the collapse is a
  // DISPLAY, and a match that silently drops off this section is the
  // defect the stage was reported for.
  await expect(page.getByTestId("watched-match")).toHaveCount(2);
  for (const fx of [606, 707]) {
    await expect(match(page, fx)).toHaveAttribute("data-render", "line");
    // and not one of the blocks a card carries
    await expect(match(page, fx).getByTestId("watched-read")).toHaveCount(0);
    await expect(match(page, fx).getByTestId("watched-coverage"))
      .toHaveCount(0);
    await expect(match(page, fx).getByTestId("watched-scoreline"))
      .toHaveCount(0);
  }
  // ONE LINE MEANS ONE LINE. Everything the line does not say is behind
  // the card's own disclosure, and the line itself is short.
  const line = await match(page, 707).getByTestId("watched-match-oneline")
    .innerText();
  expect(line.length).toBeLessThan(140);
});

test("no tape for this competition and a tape read that FAILED never "
   + "read the same", async ({ page }) => {
    await open(page, UNREADABLE);
    // THE READ FAILED — we could not look, and nothing is ruled out.
    const failed = match(page, 606).getByTestId("watched-match-oneline");
    await expect(failed).toHaveAttribute("data-tape", "failed");
    await expect(failed).toContainText("FAILED");
    await expect(match(page, 606)).toHaveAttribute("data-tape", "failed");
    // THE READ SUCCEEDED AND NOTHING TAPES THIS COMPETITION — a
    // different fact, and it is DERIVED from the collector's own fold
    // on the payload rather than guessed from an empty row.
    const none = match(page, 707).getByTestId("watched-match-oneline");
    await expect(none).toHaveAttribute("data-tape", "no_row");
    await expect(none).toContainText("no state tape for this competition");
    await expect(none).not.toContainText("FAILED");
  });

test("with no collector fold on the payload the surface makes NO claim "
   + "about the competition", async ({ page }) => {
    // NULL MEANS NO CLAIM. Without the published fold, "we tape it and
    // it wrote nothing" and "nothing tapes it" cannot be told apart, so
    // neither is asserted — the venue-class failure, refused.
    await open(page, { ...EMPTY, matches: [NO_TAPE_COMP],
                       monitored_by_source: { manual: [707] } });
    const none = match(page, 707).getByTestId("watched-match-oneline");
    await expect(none).toContainText("no state-tape row for this fixture");
    await expect(none).not.toContainText("this competition");
  });

test("a match with a POSITION on it is never collapsed to a line, "
   + "however silent the tape", async ({ page }) => {
    // A FIGURE IS NEVER COLLAPSED INTO A LINE ABOUT THE TAPE. The
    // collapse exists to stop 37 empty matches burying the one being
    // played; it must not swallow a position.
    const held = { ...TAPE_FAILED, fixture_id: 606,
                   positions: AHEAD.positions };
    await open(page, { ...EMPTY, ...FOLD, matches: [held],
                       monitored_by_source: { manual: [606] } });
    await expect(match(page, 606)).toHaveAttribute("data-render", "card");
    await expect(match(page, 606).getByTestId("watched-position"))
      .toHaveCount(1);
    // and the card still says the tape could not be read
    await expect(match(page, 606).getByTestId("watched-match-oneline"))
      .toHaveAttribute("data-tape", "failed");
  });

test("a refusal renders ONCE — one chip per code, not one per site and "
   + "not twice per site", async ({ page }) => {
    await open(page, STRIP);
    await expect(page.getByTestId("watched-refusal").first()).toBeVisible();
    // DERIVED FROM THE DOM, BOTH SIDES. Within one position, the number
    // of chips is the number of DISTINCT codes on it — a code that
    // fired on four fractions and on the whole position is one finding
    // and reads as one.
    let checked = 0;
    for (const m of STRIP.matches) {
      for (const pos of m.positions) {
        const bet = (pos.journal_entry as { bet_id: number }).bet_id;
        const chips = position(page, bet).getByTestId("watched-refusal");
        const codes = await chips.evaluateAll((els) =>
          els.map((e) => e.getAttribute("data-code")!));
        expect(new Set(codes).size, `position #${bet} repeats a chip`)
          .toBe(codes.length);
        // and where a code fired more than once, the chip SAYS how many
        // rather than being drawn again
        for (const chip of await chips.all()) {
          const sites = Number(await chip.getAttribute("data-sites"));
          expect(sites).toBeGreaterThan(0);
          if (sites > 1) {
            await expect(chip).toContainText(`×${sites}`);
            checked += 1;
          }
        }
      }
    }
    expect(checked, "non-vacuity: some code must have fired more than "
      + "once on one position").toBeGreaterThan(0);
    // AND THE SENTENCE IS NOT ON THE CHIP AT ALL. This is the half the
    // operator reported: the coded sentence and the registry definition
    // both rode beside every name.
    for (const chip of await page.getByTestId("watched-refusal").all()) {
      expect((await chip.innerText()).length,
        "a chip is a name, not a paragraph").toBeLessThan(120);
    }
  });

test("no sentence the payload writes is drawn twice on one card",
  async ({ page }) => {
    // THE DUPLICATION THAT WAS REPORTED, GUARDED DIRECTLY. Every
    // standing rule — BRANCHES_NOT_AVERAGES, the fee basis, the
    // category rule, "a map, not a verdict" — rides on the payload
    // under every block that carries one, and each used to be drawn
    // once per block and once per fraction.
    await open(page, STRIP);
    for (const m of STRIP.matches) {
      const seen = await notes(page, m.fixture_id).getByTestId("watched-note")
        .evaluateAll((els) => els.map((e) => e.textContent!.trim()));
      expect(new Set(seen).size, `card ${m.fixture_id} repeats a note`)
        .toBe(seen.length);
      expect(seen.length, `card ${m.fixture_id} must carry notes`)
        .toBeGreaterThan(0);
      // and a note is never ALSO drawn on the face of the card
      const face = await match(page, m.fixture_id).evaluate((el) => {
        const d = el.querySelector('[data-testid="watched-card-notes"]');
        const clone = el.cloneNode(true) as HTMLElement;
        clone.querySelector('[data-testid="watched-card-notes"]')?.remove();
        return d ? clone.textContent! : el.textContent!;
      });
      for (const note of seen) {
        expect(face, `card ${m.fixture_id} draws a note twice: ${
          note.slice(0, 50)}`).not.toContain(note);
      }
    }
  });

test("the method and the definitions are behind ONE disclosure per card, "
   + "in the accessible tree", async ({ page }) => {
    const at = stripSurface();
    await routes(page, STRIP);
    const settled = page.waitForResponse((r) => r.url().includes(STRIP_URL));
    await page.goto(at);
    await settled;
    await expandCollapsed(page);
    // NOT OPENED. This is the state a reader arrives in.
    for (const m of STRIP.matches) {
      await expect(notes(page, m.fixture_id)).toHaveCount(1);
    }
    // A DISCLOSURE, NOT A TOOLTIP: the summary is a real control with
    // real text, and the content is markup rather than a title
    // attribute. Nothing on this surface carries meaning on an
    // attribute — the separate `title` guard proves that half.
    const sum = notes(page, 101).locator("> summary");
    await expect(sum).toBeVisible();
    await expect(sum).toContainText("method");
    await expect(sum).toContainText("definitions");
    // CLOSED ON ARRIVAL, and the card above it is short because of it.
    expect(await notes(page, 101).evaluate(
      (e) => (e as HTMLDetailsElement).open)).toBe(false);
    await sum.click();
    expect(await notes(page, 101).evaluate(
      (e) => (e as HTMLDetailsElement).open)).toBe(true);
    await expect(notes(page, 101).getByTestId("watched-note").first())
      .toBeVisible();
  });

// ---------------------------- the envelope's registered holes

test("the three envelope sets are disjoint — a registered hole cannot be "
   + "closed without retiring its record", async () => {
    // THE PATTERN THIS ROUND ASKED FOR, both directions. A key that
    // starts being drawn lands in CONSUMED; if its record is left
    // standing in UNRENDERED_ENVELOPE_KEYS the prose outlives the hole,
    // which is the failure the whole registry exists to prevent.
    const sets: [string, string[]][] = [
      ["consumed", [...CONSUMED_ENVELOPE_KEYS]],
      ["bookkeeping", [...BOOKKEEPING_ENVELOPE_KEYS]],
      ["registered", Object.keys(UNRENDERED_ENVELOPE_KEYS)],
    ];
    for (const [an, a] of sets) {
      for (const [bn, b] of sets) {
        if (an >= bn) continue;
        const both = a.filter((k) => b.includes(k));
        expect(both, `${an} and ${bn} both claim ${both.join(", ")}`)
          .toEqual([]);
      }
    }
    // AND EVERY RECORD CARRIES ITS CLOSING CONDITION. A hole written
    // down without one is prose, not a record.
    for (const [k, v] of Object.entries(UNRENDERED_ENVELOPE_KEYS)) {
      expect(v.finding.length, `${k} has no finding`).toBeGreaterThan(40);
      expect(v.closes_when.length, `${k} has no closes_when`)
        .toBeGreaterThan(40);
    }
  });

test("an envelope key no set accounts for is NAMED on the surface",
  async ({ page }) => {
    // A NEW HOLE MUST FAIL LOUDLY. The backend gained a whole new
    // envelope block while this surface was being written; the next one
    // announces itself instead of vanishing.
    await open(page, { ...STRIP, some_new_block: { note: "unrecorded" } });
    // IT FAILS LOUDLY WHERE FAILING LOUDLY BELONGS: in the DOM, for a
    // guard, not as a paragraph under an operator's live matches. The
    // key is named, keyed and NOT drawn.
    const un = page.getByTestId("watched-envelope-unaccounted");
    await expect(un).toHaveCount(1);
    await expect(un).toHaveAttribute("data-keys", "some_new_block");
    await expect(un).not.toBeVisible();
    expect(await strip(page).innerText()).not.toContain("some_new_block");
  });

test("a registered envelope hole that ARRIVES is named with the "
   + "condition that closes it, and is still not drawn",
  async ({ page }) => {
    // `in_play_not_declared` is the block the backend owner was adding
    // to this very route while this surface was being built: matches the
    // tape says are under way that nobody declared. It has no recorded
    // shape here, so it is written down rather than drawn against a
    // shape nobody emitted.
    await open(page, {
      ...STRIP,
      in_play_not_declared: {
        matches: [{ fixture_id: 8888 }], counts: { in_play: 1 },
        in_play_states: ["in"],
      },
    });
    const reg = page.getByTestId("watched-envelope-registered");
    await expect(reg).toHaveCount(1);
    await expect(reg).toHaveAttribute("data-keys", "in_play_not_declared");
    // THE RECORD IS INTACT AND IT IS OFF THE SURFACE. It is read from
    // the exported registry, which is where a guard reads it and where
    // it cannot be mistaken for something an operator is meant to act
    // on mid-match.
    await expect(reg).not.toBeVisible();
    expect(UNRENDERED_ENVELOPE_KEYS.in_play_not_declared.closes_when.length)
      .toBeGreaterThan(40);
    expect(await strip(page).innerText()).not.toContain("Closes when");
    // NAMING IS NOT RENDERING: no match block is drawn for a fixture
    // that arrived inside a shape this surface has never been shown.
    await expect(match(page, 8888)).toHaveCount(0);
    await expect(page.getByTestId("watched-match"))
      .toHaveCount(STRIP.matches.length);
    // and nothing unaccounted-for rode in with it
    await expect(page.getByTestId("watched-envelope-unaccounted"))
      .toHaveCount(0);
  });

// ---------------------------- ROUND 5: the same shape, one reader over
//
// Every test below is a SHAPE this file had already closed somewhere
// else and left open here. None of them is a new rule.

test("a payload with no `matches` key is an ANSWER WE COULD NOT READ, "
   + "not an empty board", async ({ page }) => {
    // THE FIX HELD ONE FILE OVER AND NOT IN THIS ONE. WatchDeclaration
    // closed exactly this fold for the declared set ("Absence of the
    // list is not a list of nothing") and named the answer
    // `setIsReadable`; this component kept `data.matches ?? []`, which
    // turns "the payload carried no matches key" into "no match is
    // declared" and then renders NOTHING — the blank Live section that
    // reads as "there is nothing live", which is the single conclusion
    // this whole surface exists against.
    await openSettled(page, omit(EMPTY, "matches"));
    await expect(strip(page)).toBeVisible();
    const said = page.getByTestId("watched-lists-unreadable");
    await expect(said).toBeVisible();
    await expect(said).toHaveAttribute("data-keys", "matches");
    // AND IT CLAIMS NOTHING ABOUT THE SET. Not "0 declared", not "no
    // match is live" — the count it would have printed is the thing it
    // could not read.
    await expect(said).toContainText("NOTHING HERE SAYS THE SET IS EMPTY");
    await expect(page.getByTestId("watched-match")).toHaveCount(0);
  });

test("a payload with no `open_positions_not_monitored` is named, not "
   + "counted as none held", async ({ page }) => {
    // THE CENSUS-OF-NOTHING FINDING, ONE KEY OVER. An absent list drew
    // no orphan banner at all, which reads as "no open position is
    // undeclared" — a claim about a set nobody counted.
    await openSettled(page, omit(STRIP, "open_positions_not_monitored"));
    await expect(strip(page)).toBeVisible();
    await expect(page.getByTestId("watched-lists-unreadable"))
      .toHaveAttribute("data-keys", "open_positions_not_monitored");
    await expect(page.getByTestId("watched-orphans")).toHaveCount(0);
    // the matches it COULD read are still drawn — degrading the whole
    // surface over one missing list would be the other failure
    await expect(page.getByTestId("watched-match"))
      .toHaveCount(STRIP.matches.length);
  });

test("every list the surface counts is a key the envelope partition "
   + "accounts for", async () => {
    // DERIVED FROM THE REGISTRY ON BOTH SIDES. A required list that no
    // envelope set claims would be counted by this surface and
    // unaccounted for by its own partition at the same time.
    for (const k of REQUIRED_LISTS) {
      expect(CONSUMED_ENVELOPE_KEYS, `${k} is counted but not consumed`)
        .toContain(k);
    }
    expect(REQUIRED_LISTS.length).toBeGreaterThan(1);
  });

test("a read block with no sides AND no words is a payload that said "
   + "nothing — this surface does not answer for it", async ({ page }) => {
    // THE INVENTED ABSENCE. The fallback here used to be
    // live_read.read_for_fixture's OWN absent-case sentence, typed into
    // the component — so a payload carrying no words at all rendered a
    // positive statement about the collector ("no component read has
    // been persisted for this fixture") that nothing on the response
    // supports, in the same ink and under the same testid as the
    // backend's own words.
    const mute = { ...AHEAD, read: { version: "live-read-v1",
      fixture_id: AHEAD.fixture_id, monitored: true, sides: {} } };
    await open(page, { ...EMPTY, matches: [mute],
                       monitored_by_source: { manual: [mute.fixture_id] } });
    const absent = match(page, mute.fixture_id)
      .getByTestId("watched-read-absent");
    await expect(absent).toHaveAttribute("data-source", "unstated");
    await expect(absent).not.toContainText("has been persisted");
    await expect(absent).toContainText("no words for its absence");
    // and the payload's OWN words, where they exist, are still its own
    await expect(match(page, 303).getByTestId("watched-read-absent"))
      .toHaveCount(0);
  });

test("the payload's own words for an absent read are marked as the "
   + "payload's", async ({ page }) => {
    // NON-VACUITY FOR THE TEST ABOVE: `data-source` must actually
    // separate the two, or "unstated" proves nothing.
    await open(page, STRIP);
    const absent = match(page, 303).getByTestId("watched-read-absent");
    await expect(absent).toHaveAttribute("data-source", "payload");
    await expect(absent).toContainText("has been persisted");
  });

test("an empty positions list with NO note is an answer that was not "
   + "given, not a finding that nothing is held", async ({ page }) => {
    // api/main.py `_positions` puts journal.held_positions' own
    // `refused` wording on `positions_note` WHENEVER the list is empty,
    // so an empty list with nothing beside it is a payload that did not
    // answer. This branch used to print "nothing is held on this
    // fixture" — the louder of the two claims, in this file's words.
    const none = { ...AHEAD, positions: [] };
    await open(page, { ...EMPTY, matches: [none],
                       monitored_by_source: { manual: [none.fixture_id] } });
    const row = match(page, none.fixture_id).getByTestId("watched-no-position");
    await expect(row).toHaveAttribute("data-note", "unstated");
    await expect(row).not.toContainText("nothing is held");
    await expect(row).toContainText("no words for that");
  });

test("the journal read's own note is drawn as the payload's", async ({ page }) => {
    // NON-VACUITY, and the case that matters most: a journal read that
    // FAILED arrives on this key and must reach the surface verbatim.
    const said = { ...AHEAD, positions: [],
      positions_note: "the journal read for fixture 101 FAILED "
        + "(OperationalError) — no position is reported, and that is "
        + "not a finding that none is held" };
    await open(page, { ...EMPTY, matches: [said],
                       monitored_by_source: { manual: [said.fixture_id] } });
    const row = match(page, said.fixture_id).getByTestId("watched-no-position");
    await expect(row).toHaveAttribute("data-note", "payload");
    await expect(row).toContainText("FAILED");
  });

test("a ONE-LINE match still carries both other reads, and its summary "
   + "claims nothing about them", async ({ page }) => {
    // THE LINE IS TAKEN ON `positions.length === 0 && sides === {}`,
    // and BOTH of those are also what a journal read that FAILED and a
    // live read that FAILED look like. The summary above them read
    // "why there is nothing to read here" — an assertion about two
    // reads that may never have happened — and the two sentences
    // themselves had no home on a line, so they fell through
    // proseNotes' length threshold: an unlabelled grey method note if
    // long enough, out of the DOM if not.
    await open(page, UNREADABLE);
    const line = match(page, 707);
    await expect(line).toHaveAttribute("data-render", "line");
    const sum = line.getByTestId("watched-card-notes").locator("> summary");
    await expect(sum).not.toContainText("nothing to read");
    await expect(line.getByTestId("watched-line-read")).toHaveCount(1);
    await expect(line.getByTestId("watched-line-positions")).toHaveCount(1);
    // NEITHER IS CLASSIFIED, because neither can be: the payload gives
    // one untyped string for two opposite facts, which is registered.
    await expect(line.getByTestId("watched-line-read"))
      .toHaveAttribute("data-source", "payload");
    await expect(line.getByTestId("watched-line-positions"))
      .toHaveAttribute("data-note", "unstated");
  });

test("a SHORT note on a one-line match reaches the surface — the prose "
   + "walk's length threshold does not decide what is drawn",
  async ({ page }) => {
    // THE SILENT DROP. `proseNotes` keeps a string only at
    // NOTE_MIN_CHARS or longer, which is the right rule for a method
    // note and the wrong one for a finding. A short journal answer on
    // a collapsed match used to leave the DOM entirely.
    const short = { ...NO_TAPE_COMP, positions_note: "journal read failed" };
    await open(page, { ...EMPTY, ...FOLD, matches: [short],
                       monitored_by_source: { manual: [707] } });
    await expect(match(page, 707)).toHaveAttribute("data-render", "line");
    await expect(match(page, 707).getByTestId("watched-line-positions"))
      .toContainText("journal read failed");
  });

// ------------------- the absence this surface cannot tell from a failure

test("every uncoded-absence record carries a finding AND the condition "
   + "that closes it", async () => {
    for (const [k, v] of Object.entries(UNCODED_ABSENCE_KEYS)) {
      expect(v.finding.length, `${k} has no finding`).toBeGreaterThan(40);
      expect(v.closes_when.length, `${k} has no closes_when`)
        .toBeGreaterThan(40);
      // the closing condition is the SHAPE the tape's own failure
      // already has — a code in the registry the payload ships
      expect(v.closes_when).toContain("REFUSAL_CODES");
    }
    expect(Object.keys(UNCODED_ABSENCE_KEYS).length).toBeGreaterThan(1);
  });

test("the keys that carry an uncoded absence are named as DATA, off the "
   + "surface", async ({ page }) => {
    await open(page, STRIP);
    // 303 carries the read's own words and no journal note.
    const node = match(page, 303).getByTestId("watched-uncoded-absence");
    await expect(node).toHaveCount(1);
    await expect(node).not.toBeVisible();
    await expect(node).toHaveAttribute("data-keys", /read\.words/);
    // NOTHING IS CLOSED, so nothing claims to be.
    await expect(node).toHaveAttribute("data-closed", "");
    // and the record itself is nowhere on the operator's surface
    const face = await strip(page).innerText();
    expect(face).not.toContain("closes_when");
    expect(face).not.toContain("uncoded");
  });

test("a registered uncoded absence that gets a CODE is named as closed "
   + "while its record still stands", async ({ page }) => {
    // THE GUARD THAT FAILS THE OTHER WAY. The day the route codes the
    // live read's failure the way it codes the tape's, this record must
    // be retired — and until it is, the surface says so as data.
    // ANY name the SERVED registry defines. `stale_quote` is one; the
    // point is that the code is registered, not which one it is.
    const coded = { ...UNKNOWN_SIDE, read: { ...UNKNOWN_SIDE.read,
      refusal_code: "stale_quote" } };
    await open(page, { ...EMPTY, matches: [coded],
                       monitored_by_source: { manual: [303] } });
    await expect(match(page, 303).getByTestId("watched-uncoded-absence"))
      .toHaveAttribute("data-closed", "read.words");
    // DERIVED, NOT MATCHED BY NAME: a code the payload's own registry
    // does not define closes nothing.
    const bogus = { ...UNKNOWN_SIDE, read: { ...UNKNOWN_SIDE.read,
      refusal_code: "some_name_no_registry_defines" } };
    await open(page, { ...EMPTY, matches: [bogus],
                       monitored_by_source: { manual: [303] } });
    await expect(match(page, 303).getByTestId("watched-uncoded-absence"))
      .toHaveAttribute("data-closed", "");
  });

// ------------------------------------------------ ink is not a verdict

test("up/neg ink is used at exactly ONE place on this surface, and it "
   + "is the P&L figure", async ({ page }) => {
    // FLOODLIT, AND THE STAGE'S OWN RULE. Gold is brand and never a
    // verdict; the cost of certainty is deliberately plain ink because
    // colouring "it is free to take certainty" green would be this
    // surface making the recommendation the stage refuses to make.
    // HOLD-EXIT-DESIGN section 8 says of this component: "only two ink
    // families are used — plain ink for figures, `warn` for refusals.
    // No gold, no up/down colour". It is not true today: the P&L
    // figure is coloured by sign. That is a judgement the operator
    // owns — a mark-to-market is a state of the position, not an
    // opinion about a trade — so this guard does not change it. It
    // ENUMERATES it, so a SECOND up/neg figure cannot appear silently
    // and read as this surface calling a clip good.
    await open(page, STRIP);
    const tinted = await strip(page).evaluateAll((els) => {
      const out: string[] = [];
      for (const root of els) {
        for (const el of Array.from(root.querySelectorAll("*"))) {
          const c = el.getAttribute("class") ?? "";
          if (/(^|[\s:])text-(up|neg)(\s|$)/.test(c)) {
            out.push(el.getAttribute("data-testid") ?? `<${
              el.tagName.toLowerCase()} class="${c}">`);
          }
        }
      }
      return out;
    });
    expect(tinted.length, "non-vacuity: the served payload must colour "
      + "at least one figure by sign").toBeGreaterThan(0);
    expect([...new Set(tinted)]).toEqual(["watched-pnl"]);
  });

// ------------------------------------------------ missing is never zero

test("a ladder with a resting total and NO level list does not print "
   + "0 levels", async ({ page }) => {
    // MISSING IS NEVER ZERO, on the line that says what the fractions
    // below were walked against. `book.levels?.length ?? 0` drew an
    // absent level list and a measured empty one in the same words.
    const pe = AHEAD.positions[0].partial_exit as Record<string, unknown>;
    const book = pe.book as Record<string, unknown>;
    const noLevels = { ...AHEAD, positions: [{ ...AHEAD.positions[0],
      partial_exit: { ...pe, book: omit(book, "levels") } }] };
    await open(page, { ...EMPTY, matches: [noLevels],
                       monitored_by_source: { manual: [101] } });
    const line = match(page, 101).getByTestId("watched-partial-exit-book");
    await expect(line).not.toContainText("0 level(s)");
    await expect(line).toContainText("did not carry");
  });

test("an EMPTY band array is not a band — one reader for both places "
   + "that draw one", async ({ page }) => {
    // A BOOLEAN OVER AN EMPTY SET IS NOT A FACT — the corollary this
    // stage already paid for twice (`clips.holds` true over zero clips,
    // `ladder_pays_every_fraction` = all([])). `band.every(x => x !=
    // null)` is TRUE for `[]`, so a quantity whose band array arrived
    // empty printed " · band []" beside its n. The map's own reader,
    // `bandText`, has required two non-null endpoints since it was
    // written; the branch view used its own check and got it wrong.
    //
    // AND IT EMPTIED THE WRONG KEY UNTIL 2026-09-09. The mutation below
    // has to hit the key the EMITTER writes —
    // `<quantity_key>_wilson_band_percent` — because that is the one
    // the reader now reads. Emptying an invented `band` proved nothing
    // in either direction: the reader read `band` too, so the pair
    // agreed while the production surface drew no interval at all. The
    // key is DERIVED from the fixture's own `quantity_key`, so a
    // renamed category cannot leave this test emptying a key nothing
    // fills.
    const bv = AHEAD.positions[0].branch_view as Record<string, unknown>;
    const hold = bv.hold as Record<string, unknown>;
    const grid = hold.conditioned_grid as Record<string, unknown>;
    const q = grid.quantity as Record<string, unknown>;
    const bandKey = `${q.quantity_key as string}_wilson_band_percent`;
    expect(q[bandKey], "the recorded fixture carries no band under the "
      + "key the emitter names — this test would empty a key nothing "
      + "fills and pass vacuously").toBeDefined();
    const empty = { ...AHEAD, positions: [{ ...AHEAD.positions[0],
      branch_view: { ...bv, hold: { ...hold, conditioned_grid: {
        ...grid, quantity: { ...q, [bandKey]: [] } } } } }] };
    await open(page, { ...EMPTY, matches: [empty],
                       monitored_by_source: { manual: [101] } });
    const held = match(page, 101).getByTestId("watched-branches");
    await expect(held).toContainText("n=");
    await expect(held).not.toContainText("band []");
    await expect(match(page, 101).getByTestId("watched-hold-n"))
      .toHaveAttribute("data-band", "none");
    // NON-VACUITY: a real band still draws, from the same reader.
    await open(page, STRIP);
    await expect(match(page, 101).getByTestId("watched-branches"))
      .toContainText("band [");
    await expect(match(page, 101).getByTestId("watched-hold-n"))
      .toHaveAttribute("data-band", "drawn");
  });

test("holding is never 100.0% while the match runs; selling into a bid is",
  async ({ page }) => {
    const bv = AHEAD.positions[0].branch_view as Record<string, unknown>;
    const hold = bv.hold as Record<string, unknown>;
    const grid = hold.conditioned_grid as Record<string, unknown>;
    const sure = { ...AHEAD, positions: [{ ...AHEAD.positions[0],
      branch_view: { ...bv,
        hold: { ...hold, conditioned_grid: { ...grid, branches: [
          { outcome: "settles YES — $1.00 a contract", percent: 99.97 },
          { outcome: "settles NO — $0.00 a contract", percent: 0.03 }] } },
        sell: { expectation_cents: 7784, branches: [
          { outcome: "certain — the bid is hit at this tick",
            percent: 100 }] },
      } }] };
    await open(page, { ...EMPTY, matches: [sure],
                       monitored_by_source: { manual: [101] } });
    const rows = match(page, 101).getByTestId("watched-branch");
    await expect(rows.nth(0)).toContainText(">99.9%");
    await expect(rows.nth(0)).not.toContainText("100.0%");
    await expect(rows.nth(2)).toContainText("100.0%");
  });

test("the hold branch's interval is read through the payload's own "
   + "quantity_key, never a key spelled in the reader", async ({ page }) => {
    // THE DEFECT THIS PINS. `Branches` spelled `hold.quantity.band`,
    // which no emitter writes: `WinProbability.as_payload()` names the
    // interval for its category, `p_win_wilson_band_percent`. So the
    // strip printed `n=2,800` with no interval on the hold expectation
    // — a missing measurement rendered as an absent one — while the
    // suite stayed green because the fixture had invented the same key
    // the reader spelled.
    //
    // THE ASSERTION IS DERIVED, not typed: the band drawn on screen is
    // checked against the value under the fixture's OWN declared key.
    // A reader that goes back to spelling `band` fails this even if a
    // `band` key is re-added to the fixture beside the real one.
    const bv = AHEAD.positions[0].branch_view as Record<string, unknown>;
    const grid = (bv.hold as Record<string, unknown>)
      .conditioned_grid as Record<string, unknown>;
    const q = grid.quantity as Record<string, unknown>;
    const band = q[`${q.quantity_key as string}_wilson_band_percent`] as
      number[];
    await open(page, STRIP);
    await expect(match(page, 101).getByTestId("watched-hold-n"))
      .toContainText(`band [${band[0]}, ${band[1]}]`);
  });

// ============ 13. the standing prose rides ONCE, and both shapes read
//
// Backend #129 hoists the sentences that were byte-identical on all 27
// matches of a production poll — 18,989 of the 21,511 bytes a `read`
// block cost — off every match and onto the envelope under
// `standing_blocks`, and bumps the contract to `watched-strip-v2`.
// Payload: 1,225,764 -> 468,276 bytes.
//
// WHAT THIS SURFACE OWES THE CHANGE, and every test below is one of the
// ways it could have failed to pay it:
//
//   the new envelope key could arrive unaccounted for  (the partition)
//   the method notes could quietly lose every definition (the walk)
//   the cut conventions could stop travelling with the word they
//     qualify                                          (the title)
//   the version bump could read as a crash or a blank   (the notice)
//   and ALL OF IT has to keep working against v1, because production
//     answers v1 until #129 deploys and the two repositories deploy
//     independently.
//
// THE FIXTURES ARE THE RECORDED ONES, TRANSFORMED. Nothing below types
// a v2 payload: `toV2` applies the route's own hoist to the same STRIP
// the rest of this file has always used, so every sentence on the v2
// side is a sentence the wire actually carried. The one thing that
// could still drift is `DECLARED` — a mirror of a declaration in
// another repository — so the first test asserts the hoist was not a
// no-op on any block, which is what stops a misspelled key name from
// passing as "there was nothing to move".

/** The v2 payload under test, derived from the recorded v1 one. */
const STRIP_V2 = toV2(STRIP) as Record<string, unknown>;

/** A sentence that is on the ENVELOPE under v2 and was on the MATCH
 *  under v1 — picked off the transformation rather than typed, so it
 *  cannot name a key the fixture never carried. */
function aHoistedSentence(): { block: string; key: string; words: string } {
  const moved = movedBy(STRIP);
  for (const block of Object.keys(moved)) {
    const keys = moved[block] as Record<string, unknown>;
    for (const key of Object.keys(keys)) {
      const words = keys[key];
      if (typeof words === "string" && words.trim().length >= 60) {
        return { block, key, words: words.trim() };
      }
    }
  }
  throw new Error("the recorded payload carried no hoistable sentence");
}

/** THE (block, key) PAIRS THE RECORDED PAYLOAD ACTUALLY CARRIES under
 *  a name #129 declares standing — read off STRIP by hand, once, and
 *  then checked from BOTH ends by the test below.
 *
 *  IT IS A HAND-LIST AND THAT IS THE POINT. `DECLARED` in e2e/standing.ts
 *  mirrors a declaration in another repository, so it is the one thing
 *  here that can go stale without anything noticing: a key misspelled
 *  there simply never matches, the hoist quietly becomes a no-op for it,
 *  and every v2 assertion in this file would then run against a payload
 *  identical to v1. Deriving this list FROM `DECLARED` would inherit the
 *  same typo and prove nothing — which is exactly what the first version
 *  of this guard did, and falsifying it by misspelling
 *  `no_history_is_not_quiet` left it GREEN, because a block that moves
 *  nothing at all drops out of the result and the loop never visited it.
 *  So the expectation is written independently and both halves are
 *  asserted: the key IS on the recorded payload, and it DID move. */
const HOISTED_BY_THIS_FIXTURE: [string, string][] = [
  ["coverage", "no_history_is_not_quiet"],
  ["read", "components_registry"],
  ["read", "kinds"],
];

test("the hoist moves exactly the keys this recorded payload carries — "
   + "a mirror that has gone stale moves nothing and proves nothing", () => {
    const moved = movedBy(STRIP);
    // ONE — every expected key really is on the RECORDED payload, so
    // the list below cannot be satisfied by a key nobody ever sent.
    for (const [block, key] of HOISTED_BY_THIS_FIXTURE) {
      const carried = STRIP.matches.some((m) => {
        const b = (m as unknown as Record<string, unknown>)[block];
        return b != null && typeof b === "object"
          && key in (b as Record<string, unknown>);
      }) || STRIP.matches.some((m) => {
        // `read` carries a nested `coverage`, which the hoist descends
        // into — the one nesting #129's registry names.
        const r = (m as unknown as Record<string, unknown>).read as
          Record<string, unknown> | undefined;
        const b = r?.[block];
        return b != null && typeof b === "object"
          && key in (b as Record<string, unknown>);
      });
      expect(carried, `${block}.${key} is not on the recorded payload`)
        .toBe(true);
    }
    // TWO — and every one of them actually moved.
    const got = Object.keys(moved).flatMap(
      (b) => Object.keys(moved[b] as object).map((k) => `${b}.${k}`)).sort();
    expect(got).toEqual(
      HOISTED_BY_THIS_FIXTURE.map(([b, k]) => `${b}.${k}`).sort());
    // THREE — and nothing moved that `DECLARED` does not name.
    for (const [block, key] of HOISTED_BY_THIS_FIXTURE) {
      expect(DECLARED[block], `${block}.${key} is not declared`)
        .toContain(key);
    }
    // FOUR — the keys are GONE from every match. Both halves of the
    // point, derived from what was actually moved.
    for (const m of STRIP_V2.matches as Record<string, unknown>[]) {
      for (const block of Object.keys(moved)) {
        const b = m[block];
        if (b == null || typeof b !== "object") continue;
        for (const key of Object.keys(moved[block] as object)) {
          expect(b as Record<string, unknown>,
            `fixture ${m.fixture_id} still carries ${block}.${key}`)
            .not.toHaveProperty(key);
        }
      }
    }
  });

// ---- and the mirror is COMPLETE, not merely non-empty
//
// WHAT THE GUARD ABOVE CANNOT SEE, stated where the next reader meets
// it. It asserts that the keys this RECORDED PAYLOAD carries all
// moved, and that is worth having — it is what catches a misspelling.
// But the recorded payload carries three of the thirty-three declared
// keys, so thirty of them are outside its question entirely. A key
// DROPPED from `DECLARED` moves nothing, is on no fixture, and every
// assertion in this file goes on passing while the sentence rides on
// all 27 matches forever. That is exactly what had happened:
// `DECLARED.read` listed sixteen keys where the route declares
// seventeen, and `a_rate_needs_time` — 3,818 bytes/match, the
// second-largest of them — had never been in the mirror at all.
//
// THE CIRCULARITY IS THE WHOLE DIFFICULTY. Every v2 fixture in this
// file is produced BY `toV2()` FROM `DECLARED`, so no fixture can
// testify about `DECLARED`; it would only ever agree with itself, and
// a key missing from both is missing from the question. Completeness
// needs a source that was never touched by the mirror. `WIRE` is that
// source — key names off production's own `standing_blocks`, which
// api/main.py builds from the registry VERBATIM before it walks a
// single match, so it is the declaration and not the subset that
// happened to move. See e2e/standing-wire.ts for the recording and its
// provenance.

test("the mirror is COMPLETE against the emitter's published "
   + "declaration — a key MISSING from it is red, not silent", () => {
    // BOTH DIRECTIONS, over the block NAMES first. A block dropped
    // from the mirror is the same failure one level up, and a guard
    // that iterated `DECLARED`'s own blocks could not see it.
    expect(Object.keys(DECLARED).sort(),
      "the mirror and the emitter disagree about which BLOCKS exist")
      .toEqual(Object.keys(WIRE).sort());

    // then key by key, per block, as SETS — order is the route's
    // literal and means nothing, presence is everything.
    for (const block of Object.keys(WIRE).sort()) {
      const mirror = [...(DECLARED[block] ?? [])].sort();
      const wire = [...WIRE[block]].sort();
      const missing = wire.filter((k) => !mirror.includes(k));
      const invented = mirror.filter((k) => !wire.includes(k));
      expect(mirror,
        `\`DECLARED.${block}\` does not match the declaration the route `
        + `publishes.\n  MISSING from the mirror (the route hoists `
        + `these, the mirror leaves them on every match): `
        + `${missing.join(", ") || "none"}\n  INVENTED by the mirror `
        + `(nothing on the wire answers to these): `
        + `${invented.join(", ") || "none"}`)
        .toEqual(wire);
    }

    // AND THE MIRROR IS NOT EMPTY, which the set comparison would
    // satisfy if `WIRE` itself were ever gutted. Cheap, and it pins
    // the count the recording was made at.
    const total = Object.values(WIRE).reduce((n, ks) => n + ks.length, 0);
    expect(total, "the recorded declaration has lost keys — re-read "
      + "e2e/standing-wire.ts before relaxing this").toBe(34);
  });

// ---- and the recording itself is FRESH
//
// THE GUARD ABOVE IS HERMETIC AND THEREFORE BLIND TO ONE THING: both
// halves of it live in this repository, so the day the emitter
// declares a thirty-fourth key, `DECLARED` and `WIRE` agree with each
// other and both are wrong. Only the other repository can settle that.
//
// A SKIP IS NOT A PASS. This check reports SKIPPED WITH ITS REASON
// when no backend checkout resolves — never a quiet early return,
// which is the failure this repo fixed on 2026-09-13: a test that
// reported success by not running. Everything else — an unreadable
// ref, a declaration whose shape the extractor does not know, a
// missing python3 — THROWS, because each of those is a fact about the
// emitter or the arrangement and not a reason to say nothing.
//
// It reads `origin/main`, never the working tree: the backend checkout
// on the machine this was written on sat on a feature branch that
// predates #129, and a check that went red over whose branch was out
// would be a red build about nothing.

test("`WIRE` is the emitter's CURRENT declaration — the cross-repo "
   + "freshness check the hermetic guard cannot make", () => {
    const { root, tried } = resolveBackend();
    test.skip(root === null, backendSkipReason(tried));

    const backend = readBackendDeclaration(root as string);
    expect(Object.keys(backend).sort(),
      "backend origin/main declares a different set of BLOCKS than "
      + "e2e/standing-wire.ts records — re-record it")
      .toEqual(Object.keys(WIRE).sort());
    for (const block of Object.keys(backend).sort()) {
      expect([...backend[block]].sort(),
        `backend origin/main's \`${block}\` no longer matches the `
        + "recording in e2e/standing-wire.ts — the emitter moved and "
        + "the recording has to be re-read off a v2 envelope (names "
        + "only; the payload carries positions)")
        .toEqual([...WIRE[block]].sort());
    }
  });

test("`standing_blocks` is ACCOUNTED FOR by the envelope partition — it "
   + "is not named as a key nobody has seen", async ({ page }) => {
    // THE GUARD THAT FIRES FIRST when #129 lands. `standing_blocks` is
    // an envelope key, and every envelope key is CONSUMED, BOOKKEEPING
    // or REGISTERED; one in none of them is reported as unaccounted
    // for. It is CONSUMED — this surface reads it — so nothing should
    // be named.
    await open(page, STRIP);
    await expect(strip(page)).toBeVisible();
    const un = page.getByTestId("watched-envelope-unaccounted");
    await expect(un).toHaveCount(0);
    // NON-VACUITY, in the same run: the namer is alive and would have
    // named it. A key nobody accounts for on the SAME payload is
    // reported, so the count above is a finding and not a dead locator.
    await open(page, { ...STRIP, a_key_nobody_declared: { note: "x" } });
    await expect(page.getByTestId("watched-envelope-unaccounted"))
      .toHaveAttribute("data-keys", "a_key_nobody_declared");
  });

test("`standing_blocks` is CONSUMED and not registered — a key this "
   + "surface reads may not also carry a record saying it does not", () => {
    // THE PARTITION, FROM THE REGISTRY ITSELF. Filing a key that IS
    // drawn under a registered hole is the prose outliving the hole,
    // one direction over — the failure that whole registry exists to
    // prevent, and the reason `detail` was retired from it.
    expect(CONSUMED_ENVELOPE_KEYS).toContain("standing_blocks");
    expect(Object.keys(UNRENDERED_ENVELOPE_KEYS))
      .not.toContain("standing_blocks");
    expect(BOOKKEEPING_ENVELOPE_KEYS).not.toContain("standing_blocks");
    // and `standing` — a DIFFERENT envelope key, the route's own
    // charter sentences — keeps its record. #129 did not touch it.
    expect(Object.keys(UNRENDERED_ENVELOPE_KEYS)).toContain("standing");
  });

test("a sentence that moved to the envelope is still drawn on the card "
   + "it used to ride on — hoisting may not make a hole", async ({ page }) => {
    // THE RULE THIS WHOLE CHANGE IS GOVERNED BY. The method-notes
    // disclosure is where the payload's definitions are read, and
    // `proseNotes` walks the MATCH. Under v2 the standing sentences are
    // not on the match any more, so a walk that stopped there would
    // empty the "definitions" half of that disclosure on every card and
    // say nothing about it.
    //
    // THE SENTENCE IS PICKED OFF THE TRANSFORMATION, never typed: it is
    // whatever the recorded payload actually carried and the route
    // actually moved.
    const moved = aHoistedSentence();
    await open(page, STRIP);
    const notes101 = notes(page, 101).getByTestId("watched-note");
    const seen = await notes101.evaluateAll(
      (els) => els.map((e) => e.textContent!.trim()));
    expect(seen, `the sentence that moved off ${moved.block}.${moved.key} `
      + "is not drawn anywhere on the card").toContain(moved.words);
  });

test("the SAME sentence is drawn from a v1 payload, where it still "
   + "rides on the match", async ({ page }) => {
    // BOTH SHAPES, ONE SURFACE. Production answers `watched-strip-v1`
    // until #129 deploys, and the two repositories deploy
    // independently — so this file is live against a v1 backend for a
    // window of its own. Served AS SENT: no helper upgrades it.
    const moved = aHoistedSentence();
    await openAsSent(page, STRIP);
    const seen = await notes(page, 101).getByTestId("watched-note")
      .evaluateAll((els) => els.map((e) => e.textContent!.trim()));
    expect(seen, "a v1 payload lost a sentence that is ON its match")
      .toContain(moved.words);
  });

test("no sentence is drawn TWICE when the envelope and the match both "
   + "carry it", async ({ page }) => {
    // THE HOIST DROPS A KEY ONLY WHILE THE EMITTER IS STILL SENDING THE
    // DECLARED CONSTANT — so a block that carries something else keeps
    // it, ON THE MATCH, and the envelope's standing copy rides beside
    // it. That is the one payload where a naive "walk the match, then
    // walk the envelope" draws one sentence twice.
    //
    // The served payload is the v2 one with the moved sentence PUT BACK
    // on match 101, which is exactly the shape `_hoisted`'s equality
    // guard produces.
    const moved = aHoistedSentence();
    const matches = (STRIP_V2.matches as Record<string, unknown>[])
      .map((m) => (m.fixture_id === 101
        ? { ...m, [moved.block]: {
              ...(m[moved.block] as Record<string, unknown>),
              [moved.key]: moved.words } }
        : m));
    await openAsSent(page, { ...STRIP_V2, matches });
    const seen = await notes(page, 101).getByTestId("watched-note")
      .evaluateAll((els) => els.map((e) => e.textContent!.trim()));
    expect(seen.filter((t) => t === moved.words).length,
      "the sentence is drawn twice on one card").toBe(1);
    // and the OTHER cards, which only have the envelope's copy, still
    // draw it exactly once
    const other = await notes(page, 202).getByTestId("watched-note")
      .evaluateAll((els) => els.map((e) => e.textContent!.trim()));
    expect(other.filter((t) => t === moved.words).length).toBe(1);
  });

test("the envelope's own words about the move are the ROUTE'S, and the "
   + "map it publishes resolves on the payload it rides on", () => {
    // `where` IS THE WHOLE REACHABILITY STORY. A client that still
    // reads `matches[].read.registered_holes` meets a NAMED FACT
    // instead of a hole, and a map that points at nothing is worse than
    // no map at all. This checks the fixture the surface is tested
    // against actually has that property — the same assertion #129
    // makes on the backend, on this side of the wire.
    const sb = STRIP_V2.standing_blocks as Record<string, unknown>;
    expect(sb.moved).toBe(STANDING_RIDES_ONCE);
    expect(sb.moved_from).toBe(WATCHED_STRIP_V1);
    expect(sb.moved_in).toBe(WATCHED_STRIP_V2);
    expect(STRIP_V2.version).toBe(WATCHED_STRIP_V2);
    const where = sb.where as Record<string, string>;
    expect(Object.keys(where).length).toBeGreaterThan(0);
    for (const [old, next] of Object.entries(where)) {
      expect(old.startsWith("matches[].")).toBe(true);
      let node: unknown = STRIP_V2;
      for (const part of next.split(".")) {
        expect(node && typeof node === "object", `${old} -> ${next}`)
          .toBeTruthy();
        node = (node as Record<string, unknown>)[part];
      }
      expect(node, `${old} -> ${next} resolves to nothing`)
        .not.toBe(undefined);
    }
  });

test("the version mismatch is a NAMED fact on a v1 payload, and every "
   + "declared match is still drawn under it", async ({ page }) => {
    // THE WINDOW THIS SURFACE HAS TO SURVIVE, drawn. A v1 backend
    // feeding a v2 client must produce the notice `ContractNotice` was
    // written for — not a crash, not a blank, and not a silent render
    // against meanings the payload no longer promises.
    await openAsSent(page, STRIP);
    await expect(strip(page)).toBeVisible();
    const note = page.getByTestId("watched-contract");
    await expect(note).toBeVisible();
    await expect(note).toHaveAttribute("data-got", WATCHED_STRIP_V1);
    await expect(note).toHaveAttribute("data-want", WATCHED_STRIP_V2);
    // IT KEEPS DRAWING, which is the half a blank would have lost.
    await expect(page.getByTestId("watched-match"))
      .toHaveCount(STRIP.matches.length);
    // and nothing on a v1 payload is reported as an unaccounted key:
    // `standing_blocks` is simply absent, which is not a finding.
    await expect(page.getByTestId("watched-envelope-unaccounted"))
      .toHaveCount(0);
  });

test("a v1 payload still draws every figure it always drew — the "
   + "contract notice is a caveat, not a downgrade", async ({ page }) => {
    // NON-VACUITY FOR THE TEST ABOVE. "It keeps drawing" is worth
    // nothing if what it draws is an empty card, so this pins the same
    // figures the v1 tests elsewhere in this file pin, on the v1 wire,
    // with the notice up.
    await openAsSent(page, STRIP);
    await expect(match(page, 101).getByTestId("watched-hold-n"))
      .toContainText("band [");
    await expect(match(page, 101).getByTestId("watched-branches"))
      .toContainText("n=");
    const seen = await notes(page, 101).getByTestId("watched-note")
      .evaluateAll((els) => els.map((e) => e.textContent!.trim()));
    expect(seen.length, "a v1 card drew no notes at all")
      .toBeGreaterThan(0);
    expect(new Set(seen).size, "a v1 card repeats a note")
      .toBe(seen.length);
  });

test("the standing charter the route owns is still reachable from the "
   + "match it is about", async ({ page }) => {
    // `state.period_stays_on_the_strip` is the one hoisted sentence the
    // ROUTE owns rather than an emitter, and it is the sentence a
    // reader wants at exactly the moment a card looks wrong — a match
    // at half-time, still on the strip, with its clock refusing. It
    // must not be the casualty of the hoist.
    //
    // THE FIXTURE IS THE RECORDED ONE WITH THE ROUTE'S OWN SENTENCE ON
    // IT, verbatim off api/main.py, then put through the route's hoist.
    const halfTime = {
      ...STRIP,
      matches: [{ ...AHEAD, state: {
        ...AHEAD.state, clock_display: "45'+5'",
        period_stays_on_the_strip: PERIOD_STAYS_ON_THE_STRIP } }],
    };
    // it is DECLARED, so the hoist takes it off the match
    expect(Object.keys(movedBy(halfTime).state as object))
      .toContain("period_stays_on_the_strip");
    await open(page, halfTime);
    const seen = await notes(page, 101).getByTestId("watched-note")
      .evaluateAll((els) => els.map((e) => e.textContent!.trim()));
    expect(seen, "the route's own standing sentence is drawn nowhere")
      .toContain(PERIOD_STAYS_ON_THE_STRIP);
  });
