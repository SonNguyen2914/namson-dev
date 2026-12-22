// A LEAGUE DASHBOARD'S READ, AND WHAT IT SAYS WHEN IT FAILS (2026-12-22).
//
// The four dashboards threw away everything but "it failed", so a stopped
// backend read as four broken feeds. The proxy names that outage
// (lib/backendOffline); these three carry the name to the page.
import { OFFLINE_DETAIL, saysBackendOffline } from "./backendOffline";

/** What `readJson` rejects with when the backend is stopped. */
const OFFLINE_READ = Symbol("backend offline");

export async function readJson(r: Response) {
  if (r.ok) return r.json();
  const body: unknown = await r.json().catch(() => null);
  throw saysBackendOffline(r.status, body) ? OFFLINE_READ : r.status;
}

export type FailedRead = { s: "error"; offline?: boolean };

/** The failed state for whatever `readJson` (or the fetch) rejected with. */
export const failedRead = (why?: unknown): FailedRead =>
  ({ s: "error", offline: why === OFFLINE_READ });

/** No pace is named: a failing poll slows down, and waits as long as a
 *  refusal asks (lib/usePoll). */
export const feedDown = (f: FailedRead, feed: string) =>
  f.offline
    ? `${OFFLINE_DETAIL} — ${feed} feed not read, asking again by itself`
    : `${feed} feed unavailable — retrying, less often while it keeps failing`;

type AnyRead = { s: "loading" | "ok" | "error" };

/** THE SLATE'S HEADING, FROM WHAT WAS READ (2026-12-22). "Today's slate ·
 *  live data · 60s poll" used to stand over a scoreboard nobody had read.
 *  The day and the pace are said only of a scoreboard on screen, and the
 *  pace only while every read of its round answers: one failing read slows
 *  the round for all of them (lib/usePoll). */
export function slateHeading(
  today: AnyRead, beside: readonly AnyRead[], allToday: boolean, feed: string,
): { live: string; title: string; note: string | null } {
  if (today.s !== "ok") return { live: "", title: "Matches", note: null };
  return {
    live: " · live data",
    title: allToday ? "Today's slate" : "Next matchday",
    note: beside.some((r) => r.s === "error")
      ? `· ${feed}, read less often while another read fails`
      : `· ${feed}, 60s poll`,
  };
}
