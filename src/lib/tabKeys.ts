// THE KEYBOARD HALF OF A TABLIST (2026-12-22): one Tab stop for the row,
// the arrows (wrapping), Home and End move between its tabs and show each.
// For the two rows that draw a panel beneath them; the board's strips
// (LeagueTabs, LeagueRibbon) carry their own, with a loop behind it.
import type { KeyboardEvent } from "react";

/** The index a key moves to from `at` among `n` tabs; null for any other key. */
export function tabStep(key: string, at: number, n: number): number | null {
  if (n < 1) return null;
  if (key === "ArrowRight") return (at + 1) % n;
  if (key === "ArrowLeft") return (at - 1 + n) % n;
  if (key === "Home") return 0;
  if (key === "End") return n - 1;
  return null;
}

/** `onKeyDown` for the element with role="tablist". */
export const tabKeys = (at: number, n: number, pick: (i: number) => void) =>
  (e: KeyboardEvent<HTMLElement>) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const to = tabStep(e.key, at, n);
    if (to === null) return;
    e.preventDefault();
    pick(to);
    e.currentTarget.querySelectorAll<HTMLElement>('[role="tab"]')[to]?.focus();
  };
