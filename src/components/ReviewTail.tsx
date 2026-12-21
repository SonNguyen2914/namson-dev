// The finished tail under a league column: the header with its count, the
// tail's own sort, and the states of the read. Moved out of ReviewCard.tsx
// on 2026-12-21 so the board does not download the finished CARD until a
// reader opens a tail — the tail is shut on arrival. The rules both files
// keep (captured is not reconstructed, no scoreboard) are written at the
// top of ReviewCard.tsx.
import dynamic from "next/dynamic";
import { useEffect, useId, useState } from "react";
import { leagueLabel } from "../lib/pickerApi";
import {
  DEFAULT_BACK, ReviewLeagueMeta, ReviewRefusal, ReviewRow,
} from "../lib/pickerReview";
import {
  REVIEW_DEFAULT_SORT, REVIEW_SORT_MODES, ReviewSort, isDefaultReviewSort,
  loadReviewOpen, loadReviewSort, reviewModeById, saveReviewOpen,
  saveReviewSort, sortReviewRows,
} from "../lib/pickerReviewSort";
import { failureSentence, readFailure } from "../lib/providerFailure";
import { Eyebrow } from "./ui";

const loadCards = () => import("./ReviewCard").then((m) => m.ReviewCards);
/** Fetch the cards' code ahead of the click. A failure here is silent:
 *  the list below asks again and says so if it still cannot load. */
const warmCards = () => {
  loadCards().catch(() => { /* SWALLOWED(code-split:warm) */ });
};

/* Until the code is here the tail says what it already says while the
   rows are out, word for word. The MARKER differs: `review-loading` is
   the DATA still out, `review-code-loading` is the rows in hand and only
   the card's code missing, so a wait that sticks says which one stuck. */
const ReviewCards = dynamic(loadCards, {
  loading: ({ error }) => error ? (
    <p data-testid="review-code-error"
      className="mt-3 rounded-lg border border-live/30 bg-live/5 px-3 py-2.5 font-mono text-[11px] leading-relaxed text-live">
      The finished cards could not be loaded. Reload the page to try again.
    </p>
  ) : (
    <p data-testid="review-code-loading"
      className="mt-3 font-mono text-[11px] text-ink-faint">
      reading the last {DEFAULT_BACK} days…
    </p>
  ),
});

function ReviewRefusalRow({ r }: { r: ReviewRefusal }) {
  return (
    <li data-testid="review-refusal"
      className="rounded-lg border border-line bg-elev/30 px-3 py-2.5">
      <p className="text-sm text-ink-hi">
        {r.home} <span className="text-ink-faint">vs</span> {r.away}
      </p>
      <p className="mt-1 font-mono text-[11px] text-warn">
        {r.reason}{r.status_detail ? ` — ${r.status_detail}` : ""}
      </p>
    </li>
  );
}

/** The finished tail, below one league column's upcoming fixtures.
 *
 *  It is INSIDE the column on purpose: the league column is where the
 *  operator already looks, and keeping the finished matches there keeps a
 *  league's story continuous instead of sending him to a second page to
 *  find out how the first one turned out. */
/** WHY THIS SECTION PRINTS TWO VERDICTS AND NOT ONE.
 *
 *  A fact about the fit block's METHOD, so it is the tail's and not a
 *  card's — the operator's rule, given three times now (the season
 *  share 2026-09-08, the Champions League cross-league warning
 *  2026-09-09, and this). It stood on every finished row, five deep in
 *  a narrow column, above the numbers it qualifies.
 *
 *  A LITERAL, unlike `confirm_note` at the foot, which is read off the
 *  payload precisely because it states the backend's own rule. This one
 *  states what THIS COMPONENT draws, so this component is its source. */
const FIT_METHOD_NOTE =
  "Two answers, never one. The scoreboard and the tape can disagree, "
  + "and when they do that is the thing worth looking at.";

/** The tail's method note, said once, behind the letter `i`.
 *
 *  MODELLED ON `ColumnNotes` in PickerColumn.tsx and deliberately the
 *  same object: same 16px circle, same neutral-at-rest treatment with
 *  the accent only on hover/focus/open, hover + focus + tap-to-pin,
 *  Escape to shut. A reader who has learnt it on the board does not
 *  learn it again here.
 *
 *  THE PANEL IS NOT ANCHORED TO THE BUTTON. Its positioning context is
 *  the header ROW, which is the full width of the tail, so
 *  `w-[min(30rem,100%)]` resolves against the section and never against
 *  a 16px circle. That matters under `html { overflow-x: clip }`
 *  (globals.css) — a panel sized off the trigger cannot be scrolled to
 *  and cannot be seen. */
function FitMethodNote() {
  const panelId = useId();
  const [pinned, setPinned] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const open = pinned || hovered || focused;
  const shut = () => { setPinned(false); setHovered(false); setFocused(false); };
  return (
    <span className="inline-flex"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onKeyDown={(e) => { if (e.key === "Escape") shut(); }}>
      <button type="button" data-testid="fit-method-open"
        aria-expanded={open} aria-label="why this section prints two verdicts"
        aria-describedby={open ? panelId : undefined}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onClick={(e) => {
          // authoritative, so a second tap closes what hover is holding
          // open — the only way out on a touch screen
          e.preventDefault(); e.stopPropagation();
          setPinned((v) => !v); setHovered(false); setFocused(false);
        }}
        // sans, not mono: the mono lowercase i is serifed at both ends
        // and reads as a figure one at this size — see ColumnNotes
        className={`inline-flex h-[16px] w-[16px] items-center justify-center self-center rounded-full border text-[11px] font-semibold leading-none transition-colors ${
          open ? "border-accent/60 text-accent"
            : "border-line-strong text-ink-low hover:border-accent/40 hover:text-accent"}`}>
        i
      </button>
      {open && (
        <div data-testid="fit-method-note" id={panelId} role="note"
          className="absolute right-0 top-[calc(100%+7px)] z-30 w-[min(30rem,100%)] rounded-lg border border-line-strong bg-elev2 p-3 text-left text-[11px] leading-relaxed text-ink-mid shadow-xl">
          <p className="font-mono text-[9px] uppercase tracking-[0.14em] text-ink-faint">
            how to read &ldquo;whether it fit&rdquo;
          </p>
          <p className="mt-1">{FIT_METHOD_NOTE}</p>
        </div>
      )}
    </span>
  );
}

export function ReviewTail({
  slug, rows, refusals, meta, back, loading, error, read, unreadWhy,
  storeNote,
}: {
  slug: string;
  rows: ReviewRow[];
  refusals: ReviewRefusal[];
  meta?: ReviewLeagueMeta;
  back: number;
  loading: boolean;
  error: string;
  /** DID THE SWEEP COVER THIS COMPETITION? See the three states below. */
  read: boolean;
  /** why it did not, when the page knows; null otherwise */
  unreadWhy: string | null;
  /** set when NOTHING is being frozen anywhere — every read below is a
   *  rebuild, and that is a property of the deployment, not a coincidence */
  storeNote: string | null;
}) {
  const [sort, setSort] = useState<ReviewSort>(() => loadReviewSort(slug));
  /* COLLAPSED UNTIL ASKED FOR (operator, 2026-09-07). The column's
     forward story is what the board is for; the finished list was
     spending the height of every past match under it before anyone had
     asked to see one. Remembered per league, same as the sort. */
  const [open, setOpen] = useState<boolean>(() => loadReviewOpen(slug));
  // a tail left open last time needs the cards as soon as the rows land
  useEffect(() => { if (open) warmCards(); }, [open]);
  const toggle = () => setOpen((o) => { saveReviewOpen(slug, !o); return !o; });
  const mode = reviewModeById(sort.mode)
    ?? reviewModeById(REVIEW_DEFAULT_SORT.mode)!;
  const sorted = sortReviewRows(rows, sort);
  // read off a row rather than restated here: the note is the backend's
  // own sentence about its own rule, and a copy in this file would be a
  // second claim free to fall out of step with the first
  const confirmNote = rows.find((r) => r.fit?.confirm_note)?.fit.confirm_note
    ?? null;
  /* THE TAIL'S TWO FAILURES, READ ONCE EACH. Both used to be printed to
     the reader exactly as the backend composed them — `error` is
     `fetchReview`'s carried `detail`, `meta.error` is
     `f"{type(exc).__name__}: {exc}"` (src/picker/review.py:558). The
     absence is still named here in both cases; the provider's own
     formatting is not. See src/lib/providerFailure.ts. */
  const tailFailure = readFailure(error);
  const leagueFailure = readFailure(meta?.error);

  const apply = (next: ReviewSort) => {
    setSort(next);
    saveReviewSort(slug, next);
  };

  /* IS THE NUMBER OF FINISHED MATCHES KNOWN AT ALL? `rows.length` is 0
     while the request is in flight, after it failed, after THIS
     league's own tail failed, AND WHEN THE SWEEP NEVER COVERED THIS
     COMPETITION — for exactly the same reason it is 0 on a league that
     genuinely played nothing. Four facts, one number, and the header
     must not fold them together.

     `read` WAS THE MISSING FOURTH (2026-09-10), and it is the one that
     did damage. The other three were caught; a competition the payload
     has no key for fell through every guard here, `known` came out
     true, and the tail printed "0 matches" and "No Champions League
     fixtures finished in the last 7 days" over six that were played.
     `review_competitions()` in the backend records that same night and
     rules on it: a competition this surface never read must never be
     rendered as one it read and found empty. This is that rule, on the
     surface that renders it. */
  const known = !loading && !error && read && !meta?.error;

  return (
    <section data-testid="review-tail" data-league={slug}
      aria-label={`${leagueLabel(slug)} finished matches`}
      className="mt-8 border-t-2 border-dashed border-line-strong pt-4">
      {/* THE HEADER IS THE CONTROL, and it keeps saying how much is behind
          it while closed: "finished · 12 matches · last 7d" is the whole
          point of a collapsed section — a reader must be able to decide
          whether to open it without opening it. The count is therefore
          NOT hidden with the body.

          AND A LOADED CONTROL MUST NOT LOOK LIKE AN EMPTY ONE (operator,
          2026-09-08). Every part of this row was drawn in the faintest
          ink on the ladder, so "4 matches" and "0 matches" were the same
          object at a glance — and on a column whose ONLY content is
          behind this control, that made a column holding four matches
          read as a broken empty one. `data-has` says which it is; the
          ink follows it, and it goes no further than one step up the
          gray ladder. A count is not a verdict and gets no colour.

          NOR MAY IT COUNT A READ THAT DID NOT HAPPEN. Printing "0
          matches" while the request is still out, or after it failed, is
          a failed read rendered as a measured absence — on the one
          control a reader uses to decide whether to look. Three states,
          three words: a number, "reading", "not read". */}
      {/* THE HEADER IS A ROW, NOT JUST THE BUTTON (2026-09-09), and it
          is `relative` on purpose: it is the positioning context the
          method note's panel measures its `100%` against. Anchored to
          the 16px circle instead, the panel would be 16px wide and
          unreachable under `html { overflow-x: clip }`. A button cannot
          nest inside a button either, so the affordance is a sibling of
          the toggle rather than a child of it. */}
      <div className="relative flex w-full items-baseline gap-2">
      <button type="button" data-testid="review-toggle"
        /* FOUR VALUES, NOT THREE. "unasked" is a competition this
           sweep never covered and "unread" is one it tried and could
           not — both are honestly "not read" to the eye, and neither
           claims a zero, but they are different facts and a test that
           cannot tell them apart cannot guard the difference. */
        data-has={known ? (rows.length > 0 ? "matches" : "none")
                        : !loading && !error && !read ? "unasked" : "unread"}
        onClick={toggle} onPointerEnter={warmCards} onFocus={warmCards}
        aria-expanded={open}
        aria-controls={`review-body-${slug}`}
        title={!known
          ? (loading
              ? `still reading the last ${back} day${back === 1 ? "" : "s"} — how many finished is not known yet`
              : !error && !read
                ? `the finished-matches read did not cover ${leagueLabel(slug)}, so how many finished is not known — open this for what that means`
                : `the last ${back} day${back === 1 ? "" : "s"} could not be read, so how many finished is not known — open this for the reason`)
          : rows.length > 0
            ? `${rows.length} match${rows.length === 1 ? "" : "es"} finished in the last ${back} day${back === 1 ? "" : "s"} — press to ${open ? "put them away" : "read them"}`
            : `nothing finished in the last ${back} day${back === 1 ? "" : "s"}`}
        className="group flex flex-1 items-baseline gap-2 text-left">
        <span aria-hidden
          className={`font-mono text-[10px] transition-transform ${
            known && rows.length > 0 ? "text-ink-mid" : "text-ink-faint"} ${
            open ? "rotate-90" : ""}`}>▸</span>
        <h4 className={`font-mono text-[11px] uppercase tracking-[0.22em] transition-colors group-hover:text-accent ${
          known && rows.length > 0 ? "text-ink-hi" : "text-ink-mid"}`}>
          finished
        </h4>
        <span data-testid="review-count"
          className={`ml-auto font-mono text-[10px] uppercase tracking-[0.14em] tabular-nums ${
            known && rows.length > 0 ? "text-ink-mid" : "text-ink-faint"}`}>
          {known
            ? `${rows.length} match${rows.length === 1 ? "" : "es"}`
            : loading ? "reading" : "not read"}
          {" · last "}{back}d
        </span>
      </button>
      {/* DRAWN WHEN THE CARDS IT DESCRIBES EXIST, and not otherwise: an
          explainer for a "whether it fit" block that no row is drawing
          explains nothing. It stays put whether the section is open or
          shut, so it does not appear and disappear under the reader's
          cursor as they toggle. */}
      {rows.length > 0 && <FitMethodNote />}
      </div>

      {open && (
      <div id={`review-body-${slug}`} data-testid="review-body">

      {/* EVIDENCE PROVENANCE, not a scorecard. These three numbers say how
          many of the finished fixtures have a frozen read behind them, and
          they sum to the count printed beside them. No outcome is tallied
          on this page. */}
      {meta && meta.finished > 0 && (
        <p data-testid="review-provenance"
          className="mt-1.5 font-mono text-[10px] leading-relaxed tabular-nums text-ink-faint">
          of {meta.finished}: {meta.captured} captured · {meta.reconstructed}{" "}
          reconstructed · {meta.unavailable} with no read
        </p>
      )}

      {/* WHERE THESE ROWS WERE READ FROM, when it is not the one place
          (the national tail, 2026-09-27): the match archive, or ESPN's
          scoreboard where the archive has nothing yet. The backend's own
          sentence, drawn only when it gave one. */}
      {meta?.source && meta.source !== "archive" && meta.source_note && (
        <p data-testid="review-source-note" data-source={meta.source}
          className="mt-1 font-mono text-[10px] leading-relaxed text-ink-faint">
          {meta.source_note}
        </p>
      )}

      {storeNote && (
        <p data-testid="review-store-note"
          className="mt-2 rounded-md border border-skylive/30 bg-skylive/5 px-2.5 py-2 text-[11px] leading-relaxed text-skylive">
          {storeNote}
        </p>
      )}

      {/* The tail's OWN sort — independent of the column above it. Picking
          a book key up there must not reorder the matches down here. */}
      {rows.length > 0 && (
        <div className="mt-3 flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wide">
          <label htmlFor={`review-sort-${slug}`} className="text-ink-faint">
            sort
          </label>
          <select id={`review-sort-${slug}`} data-testid="review-sort"
            value={sort.mode}
            onChange={(e) => {
              const m = reviewModeById(e.target.value)
                ?? reviewModeById(REVIEW_DEFAULT_SORT.mode)!;
              apply({ mode: m.id, dir: m.defaultDir });
            }}
            className="min-w-0 flex-1 rounded-md border border-line bg-bs px-1.5 py-1 uppercase text-ink-mid outline-none transition-colors hover:border-line-strong focus-visible:ring-2 focus-visible:ring-accent">
            {REVIEW_SORT_MODES.map((m) => (
              <option key={m.id} value={m.id}>{m.label}</option>
            ))}
          </select>
          <button data-testid="review-dir" data-dir={sort.dir}
            onClick={() => apply({ ...sort, dir: sort.dir === "asc" ? "desc" : "asc" })}
            aria-label={`finished sort direction ${sort.dir === "asc" ? "ascending" : "descending"} — press to flip`}
            className="shrink-0 rounded-md border border-line px-2 py-1 text-ink-low transition-colors hover:border-line-strong hover:text-ink-hi">
            {sort.dir === "asc" ? "↑ asc" : "↓ desc"}
          </button>
          {!isDefaultReviewSort(sort) && (
            <button data-testid="review-reset"
              onClick={() => apply(REVIEW_DEFAULT_SORT)}
              title="back to the tail's default order — most recent kickoff first"
              className="shrink-0 rounded-md border border-line px-2 py-1 text-ink-faint transition-colors hover:border-line-strong hover:text-ink-mid">
              reset
            </button>
          )}
        </div>
      )}
      {rows.length > 0 && mode.nullNote && (
        <p data-testid="review-null-note"
          className="mt-1.5 font-mono text-[10px] tracking-wide text-ink-faint">
          {mode.nullNote}
        </p>
      )}

      {loading ? (
        <p data-testid="review-loading"
          className="mt-3 font-mono text-[11px] text-ink-faint">
          reading the last {back} days…
        </p>
      ) : tailFailure ? (
        <div data-testid="review-error"
          className="mt-3 rounded-lg border border-live/30 bg-live/5 px-3 py-2.5">
          <p className="font-mono text-[11px] leading-relaxed text-live">
            {failureSentence(tailFailure)}
          </p>
          <p className="mt-1 text-[11px] leading-relaxed text-ink-low">
            The finished matches could not be loaded. Nothing is being shown
            from an earlier request.
          </p>
        </div>
      ) : !read ? (
        /* STATE 2 OF THREE, AND THE ONE WITH NO BRANCH UNTIL NOW.
           The payload carries no key for this competition, so nothing
           about its window was measured. It is NOT the empty state
           below — that state is a finding ("we looked; none finished")
           and this is the absence of one. Six Champions League ties
           finished on the night the difference was drawn as the same
           sentence.

           WHY THE KEY IS THE RIGHT SIGNAL: `assemble_review` writes a
           competition's meta BEFORE it fetches anything, so a
           competition that was read and failed still has a key (and
           lands in the branch below this one). A missing key means the
           sweep never covered it, and means nothing else. */
        <div data-testid="review-unasked"
          className="mt-3 rounded-xl border border-dashed border-line-strong bg-elev p-4">
          <Eyebrow>not read — not zero</Eyebrow>
          <p className="mt-2 text-sm leading-relaxed text-ink-mid">
            The finished-matches read did not cover {leagueLabel(slug)}.
            No window was measured for this competition, so nothing here
            says how many of its fixtures finished — least of all that
            none did.
          </p>
          {/* The reason, WHEN THE PAGE HAS ONE. A blank where a reason
              would go is honest; an invented reason is not. */}
          {unreadWhy && (
            <p data-testid="review-unasked-why"
              className="mt-2 text-[11px] leading-relaxed text-ink-low">
              {unreadWhy}
            </p>
          )}
        </div>
      ) : leagueFailure ? (
        <div data-testid="review-league-error"
          className="mt-3 rounded-lg border border-live/30 bg-live/5 px-3 py-2.5">
          <p className="font-mono text-[11px] leading-relaxed text-live">
            {leagueLabel(slug)} could not be read — {failureSentence(leagueFailure)}.
          </p>
          <p className="mt-1 text-[11px] leading-relaxed text-ink-low">
            This league&apos;s finished fixtures could not be read. The
            failure costs this tail, not the page.
          </p>
        </div>
      ) : sorted.length > 0 ? (
        <ReviewCards rows={sorted} />
      ) : (
        <div data-testid="review-empty"
          className="mt-3 rounded-xl border border-dashed border-line p-4">
          <p className="text-sm text-ink-mid">
            No {leagueLabel(slug)} fixtures finished in the last {back}{" "}
            day{back === 1 ? "" : "s"}.
          </p>
        </div>
      )}

      {refusals.length > 0 && (
        <div data-testid="review-refusals"
          className="mt-4 rounded-xl border border-warn/25 bg-warn/5 p-3">
          <Eyebrow tone="warn">
            not played · {refusals.length} fixture
            {refusals.length === 1 ? "" : "s"}
          </Eyebrow>
          <ul className="mt-2 space-y-2">
            {refusals.map((r) => (
              <ReviewRefusalRow key={r.event_id} r={r} />
            ))}
          </ul>
          <p className="mt-2.5 text-[11px] leading-relaxed text-ink-low">
            A fixture the provider files as over that never actually
            completed — postponed or abandoned. It is listed rather than
            counted as a nil-nil, because reading one as a result would
            invent a match nobody played.
          </p>
        </div>
      )}

      {/* WHY THERE IS NO SCORE ON THIS PAGE. Said out loud, because its
          absence is a decision and an unexplained absence reads as an
          oversight someone will later "fix". */}
      <p data-testid="no-tally-note"
        className="mt-4 text-[11px] leading-relaxed text-ink-faint">
        No tally is kept here, and none will be. A handful of finished
        matches cannot tell a real read apart from luck, so a count of how
        often the favourite won would look like evidence this page does not
        have. Each match says what happened and whether the two verdicts
        agreed; the reading is yours.
      </p>

      {/* The confirm rule, once, VERBATIM from the payload — not retyped
          here, so it cannot drift from the rule the backend actually
          applied. Every card above carries the exploratory label; this is
          where the label's reasoning is written out. */}
      {confirmNote && (
        <p data-testid="confirm-rule-note"
          className="mt-3 border-t border-line pt-3 font-mono text-[10px] leading-relaxed text-warn">
          {confirmNote}
        </p>
      )}
      </div>
      )}
    </section>
  );
}
