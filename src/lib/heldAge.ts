// HOW OLD AN ANSWER ALREADY WAS WHEN IT ARRIVED (2026-12-27). Match data is
// shared for a few seconds (lib/edgeHold), so "read at" is no longer the
// moment of arrival. The proxy writes down when the backend answered and the
// most a copy can be old; every age the page prints starts from there.

/** a device clock may be this far behind without being called wrong */
const SLACK_MS = 2_000;

/** Milliseconds, 0 for an answer that was not shared. A device clock that is
 *  plainly wrong gives an age outside what is possible: then the most it can
 *  be is used, or the CDN's own count (`Age`) if a copy was kept longer than
 *  asked, so a page never claims to be newer than it is. */
export function heldMs(r: { headers: Pick<Headers, "get"> }, now = Date.now()): number {
  const m = /^(\d{12,14});max=(\d{1,4})$/.exec(r.headers.get("x-read-at") ?? "");
  if (!m) return 0;
  const most = Number(m[2]) * 1000;
  const age = now - Number(m[1]);
  if (age < 0 && age >= -SLACK_MS) return 0;
  if (age >= 0 && age <= most + SLACK_MS) return age;
  const counted = Number(r.headers.get("age") ?? 0) * 1000;
  return counted > most ? counted : most;
}

/** An age the payload states in seconds, as of now rather than as of the
 *  moment the backend wrote it. */
export const agedBy = <T extends number | null | undefined>(s: T, ms: number): T =>
  (typeof s === "number" && ms > 0 ? Math.round(s + ms / 1000) : s) as T;
