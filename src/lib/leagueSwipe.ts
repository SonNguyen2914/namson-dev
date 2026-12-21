// SWIPING BETWEEN LEAGUES — the board's phone view and /trivela/leagues.
// Moved out of components/LeagueTabs.tsx on 2026-12-21, unchanged, so the
// leagues page reads the same guards without loading the board's columns.
import { useRef, type TouchEvent } from "react";

/** ONE STEP ALONG THE STRIP, AND IT WRAPS BOTH WAYS (operator,
 *  2026-09-16: "make the carosel a loop, not one sided").
 *
 *  It used to clamp — `Math.max(0, Math.min(len - 1, i + d))` — and the
 *  first entry in `PICKER_COLUMN_ORDER` is `epl`, the league the board
 *  opens on. So the strip's very first state was the one state where one
 *  of its two arrows did nothing at all: ArrowLeft on the Premier League
 *  was a dead key, and the reader's only route to the eighth column was
 *  seven presses the other way. That is the "one sided" in the request.
 *
 *  Modular, in exactly the shape `/trivela/leagues` has used since
 *  it shipped — `(i + delta + n) % n` — because a second, differently
 *  written answer to "what is the league after the last one" is the kind
 *  of copy this tree keeps paying for. ONE STEP FUNCTION, and the arrow
 *  keys and the board's swipe both call it, so the two controls cannot
 *  come to disagree about which league is next.
 *
 *  It does NOT reorder anything. The wrap is a movement over the
 *  operator's declared order, not a rewrite of it.
 *
 *  Null rather than a guess when `from` is not on the strip: a board can
 *  be rebuilt under the reader, and stepping from a league that has left
 *  the declaration has no answer worth inventing. */
export function stepSlug(
  slugs: readonly string[], from: string, d: number,
): string | null {
  const n = slugs.length;
  if (n === 0) return null;
  const i = slugs.indexOf(from);
  if (i < 0) return null;
  /* `+ n` before the modulo: JS `%` keeps the sign of the dividend, so
     `(0 - 1) % 8` is -1 and not 7. */
  return slugs[(((i + d) % n) + n) % n];
}

/** DOES SOMETHING UNDER THIS TOUCH ALREADY OWN SIDEWAYS?
 *
 *  A swipe is only the board's to read if nothing between the finger and
 *  the board body scrolls horizontally — otherwise the same gesture both
 *  scrolls that thing and switches the league, which is a control that
 *  fires while the reader is using a different one.
 *
 *  THE STRIP IS NAMED, and not left to the measurement. It is a real
 *  horizontal scroller with eight leagues on it and the generic test
 *  below would catch it — but a board declaring two columns gives a
 *  strip that fits, and a strip that fits is still the strip. A tab
 *  press is not a board swipe at any column count.
 *
 *  Everything else is asked of the DOM rather than listed: tables, code
 *  blocks, day bands and whatever is added next all answer the same
 *  question — do you overflow sideways, and are you allowed to scroll
 *  it. A list of testids here would be right on the day it was written.
 *
 *  Walks up TO AND INCLUDING the element the handler sits on: if the
 *  board body itself ever becomes a horizontal scroller, the gesture
 *  belongs to it and not to this. */
function carriesTheGesture(target: EventTarget | null, stop: Element): boolean {
  let el: Element | null = target instanceof Element ? target : null;
  for (; el; el = el.parentElement) {
    if (el.matches('[data-testid="league-tabs"]')) return true;
    if (el.scrollWidth - el.clientWidth > 1) {
      const ox = getComputedStyle(el).overflowX;
      if (ox === "auto" || ox === "scroll") return true;
    }
    if (el === stop || el === document.body) break;
  }
  return false;
}

/** SWIPE THE BOARD BODY TO CHANGE LEAGUE (operator, 2026-09-16).
 *
 *  Returns the touch handlers to spread onto the board body, or nothing
 *  at all when the strip is not the control on the page — the desktop
 *  and the tablet steer with the ribbon and its own scroll loop, and a
 *  board-level swipe there would be a second, invisible switcher over a
 *  track that already reads horizontal drags itself.
 *
 *  THE THRESHOLD IS THE ONE `/trivela/leagues` HAS RUN SINCE IT
 *  SHIPPED, to the constant: past 48px, and horizontal by half again
 *  over the vertical. The second half is what keeps a phone usable — the
 *  board is a tall column of cards and nearly every gesture on it is a
 *  scroll, so a swipe that merely leaned sideways would change the
 *  league out from under a reader who was reading.
 *
 *  AND THE DIRECTION CONVENTION IS THAT ONE TOO: dragging leftward
 *  (`dx < 0`) carries the NEXT league in from the right, which is the
 *  way the page's content appears to move under the finger.
 *
 *  NOTHING IS PREVENTED. No `preventDefault`, no `touch-action` — the
 *  gesture is read on `touchend` from where the finger started and where
 *  it left, so vertical scrolling is never intercepted, only ignored. */
export function useLeagueSwipe({ enabled, slugs, picked, onPick }: {
  /** is the tab strip the control on this page at all? */
  enabled: boolean;
  slugs: readonly string[];
  picked: string | null;
  onPick: (slug: string) => void;
}) {
  const from = useRef<{ x: number; y: number } | null>(null);

  if (!enabled || !picked || slugs.length < 2) return {};

  return {
    onTouchStart: (e: TouchEvent<HTMLElement>) => {
      /* ONE FINGER. Two is a pinch or a zoom, and the point that
         happens to be reported first in it is not a swipe. */
      if (e.touches.length !== 1) { from.current = null; return; }
      if (carriesTheGesture(e.target, e.currentTarget)) {
        from.current = null;
        return;
      }
      from.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
    },
    onTouchEnd: (e: TouchEvent<HTMLElement>) => {
      const start = from.current;
      from.current = null;
      if (!start) return;
      const t = e.changedTouches[0];
      if (!t) return;
      const dx = t.clientX - start.x;
      const dy = t.clientY - start.y;
      // horizontal-dominant swipes only — vertical scroll stays free
      if (Math.abs(dx) <= 48 || Math.abs(dx) <= Math.abs(dy) * 1.5) return;
      const to = stepSlug(slugs, picked, dx < 0 ? 1 : -1);
      if (to && to !== picked) onPick(to);
    },
    /* A GESTURE THE BROWSER TOOK OVER IS NOT ONE THE BOARD MAY ALSO
       READ — a scroll that becomes a pull-to-refresh, a finger that
       leaves the window. */
    onTouchCancel: () => { from.current = null; },
  };
}
