import type { WatchedMatch } from "./suggesterApi";

// --- can the tape be read at all? ------------------------------------
//
// THREE ANSWERS, AND THE FIRST TWO ARE NOT THE SAME FACT. This is the
// distinction that must survive the collapse: a competition nobody
// tapes and a tape read that FAILED must never look alike, and neither
// of them is "a quiet match".
//
//   read      the newest state-tape row was read and is described.
//   failed    the read itself failed — position.UnreadableTape reached
//             this response and every field was withdrawn. The route
//             names it (`tape_unreadable`) and nothing here re-derives
//             it.
//   no_row    the read succeeded and there is no row for this fixture.
//             DERIVED FROM THE TWO FIELDS THE ROUTE FILLS OFF THE ROW
//             ITSELF: a row that exists carries a capture clock and a
//             match_state; one that does not carries neither.
//
// FAIL-CLOSED, AND THE ORDER IS THE WHOLE POINT: `failed` is tested
// FIRST, because a failed read also leaves both fields null, and
// reading that as `no_row` would turn "we could not look" into "there
// is nothing there" — the fold this surface exists against.
export type TapeVerdict = "read" | "failed" | "no_row";

export function tapeVerdictOf(m: WatchedMatch | null | undefined): TapeVerdict {
  // READ THROUGH, NOT INTO. An entry in `matches` that is not a match
  // block, or a `refusals` that is not a list, must not raise out of a
  // verdict function — the strip counts the undrawable entries and
  // names them (see `isMatchBlock`), and this returns the honest "no
  // row" for anything it cannot read rather than taking the page down.
  const refusals = m?.state?.refusals;
  if (Array.isArray(refusals)
      && refusals.some((r) => r?.code === "tape_unreadable")) return "failed";
  const st = m?.state;
  if (st == null) return "no_row";
  const noRow = (st.captured_at == null || st.captured_at === "")
    && (st.match_state == null || st.match_state === "");
  return noRow ? "no_row" : "read";
}
