// A LEAGUE THAT IS RESTING IS READ EVERY 5 MINUTES (2026-12-27). A league's
// page read the scoreboard, the markets and the model every minute all
// winter, for a slate months away. With no match within a day nothing on it
// moves by the minute; from 24 hours before the next kickoff it is every
// minute again.
import type { PollOutcome } from "./usePoll";

export const QUIET_POLL_MS = 5 * 60_000;
const SOON_MS = 24 * 3_600_000;

/** Whether every match listed is more than a day away. A date that cannot be
 *  read counts as soon, and so does an empty list: a scoreboard that could
 *  not be read is empty too, and during a match the next minute has it. */
export function nothingSoon(
  fixtures: readonly { date: string; state?: string | null }[], now: number,
): boolean {
  return fixtures.length > 0
    && fixtures.every((f) => f.state !== "in" && Date.parse(f.date) - now > SOON_MS);
}

/** A failed round keeps its own backoff. */
export const paced = (o: PollOutcome, quiet: boolean): PollOutcome =>
  o === "ok" && quiet ? { nextMs: QUIET_POLL_MS } : o;
