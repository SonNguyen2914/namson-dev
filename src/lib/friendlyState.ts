// WHAT A FRIENDLY'S STATUS MEANS FOR THE NEXT READ (2026-12-22).
//
// The statuses are API-Football's. A fixture outside the backend's sweep
// costs one of its 20 lookups an hour (src/friendlies_apif.py
// TARGETED_PER_HOUR, each answer kept 10 minutes), so a tab left open on a
// match that is not going to be played must not go on asking.
import type { PollOutcome } from "./usePoll";

/** Full time, after extra time, after penalties. */
export const FINISHED: ReadonlySet<string> = new Set(["FT", "AET", "PEN"]);
/** Postponed, cancelled, abandoned, suspended — said once, never as a score. */
export const NOT_PLAYED: ReadonlySet<string> = new Set(["PST", "CANC", "ABD", "SUSP"]);
/** Nothing more will happen today: those three, and a result awarded without
 *  play. A postponed match gets a new date days later; a reload reads it. */
const OVER: ReadonlySet<string> = new Set([...FINISHED, "PST", "CANC", "ABD", "AWD", "WO"]);
/** Suspended or interrupted: it may resume. */
const HELD_UP: ReadonlySet<string> = new Set(["SUSP", "INT"]);
/** At most four reads an hour from one tab. */
export const HELD_UP_POLL_MS = 15 * 60_000;

export function afterStatus(status: unknown): PollOutcome {
  if (typeof status !== "string") return "ok";
  if (OVER.has(status)) return "stop";
  return HELD_UP.has(status) ? { nextMs: HELD_UP_POLL_MS } : "ok";
}
