// A LEAGUE DASHBOARD'S READ, AND WHAT IT SAYS WHEN IT FAILS (2026-12-22).
//
// The four dashboards threw away everything but "it failed", so a stopped
// backend read as four broken feeds. The proxy names that outage
// (lib/backendOffline); these three carry the name to the page.
import { OFFLINE_DETAIL, saysBackendOffline } from "./backendOffline";
import { failureSentence, readFailure } from "./providerFailure";

/** What `readJson` rejects with when the backend is stopped. */
const OFFLINE_READ = Symbol("backend offline");

/** What it rejects with when the backend could not read a league's table and
 *  said why (its `league_table_unavailable`, src/standings_last_good.py). */
class NamedFailure {
  constructor(readonly why: string) {}
}

export async function readJson(r: Response) {
  if (r.ok) return r.json();
  const body: unknown = await r.json().catch(() => null);
  if (saysBackendOffline(r.status, body)) throw OFFLINE_READ;
  const b = (body ?? {}) as { reason?: unknown; detail?: unknown };
  const why = b.reason === "league_table_unavailable" ? said(b.detail) : null;
  throw why ? new NamedFailure(why) : r.status;
}

/** The backend's sentence, through the same test every provider failure
 *  passes before a reader sees it (lib/providerFailure). */
function said(s: unknown): string | null {
  const f = typeof s === "string" ? readFailure(s) : null;
  return f ? failureSentence(f) : null;
}

export type FailedRead = { s: "error"; offline?: boolean; why?: string };

/** The failed state for whatever `readJson` (or the fetch) rejected with. */
export const failedRead = (why?: unknown): FailedRead =>
  ({ s: "error", offline: why === OFFLINE_READ,
     ...(why instanceof NamedFailure ? { why: why.why } : {}) });

/** "retrying every …" is not said of an outage: the poll slows down while
 *  it lasts (lib/usePoll). */
export const feedDown = (f: FailedRead, feed: string, every: string) =>
  f.offline
    ? `${OFFLINE_DETAIL} — ${feed} feed not read, asking again by itself`
    : `${feed} feed unavailable${f.why ? ` — ${f.why}` : ""}`
      + ` — retrying every ${every}`;

/** What to say above a table the backend served from earlier, because its
 *  newest read failed: how old it is, and why. Null for a fresh one. */
export function tableAge(d: unknown): string | null {
  const t = (d ?? {}) as { stale?: unknown; age_seconds?: unknown; stale_reason?: unknown };
  if (t.stale !== true) return null;
  const min = typeof t.age_seconds === "number" && t.age_seconds >= 0
    ? Math.round(t.age_seconds / 60) : null;
  const age = min === null ? "from an earlier read"
    : min < 90 ? `from ${Math.max(1, min)} min ago` : `from ${Math.round(min / 60)} h ago`;
  const why = said(t.stale_reason);
  return `this table is ${age}, not the latest${why ? ` — ${why}` : ""}`;
}
