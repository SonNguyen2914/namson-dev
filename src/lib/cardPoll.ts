// WHEN THE SUGGESTION CARD IS READ AGAIN (2026-12-27).
//
// The card stopped asking once it had read a card without `live_now`. A tab
// opened before kickoff kept that pre-match card through the whole match:
// no T-10 lock, no live block, and nothing on it said it was old. So the
// next read follows the clock of the match: once after the T-10 lock, then
// every minute until it is finished.
import type { PollOutcome } from "./usePoll";

const MIN = 60_000;
/** the first read after the T-10 lock: a minute later than the lock */
const LOCK_LEAD_MS = 9 * MIN;
/** extra time, penalties and a late start all end inside this */
const OVER_AFTER_MS = 4 * 60 * MIN;
/** no single wait is longer: a kickoff can be moved, a device's clock can be
 *  wrong, and the prices on the card move before the lock */
const LONGEST_WAIT_MS = 30 * MIN;

export function nextCardRead(
  c: { live: boolean; status?: string | null; kickoff?: string | null },
  now: number,
): PollOutcome {
  if (c.live) return "ok";
  if (c.status === "post") return "stop";
  const kick = Date.parse(c.kickoff ?? "");
  if (!Number.isFinite(kick)) return "stop";
  const wait = kick - LOCK_LEAD_MS - now;
  if (wait > MIN) return { nextMs: Math.min(wait, LONGEST_WAIT_MS) };
  return now < kick + OVER_AFTER_MS ? "ok" : "stop";
}
