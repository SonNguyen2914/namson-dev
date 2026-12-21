// GET /api/analyst/status — whether the Analyst is switched on, for the
// client. Always 200 and always JSON, so a page that asks never logs a
// failed request: the match-page panel, the "Analyst" chip on the board
// and /trivela/var read this before anything else and draw
// nothing when `enabled` is false. Same shape of switch as the trading
// console's `enabled` (TRADING_ENABLED), read off one env flag.
//
// ANYONE GETS THE SWITCH, ONLY THE OPERATOR GETS THE COUNTERS (website
// review S6, 2026-12-21). The plain read answers `enabled` and `leagues`,
// the same for every caller, so the edge may hold it for a minute: every
// page view asks it, and flipping ANALYST_ENABLED takes at most that
// minute longer to show (the preview and ask routes read the flag
// themselves, uncached).
//
// `?view=health` adds the budget, the cache, the errors and the last error
// text, for the console's VAR health panel. It needs an operator token,
// and this site holds no credential to check one against, so the backend
// decides: the token is relayed to the console's own status read
// (/api/admin/trading/status) and only its 200 counts. A separate address
// rather than a header on the plain one, because the edge cache keys on
// the address: it must never answer one with the other's body.
import type { NextApiRequest, NextApiResponse } from "next";
import { analystEnabled, LEAGUES } from "../../../lib/analyst/analyst";
import { budgetUsed } from "../../../lib/analyst/limits";
import { cacheStats } from "../../../lib/analyst/cache";
import { errorStats } from "../../../lib/analyst/health";
import { OPERATOR_BACKEND, operatorHeaders } from "../../../lib/operatorRelay";
import { isOffline, OFFLINE_DETAIL } from "../../../lib/backendOffline";
import { reach } from "../../../lib/suggesterProxy";

export const STATUS_CACHE_CONTROL = "public, max-age=0, s-maxage=60";

/** null when the backend accepted the token, else the answer to send. */
async function tokenRefusal(req: NextApiRequest): Promise<{ status: number; error: string } | null> {
  const headers = operatorHeaders(req);
  if (!headers["x-admin-token"]) return { status: 401, error: "an operator token is needed" };
  const got = await reach(`${OPERATOR_BACKEND}/api/admin/trading/status`, { headers });
  if (!got.reached) return { status: got.timedOut ? 504 : 502, error: "the token could not be checked" };
  if (isOffline(got.res)) return { status: 503, error: OFFLINE_DETAIL };
  const { status } = got.res;
  // only the status is read; the trading figures are dropped unread
  await got.res.body?.cancel().catch(() => { /* SWALLOWED(var-status:drain) nothing is read from it */ });
  if (status === 200) return null;
  return status === 401 || status === 403
    ? { status: 403, error: "the operator token was refused" }
    : { status: 502, error: `the token could not be checked (the backend answered ${status})` };
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  const health = req.query.view === "health";
  res.setHeader("Cache-Control", "private, no-store");
  if (req.method !== "GET") return res.status(405).json({ error: "GET only" });
  if (!health) {
    res.setHeader("Cache-Control", STATUS_CACHE_CONTROL);
    return res.status(200).json(analystEnabled() ? { enabled: true, leagues: LEAGUES } : { enabled: false });
  }
  const refusal = await tokenRefusal(req);
  if (refusal) return res.status(refusal.status).json({ error: refusal.error });
  if (!analystEnabled()) return res.status(200).json({ enabled: false });
  // this instance's budget, cache and errors, nothing else
  return res.status(200).json({
    enabled: true, leagues: LEAGUES, budget: budgetUsed(), cache: cacheStats(),
    errors: errorStats(),
  });
}
