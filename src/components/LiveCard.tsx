// THE LIVE SECTION — the matches under way, above the ranked board.
//
// Fed by GET /api/bet-suggester/watched-strip, the same read
// components/WatchedStrip.tsx polls (lib/suggesterApi.ts's
// `api.watchedStrip`, operator-gated, 15s). This surface draws a CARD
// per match where the strip draws a ledger; the two answer different
// questions off one payload and neither is a rewrite of the other.
//
// WHAT THIS SECTION IS NOT: RANKED. The board below it is ranked, says
// so in its heading, and prints 01/02/03 down each column. Nothing here
// is ordered by interest, quality or size — the page order is KICKOFF —
// and the frame says so on its own rule, because a grid of cards
// underneath a ranked board is otherwise read as more of the same.
//
// ---------------------------------------------------------------------
// THE FLIP, AND WHAT IT TURNS.
//
// ONE BLOCK TURNS: `live stats`, and only that. Turning the whole card
// took the scoreboard with it, so the score and the clock vanished
// exactly while the operator was reading the other side of a match in
// play — and it forced a choice between printing the head on both faces
// or losing it. `live stats` is the one block with a prematch
// counterpart, and everything the match is doing right now stays put
// around it. Both faces share ONE grid cell, so the block is as tall as
// the taller of them and neither can be clipped.
//
// THE BACK IS THE BOARD'S OWN CARD, NOT A SECOND READ OF IT. It renders
// `PickerColumn.RowRead` — the very component the ranked columns render:
// the two team lines with their filled/hollow pips, the venue badge and
// the form strips, the sort anchor as a 20px number with its label
// beneath, the rank dumbbell, Stage 1 and Stage 2 — plus
// `PickerRead.KalshiCell` for the book. Nothing here restyles any of it.
// The first draft of this card hand-rewrote that read in bespoke CSS and
// the operator rejected exactly that, by name: two layouts for one read
// is how two surfaces begin disagreeing about one fixture, and the copy
// drifts silently because nothing ever renders them side by side.
//
// ---------------------------------------------------------------------
// WHAT THIS PAYLOAD ACTUALLY CARRIES, AND WHAT IT DOES NOT.
//
// The blocks below were designed against the draft and then measured
// against the wire. Some of them have data and some do not, and the ones
// that do not REFUSE BY NAME rather than drawing a plausible number:
//
//   HAS IT   the tape age (derived from `state.captured_at` against the
//            envelope's `generated_at`, and since 2026-09-11 the PRESS
//            that takes a new row — see THE AGE IS ALSO THE PRESS), the
//            score and the minute, the four live-read components per
//            side, the held position;
//            since 2026-09-07, one MATCH STATE per side (`states`,
//            backend card.live_states), which refuses by name on a row
//            without possession or without shot counts; and, wired the
//            same day, the MODEL PROBABILITY TRIPLE beside the DE-VIGGED
//            MARKET TRIPLE (`model_v_market`, backend
//            card.live_model_v_market), plus the same engine solved on
//            the rates the match has moved (`model_live`).
//   HAS IT NOT  crests and club colours (no provider on this plane sends
//            either — see lib/teamColors.clubColors); yellow and red
//            CARD COUNTS; a tilt / momentum / events-per-minute figure.
//
// THIS LIST IS THE FILE'S SECOND CLAIM ABOUT ITSELF, and the first one
// is the block that does the work. It said the two triples were absent
// while MODEL V MARKET, six hundred lines below, said "WIRED 2026-09-07
// … the bars are drawn from it": the header was simply not edited when
// the wiring landed. Two sentences in one file saying opposite things is
// a defect this repo has now shipped three times. When a block's data
// arrives or goes, this list is part of the change.
//
// "HAS IT" IS NOT "ALWAYS DRAWS IT". The two triples are read
// DEFENSIVELY off the match rather than typed onto `WatchedMatch`,
// because the route emits them per match and a payload can carry
// neither — that case is the named absence `live-model-absent`, not an
// empty bar. Present on the wire, refusable on the row.
//
// A REFUSAL IS DRAWN, NEVER LEFT BLANK, and the two kinds are drawn
// differently: a ROUTINE ABSENCE is a quiet faint line, the way the
// board writes `no kalshi event` for a fixture that was simply never
// listed; a REFUSAL THAT HAD TO BE MADE gets a bordered band. A red
// card and a failed tape read are the second kind, and so is the
// composite the live read forbids by name.
//
// MISSING IS NEVER ZERO, anywhere on this card. A score the tape did
// not send is `—`, not `0`; a component not read this tick draws no bar
// at all rather than a bar at the floor; a withdrawn position figure
// carries the code that withdrew it.
import {
  useCallback, useEffect, useMemo, useRef, useState,
} from "react";
import { fmtDate } from "../lib/matchday";
import {
  BoardRow, LeagueMeta, leagueLabel, liveCompLabel,
} from "../lib/pickerApi";
import {
  LiveReadComponentPayload, STATE_ABSENT_WORDS, TapeNowResult,
  WatchedMatch, WatchedPosition, api, readMatchClock,
  readMatchStates, readSilence, standingAt,
} from "../lib/suggesterApi";
import { OFFLINE_ANSWER } from "../lib/backendOffline";
import { useWatchedStrip } from "../lib/watchedStripFeed";
import { clubColors } from "../lib/teamColors";
import { CrestImage } from "./CrestImage";
import ErrorBoundary from "./ErrorBoundary";
import { ScoreAnnouncer } from "./ScoreAnnouncer";
import { RowRead, hueOf } from "./PickerColumn";
import { KalshiCell } from "./PickerRead";
import { useWatchToken } from "./WatchDeclaration";
import { tapeVerdictOf } from "../lib/tapeVerdict";
import { notYetCertain } from "../lib/runningCertainty";

// THE POLL IS NOT THIS FILE'S ANY MORE, and `POLL_MS` has gone with it.
//
// This constant and WatchedStrip's copy of it ran TWO timers against
// one operator-gated route: measured on production 2026-09-11, two
// requests per 15s cycle, ~139KB each, 2.4s out of phase — and, worse
// than the bandwidth, the strip and these cards drew two independent
// reads of one moving match as a single screen. The cadence, the
// ordering guard and the read's ceiling now live in
// lib/watchedStripFeed.ts, where the note about what the collector's
// own interval is (the BACKEND'S number, not this file's to restate)
// has moved with them.

/** FOUR ACROSS, TWO ROWS, AND THEN A SECOND PAGE. Four because the
 *  ranked board below is four columns and a live grid on a different
 *  rhythm reads as a different page rather than the same one; two rows
 *  because past that the section stops being something taken in at once
 *  and becomes something scrolled. A ninth live match starts page two. */
export const LIVE_PAGE_SIZE = 8;

// ---------------------------------------------------------------------
// THE AGE OF THE TAPE
//
// THE ONE NUMBER THAT SAYS WHETHER ANYTHING BELOW IT IS CURRENT. The
// provider's minute keeps looking healthy long after a feed stops, so a
// card showing 67' and nothing else is making a claim it cannot support.
// It is NEVER omitted and never blank: a fixture whose tape read failed
// says so in the same slot.
//
// DERIVED, BECAUSE NO FIELD CARRIES IT. The payload sends capture
// CLOCKS, not ages — `state.captured_at` on the match and `generated_at`
// on the envelope — so the age is the distance between them. It is
// measured against the ENVELOPE and never against this browser's clock:
// a laptop whose time is off would otherwise report a stale tape on a
// current read, or worse, a fresh one on a dead feed.
// ---------------------------------------------------------------------

export function tapeAgeSeconds(
  m: WatchedMatch, generatedAt: string | undefined,
): number | null {
  const at = m.state?.captured_at;
  if (typeof at !== "string" || at === "") return null;
  if (typeof generatedAt !== "string" || generatedAt === "") return null;
  const t = Date.parse(at), g = Date.parse(generatedAt);
  if (!Number.isFinite(t) || !Number.isFinite(g)) return null;
  return Math.max(0, Math.round((g - t) / 1000));
}

/** The words for that slot, and there are ALWAYS words.
 *
 *  `dead` is not "old" — it is "this figure is not a measurement", which
 *  is why a failed read and an unreadable clock share it and a merely
 *  large age does not. Nothing here decides that 40s is too old: no
 *  ceiling for this surface has been measured, so none is asserted. */
export function tapeWords(m: WatchedMatch, generatedAt: string | undefined):
    { text: string; dead: boolean } {
  if (tapeVerdictOf(m) === "failed") {
    return { text: "tape read failed", dead: true };
  }
  const s = tapeAgeSeconds(m, generatedAt);
  if (s == null) {
    return {
      text: tapeVerdictOf(m) === "no_row" ? "no tape row" : "tape age unread",
      dead: true,
    };
  }
  return { text: `tape ${s}s`, dead: false };
}

// ---------------------------------------------------------------------
// THE AGE IS ALSO THE PRESS
//
// SON'S WORDS: "make tape every 30s and a button to tape now, you can
// make the tape button with the seconds display right on it" — so the
// readout above is not joined by a button, it BECOMES one. The number
// the operator is already looking at when he decides the tape is too
// old is the thing he presses.
//
// THE PRESS IS A SWEEP, NOT A TAPE OF THIS FIXTURE. POST
// /api/admin/live/tape-now takes a row for the declared set and answers
// with what it swept; the button sits on a card because that is where
// the age is, and the answer it prints is the WHOLE answer — every
// refusal, each named with the fixture it is about. Showing only this
// card's own refusal would let one card imply the sweep did more than
// it did.
//
// A REFUSAL HERE IS AN ANSWER, AND IS DRAWN AS ONE. Pressed inside the
// backend's own floor, the route answers 200 with `swept: 0`, a named
// refusal and `next_allowed_at`. It is not a failure, so it gets no
// warn ink and no traffic light: the colour on this card means "this
// figure is not a measurement", and "I heard you, and it is too soon"
// is a measurement of exactly the thing it was asked about. Only an
// answer that is not a sweep report at all (`ok: false`) takes warn.
//
// NOTHING HERE INVENTS A SENTENCE. Every word below is a field name or
// a string the backend sent; the numbers are the payload's, including
// `min_interval_seconds`, which is the cadence floor and is READ rather
// than typed — the period is the backend's to set and it has just
// changed, which is the whole reason this control exists.
// ---------------------------------------------------------------------

/** The clock on an ISO stamp, AS THE BACKEND SENT IT.
 *
 *  No conversion to the viewer's zone and no arithmetic against the
 *  viewer's clock. `tapeAgeSeconds` above already refuses to measure
 *  the tape against this browser's time, for the reason written there;
 *  a countdown to `next_allowed_at` would be the same mistake with a
 *  bigger number on it, and a laptop an hour out would confidently
 *  report a floor that had already elapsed. A stamp that is not the
 *  shape this expects comes back WHOLE rather than sliced — an
 *  unrecognised value is never quietly reshaped into a plausible one. */
export function utcClock(iso: string): string {
  const m = /T(\d{2}:\d{2}:\d{2})/.exec(iso);
  return m ? `${m[1]}Z` : iso;
}

/** WHAT THE CARD SAYS ABOUT A PRESS.
 *
 *  IT NOW SAYS THE 401/403 ITSELF (2026-09-15). This returned `null` for
 *  those two, and the reason was sound while it held: WatchedStrip was
 *  mounted on this same page, against this same gate, with this same
 *  token, and already drew the refusal with its status and the backend's
 *  own sentence. A second copy would have been the page saying one thing
 *  twice.
 *
 *  THE STRIP CAME OFF THIS PAGE, and the silence outlived its reason. An
 *  operator whose token is refused pressed a button and read NOTHING —
 *  the blank that says "nothing is live" when what happened is "you were
 *  not allowed to ask", which is the single failure this whole surface
 *  is built against. A suppression that depends on a neighbour has to
 *  die with the neighbour.
 *
 *  So the gate is named here, with its status, like every other answer.
 *  If the strip is ever mounted beside this again, THAT is when to
 *  reconsider — and the duplication will be visible rather than the
 *  silence being invisible.
 *
 *  Exported for the guard: these are the only words this control has,
 *  and a spec that retyped them would be checking a copy of itself. */
export function tapeAnswerLines(r: TapeNowResult): string[] {
  if (!r.ok) {
    // NAMED BY ITS CODE where there is one — `proxy_unreachable` and
    // `proxy_body_unreadable` are the two this repo's own proxy
    // authors, and they mean opposite things about whether the sweep
    // was ever asked for. With no code the STATUS is the name, because
    // the alternative is a sentence nobody upstream wrote.
    const named = r.code !== "" ? r.code
      : r.status == null ? "nothing answered the press"
      : `the press answered ${r.status}`;
    return [r.said !== "" ? `${named} — ${r.said}` : named];
  }
  const b = r.body;
  const num = (v: unknown): v is number =>
    typeof v === "number" && Number.isFinite(v);
  // `swept` is the one field postTapeNow proves before calling this a
  // sweep report, so it is printed rather than guarded. The rest are
  // checked: a field the backend did not send is left OFF the line, and
  // never rendered as a zero or as the word `undefined`.
  const head = [`swept ${b.swept}`];
  if (num(b.rows_written)) head.push(`${b.rows_written} rows written`);
  if (num(b.min_interval_seconds)) {
    head.push(`min interval ${b.min_interval_seconds}s`);
  }
  const lines = [head.join(" · ")];
  const when: string[] = [];
  if (typeof b.captured_at === "string" && b.captured_at !== "") {
    when.push(`captured_at ${utcClock(b.captured_at)}`);
  }
  // WHEN THE NEXT ONE IS ALLOWED, off the field that carries it. The
  // REASON it is not allowed yet is the refusal's own sentence, printed
  // below in the backend's words; this is the stamp beside it.
  if (typeof b.next_allowed_at === "string" && b.next_allowed_at !== "") {
    when.push(`next_allowed_at ${utcClock(b.next_allowed_at)}`);
  }
  if (when.length > 0) lines.push(when.join(" · "));
  for (const x of Array.isArray(b.refusals) ? b.refusals : []) {
    const code = typeof x?.code === "string" && x.code !== ""
      ? x.code : "refusal";
    const fx = num(x?.fixture_id) ? ` · fixture ${x.fixture_id}` : "";
    const why = typeof x?.reason === "string" && x.reason !== ""
      ? ` — ${x.reason}` : "";
    lines.push(`${code}${fx}${why}`);
  }
  return lines;
}

/** The press, its flight, and the answer it is still showing.
 *
 *  THE FLIGHT GUARD IS A REF, NOT THE STATE. `disabled` stops a second
 *  click and a ref stops everything else — a repeat key, a synthetic
 *  event, a second call from a stale closure — because the state a
 *  closure captured is the state at its last render and a write route
 *  must not be fired twice on the strength of that.
 *
 *  THE RE-READ FIRES ON A ROW, not on a press. `rows_written > 0` is
 *  the condition under which there is something new for the strip to
 *  show; a sweep that wrote nothing has nothing to re-read for, and
 *  that read is operator-gated and scans the whole snapshot table (see
 *  the cadence note in lib/watchedStripFeed.ts, which is where both
 *  components' poll constants went). A press that changed nothing must
 *  not cost one. */
function useTapePress(token: string, onTaped: () => void) {
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<TapeNowResult | null>(null);
  const flight = useRef(false);
  const alive = useRef(true);
  useEffect(() => () => { alive.current = false; }, []);
  const press = useCallback(async () => {
    if (flight.current || token === "") return;
    flight.current = true;
    setBusy(true);
    try {
      const r = await api.tapeNow(token);
      if (!alive.current) return;
      setSaid(r);
      if (r.ok && typeof r.body.rows_written === "number"
          && r.body.rows_written > 0) onTaped();
    } finally {
      flight.current = false;
      if (alive.current) setBusy(false);
    }
  }, [token, onTaped]);
  return { busy, said, press };
}

/** THE AGE OF THE TAPE, AND THE PRESS THAT TAKES A NEW ONE.
 *
 *  THE READOUT SURVIVES THE BUTTON BEING UNUSABLE. `live-tape` carries
 *  the age words and nothing else in every state — no token, in flight,
 *  refused — because the age is the information and the press is the
 *  extra. With no token held there is no button at all: a control that
 *  cannot work must not look as though it could, and a disabled one
 *  still reads as "this does something, later".
 *
 *  IN FLIGHT IT SAYS SO IN WORDS, beside the age rather than instead of
 *  it, and the control is disabled for the duration so a press cannot
 *  be double-fired or stacked.
 *
 *  THE STATE IS THE CARD'S, not this component's: the answer draws
 *  UNDER the strip and the press sits INSIDE it, and one press cannot
 *  own two places in the tree. */
function TapeReadout({ tape, token, busy, said, press }: {
  tape: { text: string; dead: boolean };
  token: string;
  busy: boolean;
  said: TapeNowResult | null;
  press: () => void;
}) {
  const readout = (
    <span data-testid="live-tape"
      className={tape.dead ? "text-warn" : "text-ink-mid"}>
      {tape.text}
    </span>
  );
  if (token === "") return readout;
  return (
    <button type="button" data-testid="live-tape-now"
      data-flight={busy ? "true" : "false"}
      data-answered={said == null ? "" : said.ok ? "swept" : "failed"}
      onClick={press} disabled={busy}
      aria-label={`take a tape row now · ${tape.text}`}
      className="-my-[1px] inline-flex items-baseline gap-[4px] rounded-[4px] border border-line px-[5px] py-[1px] align-baseline transition-colors hover:border-accent/60 disabled:cursor-progress disabled:opacity-70 disabled:hover:border-line">
      {readout}
      <span data-testid="live-tape-flight" className="text-ink-faint">
        {busy ? "taping…" : "↻"}
      </span>
    </button>
  );
}

/** The answer to the last press, under the strip it was pressed on.
 *  Absent until there is one. THE GATED CASE IS NO LONGER AN
 *  EXCEPTION: it was silent here because WatchedStrip answered it on the
 *  same page, and the strip came off — see tapeAnswerLines. */
function TapeAnswer({ said }: { said: TapeNowResult | null }) {
  if (said == null) return null;
  const lines = tapeAnswerLines(said);
  return (
    <p data-testid="live-tape-said" data-ok={said.ok ? "true" : "false"}
      className={`mb-2 rounded-md border px-2 py-1 font-mono text-[9px] leading-relaxed ${
        said.ok ? "border-line bg-elev/40 text-ink-mid"
          : "border-warn/40 bg-warn/5 text-warn"}`}>
      {lines.map((l) => <span key={l} className="block">{l}</span>)}
    </p>
  );
}

// ---------------------------------------------------------------------
// THE CREST
//
// The provider's crest image when there is one, and a DRAWN mark when
// there is not — which today is always, because the watched-strip match
// block carries no image URL at all (backend api/main.py). The URL prop
// exists so that the day one arrives, the card takes it without being
// rebuilt, and the drawn mark becomes what it should be: the fallback
// for a crest that failed to LOAD, which is a normal night on a live
// board.
//
// THE CODE IS DRAWN, NEVER OVERLAID, and its ink is DERIVED from the
// fill's luminance rather than assumed: a yellow club and a red one need
// opposite answers, and a hard-coded white makes one of them unreadable.
// ---------------------------------------------------------------------

/** Three letters for a club, DERIVED and never claimed as its official
 *  abbreviation — nothing on this plane sends one. The full name sits
 *  beside the mark, so this only has to be stable and distinguishing. */
export function codeOf(name: string): string {
  const words = name
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter((w) => w !== ""
      && !["FC", "SC", "CF", "AFC", "CD", "AC", "SD", "RC", "US", "UD"]
        .includes(w.toUpperCase()));
  if (words.length === 0) return name.slice(0, 3).toUpperCase() || "—";
  if (words.length >= 3) {
    return words.slice(0, 3).map((w) => w[0]).join("").toUpperCase();
  }
  return words[0].slice(0, 3).toUpperCase();
}

function inkOn(hex: string): string {
  const h = hex.replace("#", "");
  if (h.length !== 6) return "#ffffff";
  const chan = (i: number) => {
    const v = parseInt(h.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  const lum = 0.2126 * chan(0) + 0.7152 * chan(2) + 0.0722 * chan(4);
  return lum > 0.42 ? "#101413" : "#ffffff";
}

function Crest({ name, fill, url }: {
  name: string; fill: string; url?: string | null;
}) {
  const [broken, setBroken] = useState(false);
  const code = codeOf(name);
  if (url && !broken) {
    return (
      <CrestImage data-testid="live-crest" data-form="image" src={url} size={26}
        onError={() => setBroken(true)} />
    );
  }
  return (
    <svg data-testid="live-crest" data-form="drawn" role="img"
      aria-label={name} viewBox="0 0 26 28"
      className="h-[28px] w-[26px] flex-none">
      <path d="M1.5 1.5h23v14.4c0 6.6-7.3 9.6-11.5 11.6C8.8 25.5 1.5 22.5 1.5 15.9Z"
        fill={fill} />
      <path d="M1.5 1.5h23v14.4c0 6.6-7.3 9.6-11.5 11.6C8.8 25.5 1.5 22.5 1.5 15.9Z"
        fill="none" stroke="rgba(0,0,0,.32)" strokeWidth="1" />
      <text x="13" y="15.8" fontSize="9.5" textAnchor="middle"
        fontWeight="800" fill={inkOn(fill)}
        className="[font-family:var(--font-archivo)]">{code}</text>
    </svg>
  );
}

// ---------------------------------------------------------------------
// THE SHAPES THE CARD IS MADE OF
// ---------------------------------------------------------------------

/** THE LABEL IS IN THE RULE. A heading above a line, and a line above a
 *  block, are two devices doing one job; centring the name inside the
 *  divider makes the rule and its label one object, and EVERY section on
 *  this card gets the same one — the position included, which was the
 *  only block separated by a bare border with no name on it. The flip
 *  control rides here too, on the block it turns. */
function Rule({ label, control }: { label: string; control?: React.ReactNode }) {
  return (
    <div className="my-2 flex items-center gap-2.5 font-mono text-[8.5px] uppercase leading-none tracking-[0.14em] text-ink-faint">
      <span aria-hidden className="h-px flex-1 bg-line" />
      <span>{label}</span>
      {control}
      <span aria-hidden className="h-px flex-1 bg-line" />
    </div>
  );
}

/** A ROUTINE ABSENCE — a market that was never listed, a figure this
 *  payload has never carried. The board writes `no kalshi event` in
 *  plain faint ink for exactly this, because it is a normal night. */
function Quiet({ children, testid, code, sides }: {
  children: React.ReactNode; testid?: string;
  /** HOW MANY SIDES THE READ CARRIED, when this slot is a read's own
   *  silence. 0 is "nothing was persisted" and a positive number is "a
   *  read ran and measured nothing" — two different facts that wore one
   *  sentence here until 2026-09-11, and a guard must be able to tell
   *  them apart without parsing the prose. Absent on every other use. */
  sides?: number;
  /** WHICH absence this is, when one slot can hold more than one. A
   *  line that says nothing was measured and a line that says the
   *  corpus REFUSED to quote a cell are different findings wearing the
   *  same faint ink, and a reader — or a test — must be able to tell
   *  them apart without parsing the sentence. */
  code?: string;
}) {
  return (
    <p data-testid={testid} data-absence="routine" data-code={code}
      data-sides={sides}
      className="mt-1 font-mono text-[10.5px] leading-snug text-ink-faint">
      {children}
    </p>
  );
}

/** A REFUSAL THAT HAD TO BE MADE — a dismissal, a tape read that failed,
 *  a composite the read forbids. Bordered, because somebody decided it. */
function Refused({ children, testid }: {
  children: React.ReactNode; testid?: string;
}) {
  return (
    <p data-testid={testid} data-absence="refused"
      className="mt-1 rounded-md border border-warn/40 bg-warn/5 px-2 py-1.5 font-mono text-[10.5px] leading-snug text-warn">
      {children}
    </p>
  );
}

/** ONE THICKNESS FOR EVERY BAR, from `--bar-h` in globals.css. */
const TRACK = "flex h-[var(--bar-h)] gap-[3px]";

/** A percentage that is greater than zero but rounds to it reads `<1%`.
 *  A rounded zero and a measured zero are not the same claim. `running`
 *  is for a MODEL number of a match in play: it reads `>99%`, not `100%`
 *  (lib/runningCertainty). */
function pct(v: number, running = false): string {
  const over = notYetCertain(v, 0, running);
  if (over) return `${over}%`;
  const r = Math.round(v);
  if (v > 0 && r === 0) return "<1%";
  if (v < 0 && r === 0) return ">-1%";
  return `${r}%`;
}

/** ONE COMPONENT, TWO SIDES. The two ends print their own numbers, so
 *  the colour never carries the meaning; the split is the two sides'
 *  share OF EACH OTHER on that one component and nothing else — the four
 *  components are never combined, which the payload forbids by name. */
function SplitBar({ label, hv, av, unit, hc, ac }: {
  label: string; hv: number | null; av: number | null;
  unit: string; hc: string; ac: string;
}) {
  const fmt = (v: number | null) =>
    v == null ? "—" : (Math.round(v * 10) / 10).toString();
  // MISSING IS NEVER ZERO: with either side unread there is no share to
  // draw, so no bar is drawn and the row says which it is.
  const both = hv != null && av != null;
  const total = both ? hv + av : 0;
  const share = both && total > 0 ? (hv / total) * 100 : 50;
  return (
    <div data-testid="live-stat" data-stat={label} className="mb-1.5">
      <div className="mb-[3px] flex justify-between font-mono text-[9px] uppercase leading-tight tracking-[0.07em] text-ink-faint">
        <b className="text-[11.5px] font-medium tabular-nums text-ink-hi">
          {fmt(hv)}
        </b>
        <span title={unit}>{label}</span>
        <b className="text-[11.5px] font-medium tabular-nums text-ink-hi">
          {fmt(av)}
        </b>
      </div>
      {both ? (
        <div className={TRACK} aria-hidden>
          <i className="block rounded-[2px]"
            style={{ width: `${share}%`, background: hc }} />
          <i className="block rounded-[2px] opacity-85"
            style={{ width: `${100 - share}%`, background: ac }} />
        </div>
      ) : (
        <p className="font-mono text-[9px] leading-tight text-ink-faint">
          not read this tick on {hv == null && av == null ? "either side"
            : hv == null ? "the home side" : "the away side"} — no share
          is drawn
        </p>
      )}
    </div>
  );
}

/** THE PRICE BAR CARRIES ITS OWN NUMBERS. Home at the left end of the
 *  track, away at the right end — each number beside the block it
 *  describes — and THE DRAW INSIDE THE GREY, at that segment's centre,
 *  so it travels with the segment as the split moves instead of sitting
 *  in a fixed column that stops describing it.
 *
 *  WHEN THE SEGMENT CANNOT HOLD ITS OWN LABEL. A 1% draw is a real
 *  late-match state and 1% of the track is about two pixels; the label
 *  would sit across both club colours and be legible on neither. It
 *  keeps its anchor — it still marks that segment's centre and still
 *  travels with it — and takes a chip in the card's own panel colour, so
 *  its contrast depends on the card rather than on whichever colour
 *  happens to be underneath.
 *
 *  WHICH FORM APPLIES IS MEASURED AFTER LAYOUT, NEVER THRESHOLDED. The
 *  same 2% is wide enough on a two-up card and far too narrow on a
 *  four-up one, so any percentage typed as a cut-off would be wrong on
 *  one of them. The label's own rendered width is compared against its
 *  own rendered segment, and re-measured whenever the track resizes.
 *  The text is measured through an inner span whose width does NOT
 *  change with the chip, so the decision cannot oscillate between the
 *  two forms it is choosing between. */
function TripleBar({ label, v, hc, ac, dim, running }: {
  label: string; v: [number, number, number];
  hc: string; ac: string; dim?: boolean;
  /** the MODEL's bars of a match in play; never the market's */
  running?: boolean;
}) {
  const track = useRef<HTMLDivElement | null>(null);
  const seg = useRef<HTMLElement | null>(null);
  const em = useRef<HTMLElement | null>(null);
  const text = useRef<HTMLSpanElement | null>(null);
  const centre = v[0] + v[1] / 2;
  const [chip, setChip] = useState(false);
  const [left, setLeft] = useState(centre);

  const place = useCallback(() => {
    const t = track.current, s = seg.current;
    const e = em.current, x = text.current;
    if (!t || !s || !e || !x) return;
    setChip(x.offsetWidth + 5 > s.offsetWidth);
    const w = t.offsetWidth;
    if (w <= 0) return;
    const half = e.offsetWidth / 2;
    const want = (centre / 100) * w;
    const lo = half + 1, hi = Math.max(lo, w - half - 1);
    setLeft((Math.min(Math.max(want, lo), hi) / w) * 100);
  }, [centre]);

  useEffect(() => {
    place();
    const t = track.current;
    if (!t || typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", place);
      return () => window.removeEventListener("resize", place);
    }
    const ro = new ResizeObserver(place);
    ro.observe(t);
    window.addEventListener("resize", place);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", place);
    };
    // `chip` is a dependency on purpose: the chip changes the label's
    // rendered WIDTH, so the clamp has to be recomputed once it lands.
    // It cannot loop — the chip decision reads the inner text's width,
    // which the chip does not change.
  }, [place, chip]);

  const o = dim ? 0.42 : 1;
  return (
    <div data-testid="live-price-bar" data-bar={label} className="mb-2">
      <span className="mb-[3px] block text-center font-mono text-[9px] uppercase leading-none tracking-[0.1em] text-ink-faint">
        {label}
      </span>
      <div className="flex items-center gap-2">
        <span className="min-w-[34px] flex-none font-mono text-[11.5px] font-medium tabular-nums text-ink-hi">
          {pct(v[0], running)}
        </span>
        <div ref={track} className={`relative min-w-0 flex-1 ${TRACK}`}
          role="img"
          aria-label={`${label}: home ${pct(v[0], running)}, draw ${pct(v[1], running)}, away ${pct(v[2], running)}`}>
          <i className="block rounded-[2px]"
            style={{ width: `${v[0]}%`, background: hc, opacity: o }} />
          <i ref={seg} className="block rounded-[2px] bg-line-strong"
            style={{ width: `${v[1]}%`, opacity: dim ? 0.5 : 1 }} />
          <i className="block rounded-[2px]"
            style={{ width: `${v[2]}%`, background: ac,
              opacity: dim ? 0.38 : 0.85 }} />
          <em ref={em} aria-hidden data-testid="live-draw-label"
            data-fit={chip ? "chip" : "inside"}
            style={{ left: `${left}%` }}
            className={`pointer-events-none absolute whitespace-nowrap font-mono text-[8px] font-medium not-italic tabular-nums ${
              chip
                ? "top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-[4px] bg-elev2 px-1 py-px leading-none text-ink-hi shadow-[0_0_0_1px_var(--line-strong)]"
                : "top-0 -translate-x-1/2 leading-[var(--bar-h)] text-ink-hi"}`}>
            <span ref={text}>{pct(v[1], running)}</span>
          </em>
        </div>
        <span className="min-w-[34px] flex-none text-right font-mono text-[11.5px] font-medium tabular-nums text-ink-hi">
          {pct(v[2], running)}
        </span>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------
// THE BLOCKS
// ---------------------------------------------------------------------

/** One live-read component's value for one side, READ THROUGH ITS OWN
 *  `value_key` and never through the component's name. The number used
 *  to ride under the component's own key; the payload moved it and
 *  names where it went, so a reader that spells the key itself is a
 *  reader that will silently read `undefined` the next time it moves. */
function valueOf(c: LiveReadComponentPayload | undefined): number | null {
  if (!c || typeof c.value_key !== "string") return null;
  const v = c[c.value_key];
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

const STAT_ROWS: { key: string; label: string }[] = [
  { key: "possession_read", label: "possession" },
  { key: "shot_read", label: "shots" },
  { key: "on_target_read", label: "on target" },
  { key: "corner_read", label: "corners" },
];

/** Has a DISMISSAL been witnessed on this match? Found by the registry
 *  code, at every site that can carry it — never by reading a count,
 *  because no count of red cards is on this payload at all.
 *
 *  AND `state.refusals` IS NOT ONE OF THOSE SITES. This function looked
 *  there first until 2026-09-08 and the branch was dead from the day it
 *  was written: `dismissal` is in api/main.py's
 *  WATCHED_STRIP_STATE_CODES_ELSEWHERE, hand-classified OFF the state
 *  block on purpose — "it voids nothing on the state block, which
 *  reports what the tape says rather than conditioning on it. It rides
 *  on every block it voids." So the state block can never carry it, and
 *  a dismissal on a fixture with NO HELD POSITION was drawn nowhere
 *  while this file's header claimed it takes the bordered band.
 *
 *  WHERE IT ACTUALLY ARRIVES, in the order the payload nests them:
 *
 *    match.model_live         card.live_informed_read refuses the whole
 *                             blended read under `dismissal` when B3
 *                             withdrew a side's lambdas — "lambdas
 *                             fitted on eleven-a-side play do not
 *                             describe ten men". THIS IS THE ONE THAT
 *                             NEEDS NO POSITION, which is exactly the
 *                             case that was going undrawn.
 *    position.red_card_void   position.evaluate()'s own fold.
 *    position.entry_map.red_card
 *                             the minute-0 map's, over the whole tape. */
function dismissal(m: WatchedMatch): string | null {
  const ml = (m as unknown as Record<string, unknown>).model_live;
  if (ml && typeof ml === "object") {
    const o = ml as { refusal_code?: unknown; refused?: unknown };
    if (o.refusal_code === "dismissal" && typeof o.refused === "string"
        && o.refused.trim() !== "") return o.refused;
  }
  for (const p of m.positions ?? []) {
    const rv = p.red_card_void as { refused?: string } | undefined;
    if (rv?.refused) return rv.refused;
    const rc = p.entry_map?.red_card;
    if (rc?.withdraws || rc?.void) {
      return rc.withdrawal?.because
        ?? "a dismissal voids every grid-derived number from first sighting";
    }
  }
  return null;
}

/** THE TWO SILENCES THIS BLOCK USED TO FOLD INTO ONE.
 *
 *  Until 2026-09-11 the absent case printed, in this file's own words,
 *  "no component read has been persisted for this fixture" whenever
 *  `read.words` was missing. That is the BACKEND's sentence for one
 *  specific shape — a fixture with no persisted read at all — and this
 *  card printed it over a different shape entirely. Live payload, same
 *  morning: fixture 994 carried `read.words: null`, `read.sides` with
 *  both sides and eight components, every value null, and
 *  `states.counts` with real shots and possession beside them. The read
 *  WAS persisted. The card asserted the collector had written nothing.
 *
 *  `anyRead` is the deeper half: it is false for "a read exists and
 *  measured nothing" and false for "no read exists", so the branch
 *  could not have told them apart even with the right sentence. The
 *  shared reader answers out of the SIDES first (their registered
 *  refusals, then the side's own `basis`) and only falls through to
 *  `read.words` when there are no sides — and it reports `sides` so the
 *  two facts are separable by a guard rather than by reading prose.
 *
 *  This is WatchedStrip.readAbsent's move, one surface over, and it is
 *  now literally the same function. */
function StatsBlock({ m, hc, ac, registry }: {
  m: WatchedMatch; hc: string; ac: string;
  registry: Record<string, string>;
}) {
  const sides = m.read?.sides ?? {};
  const home = sides.home?.components;
  const away = sides.away?.components;
  const red = dismissal(m);
  const anyRead = STAT_ROWS.some(({ key }) =>
    valueOf(home?.[key]) != null || valueOf(away?.[key]) != null);
  const silence = anyRead ? null : readSilence(m.read, registry);
  return (
    <>
      {anyRead || !silence ? STAT_ROWS.map(({ key, label }) => (
        <SplitBar key={key} label={label}
          hv={valueOf(home?.[key])} av={valueOf(away?.[key])}
          unit={home?.[key]?.unit ?? away?.[key]?.unit ?? ""}
          hc={hc} ac={ac} />
      )) : (
        <Quiet testid="live-stats-absent" code={silence.source}
          sides={silence.sides}>
          {silence.words}
        </Quiet>
      )}
      {/* NO CARD COUNT IS ON THIS PAYLOAD, so none is drawn and none is
          inferred. The line is still here because a card row that
          disappears reads as a match with no cards in it, which is a
          claim. A DISMISSAL is different: it was witnessed, it voids
          every grid-derived number, and it gets the bordered band. */}
      {red ? (
        <Refused testid="live-dismissal">{red}</Refused>
      ) : (
        <Quiet testid="live-cards-absent">
          cards Y/R — not on this read; the tape carries no card count,
          and none is inferred from what is here
        </Quiet>
      )}
    </>
  );
}

// ---------------------------------------------------------------------
// THE STATE ROW — one word per side, INSIDE the flip.
//
// WHY IT SITS HERE AND NOT IN A BLOCK OF ITS OWN. The two axes it is
// cut from are two of the bars directly above it: possession and shots.
// The live-stats block is the only part of this card that turns, and it
// turns to the PREMATCH read — so a state row outside the flip would
// leave the word on screen with the numbers that justify it gone. A
// label whose evidence has flipped away is the thing this placement
// avoids. It also gives the two faces a matching shape: the live face
// ends on a state word, the prematch face already ends on a tier shape
// (CLEAN / SPLIT / HOLLOW), each in its own face's vocabulary.
//
// PLAIN INK, NO EXCEPTIONS. Gold is the brand colour and up/warn/neg is
// the traffic light for verdicts. A state is a DESCRIPTION of the row —
// neither a brand mark nor a verdict — so it borrows neither, and the
// club colours stay on the bars where they carry the split.
//
// AND THE CARD COMPUTES NOTHING. Every word, every share and every
// refusal comes off `states` (backend card.live_states); this file has
// no cut point, no threshold and no arithmetic, so the strip and the
// card cannot draw the line in two places. Read defensively all the
// same — a type is a claim about the build, not about the wire.
// ---------------------------------------------------------------------

// THE READER IS SHARED, and it is shared for the reason this block
// exists at all: `states` replaced `tilt_label` (backend c3044d1) and
// only ONE of the two surfaces drawing it moved, so the other spent its
// life naming `states` on screen as a key it had no shape for while its
// chip could never draw. lib/suggesterApi.readMatchStates is now the one
// place either surface may learn what this payload says.
// AND THE CUT CONVENTIONS MOVED OFF THE MATCH (backend #129,
// `watched-strip-v2`). `states.conventions` — the sentence saying the
// cut points are DECLARED conventions rather than fitted thresholds —
// now rides once on the envelope, so the title below resolved to
// `undefined` and the caveat silently stopped travelling with the word
// it qualifies. `readMatchStates` resolves it from the block, then from
// the SIDE's own copy (which did not move), then from the envelope
// through `standing_blocks.where`; `standing` is that last source and
// is `undefined` on a v1 payload, where the first source answers.
function statesOf(m: WatchedMatch, standing?: unknown) {
  return readMatchStates((m as unknown as Record<string, unknown>).states,
                         standing);
}

function StateRow({ m, standing }: { m: WatchedMatch; standing?: unknown }) {
  const got = statesOf(m, standing);
  if (!got) return null;
  if (!got.home || !got.away) {
    return (
      <div data-testid="live-state"
        data-state={got.broke ? "unavailable" : "absent"}
        className="mt-2.5 border-t border-dashed border-line-strong pt-2.5">
        <p data-testid="live-state-absent" data-absence="routine"
          title={got.broke || got.refused || undefined}
          className="font-mono text-[10px] leading-relaxed text-ink-low">
          {got.broke || STATE_ABSENT_WORDS}
        </p>
      </div>
    );
  }
  return (
    <div data-testid="live-state"
      data-home={got.home.word} data-away={got.away.word}
      className="mt-2.5 grid grid-cols-[1fr_auto_1fr] items-start gap-2 border-t border-dashed border-line-strong pt-2.5">
      <div>
        <div data-testid="live-state-home" title={got.home.note}
          className="font-mono text-[12px] font-semibold leading-tight tracking-[0.08em] text-ink-hi">
          {got.home.word}
        </div>
        {got.home.sub !== "" && (
          <div className="mt-[3px] font-mono text-[9px] leading-snug tracking-[0.03em] text-ink-faint">
            {got.home.sub}
          </div>
        )}
      </div>
      <span title={got.conventions}
        className="pt-[3px] font-mono text-[8px] uppercase leading-none tracking-[0.17em] text-ink-faint">
        state
      </span>
      <div className="text-right">
        <div data-testid="live-state-away" title={got.away.note}
          className="font-mono text-[12px] font-semibold leading-tight tracking-[0.08em] text-ink-hi">
          {got.away.word}
        </div>
        {got.away.sub !== "" && (
          <div className="mt-[3px] font-mono text-[9px] leading-snug tracking-[0.03em] text-ink-faint">
            {got.away.sub}
          </div>
        )}
      </div>
    </div>
  );
}

/** DYNAMICS — the windowed read, and the number that is NOT here.
 *
 *  The four components are exponentially decayed with a published
 *  half-life, which is the closest thing on this plane to a windowed
 *  read, and the block states that window in the payload's own figures.
 *  A TILT IS A COMPOSITE OF THE FOUR AND THE PAYLOAD FORBIDS IT BY NAME
 *  — `no_composite_before_m1`: the weights have not been fitted, so a
 *  number made out of them would be a claim. That is a refusal somebody
 *  MADE, so it takes the band, and this card prints the reason in the
 *  backend's own words rather than quietly drawing no bar. */
function DynamicsBlock({ m }: { m: WatchedMatch }) {
  const side = m.read?.sides?.home ?? m.read?.sides?.away;
  const half = side?.half_life_seconds;
  const comp = side?.components
    ? Object.values(side.components)[0] : undefined;
  const forbids = comp?.no_composite_before_m1;
  return (
    <>
      {half != null && (
        <p data-testid="live-dynamics-window"
          className="font-mono text-[10.5px] leading-snug text-ink-mid">
          decaying read · half-life {Math.round(half / 60)}′
          {comp?.observed_intervals != null
            ? ` · ${comp.observed_intervals} intervals` : ""}
          {side?.observed_from_kickoff === false
            ? " · not observed from kickoff" : ""}
        </p>
      )}
      <Refused testid="live-tilt-refused">
        {forbids ?? "no tilt is drawn: no weighting of these components "
          + "has been fitted, so a single number made out of them would "
          + "be a claim rather than a reading"}
      </Refused>
    </>
  );
}

/** MODEL V MARKET.
 *
 *  WIRED 2026-09-07. This block used to refuse on every card in
 *  production: it read a `model_v_market` key and the watched-strip
 *  route sent none, so the surface drew a named absence forever. The
 *  route now carries `card.live_model_v_market` — the in-play engine's
 *  triple for this state beside the de-vigged live ask book — and the
 *  bars are drawn from it. It is still READ DEFENSIVELY off the match
 *  rather than typed into `WatchedMatch`: the block is emitted per
 *  match and can refuse, and a required field would make a refusal a
 *  type error instead of the sentence it is.
 *
 *  THE CAVEAT IS THE BACKEND'S SENTENCE NOW, not one typed here. It was
 *  hard-coded, which meant the day the engine's inputs changed this
 *  disclaimer would still describe the old ones — and a caveat that
 *  UNDER-claims what the model saw is worse than no caveat. The literal
 *  truth of `src/live/inplay.py state_probabilities(minute, score_home,
 *  score_away, lam_h, lam_a)` is that the model sees the clock and the
 *  scoreline and NOTHING ELSE — not one of the reads drawn above it —
 *  and that fact belongs to the module that has it. The constant below
 *  survives only as the fallback for a payload that carries no line,
 *  where saying nothing would be the worst of the three. */
type Triples = {
  model: [number, number, number];
  market: [number, number, number];
  side: "home" | "draw" | "away";
  caveat: string;
  caveatBasis?: string;
};

/* THE FALLBACK ONLY, and it may not deny what a sibling bar shows. It
   used to read "not the stats above", which was true while this block
   drew two bars and false the day `model · live` was added beside it —
   a caveat speaking for a row it does not own. The backend's line is
   preferred; this exists for a payload that carries none, where saying
   nothing would be worse than saying less. */
const CAVEAT = "model reads the clock and the scoreline · market is the "
  + "de-vigged book";

function triple(v: unknown): [number, number, number] | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  const n = (k: string) => (typeof o[k] === "number" && Number.isFinite(o[k])
    ? (o[k] as number) : null);
  const h = n("home"), d = n("draw"), a = n("away");
  if (h == null || d == null || a == null) return null;
  const sum = h + d + a;
  if (sum <= 0) return null;
  // 0..1 and 0..100 both ride on this project's payloads; normalise to
  // the bar's own space rather than assuming one of them.
  const k = sum <= 1.5 ? 100 : 1;
  return [h * k, d * k, a * k];
}

/** THE MODEL READING THE MATCH — `model_live` on the payload. The same
 *  engine as the frozen row above it, solved on B3's blended rates
 *  instead of the T-10 lock's, so the triple moves with the shots the
 *  match has actually produced. Read defensively for the same reason as
 *  the block around it: it refuses far more often than it draws, because
 *  M1 fitted the shots-to-goals conversion at four minutes and nothing
 *  interpolates one for minute 47. */
export function liveReadOf(m: WatchedMatch, standingLine?: unknown): {
  live: [number, number, number]; moved: [number, number, number] | null;
  /** this row's OWN sentence, which travels with it — so the eighty-six
   *  minutes a match has no measured horizon take the words away too */
  line: string | null;
} | null {
  const raw = (m as unknown as Record<string, unknown>).model_live;
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  const live = triple(o.model_live);
  if (!live) return null;
  const moved = triple(o.moved_by);
  // AND THE LINE MOVED TO THE ENVELOPE (backend #129). `model_live.line`
  // is card.LIVE_INFORMED_LINE — a standing sentence, the same on every
  // match — so `watched-strip-v2` hoists it and this read found nothing
  // under the key: the bar kept drawing and the sentence that says what
  // it IS stopped drawing beneath it. That is a caveat lost off a
  // number, and it leaves no mark on screen.
  //
  // THE MATCH FIRST, THE ENVELOPE SECOND, for the reason lib/
  // suggesterApi's `matchOrStanding` gives: the hoist leaves a value on
  // the match whenever the emitter sends something other than the
  // standing constant, and that copy must always win.
  const own = typeof o.line === "string" && o.line.trim() ? o.line : null;
  const line = own ?? (typeof standingLine === "string"
    && standingLine.trim() ? standingLine : null);
  return { live, moved: moved ?? null, line };
}

export function triplesOf(m: WatchedMatch): Triples | null {
  const raw = (m as unknown as Record<string, unknown>).model_v_market;
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  const model = triple(o.model), market = triple(o.market);
  if (!model || !market) return null;
  const s = o.side;
  const side = s === "home" || s === "draw" || s === "away" ? s : "home";
  const caveat = typeof o.caveat === "string" && o.caveat.trim()
    ? o.caveat : CAVEAT;
  const caveatBasis = typeof o.caveat_basis === "string"
    ? o.caveat_basis : undefined;
  return { model, market, side, caveat, caveatBasis };
}

function ModelVMarket({ m, hc, ac, standing }: {
  m: WatchedMatch; hc: string; ac: string;
  /** the response this card came off — see `LiveCard`'s `standing` */
  standing?: unknown;
}) {
  const t = triplesOf(m);
  const live = liveReadOf(m, standingAt(standing, "model_live", "line"));
  if (!t) {
    return (
      <>
        <Quiet testid="live-model-absent">
          no live model on this read — it carries neither a state
          probability triple nor a de-vigged book, so neither bar is
          drawn and no gap is computed from half of them
        </Quiet>
        <p data-testid="live-caveat"
          className="mt-1 font-mono text-[9px] leading-relaxed text-ink-faint">
          {CAVEAT}
        </p>
      </>
    );
  }
  const i = t.side === "home" ? 0 : t.side === "draw" ? 1 : 2;
  const d = Math.round(t.model[i]) - Math.round(t.market[i]);
  const running = m.state?.in_play === true;
  return (
    <>
      <TripleBar label="model" v={t.model} hc={hc} ac={ac}
        running={running} />
      {live && (
        /* THE SAME ENGINE ON RATES THE MATCH MOVED. Drawn BESIDE the
           frozen row and never instead of it: which of the two is
           better against the price this engine calibrates on is
           unmeasured (price_baseline_unmeasured), so ranking them here
           would be this card deciding. */
        <>
          <TripleBar label="model · live" v={live.live} hc={hc} ac={ac}
            running={running} />
          {live.line && (
            <p data-testid="live-model-live-line"
              className="mb-2 font-mono text-[9px] leading-relaxed text-ink-faint">
              {live.line}
            </p>
          )}
        </>
      )}
      <TripleBar label="market" v={t.market} hc={hc} ac={ac} dim />
      {/* THE SUBTRACTION OF THE TWO NUMBERS DIRECTLY ABOVE, on the side
          held. PLAIN INK, NEVER COLOURED AND NEVER A VERDICT: an edge
          this surface has not measured must not be dressed as one. */}
      <div data-testid="live-gap"
        className="mt-0.5 flex justify-between font-mono text-[9px] uppercase leading-tight tracking-[0.06em] text-ink-faint">
        <span>gap</span>
        <b className="text-[10.5px] font-medium normal-case tabular-nums text-ink-mid">
          {d > 0 ? "+" : ""}{d} on {t.side}
        </b>
      </div>
      <p data-testid="live-caveat" title={t.caveatBasis}
        className="mt-1 font-mono text-[9px] leading-relaxed text-ink-faint">
        {t.caveat}
      </p>
    </>
  );
}

/** THE HAZARD LINE — the corpus rate for the state this position was
 *  bought into, with its band and its n. It is the entry map's, which is
 *  drawn AT MINUTE 0 and never re-conditioned on the live state, so the
 *  line says when it was measured. There is no live, currently
 *  conditioned hazard on this payload and none is invented. */
function HazardLine({ p }: { p: WatchedPosition | undefined }) {
  const all = p?.entry_map?.branches
    ? Object.values(p.entry_map.branches) : [];
  const reached = all.map((b) => b?.reached);
  // MEASURED, NOT MERELY PRESENT (2026-09-08). EVERY branch in
  // entry_map.py sets `reached` — `_composed()` returns either the
  // composed tail or a `_refuse()` DICT, and both are non-null — so
  // `find(b => b.reached != null)` could only ever return the FIRST
  // branch. A card whose first branch was refused under
  // `thin_cell_floor` while a later one carried a real rate printed
  // "no measured hazard on this read", which is false, and false in the
  // one direction this card must never fail in: a missing number read
  // as a measured absence.
  const r = reached.find(
    (x): x is NonNullable<typeof x> & { p_first_goal_percent: number } =>
      x != null && typeof x.p_first_goal_percent === "number"
      && Number.isFinite(x.p_first_goal_percent));
  if (!r) {
    // NOTHING MEASURED IS NOT ONE FACT. The corpus refusing to quote a
    // cell says so BY NAME and those words are the finding; a position
    // with no map, and no position at all, are two further different
    // absences. Each says which it is rather than sharing one sentence.
    const refused = reached.find(
      (x) => typeof x?.refused === "string" && x.refused.trim() !== "");
    return (
      <Quiet testid="live-hazard-absent"
        code={refused ? "refused" : all.length > 0 ? "unmeasured"
          : p ? "no-map" : "nothing-held"}>
        {refused?.refused
          ?? (all.length > 0
            ? "the entry map carries branches and not one of them says "
              + "what it measured or why it could not"
            : p
              ? "no entry map was drawn for this position, so nothing "
                + "was measured at purchase"
              : "nothing is held on this match, so no entry map was "
                + "drawn and no hazard was measured at purchase")}
      </Quiet>
    );
  }
  const band = r.p_first_goal_wilson_band_percent;
  return (
    <div data-testid="live-hazard"
      className="flex justify-between gap-2 font-mono text-[10.5px] leading-snug tabular-nums text-ink-mid">
      <span className="min-w-0 truncate text-ink-faint">
        {r.state ?? "reaching this state"} · at purchase
      </span>
      <b className="flex-none font-medium">
        {r.p_first_goal_percent.toFixed(1)}%
        {band && band.length >= 2 && band.every((x) => x != null)
          ? ` [${band[0]}, ${band[1]}]` : ""}
      </b>
      <span className="flex-none text-ink-faint">
        {r.n != null ? `n=${r.n.toLocaleString()}` : "n unstated"}
      </span>
    </div>
  );
}

const money = (cents: number) => `$${(cents / 100).toFixed(2)}`;

// ---------------------------------------------------------------------
// YOUR EXIT LINES
//
// The operator's own numbers, fixed in the backend's
// docs/PREREG-picker-shape-paper-2026-09-08.md before the position
// existed, evaluated per tick by src/live/exit_lines.py and REPORTED
// here. Nothing on this side computes a line, compares a number against
// a threshold, or decides which of them matters: every word in the four
// columns below — the reading, the operator's own number, the verdict
// word and the sentence under them — is a string the payload already
// carries. A frontend that recomputed one would be a second
// implementation of a pre-commitment, free to disagree with the one the
// ledger records.
//
// NOT ASKED IS NOT NOT-FIRED, AND THEY MUST NOT LOOK ALIKE. A line the
// gate could not put — before the hour, at a level scoreline, on a
// minute with no measured horizon — draws ONE sentence across the row
// in faint ink and NO verdict word at all, because a blank in the
// verdict column reads as "it held". The backend's charter says this is
// the one that will bite, and it bites hardest here, where a reader
// takes in a column rather than a payload.
//
// PLAIN INK, NEVER THE TRAFFIC LIGHT. up/warn/neg on this board are
// verdicts about a match. A line firing is not a verdict — it is the
// operator's own number being reached, attributed to him — so the only
// emphasis is weight: the fired word sits in ink-hi and everything else
// is mid or faint.
// ---------------------------------------------------------------------

/** One line's row, as the backend emits it. Declared HERE rather than
 *  in lib/suggesterApi.ts: `WatchedPosition` carries an index signature
 *  for exactly the blocks that ride under their own registry name, and
 *  every field is read defensively at the point of use — a type is a
 *  claim about the build, not about the wire. */
interface ExitLineRow {
  name?: string;
  asked?: boolean;
  /** null when the line was NOT ASKED — never false */
  fired?: boolean | null;
  /** the left column: what the gate read, in the backend's words */
  reads?: string;
  /** the operator's own number, phrased as his (">= your +6") */
  against?: string | null;
  /** the whole sentence, which is what a not-asked row draws */
  says?: string;
  code?: string;
}

interface ExitLinesPayload {
  lines?: ExitLineRow[];
  fired?: string[];
  summary?: { says?: string };
}

function ExitLines({ p }: { p: WatchedPosition | undefined }) {
  const block = p?.exit_lines as ExitLinesPayload | undefined;
  const lines = Array.isArray(block?.lines) ? block.lines : [];
  if (!p) {
    return (
      <Quiet testid="live-exit-lines-absent">
        nothing is held on this match, so none of your lines is asked
      </Quiet>
    );
  }
  if (lines.length === 0) {
    return (
      <Quiet testid="live-exit-lines-absent">
        this read carries no exit lines
      </Quiet>
    );
  }
  return (
    <div data-testid="live-exit-lines"
      className="font-mono text-[10.5px] leading-relaxed tabular-nums">
      {lines.map((ln, i) => {
        const name = (ln.name ?? "line").replace(/_/g, " ");
        const asked = ln.asked === true;
        return (
          // TWO ROWS PER LINE, NOT FOUR COLUMNS. The draft's single row
          // is four cells wide and this card is one of four across, so
          // a one-line layout truncates the reading — `+8.0 v…` beside
          // a threshold, which is the one part a reader cannot infer.
          // The name and the verdict frame the line; the numbers sit
          // under them with room to be read whole.
          <div key={ln.name ?? i} data-testid="live-exit-line"
            data-line={ln.name ?? ""}
            data-state={asked
              ? (ln.fired === true ? "fired" : "not-fired") : "not-asked"}
            className="mt-0.5 first:mt-0">
            <div className="flex items-baseline justify-between gap-2">
              <span className="flex-none text-ink-faint">{name}</span>
              {asked ? (
                <span data-testid="live-exit-verdict"
                  className={`flex-none ${ln.fired === true
                    ? "font-medium text-ink-hi" : "text-ink-faint"}`}>
                  {ln.fired === true ? "FIRED" : "not fired"}
                </span>
              ) : null}
            </div>
            {asked ? (
              <div className="text-ink-mid">
                {ln.reads ?? ""}
                {ln.against ? (
                  <span className="text-ink-faint"> · {ln.against}</span>
                ) : null}
              </div>
            ) : (
              // ONE SENTENCE AND NO VERDICT WORD AT ALL. The words are
              // the payload's own: this side does not know why a line
              // could not be asked and does not guess.
              <div className="text-ink-faint">
                {ln.says ?? "not asked"}
              </div>
            )}
          </div>
        );
      })}
      {block?.summary?.says ? (
        <p data-testid="live-exit-summary"
          className="mt-1 border-t border-line pt-1 leading-snug text-ink-mid">
          {block.summary.says}
        </p>
      ) : null}
    </div>
  );
}

/** HELD / WORTH NOW / BID. A withdrawn figure carries THE CODE THAT
 *  WITHDREW IT and is never a dash on its own; a position that is not
 *  held says so rather than printing zeros. */
function PositionBlock({ p }: { p: WatchedPosition | undefined }) {
  if (!p) {
    return (
      // THE LABEL IS IN THE RULE ABOVE, AND ONLY THERE. This row used
      // to carry its own `position` label directly under `Rule
      // label="position"`, so the word printed twice, one line apart,
      // on every card with nothing held — which is most of them.
      // Labelled `held` now, the way the held branch's own first row is.
      <div data-testid="live-position" data-held="false"
        className="flex justify-between font-mono text-[11.5px] leading-relaxed tabular-nums text-ink-mid">
        <span className="text-ink-faint">held</span>
        <b className="font-medium text-ink-hi">none</b>
      </div>
    );
  }
  const pos = p.position;
  const withheld = p.exit_is_obtainable?.refusal_code ?? null;
  const bid = p.certainty_premium?.sell?.bid_cents;
  const rows: [string, string][] = [
    ["held", pos
      ? `${pos.size} ${pos.outcome_key}${
        pos.entry_price != null
          ? ` @ ${Math.round(pos.entry_price * 100)}c` : ""}`
      : "size not on the record"],
    ["worth now", p.value_now_cents != null ? money(p.value_now_cents)
      : withheld ? `withheld · ${withheld}` : "no mark to price it against"],
    ["bid", typeof bid === "number" ? `${Math.round(bid)}c`
      : "no bid on this read"],
  ];
  return (
    <div data-testid="live-position" data-held="true"
      className="font-mono text-[11.5px] leading-relaxed tabular-nums">
      {rows.map(([k, v]) => (
        <div key={k} className="flex justify-between gap-2 text-ink-mid">
          <span className="flex-none text-ink-faint">{k}</span>
          <b className="min-w-0 truncate text-right font-medium text-ink-hi">
            {v}
          </b>
        </div>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------
// THE CARD
// ---------------------------------------------------------------------

export function LiveCard({ m, generatedAt, row, clubCount, registry,
                          standing, onTaped }: {
  m: WatchedMatch;
  generatedAt: string | undefined;
  /** THE RESPONSE THIS CARD CAME OFF, for the keys that left the match.
   *
   *  Backend #129 (`watched-strip-v2`) hoists the standing prose onto
   *  the envelope, and this card reads two of those sentences by key
   *  name: `states.conventions` beside the state word, and
   *  `model_live.line` beneath the live bar. Neither is a figure and
   *  both are caveats, so both vanish with no mark on screen when the
   *  key is simply gone. They are resolved through `standingAt`, which
   *  follows the payload's OWN `standing_blocks.where` map rather than
   *  a path typed into this file — so `undefined` here is a v1 payload
   *  where the blocks still carry their own copies, not a hole. */
  standing?: unknown;
  /** the response's own position.REFUSAL_CODES — never a set typed here */
  registry: Record<string, string>;
  /** the ranked board's OWN row for this fixture, joined on
   *  `espn_event_id`; absent when the board no longer carries it (the
   *  board is upcoming fixtures, and a match in play has often left it) */
  row: BoardRow | null;
  clubCount: number;
  /** RE-READ THE STRIP THIS CARD CAME OFF, after a press wrote a row.
   *  The section owns the poll, so the section owns the re-read; this
   *  card only knows that something new exists to read. */
  onTaped: () => void;
}) {
  const [flipped, setFlipped] = useState(false);
  const colours = clubColors(m.home, m.away);
  const tape = tapeWords(m, generatedAt);
  // ONE TOKEN, AND IT IS THE ONE ALREADY TYPED. The watch toggle
  // declares a match, the strip reads it back and this press writes a
  // row; all three are the same `_admin_ok` gate on the same backend,
  // so a second field for the same secret would be this page inventing
  // a credential. Outside the provider it is "" and there is no button.
  const token = useWatchToken();
  const { busy, said, press } = useTapePress(token, onTaped);
  const st = m.state;
  const positions = m.positions ?? [];
  const held = positions[0];
  const score = st?.score_home != null && st?.score_away != null
    ? `${st.score_home}–${st.score_away}` : "—";
  // THE SHARED CLOCK READER. This card had the RIGHT precedence and the
  // strip above it had the opposite one, off the same
  // api.watchedStrip() response — 45'+5' here over 45' there, one match,
  // one screen (2026-09-11). Neither file spells the rule now.
  const clock = readMatchClock(st);
  /* THE COMPETITION, LABELLED ON BOTH BRANCHES. The board row's league
     is a picker slug; the payload's own `competition_slug` is the LIVE
     plane's (`mls-2026`), and until 2026-09-09 the second branch printed
     it raw. That branch is not the rare one — the board is pre-kickoff
     by design, so a match in play has usually left it, which is exactly
     the case that got the internal key. */
  const comp = row ? leagueLabel(row.league)
    : liveCompLabel(m.competition_slug);
  const slug = row ? (row.column ?? row.league) : "";

  return (
    <article data-testid="live-card"
      data-fixture={m.fixture_id}
      /* WHICH COLUMN THIS CARD WAS PLACED IN, off the board row it
         joined — empty when the join found none, which is "this page
         cannot say" and not a column. It is the same value the hue is
         taken from, so a card cannot be coloured as one column's and
         attributed to another's. */
      data-column={slug}
      data-event={row?.event_id ?? ""}
      data-tape={tapeVerdictOf(m)}
      data-flipped={flipped ? "true" : "false"}
      style={{ ["--lg" as string]: hueOf(slug) }}
      className={`flex min-w-0 flex-col rounded-xl border bg-gradient-to-b from-elev2/60 to-elev/40 p-4 leading-tight ${
        held ? "border-accent/35" : "border-line"}`}>

      {/* 1 — THE STRIP. The competition on the left; the kickoff and THE
          AGE OF THE TAPE on the right — and, with a token held, that age
          IS THE PRESS that takes a new one. NO RANK: the section says
          nothing here is ranked, and a number down the grid is a number
          a reader is entitled to read as an order. */}
      <div data-testid="live-strip"
        className="mb-2 flex items-baseline justify-between gap-2 font-mono text-[9px] tracking-[0.08em] text-ink-faint">
        <span>{comp}</span>
        <span>
          {row ? `${fmtDate(row.kickoff, "short")} · ` : ""}
          <TapeReadout tape={tape} token={token} busy={busy} said={said}
            press={press} />
        </span>
      </div>

      {/* WHAT THE LAST PRESS ANSWERED, under the strip it was pressed
          on and never inside it: the age has to stay one short readout
          whatever the sweep said, and a refusal is a sentence. */}
      <TapeAnswer said={said} />

      {/* 2 — THE SCOREBOARD HEAD. Home left, away right, the score
          between them and the clock directly above it: the arrangement
          every reader already knows, so the head costs nothing to
          parse. The live dot rides beside the minute because the minute
          is the thing it is a claim about. */}
      <div data-testid="live-head"
        className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <Crest name={m.home} fill={colours.home} />
          <span className="truncate text-[14.5px] font-semibold tracking-[-0.01em] text-ink-hi [font-family:var(--font-archivo)]"
            title={m.home}>{m.home}</span>
        </div>
        <div className="text-center font-mono leading-tight tabular-nums">
          <div className="flex items-center justify-center gap-[5px] text-[10.5px] text-ink-faint">
            {st?.in_play === true && (
              <i aria-hidden
                className="h-[6px] w-[6px] flex-none rounded-full bg-live" />
            )}
            <span data-testid="live-minute" data-source={clock.source}>
              {clock.text}
            </span>
          </div>
          <div data-testid="live-score"
            className="mt-px text-[23px] font-semibold tracking-[-0.02em] text-ink-hi">
            {score}
          </div>
          {/* score and state changes, spoken — never the ticking minute
              (audit W10-A11Y-06) */}
          <ScoreAnnouncer home={m.home} away={m.away}
            homeScore={st?.score_home} awayScore={st?.score_away}
            state={st?.match_state ?? (st?.in_play === true ? "in" : null)}
            minute={st?.in_play === true && clock.source !== "unstated"
              ? clock.text : null} />
        </div>
        <div className="flex min-w-0 items-center justify-end gap-2">
          <span className="truncate text-right text-[14.5px] font-semibold tracking-[-0.01em] text-ink-hi [font-family:var(--font-archivo)]"
            title={m.away}>{m.away}</span>
          <Crest name={m.away} fill={colours.away} />
        </div>
      </div>

      {/* 3 — LIVE STATS, AND THE ONLY BLOCK THAT TURNS. Both faces share
          one grid cell, so the block is as tall as the taller of them.
          The face pointing away is INERT, not merely rotated: a button
          on the hidden side stays in the tab order otherwise, which is
          the keyboard version of a card that shows one thing and does
          another. */}
      <div className="[perspective:1200px]">
        <div className={`grid transition-transform duration-500 [transform-style:preserve-3d] motion-reduce:transition-none ${
          flipped ? "[transform:rotateY(180deg)]" : ""}`}>
          <div inert={flipped} aria-hidden={flipped}
            data-testid="live-face-stats"
            className={`[backface-visibility:hidden] [grid-area:1/1] ${
              flipped ? "invisible" : ""}`}>
            <Rule label="live stats" control={
              <button data-testid="live-flip" onClick={() => setFlipped(true)}
                className="flex-none rounded-[5px] border border-line-strong px-[7px] py-[2px] font-mono text-[8px] uppercase tracking-[0.1em] text-ink-faint transition-colors hover:border-accent/50 hover:text-accent">
                prematch ⤺
              </button>} />
            <StatsBlock m={m} hc={colours.home} ac={colours.away}
              registry={registry} />
            {/* INSIDE THE FLIP, directly under the bars it is derived
                from — see the block comment above StateRow. */}
            <StateRow m={m}
              standing={standingAt(standing, "states", "conventions")} />
          </div>
          <div inert={!flipped} aria-hidden={!flipped}
            data-testid="live-face-prematch"
            className={`[backface-visibility:hidden] [grid-area:1/1] [transform:rotateY(180deg)] ${
              flipped ? "" : "invisible"}`}>
            <Rule label="prematch" control={
              <button data-testid="live-unflip" onClick={() => setFlipped(false)}
                className="flex-none rounded-[5px] border border-line-strong px-[7px] py-[2px] font-mono text-[8px] uppercase tracking-[0.1em] text-ink-faint transition-colors hover:border-accent/50 hover:text-accent">
                live ⤻
              </button>} />
            {/* THE BOARD'S OWN CARD. `modeId` is "gdg" because this
                section has no sort of its own — it is not ranked — and
                GD/g gap is the board's default anchor. */}
            {row ? (
              <>
                <RowRead row={row} modeId="gdg" clubCount={clubCount} />
                <div className="mt-3 border-t border-line pt-3">
                  <KalshiCell quote={row.kalshi} />
                </div>
              </>
            ) : (
              <Quiet testid="live-prematch-absent">
                the ranked board carries no row for this fixture — it
                lists upcoming matches and this one has kicked off, so
                the prematch read is not available to copy from
              </Quiet>
            )}
          </div>
        </div>
      </div>

      {/* 4 — DYNAMICS */}
      <Rule label="dynamics" />
      <DynamicsBlock m={m} />

      {/* 5 — MODEL V MARKET */}
      <Rule label="model v market" />
      <ModelVMarket m={m} hc={colours.home} ac={colours.away}
        standing={standing} />

      {/* 6 — HAZARD, THEN POSITION */}
      <Rule label="hazard" />
      <HazardLine p={held} />

      <div className="mt-auto">
        <Rule label="position" />
        <PositionBlock p={held} />
        {/* A SECOND POSITION ON THIS MATCH IS SAID, NOT DROPPED.
            `positions` is a LIST and this card draws `positions[0]` —
            the hazard above, the figures here and the exit lines below
            are all that one position's. Every other position on the
            fixture was rendered NOWHERE on this card while the watched
            strip on the same page drew all of them, so one page showed
            two different answers to "what am I holding on this match",
            and the smaller of the two was the one beside the live
            score. Named by count with the outcome drawn, so the reader
            can tell which of them these figures belong to. NOT a second
            block: a card is not the ledger, and the strip already is
            one. */}
        {positions.length > 1 && (
          <Quiet testid="live-position-more" code="not-the-only-one">
            {positions.length} positions are open on this match. The
            figures on this card — hazard, position and exit lines — are
            the one drawn above{held?.position?.outcome_key
              ? ` (${held.position.outcome_key})` : ""} and no other.
            The watched strip on this page draws every one of them.
          </Quiet>
        )}
        {/* 7 — THE OPERATOR'S OWN LINES, under the position they are
            about. The heading says YOUR because the numbers are his and
            were fixed before the position existed; this card evaluates
            nothing and reports what the gate found. */}
        <Rule label="your exit lines" />
        <ExitLines p={held} />
      </div>
    </article>
  );
}

// ---------------------------------------------------------------------
// THE SECTION
// ---------------------------------------------------------------------

/** Which declared matches belong in this section.
 *
 *  IN PLAY, OR A TAPE THAT COULD NOT BE READ — and the second is not an
 *  oversight. `state.in_play` is FAIL-CLOSED false on a failed read, so
 *  filtering on it alone would drop exactly the fixtures whose state is
 *  unknown, and drop them SILENTLY into a section that then reads as
 *  "these are all the live matches". "We could not look" is not "it is
 *  not running", and the card that says so is the point. */
export function isLiveish(m: WatchedMatch | null | undefined): boolean {
  // `m?.` BECAUSE A LIST CAN CARRY A HOLE. An entry in `matches` that
  // is not a match block read `m.state` here and unmounted the whole
  // page. THE COMPLETE RECORD OF WHAT THE PAYLOAD SENT — including the
  // entries nothing could draw — is the STRIP'S, which counts and names
  // them (`watched-undrawable`); this section draws the subset of the
  // declared set it can read and has never claimed to be the record.
  return m?.state?.in_play === true || tapeVerdictOf(m) === "failed";
}

/** PAGE ORDER IS KICKOFF, NEVER INTEREST. A match must not move between
 *  pages while it is watched, and nothing here may imply a ranking, so
 *  the key is the board's own kickoff where the join found one and the
 *  fixture id where it did not — a stable tiebreak, not a quality. */
function byKickoff(rows: Map<string, BoardRow>) {
  return (a: WatchedMatch, b: WatchedMatch) => {
    const k = (m: WatchedMatch) => {
      const r = m.espn_event_id ? rows.get(m.espn_event_id) : undefined;
      const t = r ? Date.parse(r.kickoff) : NaN;
      return Number.isFinite(t) ? t : Number.POSITIVE_INFINITY;
    };
    const d = k(a) - k(b);
    if (Number.isFinite(d) && d !== 0) return d;
    return a.fixture_id - b.fixture_id;
  };
}

/** WHICH COLUMN A LIVE MATCH BELONGS TO, by the ONE join this section
 *  already makes: the board row on `espn_event_id`, and that row's own
 *  `column ?? league`. `null` where the join found no row — which is
 *  "this page cannot say", never "it is not this column's". */
export function columnOf(m: WatchedMatch,
                         rows: Map<string, BoardRow>): string | null {
  const r = m.espn_event_id ? rows.get(m.espn_event_id) : undefined;
  return r ? (r.column ?? r.league) : null;
}

function LiveSection({ rows, leagues, columns }: {
  rows: BoardRow[];
  leagues: Record<string, LeagueMeta>;
  /** THE COLUMN SET THIS BOARD IS NARROWED TO, or undefined on the full
   *  board where there is nothing to be narrower than.
   *
   *  `/trivela/ucl` renders the same component with the column set
   *  cut to one, and until 2026-09-08 `only` narrowed the COLUMNS and
   *  nothing else — so this section, sitting above them, went on drawing
   *  every live match anywhere. A Liga MX match under way appeared on a
   *  board with no Liga MX column, under a heading that reads as "the
   *  matches under way HERE".
   *
   *  IT IS THE COLUMN SET AND NOT A SLUG. Nothing here knows what `ucl`
   *  is; the next narrowed board is correct without an edit to this
   *  file. */
  columns?: readonly string[] | null;
}) {
  const token = useWatchToken();
  // ONE READ, SHARED WITH THE STRIP ABOVE — see lib/watchedStripFeed.ts
  // for the measurement that moved it there, and for the three defects
  // that were in BOTH copies of the effect this replaces (a straggler
  // overwriting the screen with older data, a hung poll that was
  // invisible and accumulated, and a stale banner armed off the wrong
  // fact).
  //
  // A FAILED READ IS KEPT, AND SINCE 2026-12-21 IT IS SAID HERE. The feed
  // holds the earlier payload across a failed poll, exactly as this
  // effect's `catch` did, so the section does not quietly empty as
  // though no match were live. The refusal used to be left to
  // WatchedStrip; no page renders that any more, so with the backend off
  // this section was simply absent, which reads as "nothing is under
  // way". Every tape age here keeps
  // being measured against the PAYLOAD'S own `generated_at`, so the
  // cards age visibly rather than freezing.
  //
  // AND THE HOOK RETURNS `reread`, WHICH IS WHAT THE PRESS CALLS. This
  // branch parked `LiveSection`'s own `load` in a `loadRef` so a press
  // on a card's tape readout could take a row and show it without
  // waiting out the cadence. The effect that built that `load` is gone
  // and the ref went with it: `reread` IS that handle, with no closure
  // for a card to keep alive past the token that made it, and it is
  // NUMBERED like every other read on the feed — so a scheduled poll
  // already in flight cannot land on top of the press's answer, which
  // the parked `load` had nothing to stop. It is handed to the card as
  // `onTaped` below.
  //
  // WHAT THE FEED CHANGED ABOUT THE RE-READ: it now refreshes the whole
  // live surface rather than these cards alone. That is a consequence
  // of one read, not a decision taken here — WatchedStrip subscribes to
  // the same feed, so the strip and the cards move together on a press
  // exactly as they do on a poll. This branch's note about deliberately
  // NOT refreshing the strip described a page with two independent
  // reads on it; there is one, and a re-read that updated one of two
  // surfaces drawing one payload is the tear the feed exists to
  // prevent.
  const { data, asked, reread, refusal } = useWatchedStrip(token);
  // THE PAGE SURVIVES A POLL. It is state, not a value derived from the
  // payload, so a 15s refresh cannot walk the reader back to page one
  // mid-read. It is clamped where it is READ rather than corrected in an
  // effect: a page that no longer exists must not be rendered, and
  // setting state during render is how a poll and a clamp start fighting.
  const [page, setPage] = useState(0);

  const byEvent = useMemo(() => {
    const m = new Map<string, BoardRow>();
    for (const r of rows) m.set(r.event_id, r);
    return m;
  }, [rows]);

  const all = useMemo(() => {
    const got = Array.isArray(data?.matches) ? data!.matches : [];
    return got.filter(isLiveish).sort(byKickoff(byEvent));
  }, [data, byEvent]);

  // NARROWED WITH THE BOARD, AND THE ONES IT CANNOT PLACE ARE COUNTED.
  // A match is this board's when the board row it joined sits in one of
  // these columns. A match that joined NO row has no column this page
  // can name — so it is neither drawn (which would claim it belongs
  // here) nor silently dropped (which would make the section read as a
  // complete list when it is not). It is said, below, by count.
  const { live, unplaceable } = useMemo(() => {
    if (!columns) return { live: all, unplaceable: 0 };
    const want = new Set(columns);
    const mine = all.filter(
      (m) => { const c = columnOf(m, byEvent); return c != null && want.has(c); });
    const lost = all.filter((m) => columnOf(m, byEvent) == null).length;
    return { live: mine, unplaceable: lost };
  }, [all, columns, byEvent]);

  // NOTHING HAS BEEN READ YET is not a statement about the slate. And a
  // narrowed board with nothing of its own live draws no frame — but it
  // must not swallow a match it could not place, so that one case keeps
  // the section open to say so.
  const unread = refusal === null ? null : (
    <p data-testid="live-section-unread" role="status"
      className="mb-3 rounded-md border border-warn/40 bg-warn/5 px-3 py-2 text-[13px] leading-snug text-warn">
      {refusal.status === 403
        ? "The matches under way were not read: the operator token was refused."
        : refusal.status === 503 && refusal.code === OFFLINE_ANSWER.error
          ? "The matches under way were not read: the server is offline."
        : `The matches under way could not be read (${refusal.status === null ? "no answer" : `HTTP ${refusal.status}`}).`}
      {" "}{live.length > 0 ? "The cards below are from an earlier read." : "Nothing here says whether a match is under way."}
      {refusal.status === 403 ? "" : " This page asks again by itself."}
    </p>
  );
  if (!asked) return null;
  if (live.length === 0 && unplaceable === 0) {
    return unread === null ? null
      : <section aria-label="matches under way — not read" className="mt-8">{unread}</section>;
  }

  const pages = Math.max(1, Math.ceil(live.length / LIVE_PAGE_SIZE));
  const at = Math.min(page, pages - 1);
  const start = at * LIVE_PAGE_SIZE;
  const shown = live.slice(start, start + LIVE_PAGE_SIZE);

  return (
    <section data-testid="live-section" data-pages={pages} data-page={at + 1}
      aria-label="matches under way"
      className="mt-8 rounded-2xl border border-line bg-elev/20 p-4 sm:p-5">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 className="text-lg font-medium text-ink-hi">Under way</h2>
        <p data-testid="live-not-ranked"
          className="font-mono text-[10px] uppercase tracking-[0.16em] text-ink-faint">
          nothing here is ranked · page order is kickoff
        </p>
      </div>
      {unread}
      {/* A MATCH THIS BOARD COULD NOT PLACE IS SAID, NOT DROPPED. On a
          narrowed board the column comes off the board row a match
          joined; a match that joined none has no column this page can
          name, and dropping it would leave a section that reads as the
          complete list of what is under way. Named by count, with the
          route that does show it. */}
      {unplaceable > 0 && (
        <p data-testid="live-unplaceable" data-count={unplaceable}
          className="mb-3 rounded-md border border-warn/40 bg-warn/5 px-2.5 py-1.5 font-mono text-[10px] leading-relaxed text-warn">
          {unplaceable} match{unplaceable === 1 ? " is" : "es are"} under
          way that this board cannot place in a column — {unplaceable === 1
            ? "it joined" : "they joined"} no row on this board, so
          whether {unplaceable === 1 ? "it belongs" : "they belong"} here
          is unknown rather than answered. The full board at
          /trivela draws every declared match.
        </p>
      )}
      {pages > 1 && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 font-mono text-[10.5px] text-ink-faint">
          <span data-testid="live-range">
            {live.length} live · showing {start + 1}–{start + shown.length}
            {` · page ${at + 1} of ${pages}`}
          </span>
          <nav className="flex gap-1.5" aria-label="live pages">
            {Array.from({ length: pages }, (_, i) => (
              <button key={i} data-testid="live-page"
                aria-current={i === at}
                onClick={() => setPage(i)}
                className={`rounded-[5px] border px-2.5 py-0.5 transition-colors ${
                  i === at ? "border-accent/60 text-accent"
                    : "border-line text-ink-low hover:border-line-strong hover:text-ink-hi"}`}>
                {i + 1}
              </button>
            ))}
          </nav>
        </div>
      )}
      {/* THE BOARD'S OWN GRID — same columns, same gap, so a live card
          sits over the column it belongs to rather than on a rhythm of
          its own. */}
      <div className="grid grid-cols-1 gap-6 md:grid-cols-2 xl:grid-cols-4">
        {shown.map((m) => {
          const row = (m.espn_event_id
            ? byEvent.get(m.espn_event_id) : undefined) ?? null;
          const slug = row ? (row.column ?? row.league) : "";
          return (
            <LiveCard key={m.fixture_id} m={m}
              generatedAt={data?.generated_at} row={row}
              /* THE WHOLE RESPONSE, for the sentences that moved onto
                 its envelope. Only the section holds it, and the card
                 follows the payload's own `standing_blocks.where` map
                 to reach them — see `LiveCard`'s `standing`. */
              standing={data}
              /* THE REGISTRY RIDES ON THE RESPONSE, and the card names
                 a refusal out of it rather than out of a list spelled
                 in this file — position.REFUSAL_CODES, verbatim, so a
                 code adopted upstream names itself here the day it
                 ships. An envelope that published none is an empty
                 registry and NOT a licence to guess. */
              registry={data?.refusal_codes ?? {}}
              clubCount={leagues[slug]?.clubs ?? 0} onTaped={reread} />
          );
        })}
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------
// THE SECTION, GUARDED
//
// There was no error boundary anywhere in this frontend until
// 2026-09-11, so an unexpected shape inside a live card unmounted the
// WHOLE page: `<main>` gone, and the picker board and every league
// column dead with a section that sits above them and shares nothing
// with them but a page. This section and the strip read the same
// payload, so they can fail on the same shape, and they are isolated
// from each other as well as from the board — one of them stopping must
// not stop the other.
//
// IT SAYS WHAT HAPPENED. A boundary that renders a blank is not the
// answer here: an absent "Under way" frame reads as "no match is under
// way", which is a claim about a set nobody counted, and it is exactly
// the conclusion this surface exists to refuse. It resets on each new
// payload, so a one-off shape does not keep the frame dark for the life
// of the tab.
// ---------------------------------------------------------------------

export default function GuardedLiveSection(props: {
  rows: BoardRow[];
  leagues: Record<string, LeagueMeta>;
  columns?: readonly string[] | null;
}) {
  const token = useWatchToken();
  // THE SAME SHARED READ THE SECTION ITSELF SUBSCRIBES TO, and it costs
  // no second request — that is what the feed is for. It is read here
  // only for the boundary's reset key: the identity of the payload the
  // children are drawing.
  const { data } = useWatchedStrip(token);
  return (
    <ErrorBoundary resetKey={data?.generated_at ?? ""}
      fallback={(err) => <LiveSectionDidNotDraw err={err} />}>
      <LiveSection {...props} />
    </ErrorBoundary>
  );
}

function LiveSectionDidNotDraw({ err }: { err: unknown }) {
  const said = err instanceof Error
    ? `${err.name}: ${err.message}` : String(err);
  return (
    <section data-testid="live-section-boundary" data-said={said}
      aria-live="polite" aria-label="matches under way — not drawn"
      className="mt-8 rounded-2xl border border-warn/40 bg-warn/5 p-4 sm:p-5">
      <h2 className="text-lg font-medium text-warn">
        The matches under way could not be drawn
      </h2>
      <p className="mt-2 max-w-3xl text-[13px] leading-relaxed text-ink-mid">
        A read came back and the code that draws these cards raised on
        the way through — a shape this surface does not expect. This
        frame is saying so rather than closing, because a frame that is
        not here is read as though nothing were under way, and that is a
        claim about a set nobody counted.
      </p>
      <p className="mt-2 max-w-3xl text-[13px] leading-relaxed text-ink-mid">
        The ranked board below, the review and every other section draw
        from their own reads and are unaffected. Nothing was written
        anywhere.
      </p>
      <p data-testid="live-section-boundary-said"
        className="mt-2 font-mono text-[11px] leading-relaxed text-warn">
        {said}
      </p>
    </section>
  );
}
