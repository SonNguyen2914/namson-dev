// Lift the operator kill — POST /api/ops/trading-kill-lift (2026-10-06).
//
// The backend's POST /api/admin/trading/kill journals an operator kill
// until a bounded time; POST /api/admin/trading/kill/lift ends it early
// and answers `{lifted: bool, kill_until: null|iso}` — `kill_until` is a
// kill still in force after the lift (TRADING_KILL on Railway, or its
// five-minute echo). Nothing here, nor on the backend route, can lift
// TRADING_KILL itself.
//
// The body is `{stop_ids}`, the stops the operator was shown, checked and
// REBUILT (lib/operatorRelay.ts parseLiftBody): then the backend ends those
// and no other. No body at all is a lift without names, for a backend that
// sends no ids. ONE literal backend path:
//
//   POST /api/admin/trading/kill/lift
//
// Everything else is lib/operatorRelay.ts: one header across
// (`x-admin-token`), status and body through unedited, a missing backend
// route as 404 `{"available":false}`, `Cache-Control: private, no-store`.
import type { NextApiRequest, NextApiResponse } from "next";
import {
  OPERATOR_WRITE_PATHS, relayLift,
} from "../../../lib/operatorRelay";

// the body is read by the relay itself (readLiftBody, 4 kB), as it was sent
export const config = { api: { bodyParser: false } };

export const KILL_LIFT_BACKEND_PATH = OPERATOR_WRITE_PATHS.killLift;

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse
) {
  res.setHeader("Cache-Control", "private, no-store");
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({
      ok: false, error: "method_not_allowed",
      detail: `lifting the kill is a POST; ${req.method} is not a verb this `
        + "route has",
    });
  }
  return relayLift(req, res, KILL_LIFT_BACKEND_PATH, "the kill lift");
}
