// THE CONSOLE'S CLOCKS (2026-12-22): every time the operator reads is in
// one zone, America/Los_Angeles (lib/matchday.ts TZ), and says so — "PT".
// They used to be the DEVICE's zone with no name on it, so a phone abroad
// showed a kill's end hours off from the trading day it belongs to.
import { TZ, dayKeyOf } from "./matchday";

const DASH = "—";

/** "Oct 7, 02:05 PM PT" */
export function when(iso: unknown, seconds = false): string {
  if (typeof iso !== "string" || iso === "") return DASH;
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return iso;
  return `${new Date(t).toLocaleString([], {
    timeZone: TZ, month: "short", day: "numeric", hour: "2-digit", minute: "2-digit",
    ...(seconds ? { second: "2-digit" } : {}),
  })} PT`;
}
/** COMPACT, for pills and grid cells: "14:05 PT" on today's PT day, else
 *  "Oct 7 14:05 PT" (24 h). The full `when()` goes in the cell's title. */
export function whenShort(iso: unknown, now: number = Date.now()): string {
  if (typeof iso !== "string" || iso === "") return DASH;
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return iso;
  const d = new Date(t);
  const hm = d.toLocaleTimeString([], { timeZone: TZ, hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  return dayKeyOf(d) === dayKeyOf(new Date(now)) ? `${hm} PT`
    : `${d.toLocaleDateString([], { timeZone: TZ, month: "short", day: "numeric" })} ${hm} PT`;
}
/** "02:05:09 PM PT" */
export function clockTime(at: unknown): string {
  if (typeof at === "string" ? at === "" : typeof at !== "number") return DASH;
  const t = typeof at === "number" ? at : Date.parse(at as string);
  if (!Number.isFinite(t)) return String(at);
  return `${new Date(t).toLocaleTimeString([], { timeZone: TZ, hour: "2-digit", minute: "2-digit", second: "2-digit" })} PT`;
}

/** THIS PAGE'S CLOCK. A device clock that is set BACK while the page is open
 *  would make an old status look new again, and a newer one look older than
 *  an answer. So a step back of over two seconds, against the browser's own
 *  running time, is ignored; a step forward only makes things look older. The
 *  running time alone will not do: on a phone it stands still in sleep. */
export function steadyClock(date: () => number, run: () => number): () => number {
  let d0 = date(), r0 = run(), t = d0;
  return () => {
    const d = date(), r = run();
    t += d - d0 < r - r0 - 2_000 ? r - r0 : d - d0;
    d0 = d; r0 = r;
    return t;
  };
}
export const steadyNow = steadyClock(() => Date.now(), () => performance.now());

/** THE BACKEND'S CLOCK, NOW: the payload's own `generated_at` plus the time
 *  since it landed here. The ages of what a payload carries are measured on
 *  it, so a device whose clock is minutes off does not draw a live trader as
 *  stopped, nor a stopped one as live. No readable `generated_at` = the
 *  device's clock, as before. */
export function serverNow(generatedAt: unknown, readAt: number, now: number): number {
  const g = typeof generatedAt === "string" ? Date.parse(generatedAt) : NaN;
  return Number.isFinite(g) ? g + Math.max(0, now - readAt) : now;
}
