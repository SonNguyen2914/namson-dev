// A STOPPED BACKEND IS NOT A MISSING ROUTE (2026-12-21).
//
// When the backend service is stopped, Railway's edge answers for it:
//
//   404 {"status":"error","code":404,"message":"Application not found",…}
//
// Relayed as it came, that 404 read as the backend's own "no such thing":
// "this competition is not served here", "nothing is broken", "ratings
// collection is off". So exactly that shape becomes one named 503 here,
// inside the fetch every backend read goes through (lib/suggesterProxy's
// `proxy` and `reach`). The backend's own 404s are FastAPI's
// `{"detail": …}` and pass through untouched, as does any other 404.
import type { NextApiResponse } from "next";

export const OFFLINE_DETAIL = "the server is offline right now";
export const OFFLINE_ANSWER = {
  error: "backend_unreachable",
  reason: "backend_unreachable",
  detail: OFFLINE_DETAIL,
} as const;

/** THE READER'S SIDE: whether an answer is that named 503, by its CODE.
 *  A 503 without it is the backend's own (its database, say): the app is
 *  up. Never decided from the words. */
export function saysBackendOffline(status: number, body: unknown): boolean {
  if (status !== 503 || body === null || typeof body !== "object") return false;
  const b = body as Record<string, unknown>;
  return b.reason === OFFLINE_ANSWER.reason || b.error === OFFLINE_ANSWER.error;
}

/** The 503s authored here, so nothing an upstream sends can pass as one. One
 *  set per process, not per copy of this module: two routes can share one
 *  read (lib/edgeHold), and both must know the answer for what it is. */
const authored: WeakSet<Response> =
  ((globalThis as { __offlineAnswers?: WeakSet<Response> }).__offlineAnswers
    ??= new WeakSet());
export const isOffline = (r: Response): boolean => authored.has(r);

/** Railway's edge answer for a service with nothing running, and only it. */
export function saysNoApplication(status: number, raw: string): boolean {
  if (status !== 404) return false;
  let b: unknown;
  try { b = JSON.parse(raw); } catch { return false; }
  if (b === null || typeof b !== "object" || "detail" in b) return false;
  const o = b as Record<string, unknown>;
  return o.status === "error" && o.code === 404
    && o.message === "Application not found";
}

/** `fetch` for a backend URL, with the edge's answer for a stopped backend
 *  turned into the named 503. Throws exactly when `fetch` throws. */
export async function backendFetch(
  url: string, init?: RequestInit,
): Promise<Response> {
  const r = await fetch(url, init);
  if (r.status !== 404) return r;
  let raw: string;
  try {
    raw = await r.clone().text();
  } catch {
    return r; // the caller's own read of the body names the broken stream
  }
  if (!saysNoApplication(r.status, raw)) return r;
  await r.body?.cancel().catch(() => undefined);
  const offline = Response.json(OFFLINE_ANSWER, { status: 503 });
  authored.add(offline);
  return offline;
}

/** Answers the named 503, uncached, when `r` is the offline one. True when
 *  it did; false leaves `res` untouched. For the routes that translate a
 *  404 themselves. */
export function relayOffline(res: NextApiResponse, r: Response): boolean {
  if (!isOffline(r)) return false;
  res.setHeader("Cache-Control", "private, no-store");
  res.status(503).json(OFFLINE_ANSWER);
  return true;
}
