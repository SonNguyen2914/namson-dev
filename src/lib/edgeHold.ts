// ONE ANSWER FOR EVERYBODY WATCHING THE SAME MATCH (2026-12-27).
//
// Every open match page asks for the same public data. These reads are
// shared twice: at the CDN, by a short Cache-Control, and in this server, for
// a moment (SERVER_KEEP_MS) and while a read is under way.
//
// THE AGES ADD UP to the hold's total and never more: what the server's copy
// has already used is taken off what the CDN may still use. LIVE is 5 s.
//
// WHAT IS HELD is decided from the ANSWER, never from the request: a 200
// with the route's own content in it. A failure, a refusal, an empty list, a
// "not yet" and anything the backend marks private are passed on and
// forgotten. How long depends on the match in the answer: from 15 minutes
// before kickoff until four hours after it, and whenever the state is not
// plain, it is LIVE.

export type Hold = { fresh: number; stale: number };
export const LIVE: Hold = { fresh: 3, stale: 2 };
/** more than 15 minutes before the next kickoff */
export const AHEAD: Hold = { fresh: 15, stale: 15 };
/** finished, and long enough ago that a corrected score has arrived */
export const SETTLED: Hold = { fresh: 30, stale: 30 };

const MIN = 60_000;
const LIVE_FROM_MS = 15 * MIN;
const LIVE_UNTIL_MS = 4 * 60 * MIN;
const WORDS_BEFORE: ReadonlySet<unknown> =
  new Set(["pre", "scheduled", "NS", "TBD", null, undefined]);
const WORDS_AFTER: ReadonlySet<unknown> =
  new Set(["post", "FT", "AET", "PEN", null, undefined]);

type Body = Record<string, unknown>;
const obj = (v: unknown): Body | null =>
  v !== null && typeof v === "object" && !Array.isArray(v) ? v as Body : null;
const some = (v: unknown): boolean =>
  v !== null && typeof v === "object" && Object.keys(v).length > 0;

type Clock = { state?: unknown; at: unknown };
const clockOf = (m: Body): Clock =>
  ({ state: m.state ?? m.status, at: m.date ?? m.kickoff_utc ?? m.kickoff });

/** What each shared route must carry to be an answer, and whose clock it
 *  runs on (none: LIVE). A route absent here is never shared. */
const ROUTES: ReadonlyArray<readonly [RegExp, {
  full: (b: Body) => boolean; clocks?: (b: Body) => Clock[];
}]> = [
  [/^(mls|epl|laliga|ligamx|comp\/[a-z0-9-]{2,22})\/match\/\d{1,12}$/, {
    full: (b) => some(b.match), clocks: (b) => [clockOf(b.match as Body)] }],
  [/^card\/[a-z0-9-]{1,40}\/\d{1,12}$/, {
    full: (b) => some(obj(b.card)?.layers),
    clocks: (b) => {
      const id = obj(obj(obj(b.card)?.layers)?.identity);
      return id ? [clockOf(id)] : [];
    } }],
  [/^minutes\/[a-z-]{2,22}\/\d{1,12}$/, {
    full: (b) => b.available === true, clocks: (b) => [clockOf(b)] }],
  [/^live-performance\/\d{1,12}$/, { full: (b) => some(b.latest) }],
  [/^news\/fixture\/\d{1,20}$/, {
    full: (b) => obj(b.resolved_fixture)?.fixture_id != null
      || some(obj(b.lineup)?.by_provider),
    clocks: (b) => {
      const f = obj(b.resolved_fixture);
      return f?.fixture_id != null ? [clockOf(f)] : [];
    } }],
  [/^((mls|epl|laliga|ligamx|friendlies)\/scoreboard|comp\/[a-z-]{2,22}\/fixtures|friendlies\/fixtures)$/, {
    full: (b) => some(b.fixtures),
    clocks: (b) => (b.fixtures as unknown[]).map((f) => clockOf(obj(f) ?? {})) }],
  [/^friendlies\/fixtures\/\d{1,12}$/, {
    full: (b) => some(b.fixture), clocks: (b) => [clockOf(b.fixture as Body)] }],
  // prices and model numbers: no match clock of their own
  [/^(mls|epl|laliga|ligamx)\/markets$/, { full: (b) => some(b.games) }],
  [/^(mls|epl|laliga|ligamx)\/odds$/, { full: (b) => some(b.odds) }],
  [/^comp\/[a-z-]{2,22}\/markets$/, { full: (b) => some(b.events) }],
  [/^friendlies\/markets$|^xg\/friendlies$/, { full: (b) => some(b.fixtures) }],
];

export const isShared = (route: string): boolean =>
  ROUTES.some(([re]) => re.test(route));

/** How long one match lets an answer be held, at `now`. */
function paceOf(c: Clock, now: number): Hold {
  const kick = typeof c.at === "string" ? Date.parse(c.at) : NaN;
  if (!Number.isFinite(kick)) return LIVE;
  if (WORDS_BEFORE.has(c.state) && kick > now) {
    // an answer read before the live window must not be seen inside it
    const left = Math.floor((kick - LIVE_FROM_MS - now) / 1000);
    const total = AHEAD.fresh + AHEAD.stale;
    if (left >= total) return AHEAD;
    return left > LIVE.fresh + LIVE.stale ? { fresh: left, stale: 0 } : LIVE;
  }
  return WORDS_AFTER.has(c.state) && now > kick + LIVE_UNTIL_MS ? SETTLED : LIVE;
}

const total = (h: Hold) => h.fresh + h.stale;

/** Prices the backend could not read just now, in a match that is otherwise
 *  whole: worth showing, not worth keeping past the next look. */
const halfRead = (b: Body): boolean => {
  const meta = obj(b.book_meta);
  return [meta, b.book_match, b.books, ...Object.values(obj(meta?.families) ?? {})]
    .some((v) => obj(v)?.status === "unavailable");
};

/** How long this 200 may be shown to others, or null: not at all. */
export function holdFor(
  route: string, body: unknown, headers: Headers, now: number,
): Hold | null {
  const rule = ROUTES.find(([re]) => re.test(route))?.[1];
  const b = obj(body);
  if (!rule || !b) return null;
  if (/\b(private|no-store|no-cache)\b/i.test(headers.get("cache-control") ?? "")
      || headers.has("set-cookie")) return null;
  if (b.available === false || b.status === "unavailable" || some(b.errors)
      || !rule.full(b)) return null;
  // the backend's own "this is an old copy": its state may be old too
  if (b.stale === true || halfRead(b)) return LIVE;
  const paces = (rule.clocks?.(b) ?? []).map((c) => paceOf(c, now));
  return paces.length === 0 ? LIVE
    : paces.reduce((a, h) => (total(h) < total(a) ? h : a));
}

/** The header for a copy already `ageMs` old; undefined when too little is
 *  left to be worth it. Whole seconds, always rounded towards less. */
export function heldControl(hold: Hold, ageMs: number): string | undefined {
  const left = total(hold) - Math.ceil(Math.max(0, ageMs) / 1000);
  if (left < 1) return undefined;
  const fresh = Math.max(1, Math.min(hold.fresh, left - hold.stale));
  const stale = left - fresh;
  return `public, s-maxage=${fresh}`
    + (stale > 0 ? `, stale-while-revalidate=${stale}` : "");
}

/** WHEN THE BACKEND ANSWERED, and the most a copy of it can be old, so a page
 *  can state its age (lib/heldAge). A cached copy keeps it. */
export const READ_AT_HEADER = "X-Read-At";
export const readAtValue = (at: number, hold: Hold) => `${at};max=${total(hold)}`;

// ---------------------------------------------------------------- the server's copy

export const SERVER_KEEP_MS = 2_000;
const MOST_KEPT = 200;
type Kept = { flight?: Promise<unknown>; value?: unknown; at: number };

/** One store per process: each API route is its own bundle. */
const store = (): Map<string, Kept> => {
  const g = globalThis as { __sharedReads?: Map<string, Kept> };
  return (g.__sharedReads ??= new Map());
};
const young = (k: Kept, now: number) =>
  now - k.at >= 0 && now - k.at < SERVER_KEEP_MS;

/** `read()`, made once for everyone who asks for `key` while it is under way,
 *  and for SERVER_KEEP_MS after it when `keep` says it is an answer. Nothing
 *  about the caller may be in `read` or in its result. `withinMs` is the
 *  read's own time limit: one older than that is stuck, and nobody new
 *  waits for it. */
export async function askOnce<T>(
  key: string, read: () => Promise<T>, keep: (v: T) => boolean,
  withinMs: number,
): Promise<T> {
  const kept = store();
  const now = Date.now();
  const had = kept.get(key);
  if (had?.flight && Math.abs(now - had.at) <= withinMs + 1000) {
    return had.flight as Promise<T>;
  }
  if (had && !had.flight && young(had, now)) return had.value as T;
  for (const [k, v] of kept) if (!v.flight && !young(v, now)) kept.delete(k);

  const flight = read();
  kept.set(key, { flight, at: now });
  /** still this read's place, and not a newer one's */
  const mine = () => kept.get(key)?.flight === flight;
  try {
    const value = await flight;
    if (mine()) {
      kept.delete(key);
      if (keep(value)) {
        // full: the oldest copy makes room (a Map keeps its order)
        for (const [k, v] of kept) {
          if (kept.size < MOST_KEPT) break;
          if (!v.flight) kept.delete(k);
        }
        kept.set(key, { value, at: Date.now() });
      }
    }
    return value;
  } catch (e) {
    if (mine()) kept.delete(key);
    throw e;
  }
}
