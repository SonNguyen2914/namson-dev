// ONE CLOCK FOR ONE VAR REQUEST (website review S8, 2026-12-21).
//
// A preview or an answer is a match read (up to 45 s), sometimes a saved
// rung read (10 s), then one or two LLM calls (55 s each). Each had its own
// timeout and nothing added them up, so a slow match could run past the
// function's 60 s and be killed: the visitor got the platform's error page
// instead of a sentence. Now the route starts one clock and every step
// gets the smaller of its own timeout and what is left.

/** What a request may spend, under the routes' `maxDuration: 60`. The gap
 *  is for the answer itself: rendering, checking and sending it. */
export const ROUTE_BUDGET_MS = 55_000;

/** Below this no LLM call is started: it could not finish, and it would
 *  be charged to the daily budget all the same. */
export const MIN_LLM_MS = 5_000;

export const OUT_OF_TIME = "VAR ran out of time on this match";

/** The moment (ms epoch) this request must stop waiting for anything. */
export const startDeadline = (now = Date.now()) => now + ROUTE_BUDGET_MS;

/** Milliseconds left, never negative. No deadline means no limit. */
export const timeLeft = (deadlineAt?: number, now = Date.now()) =>
  deadlineAt === undefined ? Infinity : Math.max(0, deadlineAt - now);

/** Whether an LLM call may start. A retry is expected to take about as
 *  long as the first call did (`lastCallMs`), so it needs that much. */
export const roomForCall = (deadlineAt?: number, lastCallMs = 0, now = Date.now()) =>
  timeLeft(deadlineAt, now) >= Math.max(MIN_LLM_MS, lastCallMs);

/** A fetch or body read that its AbortSignal.timeout stopped. */
export const isTimeoutError = (e: unknown) =>
  e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError");

/** `p`, or null when the deadline comes first. `p` itself is not stopped. */
export async function withinDeadline<T>(p: Promise<T>, deadlineAt: number): Promise<T | null> {
  let t: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([p, new Promise<null>((r) => { t = setTimeout(() => r(null), timeLeft(deadlineAt)); })]);
  } finally { clearTimeout(t); }
}
