// The picker board — types and one fetch, mirroring GET /api/picker/board.
//
// WHAT THIS SURFACE IS. src/picker ranks upcoming fixtures by the size of
// the measured table gap between the two clubs, annotates each with
// within-league quintile tiers, and hands the list over. It RANKS, NEVER
// CUTS: there is no qualifying bar in the backend and none may be added
// here. Stage 2's tiers and shape label, and the Kalshi quote, ANNOTATE —
// they never veto a row. So nothing in this module filters, and the only
// ordering it applies is the one the board is defined by.
//
// It is not a signal surface: no model runs on it, no probability of ours
// exists for these fixtures, and no number here is an edge.

import type { RatingsAsOf } from "./ratingsAsOf";
import type { NextMatch } from "./offSeason";
import { detailText } from "./httpFailure";
import { saysBackendOffline } from "./backendOffline";
import { askedWaitMs } from "./retryAfter";

export type Src = "current" | "prior";

/** How much of a club's rating came from THIS season.
 *
 *  The board no longer switches between two seasons at a threshold — it
 *  BLENDS them per club by that club's own games played,
 *  w_current = GP/(GP+k) with k = 10 (backend ledger row 25). So "which
 *  season" stopped being a yes/no, and `src` survives only as the
 *  rounding of this number that older readers understand.
 *
 *  THE WEIGHT IS THE TRUTH: a row that reports 0.375 can say "38% this
 *  season", which a badge cannot. `null` means no blend ran at all
 *  (a read reconstructed through the legacy switch) — which is a
 *  different fact from a weight of zero, and must not render alike. */
export interface BlendWeights {
  home: number | null;
  away: number | null;
  /** the fixture's own weight: a match is only as current-season as its
   *  less-played club */
  min: number | null;
  k: number;
  /** set only under the frozen-weight research control */
  constant: number | null;
  basis: {
    home: BlendBasis | null;
    away: BlendBasis | null;
  };
}

/** "blend" — both seasons; "current_only" — no prior row at all, and
 *  enough games played to be rated without one (weight reported as 1);
 *  "prior_only" — no games played yet, so there is nothing to weight. */
export type BlendBasis = "blend" | "current_only" | "prior_only";

/** [favourite's tier, opponent's tier]; 1 = best fifth of the league. */
export type TierPair = [number, number];

/** [favourite's own rate, opponent's own rate] — each measured on the
 *  scale of the league that club was rated in, which is why the pair
 *  survives a fixture whose two clubs share no scale. Either side is
 *  null when that club has no row in the table in use: MISSING IS NEVER
 *  ZERO, and a 0.00 ppg would read as a side that lost every game. */
export type RatePair = [number | null, number | null];

/** WHAT A LEAGUE-AVERAGE CLUB OF ONE LEAGUE SCORES AGAINST A
 *  LEAGUE-AVERAGE CLUB OF THE OTHER, in goals (backend
 *  src/picker/league_meeting.py, 2026-09-10).
 *
 *  IT IS A CLAIM ABOUT TWO LEAGUES AND NOT ABOUT THESE TWO CLUBS, which
 *  is the whole reason it can be shown where `gdg_gap` is withheld: the
 *  clubs share no scale, the leagues do. `gd` therefore does NOT always
 *  agree in sign with the row — Como is the field favourite over RB
 *  Leipzig while Serie A sits just under the Bundesliga, so this reads
 *  −0.08 on a row the field signs the other way, and that disagreement
 *  is the block being about what it says it is about.
 *
 *  ABSENT, NEVER NULL, when either league has no measured level. */
export interface LeagueGap {
  gd: number;
  gf: number;
  ga: number;
  basis: string;
  leagues: { fav: string; opp: string };
}

export type Shape = "CLEAN" | "HOLLOW" | "SPLIT";

/** How the three shapes ORDER, declared beside the type they order so
 *  the two cannot drift apart. CLEAN is a gap the tiers back on all
 *  three dimensions and HOLLOW is one they do not back at all, so this
 *  is "how well backed", descending.
 *
 *  It is `Record<Shape, number>` on purpose: a value added to `Shape`
 *  fails the BUILD here rather than falling through a `??` in
 *  lib/pickerSort.ts into the bucket that means "this row has no
 *  shape". A shape the board has never heard of is not a row without
 *  one, and the sort control says so in words when such a row is
 *  actually on the board. */
export const SHAPE_ORDER: Record<Shape, number> = {
  CLEAN: 2, SPLIT: 1, HOLLOW: 0,
};

/** THE AXES A FIELD IS DEFINED ON. Named here, beside the blocks that
 *  are keyed by it, so `RowField`'s three-of-three and
 *  `RowFieldPartial`'s some-of-three are the SAME three — and so
 *  fieldApi.AXIS_ORDER, which is the reading order, cannot drift from
 *  the set. */
export type FieldAxisKey = "ovr" | "atk" | "def";

/** ONE CLUB ON ONE AXIS OF THE FIELD — its place among the competition's
 *  own entrants rather than among its league's.
 *
 *  `tier` is THE FIRST BAND OF `tier_set`, never the read on its own:
 *  the set is every band this club's 95% interval touches, and a surface
 *  printing the bare number asserts a placement the measurement refuses.
 *  See lib/fieldApi.tierSet, which is the one place that is decided. */
export interface FieldSide {
  rank: number;
  tier: number;
  tier_set: number[];
  straddles: boolean;
  below_floor: boolean;

  /* THE NOTE IS NOT HERE, AND `below_floor` IS THE INDEX TO IT.
     The sentence the dagger says on hover is `Board.field_floor_note`,
     once per response. It used to be asked for on this object — the
     card read `side.fav.floor_note` — and the board has never sent it,
     so from the day the board began feeding these cards every
     below-floor dagger rendered `title=""`: a mark that says nothing,
     beside the one number on the card it is there to qualify.

     THE FIX WAS NOT TO ADD THE KEY HERE. `BELOW_FLOOR_NOTE` is a
     500-byte constant, and a Champions League card whose two clubs are
     both refused on all three axes would carry SIX copies of it inside
     one block. `snapshots.capture_rows` freezes whole rows onto the
     backend's volume on every production GET, so that is ~3KB per cup
     row per capture, forever — the growth pattern that filled the
     volume on 2026-07-25. It rides the envelope instead, exactly as
     `field_unit_notes` does and for the same reason.

     See fieldApi.floorNoteFor, which is the one place the note is
     resolved for a card, from whichever producer fed it. */

  /* THE MEASUREMENT THE RANK AND THE TIER WERE READ OFF (backend
     2026-09-16). The operator: "they all have ovr, atk, def tiers but
     dont have the actual number to rank is not consistent and doesnt
     make sense". He is comparing two surfaces — this card printed the
     rank and the band and could not print 1964, while
     /trivela/ratings printed the value and its half-width for
     the same clubs off the same fit.

     ALL THREE OPTIONAL, AND ABSENT IS NOT ZERO. A board served by a
     backend that predates the change carries none of them, and a card
     must then draw what it drew before rather than a club whose elo is
     0. That is the ordering constraint between the two repositories:
     this type ships first and tolerates the old payload.

     THEY ARE OPTIONAL TOGETHER AND THEY ARE READ TOGETHER. A value
     without its half-width asserts a precision the measurement
     refuses — it is `tier` without `tier_set` in a second currency —
     and the backend has no path that emits one alone (`_field_side`
     raises "a value and its half-width travel together"). Nothing here
     may print the first having only checked for it; see
     fieldApi.measurementOf, which is the one place that check is
     made. */
  /** where this club sits on the axis, IN THE AXIS'S OWN UNIT — see
   *  FieldAxis.unit, because elo and log-goals are not one scale */
  value?: number;
  /** the 95% half-width, in the same unit as `value` */
  half_width_95?: number;
  /** `[value - half_width_95, value + half_width_95]`, THE BACKEND'S
   *  OWN, so this number is never a subtraction done here */
  interval?: [number, number];

  /* WHAT THE INTERVAL ABOVE IS MADE OF. `half_width_95` is a delete-d
     jackknife over BRIDGE FIXTURES, so a club that played none barely
     moves when bridges are deleted and comes back NARROW — narrowest
     exactly where it is least evidenced. The card draws that width;
     without these keys it cannot tell the two reasons for a narrow bar
     apart. Same contract, same three states and the same discipline as
     fieldApi.AxisRow, where the full reasoning lives: optional, absent
     is not zero, and a `bridge_fixtures` of 0 is the value that matters
     most and the one truthiness would discard.

     NOT SERVED TODAY. `stages._field_side` emits rank/tier/tier_set/
     straddles/below_floor/value/half_width_95/interval and no more.
     They are declared here so that the boundary KEEPS them when it
     does — a field absent from an interface is dropped with no compile
     error and no test, which is how this one went missing already. */

  /** cross-league fixtures this club actually played; 0 is meaningful */
  bridge_fixtures?: number;
  /** the backend's sentence for a bar whose narrowness means the
   *  opposite of confidence — printed whole, never paraphrased */
  evidence_warning?: string | null;
  /** the ladder this side was measured on, where the payload names one */
  ladder?: string | null;
  /** the bridge graph component this club sits in — two clubs in
   *  different components are not on one scale at all */
  component?: string | number | null;
}

export interface FieldAxis {
  fav: FieldSide;
  opp: FieldSide;
  /** THE BACKEND'S OWN SIGNED TIER GAP for this axis, favourite-signed.
   *  Null means the block came from a source that does not carry one —
   *  see fieldApi.fieldFor — and a null is never differenced into a gap
   *  here. The frontend shows; it does not decide. */
  tier_gap: number | null;
  /** WHICH SCALE THE TWO SIDES' `value`s ARE ON — "elo" on the overall
   *  axis, "log_goals" on attack and defence.
   *
   *  ON THE AXIS, NOT ON THE SIDE, because both sides of one axis are
   *  by construction in one unit and a second copy of that fact inside
   *  the same object is the copy that rots.
   *
   *  IT IS WHY THE THREE NUMBERS ON A CARD ARE NOT COMPARABLE. `1964`
   *  and `1.14` sit in one 10px row and nothing about either says they
   *  are different kinds of quantity. It also decides how the figure is
   *  written — see fieldApi.axisDecimals, which is where that is
   *  decided once for this card and for the field's own page.
   *
   *  Optional for the same reason the measurement is: a board from a
   *  backend that predates it carries neither. */
  unit?: string;
  /** the backend's own word for this axis — "overall" / "attack" /
   *  "defence" — carried rather than restated here */
  label?: string;
  /** THIS AXIS CUT AT THE BAND COUNT ITS RESOLUTION LICENSES — national
   *  attack and defence only (backend `payload._band_extras`). The five
   *  declared bands stay in `fav` / `opp`; this is the same two teams on
   *  the coarser cut the measurement supports (UNL atk 5 / def 3, CNL 3/3,
   *  AFCON 2/3 on 2026-09-25). See `licensedRead`. */
  licensed?: LicensedAxis | null;
}

export interface LicensedSide { tier: number; tier_set: number[]; straddles: boolean }
export interface LicensedAxis {
  bands: number;
  below_floor: boolean;
  failing_condition?: string | null;
  fav?: LicensedSide | null;
  opp?: LicensedSide | null;
}

/** THE AXIS AS THE CARD DRAWS IT: at the licensed count where the backend
 *  serves one for BOTH sides, the declared five bands otherwise.
 *
 *  THE GAP IS THE BACKEND'S OWN DEFINITION, APPLIED TO THE TIERS DRAWN.
 *  `tier_gap` is `opp.tier − fav.tier` on the tiers the backend read
 *  (`payload._field_block`); a card that printed the licensed pair "2v2"
 *  beside the five-band gap's green "ahead" would contradict itself in one
 *  row. So the licensed pair carries the licensed difference, and the
 *  shape is re-read off the three gaps drawn by the backend's own rule
 *  (`shapeFromGaps`) — the same restatement the venue flip already uses.
 *  Null when the axis has no licensed cut, or one side is missing from it:
 *  half a licensed pair is not drawn beside half a declared one. */
export function licensedRead(axis: FieldAxis | undefined | null): {
  bands: number; below_floor: boolean; fav: LicensedSide; opp: LicensedSide;
  tier_gap: number;
} | null {
  const l = axis?.licensed;
  if (!l || !l.fav || !l.opp) return null;
  return { bands: l.bands, below_floor: l.below_floor, fav: l.fav, opp: l.opp,
           tier_gap: l.opp.tier - l.fav.tier };
}

/** THE FIELD BLOCK ON A CROSS-LEAGUE RATED ROW (backend, 2026-09-09).
 *
 *  WHAT IT IS FOR. A Champions League tie has two clubs from two
 *  different domestic tables, so the `ranks` and `tiers` below are two
 *  facts about two different ladders: "AS Roma #2 v Fenerbahce #2" is
 *  two league positions printed as though they were one comparison, and
 *  ten of twelve league-phase cards read `1v1` on every axis because a
 *  within-league quintile puts nearly every entrant in its own league's
 *  top fifth. The FIELD is the competition's own N-club ladder, which
 *  both clubs really do stand on, so `#7 v #33` is one sentence.
 *
 *  IT IS DATA, NOT A SECOND DESIGN. The card that draws it is the card
 *  the board draws everywhere else; only the numbers behind the ranks
 *  pair, the rank dumbbell, the tier trio and the shape chip change.
 *
 *  OPTIONAL, AND ABSENT IS NOT EMPTY. A board built before this key
 *  exists carries none, and the card then draws exactly what it drew
 *  before — league ranks and league tiers — rather than a field with
 *  nothing in it. */
/** One side's field rank on one axis, as a domestic league row carries it
 *  (backend board-data-gaps, confirmed 2026-09-25). No tiers and no floor
 *  flag ride on it, so a domestic `#` draws no dagger. */
export interface FieldRankSide {
  rank: number;
}
export interface RowFieldRank {
  size: number;
  competition?: string | null;
  axes: Partial<Record<FieldAxisKey, { fav?: FieldRankSide | null; opp?: FieldRankSide | null } | null>>;
}

/** A DOMESTIC ROW'S FIELD RANKS, AS THE BLOCK THE `#` PANEL ALREADY READS.
 *  The panel (PickerRead.FieldRanks) prints `#fav v #opp` per axis of N
 *  off a FieldBlockLike; this carries exactly what it reads — the ranks
 *  and the size. A side the field cannot place is `null` on the wire and
 *  stays null here (the panel draws "—", never 0); an axis with neither
 *  side placed is not drawn. It is handed to that panel alone: nothing
 *  else on the card reads it. */
export function fieldRanksBlock(fr: RowFieldRank | null | undefined): FieldBlockLike | null {
  if (!fr) return null;
  const axes: Record<string, unknown> = {};
  for (const k of ["ovr", "atk", "def"] as const) {
    const a = fr.axes[k];
    if (!a?.fav && !a?.opp) continue;
    const side = (x: FieldRankSide | null | undefined) => ({ rank: x?.rank ?? null,
      tier: 0, tier_set: [], straddles: false, below_floor: false });
    axes[k] = { fav: side(a.fav), opp: side(a.opp), tier_gap: null };
  }
  if (Object.keys(axes).length === 0) return null;
  return { competition: fr.competition ?? undefined, size: fr.size,
           axes } as unknown as FieldBlockLike;
}

export interface RowField {
  competition?: string;
  /** how many clubs the field holds — the N of the 1..N axis every rank
   *  in this block is read on. Never assumed to be 36. */
  size: number;
  axes: { ovr: FieldAxis; atk: FieldAxis; def: FieldAxis };
  /** CLEAN / SPLIT / HOLLOW as the BACKEND reads it on the field's own
   *  tiers. Null when the block came from a source that does not carry
   *  it, and the card then keeps the row's own backend shape — which is
   *  still the backend's word. It is never recomputed here. */
  shape?: Shape | null;
}

/** THE SAME READING, ON FEWER AXES THAN `field` IS DEFINED ON — and
 *  UNDER ITS OWN KEY (backend PR #141, 2026-09-15).
 *
 *  WHAT IT IS. A field measured on the OVERALL axis alone. MLS + Liga
 *  MX — the Campeones Cup and the Leagues Cup — have an Elo reading and
 *  no goals reading at all: the goals artifact holds the 36 Champions
 *  League entrants and no club of either league. So the block carries
 *  `ovr`, carries no `atk` and no `def`, and carries NO `shape`, which
 *  is CLEAN/SPLIT/HOLLOW read off all three gaps together.
 *
 *  WHY IT IS NOT `field`. Because `field` is a THREE-AXIS CONTRACT and
 *  its readers walked it unguarded: `PickerRead.effectiveRead` indexed
 *  `field.axes[k][side]` for each of ovr/atk/def, so a one-axis block
 *  under that key did not degrade the card, it threw inside it. The
 *  backend therefore publishes the partial reading under a key no
 *  existing reader knows, and every consumer of `field` goes on seeing
 *  the object it was written for or no key at all — the state it
 *  already handles. `why_not_field` is that reasoning in the backend's
 *  own words; it is carried so the frontend prints it rather than
 *  restating it.
 *
 *  THE TWO KEYS ARE NEVER MERGED HERE. Not into one type, not into one
 *  variable that has forgotten which it was. `axes` is PARTIAL and that
 *  is the type's whole job: a reader that wants an axis has to ask
 *  whether it is there, which is the check whose absence caused this
 *  key to exist. Nothing is padded to the other key's shape — an `atk`
 *  of nulls would say "this club has no row on an attack axis we
 *  measured", and the truth is that no attack axis exists for these
 *  leagues at all. */
export interface RowFieldPartial {
  competition?: string;
  /** see RowField.size — the N of the 1..N axis, the field's own count */
  size: number;
  /** ONLY THE AXES SOMEBODY MEASURED. Absent is not null and not empty:
   *  a key that is not here was never measured for these leagues. */
  axes: Partial<Record<FieldAxisKey, FieldAxis>>;
  /** the backend's own list of the keys above, in its order */
  axes_measured?: string[];
  /** WHICH AXES ARE MISSING AND WHY `shape` IS ABSENT, in the backend's
   *  own words — composed off the reading and the registry entry that
   *  decides it, so a field that gains an axis tomorrow cannot leave a
   *  stale sentence here. There is no `shape` key on this block at all
   *  (absent, never null), and the card keeps the ROW's own backend
   *  shape instead of composing one from one gap and two absences. */
  shape_absent?: { axes_absent: string[]; why: string } | null;
  /** WHY THIS READING RIDES UNDER ITS OWN KEY — the backend's sentence,
   *  printed rather than restated. */
  why_not_field: string;
  /** the field's own spelling of each club, beside the row's — what
   *  makes a mis-resolve visible instead of silently printing some
   *  other club's bands */
  clubs?: { fav: string; opp: string };
}

/** WHAT A SURFACE NEEDS TO DRAW EITHER BLOCK, and it is deliberately
 *  the WEAKER of the two shapes. Both `RowField` and `RowFieldPartial`
 *  satisfy it; a renderer typed against it cannot assume an axis is
 *  there, which is the one assumption that made `field_partial` a
 *  separate key. It is a view FOR DRAWING, never a merge of the row's
 *  two keys — which one a card is reading stays a fact about the card,
 *  and `RowFieldPartial.why_not_field` is why. */
export interface FieldBlockLike {
  competition?: string;
  size: number;
  axes: Partial<Record<FieldAxisKey, FieldAxis>>;
}

/** THE CARD'S MODEL-VS-MARKET BLOCK (backend src/picker/model_market.py,
 *  Son's approved card of 2026-10-07). Probabilities are FRACTIONS in
 *  [0, 1], home / draw / away. DISPLAY ONLY: nothing that ranks a column
 *  or decides a trade reads it — the board still ranks by the stat gap.
 *
 *  A missing read is a NULL with its reason (`model_why`, `market_why`),
 *  never a block of zeros, and the card says so in words. `top` is the
 *  backend's own argmax over the UNROUNDED values — the card brightens
 *  exactly what the verdict compared rather than re-deriving it from the
 *  one-decimal figures it prints. */
export type MmOutcome = "h" | "d" | "a";
export type MmTriple = Record<MmOutcome, number>;
export interface MmLeg {
  ticker: string | null;
  ask_c: number | null;
  bid_c: number | null;
  spread_c: number | null;
  ask_size: number | null;
  bid_size: number | null;
}
export interface ModelVsMarket {
  model: MmTriple | null;
  market: MmTriple | null;
  verdict: "agree" | "conflict" | "no_model" | "no_market";
  model_meta: {
    name: string | null;
    status: "tested" | "untested";
    read_at: string | null;
    source?: string | null;
    test_verdict?: string | null;
    /** the hub's label, word for word (a cup line: "experimental,
     *  unproven — cups: paper only") */
    label?: string | null;
    /** true only for the cup model's line: no cup risks real money */
    paper_only?: boolean;
  } | null;
  book_flag: "WIDE" | "THIN" | null;
  top: { model: MmOutcome[]; market: MmOutcome[] };
  codes: { h: string | null; a: string | null };
  model_why: string | null;
  /** the hub's own sentence for a missing model, when it has one (a cup's:
   *  a failed pool, a cup in no pool); null on a read and on league rows */
  model_why_detail?: string | null;
  market_why: string | null;
  market_meta: {
    basis: string;
    overround: number;
    legs: Record<MmOutcome, MmLeg>;
    book_flag_leg: MmOutcome | null;
    stale: { captured_at?: string; age_seconds?: number } | null;
  } | null;
}

export interface KalshiQuote {
  event_ticker: string | null;
  ticker: string | null;
  ask_c: number | null;
  bid_c: number | null;
  spread_c: number | null;
  ask_size: number | null;
  bid_size: number | null;
  flags: string[];
}

/** THE VENUE-AWARE FAVOURITE — what a rule the board does not act on
 *  WOULD say, carried on every rated row so its disagreement with the
 *  table is countable BEFORE anyone turns it on (backend
 *  src/picker/stages.venue_verdict, 2026-09-03).
 *
 *  The rule is "the ground is worth more than THIS MUCH table gap": if
 *  the side that is genuinely at home is not the table's favourite, and
 *  the gap between them is smaller than a bar derived from the league's
 *  own goals per game, the venue names the home side instead.
 *
 *  IT IS A UNION, NOT AN OPTIONAL BAG, because the backend emits two
 *  genuinely different shapes and folding them into one would let a
 *  reader ask a refusal for its threshold and get `undefined` — a
 *  missing read wearing the clothes of a measured one.
 *
 *    refused: true   a NAMED refusal. `reason` is one of
 *                    no_venue_class / venue_unknown /
 *                    venue_class_unrecognised / no_gdg_gap /
 *                    no_league_gpg / no_threshold. The six verdict
 *                    sub-keys are ABSENT BY CONSTRUCTION, not null —
 *                    e.g. every cross-league cup row refuses with
 *                    `no_gdg_gap`, since the gap the venue would be
 *                    weighed against was itself withheld.
 *    refused: false  a verdict, naming the club, the inputs it used and
 *                    which of the four rules produced it.
 *
 *  `agrees` is about the CLUBS — did the venue reach the same favourite
 *  as the table. `flipped` is about THIS ROW — did the policy actually
 *  move it, which requires the policy to be on. The two are different
 *  questions and the row answers both. */
export type VenueFavourite =
  | {
      refused: true;
      reason: string;
      policy: "on" | "off";
      flipped: false;
      /** present once the class was read; absent when it never was */
      venue_class?: string;
      home_side?: "home" | "away" | null;
    }
  | {
      refused: false;
      venue_class: string;
      /** null on a class where nobody is home (NEUTRAL) */
      home_side: "home" | "away" | null;
      gdg_gap_abs: number;
      threshold: number;
      /** "derived" from the league's goals per game, or "override" */
      threshold_source: string;
      policy: "on" | "off";
      favourite: string;
      side: "home" | "away";
      agrees: boolean;
      /** no_home_side / favourite_already_at_home /
       *  venue_outweighs_table_gap / table_gap_beats_venue */
      reason: string;
      flipped: boolean;
    };

/** THE ONE THING THIS ANNOTATION IS FOR: the rows where the venue rule
 *  and the table name DIFFERENT clubs. Returns the verdict only when it
 *  is a real disagreement — a refusal is not one, and neither is a
 *  verdict that agrees.
 *
 *  A guard on the board reads this and an agreeing row carries no
 *  attribute at all, the same contract `seasonDeparture` keeps: the
 *  derivation outlives the ink, and an ordinary row asserts nothing. */
export function venueDisagreement(row: BoardRow):
    Extract<VenueFavourite, { refused: false }> | null {
  const v = row.venue_favourite;
  if (!v || v.refused !== false || v.agrees) return null;
  return v;
}

export interface BoardRow {
  refused: false;
  /** WHICH COMPETITION this fixture is: a league slug or a cup slug. */
  league: string;
  /** WHICH COLUMN it renders in. Equal to `league` for a league fixture;
   *  for a cup fixture whose two clubs share a league it is THAT league,
   *  because that league's table describes the fixture completely and it
   *  belongs beside its own table rather than in a column of its own.
   *  A cross-league cup fixture keeps the cup slug — its gaps are
   *  withheld exactly because neither table can host it. Optional so an
   *  older payload still renders. */
  column?: string;
  /** EVERY COLUMN it renders in (backend #136, 2026-09-14). `column` is
   *  the FIRST of these, kept so a consumer written before that day
   *  reads the row unchanged; this is the whole set. A league row and a
   *  cup tie folded into one league carry `[slug]`, one entry. A fixture
   *  folded into TWO — `tables.FOLDED_INTO_COLUMNS`, a competition with
   *  rows and no column of its own — carries both, and is ONE fixture
   *  drawn twice rather than two. Read it through `columnsOf`, never by
   *  picking `column`: picking picks the first and loses the rest. */
  columns?: string[];
  /** Last-≤5 results per side — "WDLWW", oldest→newest, each club's own
   *  perspective, derived server-side from a past scoreboard sweep.
   *  null/absent when the sweep knows nothing of the club (early
   *  season, new competition) — a blank is a fact, not an empty
   *  string, and an older payload simply has no strips. */
  form?: { fav?: string | null; opp?: string | null;
           /** The competition these results were swept from. The sweep is
            *  per COLUMN, so a cup row's WWWW is its cup run — not the
            *  club's league form. */
           scope?: string; scope_is_cup?: boolean } | null;
  home: string;
  away: string;
  favourite: string;
  opponent: string;
  fav_side: "home" | "away";
  /** What THIS SEASON ALONE says, at w=1.0. Annotation, never a second
   *  verdict — the board still ranks on the blend. It exists so a reader
   *  can see that a choice was made: at 6 games played the table is
   *  62.5% LAST season, and on 2026-09-02 the two Leagues Cup semis
   *  ordered one way on the blend and the other way on this season. */
  current_only?: { ppg_gap?: number | null; gdg_gap?: number | null;
                   rank_gap?: number | null } | null;
  venue?: { name?: string | null; city?: string | null;
            country?: string | null } | null;
  /** Whether this venue is anybody's home ground — see the backend's
   *  picker/board.venue_class. DOMESTIC trusts the provider's label;
   *  NEUTRAL means nobody is home; TRUE_HOME / OPPONENT_COUNTRY name
   *  which side actually is, whatever the label says; UNKNOWN refuses. */
  venue_class?: { class: "DOMESTIC" | "NEUTRAL" | "TRUE_HOME"
                       | "OPPONENT_COUNTRY" | "UNKNOWN";
                  home_side: "home" | "away" | null } | null;
  /** WHAT A VENUE-AWARE RULE WOULD SAY ABOUT THIS FIXTURE, and what
   *  actually named the favourite above. Both ride EVERY rated row
   *  (backend src/picker/stages.py, 2026-09-03); see VenueFavourite. */
  venue_favourite?: VenueFavourite | null;
  /** "rank" — the derived whole-league position named the favourite,
   *  which is every row on the board today; "venue" — the venue rule
   *  did, which happens only with PICKER_VENUE_FAVOURITE on. It is not
   *  cosmetic: under "venue" every signed field on this row is oriented
   *  to a side the table rates LOWER, so a negative rank_gap is the row
   *  saying exactly that rather than a sign bug. */
  /** `field` on a national-team row: the favourite is the side ahead
   *  on the competition's own field (the Championships board). */
  fav_source?: "rank" | "venue" | "field";
  resolution: Record<string, string>;
  /** NULL on a cross-league cup fixture: the two clubs were rated in
   *  different competitions and their rates were never on one scale, so
   *  the difference was never measured. `gap_note` says so in words.
   *  Missing is NOT zero — see lib/pickerSort.ts. */
  ppg_gap: number | null;
  gdg_gap: number | null;
  rank_gap: number | null;
  gp_current: { home: number | null; away: number | null; min: number | null };
  /** the per-club season weights; null on a row built before the blend
   *  (or by the legacy switch) */
  weights?: BlendWeights | null;
  /** true when the two clubs were rated in different leagues */
  cross_league?: boolean;
  /** which league's table each club was rated on */
  rated_in?: { home: string; away: string };
  /** why the Stage-1 gaps are withheld, in the backend's own words */
  gap_note?: string | null;
  /** EACH CLUB'S OWN MEASURED RATES, (favourite, opponent) — ppg, GF/g,
   *  GA/g, GD/g on the scale of the league `rated_in` names. On EVERY
   *  row, because a cup row and a league row are one contract.
   *
   *  These are what a cross-league card has INSTEAD OF gaps, and the
   *  distinction is one word wide: a MEASURED RATE is reported, a
   *  CROSS-SCALE SUBTRACTION is refused. The backend has carried them
   *  since 2026-09-08 and this type did not declare them, so the card
   *  went on printing `n/a` over ppg and GD/g figures that were already
   *  in the payload. Either side may be null — a club with no row in
   *  the table in use — and null is never drawn as 0.00. */
  rates?: { ppg: RatePair; gf: RatePair; ga: RatePair; gdg: RatePair };
  /** THE ONE COMPARISON TWO SCALES DO SUPPORT (backend 2026-09-09).
   *  `rates.gdg` differenced: how much more one club outscores its own
   *  league than the other does theirs.
   *
   *  IT IS NOT `gdg_gap` AND MUST NEVER BE DRAWN AS ONE. That gap says
   *  one club is this many goals a game better than the other, needs
   *  both clubs measured on one scale, and is null across leagues for
   *  exactly that reason. This is a different sentence about the same
   *  two numbers, so it has a different name and carries `basis` — the
   *  backend's own words for what it is and what it is not — which the
   *  card hangs on the anchor it replaces. `diff` is null when either
   *  club's own GD/g is missing; missing is never zero. */
  own_gdg?: { diff: number | null; basis: string } | null;
  /** what the market actually settles on, when that is not the match —
   *  the Leagues Cup legs are regulation time only */
  reg_time_note?: string | null;
  src: Src;
  ranks: { fav: number; opp: number };
  tiers: { ovr: TierPair; atk: TierPair; def: TierPair };
  tier_gaps: { ovr: number; atk: number; def: number };
  shape: Shape;
  /** WHERE THESE TWO CLUBS STAND IN THE COMPETITION'S OWN FIELD — see
   *  RowField. Present only on a cross-league rated row of a competition
   *  somebody has measured a field for; the card reads it in place of
   *  the three keys above and degrades to them when it is absent. */
  field?: RowField | null;
  /** THE SAME STANDING, WHERE THE FIELD IS MEASURED ON FEWER AXES — see
   *  RowFieldPartial. NEVER on the same row as `field`: the backend
   *  picks the key off the block's own axis set, so a reading is one or
   *  the other and a card reads whichever it was given. */
  field_partial?: RowFieldPartial | null;
  /** WHERE THE TWO CLUBS STAND IN THE CROSS-LEAGUE FIELD, on a DOMESTIC
   *  league row (backend board-data-gaps, 2026-09-25; shape pending the
   *  backend's confirmation) — see RowFieldRank and fieldRanksBlock. It
   *  feeds the `#` panel and nothing else: the league card's tiers,
   *  dumbbell and rank pair stay its league's. Absent on an older board,
   *  and the card is then exactly what it was. */
  field_rank?: RowFieldRank | null;
  league_gap?: LeagueGap | null;
  event_id: string;
  competition_id: string;
  kickoff: string;
  espn: string;
  kalshi: KalshiQuote | null;
  /** The provider's own status token for this fixture — `"pre"` or
   *  `"in"` on a board row, because `board.BOARD_STATES` is what put it
   *  here. Raw data; the CLASSIFICATION of it is `in_play` below, and a
   *  surface should read that rather than compare this against a
   *  string. Optional so a payload from before 2026-09-14 still
   *  renders. */
  state?: string | null;
  /** WHETHER THE MATCH IS UNDER WAY — the backend's own derivation off
   *  `board.IN_PLAY_STATES`, in the module that owns the registry.
   *
   *  THE BOARD KEEPS A MATCH WHEN IT KICKS OFF (operator, 2026-09-14:
   *  "still show it in its match card spot and instead of showing the
   *  kickoff date and time, shows live with minute"). So the card's
   *  date cell reads THIS, not `live`: the clock is an annotation and a
   *  tape read that failed must not be able to put a kickoff time back
   *  on a match that has started.
   *
   *  Absent on an older payload, which is why `rowIsInPlay` treats
   *  absence as "not in play" — the pre-2026-09-14 board could not
   *  serve an in-play row at all. */
  in_play?: boolean;
  /** WHERE the match is, when it is under way. Present ONLY on an
   *  in-play row — a pre-kickoff card has no clock to be missing, so a
   *  block of nulls there would be a claim rather than an absence. */
  live?: BoardRowLive | null;
  /** A national-team fixture's own facts (Championships board only) —
   *  see NationalBlock. Absent on every club row. */
  national?: NationalBlock | null;
  /** PREVIOUS MEETINGS on a club row, in the national block's own shape
   *  (see HeadToHead). Absent on a board built before 2026-09-25. */
  h2h?: HeadToHead | null;
  /** the card's model-vs-market lines — see ModelVsMarket. Absent on a
   *  board built before 2026-10-07, and the card then draws the old
   *  price line. */
  model_vs_market?: ModelVsMarket | null;
  /** the national card's headline — the backend's when it sends one,
   *  else the interim venue-adjusted Elo gap (see venueAdjusted) */
  headline?: NationalHeadline | null;
}

/** One tape row's reading of a live match, as the board serves it.
 *  Field for field the shape `api/main.py`'s watched strip publishes,
 *  because both come off `live_stat_snapshot` through the same two
 *  readers (`patterns._minute`, `patterns.period_of`) — which is what
 *  lets ONE clock reader serve the board and the live cards. */
export interface BoardRowClock {
  minute: number | null;
  clock_display: string | null;
  score_home: number | null;
  score_away: number | null;
  status_detail: string | null;
  period: string | null;
  period_basis: string | null;
  match_state: string | null;
  captured_at: string | null;
}

export interface BoardRowLive {
  in_play: boolean;
  /** when the board made the tape read — not the viewer's clock, and
   *  not the board's `generated_at` either, though the two coincide */
  read_at: string;
  window_seconds: number;
  row_age_seconds: number | null;
  /** EITHER a clock or a named absence, never both and never neither */
  clock: BoardRowClock | null;
  absent: { code: string; why: string } | null;
  basis: string;
}

/** IS THIS MATCH UNDER WAY? The backend's verdict, read — never
 *  recomputed here from `state`, which would be this codebase typing a
 *  provider's vocabulary into a second place. */
export function rowIsInPlay(row: { in_play?: boolean }): boolean {
  return row.in_play === true;
}

/** HAS THIS MATCH KICKED OFF — under way, OR OVER (Son, 2026-10-07: the
 *  card's model-vs-market verdict stops at kickoff and stays stopped
 *  until the card leaves the board). Under way is `rowIsInPlay`, the
 *  backend's own verdict. Over is the provider's own `post`, on the row
 *  or on its live tape's clock: the board drops a finished match at its
 *  next assembly, so a row can only say `post` for the length of one
 *  cached board, and in that window it must not go back to a pre-match
 *  verdict. Nothing here reads a `pre` state into anything. */
export function rowHasKickedOff(row: {
  in_play?: boolean; state?: string | null;
  live?: { clock?: { match_state?: string | null } | null } | null;
}): boolean {
  return rowIsInPlay(row) || row.state === "post"
    || row.live?.clock?.match_state === "post";
}

/** HAS THIS MATCH ENDED — the provider's own `post`, on the row or on its
 *  live tape's clock (Son, 2026-10-07: the card's verdict box reads FULL
 *  TIME rather than IN PLAY once the match is over). The same two facts
 *  `rowHasKickedOff` reads its "over" half from, and nothing else: a row
 *  under way is not ended, and nothing here reads a `pre` state. */
export function rowHasEnded(row: {
  state?: string | null;
  live?: { clock?: { match_state?: string | null } | null } | null;
}): boolean {
  return row.state === "post" || row.live?.clock?.match_state === "post";
}

/** ONE CLUB'S OWN LINE off its OWN league's table — picker/stages
 *  .rated_side, verbatim. Every field is a fact about that one club and
 *  none of them is signed against the other side, so a refusal of the
 *  COMPARISON can print all of it. `of` is the size of the ordering
 *  `rank` is a position in, and it is the field that makes two ranks
 *  from two leagues read as incommensurable rather than comparable. */
export interface RefusedSide {
  club: string;
  /** the row the club resolved to, when the table spells it differently */
  table_club?: string | null;
  resolved_by?: string | null;
  rated?: boolean;
  /** WHICH LEAGUE'S TABLE these figures are off */
  rated_in?: string | null;
  table_note?: string | null;
  ppg?: number | null;
  gf?: number | null;
  ga?: number | null;
  gdg?: number | null;
  gp_current?: number | null;
  rank?: number | null;
  /** how many clubs are in that ordering */
  of?: number | null;
  weight?: number | null;
  basis?: BlendBasis | string | null;
  /** THE LEAGUE'S NAME when `rated_in` is a league the board does not
   *  register (backend `unlinked_league`, 2026-10-14: LASK on the
   *  Austrian table) — so no raw ESPN slug reaches a reader. */
  rated_in_name?: string | null;
  table_source?: string | null;
  /** this club's WITHIN-LEAGUE quintile tiers on its own table (1 = best
   *  fifth), the league cards' rule. A position in ONE league, never
   *  compared with the other side's — so no gap and no shape ride it. */
  league_tiers?: { ovr: number; atk: number; def: number; of?: number;
    rule?: string } | null;
}

/** A fixture the picker would not rate, named with the reason. Refusals
 *  are LISTED, never hidden: a fixture that vanishes without a word is
 *  the defect this whole surface is built against. */
export interface BoardRefusal {
  refused: true;
  league: string;
  /** see BoardRow.column */
  column?: string;
  /** see BoardRow.columns — read it through `columnsOf` */
  columns?: string[];
  home: string;
  away: string;
  /** THE CLUB THIS ROW WAS REFUSED FOR — **or `null`, when there is no
   *  single one** (backend #136, 2026-09-14). A `no_prior_row` refusal
   *  is about ONE club: it has no row in the table the other's rank is
   *  a position in. A `no_shared_scale` refusal is about the PAIRING —
   *  both clubs are rated, each on its own league's table, and no
   *  measured field puts those two tables on one scale — so naming a
   *  club here would name a victim the backend explicitly declines to
   *  name. Null is the shape, not a gap: `sides` carries both clubs'
   *  own figures instead, and every sentence keyed to this field must
   *  branch rather than interpolate. It read `string` until today, and
   *  `${r.club}` then put the word "null" in front of a reader. */
  club: string | null;
  reason: string;
  event_id?: string;
  kickoff?: string;
  /** THE SAME THREE KEYS A RANKED ROW CARRIES, and for the same reason
   *  every other key on this contract is here: a refused fixture draws
   *  a card with a date on it, so a refused fixture that has kicked off
   *  would otherwise be the one card on the board still showing a
   *  kickoff time for a match under way. The backend attaches them
   *  before the refusal branch, in one pass — see
   *  `board.assemble_board`'s annotation comment. */
  state?: string | null;
  in_play?: boolean;
  live?: BoardRowLive | null;
  /** A national-team fixture's own facts (Championships board only) —
   *  see NationalBlock. Absent on every club row. */
  national?: NationalBlock | null;
  /** the competition's settlement rule, as on a rated row — a refusal
   *  to RANK is not a refusal to say what a leg settles under, and
   *  `annotate_row` attaches it to refusals for that reason. */
  reg_time_note?: string | null;

  /* ── WHAT A REFUSAL CARRIES BESIDES ITS REASON (operator, 2026-09-11)
     ────────────────────────────────────────────────────────────────
     "for refused promoted team, also give them a normal board but with
     highlighted border and a #refused tag. You can use any data we have
     up to date for those promoted team."

     The refusal is of ONE act — placing two clubs on a single scale. It
     was never a refusal to MEASURE either of them, and the backend has
     held both clubs' current-season numbers all along (see
     picker/tables.admission and picker/stages.rate_pair, whose own
     docstring says reporting each rate "is not a step toward that
     subtraction"). So the card stops being a stub and draws the same
     skeleton a ranked card draws, with the comparison cells refused BY
     NAME and the measured ones filled.

     EVERY KEY BELOW IS OPTIONAL, and each absence is NAMED on the card
     rather than defaulted: a board built before this contract carries
     none of them, and a refusal whose standings never said how many
     games a club has played carries `gp: null` inside `admission`.
     Missing is never zero, here as everywhere on this surface. */

  /** WHEN THE REFUSAL ENDS, in the blend policy's own arithmetic. A
   *  promoted club has no prior-season row, so it is rated once this
   *  season's weight reaches the majority — GP >= k. `says` is the
   *  backend's one sentence for a reader; `gate` is the rule it came
   *  from. `gp` and `games_until_rated` are null when the standings did
   *  not say how many games the club has played: that is reported as
   *  not knowing, never as a countdown from a number nobody has. */
  admission?: {
    k: number;
    gp: number | null;
    games_until_rated: number | null;
    gate: string;
    /** what it will be rated on once admitted — "current_only" */
    basis_when_admitted: string;
    says: string;
  } | null;
  /** THE REFUSED CLUB'S OWN CURRENT SEASON. Measured, on its own
   *  league's scale, and reported for the same reason `BoardRow.rates`
   *  is: seeing two real rates is what lets a reader decline to subtract
   *  them. Any field may be null. */
  this_season?: {
    gp?: number | null; ppg?: number | null;
    gf?: number | null; ga?: number | null; gdg?: number | null;
  } | null;
  /** THE CLUB THAT DID RESOLVE — it has a row, and therefore a rank, in
   *  the table the refused club has no row in. That asymmetry IS the
   *  refusal, so the card prints this side's rank and says the other has
   *  none, rather than drawing half a pair. */
  /** THE RATED SIDE'S OWN LINE. Its games-played key is `gp_current`
   *  and NOT `gp`, which is the backend's name for it
   *  (picker/stages.rated_side) — a rated club has two counts, the
   *  blended one its rating is built from and the current-season one,
   *  and only the second is a fact about this season. This type said
   *  `gp` until 2026-09-11 and the key is optional, so `tsc` was happy
   *  and the cell rendered "gp not stated/3" on the live board over a
   *  number the payload was carrying all along. Named as the wire names
   *  it, with no second spelling accepted: a fallback to a key the
   *  backend never sends is dead code that hides the next drift. */
  opponent_row?: {
    club: string; rank?: number | null; gp_current?: number | null;
    ppg?: number | null; gf?: number | null; ga?: number | null;
    gdg?: number | null;
    /** what that league's table says about its own read of this club */
    table_note?: string | null;
  } | null;
  /** BOTH CLUBS' OWN LINES, when the refusal is of the PAIRING rather
   *  than of a club (backend #136). `opponent_row` is one side —- the
   *  club that DID resolve, printed beside the one that did not. Here
   *  neither is the opponent OF the other: each is rated, each on its
   *  own league's table, and `rated_in` names which table that is.
   *  Nothing in this block crosses the two, which is exactly why the
   *  card may draw all of it: a rank out of `of`, a rate, a count. The
   *  games-played key is `gp_current`, the backend's own name for it
   *  and the same one `opponent_row` uses. */
  sides?: { home: RefusedSide; away: RefusedSide } | null;
  /** LAST-5 BY VENUE, not by favourite — a refused fixture has no
   *  favourite to key a strip to. A letter sequence either way: the
   *  board's own string form and a list of letters are both accepted,
   *  because a serialisation choice must not turn into a club whose
   *  form silently vanished. */
  form?: {
    home?: string | string[] | null; away?: string | string[] | null;
    scope?: string; scope_is_cup?: boolean;
  } | null;
  /** the book, when Kalshi listed this fixture. A refusal to RANK is not
   *  a refusal to quote: the market prices this match either way, and
   *  the card says so in the same cell a ranked card uses. */
  kalshi?: KalshiQuote | null;
  /** the card's model-vs-market lines: a refusal to RANK is not a
   *  refusal to READ — the model may exist even when the table read is
   *  refused. See ModelVsMarket. */
  model_vs_market?: ModelVsMarket | null;

  /** THE REFUSAL'S OWN ACCOUNT OF ITSELF — picker/stages.refused_row,
   *  verbatim, and shipping on the live board since 2026-09-11.
   *
   *  The card wrote all of this out in its own words until the same
   *  day: a hard-coded paragraph naming which figures were withheld and
   *  why, hung on every refused cell as a title and said once more in
   *  full underneath. Every sentence of it already existed on the
   *  payload, authored by the module that made the decision
   *  (REFUSAL_WITHHELD, REFUSAL_CASES) — so the frontend copy was a
   *  second voice on one fact, free to drift from the rule it was
   *  paraphrasing the day either moved.
   *
   *  `case` is NOT `reason`: one reason (`no_prior_row`) covers a club
   *  this season lists and a club it does not, and those two carry
   *  different figures. `carries` and `absent` are DERIVED in the
   *  backend from REFUSAL_BLOCKS against the row itself, which is why
   *  the card reads them rather than deciding from the blocks it
   *  happens to find.
   *
   *  OPTIONAL, like everything else on this contract: a board built
   *  before the block carries none of it, and the card names that
   *  absence instead of assuming the sentence. */
  refusal?: {
    reason: string;
    /** the CASE the reason falls in — below_admission, ambiguous, … */
    case: string;
    /** what that case can honestly carry, and why, in its own words */
    why: string;
    /** the per-side blocks this row DOES carry (REFUSAL_BLOCKS) */
    carries?: string[];
    /** block name -> the backend's sentence for why it is not here */
    absent?: Record<string, string>;
    /** one sentence, identical under every reason, naming what no
     *  refusal will ever carry */
    withheld: string;
    /** THE MEASUREMENT BEHIND THE REFUSAL, per case, in the backend's
     *  own words (backend #136). `no_field` carries the corpus numbers
     *  for a competition no measured field places both clubs in —- an
     *  absence that now DECIDES a favourite, so it travels with the
     *  evidence rather than as a bare token. */
    detail?: { no_field?: string;
               field_holds_neither_club?: string } | null;
  } | null;
}

/** EVERY COLUMN A ROW IS DRAWN IN, derived from the row itself.
 *
 *  Read by the landing page (which filters four lists by it) and by the
 *  refused card (which says, on the card, that this is ONE fixture in
 *  two columns). ONE definition, because two readers that disagree
 *  about where a row belongs is a fixture drawn in a column the card
 *  then describes as somewhere else.
 *
 *  THE ORDER IS THE PAYLOAD'S. `column` is the first entry by the
 *  backend's own construction, so a singular reader and this one agree
 *  on the head and differ only in the tail they keep. The two fallbacks
 *  are for payloads built before #136: `column` alone (2026-09-01) and
 *  `league` alone (before that). Neither invents a second column. */
export const columnsOf = (
  r: { columns?: string[]; column?: string; league: string },
): string[] => (r.columns?.length ? r.columns
  : r.column ? [r.column] : [r.league]);

/** A CUP TIE DRAWN IN A LEAGUE'S COLUMN: the competition the row IS is
 *  none of the columns it renders in. True for a cup fixture the backend
 *  folded into its clubs' league (an EFL Cup tie between two Premier
 *  League clubs, the Campeones Cup in MLS and Liga MX); never true for a
 *  league fixture, which is always in its own column; and false for a
 *  cross-league cup row that keeps its cup slug as its column. The
 *  Leagues board drops these (2026-10-07, roadmap 05b); they live on the
 *  Cups tab's pages. */
export const isFoldedCupTie = (
  r: { columns?: string[]; column?: string; league: string },
): boolean => !columnsOf(r).includes(r.league);

export interface LeagueMeta {
  src: Src | null;
  /** THE RATINGS' "AS OF" (lib/ratingsAsOf): for a league column, the
   *  league field the (#) ranks are read off; for a cup, `field` below */
  ratings_as_of?: RatingsAsOf | null;
  /** a cup column's measured field, once per column (backend
   *  `league_meta[slug].field`); only its as-of is read here */
  field?: { ratings_as_of?: RatingsAsOf | null } & Record<string, unknown>;
  min_current_gp: number | null;
  clubs: number;
  /** "league" — has a table of its own; "cup" — a tournament that has
   *  none, whose clubs are rated on their domestic leagues' tables */
  /** `championship` — a national-team competition on the Championships
   *  board (GET /api/championships/board). Neither a league with a table
   *  nor a club cup rated on member tables: its sides are rated, when
   *  they are, on the competition's own national-team field. */
  kind?: "league" | "cup" | "championship";
  /** for a cup: the league slugs its clubs were rated on */
  rated_on?: string[];
  /** for a cup where a member league DID NOT BUILD: the members that
   *  actually carry the column, and why the others did not. Both are
   *  ABSENT — not empty — on a healthy column, so "this competition has
   *  no clubs from that league" stays distinguishable from "that
   *  league's table failed to load". `rated_on` remains the spec and
   *  never shrinks; these two say what the spec got. */
  rated_on_built?: string[];
  member_errors?: Record<string, string>;
  /** for a cup whose market does not settle the match outright */
  reg_time_note?: string | null;
  /** the blend's shrinkage constant, as the backend ran it */
  blend_k?: number | null;
  /** set only under the frozen-weight research control */
  blend_constant_w?: number | null;
  /** the league's own upstream failure — it contributes no rows, and the
   *  rest of the board still renders */
  error?: string;
  /** prices are annotation, so a Kalshi failure costs quotes, not rows */
  kalshi_error?: string;
  /** THE NEXT KNOWN FIXTURE OUTSIDE THE WINDOW (ISO kickoff) — a fallback
   *  only; `next_match` is what the off-season line reads. Absent = not
   *  known, and the line never guesses one (lib/offSeason.ts). */
  next_fixture?: string | null;
  /** THE NEXT SCHEDULED MATCH (Son, 2026-10-13), sent for a competition
   *  with nothing in the window: the kickoff of a match ESPN or
   *  API-Football lists and the source, or kickoff null with the reason
   *  no source lists one (TRIVELA src/picker/next_match.py). Read by the
   *  off-season line and the rest-day card. */
  next_match?: NextMatch | null;
  /** a DECLARED season start (ISO date) where the registry carries one */
  season_start?: string | null;
  /** THE EDITION'S STATE, derived on the backend from the current
   *  edition's last-played and next-scheduled fixtures — read by the
   *  in-season / off-season rule (lib/offSeason.isOffSeason). */
  season?: {
    state: "in_season" | "finished" | "not_started" | "unknown";
    last_played?: string | null;
    next_fixture?: string | null;
  } | null;
  /** WHAT THE COLUMN'S LIVE READ COST, when it made one. ABSENT — not
   *  an empty block — on a column with nothing under way, so "no match
   *  is on" and "the read found nothing" never read the same. */
  live_read?: {
    read_at: string; window_seconds: number; queries: number;
    fixtures_asked: number; rows_read: number;
  } | null;
  /** the state tape's own upstream failure. Like `kalshi_error` it costs
   *  the column its clocks and nothing else — the rows still say the
   *  match is under way, because that comes off a different witness. */
  live_error?: string;
}

export interface Board {
  generated_at: string;
  date: string;
  days: number;
  leagues: Record<string, LeagueMeta>;
  rows: BoardRow[];
  refusals: BoardRefusal[];
  /** THE ANSWER TO A QUESTION, NOT A DECLARATION.
   *
   *  Present exactly when the caller named competitions with `?leagues=`
   *  (backend fc9bc55, 2026-09-09); it lists what was ASKED FOR. Absent
   *  on the declared board, and that absence is the sentence "this is
   *  what the board declares".
   *
   *  Nothing may read a payload carrying this as the board's column set
   *  — see `declarationOf`, which is the one place that decision is
   *  made. */
  narrowed_to?: string[] | null;
  /** CUP COLUMNS THE ASSEMBLY TOOK OFF `leagues`: one with no row of its
   *  own in the window, or one whose ties fold into league columns (the
   *  Campeones Cup). Same meta, plus where it went. Read only by the Cups
   *  tab, which draws each asked cup as its own column anyway. */
  folded?: Record<string, LeagueMeta & { folded_into?: string[] }>;
  /** WHAT A FIELD BLOCK'S NUMBERS MEAN, keyed by the `unit` each axis
   *  declares (FieldAxis.unit) — the backend's own sentences, to be
   *  printed rather than restated.
   *
   *  ON THE BOARD AND NOT ON THE ROW, and the backend's reason is
   *  storage: `snapshots.capture_rows` freezes the whole row on every
   *  production assembly, so a constant paragraph per row would be
   *  written to the volume once per fixture per capture. Said once per
   *  response instead.
   *
   *  Optional: a board served before 2026-09-16 carries none. */
  field_unit_notes?: Record<string, string>;
  /** WHAT THE DAGGER ON A CARD MEANS — the backend's own sentence for a
   *  club the placeability floor refused, to be printed rather than
   *  restated here.
   *
   *  ONE STRING, NOT A MAP, because there is one such sentence; the
   *  unit notes are keyed by unit because there are three scales. The
   *  key that indexes THIS one is `FieldSide.below_floor`, which every
   *  side already carries.
   *
   *  ON THE BOARD AND NOT ON THE ROW, for the reason spelled out on
   *  `field_unit_notes` above and on FieldSide: a paragraph on the row
   *  is frozen by `capture_rows` once per cup fixture per capture.
   *
   *  Optional: a board served before 2026-09-17 carries none, and a
   *  card must then draw the dagger it drew before rather than invent a
   *  sentence for it. Absent is not empty. */
  field_floor_note?: string;
  /** THE FIXTURES THAT LEFT THE BOARD, AND WHY EACH ONE LEFT.
   *
   *  The picker is a PRE-KICKOFF board by design: every number on it is
   *  about a match that has not started. So a fixture that kicks off is
   *  removed — correctly — and the backend says so rather than dropping
   *  it, giving each one a `code`, a `why` in its own words, and a
   *  count per code beside it.
   *
   *  NOTHING READ ANY OF IT UNTIL 2026-09-10. Two Champions League ties
   *  kicked off at 16:45 and the board went from six cards to four with
   *  no word anywhere on the page, so to a reader watching those two
   *  matches they had simply vanished. That is the failure this whole
   *  codebase is built against — absent-by-design reading as
   *  failed-to-build — happening on its own board, over a payload that
   *  was already carrying the answer. */
  off_board?: OffBoard[] | null;
  off_board_counts?: Record<string, number> | null;
  /** THE CHAMPIONSHIPS BOARD'S DECLARATION, IN ITS ORDER. Only
   *  GET /api/championships/board sends it; the club board never has, and
   *  `declarationOf` reads it only when it is here, so the Leagues board
   *  declares exactly what it always declared. */
  columns?: string[] | null;
  /** "championships" on that payload; absent on the club board. */
  mode?: string | null;
  /** Per column, the competition's structure, standings and teams (the
   *  Championships board only). Null for a column whose season could not
   *  be read — that column's `leagues` entry names the error. */
  competitions?: Record<string, ChampionshipCompetition | null> | null;
}

/* ── THE VENUE-ADJUSTED NATIONAL FAVOURITE (operator, 2026-09-24) ──────
   Measured that day: Dominican Republic (home, Santiago) v Nicaragua read
   a raw Elo gap of −21 and named Nicaragua; the card quoted Nicaragua's
   19¢ leg while the market had the DR at 62¢, and the DR won 3–2. With a
   home term the DR is the favourite.

   INTERIM, AND SAID TO BE. A bake-off is choosing the headline signal by
   measurement and will serve it per card (`headline` or
   `national.headline`); while that field is absent the card derives this
   one: the Elo difference plus HOME_ELO to the side at home in its own
   country. Venue in national football is irregular, so "at home" is the
   payload's `venue_class`, never the listed home side: TRUE_HOME and
   OPPONENT_COUNTRY both name the side at home (`home_side`), NEUTRAL gives
   nobody the term, and UNKNOWN gives nobody the term either — an unread
   venue is not a home ground.

   The favourite, every favourite-signed figure on the card and the quoted
   Kalshi leg all come from this ONE number, so a card cannot headline one
   side while pricing the other. */
export const HOME_ELO = 65;

type Pairish = readonly [unknown, unknown] | null | undefined;
const swapPair = <T extends Pairish>(p: T): T =>
  (Array.isArray(p) ? [p[1], p[0]] as unknown as T : p);
const neg = (n: number | null | undefined) => (n == null ? n : -n);
/** backend stages.shape, restated: CLEAN = all three favourite-signed
 *  tier gaps > 0; HOLLOW = attack and defence both <= 0; SPLIT otherwise.
 *  Null when an axis is absent — a shape nobody can read off three gaps
 *  is not composed from fewer. */
export const shapeFromGaps = (g: Record<string, number | null | undefined>): Shape | null => {
  const { ovr, atk, def } = g;
  if (ovr == null || atk == null || def == null) return null;
  if (ovr > 0 && atk > 0 && def > 0) return "CLEAN";
  if (atk <= 0 && def <= 0) return "HOLLOW";
  return "SPLIT";
};

/** The side at home in its own country, or null. */
export function venueHomeSide(
  vc: { class?: string | null; home_side?: string | null } | null | undefined,
): "home" | "away" | null {
  if (!vc) return null;
  if ((vc.class === "TRUE_HOME" || vc.class === "OPPONENT_COUNTRY")
      && (vc.home_side === "home" || vc.home_side === "away")) return vc.home_side;
  return null;
}

/** A national row, re-read from its headline. Untouched when it is not a
 *  national row or carries no Elo pair to adjust. When the backend sent a
 *  headline the row keeps it verbatim — the backend named the favourite
 *  by it. Otherwise the row gains the interim venue-adjusted `headline`,
 *  and is FLIPPED when the home term names the other side: every
 *  favourite-signed field mirrored, the shape re-read by the backend's own
 *  rule and the Kalshi quote re-taken from the new favourite's leg. */
export function venueAdjusted(row: BoardRow): BoardRow {
  const n = row.national;
  if (!n) return row;
  const served = row.headline ?? n.headline ?? null;
  if (served) {
    return { ...row, headline: { ...served, source: served.source ?? "payload" } };
  }
  const block = row.field ?? row.field_partial ?? null;
  const ovr = block?.axes?.ovr;
  const fv = ovr?.fav?.value, ov = ovr?.opp?.value;
  if (fv == null || ov == null) return row;
  const favHome = row.fav_side === "home";
  const homeElo = favHome ? fv : ov, awayElo = favHome ? ov : fv;
  const at = venueHomeSide(row.venue_class as
    { class?: string | null; home_side?: string | null } | null | undefined);
  const adj = homeElo - awayElo
    + (at === "home" ? HOME_ELO : at === "away" ? -HOME_ELO : 0);
  const newFav: "home" | "away" = adj >= 0 ? "home" : "away";
  const basis = `overall Elo on the competition's own field — ${row.home} `
    + `${Math.round(homeElo)}, ${row.away} ${Math.round(awayElo)}`
    + (at ? ` — plus ${HOME_ELO} to ${at === "home" ? row.home : row.away}, `
          + "at home in its own country"
          : " — no home term (a neutral or unread venue)")
    + ". Interim: the headline signal is being chosen by measurement.";
  const venueTerm = at === "home" ? HOME_ELO : at === "away" ? -HOME_ELO : 0;
  const headline: NationalHeadline = {
    value: Math.abs(adj), unit: "elo", label: "elo gap",
    source: "venue_elo", basis, favourite_side: newFav,
    components: { raw_gap_home_minus_away: homeElo - awayElo,
                  venue_term_home_minus_away: venueTerm, host_side: at } };
  if (newFav === row.fav_side) return { ...row, headline };

  const flipAxes = <B extends { axes: object; shape?: Shape | null }>(
    b: B | null | undefined,
  ): B | null | undefined => {
    if (!b) return b;
    const axes: Record<string, unknown> = {};
    const gaps: Record<string, number | null | undefined> = {};
    for (const [k, a] of Object.entries(b.axes)) {
      const x = a as { fav: unknown; opp: unknown; tier_gap?: number | null;
                       licensed?: LicensedAxis | null };
      /* the licensed cut names fav/opp too, and must turn with them */
      const licensed = x.licensed
        ? { ...x.licensed, fav: x.licensed.opp, opp: x.licensed.fav } : x.licensed;
      axes[k] = { ...x, fav: x.opp, opp: x.fav, tier_gap: neg(x.tier_gap),
                  ...(x.licensed !== undefined ? { licensed } : {}) };
      gaps[k] = neg(x.tier_gap);
    }
    return { ...b, axes, ...("shape" in b ? { shape: shapeFromGaps(gaps) } : {}) };
  };
  const tierGaps = Object.fromEntries(
    Object.entries(row.tier_gaps ?? {}).map(([k, v]) => [k, neg(v as number | null)]));
  const tiers = Object.fromEntries(
    Object.entries(row.tiers ?? {}).map(([k, p]) => [k, swapPair(p as Pairish)]));
  const legs = (n.market as { legs?: Record<string,
    (KalshiQuote & { name?: string }) | null> } | null)?.legs;
  const leg = legs?.[newFav] ?? null;
  let kalshi: KalshiQuote | null = null;
  if (leg) {
    const { name: _name, ...quote } = leg;
    void _name;
    kalshi = quote;
  }
  return {
    ...row,
    favourite: row.opponent, opponent: row.favourite, fav_side: newFav,
    form: row.form ? { ...row.form, fav: row.form.opp, opp: row.form.fav } : row.form,
    field: flipAxes(row.field) ?? row.field,
    field_partial: flipAxes(row.field_partial) ?? row.field_partial,
    tiers: tiers as unknown as BoardRow["tiers"],
    tier_gaps: tierGaps as unknown as BoardRow["tier_gaps"],
    shape: (shapeFromGaps(tierGaps) ?? row.shape) as BoardRow["shape"],
    rank_gap: neg(row.rank_gap) ?? null,
    ranks: row.ranks ? { fav: row.ranks.opp, opp: row.ranks.fav } : row.ranks,
    rates: row.rates ? Object.fromEntries(Object.entries(row.rates)
      .map(([k, p]) => [k, swapPair(p as Pairish)])) as unknown as BoardRow["rates"]
      : row.rates,
    own_gdg: row.own_gdg ? { ...row.own_gdg, diff: neg(row.own_gdg.diff) ?? null }
      : row.own_gdg,
    kalshi,
    headline,
  };
}

/** One national-team competition's own account of itself — only the keys
 *  a surface reads (backend src/championships/payload.competition_payload). */
export interface ChampionshipCompetition {
  structure?: {
    stages?: { key: string; kind?: string; label?: string; dates?: string }[];
  } | null;
  standings?: {
    /** the group tables DERIVED from played results, keyed by group */
    derived?: Record<string, StandingRow[]> | null;
    ordering_note?: string | null;
  } | null;
  teams?: Record<string, {
    name?: string; espn_id?: string; group?: string | null;
    next_fixture?: { event_id?: string; kickoff?: string; opponent?: string } | null;
  }> | null;
}

export interface StandingRow {
  espn_id: string;
  name?: string;
  position?: number | null;
  gp: number; w?: number; d?: number; l?: number;
  gf?: number; ga?: number; gd?: number; pts: number;
}

/** WHAT A NATIONAL COLUMN NEEDS BESIDE ITS ROWS, derived once per column
 *  from the payload: its group tables (for the card's stats line), the
 *  stage chip its header carries where a league header carries its season
 *  chip, and — for a column with nothing in the window — when it next
 *  plays, so its empty days read as rest days. */
export interface NationalColumn {
  standings: Record<string, StandingRow[]>;
  stage: { text: string; title: string } | null;
  /** the kickoff of this competition's next fixture OUTSIDE the window;
   *  null when it has fixtures in the window, or none at all */
  nextBeyond: string | null;
  standingsNote: string | null;
}

const DM = new Intl.DateTimeFormat("en-GB", {
  timeZone: "America/Los_Angeles", day: "numeric", month: "short" });

/** THE STAGE, AS A LEAGUE HEADER SAYS ITS SEASON. Derived, never typed:
 *   - the stage is the one the column's rows are in (`national.stage`),
 *     named by the backend's own stage label up to its parenthesis;
 *   - the matchday is the EARLIEST one in the window — for each fixture,
 *     one more than the games its two sides have already played in their
 *     group table — so a window straddling two matchdays names the first;
 *   - the total is the highest `MD<n>` the backend's own stage dates name,
 *     and is simply left off where they name none (a total nobody stated
 *     is not printed);
 *   - a column with nothing in the window says when it starts. */
export function nationalColumn(
  comp: ChampionshipCompetition | null | undefined,
  rows: readonly { national?: NationalBlock | null; fav_side?: string }[],
): NationalColumn | null {
  if (!comp) return null;
  const standings = comp.standings?.derived ?? {};
  const gpOf = (group: string | null | undefined, id: string | null | undefined) =>
    (group && id ? standings[group]?.find((r) => r.espn_id === id)?.gp : undefined);
  const stages = comp.structure?.stages ?? [];
  let stage: NationalColumn["stage"] = null;
  let nextBeyond: string | null = null;
  if (rows.length === 0) {
    const kicks = Object.values(comp.teams ?? {})
      .map((t) => t.next_fixture?.kickoff).filter((k): k is string => !!k).sort();
    nextBeyond = kicks[0] ?? null;
    if (nextBeyond) {
      /* "STARTS" ONLY FOR A COMPETITION NOBODY HAS PLAYED IN. A column can
         also be empty between two stages of a tournament under way (the
         between its group stage and its knockout rounds); there the
         group tables hold results, and the chip says when it resumes. */
      const played = Object.values(standings).some((g) => g.some((r) => r.gp > 0));
      const first = stages[0];
      stage = { text: `${played ? "next" : "starts"} ${DM.format(new Date(nextBeyond)).toLowerCase()}`,
                title: `${first?.label ?? "the competition"} — ${first?.dates ?? ""}`.trim() };
    }
  } else {
    const counts = new Map<string, number>();
    for (const r of rows) {
      const k = r.national?.stage;
      if (k) counts.set(k, (counts.get(k) ?? 0) + 1);
    }
    const key = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
    const st = stages.find((x) => x.key === key);
    /* A STAGE KEY THE STRUCTURE DOES NOT DECLARE IS NOT PRINTED AS A SLUG.
       Recorded 2026-09-25 evening: ESPN began labelling the UEFA Nations
       League rows `league-phase` while the backend's structure still
       declares that stage as `group-stage`, and the chip read
       "league-phase · md 1". With no declared stage to name, the chip says
       the matchday alone and the hover names the key it could not match. */
    const unmatched = !st && key ? key : null;
    const label = (st?.label ?? "").split(" (")[0].trim().toLowerCase();
    let md: number | null = null;
    for (const r of rows) {
      const n = r.national;
      const h = gpOf(n?.group, n?.teams?.home?.espn_id);
      const a = gpOf(n?.group, n?.teams?.away?.espn_id);
      if (h == null || a == null) continue;
      const m = Math.max(h, a) + 1;
      md = md == null ? m : Math.min(md, m);
    }
    /* "MD1 24-26 Sep, …, MD6 15-17 Nov" and "MD1-2 …, MD5-6 …" both
       name their last matchday; a range's upper end counts */
    const totals = [...(st?.dates ?? "").matchAll(/MD\s?(\d+)(?:\s?-\s?(\d+))?/g)]
      .flatMap((m) => [Number(m[1]), ...(m[2] ? [Number(m[2])] : [])]);
    const total = totals.length ? Math.max(...totals) : null;
    const mdText = md != null ? `md ${md}${total ? `/${total}` : ""}` : "";
    if (label) {
      stage = {
        text: `${label}${mdText ? ` · ${mdText}` : ""}`,
        title: `${st?.label ?? label}${st?.dates ? ` — ${st.dates}` : ""}. The matchday is the earliest in this window, read off the group tables: one more than the games each side has played.`,
      };
    } else if (unmatched && mdText) {
      stage = {
        text: mdText,
        title: `These fixtures carry the stage "${unmatched}", which this competition's structure does not declare, so no stage is named. The matchday is the earliest in this window, read off the group tables: one more than the games each side has played.`,
      };
    }
  }
  return { standings, stage, nextBeyond,
           standingsNote: comp.standings?.ordering_note ?? null };
}

/** One fixture the board removed, in the backend's own words. */
export interface OffBoard {
  event_id: string;
  competition_id: string;
  kickoff: string;
  home: string;
  away: string;
  /** the provider's state token, e.g. "in" */
  state: string | null;
  /** `kicked_off` | `finished` | `not_yet_kicked_off` |
   *  `state_unrecognised` | `no_state` | `event_unreadable` */
  code: string;
  why: string;
}

/** THE BOARD'S DECLARATION, OR THE ADMISSION THAT THIS PAYLOAD IS NOT IT.
 *
 *  `Object.keys(board.leagues)` is the operator's `BOARD_COLUMNS` — but
 *  ONLY on a payload nobody narrowed. Ask for the Champions League by
 *  name and the very same key set comes back holding `ucl`, and reading
 *  that as the declaration is how a competition climbs back onto the
 *  landing page. It is exactly the confusion that took the board from
 *  six columns to eleven in production, and that walked a FINISHED
 *  Leagues Cup back on after it had been removed.
 *
 *  So a narrowed payload answers `null` — NOT an empty array, which
 *  would read as "the board declares nothing" and is a different claim.
 *  `null` is "this payload was never asked that question".
 *
 *  ONE DOOR, and it is this function: `boardColumns` is fed from here,
 *  and a narrowed payload can therefore never reach it. */
export function declarationOf(board: Board): string[] | null {
  if (board.narrowed_to != null) return null;
  /* THE CHAMPIONSHIPS BOARD NAMES ITS COLUMNS OUTRIGHT, in order, and
     that list is the declaration — `leagues` is keyed by the same slugs
     but a JSON object's key order is not a promise anybody made. */
  if (Array.isArray(board.columns)) return [...board.columns];
  return Object.keys(board.leagues);
}

/** DID THE BOARD ANSWER THE QUESTION WE ASKED IT?
 *
 *  True only when `narrowed_to` covers every slug asked for. A server
 *  that does not know the parameter — a deploy behind the frontend, a
 *  proxy that drops the query — answers 200 with its DECLARED board,
 *  which carries rows for other competitions and none for this one.
 *  Drawing that as "this competition has no fixtures" is the same
 *  failed-read-rendered-as-zero the whole surface is built against, so
 *  the ask is VERIFIED rather than assumed. */
export function askHonoured(
  board: Board, asked: readonly string[],
): boolean {
  const got = board.narrowed_to;
  return Array.isArray(got) && asked.every((s) => got.includes(s));
}

/** Display names for the four league slugs the picker covers. An unknown
 *  slug renders as itself rather than as a blank — a new league arriving
 *  in the registry must not disappear from the board. */
export const LEAGUE_LABEL: Record<string, string> = {
  epl: "Premier League",
  laliga: "La Liga",
  mls: "MLS",
  ligamx: "Liga MX",
  leaguescup: "Leagues Cup",
  // The Champions League and the five domestic tables its entrants are
  // rated in (2026-09-08). Those five serve no page of their own — they
  // exist so a UCL club has a real ppg, GD/g, rank and tier — but their
  // names are still printed, on the cup column's "rated on" chip and
  // wherever a row says which table it was rated in. Without an entry
  // here `leagueLabel` falls through to the slug, and the chip would
  // read "bundesliga + seriea + ligue1".
  bundesliga: "Bundesliga",
  seriea: "Serie A",
  ligue1: "Ligue 1",
  eredivisie: "Eredivisie",
  primeiraliga: "Primeira Liga",
  // Added 2026-09-08 with the Champions League's last two rateable
  // member tables. ESPN carries no Czech, Ukrainian, Slovak or
  // Azerbaijani league at all, so those four entrants stay refused by
  // name rather than rated on a guess.
  superlig: "Süper Lig",
  eliteserien: "Eliteserien",
  // The four ESPN carries no league for at all, added 2026-09-09 from
  // API-Football so the last Champions League entrants could be rated.
  // They shipped WITHOUT these entries and the column's "rated on" chip
  // printed raw slugs at the operator — "CZECHLIGA + UKRPREMIER +
  // SLOVAKSUPERLIGA + AZERPREMYER". Names taken from the backend
  // registry's own `display`, not invented here.
  czechliga: "Czech Liga",
  ukrpremier: "Ukrainian Premier League",
  slovaksuperliga: "Slovak Super Liga",
  azerpremyer: "Premyer Liqa",
  ucl: "Champions League",
  // 2026-09-14. A competition with ROWS AND NO COLUMN — its one fixture
  // is drawn in the MLS and Liga MX columns instead. It is named on the
  // card that rides in them, so a missing entry here would print
  // `campeones` at the operator exactly as the four league slugs did
  // above. Taken from the backend registry's own `display`.
  campeones: "Campeones Cup",
  // 2026-09-15, and the three tiers below it are here for exactly the
  // reason the Champions League's table-only members are: they serve no
  // page, they exist so an EFL Cup club has a real ppg, GD/g, rank and
  // tier, and their names are still PRINTED — on the cup column's
  // "rated on" chip, and on every row that says which table it was
  // rated in. Without them that chip reads "championship + leagueone +
  // leaguetwo", which is the raw-slug defect this map has now shipped
  // twice. Names taken from the backend registry's own `display`.
  eflcup: "EFL Cup",
  championship: "Championship",
  leagueone: "League One",
  leaguetwo: "League Two",
  // THE CHAMPIONSHIPS BOARD'S COLUMNS (2026-09-24), keyed as the
  // backend's `src/championships/registry.CHAMPIONSHIP_COLUMNS` keys them
  // and named as it names them — Concacaf is the confederation's own
  // spelling and ESPN's. They are never on the Leagues board: that board's
  // columns are `tables.BOARD_COLUMNS` and these are not in it.
  unl: "UEFA Nations League",
  cnl: "Concacaf Nations League",
  // "AFCON QUALIFIERS" WHILE IT IS QUALIFYING (Son, 2026-10-07, roadmap
  // 05b). One key carries both stages (backend registry: `caf.nations_qual`
  // then `caf.nations`), and every AFCON fixture until March 2027 is a
  // qualifier — Kalshi's own competition name for them is "AFCON
  // Qualifiers". The finals (Kenya / Uganda / Tanzania, 19 Jun-17 Jul
  // 2027) restore the full name; `AFCON_FINALS_LABEL` is that name.
  // Static rather than clock-derived, so the server and the first client
  // render agree (AGENTS.md section 5).
  afcon: "AFCON Qualifiers",
  // THE CUPS TAB'S "COMING" CUPS (2026-10-12). Not built by the board
  // yet; named so a chip or a placeholder column reads as the cup and
  // not as its slug. lib/cupsTab.ts is the list they come from.
  uel: "Europa League",
  uecl: "Conference League",
  concacafcc: "Concacaf Champions Cup",
  facup: "FA Cup",
  copadelrey: "Copa del Rey",
  dfbpokal: "DFB-Pokal",
  coppaitalia: "Coppa Italia",
  coupedefrance: "Coupe de France",
  knvbbeker: "KNVB Beker",
  usopencup: "US Open Cup",
  // The Cups tab's shared column for one-match competitions (lib/cupsTab
  // FINALS, Son 2026-10-07).
  finals: "Finals & Super Cups",
  // …and its members, the super cups Son added on 2026-10-07 ("I mean yes
  // to Super Cups"). Names are the backend registry's `display`
  // (TRIVELA tables.CUPS, cups-rules), pinned equal by
  // tests/test_frontend_reads_the_declaration.py.
  uefasuper: "UEFA Super Cup",
  communityshield: "FA Community Shield",
  supercopa: "Supercopa de España",
  dflsupercup: "DFL-Supercup",
  supercoppa: "Supercoppa Italiana",
  tropheechampions: "Trophée des Champions",
  johancruijff: "Johan Cruijff Schaal",
  campeondecampeones: "Campeón de Campeones",
};

/** AFCON's name once the finals are being played; see LEAGUE_LABEL.afcon. */
export const AFCON_FINALS_LABEL = "Africa Cup of Nations";

/** THE BADGE BESIDE THE FAVOURITE, and what it is allowed to claim.
 *
 *  It used to be `fav_side === "home" ? "H" : "A"`, straight from the
 *  provider's label — which is worthless in the Leagues Cup, where a
 *  "home" fixture is routinely staged in the opponent's country. On
 *  2026-09-02 both semi-finals were Liga MX clubs at US grounds and both
 *  cards printed H.
 *
 *  So the badge now answers a question it can actually support: is the
 *  FAVOURITE at home AT THIS VENUE? "N" when the ground is nobody's,
 *  and nothing at all when the venue is unknown — an absent badge is a
 *  fact, and a wrong one costs 285 rating points of read. */
export function homeBadge(row: BoardRow):
    { text: string; title: string } | null {
  const vc = row.venue_class;
  const favHome = row.fav_side === "home";
  const where = row.venue?.city ? ` — ${row.venue.city}` : "";

  if (!vc || vc.class === "UNKNOWN") return null;
  if (vc.class === "NEUTRAL") {
    return { text: "N",
      title: `neutral ground: neither club plays in this country${where}` };
  }
  // DOMESTIC trusts the label; the two cross-border classes name the
  // side that is genuinely at home, which may not be the labelled one.
  const favIsHome = vc.class === "DOMESTIC"
    ? favHome
    : (vc.home_side === "home") === favHome;
  return favIsHome
    ? { text: "H", title: `the favourite is at home${where}` }
    : { text: "A", title: `the favourite is away${where}` };
}

/** Does this season alone reach a MATERIALLY different number?
 *
 *  0.25 GD/g is a display threshold, not a finding — it is about a goal
 *  every four games, which is roughly the smallest gap that reorders
 *  adjacent rows on a real board. Below it the two views agree closely
 *  enough that showing both is noise; a SIGN flip always qualifies,
 *  because that is the two cuts disagreeing about who is better. */
export const CURRENT_ONLY_MATERIAL = 0.25;

export function seasonDisagreement(row: BoardRow):
    { blended: number; current: number; delta: number; flips: boolean } | null {
  const b = row.gdg_gap, c = row.current_only?.gdg_gap;
  if (typeof b !== "number" || typeof c !== "number") return null;
  const delta = c - b;
  /* `flips` IS RETURNED, not just used, because it is the one case the
     card draws (Son, 2026-10-19): the two cuts naming DIFFERENT clubs as
     the better side is an order reversal, not a difference of degree. A
     material-but-same-sign row stays as data on the anchor only. */
  const flips = (b >= 0) !== (c >= 0);
  if (!flips && Math.abs(delta) < CURRENT_ONLY_MATERIAL) return null;
  return { blended: b, current: c, delta, flips };
}

export const leagueLabel = (slug: string) => LEAGUE_LABEL[slug] ?? slug;

/** THE LIVE PLANE SPELLS ITS COMPETITIONS DIFFERENTLY, and until
 *  2026-09-09 both live surfaces printed that spelling at the operator.
 *
 *  The picker's slug is a bare league key (`mls`, `laliga`). The live
 *  plane's is a SEASONED, HYPHENATED one — `mls-2026`, `la-liga-2026`,
 *  `liga-mx-2026`, `leagues-cup-2026` (backend src/live/competitions.py)
 *  — and the watched-strip match block carries that slug and no display
 *  name at all. So `WatchedStrip` printed `mls-2026` on the identity
 *  line of EVERY row, and `LiveCard` printed it on any card whose
 *  fixture had left the board, which is the ordinary case for a match
 *  in play: the picker board is pre-kickoff by design.
 *
 *  DERIVED, NOT A SECOND TABLE. A live slug is normalised back to a
 *  picker key — drop a trailing four-digit season, drop the separators
 *  — and looked up in the ONE label table this repo already has. All
 *  five of today's live slugs land on an entry that way, and the next
 *  one that follows the same convention needs no edit here. A slug that
 *  still names nothing is returned UNCHANGED: a wrong name is worse
 *  than a visible key, and the guard in e2e/live-surface-audit.spec.ts
 *  fails on the shape rather than on a list, so a new competition
 *  arrives as a red test and not as a slug on his screen. */
export const liveCompLabel = (slug: string) => {
  if (LEAGUE_LABEL[slug]) return LEAGUE_LABEL[slug];
  const key = slug.replace(/-(?:19|20)\d{2}$/, "").replace(/[-_.]/g, "");
  return LEAGUE_LABEL[key] ?? slug;
};

/** Where a card goes when opened. The four leagues have a match hub at
 *  /trivela/<slug>/<event_id>; a cup does not — there is no hub
 *  page for `leaguescup` and the backend serves no per-match route for
 *  it — so its card opens the competition page that already exists.
 *  Keyed by the picker's column slug; the value is the comp viewer's
 *  key. A cup slug missing from this map would fall through to the hub
 *  pattern and land on the site's 404, which is exactly how a Leagues
 *  Cup card on the landing page failed on 2026-09-03. */
export const CUP_COMP_KEY: Record<string, string> = {
  leaguescup: "leagues-cup",
  // The Champions League joined the board on 2026-09-08. Its cards would
  // otherwise fall through to the hub pattern and land on the 404 — the
  // failure this map was written for, one competition later.
  ucl: "ucl",
};

/** THE ROUTE TABLE, AS THE BUILD READ IT — see next.config.ts. Two
 *  lists of page names that exist under /trivela: the match hubs
 *  (`<slug>/[eventId]`) and the static competition pages. */
const listEnv = (v: string | undefined) => new Set((v ?? "").split(",").filter(Boolean));
export const MATCH_HUBS = listEnv(process.env.TRIVELA_MATCH_HUBS);
export const COMP_PAGES = listEnv(process.env.TRIVELA_COMP_PAGES);

/** WHERE A CARD GOES WHEN OPENED — OR NOWHERE, SAID (audit F2, 2026-09-25).
 *  In order: the league's match hub when one exists; the comp viewer for
 *  a cup it serves (`CUP_COMP_KEY`, the dynamic `comp/[key]` page); the
 *  competition's own static page when one exists under the league's name
 *  ("eflcup" is `efl-cup`, compared without separators); otherwise NULL,
 *  and the card is drawn unlinked with `rowNoHrefWhy` as its title. Every
 *  target is a page the build found, never a pattern assumed to resolve —
 *  the pattern sent Bundesliga, Serie A, Ligue 1, Eredivisie, the EFL Cup
 *  and every national card to the 404. */
export const rowHref = (row: { league: string; event_id: string }): string | null => {
  if (MATCH_HUBS.has(row.league)) return `/trivela/${row.league}/${row.event_id}`;
  const comp = CUP_COMP_KEY[row.league];
  if (comp) return `/trivela/comp/${comp}`;
  const bare = (x: string) => x.replace(/[-_]/g, "");
  const page = [...COMP_PAGES].find((p) => bare(p) === bare(row.league));
  return page ? `/trivela/${page}` : null;
};

/** The sentence an unlinked card carries: there is no page to open. */
export const rowNoHrefWhy = (row: { league: string }) =>
  `no match page exists for ${LEAGUE_LABEL[row.league] ?? row.league} fixtures yet, `
  + "so this card does not link anywhere";

/** THE READING ORDER OF THE COLUMNS THE BOARD DECLARES. It ORDERS; it
 *  never ADMITS.
 *
 *  Every slug here is drawn only if the board's own `leagues` map named
 *  it, and a declared slug this list has never heard of is appended
 *  rather than dropped — so this file cannot add a column and cannot
 *  lose one. That distinction is the whole of `boardColumns` below and
 *  the reason this constant survives at all: the operator reads the
 *  board left to right in this order every day, and which competitions
 *  are on it is a different question from what order they sit in. */
/** THE ORDER THE OPERATOR READS HIS BOARD IN, and the order the four
 *  new hues were CHOSEN against — those are the same list, which is why
 *  it is written once.
 *
 *  Stated by the operator on 2026-09-14: the top five European leagues
 *  in their own order, then Eredivisie, then the two North American
 *  leagues. It is not alphabetical, not the payload's key order, and not
 *  a strength ranking this file computes — it is a declaration, and the
 *  only thing that may change it is the operator saying so again.
 *
 *  IT ORDERS; IT NEVER ADMITS. `boardColumns` intersects it with the
 *  board's own declaration, so a slug named here that the board does not
 *  declare is simply not drawn (there is a guard on exactly this in
 *  nothing-ahead-is-not-nothing).
 *
 *  WHY THE ORDER IS LOAD-BEARING AND NOT COSMETIC. The board holds eight
 *  columns and draws four, so two leagues can be seen side by side
 *  unless they sit exactly four apart in this list — those pairs are the
 *  only ones the window can never show together. Each new league's hue
 *  was picked as the SHADOW of its partner at distance four, which is
 *  what let four more colours join a palette that had already spent its
 *  separable range: under this order the shadow pairs are
 *  epl/ligue1, laliga/eredivisie, bundesliga/mls and seriea/ligamx,
 *  and each of those is a repeat rather than a near-miss.
 *
 *  Reorder this list and the pairs move, which silently makes two hues
 *  that were designed never to be co-visible co-visible — the failure
 *  looks like "two leagues are hard to tell apart", a long way from the
 *  line that caused it. The pairing is restated in globals.css beside
 *  each hue; change one and you are changing both. */
export const PICKER_COLUMN_ORDER = [
  "epl", "laliga", "bundesliga", "seriea", "ligue1", "eredivisie",
  "mls", "ligamx",
];

/** THE COLUMN SET IS THE BOARD'S DECLARATION, AND NOTHING ELSE.
 *
 *  `declared` is `Object.keys(board.leagues)` — the backend's
 *  `tables.BOARD_COLUMNS`, which is a hand-written list the operator
 *  edits and the only way a competition joins his board. This function
 *  is the ONE door: it reorders that set and returns it.
 *
 *  IT HAS BEEN THE OTHER WAY TWICE, AND BOTH TIMES A COMPETITION
 *  APPEARED THAT NOBODY HAD ASKED FOR.
 *    - The column set was once DERIVED from the registries and grew
 *      from six to eleven in production without a decision.
 *    - Then this page built its own set from four fixed leagues UNIONED
 *      with the board's leagues, the rows' columns, the refusals'
 *      columns, the review payload's leagues, the finished rows and the
 *      finished refusals — seven doors — and the FINISHED Leagues Cup
 *      walked back onto the board through the last three the day the
 *      backend took it off.
 *
 *  So there is one input. A competition the board does not declare
 *  cannot be conjured by a row, a refusal, a finished match or a
 *  hard-coded league list, because none of them is read here.
 *
 *  WHAT THIS DOES NOT DO is decide what happens to rows in a column
 *  that no longer exists. They are not drawn — the board serves none —
 *  and the competition keeps its own page. Removing a column is not
 *  deleting a competition. */
export function boardColumns(declared: readonly string[]): string[] {
  const seen = new Set(declared);
  return [
    ...PICKER_COLUMN_ORDER.filter((s) => seen.has(s)),
    ...declared.filter((s) => !PICKER_COLUMN_ORDER.includes(s)),
  ];
}

/** The blend's shrinkage constant: w_current = GP/(GP+k). At GP = k a
 *  club is rated half on each season, so k is also the games-played
 *  count at which this season becomes the majority partner. Mirrors
 *  src/picker/tables.SEASON_BLEND_K; shown to the reader, never used to
 *  decide anything here — every row carries the weight the backend
 *  actually used, including under a research override. */
export const SEASON_BLEND_K = 10;

/** A weight as the sentence the board should say. "38% this season" is
 *  a thing a reader can act on; a badge reading "prior szn" is not. */
export const pctThisSeason = (w: number | null | undefined) =>
  w == null ? "—" : `${Math.round(w * 100)}%`;

/** THE SEASON BASIS AS ONE FACT PER LEAGUE, which is what it is. Every
 *  club in a column blends on the same k, so the clubs differ only by
 *  games played — "how much of this table is this season" is a LEAGUE
 *  fact, said once in the header, not a chip repeated on every row.
 *
 *  A RANGE THAT COLLAPSES AT THE PRECISION IT IS PRINTED IN. The
 *  endpoints are the least- and most-current club in the column, and
 *  there is NO tolerance constant to tune: they collapse exactly when
 *  they round to the same whole percent, so the span can never claim a
 *  spread finer than the ink it is written in.
 *
 *  CUPS ARE EXCLUDED BY CONSTRUCTION. A cup's clubs are rated on their
 *  DOMESTIC tables, so one percentage across that column would be an
 *  average over several leagues — a number belonging to no table.
 *
 *  MISSING IS NEVER ZERO. A row without weights is not counted as 0%,
 *  it is not counted at all; a column with none returns null so the
 *  header stays silent rather than printing "0% this szn". */
export function seasonSpan(
  rows: readonly { weights?: BlendWeights | null }[],
  kind?: "league" | "cup" | "championship" | null,
): { lo: number; hi: number; clubs: number } | null {
  if (kind === "cup") return null;
  const ws: number[] = [];
  for (const r of rows) {
    const w = r.weights;
    if (!w) continue;
    if (w.home != null) ws.push(w.home);
    if (w.away != null) ws.push(w.away);
  }
  if (!ws.length) return null;
  return { lo: Math.min(...ws), hi: Math.max(...ws), clubs: ws.length };
}

/** The span as the header says it: one percent when the endpoints round
 *  together, `68–72%` when they do not. */
export const seasonSpanLabel = (s: { lo: number; hi: number }) => {
  const lo = pctThisSeason(s.lo), hi = pctThisSeason(s.hi);
  return lo === hi ? lo : `${lo.replace("%", "")}\u2013${hi}`;
};

/** The board's own reading of a weight: at or above half, this season is
 *  the majority partner. Mirrors src/picker/tables.weight_src. */
export const weightIsCurrent = (w: number | null | undefined) =>
  w != null && w >= 0.5;

/** Kalshi annotation flags, in the backend's own thresholds. */
export const WIDE_SPREAD_C = 3;    // spread > 3c
export const THIN_ASK_SIZE = 100;  // ask size < 100

/** THE BOARD'S FORWARD WINDOW, IN DAYS — the ONE window constant.
 *
 *  8, not the endpoint's own 2: four league columns deserve a fuller
 *  slate than a two-day sliver, and a column that is usually empty
 *  teaches the reader to stop looking at it. The chips that offered the
 *  shorter reads came off on 2026-09-15 — "using the default is enough
 *  since I have never touched this section" (operator) — so this number
 *  is the whole contract; nothing is left that can ask for another
 *  length.
 *
 *  IT LIVES HERE, IN THE LIB, SINCE 2026-09-16, and that move is the
 *  point. It was a private constant of pages/trivela/index.tsx,
 *  and `pickerReview.DEFAULT_BACK` was a SECOND literal with a comment
 *  saying it matched this one. The comment had already gone false — it
 *  read "7 is the default because it MATCHES THE BOARD'S FORWARD WINDOW"
 *  above the number 8 — which is what a second copy of a fact does and
 *  why the fix is not to correct the comment. A page may import from a
 *  lib and a lib may not import from a page, so the number moved down
 *  here where the back window can be DERIVED from it rather than told
 *  about it. `e2e/one-window-two-directions.spec.ts` pins that it is
 *  derived and not merely equal today. */
export const DEFAULT_DAYS = 8;

/** THE BOARD, OPTIONALLY ASKED FOR COMPETITIONS BY NAME.
 *
 *  `leagues` is the ASK and it is optional in the strongest sense: when
 *  it is absent the request URL is the string it has always been, so the
 *  landing page's read is byte-identical to before and shares the
 *  backend's untouched 90s cache slot. The parameter is sent ONLY by a
 *  narrowed route, and `askHonoured` checks the answer came back
 *  narrowed — asking is not the same as being answered.
 *
 *  ASKING IS NOT DECLARING. Naming `ucl` here does not put the Champions
 *  League on the landing page and cannot: the landing page never passes
 *  this argument, and `declarationOf` refuses to read a narrowed payload
 *  as a column set even if it did. */
export async function fetchBoard(
  days: number, signal?: AbortSignal, leagues?: readonly string[],
): Promise<Board> {
  const ask = leagues && leagues.length > 0
    ? `&leagues=${encodeURIComponent(leagues.join(","))}` : "";
  return readBoard(`/api/picker/board?days=${days}${ask}`, signal);
}

/** THE PROXY STOPPED WAITING — a named 504 (`reason: "backend_timeout"`)
 *  from lib/suggesterProxy, and nothing else. A board read is asked once
 *  more after this (BOARD_RETRY_DELAY_MS) before it is a failure: the
 *  board rebuilds on the request path when its cache expires, and a
 *  rebuild that outran the clock has usually landed by the second ask.
 *  Any other 504, or any other failure, is not this. */
/** A READ THAT FAILED IN A WAY ASKING AGAIN CAN FIX (audit C-19,
 *  2026-11-15): the request never reached the server, or the server
 *  answered 5xx. Carried so the page can keep the board it already shows
 *  and ask again on a backoff, instead of blanking to the red card on a
 *  503 the backend recovers from a minute later. So is a 429, after the
 *  wait it asks for. Any other 4xx, a non-JSON 200
 *  or a `null` payload is NOT this — asking again would get the same. */
export class RetryableRead extends Error {
  /** The proxy's named 503 for a stopped backend (lib/backendOffline),
   *  read by its code: the page says so while it asks again. */
  readonly offline: boolean;
  /** how long the answer asked us to stay away (lib/retryAfter), or 0 */
  readonly waitMs: number;
  constructor(message: string, offline = false, waitMs = 0) {
    super(message);
    this.name = "RetryableRead";
    this.offline = offline;
    this.waitMs = waitMs;
  }
}

export class BoardTimeout extends RetryableRead {
  constructor(message: string) {
    super(message);
    this.name = "BoardTimeout";
  }
}

/** How long the page waits before each further ask after a retryable
 *  failure, and — by its length — how many it makes before it stops. */
export const REFRESH_BACKOFF_MS: readonly number[] = [15_000, 30_000, 60_000];

/** HOW OLD A BOARD IN VIEW MAY GET BEFORE IT IS ASKED FOR AGAIN.
 *
 *  THE COST. One visible tab asks at most 6 times an hour for the board
 *  and 6 for its finished tail; a hidden tab asks nothing. All four
 *  addresses are held at the edge (EDGE_CACHED_ROUTES: fresh 60 s, then
 *  served stale up to 10 min while ONE request revalidates), so however
 *  many tabs are open an edge region passes on at most one request a
 *  minute per address, and one lone tab adds at most 12 an hour. */
export const BOARD_REFRESH_MS = 10 * 60_000;

/** Wait `ms`, or less if `signal` aborts first. True when it aborted. */
export function waitOrAbort(ms: number, signal: AbortSignal): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    if (signal.aborted) return resolve(true);
    const t = setTimeout(() => resolve(false), ms);
    signal.addEventListener("abort", () => {
      clearTimeout(t);
      resolve(true);
    }, { once: true });
  });
}

/** How long the page waits before asking a timed-out board once more. */
export const BOARD_RETRY_DELAY_MS = 2_000;

/** ONE READER FOR BOTH BOARDS. Moved out of `fetchBoard` unchanged
 *  (2026-09-24) so the Championships board is read by the same code —
 *  the same abort screening, the same named failures, the same refusal
 *  to read a `null` or a non-JSON 200 as an empty slate — rather than by
 *  a copy of it that could learn a different lesson. */
async function readBoard(path: string, signal?: AbortSignal): Promise<Board> {
  let r: Response;
  try {
    r = await fetch(path, { signal });
  } catch (e) {
    // An abort is the caller's own cancellation — rethrow it untouched so
    // the caller's signal guard can screen it. Anything else is the
    // browser's raw network failure ("Failed to fetch", "Load failed"…),
    // which is debugging vocabulary, not a message: name the situation.
    if (e instanceof DOMException && e.name === "AbortError") throw e;
    throw new RetryableRead(
      "the request never reached the server — check the connection and try again");
  }
  if (!r.ok) {
    // Carry the backend's own words forward. A named 503 ("picker board
    // unavailable") tells the reader something a generic "failed to
    // load" does not.
    let detail = "";
    let timedOut = false;
    let offline = false;
    try {
      const body = await r.json();
      detail = detailText(body, r.status);
      timedOut = r.status === 504 && body?.reason === "backend_timeout";
      offline = saysBackendOffline(r.status, body);
    } catch { /* non-JSON body; the status is all we have */ }
    const message = detail || `board request failed (${r.status})`;
    throw timedOut ? new BoardTimeout(message)
      : r.status >= 500 || r.status === 429
        ? new RetryableRead(message, offline, askedWaitMs(r)) : new Error(message);
  }
  // A 200 IS NOT A PAYLOAD. `return r.json()` folded three findings
  // into one: a SyntaxError in the browser's own vocabulary for a 204
  // or an upstream HTML error page — which is debugging text, not the
  // named situation this function is careful to give every other
  // failure — and, worse because it does not throw at all, a literal
  // `null` body handed back typed as Board. The caller renders that as
  // the board having nothing on it, which is a claim about the slate
  // made off a read that never landed.
  const raw = await r.text();
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    throw new Error(
      `the server answered ${r.status} with a body that is not JSON `
      + `(${raw.length} characters) — that is an answer we could not `
      + "read, not an empty board");
  }
  if (body === null || typeof body !== "object") {
    throw new Error(
      `the server answered ${r.status} with ${JSON.stringify(body)} `
      + "where a board was expected — there is no payload here, and it "
      + "must not be read as an empty one");
  }
  return body as Board;
}

/** THE CHAMPIONSHIPS BOARD — GET /api/championships/board, the four
 *  national-team columns in the club board's own payload shape
 *  (`leagues`, `rows`, `refusals`, `off_board`, `off_board_counts`) plus
 *  `columns`, their declared order.
 *
 *  A DIFFERENT ROUTE FROM THE CLUB BOARD, AND THAT IS LOAD-BEARING. The
 *  club board's GET freezes a pre-kickoff snapshot per fixture; this one
 *  writes nothing (backend tests/test_championships_route.py makes the
 *  club assembly and its capture raise and the route still answers). So
 *  the Leagues mode never asks this route and this mode never asks that
 *  one — e2e/championships-board.spec.ts counts both. */
export async function fetchChampionships(
  days: number, signal?: AbortSignal,
): Promise<Board> {
  return readBoard(`/api/championships/board?days=${days}`, signal);
}


/* ── WHAT A NATIONAL CARD CARRIES BESIDES THE CLUB CARD'S KEYS ─────────
   Backend `src/championships/payload._card`, field for field. Every
   block can be ABSENT BY NAME — `available: false` with a `reason` —
   and a reader must say so rather than draw a zero. */

/** One game in a team's last-five, as ESPN's `lastFiveGames` lists it:
 *  EVERY senior international, so a friendly sits beside a competitive
 *  match and `kind` is what tells them apart. */
export interface NationalFormGame {
  event_id: string;
  date?: string | null;
  competition?: string | null;
  kind?: string | null;
  opponent?: string | null;
  venue?: "home" | "away";
  gf?: number;
  ga?: number;
  /** "?" when the providers disagree on the score (see `disputed`) */
  letter: "W" | "D" | "L" | "?" | null;
  disputed?: { letter?: string; why?: string } | null;
  why_no_letter?: string;
}

export interface NationalForm {
  available: boolean;
  letters?: string | null;
  games?: NationalFormGame[];
  friendlies?: number;
  reason?: string;
}

export interface NationalRating {
  available: boolean;
  source?: string | null;
  competition?: string;
  axes?: Record<string, unknown>;
  axes_absent?: string[];
  reason?: string;
}

export interface NationalTeam {
  key?: string | null;
  espn_id?: string | null;
  name?: string | null;
  rating?: NationalRating | null;
  form?: NationalForm | null;
}

/** PREVIOUS MEETINGS, ONE SHAPE ON BOTH BOARDS: `national.head_to_head`
 *  on a national card, `h2h` on a club row (backend board-data-gaps,
 *  2026-09-25). `tally` is keyed by THIS fixture's home and away sides.
 *  `source` names where the record was read — ESPN's `seasonseries` /
 *  `headToHeadGames`, whose `window` is null, or one of our own corpora
 *  (`corpus_since_2018` for national teams), whose `window` is the span
 *  searched. A corpus that found nothing is `available: false` with a
 *  tally of zeros and a `reason` the card quotes verbatim. */
export interface HeadToHead {
  available?: boolean;
  source: string | null;
  window?: { from?: string | null; to?: string | null; label?: string | null } | null;
  tally?: { home: number; draw: number; away: number } | null;
  meetings?: unknown[];
  last_meeting?: unknown;
  reason?: string | null;
  espn_reason?: string | null;
}
export type NationalHeadToHead = HeadToHead;

/** THE NATIONAL CARD'S HEADLINE, AS DATA. A bake-off is choosing the
 *  signal by measurement and will serve it per card as this field; the
 *  label and the unit ride with the value so the card prints what it is
 *  told rather than what it assumed. Signed from the row's favourite. */
export interface NationalHeadline {
  value: number;
  unit: string;
  label: string;
  /** which side the value favours — the backend's, or the interim's */
  favourite_side?: "home" | "away";
  /** what the value is made of, home-minus-away: the two ratings'
   *  difference and the venue term. The card's venue line reads these. */
  components?: {
    raw_gap_home_minus_away?: number | null;
    venue_term_home_minus_away?: number | null;
    venue_class?: string | null;
    host_side?: string | null;
  } | null;
  /** "payload" when the backend sent it; "venue_elo" while the card
   *  derives the interim one (see venueAdjusted) */
  source?: string;
  basis?: string;
}

export interface NationalBlock {
  competition?: string;
  headline?: NationalHeadline | null;
  stage?: string | null;
  stage_kind?: string | null;
  group?: string | null;
  leg?: string | number | null;
  status_detail?: string | null;
  neutral?: boolean;
  teams?: { home?: NationalTeam; away?: NationalTeam };
  head_to_head?: NationalHeadToHead | null;
  lineups?: { announced: boolean; reason?: string | null } | null;
  market?: { status: string; status_words?: string;
             event_ticker?: string } | null;
}
