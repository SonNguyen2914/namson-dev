// The review tail — types and one fetch, mirroring GET /api/picker/review.
//
// WHAT THIS SURFACE IS. The board loses a fixture at kickoff. This is the
// other half: the finished matches of the last few days, each carrying
// THREE things that are deliberately never collapsed into one.
//
//   1. WHAT THE PICKER SAID BEFORE KICKOFF — the tier gaps, the shape, the
//      Stage-1 gaps, and (when it was frozen) the price at capture.
//   2. WHAT HAPPENED — the final score AND the shot state, because the
//      result alone hides the evidence behind it.
//   3. WHETHER IT FIT — two verdicts, `favourite_won` (the scoreboard) and
//      `confirmed_at_20` (the tape), derived separately. They disagree,
//      and the disagreement is the whole value of the page.
//
// THE ONE RULE THIS FILE EXISTS TO CARRY INTO THE UI. A CAPTURED read and
// a RECONSTRUCTED one are not the same evidence and must never be drawn
// the same. A capture is what the picker actually said, frozen before the
// match. A reconstruction is the picker's own code re-run over an archive
// rewound to that kickoff — honest, but rebuilt after the fact, and weaker
// for it. `origin` is the discriminator; the renderer branches on it
// structurally, not merely by colour (see components/ReviewCard.tsx).
//
// NOT A SIGNAL SURFACE, and less so than the board: nothing here is a
// probability, an edge or a recommendation, and NO RUNNING TALLY of hits
// is kept anywhere in this module or the components that read it. A hit
// count over a handful of matches reads as evidence it is not.

import {
  BlendWeights, DEFAULT_DAYS, KalshiQuote, ModelVsMarket, RetryableRead,
  Shape, Src,
  TierPair,
} from "./pickerApi";
import { detailText } from "./httpFailure";
import { askedWaitMs } from "./retryAfter";

/** The two ways a pre-kickoff read can exist. A third state — neither —
 *  is carried as `state: null` with `unavailable_reason` naming why. */
export type ReviewOrigin = "captured" | "reconstructed";

/** The picker row as it stood before kickoff. A CAPTURED state is a whole
 *  board row (it was one), so it carries `kalshi`; a RECONSTRUCTED state
 *  is `stages.compare` output, which has no book snapshot and no event id
 *  — that absence is a fact about reconstruction and is rendered as one,
 *  never as an empty price cell. */
export interface PreKickoffRow {
  refused: false;
  league: string;
  home: string;
  away: string;
  favourite: string;
  opponent: string;
  fav_side: "home" | "away";
  resolution: Record<string, string>;
  ppg_gap: number;
  gdg_gap: number;
  rank_gap: number;
  gp_current: { home: number | null; away: number | null; min: number | null };
  /** present on a read frozen after the season blend shipped
   *  (2026-08-31); absent on a RECONSTRUCTION, which is rebuilt through
   *  the legacy hard switch on purpose — re-rating a finished match
   *  under a design the picker did not have at kickoff is the one thing
   *  the reconstruction path exists to prevent. */
  weights?: BlendWeights | null;
  /** WHICH RULE NAMED THE FAVOURITE THIS CAPTURE IS SIGNED FROM, and
   *  the field it was named on when there was one.
   *
   *  All three are OPTIONAL because a capture frozen before they
   *  existed carries none, and a reader that turned a missing
   *  `fav_source` into "the current rule" would date a record it never
   *  read. The field rule emits `"field"` with a `field` block on a
   *  cross-league row; the tier triple emits `"rank"` and carries no
   *  field.
   *
   *  THAT PAIR NAMES A RULE, NOT AN AGE. The backend still reaches the
   *  tier triple on a cross-league row whose competition has no
   *  measured field, so "no field, source rank" is what a pre-fix
   *  capture and a present-day Leagues Cup tie both look like. Every
   *  reader of these three keys must claim the rule and not the date —
   *  see the banner in components/ReviewCard.tsx. */
  cross_league?: boolean | null;
  fav_source?: string | null;
  field?: unknown;
  src: Src;
  ranks: { fav: number; opp: number };
  tiers: { ovr: TierPair; atk: TierPair; def: TierPair };
  tier_gaps: { ovr: number; atk: number; def: number };
  shape: Shape;
  kickoff?: string | null;
  event_id?: string | null;
  /** captured reads only — a reconstruction never has a book */
  kalshi?: KalshiQuote | null;
}

/** `stages.compare` refuses a fixture whose club has no row in the table
 *  in use (a promoted side, most often). A reconstruction can hit that
 *  too, and it is a READ THAT DOES NOT EXIST — not a read of zero. */
export interface PreKickoffRefusal {
  refused: true;
  league?: string;
  home?: string;
  away?: string;
  club: string;
  reason: string;
}

export type PreKickoffState = PreKickoffRow | PreKickoffRefusal;

/** Everything the reconstruction discloses about itself. A refusal keeps
 *  this object with `season_file: null` and the candidate files it looked
 *  at — "your archive stops before this match" is a fixable fact and must
 *  reach the screen. */
export interface ReconSource {
  season_file: string | null;
  season_file_sha256?: string | null;
  season_file_last_fixture?: string | null;
  season_year?: string | null;
  prior_file?: string | null;
  results_in_table?: number | null;
  src?: Src | null;
  min_current_gp?: number | null;
  rewound_to?: string | null;
  archive_fixture_id?: number | null;
  archive_result?: { home: number; away: number } | null;
  considered?: { path: string; last_fixture: string | null }[];
}

export interface PreKickoff {
  origin: ReviewOrigin;
  origin_label: string;
  origin_note: string;
  /** captured only */
  captured_at: string | null;
  captured_seconds_before_kickoff: number | null;
  board_date: string | null;
  /** reconstructed only */
  reconstructed_from: ReconSource | null;
  unavailable_reason: string | null;
  state: PreKickoffState | null;
}

export interface SideCounts {
  shots: number;
  on_target: number;
  corners: number;
  crosses: number;
  take_ons: number;
  saves: number;
}

/** One checkpoint of the tape. RAW COUNTS ALWAYS — the event count is
 *  part of the answer, and a bare share hides that 0-0 on target and 3-1
 *  on target are different matches. Favourite-relative fields are null
 *  when no pre-kickoff favourite is known: the page never invents a side
 *  to have been right about. */
export interface Checkpoint {
  checkpoint: string;
  cutoff_minute: number | null;
  home: SideCounts;
  away: SideCounts;
  score: { home: number; away: number };
  included_plays: number | null;
  fav_side: "home" | "away" | null;
  shot_share: number | null;
  tilt: number | null;
  tilt_label: string | null;
  tilt_band: number;
  tilt_note: string;
  on_target: { fav: number; opp: number; lead: number } | null;
}

export interface ShotState {
  at_20: Checkpoint | null;
  before_first_goal: Checkpoint | null;
  full_time: Checkpoint | null;
  first_goal_minute: number | null;
  error: string | null;
  /** WHY A NATIONAL SHOT STATE IS NOT KNOWN, by code (parity W1.5;
   *  TRIVELA src/match_archive/tail.py SHOTS_NOT_KNOWN): not_requested,
   *  no_play_by_play_published, empty_play_by_play, team_ids_missing.
   *  Null on a read tape and on a FAILED feed (whose failure is in
   *  `error`). Absent on the league review, which sends no code. Read by
   *  lib/hubParity `shotGap`. */
  not_known_reason?: string | null;
  /** where a read tape came from ("espn_play_by_play" on a national
   *  row); null when nothing was read. Absent on the league review. */
  source?: string | null;
}

/** TWO verdicts, never one tick. Either can be null, which means NOT
 *  KNOWN and must never render as a no. */
export interface Fit {
  favourite_won: boolean | null;
  favourite_won_reason: string | null;
  confirmed_at_20: boolean | null;
  confirm_reason: string | null;
  confirm_rule: string;
  confirm_note: string;
  checkpoint_minute: number;
}

export interface ReviewRow {
  league: string;
  espn: string;
  event_id: string;
  competition_id: string;
  kickoff: string | null;
  home: string | null;
  away: string | null;
  status_detail: string | null;
  result: {
    home: number; away: number;
    winner: "home" | "away" | "draw";
    source: string;
  } | null;
  pre_kickoff: PreKickoff;
  shot_state: ShotState;
  fit: Fit;
  /** The market at the T-10 lock, read by the backend from the match
   *  archive's stored rung (2026-10-01). OPTIONAL in the type because an
   *  older backend sends no such key; the card names that absence rather
   *  than drawing a blank. */
  market_t10?: MarketT10 | null;
  /** THE MODEL AND MARKET AT THE T-10 LOCK (Son, 2026-10-07): the board
   *  card's model-vs-market block as the backend's T-10 sweep froze it
   *  inside the match's last ten minutes (backend src/mm_lock/), or
   *  `not_recorded` when no lock was taken — never back-filled. OPTIONAL
   *  because an older backend sends no such key; the card says so. */
  mm_lock?: MmLock | null;
  /** Which outcome happened and whether each side's top outcome at the
   *  lock was it. PER MATCH ONLY: nothing on the site tallies these. */
  result_lean?: ResultLean | null;
  /** THE RESEARCH SEAL (backend src/seal.py): true on a row whose outcome
   *  the backend withholds until the look; `result` is then null with
   *  `result_missing_reason: "sealed"`. Absent on every other row. */
  sealed?: boolean;
  result_missing_reason?: string | null;
}

/** The frozen block: the board's `ModelVsMarket` shape, plus where and
 *  when it was frozen. On `not_recorded` / `unread` every value is null
 *  and `note` says why in words. */
export interface MmLock extends Omit<ModelVsMarket, "verdict"> {
  status: "recorded" | "not_recorded" | "unread";
  reason: string | null;
  note: string | null;
  source?: string;
  locked_at: string | null;
  kickoff_at_lock: string | null;
  seconds_before_kickoff: number | null;
  verdict: ModelVsMarket["verdict"] | null;
}

export type LeanOutcome = "H" | "D" | "A";

export interface ResultLean {
  status: "compared" | "not_recorded" | "unread" | "no_result";
  reason: string | null;
  /** the 90-minute result where the row carries one, else the final
   *  score — null when the match was decided after 90 minutes with no
   *  90-minute result on the row */
  outcome: LeanOutcome | null;
  outcome_basis: "result_90" | "final_score" | null;
  /** each side's single top outcome at the lock; null on a missing read
   *  or a tie at the top (`*_lean_why`) */
  model_lean: LeanOutcome | null;
  model_lean_why: string | null;
  model_matched: boolean | null;
  market_lean: LeanOutcome | null;
  market_lean_why: string | null;
  market_matched: boolean | null;
}

export type MarketSide = "home" | "draw" | "away";

export interface MarketLeg {
  label: string | null;
  ticker?: string | null;
  ask_c: number | null;
  mid_c: number | null;
  bid_c?: number | null;
}

export interface MarketT10 {
  status: "present" | "absent";
  absent_reason: string | null;
  absent_detail?: string | null;
  absent_note: string | null;
  source?: string;
  rung?: string;
  captured_at: string | null;
  seconds_before_kickoff: number | null;
  price_clock: {
    quotes_captured_at: string | null;
    seconds_before_kickoff: number | null;
    basis?: string;
  } | null;
  event_ticker?: string | null;
  legs: Partial<Record<MarketSide, MarketLeg | null>> | null;
  ask_sum_c: number | null;
  mid_sum_c: number | null;
  overround_c: number | null;
  overround_reason?: string | null;
  market_favourite: {
    side: MarketSide | null;
    label: string | null;
    basis: "mid" | "ask" | null;
    price_c: number | null;
    tie: boolean;
    tied_sides: MarketSide[];
    reason: string | null;
  } | null;
  picker_favourite: { side: MarketSide; label: string | null } | null;
}

/** A `post` fixture that did not actually complete — postponed, abandoned.
 *  Listed, never filtered: treating one as a 0-0 would invent a result. */
export interface ReviewRefusal {
  league: string;
  espn: string;
  event_id: string;
  competition_id?: string;
  kickoff?: string | null;
  home?: string | null;
  away?: string | null;
  status_detail?: string | null;
  reason: string;
}

/** Per-league provenance inventory. These are counts of EVIDENCE, not of
 *  outcomes: how many finished fixtures had a frozen read, how many had to
 *  be rebuilt, how many have no read at all. They sum to `finished`, so
 *  every one of them is shown against its own n. No outcome is tallied
 *  here or anywhere else on this surface. */
export interface ReviewLeagueMeta {
  finished: number;
  captured: number;
  reconstructed: number;
  unavailable: number;
  error: string | null;
  /** NATIONAL TAIL ONLY (GET /api/championships/review): where this
   *  column's finished matches were read from — "archive", or ESPN's
   *  scoreboard where the archive has nothing yet ("espn_fallback",
   *  "archive+espn_fallback"), with the backend's own sentence. Absent on
   *  the club review, which has one source. */
  source?: string;
  source_note?: string | null;
  /** kicked off, not yet finalized by the archive */
  awaiting_finalize?: number;
}

/** Which snapshot backend answered, and whether it can write at all. This
 *  is why "nothing was captured" can always be told apart from "capture
 *  was never configured here" — and on a box where it is not configured,
 *  the page has to say so, because otherwise every read being a
 *  reconstruction looks like a coincidence. */
export interface StoreDescription {
  backend: string;
  writable: boolean;
  note?: string | null;
  [k: string]: unknown;
}

export interface Review {
  generated_at: string;
  date: string;
  back: number;
  window: { from: string; to: string };
  store: StoreDescription;
  /** THE COMPETITIONS THIS SWEEP ACTUALLY READ, one entry each.
   *
   *  A key is written for every competition the backend swept, BEFORE
   *  it fetched anything — so a competition that was read and failed
   *  still has one (carrying `error`), and a competition with NO KEY
   *  AT ALL was never read. That is not a subtlety; it is the whole
   *  difference between "nothing finished" and "we never looked", and
   *  it is the only place the payload records it. See `readHere`. */
  leagues: Record<string, ReviewLeagueMeta>;
  finished: ReviewRow[];
  refusals: ReviewRefusal[];
  /** PRESENT ONLY WHEN THE CALLER NARROWED THE SWEEP (backend PR #123,
   *  2026-09-10); it lists what was ASKED FOR. Absent on the declared
   *  review, and that absence is the sentence "this is what the board
   *  declares".
   *
   *  It matters here for the same reason it matters on the board:
   *  `leagues` is the shape a DECLARATION has, the landing page derives
   *  per-column state from it, and a finished Leagues Cup once walked
   *  back onto a board that had removed it through exactly this
   *  payload. Nothing may read a narrowed key set as the operator's
   *  columns. */
  narrowed_to?: string[] | null;
  /** Competitions with finished fixtures here and no column of their
   *  own (`tables.FOLDED_INTO_COLUMNS`), with their meta. Read only by the
   *  Cups tab. */
  folded?: Record<string, ReviewLeagueMeta & { folded_into?: string[] }>;
}

/** DID THIS SWEEP READ THAT COMPETITION AT ALL?
 *
 *  The three states a finished tail must keep apart, and this function
 *  separates the second from the first:
 *
 *    1. ASKED, AND NONE FINISHED — a key, `finished: 0`, no error. The
 *       tail says "no fixtures finished in this window", which is a
 *       measurement.
 *    2. NEVER ASKED — no key. The tail must NOT say zero. Nothing was
 *       measured, and rendering an unread competition as an empty one
 *       is the defect `review_competitions()` was written against:
 *       "No Champions League fixtures finished in the last 7 days" over
 *       six that were played.
 *    3. ASKED AND THE READ FAILED — a key carrying `error`, in the
 *       backend's own words. Already distinguished by `meta.error`.
 *
 *  `meta === undefined` IS the payload's own record of (2), not an
 *  inference: `assemble_review` writes each competition's meta before
 *  it fetches, so the key survives every failure and is absent only
 *  when the sweep never covered it. */
export function readHere(review: Review | null, slug: string): boolean {
  return !!review && Object.prototype.hasOwnProperty.call(review.leagues, slug);
}

/** THE REVIEW'S DECLARATION, OR THE ADMISSION THAT THIS PAYLOAD IS NOT
 *  IT — the exact counterpart of `pickerApi.declarationOf`, and here for
 *  the same reason.
 *
 *  Nothing derives the landing page's column set from this payload
 *  today; that door was closed on 2026-09-08 after the review's keys
 *  walked a removed Leagues Cup back onto the board. This function
 *  exists so that if anything ever reads these keys as columns again,
 *  it reads them through a check that can tell a narrowed answer from
 *  the operator's declaration — rather than through `Object.keys`,
 *  which cannot. `null` is "this payload was never asked that
 *  question"; an empty array would be the different claim "it declares
 *  nothing". */
export function reviewDeclarationOf(review: Review): string[] | null {
  return review.narrowed_to == null ? Object.keys(review.leagues) : null;
}

/** DID THE REVIEW ANSWER THE QUESTION WE ASKED IT?
 *
 *  True only when `narrowed_to` covers every slug asked for. A backend
 *  deployed behind this frontend does not know the parameter, drops it,
 *  and answers 200 with its DECLARED sweep — four other competitions'
 *  finished matches and none of this one. `readHere` already refuses to
 *  render that as zero; this names WHY, so the page can say the read
 *  did not answer rather than leaving the reader to guess. Mirrors
 *  `pickerApi.askHonoured` exactly. */
export function reviewAskHonoured(
  review: Review, asked: readonly string[],
): boolean {
  const got = review.narrowed_to;
  return Array.isArray(got) && asked.every((s) => got.includes(s));
}

/** THE TAIL'S BACK WINDOW IS THE BOARD'S FORWARD WINDOW, DERIVED.
 *
 *  A league column should tell one continuous story, so the finished
 *  tail below the divider opens at the same length as the fixtures
 *  above it; two different windows would make the tail read as a
 *  separate page. That has been the rule since the tail was built and it
 *  is unchanged. What changed on 2026-09-16 is that it is now ENFORCED
 *  BY THE CODE instead of asserted by a comment.
 *
 *  WHAT THE COMMENT SAID, AND WHAT THE CODE HELD. Three lines above the
 *  number 8, this said "7 is the default because it MATCHES THE BOARD'S
 *  FORWARD WINDOW". Both halves were wrong at once: the value was not 7,
 *  and the forward window was not 7 either — the operator moved both to
 *  8 on 2026-09-15 and only one of the two copies knew. A comment that
 *  documents a value the code does not hold is worse than no comment,
 *  because it is read as a check that somebody performed.
 *
 *  AND THE BACKEND'S 7 IS NOT THIS NUMBER. `picker/review.DEFAULT_BACK_
 *  DAYS = 7` is what GET /api/picker/review answers a caller that names
 *  no window. This frontend always names one — `fetchReview(back)` puts
 *  it in the query string on every request — so that default is never
 *  the tail's length and the two are not required to agree. They are
 *  different answers to different questions, and this is the one the
 *  board is read with. */
export const DEFAULT_BACK = DEFAULT_DAYS;
/** The back-window choices, with the default always among them. The
 *  endpoint accepts 1..30 and 422s outside that rather than clamping, so
 *  this list may never grow past 30.
 *
 *  BUILT RATHER THAN TYPED, for the same reason as the line above: as a
 *  literal it read [1, 3, 8, 14, 30] beside a comment about 7, and it
 *  did not contain 7 at all. The chips that offered these came off on
 *  2026-09-15 and the list is kept as what the endpoint accepts — a spec
 *  outliving its control — so nothing on screen would show it drifting
 *  out of step with the default again. */
export const REVIEW_WINDOWS: readonly number[] =
  [...new Set([1, 3, DEFAULT_BACK, 14, 30])].sort((a, b) => a - b);
export const MAX_BACK = 30;

/** True when this pre-kickoff state is a full read rather than a refusal
 *  or an absence. Written as a guard so no caller has to remember which
 *  of the three shapes it is holding. */
export function isRead(s: PreKickoffState | null | undefined): s is PreKickoffRow {
  return !!s && s.refused === false;
}

/** The favourite's share of the shots at a checkpoint, as a percentage
 *  string. Null renders as an em dash — a checkpoint with no favourite is
 *  not a 50%. */
export const pct = (v: number | null | undefined) =>
  v == null ? "—" : `${Math.round(v * 100)}%`;

/** `leagues` ASKS FOR COMPETITIONS BY NAME, exactly as `fetchBoard`
 *  does, and the two are deliberately the same shape: a page narrowed
 *  to one competition asks BOTH endpoints the same question, or its
 *  upper half is about the Champions League and its finished tail is
 *  about somebody else's week.
 *
 *  OMITTING IT IS WHAT KEEPS A REMOVED COMPETITION OFF THE LANDING
 *  PAGE. `/trivela` passes nothing, so the request URL, the
 *  backend's cache key and the payload are the strings they have always
 *  been, and the answer carries no `narrowed_to` to be mistaken for a
 *  declaration.
 *
 *  The query parameter needs no proxy allowlist change:
 *  `pages/api/picker/[...path].ts` forwards `req.url`'s query string
 *  verbatim and gates only on the PATH, which `picker: ["board",
 *  "review"]` already allows. Confirmed by reading that handler, not
 *  assumed — and pinned by the unmocked proxy test in
 *  e2e/finished-is-asked-for.spec.ts. */
export async function fetchReview(
  back: number, signal?: AbortSignal, leagues?: readonly string[],
): Promise<Review> {
  const ask = leagues && leagues.length > 0
    ? `&leagues=${encodeURIComponent(leagues.join(","))}` : "";
  return readReview(`/api/picker/review?back=${back}${ask}`, signal);
}

/** THE NATIONAL FINISHED TAIL (2026-09-27) — GET /api/championships/review.
 *
 *  The same payload shape as the club review, so the Championships
 *  board's columns render their finished tail through the SAME
 *  `ReviewTail` the league columns use, with every one of its states:
 *  read and none finished, read and failed, never asked. The backend
 *  reads it FROM THE MATCH ARCHIVE; where the archive has nothing yet it
 *  reads ESPN's scoreboard and says so on the column's meta (`source`,
 *  `source_note`) and on every such row (`result.source`). It writes
 *  nothing, and it is not the club board: asking it costs no snapshot.
 *
 *  Before this route existed the Championships tails said they were
 *  never asked. A backend deployed behind this frontend without the
 *  route answers 404 through the proxy, which `readReview` turns into a
 *  named failure — "could not be read", never "none finished". */
export async function fetchChampionshipsReview(
  back: number, signal?: AbortSignal,
): Promise<Review> {
  return readReview(`/api/championships/review?back=${back}`, signal);
}

/** One review request, read with every failure named. Shared by both
 *  reviews so the two can never disagree about what a failure is. */
async function readReview(url: string, signal?: AbortSignal): Promise<Review> {
  let r: Response;
  try {
    r = await fetch(url, { signal });
  } catch (e) {
    // Same rule as the board's fetch: an abort is the caller's own
    // cancellation and is rethrown untouched; anything else is the
    // browser's raw network vocabulary, which is not a message.
    if (e instanceof DOMException && e.name === "AbortError") throw e;
    throw new RetryableRead(
      "the request never reached the server — check the connection and try again");
  }
  if (!r.ok) {
    let detail = "";
    try {
      const body = await r.json();
      detail = detailText(body, r.status);
    } catch { /* non-JSON body; the status is all we have */ }
    const message = detail || `review request failed (${r.status})`;
    throw r.status >= 500 || r.status === 429
      ? new RetryableRead(message, false, askedWaitMs(r)) : new Error(message);
  }
  // A 200 IS NOT A PAYLOAD. `return r.json()` folded three findings
  // into one: a SyntaxError in the browser's own vocabulary for a 204
  // or an upstream HTML error page — which is debugging text, not the
  // named situation this function is careful to give every other
  // failure — and, worse because it does not throw at all, a literal
  // `null` body handed back typed as Review. The caller renders that as
  // the review having nothing on it, which is a claim about the slate
  // made off a read that never landed.
  const raw = await r.text();
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    throw new Error(
      `the server answered ${r.status} with a body that is not JSON `
      + `(${raw.length} characters) — that is an answer we could not `
      + "read, not an empty review");
  }
  if (body === null || typeof body !== "object") {
    throw new Error(
      `the server answered ${r.status} with ${JSON.stringify(body)} `
      + "where a review was expected — there is no payload here, and it "
      + "must not be read as an empty one");
  }
  return body as Review;
}
