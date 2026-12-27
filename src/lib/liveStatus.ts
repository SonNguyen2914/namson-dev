// WHAT "LIVE" IS CALLED, IN ONE PLACE (2026-12-27). The statuses are
// API-Football's. The friendlies list and the friendly's page knew only the
// two halves and half-time, so a match in extra time or in its shootout
// showed its kickoff time, as if it had not started.
const LIVE: Readonly<Record<string, string>> = {
  "1H": "LIVE", "2H": "LIVE", HT: "HALF TIME", LIVE: "LIVE", INT: "STOPPED",
  ET: "LIVE ET", BT: "ET BREAK", P: "PENS",
};
/** the states whose minute moves; at a break or in a shootout it says nothing */
const RUNNING: ReadonlySet<string> = new Set(["1H", "2H", "LIVE", "ET"]);

export const isLiveStatus = (s: string | null | undefined): boolean =>
  typeof s === "string" && Object.hasOwn(LIVE, s);

/** "LIVE 63'", "HALF TIME", "PENS"; null when the match is not under way.
 *  No minute is printed when none was sent. */
export function liveLabel(
  s: string | null | undefined, elapsed: number | null | undefined,
): string | null {
  if (typeof s !== "string" || !Object.hasOwn(LIVE, s)) return null;
  return RUNNING.has(s) && typeof elapsed === "number" ? `${LIVE[s]} ${elapsed}'` : LIVE[s];
}
