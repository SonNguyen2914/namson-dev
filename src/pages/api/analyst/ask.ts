// POST /api/analyst/ask  { league, id, demo?, question }
//
// One question about one match, answered from its fact sheet and verified
// the same way as the preview. Capped at ASK_PER_IP_PER_HOUR per visitor
// (default 5) and LLM_DAILY_CALLS site-wide (default 300); at a cap it
// answers 429 with a sentence the page shows as it is.
//
// 404 unless ANALYST_ENABLED=true. The site's only Analyst POST, and a
// site route, not a backend proxy: nothing here is forwarded anywhere.
import type { NextApiRequest, NextApiResponse } from "next";
import { analystEnabled, forAsker, isLoadError, loadMatch, runAsk } from "../../../lib/analyst/analyst";
import {
  allowAsk, ASK_CAP_MESSAGE, BUDGET_MESSAGE, giveBackAsk, settleDailyCall, takeDailyCall, visitorKey,
} from "../../../lib/analyst/limits";
import { noteError } from "../../../lib/analyst/health";
import { startDeadline } from "../../../lib/analyst/deadline";

/** See preview.ts: one 55 s clock for every step, under the 60 s ceiling.
 *  The body is a match id and 300 characters; the default would take 1 MB. */
export const config = { maxDuration: 60, api: { bodyParser: { sizeLimit: "4kb" } } };

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  const deadlineAt = startDeadline();
  res.setHeader("Cache-Control", "no-store");
  if (!analystEnabled()) return res.status(404).json({ error: "not found" });
  if (req.method !== "POST") return res.status(405).json({ error: "POST only" });
  const body = (req.body && typeof req.body === "object") ? req.body as Record<string, unknown> : {};
  const q = (typeof body.question === "string" ? body.question : "").trim();
  if (!q) return res.status(400).json({ error: "Type a question first." });
  if (q.length > 300) return res.status(400).json({ error: "Keep questions under 300 characters." });
  const visitor = visitorKey(req);
  if (!allowAsk(visitor)) return res.status(429).json({ error: ASK_CAP_MESSAGE });
  // A VISITOR WHO LEAVES stops their own answer: nobody else will read it.
  // (A preview is finished and kept, since the next visitor gets it.)
  const gone = new AbortController();
  res.once?.("close", () => { if (!res.writableEnded) gone.abort(); });
  let sheet;
  try {
    sheet = (await loadMatch(String(body.league ?? ""), String(body.id ?? ""), body.demo ? String(body.demo) : undefined, deadlineAt)).sheet;
  } catch (e) {
    giveBackAsk(visitor);
    const status = isLoadError(e) ? e.status : 502;
    const why = e instanceof Error ? e.message : String(e);
    if (status >= 500) noteError("load", why);
    return res.status(status).json({ error: `Could not load this match: ${why}` });
  }
  // the daily budget is charged per LLM call, AFTER the match loaded: a
  // bad id or a backend that did not answer spends nothing (finding 4)
  const out = await runAsk(sheet, q, undefined, { charge: (worst) => takeDailyCall(worst), settle: settleDailyCall, deadlineAt, signal: gone.signal });
  if (!out.ok && !out.spent) giveBackAsk(visitor);
  if (gone.signal.aborted) return res.end();
  if (out.budgetSpent) return res.status(429).json({ error: BUDGET_MESSAGE });
  if (!out.ok) noteError("ask", out.fallbackReason ?? "the reply could not be used");
  return res.status(200).json(forAsker(out));
}
