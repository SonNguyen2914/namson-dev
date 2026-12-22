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

/** "retrying every …" is not said of an outage: the poll slows down while
 *  it lasts (lib/usePoll). */
export const feedDown = (f: FailedRead, feed: string, every: string) =>
  f.offline
    ? `${OFFLINE_DETAIL} — ${feed} feed not read, asking again by itself`
    : `${feed} feed unavailable — retrying every ${every}`;
