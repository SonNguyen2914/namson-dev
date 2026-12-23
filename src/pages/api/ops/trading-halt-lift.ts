// LIFT THE OPERATOR HALT — POST /api/ops/trading-halt-lift (2026-10-07).
//
// Ends an operator halt early. The body is `{stop_ids}`, the stops the
// operator was shown, checked and REBUILT (lib/operatorRelay.ts
// parseLiftBody), or absent. It cannot lift a loss halt or the kill, and
// nothing here touches TRADING_KILL.
//
//   POST /api/admin/trading/halt/lift
import type { NextApiRequest, NextApiResponse } from "next";
import { OPERATOR_WRITE_PATHS, emergencyRoute } from "../../../lib/operatorRelay";

// the body is read by the relay itself (readLiftBody, 4 kB), as it was sent
export const config = { api: { bodyParser: false } };

export const BACKEND_PATH = OPERATOR_WRITE_PATHS.haltLift;

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  return emergencyRoute(req, res, BACKEND_PATH, "the halt lift", false);
}
