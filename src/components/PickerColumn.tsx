// One league's column on the picker board: the upcoming fixtures, and
// below them the FINISHED TAIL.
//
// The card and its chips moved here verbatim from
// pages/trivela/index.tsx when the board went four-up (2026-08-31);
// the honesty rules travelled with them:
//
//  - RANKS, NEVER CUTS: every row this column is handed is drawn, under
//    every sort mode. Sorting is presentation (see lib/pickerSort.ts).
//  - ANNOTATE, NEVER VETO: tiers, shape and the Kalshi line decorate a
//    row; none of them can remove one.
//  - REFUSALS ARE LISTED at the column's foot with club and reason — a
//    fixture that vanishes silently is the defect this surface is built
//    against.
//  - No tip / edge / probability language anywhere.
//
// THE TAIL (2026-08-31). The board used to lose a fixture at kickoff:
// "once a match finished I have no way to access it to see where could I
// do better." The finished matches of the last few days now stack BELOW
// this column's upcoming ones, under a divider, because the league column
// is where the operator already looks and it keeps a league's story
// continuous. The tail sorts on its own keys and remembers its own choice
// — picking "ask price" above must not reorder the matches below.
// Its tail lives in components/ReviewTail.tsx, its card in ReviewCard.tsx.
//
// The read primitives (gap chips, shape sentence, the Kalshi cell) moved
// to components/PickerRead.tsx so the tail renders THE SAME READ this
// column does, rather than a hand-copied one free to drift from it.
import { asOfLabel, type RatingsAsOf } from "../lib/ratingsAsOf";
import { hueOf } from "../lib/leagueHue";
import Link from "next/link";
import { leaguePageHref } from "../lib/leaguePages";
import {
  ReactNode, createContext, useContext, useEffect, useId, useState,
} from "react";
import { createPortal } from "react-dom";
import {
  AXIS_ORDER, Axis, FieldRead, Ratings, axesPresent, fieldFor,
  floorNoteFor, partialFieldFor,
} from "../lib/fieldApi";
import { dayLabel, fmtDate, localDay } from "../lib/matchday";
import {
  ProviderFailure, announceFailure, failureSentence, readFailure,
} from "../lib/providerFailure";
import {
  BoardRefusal, BoardRow, FieldAxisKey, FieldBlockLike, KalshiQuote,
  LeagueMeta, ModelVsMarket,
  HeadToHead, NationalBlock, NationalColumn, RatePair, RowField,
  RowFieldPartial, SEASON_BLEND_K,
  columnsOf, fieldRanksBlock, homeBadge, leagueLabel, licensedRead, rowHasEnded, rowHasKickedOff, rowHref, rowIsInPlay, rowNoHrefWhy,
  seasonDisagreement,
  seasonSpan, seasonSpanLabel, venueDisagreement,
} from "../lib/pickerApi";
import {
  ReviewLeagueMeta, ReviewRefusal, ReviewRow,
} from "../lib/pickerReview";
import {
  COLUMN_DEFAULT_SORT, ColumnSort, DEFAULT_SORT, SortModeId, columnSort,
  isDefaultSort, modeById, placeRefused, sortRows,
} from "../lib/pickerSort";
import {
  GapNote, KickoffCell, RegTimeNote, TierGaps, WITHHELD,
  dec, sign,
} from "./PickerRead";
import { ReviewTail } from "./ReviewTail";
import { WatchToggle } from "./WatchDeclaration";
import AskVarChip from "./analyst/AskVarChip";
import { ModelMarketLines, VerdictBox, mmOf } from "./ModelMarket";
import { Eyebrow } from "./ui";

// ---------------------------------------------------------------------
// The Floodlit identity (2026-09-01). Each league column carries its own
// hue — WAYFINDING ONLY: rails, the favourite's pip, the dumbbell span.
// Data ink stays on the gray ladder; gold stays the brand and rank 01.
// ---------------------------------------------------------------------
//
// A COMPETITION WITH TWO NEIGHBOURS NEEDS ITS OWN LIGHT (2026-09-08).
// `--lg-cup` was the fallback for everything outside the four leagues,
// which held only while at most one such column was drawn. With the
// Champions League and the Leagues Cup side by side the fallback made
// them the SAME gold — the rail, the favourite pip and the dumbbell span
// all identical — so the one ink whose job is telling columns apart told
// the reader nothing. The UCL is named here now; the fallback stays for
// a competition nobody has picked a hue for yet, which is honest (an
// unassigned column looks unassigned) rather than a collision.
//
// EIGHT COLUMNS, EIGHT INKS (operator, 2026-09-15). The four leagues
// joining the board had no entry here, so every one of them fell through
// to `--lg-cup` — which is byte-identical to `--accent`, the brand gold.
// Four columns wearing the brand, indistinguishable from each other and
// from a cup card folded into a column beside them. Declaring the CSS
// variables does not fix it: THIS MAP is what resolves a slug, and a slug
// it does not know never reaches them.
//
// WHERE THE FOUR NEW HUES COME FROM. Not taste — the loop's own
// structure. A four-wide window over eight columns can never show a pair
// sitting four apart, so exactly four pairs are impossible, and each one
// couples a new league to an existing one:
//
//     bundesliga / mls        ligue1     / epl
//     seriea     / ligamx     eredivisie / laliga
//
// Each new hue therefore sits in the SHADOW of the colour it can never
// appear beside, which frees a region that colour would otherwise block —
// bundesliga may be a cyan precisely because MLS's cyan is never on
// screen with it. Measured in CIELAB against every pair that CAN be
// co-visible: minimum dE 57.0 co-visible, 61.3 between loop-adjacent
// columns (and that pair is mls/ligamx, which already existed), 45.3
// clearance from the brand gold. Placing them by hue angle alone scored
// 24-39 and kept stacking greens.
// THE EFL CUP (2026-09-15) IS THE FIRST ENTRY HERE THAT IS NOT A BOARD
// COLUMN, and the reasoning above does not reach it. It has no shadow to
// hide in — a CompRail chip could sit above whatever the board was scrolled
// (2026-11-16: the chip rail is gone; the EFL Cup is now a Cups-tab column)
// to — so its blue was measured against all ten lights at once and
// clears 34.3 (nearest epl), against the 30.6 that --lg-ucl, the chip
// beside it, manages against those same columns. Its clearance from the
// brand gold is 126.5 and that is the one that matters most: three of
// the four tiers it is rated on have no hue, so `hueOf` answers
// --lg-cup for them and the gold is on the SAME CARD as this blue.
// Full derivation in globals.css beside the token.
// THE MAP ITSELF LIVES IN lib/leagueHue.ts (2026-10-02) — unchanged,
// moved so a page that needs only the lookup (the home page) does not
// load this whole module to get it. It is re-exported here, so every
// existing `import { hueOf } from "./PickerColumn"` still resolves to the
// same single door.
export { hueOf };

/** The card's ANCHOR: the active sort metric, displayed signed the way
 *  the reader thinks about it — so a column scans as a ranked ladder of
 *  one number. Sorting by kickoff keeps GD/g (a time is not a
 *  magnitude); a missing quote says "no quote", a withheld gap says the
 *  board's own word for it. */
type AnchorId = Exclude<SortModeId, "kickoff" | "shape">
  | "own_gdg" | "league_gap" | "headline";

function anchorFor(row: BoardRow, modeId: SortModeId):
  { v: string; k: string; k2?: string; basis?: string; dim?: boolean; id: AnchorId } {
  // a time is not a magnitude, and neither is a shape — the shape is
  // already on the card as its coloured chip, so both keys fall back to
  // a measured gap for the anchor number.
  //
  // WHICH GAP FOLLOWS THE ROW (operator, 2026-09-08). GD/g is the
  // board's anchor and it is WITHHELD on a cross-league row, because
  // 2.0 ppg in one league is not 2.0 ppg in another and the backend
  // refuses the subtraction. On the four league columns that null is
  // rare and informative. On the UCL column it would be EVERY CARD, and
  // a surface where every anchor is withheld reads as broken rather
  // than as honest. The tier gap is the comparison two different tables
  // genuinely support, so a cross-league row anchors on it — and a
  // same-league UCL fixture, two English clubs drawn together, keeps
  // GD/g like any other. Derived from `cross_league` per row rather
  // than from the competition, for the same reason the backend derives
  // the withholding that way.
  //
  // AND THE TIER GAP WAS NOT A NUMBER EITHER (operator, 2026-09-09, on a
  // screenshot of the Champions League column: "also calculate GD/g gap
  // between teams and replace that big number of tier ovr" — after "there
  // is no way Barcelona tiers are even to Rotterdam"). He is right, and
  // the tier gap is not wrong so much as EMPTY here: a tier is a
  // within-league quintile, both clubs are top-fifth at home, so the gap
  // is 0 — on ten of the twelve rows of that matchday. An anchor that
  // reads "+0" on ten cards ranks nothing.
  //
  // `own_gdg` IS THE NUMBER THAT REPLACES IT, and it is emphatically not
  // the withheld `gdg_gap` recomputed on the client: the backend refuses
  // that subtraction because the two clubs share no scale, and doing it
  // here would hide the decision from every guard that watches it. It is
  // the DIFFERENCE OF TWO OWN-LEAGUE MARGINS — Barcelona's +2.18 over La
  // Liga against Feyenoord's +0.91 over the Eredivisie — which is a true
  // sentence about two measured rates and a different claim from "1.27
  // goals a game better". The row carries `basis` saying so in the
  // backend's own words, and the label below says it in two lines.
  //
  // A ROW WITHOUT IT FALLS BACK EXACTLY AS BEFORE. `own_gdg` is optional
  // on the type because a board built before 2026-09-09 has no such key,
  // and this surface must never turn a missing field into a claim.
  /* THE LEAGUE-MEETING GAP COMES FIRST ON A CROSS-LEAGUE ROW
     (2026-09-10). `own_gdg` differenced two clubs' margins over two
     different leagues, and the operator read the result on the card:
     Manchester United v Sabah FK, the most lopsided tie on the board at
     field ranks #7 v #33, printed −1.32, because Sabah dominate a weak
     league and United do not dominate a strong one by as much. A
     headline that inverts on the clearest fixture is not a headline.
     `league_gap` answers a question the two clubs' own rates cannot: how
     far apart are the two LEAGUES, in goals. It is measured, it is
     absent rather than null when either league has no level, and it
     keeps `own_gdg` behind it for rows the level table does not cover. */
  const own = row.own_gdg?.diff;
  const lg = row.league_gap?.gd;
  /* A FIELD-RATED NATIONAL ROW HAS NO GD/g GAP TO ANCHOR ON (2026-09-24).
     A national team has no league table, so `gdg_gap` is null on every
     Championships card and "GD/g gap n/a" would be the anchor on all of
     them — the surface-where-every-anchor-is-withheld this function's
     own header refuses. The comparison the national field supports is
     its own tier gap, which the backend computed on that field
     (`tier_gaps.ovr` = `field.axes.ovr.tier_gap`), exactly the anchor a
     cross-league cup row falls back to. KEYED ON THE ROW'S `national`
     BLOCK, which only the Championships board sends — not on
     `fav_source: "field"`, which a Champions League or Campeones row
     carries too and whose own anchors (league gap, own-league GD/g) this
     branch must never pre-empt; e2e/the-anchor-compares-leagues.spec.ts
     caught exactly that. */
  const fieldRated = row.national != null && row.gdg_gap == null;
  /* …AND THE TIER GAP IS NOT THE HEADLINE EITHER (operator, 2026-09-24:
     "+1 TIER · OVR duplicates the OVR tier row below it"). A league
     card's headline is a continuous number, the GD/g gap; the national
     analogue is the overall ELO gap on the competition's field — the
     difference of the two values the OVR tier was read off. The tier
     keeps its own row. Absent values fall back to the tier gap. */
  /* THE HEADLINE IS A FIELD, NOT A FORMULA HERE. The backend's own when
     it sends one; the interim venue-adjusted Elo gap otherwise — both
     arrive on `row.headline` via pickerApi.venueAdjusted, which is also
     where the favourite was named, so the number and the side it signs
     from cannot come apart. */
  const fallback: AnchorId = fieldRated ? (row.headline ? "headline" : "tier_ovr")
    : !row.cross_league ? "gdg"
    : lg != null ? "league_gap"
      : own != null ? "own_gdg" : "tier_ovr";
  const id = modeId === "kickoff" || modeId === "shape" ? fallback : modeId;
  return { ...anchorValue(row, id), id };
}

/** A CLOSE CALL IS DRAWN AS ONE. Measured on 1,554 held-out national
 *  matches (2025-01 to 2026-09, ratings from earlier matches only): under
 *  a 50-Elo venue-adjusted gap the named favourite won 35% and lost 37%;
 *  from 50 to 100 it won 44% and lost 28%; from 100 it wins more often
 *  than not (59% at 100-150, 89% past 300). So under 100 the number stays
 *  and its ink goes — the favourite is still named, the corner stops
 *  implying it is a clear one. research_archive/
 *  national_headline_bakeoff_2026-09-25 holds the ratings it was cut on. */
const CLOSE_ELO = 100;

/** THE VENUE LINE: what the headline is made of, signed to the favourite.
 *  "+52 rating · +65 home" says a home call is a home call; "· neutral"
 *  says there was no home term; "−65 away" says the favourite is the
 *  visitor at a host. Read off the headline's own components — never
 *  recomputed from the card — and absent when they are. */
function venueLine(h: NonNullable<BoardRow["headline"]>, row: BoardRow): string | null {
  const c = h.components;
  const raw = c?.raw_gap_home_minus_away, ven = c?.venue_term_home_minus_away;
  if (raw == null || ven == null) return null;
  const s = (h.favourite_side ?? row.fav_side) === "away" ? -1 : 1;
  const r = Math.round(s * raw), v = Math.round(s * ven);
  const venue = v === 0 ? "neutral" : v > 0 ? `+${v} home` : `\u2212${-v} away`;
  return `${r >= 0 ? "+" : "\u2212"}${Math.abs(r)} rating · ${venue}`;
}

function anchorValue(row: BoardRow, id: AnchorId):
  { v: string; k: string; k2?: string; basis?: string; dim?: boolean } {
  switch (id) {
    case "gdg": return { v: dec(row.gdg_gap), k: "GD/g gap" };
    // TWO LINES, BOTH LOAD-BEARING. "own-league GD/g" is what each of
    // the two numbers is; "differenced" is the only thing done to them.
    // Neither line may be dropped to save a row of 8.5px type: "GD/g"
    // alone is the withheld gap's name, and this is not that number.
    case "own_gdg": return { v: dec(row.own_gdg?.diff), k: "own GD/g",
                             k2: "own-league GD/g, differenced", basis: row.own_gdg?.basis };
    /* ONE LABEL LINE AND THEN THE TWO NUMBERS IT IS THE DIFFERENCE OF.
       `own_gdg` needs its second line for a WORD, because "GD/g" alone
       is the withheld gap's name and the label has to say what was done
       to it. This one does not: "league gap · goals" names it, and the
       more useful second line is the pair the figure came from — the
       same "3.09 – 0.45" the operator settled on. */
    case "league_gap": return {
      v: dec(row.league_gap?.gd), k: "league gap",
      k2: row.league_gap
        ? `goals ${row.league_gap.gf.toFixed(2)} – ${row.league_gap.ga.toFixed(2)}`
        : undefined,
      basis: row.league_gap?.basis };
    case "ppg": return { v: dec(row.ppg_gap), k: "ppg gap" };
    case "rank": return { v: sign(row.rank_gap), k: "rank gap" };
    case "tier_ovr": return { v: sign(row.tier_gaps.ovr), k: "tier · ovr" };
    case "field_rank": {
      const o = (row.field ?? row.field_partial)?.axes?.ovr;
      return { v: sign(o ? o.opp.rank - o.fav.rank : null), k: "field rank gap" };
    }
    case "headline": {
      const h = row.headline;
      if (!h) return { v: WITHHELD, k: "no headline" };
      /* the unit decides the precision: points of a rating are whole
         numbers, anything else is a rate and keeps two places. The
         backend says "Elo points", the interim says "elo" — both are a
         rating, and "+117.30" is not a number anyone should read. */
      const elo = /elo/i.test(h.unit);
      return { v: elo ? sign(Math.round(h.value)) : dec(h.value),
               k: h.label, k2: venueLine(h, row) ?? undefined, basis: h.basis,
               dim: elo && Math.abs(h.value) < CLOSE_ELO };
    }
    case "tier_atk": return { v: sign(row.tier_gaps.atk), k: "tier · atk" };
    case "tier_def": return { v: sign(row.tier_gaps.def), k: "tier · def" };
    case "ask": return row.kalshi?.ask_c == null
      ? { v: WITHHELD, k: "no quote" }
      : { v: `${row.kalshi.ask_c}¢`, k: "ask" };
    case "spread": return row.kalshi?.spread_c == null
      ? { v: WITHHELD, k: "no quote" }
      : { v: `${row.kalshi.spread_c}¢`, k: "spread" };
    case "depth": return row.kalshi?.ask_size == null
      ? { v: WITHHELD, k: "no quote" }
      : { v: row.kalshi.ask_size >= 1000
            ? `${(row.kalshi.ask_size / 1000).toFixed(1)}k`
            : String(row.kalshi.ask_size), k: "depth" };
  }
}

/** THE TWO CLUBS' OWN RATES, BESIDE A GAP THAT IS WITHHELD — favourite
 *  then opponent, the idiom the ranks pair beside it already uses.
 *
 *  WHAT THIS FIXES (operator, 2026-09-09). The Champions League card read
 *  "GD/g n/a  ppg n/a  rank n/a" while the payload it was drawn from
 *  carried Barcelona ppg 2.62 / GD/g 2.18 and Feyenoord 2.01 / 0.91.
 *  Three `n/a`s over data the row already had is not honesty, it is a
 *  blank — the refusal is of the SUBTRACTION, never of the measurements.
 *
 *  AND IT IS DRAWN BESIDE THE REFUSAL, NEVER OVER IT. The `n/a` stays
 *  exactly where it was and keeps saying what it says: this adds what is
 *  known, and a reader can still see that the gap itself was declined.
 *  Nothing is drawn at all unless BOTH sides are measured — one club's
 *  rate alone is half a pair, and half a pair invites the arithmetic
 *  that produced the missing half. */
/** The two per-side values a withheld gap would have been read from,
 *  for the hover — never on the face (AGENTS.md §8.3). */
function perSide(pair: RatePair | undefined, row: { favourite: string; opponent: string }): string {
  if (!pair) return "";
  const [f, o] = pair;
  if (f == null || o == null) return "";
  return ` — ${row.favourite} ${f.toFixed(2)}, ${row.opponent} ${o.toFixed(2)}, each in its own league`;
}

/** WHICH LADDER THIS CARD'S TWO RANKS ARE READ ON, and how many rungs
 *  it has. Derived once per card and handed to BOTH the ranks pair and
 *  the dumbbell, so the number a reader sees and the position the
 *  instrument draws can never come from different tables.
 *
 *  `n` IS NULL WHEN THERE IS NO SHARED LADDER — a cross-league tie with
 *  no field — and that null is the dumbbell's refusal, below.
 *
 *  IT ASKS THE BLOCK FOR ITS OVERALL AXIS RATHER THAN ASSUMING ONE
 *  (backend #141, 2026-09-15). `field.axes.ovr.fav.rank` was indexed
 *  unguarded, and a field may now carry fewer than three axes; the
 *  MLS + Liga MX field carries `ovr` and nothing else, so this reads
 *  it, but a field measured on the GOALS axes alone would have no
 *  overall rank to pair and must fall back to the two league positions
 *  rather than throw inside the card. */
function rankPair(row: BoardRow, field: FieldBlockLike | null | undefined,
                  clubCount: number): {
  fav: number; opp: number; n: number | null; basis: "field" | "league";
  title: string;
} {
  const ovr = field?.axes.ovr;
  if (field && ovr) {
    const fav = ovr.fav.rank, opp = ovr.opp.rank;
    const n = Math.max(field.size, fav, opp, 2);
    return { fav, opp, n, basis: "field",
      title: `ranks in this competition's own field of ${n} — favourite `
        + `#${fav}, opponent #${opp}. One ladder both clubs stand on, `
        + "not two domestic tables read side by side." };
  }
  const fav = row.ranks.fav, opp = row.ranks.opp;
  return {
    fav, opp, basis: "league",
    /* A CROSS-LEAGUE ROW HAS NO N, and the difference is the whole
       point: these two numbers are positions in two different tables,
       so there is no axis to place them on and the dumbbell draws
       nothing. `rated_in` on the card already names the two tables. */
    n: row.cross_league ? null : Math.max(clubCount, fav, opp, 2),
    title: row.cross_league
      ? `league positions in two DIFFERENT tables — favourite #${fav} in `
        + "its own, opponent #" + opp + " in its own. They share no "
        + "ladder, so this pair is two facts and not a comparison."
      : `league ranks — favourite #${fav}, opponent #${opp}`,
  };
}

/** THE RANK DUMBBELL — both clubs on the real 1..N axis they are BOTH
 *  rated on: ● favourite (league hue), ○ opponent. Position says how
 *  good the favourite is, the lit span says how far apart the pair
 *  sits — the picker's premise in one 9px instrument.
 *
 *  THE REFUSAL, AND EXACTLY WHAT IT IS A REFUSAL OF (2026-09-09). This
 *  opened `if (row.cross_league) return null`, on the reasoning that a
 *  cross-league tie has no shared axis and so gets no instrument — the
 *  same honesty as its withheld gaps. That reasoning is unchanged and
 *  the refusal stays; what changed is that "cross-league" and "no
 *  shared axis" turned out to be two different facts.
 *
 *  A LEAGUE PAIR IS NOT AN AXIS. Roma's 2nd in Serie A and Fenerbahce's
 *  2nd in the Süper Lig are positions in two tables of different
 *  lengths, cut from different fixtures, against different opposition.
 *  Drawing both pips at the same spot would assert a level match nobody
 *  measured — and the span between them, which is what this instrument
 *  is FOR, would be the distance between two numbers that were never
 *  subtracted.
 *
 *  A FIELD IS. When the competition has been measured as one field, its
 *  1..N ordering is a single ladder built from one corpus, and both
 *  clubs have a real place on it — so `#7 v #33 of 36` is one sentence
 *  and the span between them is a measured distance. That is the ONLY
 *  thing that unlocks the instrument here; every UCL league-phase
 *  fixture is cross-league, so without it this drew nothing at all.
 *
 *  So the test is the shared ladder, asked as `ranks.n` — which
 *  `rankPair` returns null for on a cross-league row with no field, and
 *  which is therefore the old refusal stated in terms of the thing it
 *  was always about. */
function RankDumbbell({ ranks }: { ranks: ReturnType<typeof rankPair> }) {
  const n = ranks.n;
  if (n == null) return null;
  const pos = (k: number) => 2 + (96 * (k - 1)) / (n - 1);
  const a = pos(ranks.fav), b = pos(ranks.opp);
  const lo = Math.min(a, b), w = Math.abs(b - a);
  return (
    <span data-testid="rank-dumbbell" aria-hidden data-basis={ranks.basis}
      data-of={n}
      title={`${ranks.basis === "field" ? "field" : "league"} ranks on the `
        + `1–${n} axis: favourite #${ranks.fav}, opponent #${ranks.opp}`}
      className="relative mt-2 block h-[9px]">
      <span className="absolute left-0 right-0 top-[4px] h-px bg-line" />
      <span className="absolute top-[4px] h-px opacity-60 [background:var(--lg)]"
        style={{ left: `${lo}%`, width: `${w}%` }} />
      <span className="absolute top-[0.5px] h-2 w-2 -translate-x-1/2 rounded-full [background:var(--lg)]"
        style={{ left: `${a}%` }} />
      <span className="absolute top-[1px] h-[7px] w-[7px] -translate-x-1/2 rounded-full border border-ink-low bg-bs"
        style={{ left: `${b}%` }} />
    </span>
  );
}

/** Last-≤5 results as five tiny cells — the same traffic light as the
 *  rest of the board (W green, L red) with draws NEUTRAL, matching the
 *  match hubs' form chips: a draw is not a warning. Oldest→newest, so
 *  the rightmost cell is the latest result; the title spells it out. */
const FORM_SLOTS = 5;
function FormStrip({ form, name, scope, cupScope, className = "",
                    friendly }: {
  form?: string | null; name: string; scope?: string;
  cupScope?: boolean; className?: string;
  /** PER RESULT, WAS IT A FRIENDLY — aligned to `form`, oldest first.
   *  Only a national card sends it: a national team's last five are every
   *  senior international, and a friendly is drawn HOLLOW in its own
   *  colour so it reads as the same result carrying less weight. The
   *  legend says so once; the cell's title says it here. */
  friendly?: readonly boolean[];
}) {
  if (!form) return null;
  // FIXED WIDTH, right-aligned (2026-09-01): five slots always, empty
  // ones drawn as faint placeholders, real results filling from the
  // RIGHT so the newest result is the rightmost cell and every strip on
  // the board lines up to the same column edge no matter how many games
  // a club has played. The latest cell is ringed so "which is now" reads
  // without counting.
  //
  // `className` IS HOW THE ROW PARKS IT AT THAT EDGE, and both callers
  // pass the same `ml-auto pl-2`. RESTORED 2026-09-11: #48 read the
  // margin as distance from the club and took it off, and the operator
  // asked for the card it was on. The alignment is the reason it is
  // there — a column of cards reads as one ladder of form only if every
  // strip shares a right edge, and the name beside each of them is a
  // different length. `ml-auto` absorbs only FREE space, so in a narrow
  // track the strip still ends up hard against the name; that is the
  // same class doing the same thing, not a second behaviour.
  const letters = form.slice(-FORM_SLOTS).split("");
  const pad = FORM_SLOTS - letters.length;
  const slots = [...Array(pad).fill(null), ...letters];
  const fr = friendly && friendly.length === form.length
    ? [...Array(pad).fill(false), ...friendly.slice(-FORM_SLOTS)] : null;
  return (
    // NOT aria-hidden. The strip was invisible to a screen reader
    // entirely, so its only description was a mouse-only tooltip. It has
    // a real accessible name now, and that name states the COMPETITION —
    // a cup row's WWWW is its cup run, and reading it as league form is
    // exactly what happened on the semi-final night.
    <span data-testid="form-strip" role="img"
      data-scope={scope}
      aria-label={`${name} — last ${form.length} in ${scope ?? "this competition"}`
        + `, oldest to newest: ${form.split("").map((x) => x === "?" ? "disputed" : x).join(" ")}`}
      title={`${name} — last ${form.length} in ${scope ?? "this competition"}`
        + `, oldest→newest: ${form} (rightmost is latest)`}
      className={`inline-flex flex-none items-center gap-[2px] ${className}`}>
      {slots.map((c, i) => {
        const latest = i === FORM_SLOTS - 1 && c != null;
        const hollow = fr?.[i] === true && c != null;
        /* A DISPUTED RESULT IS DRAWN AS UNKNOWN (backend 2026-09-25): the
           providers' two scores give different letters, so the cell is
           an empty dashed square and never a W/D/L colour. */
        const unknown = c === "?";
        return (
          /* FIVE CELLS OF ONE SHAPE (2026-09-10). Two things made this
             read as ragged rather than as a strip. An empty slot was
             drawn as an OUTLINE while every result was a FILL, so at
             7px the placeholders were a different object from the data
             — and an outline in `line` is barely distinguishable from a
             draw's `line-strong` fill anyway, which is the worst of
             both. Empties are now a faint fill: same shape, same size,
             plainly less. And the latest cell's ring carried
             `ring-offset-1`, which draws the halo OUTSIDE the box and
             made one cell in five 11px wide against its neighbours' 7 —
             the bump the operator saw. Inset, the mark stays inside its
             own footprint and every cell keeps its place in the row. */
          <i key={i} data-r={c ?? ""}
            {...(fr ? { "data-friendly": hollow ? "1" : "0" } : {})}
            {...(hollow ? { title: `${c} — a friendly` } : {})}
            {...(unknown ? { title: "disputed — the providers disagree on this result's score, so no letter is drawn" } : {})}
            className={`h-[7px] w-[7px] rounded-[1.5px] ${
              unknown ? "border border-dashed border-ink-low"
              : hollow
                ? `border ${c === "W" ? "border-up/85" : c === "L"
                    ? "border-neg/75" : "border-ink-low"}`
              : c == null ? "bg-line"
              : c === "W" ? "bg-up/85"
              : c === "L" ? "bg-neg/75"
              : "bg-line-strong"}${
              latest ? " ring-1 ring-inset ring-ink-hi/70" : ""}`} />
        );
      })}
      {/* Only a CUP scope gets a visible mark. A league row's form being
          league form is what every reader already assumes, so labelling
          it would cost every card pixels to say nothing. The surprising
          case is the one that has to speak. */}
      {cupScope && (
        <span data-testid="form-scope"
          className="ml-1 font-mono text-[7px] uppercase tracking-[0.1em] text-ink-faint">
          cup
        </span>
      )}
    </span>
  );
}

/* ── A NATIONAL CARD IS A LEAGUE CARD, WITH NATIONAL FACTS IN ITS SLOTS
   (operator, 2026-09-24: "the SAME object as a Leagues card, with
   national-team analogues in the same slots and nothing extra") ──────
   Every piece below replaces a club fact that cannot exist for a national
   team, in the club fact's own slot and typography — never beside it:
     GD/g · ppg · rank · gp   ->  elo v elo · group · pts (gp) · h2h
     the GD/g gap headline    ->  the overall Elo gap
     the form cells           ->  the same cells, a friendly drawn hollow
     the price row            ->  the same row, prefixed by whose yes it is
   and a chip in the chip row for the one event a club card has no slot
   for: both starting XIs published. Anything the column says once (the
   stage, a universal below-floor verdict) is in its header, not on each
   card. */
type NatSide = "home" | "away";

export interface NationalCardCtx {
  col: NationalColumn | null;
  /** axes whose below-floor verdict holds for every side in the column */
  quietFloor: FieldAxisKey[];
}
const NationalCtx = createContext<NationalCardCtx>({ col: null, quietFloor: [] });

function friendlyMarks(n: NationalBlock | null | undefined,
                       side: NatSide | undefined): boolean[] | undefined {
  const games = side ? n?.teams?.[side]?.form?.games : undefined;
  return games?.filter((g) => g.letter).map((g) => g.kind === "friendly");
}

function favSides(row: { fav_side?: string | null }):
    { fav: NatSide; opp: NatSide } {
  const fav: NatSide = row.fav_side === "away" ? "away" : "home";
  return { fav, opp: fav === "home" ? "away" : "home" };
}

/** WHOSE YES THE PRICE IS. A refused card's quote names its side; a
 *  ranked card's is the favourite's leg by the board's contract, and the
 *  book on the card says which by ticker. Read off the book, not assumed. */
export function priceSide(row: {
  kalshi?: (KalshiQuote & { side?: string | null }) | null;
  national?: NationalBlock | null;
  favourite?: string;
  fav_side?: string | null;
  refused?: boolean;
}): { code: string; name: string } | null {
  const k = row.kalshi;
  if (!k || !row.national) return null;
  const legs = (row.national.market as { legs?: Record<string,
    { ticker?: string | null; name?: string } | null> } | null)?.legs ?? {};
  /* WHICH SIDE'S LEG THE QUOTE IS, BY TICKER — never by name. Kalshi
     spells a team its own way ("Saint Kitts and Nevis", "Curacao",
     "Virgin Islands, U.S.") and ESPN another ("St. Kitts and Nevis"), so a
     name comparison called the favourite's own quote somebody else's and
     prefixed it on 11 of 210 cards recorded on 2026-09-25. */
  const legSide = (Object.entries(legs)
    .find(([, l]) => l?.ticker && l.ticker === k.ticker)?.[0] ?? null) as string | null;
  const name = k.side ?? (legSide ? legs[legSide]?.name : null) ?? null;
  if (!name) return null;
  /* A RANKED CARD'S PRICE IS THE FAVOURITE'S, and a club card says so by
     saying nothing — the price row under a favourite is that side's yes.
     The national card keeps that convention and names the side only when
     the quote is NOT the favourite's (a refused card has no favourite;
     its quote is the home side's). */
  if (!row.refused && row.favourite
      && (legSide ? legSide === row.fav_side : name === row.favourite)) return null;
  /* THE BOOK'S OWN CODE FOR THE SIDE — the ticker's last segment
     (…-GEONIR-GEO is Georgia's yes) — so the prefix costs three
     characters and the price row keeps the club row's one line. The
     full name rides on hover. */
  const code = /-([A-Z]{2,4})$/.exec(k.ticker ?? "")?.[1] ?? name;
  return { code, name };
}

/** WHERE A HEAD-TO-HEAD RECORD CAME FROM, in words for the hover. ESPN's
 *  own block names (`seasonseries`, `headToHeadGames`) are the provider's
 *  record; anything else the backend sends with a `window` is one of our
 *  own corpora, and a record read there is a record OF that window — so it
 *  is named by the window's own label ("since 2018, corpus to
 *  2026-09-24"), never as a complete history. */
export function h2hSourceWords(h: HeadToHead): string {
  const src = h.source ?? "";
  if (src === "seasonseries" || src === "headToHeadGames")
    return `ESPN's ${src} record`;
  const label = h.window?.label;
  if (h.window) return `our match corpus${label ? `, ${label}` : ""}`;
  return src ? `the ${src} record` : "an unnamed record";
}

/** WHEN A CORPUS WINDOW OPENS, as "none since …" states it: the year
 *  when the window opens on 1 January ("2018", the national corpus), the
 *  month otherwise ("2024-08", the first corpus season both clubs played —
 *  which the backend states per pairing, so it is read, never assumed). */
const windowSince = (h: HeadToHead) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(h.window?.from ?? "");
  if (!m) return null;
  return m[2] === "01" && m[3] === "01" ? m[1] : `${m[1]}-${m[2]}`;
};

/** THE HEAD-TO-HEAD, ONE COMPACT ITEM — THE SAME ON A CLUB CARD AND A
 *  NATIONAL ONE (operator, 2026-09-25: the national card's "h2h 0-0-1"
 *  goes on the club card in the same slot, style and component). Signed
 *  from the favourite: won-drew-lost, off the tally the backend derived
 *  from each meeting's two scores, keyed by THIS fixture's home and away.
 *
 *  WHEN IT IS DRAWN. With at least one meeting, always. With none, only
 *  where the source searched a NAMED WINDOW of our own corpus: that answer
 *  is a measurement ("none since 2018") and the hover quotes the backend's
 *  `reason` verbatim — which is written never to say "never met". A
 *  provider that lists no meeting, or a row with no block, draws nothing,
 *  as the national card always has. The hover names the source and its
 *  window either way. */
export function H2hStat({ h2h, row }: {
  h2h: HeadToHead | null | undefined;
  row: { favourite: string; fav_side?: string | null };
}) {
  if (!h2h) return null;
  const { fav, opp } = favSides(row);
  const t = h2h.tally;
  const met = t ? t.home + t.draw + t.away : 0;
  const from = h2hSourceWords(h2h);
  if (met === 0) {
    if (!h2h.window || !t) return null;
    const since = windowSince(h2h);
    return (
      <span data-testid="h2h" data-h2h-source={h2h.source ?? undefined}
        data-h2h-met="0" className="text-ink-low"
        title={`${since ? `none since ${since}. ` : ""}${h2h.reason || `no previous meeting in ${from}`}`}>
        h2h <span className="text-ink-mid">none</span>
      </span>
    );
  }
  const w = t![fav], l = t![opp];
  return (
    <span data-testid="h2h" data-h2h-source={h2h.source ?? undefined}
      data-h2h-met={met} className="text-ink-low"
      title={`previous meetings in ${from}: ${row.favourite} won ${w}, drew ${t!.draw}, lost ${l}`}>
      h2h <span className="text-ink-mid">{w}-{t!.draw}-{l}</span>
    </span>
  );
}

/** THE STATS LINE'S NATIONAL SLOTS — the points gap and games from the
 *  derived group table, and the head-to-head when ESPN has a record. Each is drawn only when it exists; a stat that cannot exist for
 *  a national team is never drawn as "n/a". */
function NationalStats({ row, col }: {
  row: BoardRow; col: NationalColumn | null;
}) {
  /* THE LEAGUE CARD'S LINE, SLOT FOR SLOT (AGENTS.md §8.3, Son
     2026-10-13): ppg · rank · gp · h2h, read off the derived group table
     — points per game, position and games — and "—" where the table
     cannot say (nobody has played, or the group has no table). */
  const n = row.national!;
  const { fav, opp } = favSides(row);
  const table = n.group ? col?.standings[n.group] : undefined;
  const rec = (s: NatSide) =>
    table?.find((r) => r.espn_id === n.teams?.[s]?.espn_id);
  const fr = rec(fav), or = rec(opp);
  const played = fr && or && fr.gp > 0 && or.gp > 0;
  const ppg = played ? fr!.pts / fr!.gp - or!.pts / or!.gp : null;
  const pos = (r?: { position?: number | null; espn_id: string }) =>
    r ? (r.position ?? ((table?.findIndex((x) => x.espn_id === r.espn_id) ?? -1) + 1)) || null : null;
  const fp = pos(fr), op = pos(or);
  const rankGap = played && fp && op ? op - fp : null;
  const src = `the group table derived from played results${col?.standingsNote ? `. ${col.standingsNote}` : ""}`;
  return (
    <StatSlots
      ppg={ppg} ppgTitle={played
        ? `group points per game — ${row.favourite} ${fr!.pts} in ${fr!.gp}, ${row.opponent} ${or!.pts} in ${or!.gp} — from ${src}`
        : "no group game played yet, so there is no points-per-game to compare"}
      rank={rankGap} rankTitle={rankGap != null
        ? `group positions — ${row.favourite} ${fp}, ${row.opponent} ${op}`
        : "no group position to compare yet"}
      gp={fr && or ? `${fr.gp}/${or.gp}` : null}
      h2h={<H2hStat h2h={row.h2h ?? n.head_to_head} row={row} />} />
  );
}

/** THE STATS LINE'S FOUR SLOTS AFTER THE RANKS PAIR — one component for
 *  every card (AGENTS.md §8.3): `ppg · rank · gp · h2h`, each always
 *  present, "—" where it cannot be computed for this tie and the reason
 *  (or the two per-side values) on hover. */
function StatSlots({ ppg, ppgTitle, rank, rankTitle, gp, gpTitle, h2h }: {
  ppg: number | null; ppgTitle?: string;
  rank: number | null; rankTitle?: string;
  gp: string | null; gpTitle?: string;
  h2h: ReactNode;
}) {
  return (
    <>
      <span data-testid="stat-ppg" className="text-ink-low" title={ppgTitle}>
        ppg <span className="text-ink-mid">{ppg == null ? "—" : dec(ppg)}</span>
      </span>
      <span data-testid="stat-rank" className="text-ink-low" title={rankTitle}>
        rank <span className="text-ink-mid">{rank == null ? "—" : sign(rank)}</span>
      </span>
      <span data-testid="stat-gp" className="text-ink-faint" title={gpTitle}>
        gp {gp ?? "—"}
      </span>
      {h2h ?? <span data-testid="h2h" data-h2h-met="none" className="text-ink-low"
        title="no head-to-head record for this pairing">h2h <span className="text-ink-mid">—</span></span>}
    </>
  );
}

/** THE MODEL/MARKET BLOCK, OR AN EMPTY ONE IN ITS EXACT SHAPE for a
 *  board built before the block existed — so the card always draws the
 *  same table and the same footer chip (AGENTS.md §8.5–6). */
function mmOrEmpty(row: { model_vs_market?: ModelVsMarket | null;
  kalshi?: KalshiQuote | null }): ModelVsMarket {
  return mmOf(row) ?? {
    verdict: "no_model", model: null, market: null, model_meta: null,
    market_meta: null, model_why: null, book_flag: null,
    /* the price states a board before the block could still tell apart */
    market_why: !("kalshi" in row) ? "no_market_read"
      : !row.kalshi ? "no_kalshi_event"
      : row.kalshi.ask_c == null ? "listed_no_quote" : null,
    codes: { h: null, a: null }, top: { model: [], market: [] },
  } as unknown as ModelVsMarket;
}

/** One match card. `rank` is the row's position under the column's
 *  CURRENT sort — the badge follows the reader's chosen order, it does
 *  not fossilise the default one. */
/** Does this row's season basis DEPART from its column's?
 *
 *  THE BASIS IS A LEAGUE FACT AND THE HEADER ALREADY STATES IT. Every
 *  club in a league is rated on the same table, so `this szn · min 22
 *  GP` (or `prior szn`) is true of the column, and a chip repeating it
 *  on all 29 cards says one sentence 29 times — which reads as though it
 *  varied between them, and buries the rows where it actually does.
 *
 *  It varies in exactly three ways, and each is a real fact about THIS
 *  fixture rather than its league:
 *    - a side with no prior-season row is rated on this season alone and
 *      reported at 100%, so the blend is not the column's blend;
 *    - a frozen-weight control row is not weighted by games played at
 *      all;
 *    - this season ALONE concludes something materially different from
 *      the blend the board ranks on (or flips its sign) — the one case
 *      where the reader needs to know which cut they are reading.
 *  A row whose `src` differs from its column's is the fourth: a cup tie
 *  folded into a league column can be rated on a different basis than
 *  the column it is drawn in.
 *
 *  NOTHING DRAWS ANY OF IT — WITH ONE EXCEPTION. The operator called it
 *  twice, after seeing both renderings on the real board: no season chip
 *  on a row, at all — the reasoning sits at the chip's old site in
 *  RowCard. The derivation outlives the ink: the reason is returned and
 *  carried as `data-season-departure`, so a guard reads it and an
 *  ordinary row carries no such attribute.
 *  The exception (Son, 2026-10-19) is not this function's: when this
 *  season alone REVERSES the order — `seasonDisagreement(...).flips`,
 *  the two cuts naming different clubs as the better side — RowRead
 *  draws one quiet `season-flip` chip under the anchor. A difference of
 *  degree, and every other departure above, stays data only. */
export function seasonDeparture(
  row: BoardRow, colSrc?: string | null,
  alt?: { blended: number; current: number; delta: number } | null,
): string | null {
  const w = row.weights;
  if (!w) {
    return row.src && colSrc && row.src !== colSrc
      ? `rated on ${row.src === "prior" ? "last" : "this"} season, unlike this column`
      : null;
  }
  if (alt) return "this season alone concludes differently — see the title";
  if (w.constant != null) return "frozen-weight control, not weighted by games played";
  if (w.basis.home === "current_only" || w.basis.away === "current_only")
    return "a side has no prior-season row and is rated on this season alone";
  return null;
}

/** THE WAY IN, OR A CARD THAT SAYS THERE IS NONE (audit F2, 2026-09-25).
 *  `rowHref` answers only with a page the build found; where it finds
 *  none — a league with no match hub, every national competition — the
 *  same block is drawn as plain content with the reason on hover, rather
 *  than as a link into the site's 404. Same classes either way, less the
 *  hover ink a thing you cannot click must not wear. */
export function CardLink({ row, className, children }: {
  row: { league: string; event_id: string; favourite?: string; opponent?: string };
  className: string; children: ReactNode;
}) {
  const href = rowHref(row);
  if (!href) {
    return (
      <div data-testid="card-unlinked" title={rowNoHrefWhy(row)} className={className}>
        {children}
      </div>
    );
  }
  return (
    /* THE CONTENT NAMES THE LINK (audit W10-A11Y-01). An aria-label here
       REPLACED everything inside it, so a screen reader heard "open X
       versus Y" and never the two form strips or the headline figure and
       its key — the number the board ranks on. Now the name is computed
       from the content: a hidden "open" first, the names, a hidden
       "versus" on the opponent's line (the drawn "vs" is aria-hidden so it
       is not read twice), each strip's own label, then the figure and its
       key. Hidden spans are `sr-only`: out of flow, so nothing moves. */
    <Link href={href}
      className={`${className} hover:text-accent`}>
      <span className="sr-only">open </span>
      {children}
    </Link>
  );
}

/** THE BOARD'S READ OF ONE FIXTURE — the matchup line and its anchor,
 *  the rank dumbbell, Stage 1 and Stage 2 — LIFTED OUT OF RowCard
 *  VERBATIM so a second surface can render THE SAME READ rather than a
 *  hand-copied lookalike.
 *
 *  WHY IT EXISTS. The live card's flip shows the prematch read on its
 *  back, and the first draft of that hand-rewrote this block in its own
 *  CSS. The operator rejected exactly that: two layouts for one read is
 *  how two surfaces begin disagreeing about one fixture, and the second
 *  one drifts silently because nothing renders them side by side.
 *
 *  NOTHING WAS RESTYLED IN THE MOVE. Every element, class, attribute and
 *  prop below is what RowCard held, in RowCard's order; the three values
 *  it derives (`badge`, `anchor`, `alt`) are the same pure calls off the
 *  same `row` and `modeId`. A component boundary adds no DOM, so
 *  RowCard's output is unchanged — which e2e/picker.spec.ts and
 *  e2e/picker-blend-cup.spec.ts prove, unedited, on every run. */
export function RowRead({ row, modeId, clubCount, dense = false, hoisted,
                         field, partial, floorNote, context = [] }: {
  row: BoardRow; modeId: SortModeId; clubCount: number;
  /** FACTS THAT USED TO BE CHIPS ON THE CARD'S FACE — the competition of
   *  a folded tie, the two tables a cross-league tie is rated on, a
   *  national group, the named XIs, the venue rule. The face is the
   *  league card's (AGENTS.md §8.1), so they ride the `(#)`/`(i)` panel. */
  context?: readonly string[];
  /** WHERE THESE TWO CLUBS STAND IN THE COMPETITION'S OWN FIELD, when
   *  one has been measured — see pickerApi.RowField and fieldApi.fieldFor.
   *  It is a DATA substitution and adds one mark: the ranks pair, the
   *  dumbbell's axis, the tier trio and the shape chip read the field
   *  instead of two domestic tables, and an `i` beside the trio opens
   *  the field's three rank pairs. Absent everywhere else, and the read
   *  below is then what it has always been. */
  field?: RowField | null;
  /** THE SAME STANDING WHERE THE FIELD IS MEASURED ON FEWER AXES — see
   *  pickerApi.RowFieldPartial and fieldApi.partialFieldFor. A separate
   *  prop because it is a separate key: the axes it carries are drawn
   *  exactly as `field`'s are and the axes it does not carry are drawn
   *  nowhere, which is a distinction one merged value could not keep. */
  partial?: RowFieldPartial | null;
  /** WHAT A BELOW-FLOOR DAGGER IN THIS READ SAYS — the response's own
   *  sentence, resolved once per card beside `field` above and by the
   *  SAME precedence (fieldApi.floorNoteFor), so the note and the
   *  numbers it qualifies always come from one producer.
   *
   *  It travels beside the block rather than inside it because it is
   *  one constant for every refused club on every axis: the payload
   *  says it once per response, and a copy per side would be six inside
   *  one Champions League block — frozen onto the backend's volume by
   *  `capture_rows` on every production GET. See pickerApi.FieldSide. */
  floorNote?: string | null;
  /** what this row's COLUMN header already states — see columnNotes. A
   *  note whose text the header carries is not drawn again down here.
   *  Absent off the board (LiveCard), where there is no header. */
  hoisted?: ColumnNoteSet;
  /** THIS CARD IS IN A NARROW TRACK — see DENSE_GRID below.
   *
   *  A dense board lays up to four matches across the width one column
   *  used to have, so from `md` up the card is ~200px wide instead of the
   *  ~330px every element here was drawn against. Everything this flag
   *  switches is a REFLOW, never a cut: the anchor drops under the
   *  matchup instead of competing with it for the same line, club names
   *  WRAP instead of truncating to three letters, the form strip drops
   *  under the name it belongs to rather than shortening it, and the
   *  inter-item gaps tighten. Nothing is removed and no type shrinks — a
   *  narrow card says everything a wide one says, taller.
   *
   *  THE ANCHOR IS ONE OF THEM AGAIN (2026-09-11). #48 took it out of
   *  the reflow by moving the figure to the card's corner at every
   *  width; the operator asked for the earlier card back, so the figure
   *  is beside the names in a wide track and stacked under them from
   *  `md` up in a narrow one, which is how the names keep their width
   *  here without any cap on the figure's column.
   *
   *  DEFAULT FALSE, AND THAT MATTERS. The multi-league board and the live
   *  card's flip (components/LiveCard.tsx) both render this component
   *  without the flag, so their output is what it was. */
  dense?: boolean;
}) {
  const badge = homeBadge(row);
  const anchor = anchorFor(row, modeId);
  const nat = useContext(NationalCtx);
  const natSides = row.national ? favSides(row) : null;
  const alt = seasonDisagreement(row);
  /* one sentence for the anchor's hover and the flip chip's, so the
     two can never give different accounts of one counterfactual */
  const altTitle = alt
    ? `ON THIS SEASON ALONE the GD/g gap is ${dec(alt.current)}, not ${dec(alt.blended)} — the board ranks on the blend, and this says what the other cut would have concluded`
    : undefined;
  const ranks = rankPair(row, field ?? partial, clubCount);
  /* THE VENUE RULE'S DISAGREEMENT, ON THE BADGE THAT IS ABOUT THE VENUE
     (2026-09-08). The backend has carried `venue_favourite` on every
     rated row since 2026-09-03 so the disagreement is countable before
     anyone acts on it; the frontend did not declare it, so it was
     invisible everywhere and countable nowhere.
     IT GETS NO INK OF ITS OWN, and that is the decision rather than an
     omission: on the live board a quarter of the rows disagree, a chip
     on a quarter of the cards would read as a second favourite, and
     this rule is OFF — nothing on this row moved. So it rides the H/A/N
     badge's own sentence, which is already the card's statement about
     who is at home, and `data-venue-disagrees` on the card carries it
     for a guard. The case that DOES change the row — the policy on, the
     favourite named by the venue — is drawn, in RowCard. */
  const vd = venueDisagreement(row);
  const badgeTitle = badge && vd
    ? `${badge.title}. A venue-aware rule the board does NOT act on would `
      + `name ${vd.favourite} here instead: the gap between these two is `
      + `${vd.gdg_gap_abs.toFixed(2)} GD/g, under its ${vd.threshold.toFixed(2)} `
      + `bar. It is annotation, it is switched off, and nothing on this `
      + `card is signed to it.`
    : badge?.title;
  return (
    <>
      {/* The fixture line is the way IN. A board of ranked matches you
          cannot open is a list of names — every dashboard already links
          this same id space. Wraps only the matchup, so the Stage-1/2
          numbers below stay plain text. */}
      {/* THE MATCHUP + THE ANCHOR, BESIDE EACH OTHER (restored
          2026-09-11). Two team lines with the ● / ○ pips that also mark
          the dumbbell's ends — the mapping teaches itself — and the
          active sort metric as a 20px right-anchored number beside them,
          so the column scans as a ranked ladder without reading a word.
          The whole block is the link in.
          #48 HOISTED THE FIGURE OUT OF HERE, into a column of its own
          level with the chip row, and the operator asked for this card
          back: "this was so good and then recent fix ruin it"; "the date
          is the most top right, then GD/g go under it". So the chip row
          is a full-width row above this again — the kickoff at its right
          end is the card's topmost, rightmost element — and the anchor is
          UNDER that date rather than outboard of it. Both are flush with
          the card's content edge, which is what makes them read as one
          right-hand column instead of two competing corners.
          NO WIDTH CAP IS NEEDED HERE, and that is why the cap went with
          the corner rather than being kept for safety. #48's 76px bought
          room for a block standing beside the chip row AND the names at
          once; beside the names alone the figure is one 20px line with
          its key under it, sized at max-content by `flex-none` — the
          width this card was drawn against, and the width the dense
          branch below stacks away entirely. */}
      <CardLink row={row}
        className={`mt-2.5 flex items-start gap-3 rounded-md outline-none transition-colors focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-bs${
          // THE ANCHOR STOPS COMPETING WITH THE NAMES FOR ONE LINE. Side
          // by side in a ~200px track the figure takes ~60px of it and
          // "Manchester City" is left with room for "Man…". Stacked, the
          // names get the whole width and the figure keeps its 20px.
          dense ? " md:flex-col md:items-stretch md:gap-1" : ""}`}>
        <span className="min-w-0 flex-1">
          {/* THE FORM STRIP DROPS TO ITS OWN LINE BEFORE THE NAME BREAKS.
              A cup strip is 5 cells plus the word "cup" — ~70px of a
              ~170px track — and beside a name it left "Manchester City"
              with room for "Manchest". Flex line-breaking measures each
              item at its max-content, so the strip wraps below exactly
              when the whole name will not sit next to it, and the name
              then gets the line to itself. `ml-auto` keeps it at the
              right edge on whichever line it lands on.
              THE PIP AND THE NAME ARE TWO ITEMS AGAIN (2026-09-11). #48
              grouped them because the corner left `Manchester City` too
              little room to sit beside an 8px dot, and the line breaker
              orphaned the dot onto a line of its own at 820 and 1024.
              That was the corner's doing: the wrap only runs from `md`
              up, where the anchor is stacked ABOVE the names and the row
              has the whole card. Measured at 390 / 820 / 1024 / 1280 /
              1440 in both tracks — the pip and the name share a line at
              every one. */}
          <span className={`flex min-w-0 items-center gap-2${
            dense ? " md:flex-wrap" : ""}`}>
            <span aria-hidden
              className="h-2 w-2 flex-none rounded-full [background:var(--lg)]" />
            <span
              className={`text-[15.5px] font-semibold text-ink-hi [font-family:var(--font-archivo)] [font-stretch:95%] ${
                // A CLUB NAME WRAPS RATHER THAN TRUNCATING IN A NARROW
                // TRACK. `truncate` is the right answer at 330px, where
                // it fires on the two longest names in Europe; at 200px
                // it fires on most of them, and a board of "Bayer Le…"
                // is a board you cannot read. `anywhere` rather than
                // `break-word` so the span's min-content contribution is
                // zero and a long name can never push the row wider than
                // its track.
                dense ? "min-w-0 [overflow-wrap:anywhere]" : "truncate"}`}
              title={`${row.favourite} v ${row.opponent}`}>
              {row.favourite}
            </span>
            {badge && (
              <span data-testid="home-badge" data-venue={row.venue_class?.class}
                className={`flex-none rounded border px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-[0.14em] ${
                  badge.text === "N"
                    ? "border-warn/40 text-warn" : "border-line text-ink-low"}`}
                title={badgeTitle}>
                {badge.text}
              </span>
            )}
            <FormStrip form={row.form?.fav} name={row.favourite}
              scope={row.form?.scope} cupScope={row.form?.scope_is_cup}
              friendly={friendlyMarks(row.national, natSides?.fav)}
              className="ml-auto pl-2" />
          </span>
          <span className={`mt-0.5 flex min-w-0 items-center gap-2${
            dense ? " md:flex-wrap" : ""}`}>
            <span aria-hidden
              className="h-[7px] w-[7px] flex-none rounded-full border border-ink-low bg-bs" />
            <span className="sr-only">versus </span>
            <span className={`text-[12.5px] text-ink-low [font-family:var(--font-archivo)] [font-stretch:96%] ${
              dense ? "min-w-0 [overflow-wrap:anywhere]" : "truncate"}`}>
              <span aria-hidden className="text-ink-faint">vs </span>{row.opponent}
            </span>
            <FormStrip form={row.form?.opp} name={row.opponent}
              scope={row.form?.scope} cupScope={row.form?.scope_is_cup}
              friendly={friendlyMarks(row.national, natSides?.opp)}
              className="ml-auto pl-2" />
          </span>
        </span>
        {/* THE ANCHOR, UNDER THE DATE. `text-right` on a `flex-none`
            column is the whole placement: the figure and its key share
            the matchup row's right edge, which is the card's content
            edge, which is where the chip row above has already put the
            kickoff. `data-testid` is a handle for the guards in
            e2e/picker-ucl-column.spec.ts, not a style. */}
        <span data-testid="anchor-block"
          className={`flex-none text-right${
          // Stacked (dense, md+) the figure and its key sit on ONE line
          // at the matchup's right edge, rather than costing two. The
          // key is still directly beside the number it names.
          dense ? " md:flex md:items-baseline md:justify-end md:gap-2" : ""}`}>
          {/* THE COUNTERFACTUAL, CARRIED WITHOUT INK (2026-09-07). It used
              to ride on the season chip; when the chip went it moved to
              the figure it contradicts, as a warn-coloured asterisk. The
              operator has now called the asterisk too, and the reasoning
              for removing it is the same reasoning that removed the chip:
              a mark on the number reads as a QUALIFIER on the number, and
              this is not one — the board ranks on the blend and the blend
              is what the figure says. So the ink goes and the fact stays.
              It is an ATTRIBUTE on the anchor, which keeps three things:
              the hover sentence for a reader who wants it, a handle for
              the guard below, and an ordinary row that carries no such
              attribute at all rather than one asserting agreement. */}
          <span data-testid="row-anchor" data-anchor={anchor.id}
            {...(alt ? {
              "data-season-alt": dec(alt.current),
              "data-season-blend": dec(alt.blended),
              title: altTitle,
            } : {})}
            className={`block font-mono text-[20px] font-semibold leading-none tabular-nums ${
              anchor.v === WITHHELD ? "font-normal text-ink-faint"
                : anchor.dim ? "text-ink-faint" : "text-ink-hi"}`}
            {...(anchor.dim ? { "data-close": "1" } : {})}
            /* NO TYPED RATES (audit F9, 2026-09-25): the hit rates this
               threshold was cut on are in the bake-off's archive, not in
               the payload, so the hover says what the ink means and where
               the measurement lives rather than restating its numbers */
            {...(anchor.dim && !alt ? { title: `a close call: an Elo gap under ${CLOSE_ELO}, where the named favourite has not been a clear one in held-out national matches (research_archive/national_headline_bakeoff_2026-09-25)` } : {})}>
            {anchor.v}
          </span>
          {/* THE KEY, AND WHERE A SECOND LINE COMES FROM. Most anchors
              name themselves in three words. `own_gdg` cannot: it is a
              difference of two numbers measured on two different scales,
              and a label reading "GD/g" would be the name of the gap the
              backend REFUSES. So it says what the two numbers are and
              what was done to them, on two lines, with the backend's own
              basis sentence on hover. */}
          <span data-testid="anchor-key"
            title={anchor.k2 && anchor.basis ? `${anchor.k2} — ${anchor.basis}`
              : anchor.k2 || anchor.basis || undefined}
            className={`mt-1 block font-mono text-[8.5px] uppercase leading-[1.35] tracking-[0.12em] text-ink-low${
              dense ? " md:mt-0" : ""}`}>
            {anchor.k}
          </span>
        </span>
      </CardLink>

      {/* THIS SEASON ALONE REVERSES THE ORDER (Son, 2026-10-19). The
          counterfactual is otherwise carried without ink (see the anchor
          above and seasonDeparture): a mark on the figure reads as a
          qualifier on the figure, and a difference of DEGREE is not one.
          A sign flip is a different kind of fact — the blend and this
          season name different clubs as the better side — so that one
          case, and only that one, is drawn: a quiet chip in the THIN/WIDE
          reason-chip style, under the anchor's right edge, OUTSIDE the
          link, with the anchor's own sentence on hover. A row without a
          flip draws nothing here, so the card's slot list is unchanged
          for every ordinary row (e2e/one-match-card.spec.ts). */}
      {alt?.flips && (
        <div className="mt-1 flex justify-end">
          <span data-testid="season-flip"
            data-season-alt={dec(alt.current)}
            data-season-blend={dec(alt.blended)}
            title={altTitle}
            className="whitespace-nowrap rounded border border-line-strong px-[5px] py-[2px] font-mono text-[8.5px] uppercase tracking-[0.14em] text-ink-low">
            this season: reversed
          </span>
        </div>
      )}

      <RankDumbbell ranks={ranks} />

      {/* Stage 1 — the ranking inputs, favourite-signed. The metric the
          anchor already shows is not repeated down here; the ranks pair
          names what the dumbbell draws. */}
      {/* ONE LINE (Son, 2026-10-07). "#27 v #29 · ppg +0.17 · rank +2 ·
          gp 27/27 · h2h 3-2-0" is ~42 characters at 10.5px, and with four
          16px gaps it overran a ~320px card and dropped h2h onto a line
          of its own. So the five items SHARE the line — `justify-between`
          spreads whatever room is left over the gaps.

          MEASURED, NOT ASSUMED: Geist Mono at 10.5px is 6.3px a
          character, so "… h2h 10-5-3" (44 characters) is 277px of ink —
          past a 298px card with any gap at all. At 10px (6.0px) and a 6px
          minimum gap it is 288px, which fits the board's column at 1440
          and the ~320px card Son measured. `flex-wrap` stays only as the
          last resort — a genuinely long fallback ("gp 12 home · away not
          counted"), or a column narrower than ~290px (1280px windows) —
          so nothing is ever clipped. e2e/card-stats-one-line.spec.ts. */}
      <div data-testid="stats-row"
        className="mt-2.5 flex flex-wrap items-baseline justify-between gap-x-1.5 gap-y-1 font-mono text-[10px] tabular-nums">
        {/* THE RANKS PAIR, ON WHICHEVER LADDER IS REAL (operator,
            2026-09-09). "#7 v #33 = rank of 36." On a league column
            these are the two clubs' places in that league, which is one
            ladder and a true comparison. On a cross-league tie they
            were two places in two DIFFERENT tables — "AS Roma #2 v
            Fenerbahce #2", which reads as a level match and is not a
            comparison at all — so where the competition has a field of
            its own, that field's ladder is the one both clubs really
            stand on and its ranks are the ones drawn. Same element,
            same ink, same slot; only the ladder changed, and the title
            names which one it is. */}
        <span data-testid="rank-pair"
          data-basis={ranks.basis} data-of={ranks.n ?? undefined}
          title={ranks.title} className="text-ink-faint">
          #{ranks.fav} v #{ranks.opp}
        </span>
        {row.national
          ? <NationalStats row={row} col={nat.col} />
          : <StatSlots
              ppg={row.ppg_gap}
              ppgTitle={row.ppg_gap == null
                ? `withheld: the two clubs are rated on different tables${perSide(row.rates?.ppg, row)}`
                : undefined}
              rank={row.rank_gap}
              rankTitle={row.rank_gap == null
                ? `withheld: positions in two different tables — ${row.favourite} #${row.ranks.fav}, ${row.opponent} #${row.ranks.opp} in their own`
                : undefined}
              gp={row.gp_current.home != null && row.gp_current.away != null
                ? `${row.gp_current.home}/${row.gp_current.away}`
                : row.gp_current.home != null ? `${row.gp_current.home}/—`
                : row.gp_current.away != null ? `—/${row.gp_current.away}` : null}
              gpTitle={row.gp_current.home == null && row.gp_current.away == null
                ? "games not counted"
                : row.gp_current.away == null ? "away not counted"
                : row.gp_current.home == null ? "home not counted" : undefined}
              h2h={<H2hStat h2h={row.h2h} row={row} />} />}
      </div>

      {/* Stage 2 — the three tier gaps, each drawn on its own. Shared
          with the finished tail (components/PickerRead.tsx), so a read
          below the divider is THE SAME READ as one above it. */}
      <div className="mt-3">
        <TierGaps read={row} dense={dense} field={field} partial={partial}
          values={false} marks={false} context={context}
          ranksOnly={fieldRanksBlock(row.field_rank)}
          side={row.national ? "team" : "club"}
          quietFloor={row.national ? nat.quietFloor : []}
          floorNote={floorNote} />
      </div>

      {/* A WITHHELD GAP SAYS WHY, in the backend's own words — HERE only
          when the column header is not already saying it (see
          columnNotes). On a UCL matchday every card carried the same
          ~90-word paragraph, which on a six-abreast board was most of
          the ink on the page; the column now says it once and this
          renders nothing. The `n/a` values above are untouched — what
          moved is the EXPLANATION, never the refusal.
          Off the board — LiveCard's prematch flip renders this component
          with no `hoisted` at all — there is no column header to hoist
          to, so the note stays exactly where it was. */}
      {row.gap_note && row.gap_note !== hoisted?.gap
        && <GapNote note={row.gap_note} />}
    </>
  );
}

function RowCard({ row, rank, modeId, clubCount, colSrc, dense = false,
                  hoisted, field, boardFloorNote, asOf = null }: {
  row: BoardRow; rank: number; modeId: SortModeId; clubCount: number;
  /** THE COLUMN'S RATINGS "AS OF" (lib/ratingsAsOf): the last finished
   *  match the OVR/ATK/DEF behind this card include, live or frozen. One
   *  per column, said in the (#) panel's context — never on the face
   *  (AGENTS.md §8.4). */
  asOf?: RatingsAsOf | null;
  colSrc?: string | null;
  /** in a narrow dense-grid track — see RowRead's own `dense` note */
  dense?: boolean;
  /** the notes this column's header already states — see columnNotes */
  hoisted?: ColumnNoteSet;
  /** THE COLUMN'S CROSS-LEAGUE FIELD — one read for the whole column.
   *  The card does not draw it as a block of its own: it substitutes
   *  the DATA behind marks the card already has (see fieldFor and
   *  PickerRead.TierGaps). */
  field?: FieldRead;
  /** THE BOARD'S OWN SENTENCE for a club the placeability floor
   *  refused — `Board.field_floor_note`, said once per response and
   *  handed down rather than copied onto every side (see
   *  fieldApi.floorNoteFor and pickerApi.FieldSide). */
  boardFloorNote?: string | null;
}) {
  const cross = row.cross_league === true;
  /* THIS FIXTURE'S PLACE IN THAT FIELD, DERIVED ONCE PER CARD. Null for
     every league column, for a competition nobody has measured, for a
     read that failed, and for a fixture with a club the field does not
     hold — and in every one of those the card draws its league read
     whole, exactly as it did before this key existed. */
  const fld = fieldFor(row, field?.error ? null : field?.data);
  /* THE SAME STANDING WHERE THE FIELD MEASURES FEWER AXES — its own
     row key, kept its own thing (backend #141, 2026-09-15). The MLS +
     Liga MX field is measured on Elo alone, so the Campeones Cup and
     Leagues Cup fixtures that ride in the MLS and Liga MX columns
     carry `field_partial` and never `field`. Null for every card that
     has a whole field and for every card that has none. */
  const partial = partialFieldFor(row, fld);
  /* WHAT THE CARD IS ACTUALLY DRAWING FROM, for the two attributes
     below and for nothing else: they say WHICH LADDER, and a card
     reading one axis of a field is still reading that field. Which of
     the two keys it came off is `data-field-axes`'s job — three axes
     is a whole field, fewer is a partial one — so the guard reads the
     axis list rather than inferring it from a competition name. */
  const blk: FieldBlockLike | null = fld ?? partial;
  /* WHAT THIS CARD'S DAGGER SAYS, FROM THE SAME PRODUCER ITS NUMBERS
     CAME FROM. Resolved beside `fld` and in the same precedence, which
     is the point: a card reading the board's block must not take its
     sentence from a ratings payload that happens to have loaded next to
     it. Null when neither producer sent one, and the mark then renders
     exactly as it did before the key existed. */
  const floorNote = floorNoteFor(
    row, boardFloorNote, field?.error ? null : field?.data);
  const alt = seasonDisagreement(row);
  const departure = seasonDeparture(row, colSrc, alt);
  /* WHICH RULE NAMED THE FAVOURITE THIS CARD IS SIGNED FROM. "rank" on
     every row the board serves today, and the card says nothing — that
     is the board's own rule and repeating it 108 times would be noise.
     "venue" means the policy is ON and this row's favourite is a side
     the table rates LOWER, which makes every signed number below —
     the three gaps, the tier pairs, the shape — read from that side.
     A card whose numbers all changed sign without a word for it would
     contradict itself, so THAT case is drawn.
     The disagreement while the policy is off is a different fact and
     stays as data (see `venueDisagreement` and the badge's sentence):
     nothing on this row moved, so nothing on it should say otherwise. */
  const vd = venueDisagreement(row);
  const flipped = row.fav_source === "venue";
  const context: string[] = [
    ...(row.column && row.column !== row.league
      ? [`${leagueLabel(row.league)} fixture, shown in the ${leagueLabel(row.column)} column because both clubs are rated on that table`] : []),
    ...(cross && row.rated_in
      ? [`rated on ${leagueLabel(row.rated_in.home)} v ${leagueLabel(row.rated_in.away)} — each club on its own domestic table`] : []),
    ...(row.national?.group ? [`group · ${row.national.group}`] : []),
    ...(row.national?.lineups?.announced ? ["both starting XIs are named"] : []),
    ...((blk || row.field_rank) && asOfLabel(asOf)
      ? [`ratings ${asOfLabel(asOf)} · ${asOf?.source === "live" ? "rebuilt live after finished matches" : asOf?.source === "mixed" ? "partly rebuilt live" : "frozen measurement"}`] : []),
    ...(flipped ? [`fav · venue rule — the venue-aware rule named the favourite on this card, not the league table: ${row.favourite} is at home and the table gap between these two is under that rule's bar. Every signed figure is read from ${row.favourite}'s side, so a negative gap here means the favourite is the lower-rated club. The rule is annotation the board has been switched to act on; it is not a measured edge.`] : []),
  ];
  return (
    <article
      data-testid="picker-row"
      data-shape={row.shape}
      data-league={row.league}
      data-column={row.column ?? row.league}
      data-event={row.event_id}
      data-cross-league={cross ? "true" : "false"}
      data-season-departure={departure ?? undefined}
      data-fav-source={row.fav_source ?? undefined}
      data-venue-disagrees={vd ? vd.favourite : undefined}
      /* WHICH LADDER THIS CARD'S RANKS AND TIERS ARE READ ON. A guard
         reads it, and a card with no field carries no such attribute at
         all rather than one asserting a league basis it shares with
         every other card on the board. */
      data-field={blk ? (blk.competition ?? "field") : undefined}
      data-field-size={blk ? blk.size : undefined}
      /* THE AXES THIS CARD'S FIELD ACTUALLY HOLDS. Absent with no
         field; `ovr,atk,def` on a whole one; fewer where nobody has
         measured the rest, which is the fact that decides how many
         tier cells the card draws at all. */
      data-field-axes={blk ? axesPresent(blk).join(",") : undefined}
      className={`rounded-xl border transition-colors bg-gradient-to-b from-elev2/60 to-elev/40 ${
        dense ? "p-4 md:p-3" : "p-4"} ${
        rank === 1
          ? "border-accent/35 hover:border-accent/60"
          : "border-line hover:border-line-strong"}`}
    >
      {/* THE CHIP ROW, FULL WIDTH, ABOVE THE READ (restored
          2026-09-11). The kickoff is its last item and `ml-auto`
          puts it at the row's right end, so the date is the card's
          topmost and rightmost ink — "the date is the most top
          right, then GD/g go under it", the operator. #48 passed
          this row DOWN into RowRead as a `header` prop so the anchor
          could take a second column beside it; that put the figure
          OUTBOARD of the date, which is the arrangement he rejected.
          The prop is gone with it, so RowRead has one shape again and
          LiveCard's prematch flip renders the same read this board
          does. Every chip below is untouched: same elements, same
          classes, same order, same conditions. */}
      <div className={`flex flex-wrap items-baseline gap-y-1 ${
        dense ? "gap-x-3 md:gap-x-2" : "gap-x-3"}`}>
        <span data-testid="row-rank"
          className={`font-mono text-[11px] tabular-nums ${
            rank === 1 ? "text-accent" : "text-ink-faint"}`}>
          {String(rank).padStart(2, "0")}
        </span>
        {/* NO SEASON CHIP ON A ROW, AT ALL. The basis belongs to the
            column header — `this szn · min 22 GP` — and to the fixture
            count beside it; every club in a league is rated on the same
            table, so a chip on a card repeats one sentence down the whole
            column. Drawing it only on the rows that DEPART was worse than
            either alternative: a chip appearing on some cards and not
            others reads as a fact that varies fixture by fixture, which
            is what it looked like on the board and is not what it means.
            The departure is still DERIVED and still carried, as data on
            the row rather than as ink on it (see data-season-departure),
            so nothing about it is lost and a guard can still read it.
            (A sign flip — an order reversal — is drawn, but under the
            anchor in RowRead, not on this row: see `season-flip`.) */}
        {/* THE COMPETITION, when it is not the column. A Leagues Cup tie
            between two Liga MX clubs is drawn in the Liga MX column
            because that table describes it completely — but it is still
            a cup tie, and a card that let the reader assume "Liga MX
            fixture" would be quietly wrong about what the price settles
            on. This badge is the whole reason the fold is safe. */}
        {/* NOTHING ELSE ON THIS ROW (AGENTS.md §8.1, Son 2026-10-13):
            the league card's top row is the index and the kickoff. The
            competition of a folded tie, the two tables of a cross-league
            tie, a national group, the named XIs and the venue rule are
            `context` lines in the `(#)`/`(i)` panel, built below. */}
        <KickoffCell kickoff={row.kickoff} inPlay={rowIsInPlay(row)}
          live={row.live}
          className="ml-auto font-mono text-[11px] tabular-nums text-ink-faint" />
      </div>

      <RowRead row={row} modeId={modeId} clubCount={clubCount}
        dense={dense} hoisted={hoisted} field={fld} partial={partial}
        floorNote={floorNote} context={context} />

      <div className="mt-3 border-t border-line pt-3">
        {/* THE MODEL AND MARKET LINES (Son, 2026-10-07) — the ask line's
            successor; see ModelMarket.tsx. A board built before the block
            draws the old price line rather than nothing. */}
        <ModelMarketLines mm={mmOrEmpty(row)} home={row.home} away={row.away}
          quote={row.kalshi} kickedOff={rowHasKickedOff(row)}
          marketNote={(() => { const ps = mmOf(row) ? null : priceSide(row);
            return ps ? `the quote is ${ps.code} (${ps.name})'s yes` : null; })()} />
        {/* WHAT THAT PRICE ACTUALLY SETTLES ON — the settlement rule of
            a whole competition, so on a cup column it is identical on
            every card and the header carries it instead (columnNotes).
            It survives HERE for the row the header cannot speak for: a
            cup tie FOLDED INTO A LEAGUE COLUMN, where the Liga MX
            header must not claim a regulation-time rule that is true of
            one of its ten cards. That row is exactly the case the
            operator's rule leaves on the card — a fact about THIS
            fixture, not about the column. */}
        {row.reg_time_note && row.reg_time_note !== hoisted?.regTime
          && <RegTimeNote note={row.reg_time_note} />}
        {/* B0c — DECLARING THIS MATCH WATCHED (docs/HOLD-EXIT-DESIGN.md).
            Under the price rather than beside the kickoff, because the
            control needs the card's full width to print the backend's
            own words when a declaration is refused — and a refused
            removal is the record working, not an error. It renders
            whether or not an operator token is present and says which it
            is; with none it opens the panel that asks for one, so it is
            never a silent no-op. Off the board it renders nothing at
            all: there is no provider, so there is no control. */}
        <WatchToggle eventId={row.event_id}
          label={`${row.favourite} v ${row.opponent}`}
          beside={<>
            <VerdictBox mm={mmOrEmpty(row)} kickedOff={rowHasKickedOff(row)}
                ended={rowHasEnded(row)} />
            {/* ASK VAR (C7): the four VAR leagues only, while VAR is on */}
            <AskVarChip league={row.league} eventId={String(row.event_id)}
              label={`${row.favourite} v ${row.opponent}`} ended={rowHasEnded(row)} />
          </>} />
      </div>
    </article>
  );
}

/** THE SENTENCE FOR A BOARD THAT SHIPS NONE — AND NOTHING ELSE.
 *
 *  This was the card's OWN paragraph about which figures are withheld
 *  and why, hung on every refused cell and printed once more in full
 *  underneath. The backend has authored that sentence all along
 *  (`picker/stages.REFUSAL_WITHHELD`, on `refusal.withheld`), so the
 *  copy here was a second voice on one fact — free to drift from the
 *  rule it paraphrased the day either of them moved, which is the
 *  failure `refusal-reason` two blocks down already avoids by quoting.
 *
 *  It stays ONLY as the named fallback for a board built before the
 *  block, and every slot that uses it says which of the two it drew.
 *
 *  AND IT NAMES A PROMOTED CLUB, WHICH `REFUSAL_GENERAL` WAS DELETED FOR
 *  DOING — so why does this one stay? Because of WHEN it can render.
 *  This text is drawn only when the payload carries no `refusal` block
 *  at all, which means a board built before 2026-09-11; `no_shared_scale`
 *  was added on 2026-09-14 and no such board can emit one. Every refusal
 *  this sentence can ever be shown over is a one-club refusal, which is
 *  what it describes. `REFUSAL_GENERAL` had no such guard: it rode every
 *  card unconditionally, including the reason it was false of. */
const REFUSED_RULE =
  "REFUSED, not missing. This figure compares two clubs that are not on "
  + "one scale: the promoted club has no row in the table the other club "
  + "is placed in, so any number here would be a subtraction across two "
  + "different measurements. The board declines it rather than imputing "
  + "a value — and every other number on this card is measured and real.";

/** The word a refused cell prints where its figure would be.
 *
 *  ONE WORD, EVERYWHERE, so a reader learns it once and then recognises
 *  it in the next cell without re-reading. It is never a dash, a zero or
 *  an empty box: those three all read as a rendering failure, and this
 *  is a decision. `data-refused` names WHICH cell it is standing in, so
 *  a guard can assert the set rather than counting anonymous words. */
function Refused({ what, says, className = "" }: {
  what: string;
  /** THE WORDS THAT TRAVEL WITH THE CELL — the payload's
   *  `refusal.withheld` where the board sends one, and this file's
   *  named fallback where it does not. Passed in rather than read here
   *  so one card cannot draw two different accounts of one refusal in
   *  six cells. */
  says: string;
  className?: string;
}) {
  return (
    <span data-testid="refused-cell" data-refused={what} title={says}
      className={`text-ink-faint ${className}`}>
      refused
    </span>
  );
}

/** A MEASURED NUMBER, OR THE WORDS FOR NOT HAVING IT — never "—", never
 *  0.00. `places` of null prints an integer (games played is a count). */
function figure(n: number | null | undefined, places: number | null = 2) {
  if (n == null) return "not stated";
  return places == null ? String(n) : n.toFixed(places);
}

/** A form sequence, however the payload spelt it.
 *
 *  The board's own rows carry form as a string ("WWDLW") and the refusal
 *  contract writes it as a list. Both are the same sequence, so both are
 *  accepted: a serialisation choice must never turn into a club whose
 *  form silently vanished off its card. */
function formText(f: string | string[] | null | undefined): string | null {
  if (f == null) return null;
  const s = Array.isArray(f) ? f.join("") : f;
  return s.length > 0 ? s : null;
}

/** A REFUSED FIXTURE, DRAWN WHERE IT KICKS OFF (operator, 2026-09-07)
 *  AND DRAWN AS A FULL CARD (operator, 2026-09-11).
 *
 *  These were collected into a block at the column's foot, under every
 *  ranked match and above the finished tail — so a fixture kicking off on
 *  Tuesday was drawn below one that finished last week, and a reader
 *  scanning a matchday saw a complete-looking day that was missing a
 *  match. A refusal is not an error and not a leftover: it is a fixture
 *  that will be played at a known time and that this board declined to
 *  RANK. It belongs on its own date. That placement is unchanged.
 *
 *  IT IS THE ROW CARD'S SKELETON NOW, AND STILL MUST NOT PASS FOR A
 *  RANKED ONE. The old note here said the opposite — "no rank number, no
 *  anchor figure, no dumbbell, a dashed border and the warn tone" — on
 *  the reasoning that every cue carrying a ranking must be absent because
 *  there is no ranking. The operator has overridden that: "for refused
 *  promoted team, also give them a normal board but with highlighted
 *  border and a #refused tag. You can use any data we have up to date for
 *  those promoted team." He is right about the cost of the stub. A
 *  four-line box beside a full card read as a fixture the board had
 *  nothing on, when in fact it has this club's whole current season, both
 *  clubs' form, the kickoff, the book, and the exact date the refusal
 *  ends. Absence-by-design rendering as nothing-was-measured is the
 *  defect this entire surface exists to refuse, and the stub was
 *  committing it.
 *
 *  SO WHAT KEEPS IT FROM PASSING FOR A RANKED CARD IS NO LONGER WHAT IS
 *  MISSING — it is what is SAID:
 *
 *    - THE HIGHLIGHTED BORDER. Solid, brighter than any ranked card's,
 *      lit on the ink ladder rather than in gold (the brand, and rank 01)
 *      or the traffic light (a verdict about the match). See
 *      `.card-refused` in styles/globals.css, where the choice is argued
 *      out. It reads as emphasis, which is what it is; the old dashed
 *      warn border read as damage, which the fixture is not.
 *    - THE `#refused` TAG, in the chip row, in words, so the fact
 *      survives a reader who never sees the border — a screenshot at
 *      thumbnail size, high-contrast mode, a colour-blind reader.
 *    - NO RANK NUMBER. The one thing the old note got exactly right and
 *      the one cue this card must never grow: `01` is a POSITION in the
 *      day's ladder, and a refused row is not in the ladder. Its slot
 *      says so in the ladder's own place.
 *    - EVERY COMPARISON CELL REFUSED BY NAME. The anchor and its GD/g
 *      key, the dumbbell, the ranks pair, the rank gap, the shape chip
 *      and the tier trio all print the word `refused` where their figure
 *      would be. A ranked card cannot show that word anywhere; this one
 *      shows it six times, which is what makes the two unmistakable at a
 *      glance even cropped to their middles.
 *
 *  AND WHAT IS FILLED IS FILLED BECAUSE IT WAS MEASURED: kickoff, both
 *  clubs with their pips and the venue label, both form strips, games
 *  played per side, each club's OWN points per game (labelled per side
 *  and never differenced — the difference is the refused act), the
 *  market line, the watch control, and the admission countdown, which is
 *  the one line a ranked card has no use for: this refusal has an end
 *  date, and the card says when.
 *
 *  MISSING IS NEVER ZERO, and the whole contract above is optional, so
 *  every branch here names its own absence: "not stated" for a number
 *  the payload did not carry, a sentence for an admission block that is
 *  not there at all, and a distinction between a Kalshi key that is null
 *  (no event matched) and one that was never sent (the board said
 *  nothing about the market either way). */

/** A REFUSED FIXTURE STILL HAS A MATCH HUB (Son, 2026-10-13: "all matches
 *  should have a match hub"). The board refused to RANK it, not to show it:
 *  the matchup opens the fixture's hub where the build found one
 *  (`rowHref`), exactly as a ranked card's does. Nothing on the face moves —
 *  the block keeps its classes; only the names become the way in. With no
 *  hub page (or no event id) it stays plain content, as before. */
function RefusalMatchup({ r, children }: {
  r: { league: string; event_id?: string | null; home?: string; away?: string };
  children: ReactNode;
}) {
  const href = r.event_id ? rowHref({ league: r.league, event_id: r.event_id }) : null;
  if (!href) return <span className="min-w-0 flex-1">{children}</span>;
  return (
    /* named by its content, not over it (audit W10-A11Y-01; CardLink) */
    <Link href={href} data-testid="refusal-hub-link"
      className="block min-w-0 flex-1 hover:text-accent">
      <span className="sr-only">open </span>
      {children}
    </Link>
  );
}

/** THE REFUSAL'S REASON, WRITTEN FOR A READER (Son, 2026-10-07). The
 *  backend's code (`no_prior_row`, `no_shared_scale`, …) stays in the
 *  hover; the card prints these words, in its own chip style. A code this
 *  table has never seen reads "NOT RANKED" — never the raw token
 *  (e2e/no-machine-text-reaches-the-reader.spec.ts). */
export const REFUSAL_WORDS: Record<string, string> = {
  no_prior_row: "new to the league",
  no_shared_scale: "no shared ladder",
  unlinked_league: "no shared ladder",
  no_national_rating: "no rating yet",
  unresolved: "club not matched",
  ambiguous: "club not matched",
};
export const refusalWords = (reason: string | null | undefined) => {
  if (!reason) return "not ranked";
  if (REFUSAL_WORDS[reason]) return REFUSAL_WORDS[reason];
  // a reason the backend already wrote as a sentence is a reader's text;
  // a bare token (`snake_case`, no space) is a code, and never printed
  return /\s/.test(reason.trim()) ? reason : "not ranked";
};

function RefusalCard({ r, col, dated = true, dense = false, rank }: {
  r: BoardRefusal;
  /** ITS NUMBER, WHEN THE COLUMN NUMBERS IT — in KICKOFF sort the column's
   *  numbers are positions in kickoff order, and a refused fixture has a
   *  kickoff like any other, so it takes its place and its number. In a
   *  gap sort it has no gap, sits after the ranked cards and carries no
   *  number (undefined here). */
  rank?: number;
  /** THE COLUMN THIS CARD IS BEING DRAWN IN, passed by the column that
   *  draws it. NOT `r.column`: since backend #136 a row can name two
   *  columns and `r.column` is only the first of them, so a card in the
   *  SECOND column that read `r.column` would tell its reader it was
   *  somewhere else. Where a card is, is a fact the caller holds. */
  col: string;
  dated?: boolean;
  /** in a narrow dense-grid track — the same reflow RowRead documents,
   *  applied to the same elements, so a refused card and a ranked card
   *  narrow together rather than one of them staying wide. */
  dense?: boolean;
}) {
  const adm = r.admission;
  /* A PLAIN LEAGUE REFUSAL'S CHIP ROW: number, reason, kickoff — nothing
     else drawn in it (no cup badge, no national group or XI chip), so it
     can be held to one line. See the chip row below. */
  const plainChips = r.league === col && !r.national;
  const own = r.this_season;
  const opp = r.opponent_row;

  /* THE REFUSAL'S OWN ACCOUNT, READ ONCE AND USED EVERYWHERE IT IS SAID.
     picker/stages.refused_row ships `withheld` (the figures this board
     will never carry, in the module's own words), `why` (what THIS case
     can honestly report), `carries` / `absent` (which per-side blocks
     landed and the sentence for each that did not). Every one of those
     was written out here in this file's voice until 2026-09-11.
     `admission.says` three blocks down has been quoted verbatim since
     the card was built, for exactly the reason its own comment gives —
     "a paraphrase here would be a second voice on one fact, free to
     drift from the policy it came from". This is that move, one cell
     over. */
  const ref = r.refusal ?? null;
  const withheld = ref?.withheld ?? REFUSED_RULE;
  const absent = Object.entries(ref?.absent ?? {});
  /* the per-case measurement, same treatment as `absent`: entries off
     the object, never a list of keys typed here that a key added
     upstream would silently fall out of. */
  const detail = Object.entries(ref?.detail ?? {})
    .filter((e): e is [string, string] => typeof e[1] === "string" && e[1] !== "");

  /* WHICH SIDE OF THE FIXTURE WAS REFUSED. Everything per-club on this
     card is keyed off it, because the payload names the refused club and
     the venue, and those two together say which row gets which numbers.
     Null when `club` matches neither side — a shape nothing produces
     today, and one this card states rather than guesses at. */
  const refusedSide = r.club === r.home ? "home"
    : r.club === r.away ? "away" : null;
  const pick = <T,>(side: "home" | "away", a: T, b: T) =>
    refusedSide == null ? undefined : refusedSide === side ? a : b;

  /* ── WHEN NOTHING WAS REFUSED *FOR* A CLUB (backend #136) ──────────
     `no_shared_scale`: both clubs are rated, each on its OWN league's
     table, and no measured field puts those tables on one scale. There
     is no victim, so `club` is null and the two blocks above — the
     refused club's season, the opponent's row — are absent BY NAME in
     `refusal.absent`. `sides` is what rides instead: each club's own
     rank out of its own ordering, its own rates, its own count. Every
     figure in it is a fact about one club and none is signed against
     the other, which is precisely why this card may draw all of it.
     Without it the card fell through every `pick` above to `undefined`
     and printed "not stated" over numbers the payload was carrying —
     the same defect `gp_current` caused on 2026-09-11, one shape on. */
  const sides = r.sides ?? null;
  const side = (s: "home" | "away") => sides?.[s] ?? null;
  /** the club names, for a sentence that must not say `null` */
  const pairing = `${r.home} v ${r.away}`;

  /* WHICH COLUMNS THIS ONE FIXTURE IS DRAWN IN, off the row, through
     the same reader the landing page filtered with. `others` is the
     rest of them — what the card has to SAY, so the second copy of a
     fixture reads as the same match and not as a duplicate nobody
     caught. */
  const cols = columnsOf(r);
  const others = cols.filter((c) => c !== col);

  /* THE REFUSED CLUB'S GAMES PLAYED HAS TWO SOURCES AND THEY ARE THE
     SAME FACT. `this_season.gp` is the club's current-season count;
     `admission.gp` is the count the gate was evaluated against, which is
     that same count by construction (picker/tables.admission). Reading
     the second when the first is absent is not a default — it is the one
     number under two keys — and letting the gp cell say "not stated"
     while the countdown below it says "played 6" would be one card
     contradicting itself. */
  /* AND THE RATED SIDE'S COUNT RIDES UNDER ITS OWN KEY. `gp_current`,
     not `gp`: the rated club has a blended games-played its rating is
     built from and a current-season one, and the cell beside the
     refused club's current-season count must be the same quantity.
     Read as `gp` until 2026-09-11 — an optional key that is never sent
     is `undefined`, not a type error, so the board printed "gp not
     stated/3" for Chelsea v Hull City while `gp_current: 3` sat on the
     payload. */
  const ownGp = own?.gp ?? adm?.gp ?? null;
  const oppGp = opp?.gp_current ?? null;
  /* `sides` FIRST, and the club-keyed pick behind it. The two never
     both arrive — one refusal names a club and the other names the
     pairing — so this is a choice between two shapes, not a fallback
     chain that could silently prefer a stale one. */
  const homeGp = side("home")?.gp_current ?? pick("home", ownGp, oppGp) ?? null;
  const awayGp = side("away")?.gp_current ?? pick("away", ownGp, oppGp) ?? null;
  const homePpg = side("home")?.ppg
    ?? pick("home", own?.ppg ?? null, opp?.ppg ?? null) ?? null;
  const awayPpg = side("away")?.ppg
    ?? pick("away", own?.ppg ?? null, opp?.ppg ?? null) ?? null;

  const oppRank = opp?.rank ?? null;
  const homeRank = side("home")?.rank ?? pick("home", null, oppRank);
  const awayRank = side("away")?.rank ?? pick("away", null, oppRank);
  const rankText = (s: "home" | "away", v: number | null | undefined) =>
    refusedSide === s ? "no rank"
      : v == null ? "not stated"
        /* THE SIZE OF THE ORDERING RIDES WITH THE POSITION. `#2` beside
           `#3` reads as a comparison; `#2 of 17` beside `#3 of 20` says
           on its face that these are positions in two different
           orderings — which is the fact the gap cell then refuses. `of`
           is drawn only when the payload sent it. */
        : `#${v}${side(s)?.of != null ? ` of ${side(s)!.of}` : ""}`;

  /* both sides' own-league tiers, or none — half a pair is not drawn */
  const ownTiers = side("home")?.league_tiers && side("away")?.league_tiers
    ? { home: side("home")!.league_tiers!, away: side("away")!.league_tiers! }
    : null;

  const homeForm = formText(r.form?.home);
  const awayForm = formText(r.form?.away);

  return (
    <article
      data-testid="picker-refusal"
      data-club={r.club}
      data-dated={dated ? "1" : "0"}
      data-league={r.league}
      /* WHERE THIS CARD IS, and the WHOLE SET the row asked for. The
         first was `r.column` until #136 — the row's first column, which
         is a lie on the card drawn in its second. A guard derives the
         set from `data-columns` rather than counting the columns it
         happens to find a card in. */
      data-column={col}
      data-columns={cols.join(" ")}
      data-event={r.event_id ?? undefined}
      data-refused-side={refusedSide ?? undefined}
      /* THE COUNTDOWN, AS DATA AS WELL AS INK — a guard reads it, and a
         card with no admission block carries no such attribute at all
         rather than one asserting a countdown nobody sent. */
      data-until-rated={adm?.games_until_rated ?? undefined}
      /* NO `hover:border-…` AND NO `transition-colors`, both of which a
         ranked card carries: those belong to a card you can open, and
         this one is not a link. A hover response with nothing behind it
         is an affordance that lies. */
      /* THE SAME CARD AS A RANKED ONE (Son, 2026-10-07): same border
         weight and colour, radius, padding and no shadow. The glow it
         carried until then made it read as raised and look bigger than
         the cards around it; what it IS, the tag in its chip row says. */
      className={`rounded-xl border border-line bg-gradient-to-b from-elev2/60 to-elev/40 ${
        dense ? "p-4 md:p-3" : "p-4"}`}
    >
      {/* ── THE CHIP ROW, FULL WIDTH, ABOVE THE READ — RowCard's own row,
          with the rank badge's slot refusing instead of numbering and the
          `#refused` tag beside it.

          THE DATE IS PINNED RATHER THAN PUSHED (2026-09-11, measured).
          A ranked card's chip row is two items — `01` and the kickoff —
          so `ml-auto` in one wrapping flex row is enough to keep the
          date top-right. This card's row is three, and three did not
          fit a 290px track: the date wrapped to a second line and stopped
          being "the most top right", which is the operator's own rule
          from #55 and is stated in this brief as well. So the left-hand
          chips get their OWN wrapping box and the date sits outside it,
          `flex-none`, at the card's content edge — the date's placement
          is then independent of how many chips precede it, at every
          width, and only the chips wrap. */}
      {/* ONE LINE, AS A RANKED CARD'S CHIP ROW IS (2026-10-07). "02 · NEW TO
          THE LEAGUE · Sun, Sep 20, 6:00 AM" measured 296.4px in a 298px
          card on macOS, and Linux's font metrics tipped it onto a second
          line in CI: the refused card came out 317px against a ranked
          card's 294 — exactly the "bigger than the cards around it" Son
          asked to be rid of. So the gaps are 8px rather than 12, the tag's
          tracking is 0.1em rather than 0.14 (about 16px of room at 1440),
          and on a plain league refusal the row does NOT wrap: if a track
          is narrower still, the tag truncates and its words stay on the
          hover. A row carrying more chips (a cup badge, a national group)
          keeps wrapping, as a ranked card's own chip row does. */}
      <div className="flex items-baseline gap-2">
        <span className={`flex min-w-0 flex-1 items-baseline gap-x-2 gap-y-1 ${
          plainChips ? "flex-nowrap" : "flex-wrap"}`}
          data-chips={plainChips ? "plain" : "extra"}>
          {/* WHERE `01` GOES. A rank is a POSITION in this day's ladder
              and a refused fixture is not in the ladder — so the slot
              says that, in the ladder's own place, rather than going
              blank and letting the card creep one step closer to a
              ranked one. */}
          {/* WHOSE ABSENCE IT IS, BRANCHED RATHER THAN INTERPOLATED.
              `${r.club}` was the whole sentence's subject until #136 —
              and on a refusal that names no club it rendered the string
              "null" at a reader, the same class of defect as a raw slug
              (`e2e/no-raw-slug-reaches-the-reader.spec.ts`) or a
              provider's exception (`lib/providerFailure.ts`). Nulling
              the subject would not have fixed it either: "has no row in
              the table this column ranks on" is FALSE of this fixture —
              both clubs have rows, in two tables that were never
              measured against each other. A missing value needs a
              different sentence, not a shorter one. */}
          {/* THE NUMBER, ONLY WHERE THE COLUMN'S NUMBERS ARE KICKOFF
              POSITIONS (see `rank` above) — the same badge a ranked card
              carries, in the same place. */}
          {rank != null && (
            <span data-testid="refused-number"
              title="this card's place in the day's kickoff order"
              className={`font-mono text-[11px] tabular-nums ${
                rank === 1 ? "text-accent" : "text-ink-faint"}`}>
              {String(rank).padStart(2, "0")}
            </span>
          )}
          {/* WHY IT IS NOT RANKED, IN WORDS (Son, 2026-10-07: the raw
              `no_prior_row` and `#refused` were machine text on a reader's
              card). One small tag in the card's own chip style; the
              backend's code and the full sentence ride on the hover. */}
          <span data-testid="refused-rank"
            title={(r.club
              ? `${r.club} has no row in the table this column ranks on, `
              : `${pairing} is not refused for either club — both are `
                + "rated, on two different leagues' tables, and no "
                + "measured field puts those tables on one scale, ")
              + "so this fixture has no position in the day's ladder. A "
              + `number here would be a placement nobody measured. (${r.reason})`}
            className="flex min-w-0 font-mono text-[11px] tabular-nums text-ink-low">
            <span data-testid="refusal-reason"
              data-subject={r.club ? "club" : "pairing"}
              data-reason={r.reason}
              title={`${r.club ?? pairing} — not ranked (${r.reason})`}
              className={REFUSAL_WORDS[r.reason]
                || !/\s/.test((r.reason ?? "").trim())
                ? "min-w-0 truncate rounded border border-line px-1.5 py-[2px] text-[9px] uppercase leading-none tracking-[0.1em] text-ink-low"
                : "min-w-0 truncate"}>
              {refusalWords(r.reason)}
            </span>
          </span>
          {/* NO GROUP OR XI CHIP ON THE FACE (AGENTS.md §8.1): the group
              rides the reason's hover below via data, as on a ranked card. */}
          {r.national?.group && (
            <span data-testid="refusal-group" hidden data-group={r.national.group} />
          )}
          {/* THE COMPETITION, when it is not the column — the same badge,
              on the same condition, a ranked card carries. A cup tie
              folded into a league column is still a cup tie whether or
              not it was ranked. */}
          {/* KEYED TO THE COLUMN THIS CARD IS IN, not to `r.column`.
              The old condition asked whether the row's FIRST column
              differed from its competition, and its title named that
              first column — so the Campeones Cup card in the Liga MX
              column would have said "shown in the MLS column". Where a
              card is, is what the column drawing it knows. */}
          {r.league !== col && (
            <span data-testid="competition-badge"
              data-also-in={others.join(" ") || undefined}
              title={`${leagueLabel(r.league)} fixture, shown in the `
                + `${leagueLabel(col)} column`
                + (others.length > 0
                  ? ` and in the ${others.map(leagueLabel).join(" and the ")}`
                    + ` column${others.length > 1 ? "s" : ""}. It is ONE `
                    + "fixture listed in both, not one fixture per column."
                  : "")}
              className="rounded border border-accent/40 bg-accent/5 px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-[0.14em] text-accent">
              {leagueLabel(r.league)}
              {/* AND THE OTHER COLUMN, ON THE BADGE ITSELF. A reader
                  scanning one column has no way to know a card is
                  repeated in another, and two cards with the same two
                  club names four columns apart read as two fixtures.
                  Said in the chip row, in words, so it survives a
                  screenshot and a reader who never hovers. */}
              {others.length > 0 && (
                <span className="text-accent/70">
                  {" · also in "}{others.map(leagueLabel).join(" + ")}
                </span>
              )}
            </span>
          )}
        </span>
        {/* THE KICKOFF — measured, so it is drawn, in a ranked card's
            place for it. Without one the slot SAYS there is none: the
            foot block this card then sits in explains why at the block
            level, and the card must not look like it simply forgot.
            AND IT IS A CLOCK ONCE THE MATCH STARTS, through the same
            cell the ranked card uses. A refused fixture is still a
            fixture: the refusal was of one act — placing two clubs on a
            single scale — and it says nothing about whether the match
            is being played. This card would otherwise be the one on the
            board still showing a kickoff time for a match under way. */}
        {rowIsInPlay(r) ? (
          <span data-testid="refused-kickoff"
            className="flex-none font-mono text-[11px] tabular-nums">
            <KickoffCell kickoff={r.kickoff} inPlay live={r.live} />
          </span>
        ) : (
          <span data-testid="refused-kickoff"
            title={r.kickoff ? undefined
              : "the payload carried no kickoff for this fixture, so there "
                + "is no matchday band to draw it in"}
            className={`flex-none font-mono text-[11px] tabular-nums ${
              r.kickoff ? "text-ink-faint" : "text-ink-low"}`}>
            {r.kickoff ? fmtDate(r.kickoff, "short") : "no kickoff"}
          </span>
        )}
      </div>

      {/* ── THE MATCHUP AND THE ANCHOR'S SLOT. RowRead's block, element
          for element, with two differences that are the card's whole
          point: it is NOT a link (there is no ranked read to open), and
          the two rows are HOME then AWAY rather than favourite then
          opponent — because naming a favourite is a comparison, which is
          the act that was refused. The pips keep their shapes so the
          card reads as a card; what they mark here is the venue, and the
          title says so rather than leaving a reader to assume a ranking
          the board declined to make. */}
      <div className={`mt-2.5 flex items-start gap-3${
        dense ? " md:flex-col md:items-stretch md:gap-1" : ""}`}>
        <RefusalMatchup r={r}>
          <span className={`flex min-w-0 items-center gap-2${
            dense ? " md:flex-wrap" : ""}`}>
            <span aria-hidden
              className="h-2 w-2 flex-none rounded-full [background:var(--lg)]" />
            <span
              className={`text-[15.5px] font-semibold text-ink-hi [font-family:var(--font-archivo)] [font-stretch:95%] ${
                dense ? "min-w-0 [overflow-wrap:anywhere]" : "truncate"}`}
              title={`${r.home} v ${r.away} — neither club is named the `
                + "favourite here, because naming one is the comparison "
                + "this fixture was refused for. These are home and away."}>
              {r.home}
            </span>
            {/* THE VENUE, ON THE CLUB IT IS ABOUT. A ranked card's badge
                answers "is the FAVOURITE at home at this venue"; with no
                favourite that question has no subject, so this one
                answers the question the payload can actually support —
                which side the fixture lists at home — and its own title
                says that is what it is. A different fact gets a different
                testid: nothing here may be counted as a `home-badge`. */}
            <span data-testid="refused-venue" data-venue-side="home"
              title={`${r.home} is the home side on this fixture. A refused `
                + "fixture carries no venue classification, so this is the "
                + "fixture's own label and not a reading of the ground."}
              className="flex-none rounded border border-line px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-[0.14em] text-ink-low">
              H
            </span>
            <FormStrip form={homeForm} name={r.home}
              scope={r.form?.scope} cupScope={r.form?.scope_is_cup}
              friendly={friendlyMarks(r.national, "home")}
              className="ml-auto pl-2" />
          </span>
          <span className={`mt-0.5 flex min-w-0 items-center gap-2${
            dense ? " md:flex-wrap" : ""}`}>
            <span aria-hidden
              className="h-[7px] w-[7px] flex-none rounded-full border border-ink-low bg-bs" />
            <span className="sr-only">versus </span>
            <span className={`text-[12.5px] text-ink-low [font-family:var(--font-archivo)] [font-stretch:96%] ${
              dense ? "min-w-0 [overflow-wrap:anywhere]" : "truncate"}`}>
              <span aria-hidden className="text-ink-faint">vs </span>{r.away}
            </span>
            <FormStrip form={awayForm} name={r.away}
              scope={r.form?.scope} cupScope={r.form?.scope_is_cup}
              friendly={friendlyMarks(r.national, "away")}
              className="ml-auto pl-2" />
          </span>
        </RefusalMatchup>
        {/* THE ANCHOR'S SLOT, REFUSED. The figure is the one number the
            whole board is ordered by, so its absence is the loudest
            thing on this card — and it is drawn at 13px rather than the
            ranked card's 20px on purpose: at 20px a word occupies the
            visual weight of a magnitude, and this is emphatically not
            one. The key below keeps its two-line shape and NAMES what
            was refused, which is how a reader knows which figure is
            gone rather than merely that one is. */}
        <span data-testid="anchor-block"
          className={`flex-none text-right${
            dense ? " md:flex md:items-baseline md:justify-end md:gap-2" : ""}`}>
          <Refused what="anchor" says={withheld}
            className="block font-mono text-[13px] font-normal leading-none" />
          <span data-testid="anchor-key"
            className={`mt-1 block font-mono text-[8.5px] uppercase leading-[1.35] tracking-[0.12em] text-ink-low${
              dense ? " md:mt-0" : ""}`}>
            gd/g gap
          </span>
        </span>
      </div>

      {/* THE DUMBBELL'S SLOT, AT THE DUMBBELL'S HEIGHT. The instrument
          plots both clubs on one 1..N axis; there is no such axis here,
          which is the same refusal the ranks pair below states in
          numbers. Saying it in the instrument's own 9px band keeps the
          card's vertical rhythm identical to a ranked one's. */}
      <span data-testid="refused-dumbbell" data-refused="dumbbell"
        title={withheld}
        className="mt-2 flex h-[9px] items-center overflow-hidden whitespace-nowrap font-mono text-[8px] uppercase leading-none tracking-[0.12em] text-ink-faint">
        <span className="min-w-0 truncate">no shared ladder · refused</span>
      </span>

      {/* ── STAGE 1, in RowRead's own row and order: the ranks pair, the
          points-per-game cell, the rank gap, and games played. Two of the
          four are refused and two are filled, in place, so the reader
          sees exactly where the board stops. */}
      {/* TIGHTER GAPS, SAME CELLS. Four verbose cells at gap-x-4 took
          three lines in a 356px track; none of them may be cut — "no
          rank" is the TRUE half of a pair and "not stated" is a named
          absence, never a dash — so the space between them gives way
          instead. The RANKED card's identical row is untouched: its
          cells are short and it already fits on one line. */}
      {/* THE SAME ROW AS THE RANKED CARD'S, standing in for it (Son,
          2026-10-07: the refused rows take the normal rows' place, they
          are not extra rows) — so the same type size, spacing and
          justification, and the same `stats-row` handle the one-line
          guard reads. */}
      {/* ONE LINE, NOT A LAST-RESORT WRAP (2026-10-07): this row stands
          in for the ranked card's stats row, and a refused card that grows
          a line on another machine's font is the size difference Son asked
          to be rid of. Each cell truncates rather than wraps on a track too
          narrow for it, and every cell carries its whole sentence on its
          hover, so nothing is cut without its words. */}
      <div data-testid="stats-row"
        className="mt-2.5 flex flex-nowrap items-baseline justify-between gap-x-1.5 font-mono text-[10px] tabular-nums [&>*]:min-w-0 [&>*]:truncate">
        {/* `#N v #N`, AND WHY IT IS NOT HALF A PAIR. One of these clubs
            HAS a rank — it has a row in the table, and printing its
            position is no more a comparison than printing its name. The
            other has no row at all, so it has no position, and "no rank"
            is the true half rather than a blank one. Printing `#12 v —`
            would be the same sentence dressed as a rendering failure;
            printing nothing would lose a measured fact. */}
        {/* AND WHEN BOTH CLUBS HAVE ONE. `sides` carries a rank and the
            SIZE of the ordering it is a position in, per club, off two
            different leagues' tables. Both are measured, neither is
            derived from the other, and printing them is no more a
            comparison than printing the two clubs' names — the same
            argument the ppg cell below already makes, and the reason
            the backend ships `of` at all. The GAP between them stays
            refused, in its own cell, two along. */}
        <span data-testid="refused-rank-pair" data-refused="rank-pair"
          data-opp-rank={oppRank ?? undefined}
          data-home-rank={homeRank ?? undefined}
          data-away-rank={awayRank ?? undefined}
          title={sides
            ? `${r.home} is ${rankText("home", homeRank)} in the `
              + `${(side("home")?.rated_in_name ?? leagueLabel(side("home")?.rated_in ?? r.league))} table and `
              + `${r.away} is ${rankText("away", awayRank)} in the `
              + `${(side("away")?.rated_in_name ?? leagueLabel(side("away")?.rated_in ?? r.league))} table. Two `
              + "positions in two different orderings, shown side by side and "
              + "NOT differenced: the distance between them is the figure "
              + "this fixture was refused for."
            : refusedSide == null
              ? `the refusal names ${r.club ?? "no club"}, which matches `
                + `neither ${r.home} nor ${r.away} — so the board cannot say `
                + "which side of this fixture holds the rank, and prints "
                + "neither."
              : `${opp?.club ?? "the club that resolved"} has a row in the `
                + `table and therefore a position in it. ${r.club} has no row `
                + "there at all, so it has no position — this is one rank and "
                + "one absence, not a pair of ranks."}
          className="text-ink-faint">
          {sides
            ? <>ranks <span className="text-ink-mid">H {rankText("home", homeRank)}</span>
              <span className="text-ink-faint"> · </span>
              <span className="text-ink-mid">A {rankText("away", awayRank)}</span></>
            : refusedSide == null
              ? <>ranks <Refused what="rank-pair" says={withheld} /></>
              : <>{rankText("home", homeRank)} v {rankText("away", awayRank)}</>}
        </span>
        {/* THE CONVERSION, AND THE ONE THE OPERATOR ASKED FOR. A ranked
            card prints `ppg +1.00`, a GAP — the two clubs' rates
            subtracted. That subtraction is precisely what this fixture
            was refused for, so the cell prints the two rates THEMSELVES,
            each labelled with the side it belongs to, and no difference
            anywhere. `H` and `A` are the card's own vocabulary six lines
            up, so the labels cost no width and teach themselves; the
            title spells both club names out for anyone they do not.
            Each rate is real, measured this season, on its own league's
            table — which is exactly why they cannot be subtracted. */}
        <span data-testid="refused-ppg"
          data-home-ppg={homePpg ?? undefined}
          data-away-ppg={awayPpg ?? undefined}
          title={`${r.home} ${figure(homePpg)} points per game and ${r.away} `
            + `${figure(awayPpg)} points per game, each measured on its own `
            + "table this season. They are shown side by side and NOT "
            + "differenced: the difference of two rates from two different "
            + "tables is the number this fixture was refused for."}
          className="text-ink-low">
          {/* BOTH VALUES, STILL LABELLED, IN HALF THE WIDTH. `H 0.75 · A
              1.30` was the cell that pushed this row onto a second line
              while the ranked card beside it sat on one. Home over away
              with a slash is the same two measured numbers in the same
              order, and the title still spells out which is which. */}
          ppg <span className="text-ink-mid">{figure(homePpg)}</span>
          <span className="text-ink-faint">/</span>
          <span className="text-ink-mid">{figure(awayPpg)}</span>
        </span>
        {/* THE RANK-GAP CELL IS GONE, and nothing measured went with it.
            The card's own header already reads "rank refused" — this was
            the same fact a second time, and it was the cell pushing this
            row onto a second line while the ranked card beside it sits on
            one. A second copy of a fact is the copy that rots. */}
        {/* GAMES PLAYED — a COUNT, not a rate, so it crosses no scale and
            is simply drawn. It is also the number the refusal turns on:
            the countdown below is this figure against the gate. */}
        <span data-testid="refused-gp"
          data-home-gp={homeGp ?? undefined} data-away-gp={awayGp ?? undefined}
          title={`games played this season — ${r.home} ${figure(homeGp, null)}, `
            + `${r.away} ${figure(awayGp, null)}. A count is not a rate, so it `
            + "crosses no scale and nothing about it is refused."}
          className="text-ink-faint">
          gp {figure(homeGp, null)}/{figure(awayGp, null)}
        </span>
      </div>

      {/* ── STAGE 2 — the tier trio and the shape chip, both refused, in
          their own slots. A tier is a POSITION IN AN ORDERING and a shape
          is a verdict read off three of them, so each is the same refusal
          the anchor makes, one level further on. The trio keeps its three
          labels and prints ONE `refused` under them rather than three:
          the axes are named because a reader needs to know which figures
          are gone, but the fact is one fact and says itself once. */}
      {/* ONE ROW, THE RANKED CARD'S ROW. The trio was stacked — three
          labels over the word `refused` — which cost a line the ranked
          card does not spend, and the reason sat on a line of its own
          below it, which cost another. Both now sit where a ranked card
          keeps its tiers and its circled i, so the two cards have the
          same skeleton and the same height. The axes are still NAMED:
          a reader must know which figures are gone. */}
      {/* ONE LINE, the ranked tiers row's height (2026-10-07): the cells
          truncate rather than wrap, each with its hover, and the "i" sits
          in a flex box so its inline wrapper adds no 24px line box. */}
      <div data-testid="refused-tiers-row"
        className="relative mt-3 flex flex-nowrap items-center gap-x-2 [&>*]:min-w-0">
        {/* FOUR NAMED ABSENCES, ONE WORD. The trio said `refused` under
            its three labels and the shape chip said it again beside them;
            the header said it a third time. Every axis is still NAMED —
            a reader has to know WHICH figures are gone — but the fact is
            one fact and now says itself once, which is what gets this row
            onto the single line a ranked card uses. */}
        {/* EACH CLUB'S OWN-LEAGUE TIERS, WHEN BOTH SIDES CARRY THEM (backend
            `unlinked_league`, Son 2026-10-14: "fill in the fields"). The
            ranked card's `OVR 1v4` pair, home v away: each number is a
            quintile of that club's OWN league, so they sit side by side
            and are never differenced — the shape, which IS a reading of
            the difference, stays refused in its own slot. */}
        {ownTiers ? (
          <span data-testid="refused-tiers" data-tiers="own-league"
            data-shape-refused="1"
            title={`${r.home} and ${r.away}, each tiered within its own `
              + "league's table (1 = best fifth). Two positions in two "
              + "different leagues, shown side by side and not compared; "
              + `the shape is withheld. ${withheld}`}
            className="inline-flex items-baseline gap-2 overflow-hidden whitespace-nowrap font-mono text-[10px] leading-none">
            {AXIS_ORDER.map((k) => (
              <span key={k} data-tier-pair={k} className="inline-flex items-baseline gap-1">
                <span className="text-[7.5px] uppercase tracking-[0.12em] text-ink-faint">{k}</span>
                <span className="text-ink-mid">{ownTiers.home[k]}v{ownTiers.away[k]}</span>
              </span>
            ))}
            <span className="text-[7.5px] uppercase tracking-[0.12em] text-ink-faint">shape</span>
            <span className="text-ink-faint">refused</span>
          </span>
        ) : (
        <span data-testid="refused-tiers" data-refused="tiers"
          data-shape-refused="1"
          title={withheld}
          className="inline-flex items-baseline gap-1 overflow-hidden whitespace-nowrap font-mono text-[10px] leading-none">
          <span className="text-[7.5px] uppercase tracking-[0.12em] text-ink-faint">
            {AXIS_ORDER.join(" ")} shape
          </span>
          <span className="text-ink-faint">refused</span>
        </span>
        )}
        {adm && (
          <span data-testid="refused-admission"
            data-k={adm.k} data-gp={adm.gp ?? undefined}
            data-to-go={adm.games_until_rated ?? undefined}
            title={`${adm.gate} — rated at ${adm.k} games, played ${adm.gp ?? "not stated"}`}
            className="truncate rounded border border-warn/35 px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-[0.08em] text-warn">
            {adm.games_until_rated == null
              ? <>rated at {adm.k}</>
              : <>{adm.games_until_rated} to go</>}
          </span>
        )}
        {cols.length > 1 && (
          <span data-testid="folded-into" data-columns={cols.join(" ")}
            title={`this fixture is drawn in ${cols.map((c) => leagueLabel(c)).join(" and ")}`}
            className="font-mono text-[9px] uppercase tracking-[0.08em] text-ink-faint">
            +{cols.length - 1}
          </span>
        )}
        {/* `tap-floor-room` for the same reason the league ribbon has it:
            the "i" is 16px of ink in a row that is barely taller, so its
            44px `::after` was drawn and then clipped back to the row —
            the audit read 44 off computed style while a press 18px off
            centre answered the SECTION behind it. The room grows, the ink
            does not, which is the whole principle of the floor. Coarse
            pointers only; the desktop card is unchanged. */}
        <span className="ml-auto flex flex-none items-center tap-floor-room">
          <NotesPanel
            idPrefix={`refusal-${r.event_id ?? `${r.home}-${r.away}`}`}
            testidOpen="refusal-why-open" testidPanel="refusal-notes"
            label={`why ${r.club ?? pairing} is refused, and what is withheld`}
            sections={([
              /* THE GENERAL SENTENCE IS THE PAYLOAD'S, AND THERE IS ONLY
                 ONE OF IT (2026-09-16). A second general section sat
                 above this one — `REFUSAL_GENERAL`, this file's own
                 paragraph, hung UNCONDITIONALLY as the first thing a
                 reader met on every refused card. It said a club with no
                 row in the table in use cannot be ranked against one
                 that has a row.

                 THAT IS FALSE ON A `no_shared_scale` CARD, where BOTH
                 clubs have rows and it is the two orderings that have
                 never met — so a reader was shown a false general
                 sentence directly above the true specific one. The
                 backend hit the identical problem on 2026-09-14 and
                 rewrote `stages.REFUSAL_WITHHELD` for it, in its own
                 words: "a sentence that has to be true under every
                 reason must be rewritten when a reason it is false of
                 arrives". That rewrite has been on the payload, in this
                 very section, ever since; the copy above it was never
                 touched, and had no way to be.

                 SO THE COPY IS GONE RATHER THAN SYNCED. `withheld` is
                 already the general rule — it names the figures no
                 refusal carries AND both shapes a refusal can take, and
                 points at `case` for which one applies — and
                 `refused-case` below is the specific one. The operator's
                 2026-09-15 ask ("remove the paragraph below it and put
                 it into the same hovering i symbol") is what put a
                 general sentence in this panel, and it still opens with
                 one. It is now the sentence written by the module that
                 made the decision. */
              { id: "refused-rule", tone: "text-warn",
                head: "what is withheld, and which rule refused it",
                body: ref ? `Withheld — ${ref.withheld}` : REFUSED_RULE },
              { id: "refused-case", tone: "text-ink-low",
                head: "why this case", body: ref?.why ?? "" },
              { id: "refused-absent", tone: "text-ink-low",
                head: "blocks this refusal does not carry",
                body: absent.map(([b, w]) => `${b} — ${w}`).join("\n") },
              { id: "refused-detail", tone: "text-ink-low",
                head: "what was looked at",
                body: detail.map(([k, says]) => `${k} — ${says}`).join("\n") },
              { id: "admission-says", tone: "text-warn",
                head: "the admission countdown",
                body: adm
                  ? `${adm.says}\n\nrated at ${adm.k} games · played ${adm.gp ?? "not stated"}` +
                    (adm.basis_when_admitted
                      ? `\nthen rated on · ${adm.basis_when_admitted}` : "")
                  : "" },
              { id: "refused-reg-time", tone: "text-skylive",
                head: "what the price settles on",
                body: r.reg_time_note ?? "" },
            ] as const).filter(
              (x): x is typeof x & { body: string } => Boolean(x.body))}
          />
        </span>
      </div>

      {/* THE BACKEND'S OWN REASON, kept verbatim and kept prominent — it
          is the sentence this card was built around and the one the
          column's foot used to be the only place to read. */}
      {/* THE SUBJECT IS THE ROW'S, NOT A DASH WITH NOTHING IN FRONT OF
          IT. `{r.club}` renders as NOTHING when club is null — React
          drops it — so this line became " — no_shared_scale", a reason
          with no subject, which reads as a card that failed to load one.
          The refusal of a PAIRING has a subject: the pairing. */}
      {/* ── THE MARKET LINE AND THE WATCH CONTROL, under the same rule a
          ranked card draws them under. A refusal to RANK is not a refusal
          to QUOTE: Kalshi prices this match either way, and a reader who
          wants to watch it should not have to leave the card to say so. */}
      <div className="mt-3 border-t border-line pt-3">
        {/* TWO DIFFERENT SILENCES ABOUT THE BOOK, KEPT APART. `kalshi:
            null` is the board saying it looked and matched no event —
            KalshiCell's own wording, and the same cell a ranked card
            shows. A payload with NO `kalshi` key never said anything
            about the market at all, and printing "no kalshi event" over
            that would be this card making a claim on the backend's
            behalf. */}
        {/* THE SAME TABLE AS A RANKED CARD (AGENTS.md §8.5), whatever the
            payload said about the book — each silence named on the market
            reason's hover, never a sentence in the table's place. */}
        <ModelMarketLines mm={mmOrEmpty(r)} home={r.home} away={r.away}
          quote={r.kalshi} kickedOff={rowHasKickedOff(r)}
          marketNote={(() => { const ps = priceSide(r);
            return ps ? `the quote is ${ps.code} (${ps.name})'s yes` : null; })()} />
        {r.event_id
          ? <WatchToggle eventId={r.event_id}
              label={`${r.home} v ${r.away}`}
              beside={<VerdictBox mm={mmOrEmpty(r)} kickedOff={rowHasKickedOff(r)}
                    ended={rowHasEnded(r)} />} />
          : (
            <p data-testid="refused-no-watch"
              className="mt-2 font-mono text-[10px] leading-relaxed text-ink-faint">
              no event id on this refusal — there is nothing for a watch
              declaration to key to
            </p>
          )}
      </div>
    </article>
  );
}

/** THE MATCHES OF ONE MATCHDAY, LAID ACROSS THE BAND (operator,
 *  2026-09-08).
 *
 *  A board narrowed to ONE column — /trivela/ucl — was drawing one
 *  tall stack of full-width cards: a Champions League matchday is ~18
 *  fixtures, so the reader got 18 screens of 1,400px-wide card holding
 *  200px of ink. The landing board's density comes from laying columns
 *  side by side; a single-column board has to find it inside the band.
 *
 *  DAY BANDS REMAIN THE VERTICAL STRUCTURE. This changes what happens
 *  INSIDE one band's content track and nothing else: the band is still a
 *  subgrid row, the date is still drawn once above it, and rank badges
 *  still restart at 01 per day. Grid flow is row-major and the DOM order
 *  is the sorted order, so 01 is still the top-left card and the ladder
 *  still reads left-to-right.
 *
 *  THE LADDER IS PICKED FROM WHAT A CARD NEEDS, NOT FROM A ROUND NUMBER.
 *  The board's `main` is `max-w-[96rem] px-5`, so at each step the track
 *  works out at:
 *
 *      <sm   1 col   350px at 390   — a phone gets the card whole
 *      sm    2 cols  294px at 640
 *      md    3 cols  235px at 768
 *      lg    4 cols  237px at 1024
 *      xl    6 cols  196px at 1280, 223px at 1440, 239px at 1536+
 *
 *  FOUR IS THE OPERATOR'S NUMBER (2026-09-10, revised from six). Six
 *  tracks over 190px fit at xl, but the card carries more ink than it
 *  did when six was chosen — a dumbbell, a tier trio, a rank panel and
 *  a market line — and at a sixth of the band the fixture names wrap
 *  before any of it is read. Four holds the same card the league
 *  columns hold. Two and three are NOT dense enough to need the narrow
 *  card, which is why the reflow in RowRead turns on at `md` — the same
 *  width where this grid first goes past two columns. Standard Tailwind
 *  breakpoints throughout, like every other grid in this app; no
 *  arbitrary widths. */
const DENSE_GRID = "grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-3 "
  + "lg:grid-cols-4";

/*  `REFUSAL_GENERAL` STOOD HERE AND WAS DELETED ON 2026-09-16.
 *
 *  It was this file's own paragraph about why a fixture is refused,
 *  moved onto the card on 2026-09-15 at the operator's ask ("remove the
 *  paragraph below it and put it into the same hovering i symbol") and
 *  hung UNCONDITIONALLY as the first section of every refused card's
 *  panel. Its words: a club with no row in the table in use — a promoted
 *  side, most often — cannot be ranked against one that has a row.
 *
 *  THAT WAS TRUE OF EVERY REFUSAL THERE WAS UNTIL 2026-09-14, and false
 *  from that day: `no_shared_scale` refuses a pairing in which BOTH
 *  clubs are rated and it is their two orderings that have never met. On
 *  such a card the reader met a false general sentence sitting directly
 *  above the true specific one. The backend rewrote its own copy that
 *  same day, for that same reason, and said so beside it; nothing
 *  carried the rewrite across the process boundary, because nothing
 *  could.
 *
 *  The sentence is not missing — it is on the payload, where it has been
 *  since 2026-09-11 (`stages.REFUSAL_WITHHELD`, `refusal.withheld`), and
 *  the panel's first section quotes it. The operator's ask is still
 *  honoured; what changed is whose voice answers it. See the section
 *  list in `RefusedCard` for the whole account.
 */

/** WHAT A COLUMN'S NOTES ARE, AS OPPOSED TO A CARD'S (operator,
 *  2026-09-09 — the THIRD time this rule has been given).
 *
 *  THE RULE, in his words about the season share on 2026-09-08: "remove
 *  them from both the live card and prematch card, only mention it once
 *  with the league name". Generalised:
 *
 *      A fact about the whole COLUMN belongs in the column header,
 *      once. Only a fact about THIS FIXTURE belongs on the card.
 *
 *  THE TWO STRINGS THAT BREAK IT. Both are constants of a CUP SPEC in
 *  the backend (src/picker/tables.py, `CupSpec.cross_note` and
 *  `.reg_time_note`) — not derived from the fixture at all — so every
 *  card of that competition was redrawing the identical paragraph:
 *
 *    `gap_note`       ~90 words, on every cross-league row. UEFA's
 *                     league-phase draw forbids two clubs of one
 *                     association from meeting, so on the Champions
 *                     League board that is EVERY row; laid four abreast
 *                     it was most of the ink on the matchday.
 *    `reg_time_note`  the competition's settlement rule, on every row
 *                     of that competition.
 *
 *  WHAT MAKES A NOTE THE COLUMN'S. Two conditions, and the second is
 *  the one that keeps the header honest:
 *
 *   1. THE COLUMN'S OWN ROWS AGREE ON IT. One distinct string, or the
 *      header would state one competition's rule over another's.
 *   2. IT COMES FROM THIS COLUMN'S OWN COMPETITION. `row.league !==
 *      slug` is a fixture FOLDED IN from elsewhere — a Leagues Cup tie
 *      between two Liga MX clubs is drawn in the Liga MX column because
 *      that table describes it completely, and it still settles on 90
 *      minutes when nothing else in that column does. Hoisting that
 *      would put a false sentence over ten cards to save ink on one. A
 *      folded row's note is a fact about THAT FIXTURE and stays where
 *      the operator's rule says it belongs: on its card.
 *
 *  PARTIAL COVERAGE STILL HOISTS, and that is deliberate for the only
 *  case that produces it. `gap_note` rides the cross-league rows of a
 *  mixed cup column; the note is not about those fixtures, it is the
 *  column's RATING POLICY — why a comparison between two tables is
 *  refused. Which rows it bit is already unmistakable on the cards
 *  themselves: they are the ones reading `n/a` where a number goes,
 *  beside a `rated-in` chip naming two different leagues. The refusal
 *  stays on the card; only the explanation moves. */
export interface ColumnNoteSet {
  /** why Stage-1 gaps are withheld in this column, or null */
  gap: string | null;
  /** what this column's prices settle on, when not the match, or null */
  regTime: string | null;
  /** HOW TO READ THE FIELD ON EVERY CARD — what a tier SET is, which
   *  marks the field is behind, and what a dagger means. Null when this
   *  column has no field, so the affordance is never an empty promise. */
  field: string | null;
  /** THE FIELD READ FAILED, IN THE READ'S OWN WORDS. A separate key
   *  from `field` because they are opposite facts and must never be
   *  folded: one explains a read every card in the column performs, the
   *  other says why no card in it performs one. */
  fieldError: string | null;
  /** HOW A CUP'S CLUBS ARE RATED, on the Cups tab only, where the
   *  "cup · rated on" chip is said here instead so every column header
   *  carries the same chips as a league's. Absent everywhere else. */
  basis?: string | null;
}

/** WHAT A TIER SET IS AND WHAT THE DAGGER MEANS, SAID ONCE PER COLUMN.
 *
 *  The operator's rule, now given four separate times: a fact about the
 *  whole column goes in the column header, once — the season share
 *  (2026-09-08), the cross-league warning (2026-09-09), the fit-block
 *  method note, and this. Every card in a column with a field carries
 *  the same three conventions; repeating them per card is the ~90-word
 *  paragraph that was most of the ink on a six-abreast matchday.
 *
 *  THE COUNTS ARE THE PAYLOAD'S OWN, never typed here. "33 of 36
 *  straddle a cut" is a measurement that moves whenever the field is
 *  refitted, and a number frozen in this file would go on asserting the
 *  old fit forever — the exact shape of a hand-typed subset staying
 *  green while the thing it describes drifts. Both the count and the
 *  total are read off the axis the sentence is about. */
function fieldNoteFor(data: Ratings | null | undefined): string | null {
  const axes = data?.axes;
  if (!axes) return null;
  const parts: string[] = [
    "A TIER IS A SET, NOT A PLACE. Each club carries a 95% interval, and "
    + "the bands printed beside it are every band that interval touches — "
    + "“2·3” means the evidence does not separate the two. "
    + "A single band is a set of one, not a stronger claim.",
  ];
  const straddle = AXIS_ORDER
    .map((k) => axes[k])
    .filter((a): a is Axis => Boolean(a))
    .map((a) => `${a.label} ${a.straddling} of ${a.rows.length}`);
  if (straddle.length > 0) {
    parts.push(
      "How many clubs this field cannot place in one band, per axis: "
      + straddle.join(", ") + ". That is why the sets are drawn whole.");
  }
  /* WHAT THE CARD ACTUALLY DRAWS, WHICH IS WHAT THIS PARAGRAPH HAS TO
     DESCRIBE. It used to explain a block of crossed atk→def legs; that
     block is gone (2026-09-09 — "use the exact design, only with new
     ‘i’ added"), and instructions for ink that is not there read as
     though the ink were merely elsewhere on the page. It now names the
     three marks the field really does substitute, and the one
     affordance that was added. */
  parts.push(
    "WHERE THE FIELD SHOWS UP ON A CARD. The ranks pair and the dumbbell "
    + "are read on this field’s own 1–" + (axes.ovr?.rows.length ?? 0)
    + " ladder, not on two domestic tables; the ovr / atk / def trio "
    + "prints this field’s bands; and the shape chip reads them. Beside "
    + "the trio, the circled i opens the same three axes as RANKS.");
  if (data?.below_floor_note) {
    parts.push("† " + data.below_floor_note);
  }
  return parts.join("\n\n");
}

export function columnNotes(
  slug: string, rows: BoardRow[], field?: FieldRead,
  /** the column's own settlement rule, when its META carries one — used
   *  only where no row speaks for it (a column with nothing in the
   *  window), so the header's note does not vanish with the fixtures */
  metaRegTime?: string | null,
): ColumnNoteSet {
  const agreed = (pick: (r: BoardRow) => string | null | undefined) => {
    let only: string | null = null;
    for (const r of rows) {
      if (r.league !== slug) continue;   // folded in — it speaks for itself
      const s = pick(r);
      if (!s) continue;
      if (only == null) only = s;
      else if (only !== s) return null;  // they disagree — leave it per row
    }
    return only;
  };
  const fieldFailure = readFailure(field?.error);
  return {
    gap: agreed((r) => r.gap_note),
    regTime: agreed((r) => r.reg_time_note)
      ?? (rows.length === 0 ? metaRegTime ?? null : null),
    field: fieldNoteFor(field?.data),
    /* THE FAILURE IS THE COLUMN'S, because the request is. One fetch
       serves every card here, so one failure is one sentence — and it
       must be A SENTENCE. A field that could not be read leaves every
       card on its league ranks and league tiers, which is exactly what
       a competition with no field measured looks like. Naming it here
       is what keeps those two apart.

       "MUST BE A SENTENCE" IS NOW ENFORCED RATHER THAN HOPED FOR
       (2026-09-14). This carried `field.error` verbatim, which is the
       backend's own words when the backend sent words and a Python
       exception repr when it did not — the same hole the Kalshi note
       leaked a provider URL through. `readFailure` keeps prose and
       replaces machine text; see src/lib/providerFailure.ts. */
    fieldError: fieldFailure
      ? failureSentence(fieldFailure) : null,
  };
}

/** THE COLUMN'S NOTES, BEHIND ONE CIRCLE IN THE HEADER'S CHIP ROW.
 *
 *  ONE CIRCLE, NOT TWO, and the reason is what a second one would look
 *  like: two identical unlabelled `i` glyphs a few pixels apart, in a
 *  row that already carries up to four chips and is 196px wide at the
 *  board's narrowest track. A reader would have to open both to find
 *  out which is which, which costs more than reading two headed
 *  paragraphs in one panel. So the panel is sectioned instead — each
 *  note under its own heading, in the backend's own words — and a
 *  column carrying only one of them draws only that section. A column
 *  carrying NEITHER draws no circle at all, so the affordance is never
 *  an empty promise.
 *
 *  HOVER IS NOT ENOUGH ON ITS OWN. There is no hover on a phone and
 *  none from a keyboard, and this is the sentence that stops an `n/a`
 *  reading as missing data rather than as a refused comparison — the
 *  board's whole discipline rests on it, so hover-only would make it
 *  UNREACHABLE rather than tidy. It opens on hover, on focus and on
 *  tap; Escape closes it; the button carries a real accessible name
 *  naming what is inside. Same treatment `tier-read` already has, plus
 *  the two openings a pointer does not provide.
 *
 *  WHERE IT ANCHORS. The panel is positioned against THE CHIP ROW, not
 *  against the button — the same fix `TierGaps`'s `dense` mode carries,
 *  for the same two reasons. The chip row is exactly one column wide,
 *  so `left-0` + `w-[min(21rem,100%)]` starts at the column's left edge
 *  and is at most the column wide, at every track in the ladder; and
 *  `html { overflow-x: clip }` (globals.css) means an overhang would be
 *  CLIPPED, not scrollable, so "it fits" has to be structural rather
 *  than arithmetic on a breakpoint. Anchored to the 16px BUTTON instead,
 *  `100%` is 26px — measured, first try — and a fixed width would hang
 *  off whichever edge the wrapped trigger happened to land near. And the
 *  row does wrap: `top-full` is below the whole row, which the trigger
 *  cannot be inside, so it can never swallow the click that closes it
 *  (the 2026-09-07 bug in TierGaps).
 *
 *  AND IT LEADS THE ROW, rather than trailing it on `ml-auto`. Two
 *  widths have to work: this column full-width on /trivela/ucl,
 *  and ~230px on the six-column landing board. Trailing, the trigger
 *  was pushed onto a line of its own and sat 500px from the chips it
 *  belongs to — and a left-anchored panel would then open nowhere near
 *  the thing that opened it. First in the row, the trigger is beside
 *  the season chip at every width (which is where the operator asked
 *  for it: "put it ontop with the 'prior szn' label") and the panel
 *  always drops directly beneath it.
 *
 *  IT IS AN AFFORDANCE, NOT AN ALERT. Neutral line and ink at rest,
 *  accent only on hover/focus/open — the same gold `tier-read` uses to
 *  mean "this opens", which is brand, never a verdict. The traffic
 *  light stays on the numbers. */
/** THE "i" PANEL, SHARED. It was ColumnNotes' own render until the
 *  refused cards needed the same affordance: a 16px circled i that opens
 *  on hover, on focus, and pins on click, over a capped scrollable body.
 *  Two of these built separately would drift — one would learn to close
 *  on Escape and the other would not — so there is one, and the sections
 *  are the caller's.
 *
 *  A SECTION WITH NO BODY IS NOT DRAWN, and a panel with no sections
 *  renders NOTHING AT ALL rather than an empty circle: an affordance
 *  that opens onto nothing is the same lie as a hover response with
 *  nothing behind it. */
export function NotesPanel({ sections, label, idPrefix, testidOpen, testidPanel }: {
  sections: readonly { id: string; head: string; body: string; tone: string }[];
  label: string; idPrefix: string; testidOpen: string; testidPanel: string;
}) {
  const [pinned, setPinned] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const panelId = `${idPrefix}-panel`;
  if (sections.length === 0) return null;
  const open = pinned || hovered || focused;
  const shut = () => { setPinned(false); setHovered(false); setFocused(false); };
  return (
    /* `group` so HOVER IS CSS, not state. The panel used to be mounted
       only while `open`, which meant it existed solely because React was
       running — correct in the app, and completely dead anywhere the
       markup is rendered without it. Hover and keyboard-focus are now
       plain CSS on this wrapper and the panel is always in the DOM;
       `open` only adds the PINNED case, which genuinely needs state. A
       reader hovering gets the same panel either way. */
    <span className="group relative inline-flex"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onKeyDown={(e) => { if (e.key === "Escape") shut(); }}>
      <button type="button" data-testid={testidOpen}
        aria-expanded={open} aria-label={label}
        aria-describedby={open ? panelId : undefined}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onClick={(e) => {
          e.preventDefault(); e.stopPropagation();
          setPinned((x) => !x); setHovered(false); setFocused(false);
        }}
        className={`inline-flex h-[16px] w-[16px] items-center justify-center self-center rounded-full border text-[11px] font-semibold leading-none transition-colors ${
          open ? "border-accent/60 text-accent"
            : "border-line-strong text-ink-low hover:border-accent/40 hover:text-accent"}`}>
        i
      </button>
      {(
        <div data-testid={testidPanel} id={panelId} role="note"
          data-open={open ? "pinned" : "hover"}
          /* WIDTH IS THE COLUMN'S, NOT THIS 16px BUTTON'S. `min-w` plus a
             right-anchored position keeps a panel opened near the right
             edge of the board inside the viewport instead of off it. */
          className={`absolute right-0 top-[calc(100%+7px)] z-30 max-h-[min(70vh,40rem)] w-[min(22rem,80vw)] overflow-y-auto rounded-lg border border-line-strong bg-elev2 p-3 text-left text-[11px] leading-relaxed text-ink-mid shadow-xl group-hover:block group-focus-within:block ${
            open ? "block" : "hidden"}`}>
          {sections.map((s, i) => (
            <div key={s.id}>
              {i > 0 && <hr className="my-2.5 border-line" />}
              <p className={`font-mono text-[9px] uppercase tracking-[0.14em] ${s.tone}`}>
                {s.head}
              </p>
              <p data-testid={s.id} className="mt-1 whitespace-pre-line">{s.body}</p>
            </div>
          ))}
        </div>
      )}
    </span>
  );
}

function ColumnNotes({ notes }: { notes: ColumnNoteSet }) {
  const panelId = useId();
  const [pinned, setPinned] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  /* ONE LIST, AND EVERYTHING ABOUT THE PANEL IS ASKED OF IT: whether
     there is a circle at all, what the circle's accessible name says,
     and what the panel draws. Three answers that used to be three
     hand-maintained expressions over the same two booleans — which is
     exactly how a column ends up with an affordance that opens onto
     nothing, or an accessible name that does not mention the note a
     reader opened it for. */
  /* `says` NAMES THE COLUMN; `andSays` REFERS BACK TO IT. An accessible
     name listing several sections has ONE antecedent and should use it
     once — "why this column withholds gaps, and what ITS prices settle
     on", which is the phrasing this button has always had and which
     e2e/picker-blend-cup.spec.ts pins. A section read on its own still
     names the column, because on its own there is nothing to refer back
     to. Deriving the continuation by rewriting "this column's" to "its"
     would be a text substitution standing in for a decision; each
     section says both, in its own words. */
  const sections = ([
    { id: "gap-note", body: notes.gap, tone: "text-warn",
      head: "gaps withheld in this column",
      says: "why this column withholds gaps",
      andSays: null },
    { id: "reg-time-note", body: notes.regTime, tone: "text-skylive",
      head: "what the price settles on",
      says: "what this column's prices settle on",
      andSays: "what its prices settle on" },
    /* THE FAILURE ABOVE THE CONVENTION. If the field could not be read
       no card reads it, so "how to read the field on each card" would
       be instructions for a read nothing on the page performed. The
       two are mutually exclusive by construction — `fieldNoteFor`
       answers null without data, and `fieldError` is null with it — and
       the order here is what a reader meets first if that ever stops
       being true. */
    { id: "field-error-note", body: notes.fieldError, tone: "text-live",
      head: "the field could not be read",
      says: "why this column shows no field",
      andSays: "why it shows no field" },
    { id: "field-note", body: notes.field, tone: "text-accent",
      head: "how to read the field on each card",
      says: "how to read the field on each card",
      andSays: null },
    { id: "basis-note", body: notes.basis ?? null, tone: "text-ink-low",
      head: "cup · how its clubs are rated",
      says: "how this cup's clubs are rated",
      andSays: "how its clubs are rated" },
  ] as const).filter(
    (s): s is typeof s & { body: string } => Boolean(s.body));
  if (sections.length === 0) return null;
  const open = pinned || hovered || focused;
  const shut = () => { setPinned(false); setHovered(false); setFocused(false); };
  const label = sections
    .map((s, i) => (i > 0 && s.andSays ? s.andSays : s.says))
    .join(", and ");
  return (
    // NOT `relative`, deliberately — the positioning context is THE CHIP
    // ROW, which is exactly one column wide, so the panel's `100%` is
    // the column and never this 16px button (measured at 26px wide the
    // first time, which is TierGaps's dense bug in a new place).
    <span className="inline-flex"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onKeyDown={(e) => { if (e.key === "Escape") shut(); }}>
      <button type="button" data-testid="col-notes-open"
        aria-expanded={open} aria-label={label}
        aria-describedby={open ? panelId : undefined}
        /* DERIVED FROM THE SAME LIST THE PANEL DRAWS, so this cannot
           name a section the panel omits or miss one it draws — the
           handle a guard reads and the ink a reader sees are one fact. */
        data-notes={sections.map((s) => s.id.replace(/-note$/, "")).join("+")}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onClick={(e) => {
          e.preventDefault(); e.stopPropagation();
          // The click is authoritative: tapping a second time closes a
          // panel a hover is still holding open, which is the only way
          // out on a touch screen.
          setPinned((p) => !p); setHovered(false); setFocused(false);
        }}
        // NOT `font-mono`, and that is legibility rather than taste: the
        // mono lowercase i carries a serif at both ends, so at 10px in a
        // 16px circle it reads as a FIGURE ONE — checked on the rendered
        // board, beside a chip whose every glyph really is mono. The
        // sans i is a dot over a bare stem and cannot be misread. He
        // asked for "the letter i in the middle"; this is that letter.
        className={`inline-flex h-[16px] w-[16px] items-center justify-center self-center rounded-full border text-[11px] font-semibold leading-none transition-colors ${
          open ? "border-accent/60 text-accent"
            : "border-line-strong text-ink-low hover:border-accent/40 hover:text-accent"}`}>
        i
      </button>
      {open && (
        <div data-testid="col-notes" id={panelId} role="note"
          // A CAP AND A SCROLLBAR, because these are the backend's own
          // paragraphs and they are LONG — ~1,200 characters with both
          // sections, which in a 230px column is 900px of panel. Left
          // uncapped it runs off the bottom of the viewport, and the way
          // out would be to scroll the PAGE, which drags the sticky
          // header the panel is anchored to. The overflow lives inside
          // the panel instead; the pointer stays within the hover
          // container while scrolling it, so reading cannot close it.
          className="absolute left-0 top-[calc(100%+7px)] z-30 max-h-[min(70vh,40rem)] w-[min(30rem,100%)] overflow-y-auto rounded-lg border border-line-strong bg-elev2 p-3 text-left text-[11px] leading-relaxed text-ink-mid shadow-xl">
          {/* THE SECTIONS ARE DERIVED FROM THE NOTE SET, not written out
              with a divider between each hand-chosen pair. With two of
              them a `notes.gap && notes.regTime` rule for the rule
              worked; at four it is six such rules, and the one nobody
              writes is the one that ships a panel with a hairline above
              nothing. The list below is the ONLY place a note's heading
              and ink live, so a note added to `ColumnNoteSet` and left
              out of it draws nothing at all rather than drawing wrong. */}
          {sections.map((s, i) => (
            <div key={s.id}>
              {i > 0 && <hr className="my-2.5 border-line" />}
              <p className={`font-mono text-[9px] uppercase tracking-[0.14em] ${s.tone}`}>
                {s.head}
              </p>
              {/* THE SOURCE'S OWN WORDS, verbatim — not summarised and
                  not truncated. Each keeps the data-testid it carried at
                  its old address, because the claim under guard is
                  unchanged; only where it is said moved.
                  `whitespace-pre-line` so a multi-paragraph note keeps
                  its paragraphs: the field note is three of them, and run
                  together they are a wall. */}
              <p data-testid={s.id} className="mt-1 whitespace-pre-line">
                {s.body}
              </p>
            </div>
          ))}
        </div>
      )}
    </span>
  );
}

/** WHAT THE NUMBER IN A COLUMN HEADER COUNTS (operator, 2026-09-08).
 *
 *  THE COMPLAINT. "LEAGUES CUP · 0 FIXTURES", with no chips beside it
 *  and four finished matches sitting under it. Every part of that is
 *  produced by the board and the review being two payloads: the board
 *  serves no Leagues Cup row and no Leagues Cup meta — the tournament is
 *  over — while the review still carries its four finished ties, so the
 *  column exists (deliberately: a league with finished matches and no
 *  upcoming ones must not lose its column) and the header spoke only for
 *  the half of the page that has nothing.
 *
 *  MISSING IS NEVER ZERO, and this is that rule on the surface. "0
 *  fixtures" as the ONLY thing a column says, over four matches, invites
 *  the one reading that is false — that there is nothing here.
 *
 *  SO THE COUNT COUNTS WHAT THE COLUMN HOLDS. With something upcoming it
 *  is the upcoming count, unchanged and in the same words as every other
 *  column. With NOTHING upcoming — no ranked row and no refused one —
 *  and a finished list that has landed and is not empty, it is the
 *  finished count, named as finished so the two can never be read alike.
 *
 *  AND IT NEVER SPEAKS FOR A READ THAT HAS NOT LANDED. The review is a
 *  second request on its own clock: while it is in flight or after it
 *  failed, the number of finished matches is UNKNOWN, and this says
 *  nothing about it rather than reporting the zero it is currently
 *  holding. That is the same rule one layer down.
 *
 *  WHAT IT DELIBERATELY DOES NOT SAY IS "nothing upcoming". That
 *  sentence belongs to `col-empty` directly below, which already says it
 *  in full words for whichever window is set, and which is what tells a
 *  finished-only column apart from a live league having a quiet week.
 *  Two elements, one fact each. */
export function columnCountLabel(
  upcoming: number,
  finished: { known: boolean; n: number },
  /** the board payload declared no column for this competition, so it
   *  ranked none of its fixtures and there is no count to print. Added
   *  2026-09-09: "0 FIXTURES" over a competition the board was never
   *  asked about is a measured zero invented out of a question nobody
   *  put — the same defect one layer up from "0 fixtures" over four
   *  finished ties, and the reason this function exists at all. */
  boardSilent = false,
): string {
  if (upcoming === 0 && finished.known && finished.n > 0) {
    return `${finished.n} finished`;
  }
  if (upcoming === 0 && boardSilent) return "not ranked";
  return `${upcoming} fixture${upcoming === 1 ? "" : "s"}`;
}

/** DRAW THESE CHILDREN SOMEWHERE ELSE IN THE DOCUMENT, or here if there
 *  is no somewhere else.
 *
 *  A portal moves the NODES and keeps the React tree: the children stay
 *  this component's children, with its data, its state and its effects,
 *  and they exist exactly once. That is the whole reason the board's
 *  header rail is not a duplicate of the column headers — it is not a
 *  rail OF headers at all, it is where the headers went.
 *
 *  `to` is null until the rail has mounted and measured, which is also
 *  what the server renders — so the first client render matches the
 *  markup it is hydrating and the header simply relocates afterwards. */
function Slotted({ to, children }: {
  to: HTMLElement | null;
  children: ReactNode;
}) {
  return to ? createPortal(children, to) : <>{children}</>;
}

export function LeagueColumn({
  slug, meta, rows, refusals, days, dayKeys, sortFor, dayLabels, colIndex,
  review, dense = false, field, boardFloorNote, headSlot = null,
  sideways = false, tabPanel = false, national = null,
  placeholder = null, tabParity = false, noTail = false,
}: {
  slug: string;
  /** THE CUPS TAB'S EMPTY COLUMN, said the way a league's rest day is
   *  said: a dashed cell per matchday band, `<name> — <title>` over
   *  `line`. Used when the column has nothing in the window and the tab
   *  knows why (a finished edition, or a cup the board does not build
   *  yet). Null everywhere else. */
  placeholder?: { title: string; line: string } | null;
  /** THE CUPS TAB (2026-10-12, "make everything match perfectly"): the
   *  column runs the board's sort like a league column (no
   *  `COLUMN_DEFAULT_SORT`), and its "cup · rated on" fact moves into
   *  the (i) notes so the header carries the same chips as a league's.
   *  False everywhere else, where nothing changes. */
  tabParity?: boolean;
  /** No finished tail: a cup the board does not build was never read. */
  noTail?: boolean;
  /** A NATIONAL COLUMN'S OWN FACTS (the Championships board): its group
   *  tables, its stage chip and when it next plays. Null on every club
   *  column, which then renders exactly as it did. */
  national?: NationalColumn | null;
  /** absent when the payload never mentioned this league at all */
  meta?: LeagueMeta;
  rows: BoardRow[];
  refusals: BoardRefusal[];
  days: number;
  /** the BOARD's ordered matchday keys (union across every column).
   *  The page computes them once so all four columns share the same
   *  band tracks — the whole point of day-major alignment. */
  dayKeys: string[];
  /** each matchday's resolved sort — the board default or that day's
   *  override. Sorting lives on the PAGE since the C ship (2026-09-01),
   *  and this column applies what it is handed, per band — with ONE
   *  documented exception: a column in `COLUMN_DEFAULT_SORT` runs its
   *  own default WHILE what it is handed is still the board's untouched
   *  default, and says so in its header. The moment a sort is chosen,
   *  here or on a band, this column obeys it like every other. */
  sortFor: (dayKey: string) => ColumnSort;
  /** matchday labels, for the rest-day ghosts' "next" line */
  dayLabels: Record<string, string>;
  /** the column's EXPLICIT grid column at xl (1-based). Auto placement
   *  cannot be trusted here: the full-width band labels occupy rows
   *  2,4,6… across every explicit column, so an auto-placed section
   *  spanning rows 1..N fits nowhere and the grid silently creates
   *  IMPLICIT columns — four phantom 0px tracks that swallowed the band
   *  tints and unevenly sized the real ones (the glued-headers bug,
   *  2026-09-01). Explicitly placed items may overlap; that is the
   *  contract the whole band layout stands on. */
  colIndex: number;
  /** IS THE BOARD'S TRACK A SIDEWAYS SCROLLER FROM `md` UP? Handed down
   *  from the page, which writes the track's grid template from the same
   *  condition — a column placed on an explicit `--col` at a width where
   *  the track has no matching template lands on an implicit track, and
   *  that is the zero-width-columns defect `colIndex` above records, one
   *  breakpoint lower. Four-column boards and narrowed pages are `false`
   *  and keep the stacked layout they have always had below `xl`. */
  sideways?: boolean;
  /** IS THIS THE LEAGUE THE PHONE'S TAB STRIP HAS SELECTED? True only
   *  where a strip is on the page, so the `tabpanel` role always has a
   *  `tablist` to belong to. */
  tabPanel?: boolean;
  /** THIS COLUMN HAS THE BOARD TO ITSELF, so each matchday band lays its
   *  matches ACROSS the width instead of stacking them (see DENSE_GRID).
   *
   *  The page derives it from the same `columnSlugs.length === 1` that
   *  already decides the board's framing and its ranking key — NOT from
   *  `slug === "ucl"`. The Champions League is simply the first board
   *  narrowed to one column; the next one gets this for free, and a
   *  multi-league board can never acquire it by accident. */
  dense?: boolean;
  /** the finished tail's slice of this league. A SEPARATE payload on a
   *  separate fetch: the board is a 90s sweep of what is coming, the
   *  review is a long-cached read of matches that cannot change again.
   *  They render in one column, which is a rendering decision and does
   *  not make them one request. */
  review: {
    rows: ReviewRow[];
    refusals: ReviewRefusal[];
    meta?: ReviewLeagueMeta;
    back: number;
    loading: boolean;
    error: string;
    /** DID THE SWEEP COVER THIS COMPETITION AT ALL? False when the
     *  payload carries no key for it — a read that never happened, and
     *  never a measured zero. `lib/pickerReview.readHere` derives it
     *  from the payload; nothing here infers it from an empty row
     *  list, because an empty row list is what all three of the tail's
     *  states look like from here. */
    read: boolean;
    /** …and why it was not read, when the page knows. Null otherwise:
     *  a reason nobody established must not be printed as one. */
    unreadWhy: string | null;
    storeNote: string | null;
  };
  /** THE COMPETITION'S CROSS-LEAGUE FIELD — one read for the whole
   *  column, substituted into the ranks, tiers and shape of every card
   *  in it (see fieldApi.fieldFor) and, when it FAILED, named once in
   *  the header rather than eighteen times below it.
   *  Absent for a competition nobody has measured a field for, which is
   *  every league column today: the field exists to rate the entrants of
   *  a cup whose clubs come from tables that cannot be compared, and a
   *  league column's own table already does that job. */
  field?: FieldRead;
  /** THE BOARD'S OWN SENTENCE for a club the placeability floor
   *  refused (`Board.field_floor_note`). It belongs to the RESPONSE and
   *  not to this column — one constant covers every column and every
   *  axis — so the page reads it off the board once and hands it down.
   *
   *  It is threaded rather than fetched here because the alternative is
   *  a per-side copy, and a paragraph on a row is frozen onto the
   *  backend's volume by `capture_rows` on every production GET. See
   *  pickerApi.FieldSide, which says why the key is not on the side.
   *
   *  Absent for a board that predates it, and the dagger is then drawn
   *  exactly as it was. */
  boardFloorNote?: string | null;
  /** WHERE THIS COLUMN'S HEADER IS DRAWN — its slot in the board's
   *  sticky header rail, or null to draw it at the top of the column as
   *  it always was.
   *
   *  IT IS THE SAME HEADER EITHER WAY. Not a copy rendered twice: the
   *  element below is PORTALLED into the slot, so it keeps this
   *  component's own data, its own state and its own hooks, and nothing
   *  is left behind in the column. A rail holding a second, hand-kept
   *  header would be a second account of the fixture count, the season
   *  basis and the read failures — the copy that rots.
   *
   *  The page hands it over only for a board whose track is a real
   *  horizontal scroller, which is the one case where sticking inside
   *  the column cannot work (see pages/trivela/index.tsx). */
  headSlot?: HTMLElement | null;
}) {
  /* THE SEASON BASIS, DERIVED ONCE FOR THE WHOLE COLUMN. Off the rows
     this column actually holds, not off `meta` — a league whose payload
     carries no weights gets no percentage rather than a manufactured
     one, and a cup gets none by construction (see seasonSpan). */
  const span = seasonSpan(rows, meta?.kind);

  /* THE COLUMN'S CAVEATS, DERIVED ONCE — see columnNotes. Off the rows,
     like the season basis above it: a note is this column's only when
     this column's own competition emits it and its rows agree. What
     comes back is handed BOTH to the header (which draws it, once) and
     to every card (which then draws nothing), so the two can never
     disagree about who is saying it.
     The FIELD's two notes come from the same call for the same reason:
     how to read a tier set is true of every card in this column, and a
     field that failed to load is true of the column rather than of any
     fixture in it. */
  const baseNotes = columnNotes(slug, rows, field, meta?.reg_time_note);
  const notes: ColumnNoteSet = tabParity && meta?.kind === "cup"
    ? { ...baseNotes,
        basis: "A knockout tournament with no table of its own. Every club is"
          + " rated on its domestic league's table instead: "
          + (meta.rated_on ?? []).map(leagueLabel).join(" + ") + "." }
    : baseNotes;
  /* A BELOW-FLOOR VERDICT THAT HOLDS FOR EVERY SIDE IN THE COLUMN IS SAID
     ONCE (operator, 2026-09-24). Per axis, over every field-read row in
     this column: an axis where every side is below the floor carries no
     information cell by cell, so its daggers go and the header chip says
     it; an axis where even one side clears it keeps its per-cell marks,
     because there they discriminate. Derived here, never typed — a
     ratings build that clears the floor for some fields brings the
     daggers back by itself. National columns only. */
  const quietFloor: FieldAxisKey[] = !national ? [] : (["ovr", "atk", "def"] as const)
    .filter((k) => {
      const sides = rows.flatMap((r) => {
        const ax = (r.field ?? r.field_partial)?.axes?.[k];
        /* the verdict of the cut the card DRAWS: at the licensed count
           the floor is that cut's own (pickerApi.licensedRead) */
        const lic = licensedRead(ax);
        if (lic) return [{ below_floor: lic.below_floor }, { below_floor: lic.below_floor }];
        return ax ? [ax.fav, ax.opp] : [];
      });
      return sides.length > 0 && sides.every((x) => x.below_floor);
    });
  const natCtx: NationalCardCtx = { col: national, quietFloor };

  // DAY-MAJOR (operator, 2026-09-01): the matchday is the board's
  // primary structure and each band's sort — the board default or that
  // day's override — ranks WITHIN the day. Rank badges restart per day,
  // so 01 always means "this day's best under its sort".
  const byDay = dayKeys.map((k) => {
    const sort = tabParity ? sortFor(k) : columnSort(slug, sortFor(k));
    return {
      key: k,
      sort,
      modeId: (modeById(sort.mode) ?? modeById(DEFAULT_SORT.mode)!).id,
      rows: sortRows(rows.filter((r) => localDay(r.kickoff) === k), sort),
      // the day's refused fixtures. WHERE they sit and whether they carry
      // a number is `placeRefused`'s (pickerSort): between the cards
      // their kickoff falls between in KICKOFF sort, after the ranked
      // cards in every gap or book sort (they have no gap to sort on)
      refused: refusals.filter((r) => r.kickoff && localDay(r.kickoff) === k),
    };
  }).map((d) => ({ ...d, items: placeRefused(d.rows, d.refused, d.sort) }));
  /* WHAT COULD NOT BE PLACED, AND WHY — never silently dropped. A
     refusal with no kickoff, or with one outside the board's window, has
     no band to sit in. It keeps a named block rather than disappearing,
     and that block says which of the two it is. */
  const placed = new Set(byDay.flatMap((d) => d.refused));
  const undated = refusals.filter((r) => !placed.has(r));
  /* IS THIS COLUMN ON ITS OWN SORT RIGHT NOW? `columnSort` substitutes
     exactly while the control it was handed is untouched, so the same
     test answers it here — one rule, asked twice, rather than two rules
     that can disagree. Said on the surface because a column ordered
     differently from its neighbours reads as a defect to anyone who
     does not know why. */
  const ownSort = COLUMN_DEFAULT_SORT[slug];
  const runsOwnSort = Boolean(ownSort) && !tabParity
    && dayKeys.some((k) => isDefaultSort(sortFor(k)));

  /* ── THE FINISHED-ONLY COLUMN (operator, 2026-09-08) ──────────────
     Three derivations, all off what this column was actually handed.

     `nothingAhead` — no ranked row AND no refused one. A refusal is a
     fixture too (2026-09-07), so a column holding one is not empty and
     must not be described as though it were; this is deliberately the
     same test `col-empty` below applies, so the header and the body can
     never disagree about whether anything is coming.

     `finishedKnown` — the review is a SECOND request with its own
     clock and its own failure. In flight, failed, or failed for this
     league alone, the finished count is unknown; `review.rows.length`
     is 0 in all three, and reporting that as "0 finished" would be a
     failed read rendered as a measured absence.

     `boardSilent` — the board payload carried no entry for this
     competition at all. That is why this column has no season chip and
     no "cup · rated on" chip: there is no meta to draw them from, and
     an unexplained gap where every neighbour has one is what made the
     column read as broken. It is NAMED in the header now. */
  const nothingAhead = rows.length === 0 && refusals.length === 0;
  /* A NATIONAL COLUMN WITH NOTHING IN THE WINDOW BUT A KNOWN NEXT FIXTURE
     (a competition between windows) reads as a league on a rest week: a
     rest-day cell per band naming when it next plays, not one box
     saying it has nothing. */
  const restNext = nothingAhead ? national?.nextBeyond ?? null : null;
  const resting = nothingAhead && (restNext !== null || placeholder !== null);
  /* `review.read` IS PART OF "KNOWN" (2026-09-10). Without it a
     competition the sweep never covered reported a KNOWN zero here —
     the header speaking, in the operator's own words, for a read that
     did not happen. It is the same rule the three lines above already
     apply to a request in flight and a request that failed; a request
     that answered about somebody else is the third way to hold no
     measurement, and it looked exactly like the two that were caught. */
  const finishedKnown = !review.loading && !review.error && review.read
    && !review.meta?.error;
  const finished = { known: finishedKnown, n: review.rows.length };
  const boardSilent = !meta;

  /* ONE TAIL, PLACED IN ONE OF TWO TRACKS. Built here rather than twice
     below: a second copy of this call is how two renderings of one
     section begin disagreeing, and the placement is the only thing that
     differs between them. */
  const tail = (
    <ReviewTail slug={slug} back={review.back}
      rows={review.rows} refusals={review.refusals} meta={review.meta}
      loading={review.loading} error={review.error}
      read={review.read} unreadWhy={review.unreadWhy}
      storeNote={review.storeNote} />
  );

  /* ── THIS COLUMN'S UPSTREAM FAILURES, READ ONCE ────────────────────
     Every one of these arrives as a string the backend built out of a
     Python exception, and every one of them used to be printed to the
     reader as-is. `readFailure` keeps the backend's own words when they
     are prose and writes its own sentence when they are not; the raw
     text is never drawn, and goes to the console below.

     a cup member league that did not build is ABSENT, not empty, when
     every member built — so that block cannot draw a reassuring "0". */
  const colFailure = readFailure(meta?.error);
  const kalshiFailure = readFailure(meta?.kalshi_error);
  const memberFailures = Object.entries(meta?.member_errors ?? {})
    .map(([lg, raw]) => [lg, readFailure(raw)] as const)
    .filter((e): e is readonly [string, ProviderFailure] => e[1] != null);

  /* AND THE OPERATOR'S COPY, WHERE A READER DOES NOT LOOK AND HE DOES.
     "Do not print the endpoint" is not "throw the endpoint away": which
     URL, which parameters and which exception is exactly what he needs
     when a column goes quiet. The console is where `ErrorBoundary`
     already puts the error it catches, and it is not the column body. */
  /* THE RAW STRINGS ARE THE IDENTITY. A column re-renders on every sort
     change and a warning per render is a console nobody reads, so what
     the effect turns on is the set of (site, raw string) pairs and not
     the objects above, which are rebuilt on every render. Serialised to
     one string so the dependency array stays statically checkable, and
     parsed back inside — JSON rather than a delimiter, because a
     provider string is free to contain whichever delimiter was picked. */
  const announcements = JSON.stringify([
    [`${slug} column`, meta?.error ?? null],
    [`${slug} kalshi`, meta?.kalshi_error ?? null],
    [`${slug} field`, field?.error ?? null],
    ...Object.entries(meta?.member_errors ?? {})
      .map(([lg, raw]) => [`${slug} member table ${lg}`, raw]),
  ].filter(([, raw]) => Boolean(raw)));
  useEffect(() => {
    for (const [where, raw] of JSON.parse(announcements) as [string, string][]) {
      announceFailure(where, readFailure(raw));
    }
  }, [announcements]);

  // the subgrid track plan, shared with the page: row 1 header, then
  // per day a label track + a content track, then refusals, then tail.
  // ROW 1 IS STILL THE HEADER'S even when the header has been lifted into
  // the board's rail: the day bands and the rest-day ghosts are placed by
  // explicit row number off this count, and renumbering them to reclaim
  // an 8px gap would be a change to every band in every column for it.
  const trackCount = 2 * dayKeys.length + 3;

  /* ONE HUE LOOKUP FOR THE COLUMN AND ITS HEADER. `hueOf` is the single
     place a slug becomes a colour; what matters here is that the ANSWER
     is written onto the header too. A custom property inherits down the
     DOM, and a headSlot header is a child of the board's rail rather
     than of this section — so a header relying on the section's `--lg`
     would draw its league rail in nothing at all the moment it moved. */
  const hue = hueOf(slug);

  return (
    <NationalCtx.Provider value={natCtx}>
    <section data-testid="league-col" data-league={slug}
      id={`picker-col-${slug}`}
      /* ON A PHONE THIS IS THE TAB STRIP'S PANEL (2026-09-16). The board
         draws one league there and the strip is what chose it, so the
         column has to be announced as the thing that tab controls and
         has to be reachable from it — `tabIndex={0}` because a panel
         whose own content is a list of links still needs a stop of its
         own, which is what tells a keyboard reader the panel CHANGED.
         Said only when a strip exists: elsewhere this is a plain
         labelled section, exactly as it has always been. */
      {...(tabPanel
        ? { role: "tabpanel" as const, tabIndex: 0,
            "aria-label": `${leagueLabel(slug)} — the league this board is
 drawing`.replace(/\s+/g, " ") }
        : { "aria-label": `${leagueLabel(slug)} column` })}
      style={{ ["--lg" as string]: hue,
        ["--tracks" as string]: String(trackCount),
        ["--col" as string]: String(colIndex) }}
      /* `md:` PLACEMENT, ADDED 2026-09-16, and only for a board whose
         track is a sideways scroller from `md` up. A column takes its
         declared track and ROW 1 there: the track is a single row of
         columns at that width, and an explicit column with an AUTO row
         is still auto-placed vertically — sparse auto-placement never
         moves its cursor backwards, so the first rotation that left a
         slug naming a lower track than its DOM predecessor would wrap
         that column onto a second row. Measured once already, in the
         header rail, as two of eight headers 98px below the other six.
         At `xl` the subgrid below restates both and wins, because
         Tailwind emits `md:` before `xl:`. */
      /* `relative`, ADDED 2026-09-16 — AND IT IS A CONTAINMENT FIX, not
         a layout one. Tailwind's `.sr-only` is `position: absolute`, so
         a screen-reader-only span inside a column has the BODY for a
         containing block and a scrolling track cannot clip it: measured
         on the eight-column board at 810px, one such span — the LIVE
         match note in components/PickerRead.tsx — sat at x=1513 in the
         track's scroll content and stretched `documentElement.scrollWidth`
         to 1514 in an 810px viewport. The page could not actually be
         scrolled sideways, which is why it had never been seen; a guard
         that reads `scrollWidth` sees it immediately.
         LATENT SINCE THE TRACK BECAME A SCROLLER, not new here: at `xl`
         the same span escapes, and the document only stayed honest
         because La Liga happens to be the second column and lands inside
         the viewport. A column that scrolled off the right with a live
         match in it would have done this at any width.
         Every popover inside a column already carries its own `relative`
         wrapper (`NotesPanel`), so nothing's positioning moves. */
      className={`relative min-w-0 scroll-mt-16 ${
        sideways ? "md:[grid-column:var(--col)] md:[grid-row:1]" : ""
      } xl:grid xl:content-start xl:[grid-template-rows:subgrid] xl:[grid-template-columns:minmax(0,1fr)] xl:[grid-row:1/span_var(--tracks)] xl:[grid-column:var(--col)]`}>
      {/* THE HEADER FOLLOWS THE COLUMN (2026-09-07). Opaque ground, not a
          translucent one: rows scrolling underneath a see-through header
          is the same defect as a label that contradicts the numbers
          beside it.

          IT PARKS UNDER THE TOP BAR, NOT BEHIND IT. `.topbar` is
          `sticky; top:0; z-index:50` and `h-12` (globals.css), so a
          league header at `top-0` slides beneath it and is hidden by the
          one element guaranteed to be there — which is what the first
          version of this did, on a comment claiming the page had no
          fixed bar. It has one; the bar is in components/chrome.tsx, not
          on the page. `--topbar-h` is that bar's own declared height —
          h-12 PLUS its 1px border, because `top-12` alone still left this
          a pixel underneath — and z-20 keeps this under the bar and over
          the rows. `scroll-mt-16` on the section still owns where a
          jump-nav landing comes to rest.

          AND ON A SCROLLING TRACK IT LEAVES THE COLUMN ALTOGETHER
          (2026-09-15, restated). A board carrying more columns than it
          draws is a horizontal scroller at xl, and `overflow-x` forces
          `overflow-y` — so a header INSIDE the track has the TRACK for a
          scrollport, and `top: var(--topbar-h)` then measures from the
          track's own edge. It pushed every column header ~103px down its
          own column and left it there: a header that has MOVED,
          permanently, rather than one that follows.
          The first answer to that was to make it `static` and let the
          pills bar carry the wayfinding alone. The operator's answer is
          the header itself: "make the league header still going with me
          when I go down. It need to go too right under the pills." So on
          such a board the header is PORTALLED out of the scrollport into
          the page's own sticky rail (`headSlot`), where it sticks to the
          viewport like anything else and comes to rest against the
          bottom of the pills bar. The rail carries it sideways with its
          column; see useBoardLoop.
          `headSlot` is absent on a board that fits, so a four-column
          board and every narrowed page keep the sticky header exactly as
          they always had it. Below xl the columns stack, there is no
          scrollport anywhere, and so does everything else.

          THE STICKY IS WHEREVER THE HEADER ACTUALLY IS. Railed, the RAIL
          sticks and this is plain flow inside it — a second sticky here
          would be measuring from a box that is already parked. */}
      <Slotted to={headSlot}>
      {/* `data-league` SO THE HEADER CAN BE FOUND BY WHAT IT NAMES. It
          used to be found by what CONTAINED it — inside this column's
          section — and on a railed board nothing contains it but a slot.
          The league is the fact that did not move. */}
      <header data-testid="col-head" data-league={slug}
        data-railed={headSlot ? "yes" : "no"}
        style={{ ["--lg" as string]: hue }}
        className={`self-start border-b border-line bg-bs pb-3 pt-2 ${
          headSlot
            ? "min-w-0"
            : "sticky top-[var(--topbar-h)] z-20 xl:[grid-row:1]"}`}>
        {/* the league's own light — a 2px rail, wayfinding only. It is
            addressable because it is where a hue COLLISION is visible:
            two columns whose rails resolve to one colour is the defect
            that made the UCL and the Leagues Cup indistinguishable, and
            a guard has to read the painted ink rather than the token
            name to catch a fallback landing twice. */}
        <div aria-hidden data-testid="col-rail"
          className="mb-2 h-[2px] rounded-full opacity-80 [background:var(--lg)]" />
        {/* TWO LINES, DECIDED HERE RATHER THAN BY THE WIDTH. One
            flex-wrap row put the name, the basis chip and the fixture
            count in a queue, so whether the count wrapped depended on how
            long the league's NAME was: MLS kept it on line one and
            PREMIER LEAGUE pushed it to line two, in adjacent columns of
            the same board. A layout that reads as a difference between
            two leagues, and is not one.

            So the name and the count are one row that cannot wrap — the
            name truncates instead — and the basis chips take the row
            below. Every column now has the same shape whatever it is
            called, which also survives the narrower tracks a fifth
            competition brings. */}
        {/* CENTRED (operator, 2026-09-15). The name no longer takes the
            whole track with the count pinned to the far edge; the two sit
            together on one axis. `min-w-0` and the truncate stay — a long
            league name must still give way rather than push the count out
            of the column — and the count keeps `flex-none` so it is the
            name that yields, never the number. */}
        {/* THREE LINES, EACH CENTRED (operator, 2026-09-15): the name, the
            count, then the season chip. Stacking them settles the wrap
            question the old one-row layout kept losing — MLS fitted its
            count beside the name and PREMIER LEAGUE did not, so adjacent
            columns of one board had different shapes for no reason but
            the length of a word. On its own line every column looks the
            same whatever it is called, and the name gets the whole track
            before it has to truncate. */}
        <div className="flex flex-col items-center gap-y-0.5">
          {/* `tap-floor-room` WHEN THE NAME IS A LINK: the h3 truncates,
              so it clips, and a 17px-tall link's 44px hit area was cut
              back to 17px on a touch screen (the floor guards measured a
              press 18px off centre answering nothing). The room grows on
              coarse pointers only; the desktop header is unchanged. */}
          <h3 className={`w-full truncate text-center text-base font-bold uppercase tracking-[0.03em] text-ink-hi [font-family:var(--font-archivo)] [font-stretch:106%] ${
            leaguePageHref(slug) ? "tap-floor-room justify-center" : ""}`}>
            {/* THE LEAGUE'S OWN PAGE, FROM ITS NAME (Son, 2026-11-16) —
                the top bar's "Leagues" chip was removed in favour of
                this. Only leagues that have a page are links; see
                lib/leaguePages. */}
            {leaguePageHref(slug) ? (
              <Link href={leaguePageHref(slug)!} data-testid="col-head-link"
                aria-label={`${leagueLabel(slug)} page`}
                className="group/lp rounded-sm decoration-1 underline-offset-4 outline-none hover:underline focus-visible:underline focus-visible:ring-2 focus-visible:ring-accent">
                {leagueLabel(slug)}
                {/* the ↗ appears on hover (and keyboard focus) only */}
                <span aria-hidden data-testid="col-head-link-arrow"
                  className="ml-1 hidden text-ink-mid group-hover/lp:inline group-focus-visible/lp:inline">↗</span>
              </Link>
            ) : leagueLabel(slug)}
          </h3>
          {/* THE COUNT COUNTS WHAT THIS COLUMN HOLDS — see
              columnCountLabel. `data-counts` says WHICH of the three it
              is, so the header can never be read as one of the others
              by a guard or by a reader hovering it. */}
          <span data-testid="col-count"
            data-counts={nothingAhead && finished.known && finished.n > 0
              ? "finished"
              : nothingAhead && boardSilent ? "unasked" : "upcoming"}
            title={nothingAhead && finished.known && finished.n > 0
              ? `nothing upcoming in this column, and ${finished.n} match${finished.n === 1 ? "" : "es"} that already finished — they are under the dashed divider below`
              : nothingAhead && boardSilent
              ? "the board payload declared no column for this competition, so it ranked none of its fixtures — this is the absence of a ranking, not a count of zero matches"
              : undefined}
            className="font-mono text-[10px] uppercase tracking-[0.14em] tabular-nums text-ink-faint">
            {columnCountLabel(rows.length, finished, boardSilent)}
          </span>
        </div>
        {/* `relative` so the column-notes panel below hangs off THE CHIP
            ROW — one column wide, whatever the board's track count — and
            not off its own 16px trigger. See ColumnNotes. */}
        <div className="relative mt-1.5 flex flex-wrap items-baseline justify-center gap-1 empty:mt-0">
          {/* THE COLUMN'S CAVEATS, ONCE, AT THE HEAD OF THE CHIP ROW —
              "put it ontop with the 'prior szn' label" (operator). It
              leads rather than trails so the trigger is beside the
              season chip at every track width and the panel opens
              directly under it; see ColumnNotes. */}
          <ColumnNotes notes={notes} />
          {/* WHY THIS COLUMN HAS NO CHIPS — said, rather than left as a
              gap (operator, 2026-09-08). Every other column carries a
              season chip and, for a cup, a "rated on" chip; this one
              carries none, because there is no `meta` to derive either
              from — the board payload never mentions this competition.
              An unexplained blank where four neighbours have chips is
              what a reader calls broken. This is that blank, named.

              WHEN IT CAN STILL HAPPEN, since 2026-09-09. The full board
              draws exactly the columns the payload DECLARES, so on that
              route this chip is unreachable by construction. It survives
              for the narrowed routes — /trivela/ucl names its
              column itself — and it is the honest answer there: the
              competition left BOARD_COLUMNS, the board ranks none of its
              fixtures, and the page says so instead of printing a zero
              nobody measured. */}
          {boardSilent && !placeholder && (
            <span data-testid="col-no-board-entry"
              title="The board payload carried no entry for this competition at all — no season basis, no rating table, and so no ranking of its fixtures. That is the board saying NOTHING about it, which is not the same as the board measuring none."
              className="rounded border border-line-strong px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-[0.14em] text-ink-low">
              no board entry
            </span>
          )}
          {/* THE FLOOR AS A SENTENCE, OR NO SENTENCE ABOUT A FLOOR.
              These titles read "The floor is ? GP." where the column's
              meta carried no floor — a question mark standing in for a
              number, with the words around it still asserting that a
              floor exists and merely went missing. The clause is
              dropped instead, which is the only version that is true
              when there is nothing to say. */}
          {meta?.src === "prior" && (
            <span data-testid="col-season"
              {...(span ? {
                "data-season-lo": String(Math.round(span.lo * 100)),
                "data-season-hi": String(Math.round(span.hi * 100)),
                "data-season-clubs": String(span.clubs),
              } : {})}
              title={span
                ? `only ${seasonSpanLabel(span)} of this table is THIS season, across ${span.clubs} club ratings in this column — which is WHY it is rated on last season's final table.${meta.min_current_gp != null ? ` The floor is ${meta.min_current_gp} GP.` : " This column states no games-played floor."}`
                : `rated on last season's final table${meta.min_current_gp != null ? ` — min ${meta.min_current_gp} GP this season` : ", with no games-played floor stated"}`}
              className="rounded border border-warn/40 bg-warn/5 px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-[0.14em] text-warn">
              prior szn{span ? ` · ${seasonSpanLabel(span)} this szn` : ""}
            </span>
          )}
          {meta?.src === "current" && (
            <span data-testid="col-season"
              {...(span ? {
                "data-season-lo": String(Math.round(span.lo * 100)),
                "data-season-hi": String(Math.round(span.hi * 100)),
                "data-season-clubs": String(span.clubs),
              } : {})}
              title={span
                ? `${seasonSpanLabel(span)} of this table is THIS season, across ${span.clubs} club ratings in this column — the rest is last season's final table, blended on k=${meta.blend_k ?? SEASON_BLEND_K}.${meta.min_current_gp != null ? ` Every club here has at least ${meta.min_current_gp} games played.` : " This column states no games-played floor."}`
                : "rated on this season's table — every club has enough games played"}
              className="rounded border border-accent/40 bg-accent/5 px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-[0.14em] text-accent">
              {span ? `${seasonSpanLabel(span)} ` : ""}this szn
              {/* THE FLOOR, OR THE FACT THAT THE COLUMN DID NOT STATE
                  ONE. `min — GP` read as a games-played floor whose
                  number was missing; what it actually meant is that
                  this column's meta carried no floor at all. A dash in
                  the middle of a phrase is the worst form of the
                  absence: the surrounding words go on asserting there
                  is a minimum. So the phrase itself changes rather than
                  one token inside it. */}
              {meta.min_current_gp != null
                ? <> · min {meta.min_current_gp} GP</>
                : <> · no gp floor stated</>}
            </span>
          )}
          {/* THE NATIONAL COLUMN'S HEADER CHIPS, in the season chip's
              place and style: the stage (derived — see
              pickerApi.nationalColumn), and a universal below-floor
              verdict said once for the column (see `quietFloor`). */}
          {national?.stage && (
            <span data-testid="col-stage" title={national.stage.title}
              className="rounded border border-accent/40 bg-accent/5 px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-[0.14em] text-accent">
              {national.stage.text}
            </span>
          )}
          {quietFloor.length > 0 && (
            <span data-testid="col-floor" data-axes={quietFloor.join(",")}
              title={boardFloorNote ?? "below the placeability floor on these axes for every team in this column"}
              className="rounded border border-line-strong px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-[0.14em] text-ink-low">
              {quietFloor.join("/")} †
            </span>
          )}
          {meta?.kind === "cup" && !tabParity && (
            <span data-testid="col-cup"
              title="a knockout tournament with no table of its own — every club is rated on its domestic league's table instead"
              className="rounded border border-line-strong px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-[0.14em] text-ink-low">
              cup · rated on{" "}
              {(meta.rated_on ?? []).map(leagueLabel).join(" + ")}
            </span>
          )}
          {runsOwnSort && ownSort && (
            <span data-testid="col-own-sort" data-mode={ownSort.mode}
              /* WHICH GAPS, SAID PLAINLY — because there are TWO SETS
                 AND THEY ARE NOT THE SAME NUMBERS.
                 This read "`${mode}` is derived from the tier gaps", as
                 though there were one such thing. The ordering reads
                 `row.tier_gaps` / `row.shape`: the WITHIN-LEAGUE
                 quintiles the board has always carried. The cards below
                 draw `PickerRead.effectiveRead`, which prefers
                 `block.axes[k].tier_gap` and the block's own `shape`
                 wherever the row carries a FIELD block — the
                 competition's own N-club ladder, a different
                 measurement on a different population. On a
                 field-rated row those two disagree, so this column's
                 default ordering came from numbers that appear on no
                 card in it, under a sentence telling the reader the
                 order was derived from the gaps they could see.
                 THE ORDER IS LEFT EXACTLY AS IT WAS and the SENTENCE is
                 corrected. Re-pointing the sort at the field gaps would
                 silently change what the operator sees first on a live
                 column — a bigger, quieter change than the one being
                 fixed, and not one a renderer gets to make on its own.
                 The mismatch is now visible, which is what makes it
                 possible to decide. */
              title={`Nearly every fixture in this column pairs two different domestic leagues, and the board refuses to subtract one league's table from another's — 2.0 ppg in one league is not 2.0 ppg in another. What survives a change of scale is the tier, and ${ownSort.mode} is derived from each row's WITHIN-LEAGUE tier gaps. Note that a card showing the competition's own field ranks draws its trio from the FIELD's gaps instead, which are a different measurement on a different population — so on those rows the number you see is not the number this column ordered on. Choose any sort above and this column follows the board like the others.`}
              className="rounded border border-line-strong px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-[0.14em] text-ink-low">
              sorted on {ownSort.mode} · this column
            </span>
          )}
        </div>

        {/* ── THREE FAILURES, AND NOT ONE OF THEM PRINTS WHAT THE
            PROVIDER SAID (2026-09-14). Each of these carried a raw
            string straight onto the page; the Kalshi one is the defect
            that was caught, on the live La Liga column:

              kalshi unavailable — 429 Client Error: Too Many Requests
              for url: https://api.elections.kalshi.com/trade-api/v2/…

            The reader cannot act on any of that, and an internal
            endpoint with its query string should not be on a public
            page at all. THE ABSENCE IS STILL NAMED — that is the whole
            point of these three boxes and none of them is quieter than
            it was. What changed is that the words are now a sentence:
            the provider named, the reason in plain language, the status
            kept because a reader CAN act on a 429. The untouched
            provider string goes to the console instead, which is where
            an operator looks. See src/lib/providerFailure.ts. */}
        {colFailure && (
          <div data-testid="col-error"
            className="mt-2 rounded-md border border-live/30 bg-live/5 px-2.5 py-2">
            <p className="font-mono text-[11px] leading-relaxed text-live">
              {leagueLabel(slug)} could not be read — {failureSentence(colFailure)}.
            </p>
            <p className="mt-1 text-[11px] leading-relaxed text-ink-low">
              This league could not be rated and contributes no fixtures.
              The failure costs this column, not the board.
            </p>
          </div>
        )}
        {memberFailures.length > 0 && (
          <div data-testid="col-member-errors"
            className="mt-2 rounded-md border border-warn/30 bg-warn/5 px-2.5 py-2">
            <p className="font-mono text-[11px] leading-relaxed text-warn">
              {memberFailures.length} of {(meta?.rated_on ?? []).length} member
              tables did not load — rated on{" "}
              {(meta?.rated_on_built ?? []).map(leagueLabel).join(" + ")
                || "no member league"}
            </p>
            <ul className="mt-1 space-y-0.5">
              {memberFailures.map(([lg, f]) => (
                <li key={lg} className="font-mono text-[10.5px] text-ink-low">
                  {leagueLabel(lg)} — {failureSentence(f)}
                </li>
              ))}
            </ul>
            <p className="mt-1 text-[11px] leading-relaxed text-ink-low">
              Clubs rated in those leagues have no table to stand on, so
              their fixtures are refused by name below rather than rated on
              a guess. This costs those clubs, not the column.
            </p>
          </div>
        )}
        {kalshiFailure && (
          <p data-testid="col-kalshi-error"
            className="mt-2 font-mono text-[11px] leading-relaxed text-warn">
            Kalshi prices could not be read — {failureSentence(kalshiFailure)}.
            Prices are annotation here, so every fixture below is still
            ranked and listed.
          </p>
        )}

        {/* Sorting moved to the PAGE with the C ship (2026-09-01): one
            board default in the command bar, a per-day override on each
            matchday band. This column applies what it is handed, except
            while the control is untouched and this column has a default
            of its own — the `col-own-sort` chip above names that case,
            and `columnSort` is where the rule lives. */}

      </header>
      </Slotted>

      {/* ── MATCHDAY BANDS. Each day owns a shared subgrid track, so a
          date's fixtures sit at the same height in every column — the
          alignment the operator asked for. The band's date is drawn
          once, full-width, by the page (xl); below xl each column keeps
          its own compact divider so a stacked layout still says the
          date. A day this league does not play leaves its track to the
          columns that do. */}
      {byDay.map(({ key, rows: dayRows, modeId, refused, items }, di) => {
        if (dayRows.length === 0 && refused.length === 0) {
          // A REST DAY IS SAID, NOT LEFT BLANK (draft C, shipped): the
          // empty track gets a quiet cell naming the league's next
          // fixture, so a hole reads as schedule, not absence of data.
          // Only when the league plays elsewhere in the window — a fully
          // empty column keeps its own louder empty-state below — and
          // only at xl, where the aligned matrix exists.
          if (rows.length === 0 && refusals.length === 0 && !resting) return null;
          const next = byDay.slice(di + 1)
            .find((d) => d.rows.length > 0 || d.refused.length > 0);
          return (
            <div key={key} data-testid="rest-day" data-day={key}
              {...(placeholder && nothingAhead ? { "data-placeholder": "yes" } : {})}
              style={{ ["--r" as string]: String(3 + 2 * di) }}
              className="hidden min-h-[52px] flex-col justify-center gap-0.5 rounded-[10px] border border-dashed border-line px-3 py-2.5 xl:flex xl:self-start xl:[grid-row:var(--r)]">
              <span className="font-mono text-[9.5px] uppercase tracking-[0.1em] text-ink-faint">
                {leagueLabel(slug)} — {placeholder && nothingAhead ? placeholder.title : "rest day"}
              </span>
              <span className="font-mono text-[9.5px] text-ink-low">
                {placeholder && nothingAhead ? placeholder.line : next
                  ? `next · ${(dayLabels[next.key] ?? next.key).toLowerCase()}`
                  : restNext
                    ? `next · ${dayLabel(restNext).toLowerCase()}`
                    : "no more fixtures in window"}
              </span>
            </div>
          );
        }
        // The day's cards, in the day's sorted order. RANK IS ASSIGNED
        // HERE, before the layout sees them, so it is the same number in
        // a stack and in a grid: 01 is this day's best under its sort,
        // and grid flow being row-major keeps it top-left.
        const cards = (
          <>
            {items.map((it, i) => it.kind === "row"
              ? (
                <RowCard key={`${it.row.league}-${it.row.event_id}`}
                  row={it.row} rank={it.rank}
                  modeId={modeId} clubCount={meta?.clubs ?? 0}
                  colSrc={meta?.src} dense={dense} hoisted={notes}
                  field={field} boardFloorNote={boardFloorNote}
                  asOf={meta?.ratings_as_of ?? meta?.field?.ratings_as_of ?? null} />)
              : (
                <RefusalCard key={`ref-${it.r.event_id ?? it.r.club}-${i}`}
                  r={it.r} col={slug} dense={dense} rank={it.rank} />))}
          </>
        );
        return (
          <div key={key} data-testid="day-track" data-day={key}
            style={{ ["--r" as string]: String(3 + 2 * di) }}
            className="mt-3 space-y-3 xl:mt-0 xl:self-start xl:pb-4 xl:[grid-row:var(--r)]">
            {/* `xl:sr-only`, NOT `xl:hidden` (audit W10-A11Y-02): at xl the
                date is drawn once in the full-width day band, which sits
                AFTER every column in the DOM — hidden here, a screen
                reader met every card with no date. Out of sight, still in
                reading order. */}
            <div data-testid="day-divider"
              className="flex items-center gap-2 xl:sr-only">
              <span className="font-mono text-[9px] uppercase tracking-[0.16em] text-ink-low">
                {dayLabel((dayRows[0] ?? refused[0]).kickoff!)}
              </span>
              <span aria-hidden className="h-px flex-1 bg-line" />
            </div>
            {/* The divider above and the reason below stay OUTSIDE the
                grid, full width: a date and a paragraph of explanation
                are not matches and must not take a match's track. */}
            {dense
              ? <div data-testid="day-grid" className={DENSE_GRID}>{cards}</div>
              : cards}
          </div>
        );
      })}
      {/* ── A COLUMN WITH NOTHING AHEAD OF IT (operator, 2026-09-08) ──
          The empty state AND the finished tail, together, in the FIRST
          content track.

          The tail's home is the last track, under every matchday and
          every refusal, so a league's forward story finishes before its
          backward one starts. With nothing ahead there is no forward
          story: the last track is then a thousand pixels of nothing
          below this box, and the tail was landing at the very foot of
          the whole board — a faint two-line toggle under a screen of
          void, which is exactly what "0 FIXTURES and an empty column"
          looked like. "Last in the column" and "row 3" are the same
          place when the rows above are empty, so the tail moves up to
          meet the sentence that names it rather than the sentence
          pointing a long way down.

          ONE grid item, not two at the same row: explicitly placed
          items may overlap, and `col-empty` and the tail would have
          been drawn on top of each other. */}
      {/* …AND BELOW `xl`, where rest days are not drawn, the same cell
          once, so a phone's column reads as a schedule rather than an
          empty box. */}
      {resting && (() => {
        const restCell = (
        <div data-testid="rest-day" data-day="next"
          {...(placeholder ? { "data-placeholder": "yes" } : {})}
          className={`mt-3 flex min-h-[52px] flex-col justify-center gap-0.5 rounded-[10px] border border-dashed border-line px-3 py-2.5 ${
            /* with no matchday bands on the board at all there is no
               per-band cell at xl, so this one is the xl cell too */
            byDay.length > 0 ? "xl:hidden" : ""}`}>
          <span className="font-mono text-[9.5px] uppercase tracking-[0.1em] text-ink-faint">
            {leagueLabel(slug)} — {placeholder ? placeholder.title : "rest day"}
          </span>
          <span className="font-mono text-[9.5px] text-ink-low">
            {placeholder ? placeholder.line
              : `next · ${dayLabel(restNext!).toLowerCase()}`}
          </span>
        </div>
        );
        /* WITH NO MATCHDAY BANDS ON THE BOARD the last track IS row 3, so
           this cell and the finished tail would both claim it — and two
           items explicitly placed on one row of a single-column subgrid
           do not overlap: the second is auto-placed into an IMPLICIT
           column beside it. That squeezed the cell to two thirds of the
           column and drew the tail in the leftover third, which read as
           a gap between the columns (Nations, 2 of 3 drawn, 2026-10-12).
           So here they are ONE grid item, as the nothing-ahead slot below
           already is. e2e/board-columns-no-gap.spec.ts. */
        if (byDay.length > 0) return restCell;
        return (
          <div data-slot="tail-track" data-at="head"
            className="xl:self-start xl:[grid-row:3]">
            {restCell}
            {!noTail && tail}
          </div>
        );
      })()}
      {nothingAhead && !resting && (
        <div data-slot="tail-track" data-at="head"
          style={{ ["--r" as string]: "3" }}
          className="mt-3 xl:mt-0 xl:self-start xl:[grid-row:var(--r)]">
          {!meta?.error && (
            // an empty column SAYS SO — a failed league (above) is a
            // different fact and must not be dressed as a quiet weekend
            <div data-testid="col-empty"
              data-holds={finished.known && finished.n > 0
                ? "finished" : boardSilent ? "unasked" : "nothing"}
              className="rounded-xl border border-line p-4">
              {/* MISSING IS NEVER ZERO, AND THIS IS WHERE IT WOULD HAVE
                  BEEN (2026-09-09). "No X fixtures in the next 7 days"
                  is a MEASURED absence — the board looked over that
                  window and found none. When the board payload never
                  declared this competition, nothing was measured over
                  any window: there is no ranking, no rating table and
                  no fixture list here to be empty. Printing the
                  measured sentence anyway is how /trivela/ucl
                  would have said "no Champions League fixtures in the
                  next 7 days" over a week holding eighteen of them, the
                  moment the competition left BOARD_COLUMNS. */}
              <p className="text-sm text-ink-mid">
                {boardSilent
                  ? `The board carries no column for ${leagueLabel(slug)},`
                    + " so it ranked none of its fixtures. This is not a"
                    + " count of them."
                  : `No ${leagueLabel(slug)} fixtures in the next ${days} `
                    + `day${days === 1 ? "" : "s"}.`}
              </p>
              {/* AND THEN WHAT THIS COLUMN DOES HAVE. Two states share
                  this box and they mean opposite things: a live league
                  having a quiet week, which is the sentence above and
                  nothing more, and a column whose entire content is the
                  finished list under it. Said here, at the top, where
                  the reader already is.
                  `finished.known` gates it: while the review is in
                  flight or after it failed there is no count to state,
                  and this box claims nothing about a read that has not
                  landed. */}
              {finished.known && finished.n > 0 && (
                <p data-testid="col-empty-finished"
                  className="mt-2 text-sm leading-relaxed text-ink-low">
                  <span className="text-ink-mid">
                    {finished.n} finished in the last {review.back}{" "}
                    day{review.back === 1 ? "" : "s"}
                  </span>
                  , directly below
                  {boardSilent
                    ? " — and that is the whole of what the board has to"
                      + " say here, because it carries no column for this"
                      + " competition at all."
                    : "."}
                </p>
              )}
            </div>
          )}
          {tail}
        </div>
      )}

      {undated.length > 0 && (
        <div data-testid="refusals"
          style={{ ["--r" as string]: String(2 + 2 * dayKeys.length) }}
          className="mt-4 self-start rounded-xl border border-warn/25 bg-warn/5 p-3 xl:mt-4 xl:[grid-row:var(--r)]">
          <Eyebrow tone="warn">
            refused · no date · {undated.length} fixture{undated.length === 1 ? "" : "s"}
          </Eyebrow>
          {/* THE ONLY REFUSALS LEFT DOWN HERE are the ones with nowhere
              else to go: the payload carried no kickoff for them, or one
              outside the board's window. Saying WHICH matters — a missing
              kickoff is a gap in the feed, and neither is "we hid it". */}
          <p className="mt-1.5 font-mono text-[10px] leading-relaxed text-ink-low">
            no kickoff on the payload, or a kickoff outside the next{" "}
            {days} day{days === 1 ? "" : "s"} — so there is no matchday
            band to draw these in. Every other refused fixture is on its
            own date above.
          </p>
          {/* Undated refusals lay across the same tracks the matchdays
              use when the board is dense — a block of them stacked full
              width under a six-up grid reads as a different surface. */}
          <div className={dense ? `mt-2 ${DENSE_GRID}` : "mt-2 space-y-2"}>
            {undated.map((r, i) => (
              <RefusalCard key={`${r.event_id ?? r.club}-${i}`} r={r} dated={false}
                col={slug} dense={dense} />
            ))}
          </div>
        </div>
      )}

      {/* ── the finished tail ──────────────────────────────────────────
          Last in the column, after the upcoming fixtures AND after the
          refusals that belong to them, so this league's forward story is
          complete before the backward one starts. A column with nothing
          ahead of it has already drawn this, up in the first track — see
          above; it is ONE element either way, never two. */}
      {(!nothingAhead || (resting && byDay.length > 0)) && !noTail && (
        <div className="xl:self-start xl:[grid-row:var(--r)]"
          style={{ ["--r" as string]: String(3 + 2 * dayKeys.length) }}
          data-slot="tail-track" data-at="foot">
          {tail}
        </div>
      )}
    </section>
    </NationalCtx.Provider>
  );
}
