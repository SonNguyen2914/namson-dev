// A MATCH STILL BEING PLAYED IS NEVER 100%.
//
// 99.9% rounded to a whole number reads "100%", and 99.97% rounded to one
// decimal reads "100.0%": both say the match is over while the ball is
// moving. This is the other end of the rule `<1%` already follows, that a
// rounded certainty and a real one are not the same claim.
//
// FOR MODEL PROBABILITIES OF A RUNNING MATCH ONLY. A finished match may say
// 100%, a pre-match number keeps its own rounding, and a market price is
// the market's own number and is never passed through here.

/** `>99` (0 digits) or `>99.9` (1 digit) when `percent` would print as
 *  100 at that rounding while the match runs; else null, and the caller
 *  prints its own text. `percent` is on the 0..100 scale. */
export function notYetCertain(
  percent: number, digits: number, running: boolean,
): string | null {
  if (!running || !Number.isFinite(percent)) return null;
  const f = 10 ** digits;
  const prints100 = Math.round(percent * f) >= 100 * f
    || Number(percent.toFixed(digits)) >= 100;
  return prints100 ? `>${(100 - 1 / f).toFixed(digits)}` : null;
}
