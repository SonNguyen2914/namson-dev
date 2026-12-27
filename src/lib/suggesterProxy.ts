// Shared proxy helper for all trivela API routes, and the one
// place the league allowlists are written down.
//
// A REACHED BACKEND IS NEVER REPORTED AS AN UNREACHED ONE. Until
// 2026-09-07 the `await r.json()` sat inside the same `try` as the
// fetch, so THREE different findings arrived at every caller as one
// 502 "Backend unreachable":
//
//   - the backend was never reached (the only true 502 here);
//   - the backend answered 200 with a body that is not JSON — an
//     upstream HTML error page, a proxy's own interstitial, an empty
//     204;
//   - the backend answered 404/500/503 with a non-JSON body, and the
//     real status was thrown away with it.
//
// The second and third are answers. Folding an answer into "we never
// reached it" is the same shape as folding a failed read into an empty
// one: the surface is told nothing happened when in fact something
// did, and the status that named it is gone. So the fetch is now the
// ONLY thing inside the first try, and everything after it relays the
// UPSTREAM STATUS — a 404 stays a 404, a 503 stays a 503 — with the
// unparseable bytes carried as evidence rather than paraphrased.
import type { NextApiRequest, NextApiResponse } from "next";
// EVERY `fetch` IN THIS FILE IS A BACKEND READ, and goes through the one
// that names a stopped backend: lib/backendOffline.
import { backendFetch as fetch, isOffline, relayOffline } from "./backendOffline";
import { retryAfterSeconds } from "./retryAfter";
import {
  READ_AT_HEADER, askOnce, heldControl, holdFor, isShared, readAtValue,
} from "./edgeHold";
// The ONE table of competition display names this repo has. Imported so
// a refusal can NAME the competition it is refusing instead of handing
// the caller a bare slug; `pickerApi` imports nothing, so this is a
// one-way edge and not a cycle.
import { DEFAULT_DAYS, LEAGUE_LABEL } from "./pickerApi";
import { CUP_BOARD_COLUMNS } from "./cupsTab";

const BACKEND = process.env.SUGGESTER_BACKEND_URL || "http://localhost:8000";

/** How much of an unparseable body travels back as evidence. Enough to
 *  identify an HTML error page or a gateway interstitial by eye, and
 *  bounded so a runaway upstream cannot be relayed whole. */
export const RELAYED_BODY_CHARS = 2000;

/** The named answers this helper AUTHORS, as opposed to relays. Every
 *  one is a distinct finding and none of them may be produced for
 *  another's situation. Exported so a guard names them from here
 *  rather than typing the strings a second time. */
export const PROXY_AUTHORED_ERRORS = {
  backend_unreachable: "the fetch itself threw: no status, no body, no "
    + "answer of any kind. The only case in which nothing upstream is "
    + "known.",
  backend_redirected: "the backend answered with a redirect (3xx). It is "
    + "not followed: this proxy asks one fixed backend. 502, with the "
    + "upstream status in `upstream_status`.",
  backend_body_unreadable: "the backend answered with a status and the "
    + "response body could not be read to the end (a broken stream). "
    + "The upstream status is known and travels as `upstream_status`; "
    + "this is NOT `backend_unreachable`.",
  backend_response_not_json: "the backend answered with a status and a "
    + "body that is not JSON — an HTML error page, a gateway "
    + "interstitial, or no body at all. THE UPSTREAM STATUS IS "
    + "RELAYED, not replaced: a 404 stays a 404 and a 200 stays a 200, "
    + "because what the backend said is evidence and this layer has "
    + "no better answer than the one it was given.",
} as const;

/** THE STATUS AN AUTHORED FINDING MAY TRAVEL UNDER, computed — never
 *  chosen at a call site.
 *
 *  The 2026-09-07 fix above is right and stays: a REACHED backend's
 *  status is a fact and a 404 must stay a 404. But relaying the status
 *  is only half a contract. `res.status` is what every reader in
 *  lib/*.ts branches on FIRST — `if (!res.ok) throw` — and under a 2xx
 *  they all fall through to "this is the payload". So when the upstream
 *  answered 2xx and the body was NOT a payload, relaying the 2xx hands
 *  the reader THIS LAYER'S OWN ERROR OBJECT typed as the thing it asked
 *  for:
 *
 *      getJson<SuggestionsResponse>  ->  { error: "…", upstream_status }
 *      fetchBoard                    ->  a Board with no `rows`
 *      wlJson<WatchlistState>        ->  a state with no `monitored_*`
 *
 *  Each of those renders as the branch that means THERE IS NOTHING —
 *  the same census-of-nothing the whole round closed one layer down.
 *  The three body-shape guards those readers gained ("a 200 is not a
 *  payload") cannot catch it either: this object IS an object, so it
 *  passes every one of them.
 *
 *  The wall is that the status is DERIVED from the upstream status
 *  rather than passed in. A non-2xx upstream relays unchanged, exactly
 *  as before. A 2xx cannot: the answer was not a payload, so 502 —
 *  "invalid response from the upstream server", which is literally the
 *  finding — and the upstream's own 2xx travels in `upstream_status`
 *  where it is evidence rather than a contract. `reason` is what tells
 *  this apart from `backend_unreachable`; a reader that words 502 as
 *  "unreachable" without reading `reason` is saying something this
 *  helper never claimed (`backend_body_unreadable` has answered 502 on
 *  a reached backend since 2026-09-07 and has the same requirement). */
export function statusForUnreadableAnswer(upstream: number): number {
  return upstream >= 200 && upstream < 300 ? 502 : upstream;
}

/** A REDIRECT IS AN ANSWER, AND IT IS NOT FOLLOWED (2026-12-21). Every
 *  backend fetch here is `redirect: "manual"`: the request goes to the one
 *  address it was meant for or nowhere. The `Location` is not quoted back. */
export const isRedirect = (r: Response): boolean =>
  r.type === "opaqueredirect" || (r.status >= 300 && r.status < 400);

export function redirectAnswer(upstream: number) {
  return {
    error: "backend_redirected",
    reason: "backend_redirected",
    upstream_status: upstream,
    detail: `the backend answered with a redirect (${upstream}); it was not `
      + "followed",
  };
}

/** The body authored for an answer that is not JSON — one shape for
 *  `proxy()` and for every hand-written relay (`relayJson`). */
export function notJsonAnswer(r: Response, raw: string) {
  return {
    error: "backend_response_not_json",
    reason: "backend_response_not_json",
    upstream_status: r.status,
    upstream_content_type: r.headers.get("content-type"),
    detail: `the backend answered ${r.status} with something that is not `
      + `JSON (${raw.length} characters)`,
    body: raw.slice(0, RELAYED_BODY_CHARS),
    body_truncated: raw.length > RELAYED_BODY_CHARS,
  };
}

/** RELAY AN ANSWER'S BYTES, ALWAYS AS `application/json` (2026-12-21). A
 *  JSON body passes through byte for byte (the card's `content_hash` is over
 *  those bytes); anything else is wrapped exactly as `proxy()` wraps it. */
export function relayJson(
  res: NextApiResponse, r: Response, raw: string,
): void {
  relayRetryAfter(res, r);
  try {
    JSON.parse(raw);
  } catch {
    return res.status(statusForUnreadableAnswer(r.status))
      .json(notJsonAnswer(r, raw));
  }
  res.status(r.status);
  res.setHeader("content-type", "application/json");
  res.send(raw);
}

// --------------------------------------------------------------------
// THE PATH A PROXY PUTS ON THE BACKEND SOCKET IS CONFINED (2026-09-25)
//
// Fifteen legacy WC26 routes built their backend path by interpolating
// a query or path value straight into a template —
// `/api/prediction/${match_id}` — and undici normalises `..` before it
// sends. Measured against a logging stand-in that day:
//
//   /api/bet-suggester/prediction?match_id=../mls/risk%23
//       -> GET /api/mls/risk
//   /api/bet-suggester/team-info/..%2Fmls%2Fjournal
//       -> GET /api/mls/journal
//   /api/bet-suggester/timeline?match_id=../comp/ucl/drift%23
//       -> GET /api/comp/ucl/drift
//   /api/bet-suggester/prediction?match_id=../picker/board%3Fdays%3D30%23
//       -> GET /api/picker/board?days=30
//
// So every route in LEAGUE_PROXY_WITHHELD — the journal, the paper
// ledger (since retired from the backend), open exposure, the quota-spending `drift` — was one `../`
// away, and so was the board, the one GET that WRITES. The allowlists
// were presented as a control and could be walked straight past.
//
// TWO WALLS, EITHER OF WHICH IS ENOUGH ON ITS OWN:
//
//   1. every interpolated value is checked against a strict pattern for
//      what it is (`SEGMENT`) and refused with a named 400 otherwise —
//      a match id cannot carry a `/`, a `.`, a `%`, a `?` or a `#`;
//   2. `proxy()` itself re-checks the FINAL path: it must be the path it
//      normalises to (no `.`/`..` segments, no encoded separators, no
//      fragment) and it must sit under the prefix the calling route
//      declared. A route that forgets wall 1 still cannot leave its own
//      prefix.
//
// e2e/proxy-traversal.spec.ts fires traversal payloads at every proxy
// route in src/pages/api and reads the stand-in backend's own request
// log to prove nothing arrived outside the route's prefix.

/** What an interpolated value may look like, by what it is. */
export const SEGMENT = {
  /** ESPN event ids, fixture ids, league ids. */
  numericId: /^\d{1,12}$/,
  /** The WC26 archive's match ids: `M103`, `QF1`, `SF2`. */
  matchId: /^[A-Za-z0-9_-]{1,32}$/,
  /** Kalshi market tickers: `KXWCGAME-26JUL19ESPENG-ESP`. A dot is
   *  allowed inside a ticker; a run of two is not, so no value can be a
   *  `..` segment. */
  marketId: /^(?!.*\.\.)[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$/,
  /** Competition keys and other slugs: `leagues-cup`, `ucl`. */
  key: /^[a-z0-9-]{1,40}$/,
} as const;
export type SegmentKind = keyof typeof SEGMENT;

/** The value, if it is ONE string of the named kind; otherwise null.
 *  `req.query` values arrive as `string | string[] | undefined`, and a
 *  repeated parameter is refused rather than one half of it chosen. */
export function segment(value: unknown, kind: SegmentKind): string | null {
  return typeof value === "string" && SEGMENT[kind].test(value)
    ? value : null;
}

/** The named 400 for a value that is not what its parameter is. The
 *  value is not echoed: it is attacker-supplied and the reason is the
 *  pattern, not the bytes. */
export function refuseParam(
  res: NextApiResponse, parameter: string, kind: SegmentKind,
) {
  return res.status(400).json({
    error: "invalid_parameter",
    reason: "invalid_parameter",
    parameter,
    detail: `\`${parameter}\` must be ${SEGMENT_WORDS[kind]}. This refusal `
      + "is authored here: no backend was contacted.",
  });
}

const SEGMENT_WORDS: Record<SegmentKind, string> = {
  numericId: "a numeric id (1-12 digits)",
  matchId: "a match id (letters, digits, `_` or `-`, at most 32)",
  marketId: "a market ticker (letters, digits, `_`, `-` or single dots)",
  key: "a key (lower-case letters, digits or `-`, at most 40)",
};

/** Is `backendPath` a path that stays where its route said it would?
 *  Returns null when it is, or the reason it is not. Exported so the
 *  guard spec can hold the rule itself to account, not only the routes
 *  that use it. */
export function confinementBreach(
  backendPath: string, within: string,
): string | null {
  const q = backendPath.indexOf("?");
  const path = q === -1 ? backendPath : backendPath.slice(0, q);
  const query = q === -1 ? "" : backendPath.slice(q + 1);
  if (!path.startsWith("/")) return "the path is not absolute";
  if (/[#\\]/.test(backendPath)) return "the path carries a `#` or `\\`";
  // an encoded separator or dot is decoded by somebody downstream, so
  // no legitimate path on this surface carries one in its PATH part
  if (/%/.test(path)) return "the path part carries a percent-escape";
  if (path.includes("//")) return "the path carries an empty segment";
  if (path.split("/").some((s) => s === "." || s === ".."))
    return "the path carries a `.` or `..` segment";
  let normalised: string;
  try {
    normalised = new URL(path, "http://confinement.invalid").pathname;
  } catch {
    return "the path does not parse";
  }
  if (normalised !== path) return "the path is not its own normal form";
  if (!(path === within || path.startsWith(within.endsWith("/")
    ? within : `${within}/`)))
    return `the path leaves its route's prefix ${within}`;
  if (query && /[\s]/.test(query)) return "the query carries whitespace";
  return null;
}

/** How long a proxy waits on the backend before it says so. The backend
 *  hung twice on 2026-09-25 (worker-pool starvation during a provider
 *  rate-limit storm); with no clock here every open tab held a
 *  serverless invocation until the platform killed it, and the tab got
 *  an HTML error page instead of a named JSON answer. */
export const PROXY_TIMEOUT_MS = 15_000;

/** THE ROUTES THAT MAY WAIT LONGER, BY NAME (2026-09-26). Keyed by the
 *  league catch-all's `<prefix>/<sub-path>`; everything absent here keeps
 *  PROXY_TIMEOUT_MS.
 *
 *  The two boards rebuild ON THE REQUEST PATH whenever their provider
 *  cache expires (championships every 300s, the club board every 90s):
 *  measured 3.0s, 4.9s and 8.5s cold, and past 15s under Kalshi
 *  throttling. At 03:45 PT that day the 15s clock failed the
 *  Championships board on a healthy backend that finished moments later.
 *  45s covers the throttled rebuild and stays under the functions'
 *  `maxDuration` (60s, set in each board's route file). (corrected
 *  2026-11-15) That 60s now holds for the championships route only; the
 *  picker route sets 120s — see the picker entries below. */
export const PROXY_TIMEOUT_BY_ROUTE: Readonly<Record<string, number>> = {
  "championships/board": 45_000,
  /* THE PICKER BOARD AND ITS TAIL WAIT 110s (2026-11-15). A cold club
     board build took 75-157s in prod that night (TRIVELA #451 stops the
     duplicate builds; one build alone is still ~80s), so at 45s the first
     visitor after a quiet spell always got "the board could not be
     built". 110s sits under the 120s `maxDuration` that
     pages/api/picker/[...path].ts sets for it. */
  "picker/board": 110_000,
  /* THE TWO FINISHED TAILS TOO (2026-10-13). They are asked beside their
     board on every load and rebuild on the request path past their own
     cache (300s), and the 15s clock was cutting them off: production's
     HTTP log shows `/api/picker/review` closed by this proxy at 15.0s on
     every cold load from 2026-10-12 to 2026-10-13 (eight of them), and
     `/api/championships/review` twice — each a review the backend was
     still building. The backend's cold review is faster since TRIVELA
     #260, but it still reads every competition's scoreboard, so it gets
     the board's budget. (corrected 2026-11-15) The two route files no
     longer share one `maxDuration`: pages/api/picker/[...path].ts sets
     120s, which the 110s here sits under, and
     pages/api/championships/[...path].ts sets 60s, which the 45s here
     sits under. */
  "picker/review": 110_000,
  "championships/review": 45_000,
};

/** THE SAME BUDGET FOR EVERY COMPETITION'S FIXTURE LIST (2026-10-14).
 *  `comp/{key}/fixtures` is an open set of keys, so it cannot be spelled
 *  in the table above and is matched by COMP_KEY instead.
 *
 *  Production's HTTP log shows `/api/comp/ucl/fixtures` closed by this
 *  proxy at 15.0s on 2026-10-14 04:08Z — the Champions League page and
 *  its rail chip, failed on a cold load. That list rebuilds on the
 *  request path past its own cache (300s near a kickoff) and, before
 *  TRIVELA's fix that day, took 48s cold in-process with live providers
 *  (the ClubElo table read waited out a host that accepted no
 *  connection; open-meteo was read one fixture at a time); 6-8s after
 *  it. Still a provider-bound rebuild, so it gets the boards' 45s under
 *  the same 60s `maxDuration` (set in pages/api/comp/[...path].ts).
 *  Every other comp resource measured under 1s cold and keeps 15s. */
export const COMP_FIXTURES_TIMEOUT_MS = 45_000;

/** AND EVERY MATCH HUB ON THE COMP ROUTE (2026-10-14). The first hub of a
 *  match is built on the request path: ESPN's summary, the Kalshi winner
 *  and every family Kalshi lists for the competition (21 for the UCL),
 *  and the board's frozen read from the live plane. Production's HTTP log
 *  shows `/api/comp/ucl/match/401915416` closed by this proxy at 14.9s on
 *  2026-10-14 09:06Z — Son saw "the backend did not answer within 15s" —
 *  and the same hub answered in 1.4s thirty seconds later. TRIVELA's fix
 *  that day made that first build cheaper (one small Kalshi read per
 *  family instead of a 200-event series page, books and frozen read side
 *  by side); it is still provider-bound, so it gets the fixture lists'
 *  45s under the same 60s `maxDuration` (pages/api/comp/[...path].ts).
 *  Matched for COMP_KEY and for the board-column hub keys COMP_KEY does
 *  not admit (`ligue1`), exactly as the allowlist below matches them. */
export const COMP_HUB_TIMEOUT_MS = 45_000;

/** `board/soon` sweeps every board competition's schedule; cold, that is
 *  many provider reads on the backend's request path, so it gets the
 *  boards' 45s under the 60s `maxDuration` in pages/api/board/[...path].ts. */
export const BOARD_SOON_TIMEOUT_MS = 45_000;

/** How long the proxy waits on `route` (`<prefix>/<sub-path>`). */
export const proxyTimeoutMs = (route: string): number =>
  PROXY_TIMEOUT_BY_ROUTE[route]
  ?? (route === "board/soon" ? BOARD_SOON_TIMEOUT_MS : undefined)
  // built here, not at module load: COMP_KEY is declared further down
  ?? (new RegExp(`^comp/${COMP_KEY}/fixtures$`).test(route)
    ? COMP_FIXTURES_TIMEOUT_MS
    : new RegExp(`^comp/(${COMP_KEY}|${HUB_MATCH_KEYS.join("|")})`
                 + `/match/\\d{1,12}$`).test(route)
      ? COMP_HUB_TIMEOUT_MS : PROXY_TIMEOUT_MS);

const isTimeout = (err: unknown) =>
  err instanceof Error
  && (err.name === "TimeoutError" || err.name === "AbortError");

/** The named 504 for a backend that did not answer in time. JSON, and
 *  distinct from `backend_unreachable`: the request may well have been
 *  delivered, and what is unknown is the answer. */
export function timeoutAnswer(what = "the backend", ms = PROXY_TIMEOUT_MS) {
  return {
    error: "backend_timeout",
    reason: "backend_timeout",
    detail: `${what} did not answer within ${ms / 1000}s. `
      + "The request may have been delivered.",
  };
}

/** THE BACKEND'S OWN WAIT TRAVELS WITH ITS REFUSAL (2026-12-22). Dropped
 *  until then, so a page could not know how long a 429 or the friendlies'
 *  503 asked it to stay away. As seconds, never the raw header. */
export function relayRetryAfter(
  res: Pick<NextApiResponse, "setHeader">, r: Pick<Response, "status" | "headers">,
): void {
  if (r.status !== 429 && r.status !== 503) return;
  const s = retryAfterSeconds(r.headers.get("retry-after"));
  if (s !== null) res.setHeader("Retry-After", String(s));
}

/** What one backend read came to. Everything after it is said per caller, so
 *  callers that share a read (lib/edgeHold) each get the whole answer. */
type Got =
  | { kind: "threw"; err: unknown }
  | { kind: "redirect"; status: number }
  | { kind: "cut"; r: Response; err: unknown }
  /** `body` is undefined when the bytes are not JSON */
  | { kind: "read"; r: Response; raw: string; body: unknown; at: number };

async function readBackend(url: string, init: RequestInit): Promise<Got> {
  let r: Response;
  try {
    r = await fetch(url, { ...init, redirect: "manual" });
  } catch (err) {
    return { kind: "threw", err };
  }
  if (isRedirect(r)) {
    await r.body?.cancel().catch(() => {});
    return { kind: "redirect", status: r.status };
  }
  let raw: string;
  try {
    raw = await r.text();
  } catch (err) {
    return { kind: "cut", r, err };
  }
  const at = Date.now();
  let body: unknown;
  try { body = JSON.parse(raw); } catch { /* the caller names it */ }
  return { kind: "read", r, raw, body, at };
}

/** The hold a finished read may have on `route`; null for all that is not a
 *  whole answer. */
const holdOf = (route: string, g: Got) =>
  g.kind === "read" && g.r.status === 200
    ? holdFor(route, g.body, g.r.headers, g.at) : null;

/** A GET of a shared route: one read for everyone asking now. It carries
 *  nothing of any caller's: no header, no cookie, no credential. */
const readShared = (route: string, url: string, timeoutMs: number) =>
  askOnce(url, () => readBackend(url, {
    headers: { "Content-Type": "application/json" },
    signal: AbortSignal.timeout(timeoutMs),
  }), (g) => holdOf(route, g) !== null, timeoutMs);

/** The headers of a shared answer: when it was read, always, and the CDN's
 *  permission to keep it, for an anonymous request at the route's own
 *  address. */
function setHeld(
  req: NextApiRequest, res: NextApiResponse, route: string, g: Got,
): void {
  const hold = holdOf(route, g);
  if (!hold || g.kind !== "read") return;
  res.setHeader(READ_AT_HEADER, readAtValue(g.at, hold));
  if (!anonymous(req.headers)
      || (req.url ?? "").split("?")[0] !== `/api/${route}`) return;
  const control = heldControl(hold, Date.now() - g.at);
  if (control) res.setHeader("Cache-Control", control);
}

/** The CDN refreshes a copy with the old one's ETag. A 304 would keep the
 *  old copy's X-Read-At too, so a shared route always answers in full. */
const answerInFull = (req: NextApiRequest) => {
  delete req.headers["if-none-match"];
};

export async function proxy(
  req: NextApiRequest,
  res: NextApiResponse,
  backendPath: string,
  within: string,
  timeoutMs: number = PROXY_TIMEOUT_MS,
  /** Set on a 200 ONLY — see EDGE_CACHE_CONTROL. Never on an error, and
   *  cut to NOT_READY_CACHE_CONTROL when the 200 is not an answer yet. */
  cacheControl?: string,
  /** The route's name when its answers are shared (lib/edgeHold). GET only. */
  shared?: string,
) {
  // WALL 2 — see the block above. Checked BEFORE any socket opens, so a
  // refused path never reaches a backend at all.
  const breach = confinementBreach(backendPath, within);
  if (breach) {
    return res.status(400).json({
      error: "proxy_path_refused",
      reason: "proxy_path_refused",
      detail: `this proxy refused to forward: ${breach}. No backend was `
        + "contacted.",
    });
  }
  const url = `${BACKEND}${backendPath}`;
  if (shared) answerInFull(req);
  const got = shared ? await readShared(shared, url, timeoutMs)
    : await readBackend(url, {
      method: req.method,
      headers: { "Content-Type": "application/json" },
      body: ["POST", "PUT"].includes(req.method || "") ? JSON.stringify(req.body) : undefined,
      signal: AbortSignal.timeout(timeoutMs),
    });
  if (got.kind === "threw") {
    if (isTimeout(got.err)) {
      return res.status(504).json(timeoutAnswer(undefined, timeoutMs));
    }
    // NEVER REACHED. Nothing upstream is known, so there is no status
    // to relay and no body to quote.
    return res.status(502).json({
      error: "Backend unreachable",
      reason: "backend_unreachable",
      detail: String(got.err),
    });
  }
  // REACHED, and told to go elsewhere: named, never followed.
  if (got.kind === "redirect") {
    return res.status(502).json(redirectAnswer(got.status));
  }
  // REACHED. From here the upstream status is a FACT and is relayed.
  const r = got.r;
  relayRetryAfter(res, r);
  if (got.kind === "cut") {
    // the same clock covers the body: a backend that sends headers and
    // then stalls is a timeout, named as one, with its status kept
    if (isTimeout(got.err)) {
      return res.status(504).json({
        ...timeoutAnswer(`the backend answered ${r.status} and its body`,
                         timeoutMs),
        upstream_status: r.status,
      });
    }
    return res.status(502).json({
      error: "Backend unreachable",
      reason: "backend_body_unreadable",
      upstream_status: r.status,
      detail: `the backend answered ${r.status}, but the answer was cut off `
        + `(${String(got.err)})`,
    });
  }
  if (relayOffline(res, r)) return;
  const parsed = got.body;
  if (parsed === undefined) {
    // AN ANSWER, NOT AN ABSENCE — and not a payload either. The
    // backend's own status is carried as `upstream_status`; the status
    // this response travels under is DERIVED (see
    // statusForUnreadableAnswer) so that a 2xx upstream cannot hand a
    // reader this object typed as the payload it asked for.
    return res.status(statusForUnreadableAnswer(r.status))
      .json(notJsonAnswer(r, got.raw));
  }
  if (cacheControl && r.status === 200) {
    res.setHeader("Cache-Control",
      saysNotReady(parsed) ? NOT_READY_CACHE_CONTROL : cacheControl);
  }
  if (shared) setHeld(req, res, shared, got);
  res.status(r.status).json(parsed);
}

/** THE PUBLIC BOARD READS MAY BE HELD AT THE EDGE (audit C-19,
 *  2026-11-15). Visitors saw 503s while a cold board was rebuilt; the
 *  backend now answers from a stale copy (TRIVELA #463), and this lets
 *  Vercel's CDN do the same: a 200 is fresh for 60s and may be served
 *  stale for 10 more minutes while ONE request revalidates it.
 *
 *  ONLY THE ROUTES NAMED HERE, ONLY UNDATED, ONLY ANONYMOUS, ONLY A 200.
 *  A `date` board is a different question (no route takes the key today, and
 *  if one ever does it is not held); a request carrying a cookie, an
 *  Authorization or an operator token is never cached even though this
 *  proxy forwards none of them; an error is never cached, so a 503 is
 *  not replayed for a minute after the backend recovered. Admin, ops,
 *  operator and card routes never pass through here with this set. */
export const EDGE_CACHED_ROUTES: ReadonlySet<string> = new Set([
  "picker/board", "picker/review", "championships/board",
  "championships/review", "board/soon",
]);
const held = (fresh: number, stale: number) =>
  `public, s-maxage=${fresh}, stale-while-revalidate=${stale}`;
export const EDGE_CACHE_CONTROL = held(60, 600);

/** THE SLOW-CHANGING READS, HELD TOO (2026-12-21): ratings, counts, tables
 *  and fixture lists. Patterns, because the competition key and the league
 *  prefix are open sets. NOTHING LIVE BELONGS HERE: match hubs, minutes,
 *  live-performance, scoreboards, markets, odds and cards are held by what
 *  they say, for seconds (lib/edgeHold). */
export const EDGE_CACHED_PATTERNS: ReadonlyArray<readonly [RegExp, string]> = [
  [/^field\/(leagues|cups|nations)$/, held(300, 600)],
  [/^site\/stats$/, held(600, 3600)],
  [/^comp\/[a-z][a-z-]{1,20}\/ratings$/, held(300, 900)],
  [/^comp\/[a-z][a-z-]{1,20}\/tournament$/, held(60, 240)],
  [/^[a-z0-9-]+\/(standings|schedule)$/, held(60, 120)],
];

/** A 200 THAT SAYS "NOT YET" OR "THE READ FAILED" (2026-12-21): a `pending`
 *  list, `available: false`, or no fixtures or tables at all. Held like a
 *  full answer it would outlive the failure. An honestly empty table looks
 *  the same from here and is treated the same. */
export function saysNotReady(body: unknown): boolean {
  if (body === null || typeof body !== "object") return true;
  const b = body as Record<string, unknown>;
  const empty = (v: unknown) => v === null || v === undefined
    || (typeof v === "object" && Object.keys(v).length === 0);
  if (b.available === false) return true;
  if ("pending" in b && b.pending !== false && !empty(b.pending)) return true;
  return ["fixtures", "tables", "conferences"].some(
    (k) => k in b && empty(b[k]));
}

/** Held for 15 s, so that a failure is not asked about once per visitor. No
 *  stale-while-revalidate: once it is 15 s old it must not be served again. */
export const NOT_READY_CACHE_CONTROL = "public, s-maxage=15";

/** A request that names nobody. */
const anonymous = (h: NextApiRequest["headers"]): boolean =>
  !h.cookie && !h.authorization && !h["x-admin-token"];

/** The Cache-Control a 200 on this request may carry, or undefined.
 *  `proxy()` shortens it for a 200 that `saysNotReady`. */
export function edgeCacheControl(
  route: string, query: string, headers: NextApiRequest["headers"],
): string | undefined {
  const control = EDGE_CACHED_ROUTES.has(route) ? EDGE_CACHE_CONTROL
    : EDGE_CACHED_PATTERNS.find(([re]) => re.test(route))?.[1];
  if (!control) return undefined;
  if (new URLSearchParams(query).has("date")) return undefined;
  return anonymous(headers) ? control : undefined;
}

// --------------------------------------------------------------------
// THE LEAGUE PROXY SURFACE, IN ONE PLACE
//
// Every `pages/api/<prefix>/[...path].ts` spelled out its own ALLOWED
// set, so the eight lists could only be compared by reading eight
// files — and they had drifted: the backend has served
// /api/ligamx/markets/discovery since the Liga MX plane shipped and
// this proxy 404'd it, exactly as it once 404'd `tournament` on comp
// and `coverage` on friendlies.
//
// WRITING THEM HERE DOES NOT MAKE THE GUARD DERIVED — it makes it
// POSSIBLE. A hand-typed list checked against another hand-typed list
// is one claim checked against a copy of itself. The real route
// surface is a thing the backend PUBLISHES: it is a FastAPI app with
// default settings, so it serves its whole path table at
// /openapi.json. `proxyAllowlistDrift()` below takes that document and
// returns the difference in BOTH directions, so a guard can assert on
// what the backend actually serves instead of on four hand-typed pairs
// — the shape that is why this drift survived an audit that named
// three others. WIRED 2026-09-07 by e2e/proxy-allowlists.spec.ts
// ("every allowlist agrees with the backend's own route table, both
// ways"); until then the function was written and uncalled, and this
// list was still only ever compared to a copy of itself.
export const LEAGUE_PROXY_ALLOWED: Record<string, readonly string[]> = {
  // No `approval` on mls, epl or ligamx, and no `status` on ligamx,
  // since backend PR #299 (2026-10-22): those four routes merged into
  // /api/comp/{key}/status (keys mls|epl|ligamx and the registry
  // slugs), which carries the plane's approval read whole and is
  // forwarded by the comp proxy (COMP_RESOURCES). Read it there.
  mls: ["scoreboard", "schedule", "standings", "markets", "odds"],
  // `markets/discovery` added 2026-09-07: the backend has served
  // /api/ligamx/markets/discovery all along (config.py names it as the
  // Liga MX discovery probe) and this list, copied from the MLS one
  // rather than from the route surface, never carried it.
  ligamx: ["scoreboard", "schedule", "standings", "markets",
           "markets/discovery", "odds"],
  epl: ["scoreboard", "schedule", "standings", "markets",
        "markets/discovery", "odds"],
  // No `approval`: the backend has never served /api/laliga/approval
  // (La Liga's approval state is read from its own /status, which it
  // still serves; mls, epl and ligamx read theirs from
  // /api/comp/{key}/status). The entry was copied from the EPL list and
  // forwarded to a backend 404 — e2e/proxy-allowlists.spec.ts pins the
  // refusal.
  laliga: ["scoreboard", "schedule", "standings", "markets", "odds",
           "status"],
  // THE FOUR LEAGUES THAT JOINED THE BOARD ON 2026-09-08 AND HAD NO
  // PROXY PREFIX AT ALL until 2026-09-15. Measured that day on
  // namson.dev: /api/bundesliga/standings, /api/seriea/standings,
  // /api/ligue1/standings and /api/eredivisie/standings each answered
  // NEXT'S HTML 404 PAGE — 3,729 bytes of `text/html` to a caller that
  // had asked for JSON — while the backend answered all four with a
  // real 200 table on the same request. `src/picker/tables.py` marks
  // these four `routed: False`, which is true of a MATCH HUB and was
  // read as true of the standings route too; the backend has served
  // their tables since the day they joined.
  //
  // ONE ROUTE EACH, AND ONLY ONE. Read off the backend's own
  // /openapi.json the same day: `/api/bundesliga/`, `/api/seriea/`,
  // `/api/ligue1/` and `/api/eredivisie/` hold exactly ONE path apiece
  // — `standings` — against epl's eight and mls's twenty. These leagues
  // serve no page of their own; they exist so a Champions League club
  // has a real ppg, GD/g, rank and tier (see LEAGUE_LABEL in
  // lib/pickerApi.ts), and so the board can rank them. A list copied
  // from the EPL one beside it would have forwarded scoreboard,
  // schedule, markets, odds and approval to a guaranteed backend 404 —
  // the `laliga/approval` shape this file already carries a scar for —
  // so these four stay exact. The drift guard checks both directions
  // against that document, so they cannot quietly stop being exact.
  bundesliga: ["standings"],
  seriea: ["standings"],
  ligue1: ["standings"],
  eredivisie: ["standings"],
  // Deliberately tiny: no standings (none exist for friendlies), no
  // odds, no admin. "coverage" (the backend census) and the hunter's
  // two reads left with their backend routes on 2026-10-21 (backend
  // cleanup C2/C3), as did xg `summary`.
  friendlies: ["scoreboard", "schedule", "markets", "fixtures"],
  xg: ["friendlies"],
  picker: ["board", "review"],
  // THE FIELD PAGE'S TWO READS (2026-09-23), both committed measurements
  // re-served by the backend: the league field off the union-corpus
  // bundle and the three cup fields off `read_axes`. GET-only on the
  // backend, no board assembly behind either, so nothing here can reach
  // the capture that `picker/board` does. Reached through the dynamic
  // `[league]/[...path].ts` proxy — no directory of its own, which is
  // the point of that file.
  //
  // `nations` (2026-09-25): the third read, the four national-team
  // competition fields off the national reader — GET-only, no board
  // behind it either (backend tests/test_field_page_nations.py makes the
  // club assembly, its capture and every file write raise and the route
  // still answers). Forwarded AHEAD of the backend's deploy: see
  // LEAGUE_PROXY_AHEAD.
  field: ["leagues", "cups", "nations"],
  // THE CHAMPIONSHIPS BOARD (2026-09-24): the four national-team columns
  // in the club board's payload shape. ONE ROUTE, and it WRITES NOTHING —
  // unlike `picker/board`, whose every GET freezes a snapshot row, the
  // backend holds this one read-only by construction (its
  // tests/test_championships_route.py makes the club assembly and its
  // capture raise and the route still answers). Forwarded AHEAD of the
  // backend's deploy (retired from LEAGUE_PROXY_AHEAD once 0b94886 deployed).
  // `review` (2026-09-27): the national finished tail, read from the
  // backend's match archive — GET-only and it writes nothing either.
  championships: ["board", "review"],
  // WHICH SWITCH BOXES ARE DRAWN (2026-11-16, Son): `board/soon` — for each of
  // Leagues | Cups | Nations, every competition's kickoff times in the
  // next few days, in ONE read, cached on the backend and shared by every
  // visitor. Kickoff times only: no price, no model, no market. It
  // replaced the UCL and EFL Cup top-bar chips, which each read their own
  // competition's fixture list.
  board: ["soon"],
  // THE HOME PAGE'S RECORD NUMBERS (2026-10-12): `site/stats`, schema
  // site-stats-v1 — four counts (matches studied, competitions, Kalshi
  // markets, backend test functions) each as `raw` and a `display` floor.
  // Public, GET-only and provider-free on the backend (a COUNT over the
  // match archive, a committed manifest, the registry and two numbers
  // held in memory; src/site_stats.py), cached there for ten minutes. It
  // reaches no board and writes nothing. The home page reads it once per
  // visit and falls back to its baked figures when this answers anything
  // else (components/landing/useSiteStats.ts); reached through the
  // dynamic `[league]/[...path].ts` proxy, so no file of its own.
  site: ["stats"],
  // COMP HAS NO LITERAL ROUTES — every one of its paths begins with a
  // competition KEY, so its whole surface lives in the id-route table
  // below. It is listed here anyway, with an empty list, because THIS
  // OBJECT'S KEY SET IS THE SET A DERIVED GUARD ITERATES: a prefix that
  // is not a key here is a prefix `proxyAllowlistDrift` is never asked
  // about, which is precisely how comp came to be the one proxy in the
  // tree still carrying the defect the other eight were audited for.
  // See COMP_RESOURCES.
  comp: [],
  // THE MATCH HUB'S MODEL-VS-MARKET SERIES (2026-10-01, round 5): one
  // id route, `{key}/{event_id}`, read-only on the backend from stored
  // rows (no provider call, no board assembly). Like comp, it has no
  // literal routes; its one pattern is below.
  minutes: [],
  // THE LIVE PLAYER-RATINGS +/- (2026-10-01), read by the match hub's
  // RatingsBlock. ONE ROUTE: `/api/live-performance/{event_id}`, the
  // per-match view, which the backend serves read-only (no provider
  // call, no write — TRIVELA tests/test_live_perf.py makes every
  // provider path raise). No literal sub-path exists, so the list is
  // empty and the route lives in the id table below; the bare
  // `/api/live-performance` list route is not under this prefix and a
  // non-optional catch-all could not forward it anyway.
  "live-performance": [],
  // TEAM NEWS ON EVERY MATCH HUB (2026-10-05, parity W1.6): the hub reads
  // `/api/news/fixture/{fixture_ref}` for its ESPN event id — absences in
  // the provider's words and the XI release minute. GET-only and
  // read-only on the backend (TRIVELA api/main.py: "a route never starts a
  // fetch"; tests/test_team_news_isolation.py keeps it off every model
  // path). No literal route is forwarded — the one read is the id route
  // below — and `coverage` is withheld, with its reason, in
  // LEAGUE_PROXY_WITHHELD.
  news: [],
};

/** The comp proxy's resource set, as a pattern rather than a list.
 *
 *  WHY THIS IS THE ONE PREFIX WITH A REGEX. Every other proxy's routes
 *  are literals under a fixed prefix; comp's are `{key}/{resource}` for
 *  an OPEN set of competition keys (asean, leagues-cup, ucl, uel …), so
 *  the key cannot be enumerated and the resource must be matched
 *  positionally. The regex was already here — it lived inline in
 *  pages/api/comp/[...path].ts, which is exactly why it was invisible
 *  to the drift check that audits the other eight.
 *
 *  WHAT THAT COST, MEASURED 2026-09-07 against the backend's own route
 *  table (`@app.get("/api/comp/…")` in api/main.py): the backend serves
 *  SEVEN comp routes and this proxy forwarded four. The three it 404'd
 *  had no record anywhere, which is the same silent-subset shape as the
 *  Liga MX `markets/discovery` hole — and one of them is worse than
 *  that one was:
 *
 *    {key}/match/{event_id}  NOW FORWARDED. It is the per-match live
 *      read, and the backend's own docstring says why it exists: on the
 *      2026-09-02 Leagues Cup semi-final night the operator watched a
 *      live match with SCORE AND MINUTE ONLY because every competition
 *      outside the four league planes had no per-match route. The route
 *      was then built to close exactly that, mirrors
 *      /api/mls/match/{event_id} key for key — and the four league
 *      proxies forward THEIR twin while this one did not, so the fix
 *      shipped backend-first and could not be reached from the
 *      deployed frontend. Forwarding it exposes no class of data the
 *      mls/epl/laliga/ligamx proxies do not already forward.
 *    {key}/drift  NOW FORWARDED (C26, 2026-10-25). Withheld until then
 *      as expensive and unread; backend #282 serves it from the cached
 *      series read the hubs already make, ends a settled event's window
 *      at close and caches archived bars, and the withheld record said
 *      the day a drift reader was wanted it moves here. One event per
 *      request (`?event=` is required, 8–80 chars, `hours` ≤ 336).
 *    {key}/journal  WITHHELD, with the reason, below.
 *
 *  A note on what this check still cannot see: `/api/comp` itself is a
 *  real backend route and does not start with `/api/comp/`, so
 *  `proxyAllowlistDrift` filters it out. That is not a hole — a bare
 *  `/api/comp` can never reach a NON-optional catch-all, so this proxy
 *  could not forward it whatever the list said. */
export const COMP_KEY = "[a-z][a-z-]{1,20}";
/** The board column keys whose match hub reads `/api/comp/{key}/match/
 *  {event_id}` (lib/compHub.ts NO_MODEL_HUBS; pinned equal by
 *  e2e/every-competition-has-a-hub.spec.ts). */
export const HUB_MATCH_KEYS = ["bundesliga", "seriea", "ligue1", "eredivisie",
                               "unl", "cnl", "afcon"] as const;
export const COMP_RESOURCES = ["fixtures", "markets", "ratings", "status",
                               "tournament", "drift"] as const;

/** The saved pre-kickoff rung of one match (VAR v2). */
export const SAVED_RUNG = /^match\/\d{1,12}\/saved-rung$/;

/** Per prefix, the id-bearing routes the allowlist cannot spell out.
 *  Kept beside the list rather than typed into eight handlers, so a
 *  prefix that gains an id route gains it in one place. */
export const LEAGUE_PROXY_ID_ROUTES: Record<string, readonly RegExp[]> = {
  // `match/{id}/saved-rung` (2026-10-25, backend C8): the archive's
  // frozen pre-kickoff read of one match, which Trivela VAR reads after
  // kickoff. Public, read-only, no outcome field; served for these four
  // leagues only.
  mls: [/^match\/\d{1,12}$/, SAVED_RUNG],
  ligamx: [/^match\/\d{1,12}$/, SAVED_RUNG],
  epl: [/^match\/\d{1,12}$/, SAVED_RUNG],
  laliga: [/^match\/\d{1,12}$/, SAVED_RUNG],
  friendlies: [/^fixtures\/\d{1,12}$/],
  xg: [],
  picker: [],
  field: [],
  championships: [],
  board: [],
  minutes: [new RegExp(`^${COMP_KEY}/\\d{1,12}$`)],
  "live-performance": [/^\d{1,12}$/],
  // the backend accepts a provider reference of up to 20 digits
  news: [/^fixture\/\d{1,20}$/],
  comp: [
    new RegExp(`^${COMP_KEY}/(${COMP_RESOURCES.join("|")})$`),
    // the per-match live read — see COMP_RESOURCES for why this was the
    // loudest of the three holes
    new RegExp(`^${COMP_KEY}/match/\\d{1,12}$`),
    // THE SEVEN HUBS WITH NO MODEL (2026-10-01), by name. They read the
    // per-match route above under the BOARD COLUMN key, and `ligue1`
    // carries a digit COMP_KEY does not admit — so the Ligue 1 hub was
    // refused here before any backend was asked. Named rather than
    // widening COMP_KEY, which would open every comp resource to every
    // digit-bearing key.
    new RegExp(`^(${HUB_MATCH_KEYS.join("|")})/match/\\d{1,12}$`),
  ],
};

/** ROUTES THIS PROXY FORWARDS BEFORE THE BACKEND IT TALKS TO SERVES
 *  THEM — registered, with the reason and the condition that retires the
 *  record, exactly like LEAGUE_PROXY_WITHHELD below, pointing the other
 *  way.
 *
 *  WHY THIS EXISTS AT ALL. The drift guard reads the DEPLOYED backend's
 *  /openapi.json and fails on any forwarded route that table does not
 *  list — the La Liga `approval` shape, a request travelling to a
 *  guaranteed 404 with this layer's blessing. A frontend that ships a
 *  route before its backend deploy is that shape for the length of the
 *  gap, and the honest way through it is to SAY so rather than to wait
 *  or to weaken the guard. A record here is excused from `unserved`; the
 *  moment the backend lists the route the record goes STALE and fails
 *  (`staleAhead`), so it cannot outlive the gap it describes.
 *
 *  In the gap a forwarded request reaches the backend's own 404, which
 *  the page names like any other failed read — never an empty board. */
export const LEAGUE_PROXY_AHEAD: Record<string, Record<string, string>> = {
  // Empty since backend 0b94886 (2026-09-25) deployed both
  // /api/championships/board and /api/field/nations; the national finished
  // tail's `review` record retired 2026-10-01, when the deployed backend
  // (Oct-1 merge queue) listed /api/championships/review.
  // `board/soon` retired 2026-11-17: TRIVELA PR 481 deployed GET /api/board/soon.
};

/** ROUTES THE BACKEND SERVES THAT THIS PROXY DELIBERATELY DOES NOT
 *  FORWARD — registered, with the reason, one entry per route.
 *
 *  WHY A REGISTER AND NOT SILENCE. Run against the backend's own
 *  /openapi.json on 2026-09-07, `proxyAllowlistDrift` returned thirteen
 *  MLS routes the backend serves and this proxy 404s. Every one of them
 *  is a deliberate narrowing and NOT ONE OF THEM SAID SO ANYWHERE: the
 *  same silent-subset shape as the Liga MX discovery hole beside it,
 *  pointing the other way. A reader comparing the two lists could not
 *  tell a decision from an omission, which is the only thing that made
 *  `markets/discovery` survive an audit that named three other drifts.
 *
 *  So the check FAILS BOTH WAYS, which is what makes it converge:
 *  a served route in neither the allowlist nor this register is a NEW
 *  hole and fails; and a record here for a route the backend no longer
 *  serves is a record left standing after its condition closed, and
 *  fails too. Adding a route to the allowlist means deleting its record
 *  here — the two cannot both be true.
 *
 *  NONE OF THESE IS CALLED FROM ANY SURFACE IN src/ (checked 2026-09-07
 *  by enumerating every /api/<prefix>/ literal in the tree). If one is
 *  ever needed, the entry is removed and the route added above — that
 *  is the decision, taken once, in the open. */
export const LEAGUE_PROXY_WITHHELD: Record<string, Record<string, string>> = {
  mls: {
    // THE JOURNAL SURFACE. These carry stated size, price paid, P&L and
    // open exposure — the fields the journal's public projection
    // redacts and the reason the watched-strip route is `_admin_ok`
    // gated. namson.dev is public and this proxy injects no credential,
    // so forwarding them would put the operator's positions behind a
    // URL and nothing else.
    journal: "the personal journal: considered, taken and passed, with "
      + "the denominator. Positions, on a public frontend.",
    risk: "the risk engine's live state and CURRENT OPEN EXPOSURE. The "
      + "route calls itself public read-only; this proxy still does not "
      + "forward it, because exposure is a position figure and the "
      + "decision to publish one is not this file's to take.",
    // THE ANALYSIS SURFACE. Expensive by construction — the backend's
    // own comments put audit / model-eval in one cost class (a
    // rolling-origin ladder and a bootstrap over 300-510 fixtures) —
    // and none of it is read by a browser. `corpus`, `replay/{run_id}`,
    // `paper` and `decision-sheet/{event_id}` were recorded here until
    // 2026-10-22: the backend no longer serves them, so their records
    // were retired (the drift guard fails on a record that outlives
    // its route). A public proxy in front of
    // them is an unauthenticated way to spend the backend's CPU.
    audit: "per-lock replay and hash recomputation. Same cost class.",
    "model-eval": "the rolling-origin ladder with a bootstrap over "
      + "300-510 fixtures. Same cost class.",
    scorer: "settled journal rows scored — CLV, then calibration "
      + "against the market's Brier. Reads the journal.",
    slate: "the slate scorecard: every fixture on a matchday "
      + "classified. Operator evidence.",
    // THE OPERATIONAL SURFACE. Observability and per-fixture briefings
    // built for a live operator session, not for a page load.
    metrics: "scheduler health, quote freshness, lock success and "
      + "missed locks — observability, for the operator.",
    "briefing/{event_id}": "everything needed to reason about one "
      + "fixture right now, in one call. Built for a live session; the "
      + "public per-fixture surface is the card route.",
    "stats-coverage": "how many completed matches hold team, provider-xG "
      + "and player stats. An ingest verification read.",
  },
  news: {
    coverage: "per-source, per-competition capture counts and the shared "
      + "API-Football budget ledger (own cap, account usage) — an operator "
      + "read about the capture job, not about a match. No surface in src/ "
      + "reads it (checked 2026-10-05); the hub reads only "
      + "fixture/{fixture_ref}.",
  },
  // Keyed by the route's OPENAPI SPELLING, `{key}` included — that is
  // the string `proxyAllowlistDrift` compares against, so a record
  // written any other way would read as stale on the first run.
  comp: {
    "{key}/journal": "the personal journal for one viewer competition, "
      + "with its denominator: entries considered, taken and passed. "
      + "Positions, on a public frontend — the same reason the mls "
      + "journal is withheld above. src/pages/trivela/leagues.tsx "
      + "already tells the reader the backend still serves it.",
  },
  site: {
    beacon: "the build beacon (backend #250, 2026-10-12): a local or CI "
      + "build of either repo pings it once so Son learns when someone "
      + "builds the code. Builds call the BACKEND directly; nothing in "
      + "src/ reads it, and a public proxy in front of it would let any "
      + "visitor forge build sightings. Withheld by design.",
  },
};

/** A concrete value to stand in for one OpenAPI path parameter, by the
 *  parameter's own name. Anything not named here probes as "1", which
 *  is right for every numeric id on this surface. */
export const OPENAPI_PROBE_VALUES: Record<string, string> = {
  // a competition key is a slug, never a number — "leagues-cup" is a
  // real one and carries the hyphen that broke an earlier regex
  key: "leagues-cup",
};

/** GUARDS THIS FILE HAS WRITTEN AND NOT WIRED — registered, because an
 *  unrun guard is prose and this file has already said what prose is
 *  worth. Empty is the correct state; a name parked here is a hole with
 *  a closing condition, not a shrug.
 *
 *  RETIRED 2026-09-07 — `allowlist_drift_unwired`. It recorded that
 *  `proxyAllowlistDrift` and LEAGUE_PROXY_WITHHELD had no caller, so
 *  the allowlists were checked only against typed pairs in
 *  e2e/proxy-allowlists.spec.ts — one claim checked against a copy of
 *  itself — and every drift named in this file (comp/match,
 *  ligamx/markets/discovery, laliga/approval, comp/tournament,
 *  friendlies/coverage) had been found by a person reading two lists
 *  rather than by a test. Its closing condition was that the spec fetch
 *  the backend's /openapi.json and assert, for every key of
 *  LEAGUE_PROXY_ALLOWED derived with Object.keys, that
 *  proxyAllowlistDrift returns unforwarded, unserved and staleWithheld
 *  all empty, failing loudly rather than skipping when the document
 *  cannot be read. That test now exists ("every allowlist agrees with
 *  the backend's own route table, both ways"), and the same spec pins
 *  the retirement both ways: the record may not still stand, and the
 *  register may not be emptied of records that still carry a hole. */
export const PROXY_GUARDS_OPEN: Record<string, {
  finding: string; closes_when: string;
}> = {};

/** An OWN entry of a slug-keyed table, or undefined.
 *
 *  `table[prefix]` is not the same question as "is `prefix` declared in
 *  this table", and the difference stopped being academic the day the
 *  prefix came out of the URL. `LEAGUE_PROXY_ALLOWED["constructor"]`
 *  answers with Object's constructor — TRUTHY, and with no `.includes`
 *  — so the guard below would have passed its `if (!list)` check and
 *  then thrown a TypeError, which Next renders as a 500 HTML page. A
 *  request that names nothing would have come back looking exactly like
 *  a broken server, which is the whole defect this round is about,
 *  arriving through the fix for it. `toString`, `valueOf` and
 *  `__proto__` are the same shape. */
function ownEntry<T>(table: Record<string, T>, prefix: string): T | undefined {
  return Object.prototype.hasOwnProperty.call(table, prefix)
    ? table[prefix] : undefined;
}

/** True when `segs` is a route this prefix's proxy forwards. */
export function leagueRouteAllowed(prefix: string, segs: string): boolean {
  const list = ownEntry(LEAGUE_PROXY_ALLOWED, prefix);
  if (!list) return false;
  return list.includes(segs)
    || (ownEntry(LEAGUE_PROXY_ID_ROUTES, prefix) || []).some(
         (re) => re.test(segs));
}

/** WHY AN ABSENT ROUTE MAY NOT RENDER AS HTML.
 *
 *  Measured on namson.dev 2026-09-15: five slugs the board names —
 *  bundesliga, seriea, ligue1, eredivisie and the folded campeones —
 *  answered /api/<slug>/standings with Next's own 404 PAGE: 3,729 bytes
 *  of `text/html` beginning `<!DOCTYPE html>`. Every caller on this
 *  surface asks for JSON and parses what it gets, so that page does not
 *  arrive as "there is no such route". It arrives as whatever the
 *  parser does with a `<` — a SyntaxError in one reader, a null in
 *  another, a rendered census-of-nothing in a third — and not one of
 *  those says the route is absent. An absence and a breakage became
 *  indistinguishable, which is the same folding `proxy()` above was
 *  rewritten to refuse one layer down.
 *
 *  So a refusal is AUTHORED, in JSON, and it names which of two
 *  findings it is. Both travel under 404 — "not a thing here", as
 *  distinct from the 502 `proxy()` authors for "we could not get an
 *  answer" — and neither contacts a backend at all:
 *
 *    route_not_forwarded      the prefix IS a declared proxy and this
 *                             sub-path is not on its list. The refusal
 *                             the nine per-league handlers have always
 *                             authored.
 *    competition_not_proxied  no prefix is declared for this slug, so
 *                             nothing under it is forwarded. campeones
 *                             is the case that prompted this: it is
 *                             FOLDED into the mls and ligamx columns
 *                             rather than drawn as one of its own, and
 *                             the backend publishes no /api/campeones/
 *                             path of any kind (checked against
 *                             /openapi.json the same day), so a route
 *                             here would forward to a guaranteed 404.
 *
 *  `error` keeps the exact sentence the nine handlers already emitted —
 *  every guard in e2e/proxy-allowlists.spec.ts reads it — and the rest
 *  is added beside it rather than in place of it. */
export type LeagueRouteRefusal = {
  error: string;
  reason: "route_not_forwarded" | "competition_not_proxied";
  competition: string;
  /** Only when a name is actually known. A prefix like `comp` or
   *  `picker` has none, and inventing one from the slug would put a
   *  machine key where a reader expects a competition. */
  competition_name?: string;
  route: string;
  detail: string;
};

/** A path segment, bounded and stripped, safe to quote back. The prefix
 *  and the sub-path both come from the URL now, so neither is echoed
 *  unedited. */
const quotable = (s: string, max: number) =>
  s.replace(/[^A-Za-z0-9/_.-]/g, "").slice(0, max) || "(unnamed)";

export function leagueRouteRefusal(
  prefix: string, segs: string
): LeagueRouteRefusal {
  const slug = quotable(prefix, 40);
  const route = quotable(segs, 120);
  const declared = ownEntry(LEAGUE_PROXY_ALLOWED, prefix) !== undefined;
  const name = ownEntry(LEAGUE_LABEL, prefix);
  return {
    error: `unknown ${slug} route`,
    reason: declared ? "route_not_forwarded" : "competition_not_proxied",
    competition: slug,
    ...(name ? { competition_name: name } : {}),
    route,
    detail: declared
      ? `the ${slug} proxy forwards a named set of routes and `
        + `"${route}" is not one of them (GET only). This refusal is `
        + "authored here: no backend was contacted, so it is not an "
        + "upstream 404 and not a failure of one."
      : `${name ? `${name} (${slug})` : `"${slug}"`} has no proxy prefix `
        + "in this frontend, so no route under it is forwarded — "
        + "standings included. That is a declaration in "
        + "LEAGUE_PROXY_ALLOWED, not a breakage: no backend was "
        + "contacted. An absent route is a fact, and this JSON says so "
        + "where Next's HTML 404 page could only be guessed at.",
  };
}

/** The refusal, written to the response. One line at every call site so
 *  the shape cannot drift between the ten handlers that author it. */
export function refuseLeagueRoute(
  res: NextApiResponse, prefix: string, segs: string
) {
  return res.status(404).json(leagueRouteRefusal(prefix, segs));
}

/** One prefix's drift against the backend's OWN published path table.
 *
 *  `paths` is the `paths` object of the backend's /openapi.json — the
 *  real route surface, not a copy of this file. Returns both
 *  directions, because each is a different defect:
 *
 *    unforwarded  the backend serves it and this proxy 404s it. The
 *                 Liga MX discovery shape: a working backend route
 *                 that no browser can reach.
 *    unserved     this proxy forwards it and the backend has no such
 *                 route. The La Liga `approval` shape: a request that
 *                 travels to a guaranteed 404 with the proxy's blessing.
 *
 *  A route with a `{param}` segment is reported under its literal
 *  OpenAPI spelling; the id patterns above are matched against it so a
 *  templated path this proxy DOES forward is not reported as a hole.
 */
export function proxyAllowlistDrift(
  prefix: string,
  paths: Record<string, unknown>
): { unforwarded: string[]; unserved: string[]; staleWithheld: string[];
     staleAhead: string[] } {
  const head = `/api/${prefix}/`;
  const served = Object.keys(paths)
    .filter((p) => p.startsWith(head))
    .map((p) => p.slice(head.length));
  const idRe = LEAGUE_PROXY_ID_ROUTES[prefix] || [];
  const withheld = LEAGUE_PROXY_WITHHELD[prefix] || {};
  // A templated segment stands for the ids the pattern accepts, so a
  // pattern that would match a concrete id under this template counts
  // the route as forwarded rather than missing.
  //
  // The substitution is PER PARAMETER NAME, read out of the backend's
  // own spelling of the path. It was a bare "1", which is a fine stand-
  // in for `{event_id}` / `{fixture_id}` / `{run_id}` and a wrong one
  // for `{key}`: a competition key is a slug, so every comp route
  // probed as "1/fixtures" and could never match a pattern written for
  // the keys the backend actually takes. A guard that cannot match
  // reports every route as a hole, which is as useless as one that
  // matches everything.
  const probe = (tpl: string) => tpl.replace(
    /\{([^}]+)\}/g, (_m, name: string) => OPENAPI_PROBE_VALUES[name] ?? "1");
  // A NEW HOLE: the backend serves it, the proxy 404s it, and nobody
  // has written down that this was a decision.
  const unforwarded = served.filter((s) =>
    !(LEAGUE_PROXY_ALLOWED[prefix] || []).includes(s)
    && !Object.prototype.hasOwnProperty.call(withheld, s)
    && !idRe.some((re) => re.test(probe(s))));
  // FORWARDED TO A GUARANTEED 404 — the La Liga `approval` shape.
  const servedProbes = new Set(served.map(probe));
  const ahead = LEAGUE_PROXY_AHEAD[prefix] || {};
  const isAhead = (a: string) =>
    Object.prototype.hasOwnProperty.call(ahead, a);
  const unserved = (LEAGUE_PROXY_ALLOWED[prefix] || [])
    .filter((a) => !served.includes(a) && !servedProbes.has(a)
      && !isAhead(a));
  // …AND AN "AHEAD" RECORD THE BACKEND HAS CAUGHT UP WITH, or one naming
  // a route this proxy does not even forward. Either way it is prose
  // that outlived the gap it described.
  const staleAhead = Object.keys(ahead).filter((a) =>
    served.includes(a) || servedProbes.has(a)
    || !(LEAGUE_PROXY_ALLOWED[prefix] || []).includes(a));
  // A RECORD LEFT STANDING AFTER ITS CONDITION CLOSED. The register
  // names a route the backend no longer serves, or one the allowlist
  // has since adopted — either way the prose has outlived the hole,
  // which is the failure the register exists to prevent.
  const allowed = new Set(LEAGUE_PROXY_ALLOWED[prefix] || []);
  const staleWithheld = Object.keys(withheld)
    .filter((w) => !served.includes(w) || allowed.has(w));
  return {
    unforwarded: unforwarded.sort(),
    unserved: [...unserved].sort(),
    staleWithheld: staleWithheld.sort(),
    staleAhead: staleAhead.sort(),
  };
}

// --------------------------------------------------------------------
// THE SAME SPLIT, FOR THE HAND-WRITTEN PROXIES
//
// `proxy()` above is used by 30-odd routes; five more are written by
// hand because they resolve an identity, forward exactly one header, or
// pass bytes through unedited. Every one of them had the SAME shape the
// helper had — the fetch AND the body read inside one `try`, with a
// single 502 "Backend unreachable" at the bottom — so a resolver that
// answered 200 with an HTML error page was reported to the surface as a
// backend that was never contacted. In resolve.ts it was worse than a
// wrong word: one unparseable answer threw out of the worker pool and
// took every successfully resolved id on the batch with it.
//
// These two helpers exist so the split is made once instead of five
// times. Neither invents a sentence: each returns the evidence and lets
// the route say what it means in its own words.

/** A backend read that keeps "never reached" apart from "answered". */
export type Reached =
  /** `upstreamStatus` is what the backend itself said. It differs from
   *  `res.status` in one case: a redirect, where `res` is the named 502
   *  `reach` authored in its place. */
  | { reached: true; res: Response; upstreamStatus: number }
  | { reached: false; detail: string; timedOut: boolean };

/** fetch(), with the throw turned into a value. NOTHING else is inside
 *  the try — the body is read by `readJson` below, so a body that
 *  cannot be parsed can never be reported as a backend that was never
 *  contacted.
 *
 *  A REDIRECT IS NOT FOLLOWED: it comes back as the named 502
 *  (`redirectAnswer`), so every relay answers it by relaying it.
 *
 *  BOUNDED (2026-09-25) by the same PROXY_TIMEOUT_MS as `proxy()`, unless
 *  the caller brings its own signal. A timeout comes back as
 *  `timedOut: true` so the route can answer the named 504
 *  (`timeoutAnswer`) rather than calling a slow backend unreachable. */
export async function reach(url: string, init?: RequestInit):
    Promise<Reached> {
  try {
    const r = await fetch(url, {
      ...init, signal: init?.signal ?? AbortSignal.timeout(PROXY_TIMEOUT_MS),
      redirect: "manual",
    });
    if (!isRedirect(r)) {
      return { reached: true, res: r, upstreamStatus: r.status };
    }
    await r.body?.cancel().catch(() => {});
    return { reached: true, upstreamStatus: r.status,
             res: Response.json(redirectAnswer(r.status), { status: 502 }) };
  } catch (err) {
    return { reached: false, detail: String(err), timedOut: isTimeout(err) };
  }
}

/** `reach`, for a hand-written relay of a shared route (the card): one read
 *  for everyone asking now, handed to each caller as its own Response. `held`
 *  puts the hold on that caller's answer once the relay is satisfied with
 *  it. */
export async function reachShared(route: string, backendPath: string):
    Promise<Reached & { held: (req: NextApiRequest, res: NextApiResponse) => void }> {
  const got = await readShared(route, `${BACKEND}${backendPath}`, PROXY_TIMEOUT_MS);
  const held = (req: NextApiRequest, res: NextApiResponse) => {
    answerInFull(req);
    setHeld(req, res, route, got);
  };
  if (got.kind === "threw") {
    return { reached: false, detail: String(got.err), timedOut: isTimeout(got.err), held };
  }
  if (got.kind === "redirect") {
    return { reached: true, upstreamStatus: got.status, held,
             res: Response.json(redirectAnswer(got.status), { status: 502 }) };
  }
  const { r } = got;
  if (got.kind === "read" && isOffline(r)) {
    return { reached: true, res: r, upstreamStatus: r.status, held };
  }
  const body = got.kind === "read" ? got.raw
    : new ReadableStream({ start: (c) => c.error(got.err) });
  const bare = [101, 204, 205, 304].includes(r.status);
  return { reached: true, upstreamStatus: r.status, held,
           res: new Response(bare ? null : body,
                             { status: r.status, headers: r.headers }) };
}

// --------------------------------------------------------------------
// THE LEAGUE CATCH-ALLS, IN ONE FUNCTION
//
// Ten `pages/api/<prefix>/[...path].ts` handlers each rebuilt the same
// four lines. They now call this, so the allowlist, the query bounds
// and the confinement check are made once.

/** THE NUMERIC QUERY PARAMETERS, BOUNDED TO WHAT THE BACKEND ACCEPTS
 *  (read off api/main.py's `Query(ge=…, le=…)` on 2026-09-25). They used
 *  to pass through unbounded — `mls/schedule?days=36500`,
 *  `picker/review?back=99999` reached the backend verbatim — and
 *  `championships/board` has no bound on the backend at all. An
 *  out-of-range or non-integer value is refused here with a named 400
 *  instead of costing a backend round trip. Matched against
 *  `<prefix>/<sub-path>`. */
export const QUERY_BOUNDS: ReadonlyArray<
  [RegExp, Record<string, readonly [number, number]>]
> = [
  [/^(mls|epl|ligamx|laliga|friendlies)\/schedule$/, { days: [1, 14] }],
  [/^friendlies\/fixtures(\/\d{1,12})?$/, { days: [1, 8] }],
  [/^friendlies\/coverage$/, { days: [1, 14] }],
  [/^comp\/[a-z][a-z-]{1,20}\/fixtures$/,
   { days: [1, 60], season: [2020, 2030] }],
  [/^picker\/board$/, { days: [1, 14] }],
  [/^picker\/review$/, { back: [1, 30] }],
  // the backend declares `days: int = 1` with no bound; the picker
  // board's own ceiling is the sane one for its national twin
  [/^championships\/board$/, { days: [1, 14] }],
  [/^championships\/review$/, { back: [1, 30] }],
  [/^xg\/friendlies$/, { days: [1, 8] }],
  // the boxes ask for 4; 7 is a week, the most a "soon" question needs
  [/^board\/soon$/, { days: [1, 7] }],
];

/** Parameters that are integers wherever they appear, bounded or not. */
const INTEGER_PARAMS = ["days", "back", "limit", "hours", "season"];

/** THE QUERY KEYS EACH ROUTE TAKES (2026-12-21). A route absent here takes
 *  NO query at all; an unknown key, or a known one given twice, is the named
 *  400. A route that gains a parameter gains it here. */
export const QUERY_KEYS: ReadonlyArray<readonly [RegExp, readonly string[]]> = [
  [/^(mls|epl|ligamx|laliga|friendlies)\/schedule$/, ["days"]],
  [/^friendlies\/fixtures(\/\d{1,12})?$/, ["days"]],
  [/^xg\/friendlies$/, ["days"]],
  [/^comp\/[a-z][a-z-]{1,20}\/fixtures$/, ["days", "season"]],
  [/^comp\/[a-z][a-z-]{1,20}\/drift$/, ["event", "hours"]],
  [/^picker\/board$/, ["days", "leagues"]],
  [/^picker\/review$/, ["back", "leagues"]],
  // no `date`: the site never asks for a dated board
  [/^championships\/board$/, ["days"]],
  [/^championships\/review$/, ["back"]],
  [/^board\/soon$/, ["days"]],
];

/** THE BOARDS' VALUES, NOT ONLY THEIR KEYS: these four routes answer the
 *  questions the site asks and no others. `leagues` is the Cups tab's list
 *  and the two narrowed pages (`/trivela/ucl`, `/trivela/efl-cup`); the
 *  windows are DEFAULT_DAYS. e2e/proxy-hardening.spec.ts reads the pages and
 *  holds the two equal. What only the e2e specs ask is in
 *  HARNESS_QUERY_VALUES. */
const BOARD_LEAGUES = ["ucl", "eflcup", CUP_BOARD_COLUMNS.join(",")];
export const QUERY_VALUES: Readonly<
  Record<string, Readonly<Record<string, readonly string[]>>>
> = {
  "picker/board": { days: [String(DEFAULT_DAYS)], leagues: BOARD_LEAGUES },
  "picker/review": { back: [String(DEFAULT_DAYS)], leagues: BOARD_LEAGUES },
  "championships/board": { days: [String(DEFAULT_DAYS)] },
  "championships/review": { back: [String(DEFAULT_DAYS)] },
};

/** WHAT ONLY THE E2E SPECS ASK through the real proxy, on top of the site's
 *  own values; a key absent from QUERY_KEYS is admitted with these values.
 *  Read only when `harness()`, so a deployment refuses every one. */
export const HARNESS_QUERY_VALUES: typeof QUERY_VALUES = {
  "picker/board": { days: ["2"], leagues: ["mls"] },
  "picker/review": { back: ["1", "7"], leagues: ["mls"], shots: ["true", "false"] },
};

/** Was this app started by playwright.config.ts? It is the only thing that
 *  sets the variable; it is unset in every deployment. */
const harness = () => process.env.SUGGESTER_E2E_QUERY_KEYS === "on";

/** The harness's own keys (`__holdout_probe`, `__standin_delay_ms`, …),
 *  answered by its local servers. */
const harnessKey = (key: string) =>
  harness() && /^__(holdout|standin)_[a-z0-9_]{1,40}$/.test(key);

/** A VALUE THE SITE NO LONGER ASKS FOR IS USUALLY AN OLD TAB: one opened
 *  before a deploy still sends that build's cup list or window. The page
 *  prints a 4xx's `detail` on its failure card and does not retry it
 *  (pickerApi `readBoard`), so this sentence reaches that tab's reader as it
 *  is. Kept plain: `readFailure` replaces anything that looks like code. */
export const STALE_PAGE_DETAIL =
  "This tab shows an older version of the page. Reload the page.";

/** Null when the query string is acceptable for this route, or the
 *  reason it is not. The caller's own bytes are never quoted back. */
export function queryBreach(route: string, query: string): string | null {
  const params = new URLSearchParams(query);
  const bounds = QUERY_BOUNDS.find(([re]) => re.test(route))?.[1] ?? {};
  const known = QUERY_KEYS.find(([re]) => re.test(route))?.[1] ?? [];
  const values = ownEntry(QUERY_VALUES, route) ?? {};
  const extra = (harness() && ownEntry(HARNESS_QUERY_VALUES, route)) || {};
  for (const key of new Set(params.keys())) {
    if (harnessKey(key)) continue;
    if (!known.includes(key) && !ownEntry(extra, key)) {
      return "the query carries a parameter this route does not take ("
        + (known.length ? `it takes ${known.map((k) => `\`${k}\``).join(", ")}`
          : "it takes none") + ")";
    }
    const all = params.getAll(key);
    if (all.length > 1) return `\`${key}\` is given ${all.length} times`;
    const value = all[0];
    if (INTEGER_PARAMS.includes(key)) {
      // one spelling per number: `08` would be a second CDN key for 8
      if (!/^(0|[1-9]\d{0,3})$/.test(value)) return `\`${key}\` is not an integer`;
      const b = bounds[key];
      if (b && (Number(value) < b[0] || Number(value) > b[1]))
        return `\`${key}\` must be between ${b[0]} and ${b[1]}`;
    }
    const allowed = [...(values[key] ?? []), ...(ownEntry(extra, key) ?? [])];
    if (allowed.length > 0 && !allowed.includes(value))
      return STALE_PAGE_DETAIL;
  }
  return null;
}

/** A league/catch-all proxy, whole: method, allowlist, query bounds,
 *  then `proxy()` confined to `/api/<prefix>/`. The query string is
 *  forwarded VERBATIM once every key and value is one the route takes
 *  (`queryBreach`) — e2e/proxy-forwarding.ts asserts
 *  exactly that. */
export function proxyLeague(
  req: NextApiRequest, res: NextApiResponse, prefix: string,
) {
  const segs = ((req.query.path as string[]) || []).join("/");
  if (req.method !== "GET" || !leagueRouteAllowed(prefix, segs)) {
    // JSON, naming the competition and which of the two findings this
    // is — never Next's HTML 404 page, which cannot be told from a
    // breakage.
    return refuseLeagueRoute(res, prefix, segs);
  }
  const url = req.url ?? "";
  const q = url.indexOf("?");
  const qs = q === -1 ? "" : url.slice(q);
  const bad = queryBreach(`${prefix}/${segs}`, qs.slice(1));
  if (bad) {
    return res.status(400).json({
      error: "invalid_parameter",
      reason: "invalid_parameter",
      detail: bad === STALE_PAGE_DETAIL
        ? `${bad} (No backend was contacted.)`
        : `${bad} on ${prefix}/${segs}. This refusal is authored `
          + "here: no backend was contacted.",
    });
  }
  const route = `${prefix}/${segs}`;
  return proxy(req, res, `/api/${route}${qs}`, `/api/${prefix}/`,
               proxyTimeoutMs(route),
               edgeCacheControl(route, qs.slice(1), req.headers),
               isShared(route) ? route : undefined);
}

/** A response body, parsed, or a NAMED reason it could not be. `raw` is
 *  null only when the stream itself broke — which is a different fact
 *  from a body that arrived and is not JSON, and the two are never
 *  folded. */
export type ParsedBody =
  | { ok: true; raw: string; body: unknown }
  | { ok: false; raw: string | null; why: string };

export async function readJson(r: Response): Promise<ParsedBody> {
  let raw: string;
  try {
    raw = await r.text();
  } catch (err) {
    return { ok: false, raw: null,
             why: `the backend answered ${r.status}, but the answer was cut off `
                + `(${String(err)})` };
  }
  try {
    return { ok: true, raw, body: JSON.parse(raw) };
  } catch {
    return { ok: false, raw,
             why: `the backend answered ${r.status} with something that is not `
                + `JSON (${raw.length} characters, content-type `
                + `${r.headers.get("content-type") ?? "absent"})` };
  }
}
