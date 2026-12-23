// THE OPERATOR RELAY — what the trading book, candidates, ledger and
// hand-over routes share (2026-10-03; candidates 2026-10-05; ledger
// 2026-10-06).
//
// pages/api/ops/trading-book.ts, trading-candidates.ts,
// trading-ledger.ts, trading-handover.ts, trading-kill-lift.ts and (2026-10-07)
// the emergency routes trading-kill.ts, trading-halt.ts and
// trading-halt-lift.ts are the same shape as
// trading-status.ts beside them, and for the same reasons:
//
//   * FIXED BACKEND PATHS. Each route names its backend path(s) as
//     literals; nothing from the request is interpolated into a URL —
//     save the ledger's six NAMED filters (lib/tradingLedger.ts
//     LEDGER_PARAMS), each checked against its own pattern and rebuilt
//     into the query by URLSearchParams; any other key is dropped, and a
//     bad value is a 400 before any backend is asked.
//   * ONE HEADER CROSSES, `x-admin-token`, byte for byte as the caller
//     sent it — save the writes that RAISE risk, which also carry
//     `x-trading-operator-secret` (2026-12-20; `writeHeaders` below). This layer holds no credential and logs nothing — not the
//     token, not the body. (A route that sends a body sets its own
//     `content-type: application/json` on the body IT wrote; that is this
//     layer describing its own bytes, not a caller's header passed on.)
//   * THE STATUS AND THE BODY PASS THROUGH UNEDITED, with one exception:
//     a backend 404 that is NOT one of the route's own refusals
//     (`{"ok":false,"error":<code>}`) means the backend has no such route
//     yet, and is answered `404 {"available":false}` so the console can
//     say "not available yet" instead of an error.
//   * THE ONLY OTHER ANSWERS AUTHORED HERE are 405 for a verb a route
//     does not have, 400 for a body a route will not send,
//     504 for a backend that did not answer in time, and 502 when the
//     backend was never reached or its body could not be read.
import type { NextApiRequest, NextApiResponse } from "next";
import { reach, timeoutAnswer } from "./suggesterProxy";

export const OPERATOR_BACKEND =
  process.env.SUGGESTER_BACKEND_URL || "http://localhost:8000";

/** The only header that crosses this boundary on a read, and on any
 *  write that does not raise the trader's risk. */
export function operatorHeaders(req: NextApiRequest): Record<string, string> {
  const t = req.headers["x-admin-token"];
  const token = Array.isArray(t) ? t[0] : t;
  return token ? { "x-admin-token": token } : {};
}

// --------------------------------------- the second factor (2026-12-20)
//
// THE SECOND FACTOR ON THE WRITES THAT RAISE RISK (Son, 2026-12-20,
// security item 8; backend docs/TRADING-AGENT.md, api/main.py
// `_require_trading_second_factor`). On top of `x-admin-token`, these
// backend writes need TRADING_OPERATOR_SECRET in
// `X-Trading-Operator-Secret`:
//
//   handover · careful `promote` / `competition_on` · kill/lift ·
//   halt/lift · drawdown/restart (no console route posts to that one)
//
// The writes that LOWER risk — kill, halt, takeback, careful `demote` /
// `competition_off` — stay on the admin token alone, and so does every
// read. The header crosses ONLY when `writeHeaders` is asked for a path in
// SECOND_FACTOR_PATHS (and, for careful, only for a risk-raising op);
// everywhere else it is dropped here, whatever the caller sent. Like the
// token, it is never logged and never put in a URL.

/** The header's name, lower-case as Node hands request headers over. */
export const SECOND_FACTOR_HEADER = "x-trading-operator-secret";

/** careful ops that RAISE risk (backend `CAREFUL_RISK_UP_OPS`) */
export const CAREFUL_RISK_UP_OPS: ReadonlySet<string> =
  new Set(["promote", "competition_on"]);

/** THE FORWARD ALLOWLIST: the only backend paths the second factor is
 *  ever sent to. `careful` is further narrowed to CAREFUL_RISK_UP_OPS. */
export const SECOND_FACTOR_PATHS: ReadonlySet<string> = new Set([
  "/api/admin/trading/handover",
  "/api/admin/trading/careful",
  "/api/admin/trading/kill/lift",
  "/api/admin/trading/halt/lift",
  "/api/admin/trading/drawdown/restart",
]);

/** Whether a POST to backend `path` (careful: with `op`) needs the
 *  second factor. */
export function needsSecondFactor(path: string, op?: string): boolean {
  if (!SECOND_FACTOR_PATHS.has(path)) return false;
  if (path === "/api/admin/trading/careful") {
    return typeof op === "string" && CAREFUL_RISK_UP_OPS.has(op);
  }
  return true;
}

/** The headers an operator WRITE to backend `path` sends: the admin
 *  token always, and the second factor only when `needsSecondFactor`
 *  says the write raises risk. */
export function writeHeaders(req: NextApiRequest, path: string, op?: string):
    Record<string, string> {
  const h = operatorHeaders(req);
  if (!needsSecondFactor(path, op)) return h;
  const s = req.headers[SECOND_FACTOR_HEADER];
  const secret = Array.isArray(s) ? s[0] : s;
  return secret ? { ...h, [SECOND_FACTOR_HEADER]: secret } : h;
}

/** A 404 whose body is not one of the route's own named refusals: the
 *  route itself is missing (FastAPI's `{"detail":"Not Found"}`). */
function routeMissing(status: number, raw: string): boolean {
  if (status !== 404) return false;
  try {
    const b: unknown = JSON.parse(raw);
    return !(typeof b === "object" && b !== null && !Array.isArray(b)
      && (b as Record<string, unknown>).ok === false
      && typeof (b as Record<string, unknown>).error === "string");
  } catch {
    return true;
  }
}

/** Fetch `url` and relay the answer to `res`. `what` names the backend
 *  in the answers this layer authors ("the trading book"). */
export async function relayOperator(
  res: NextApiResponse, url: string, init: RequestInit, what: string,
): Promise<void> {
  const got = await reach(url, init);
  if (!got.reached && got.timedOut) {
    return res.status(504).json(timeoutAnswer());
  }
  if (!got.reached) {
    return res.status(502).json({
      error: "proxy_unreachable",
      detail: `${what} backend was never reached, so there is no answer `
        + "to relay — this is not a refusal",
      cause: got.detail,
    });
  }
  const r = got.res;
  let raw: string;
  try {
    raw = await r.text();
  } catch (err) {
    return res.status(502).json({
      error: "proxy_body_unreadable",
      upstream_status: r.status,
      detail: `${what} backend answered ${r.status} and the body could `
        + "not be read to the end, so there is nothing to relay",
      cause: String(err),
    });
  }
  if (routeMissing(r.status, raw)) {
    return res.status(404).json({
      available: false,
      detail: `the backend has no ${what} route yet`,
    });
  }
  res.status(r.status);
  res.setHeader("content-type",
    r.headers.get("content-type") || "application/json");
  res.send(raw);
}

// ------------------------------------------------- the operator writes

/** THE ALLOWLIST OF OPERATOR WRITES (2026-10-07): every backend path a
 *  console route may POST to, as literals. A route names its path from
 *  here; e2e/ops-trading-emergency.spec.ts checks that each route uses one
 *  of these and nothing else. */
export const OPERATOR_WRITE_PATHS = {
  handover: "/api/admin/trading/handover",
  takeback: "/api/admin/trading/takeback",
  careful: "/api/admin/trading/careful",
  kill: "/api/admin/trading/kill",
  killLift: "/api/admin/trading/kill/lift",
  halt: "/api/admin/trading/halt",
  haltLift: "/api/admin/trading/halt/lift",
} as const;

/** A KILL or HALT body: `{minutes}` only, a whole number 1..1440. Checked
 *  and REBUILT here; the caller's bytes never reach the backend. */
export function parseMinutesBody(body: unknown):
  { ok: true; payload: { minutes: number } } | { ok: false; detail: string } {
  let b = body;
  if (typeof b === "string") {
    try { b = JSON.parse(b); } catch { return { ok: false, detail: "the body is not JSON" }; }
  }
  if (typeof b !== "object" || b === null || Array.isArray(b)) {
    return { ok: false, detail: "the body must be a JSON object" };
  }
  const o = b as Record<string, unknown>;
  const extra = Object.keys(o).filter((k) => k !== "minutes");
  if (extra.length) return { ok: false, detail: `unexpected field(s): ${extra.join(", ")}` };
  const m = o.minutes;
  if (typeof m !== "number" || !Number.isInteger(m) || m < 1 || m > 1440) {
    return { ok: false, detail: "minutes must be a whole number from 1 to 1440" };
  }
  return { ok: true, payload: { minutes: m } };
}

/** at most this many ids: the backend's own limit */
export const LIFT_NAMES_MAX = 100;
/** The most a lift's body may measure: room for a hundred ids. */
export const LIFT_BODY_MAX = 4 * 1024;
/** The body as it was sent, byte for byte; null when it is over the limit or
 *  broke off. The lift routes read it here, with Next's own parser OFF: that
 *  one hands over `{}` both for a `{}` that was sent and for no body at all
 *  under a JSON content type, and only the second is a lift without names. */
export async function readLiftBody(req: AsyncIterable<unknown>): Promise<string | null> {
  const parts: Buffer[] = [];
  let size = 0;
  try {
    for await (const c of req) {
      const b = Buffer.isBuffer(c) ? c : Buffer.from(String(c));
      size += b.length;
      if (size > LIFT_BODY_MAX) return null;
      parts.push(b);
    }
  } catch {
    return null;
  }
  return Buffer.concat(parts).toString("utf8");
}

/** A LIFT'S BODY: the ids of the stops the operator was shown, `{stop_ids}`,
 *  checked and REBUILT; or nothing at all, for a backend that sends no ids.
 *  Nothing is dropped and passed on: a lift that lost its ids would end every
 *  stop, so `{}` (a list that was undefined), an unknown field or a bad id is
 *  a 400 and no request. `raw`: the body as sent (readLiftBody). */
export function parseLiftBody(raw: string | null):
  { ok: true; payload: { stop_ids: string[] } | null } | { ok: false; detail: string } {
  if (raw === null) return { ok: false, detail: "the body is too long or could not be read" };
  if (raw === "") return { ok: true, payload: null };
  let b: unknown;
  try { b = JSON.parse(raw); } catch { return { ok: false, detail: "the body is not JSON" }; }
  if (typeof b !== "object" || b === null || Array.isArray(b)) {
    return { ok: false, detail: "the body must be a JSON object, or absent" };
  }
  const o = b as Record<string, unknown>;
  const extra = Object.keys(o).filter((k) => k !== "stop_ids");
  if (extra.length) return { ok: false, detail: `unexpected field(s): ${extra.join(", ")}` };
  const ids = o.stop_ids;
  if (!Array.isArray(ids) || ids.length > LIFT_NAMES_MAX
    || !ids.every((i) => typeof i === "string" && /^operator:[0-9a-f]{16}$/.test(i))) {
    return { ok: false, detail: `stop_ids must be a list of at most ${LIFT_NAMES_MAX} stop ids` };
  }
  return { ok: true, payload: { stop_ids: [...ids] as string[] } };
}

/** Relay a lift with its ids, or answer the 400. The second factor goes with
 *  it: ending a stop raises risk (writeHeaders). */
export async function relayLift(req: NextApiRequest, res: NextApiResponse,
  path: string, what: string): Promise<void> {
  const p = parseLiftBody(await readLiftBody(req));
  if (!p.ok) {
    res.status(400).json({ ok: false, error: "bad_request", detail: `${p.detail}. Nothing was lifted` });
    return;
  }
  const headers = writeHeaders(req, path);
  return relayOperator(res, `${OPERATOR_BACKEND}${path}`, p.payload === null
    ? { method: "POST", headers }
    : { method: "POST", headers: { ...headers, "content-type": "application/json" },
      body: JSON.stringify(p.payload) }, what);
}

/** An emergency write with no token is refused HERE (401), never sent:
 *  a press that reaches the backend unauthenticated must not be what the
 *  operator learns a missing token from. */
export function refuseWithoutToken(req: NextApiRequest, res: NextApiResponse): boolean {
  if (operatorHeaders(req)["x-admin-token"]) return false;
  res.status(401).json({ ok: false, error: "token_missing",
    detail: "no operator token was sent; nothing was forwarded" });
  return true;
}

/** The emergency POST routes' one handler: POST only, a token, the body
 *  rebuilt (minutes for a stop, ids for a lift), one literal backend path. */
export async function emergencyRoute(req: NextApiRequest, res: NextApiResponse,
  path: string, what: string, withMinutes: boolean): Promise<void> {
  res.setHeader("Cache-Control", "private, no-store");
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    res.status(405).json({ ok: false, error: "method_not_allowed",
      detail: `${what} is a POST; ${req.method} is not a verb this route has` });
    return;
  }
  if (refuseWithoutToken(req, res)) return;
  if (withMinutes) {
    const p = parseMinutesBody(req.body);
    if (!p.ok) {
      res.status(400).json({ ok: false, error: "bad_request", detail: p.detail });
      return;
    }
    return relayOperator(res, `${OPERATOR_BACKEND}${path}`, {
      method: "POST",
      headers: { ...writeHeaders(req, path), "content-type": "application/json" },
      body: JSON.stringify(p.payload),
    }, what);
  }
  return relayLift(req, res, path, what);
}
