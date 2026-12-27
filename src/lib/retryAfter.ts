// WHEN THE BACKEND SAYS HOW LONG TO WAIT (2026-12-22).
//
// Two public limits answer with a `Retry-After`: the match hubs' and the
// dated builds' budgets (429, up to a minute) and the friendlies' hourly
// lookup cap (503, up to an hour). Every poller used to treat both as any
// other failure and ask again on its own clock, and the proxy dropped the
// header on the way. The proxy relays it now (lib/suggesterProxy) and
// lib/usePoll waits at least that long.
import type { PollOutcome } from "./usePoll";

/** The longest wait obeyed: the backend's own longest window. */
export const RETRY_AFTER_MAX_S = 3600;
/** The wait after a 429 that names none. */
export const LIMITED_WAIT_S = 60;

/** The header as whole seconds, 1 to RETRY_AFTER_MAX_S; null when absent or
 *  unreadable. Both of its forms: seconds, or an HTTP date. */
export function retryAfterSeconds(
  header: string | null | undefined, nowMs = Date.now(),
): number | null {
  const raw = (header ?? "").trim();
  if (raw === "") return null;
  const s = /^\d+$/.test(raw) ? Number(raw)
    : /[a-z]/i.test(raw) ? Math.ceil((Date.parse(raw) - nowMs) / 1000) : NaN;
  if (!Number.isFinite(s)) return null;
  return Math.min(RETRY_AFTER_MAX_S, Math.max(1, s));
}

/** How long this answer asks us to stay away, in ms; 0 when it does not. */
export function askedWaitMs(r: Pick<Response, "status" | "headers">): number {
  if (r.status !== 429 && r.status !== 503) return 0;
  const s = retryAfterSeconds(r.headers.get("retry-after"));
  return (s ?? (r.status === 429 ? LIMITED_WAIT_S : 0)) * 1000;
}

/** What a poll's task returns for an answer that was not OK. */
export const failedAnswer = (r: Pick<Response, "status" | "headers">): PollOutcome =>
  ({ failed: true, waitMs: askedWaitMs(r) });
