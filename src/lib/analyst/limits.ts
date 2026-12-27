// Ported from trivela-analyst lib/limits.ts (ccb8f07). Best-effort spend
// guard for a public page: a per-visitor hourly limit on Ask and a daily
// cap on LLM calls site-wide, charged per call (a verification retry is a
// second call). Defaults: 5 asks per visitor per hour, 300 calls and $0.50
// per day.
//
// EVERY COUNTER HERE IS ONE INSTANCE'S. Vercel runs as many instances as the
// traffic asks for, each with its own memory, so these numbers slow a
// visitor down but are not a ceiling for the site. The ceiling that holds
// across instances is the provider's: a workspace of its own for VAR's key,
// with a monthly spend limit and per-minute token limits (a token limit per
// minute times 1,440 is a limit per day). Past it the provider refuses, and
// VAR says so (llm.ts).
import type { IncomingMessage } from "node:http";

const perIp = new Map<string, number[]>();
const previewPerIp = new Map<string, number[]>();
let day = "";
let calls = 0;
let usd = 0;

export const ASK_CAP_MESSAGE = "You've asked VAR a lot this hour. Try again in a little while.";
export const BUDGET_MESSAGE = "Today's VAR budget is used up. Trivela's own numbers are still on the page.";

export const DEFAULT_ASK_PER_IP_PER_HOUR = 5;
export const DEFAULT_LLM_DAILY_CALLS = 300;
/** Dollars per UTC day on one instance. Each call is booked at the most it
 *  could cost before it is sent, then corrected to what it did cost. */
export const DEFAULT_DAILY_USD = 0.5;
/** Preview CACHE MISSES (each one is up to two LLM calls) per visitor per
 *  hour (review finding 4, 2026-10-25): a cached preview is free and is
 *  never counted; a visitor walking every uncached match is. */
export const DEFAULT_PREVIEW_MISS_PER_IP_PER_HOUR = 10;
export const PREVIEW_CAP_REASON = "VAR has written a lot of fresh previews for you this hour";

const envInt = (v: string | undefined, fallback: number) => {
  const n = Number(v);
  return v !== undefined && v !== "" && Number.isFinite(n) && n >= 0 ? n : fallback;
};
export const askLimit = () => envInt(process.env.ASK_PER_IP_PER_HOUR, DEFAULT_ASK_PER_IP_PER_HOUR);
/** A BUDGET THAT IS SET BUT CANNOT BE READ IS ZERO. "$0.10" is not a number,
 *  and falling back to the default would spend five times what was meant. */
const envBudget = (v: string | undefined, fallback: number) => (v?.trim() ? envInt(v, 0) : fallback);
export const dailyCap = () => envBudget(process.env.LLM_DAILY_CALLS, DEFAULT_LLM_DAILY_CALLS);
export const dailyUsdCap = () => envBudget(process.env.VAR_DAILY_USD, DEFAULT_DAILY_USD);

/** For the operator: which budget setting could not be read, or null. */
export function budgetProblem(): string | null {
  const bad = (["VAR_DAILY_USD", "LLM_DAILY_CALLS"] as const)
    .filter((k) => process.env[k]?.trim() && envInt(process.env[k], -1) === -1);
  return bad.length ? `${bad.join(" and ")} is set but is not a plain number (write 0.10, not $0.10), so VAR makes no paid call` : null;
}
export const previewMissLimit = () =>
  envInt(process.env.PREVIEW_MISS_PER_IP_PER_HOUR, DEFAULT_PREVIEW_MISS_PER_IP_PER_HOUR);

/** WHO IS ASKING, as a counting key. On Vercel `x-forwarded-for` is written
 *  by the platform, not the visitor. One home or one rented server holds a
 *  whole IPv6 /64 (18 quintillion addresses), so a /64 is one visitor. */
export function visitorKey(req: Pick<IncomingMessage, "headers"> & { socket?: { remoteAddress?: string } }): string {
  const ip = String(req.headers["x-forwarded-for"] ?? req.socket?.remoteAddress ?? "?").split(",")[0].trim().toLowerCase();
  const v4 = /^(?:::ffff:)?(\d{1,3}(?:\.\d{1,3}){3})$/.exec(ip);
  if (v4) return v4[1];
  if (!ip.includes(":")) return ip.slice(0, 64);
  const [head, tail] = ip.split("::");
  const h = head ? head.split(":") : [];
  const t = tail ? tail.split(":") : [];
  const groups = tail === undefined ? h : [...h, ...Array<string>(Math.max(0, 8 - h.length - t.length)).fill("0"), ...t];
  return groups.slice(0, 4).map((g) => g.replace(/^0+(?=.)/, "")).join(":") + "::/64";
}

/** Visitors remembered at once. Past it a NEW visitor is refused until the
 *  hour frees a place: a flood of addresses fills neither the memory nor
 *  the budget. */
export const MAX_VISITORS = 5_000;

function allowHourly(map: Map<string, number[]>, limit: number, ip: string, now: number): boolean {
  if (!map.has(ip) && map.size >= MAX_VISITORS) {
    for (const [k, v] of map) if (!v.some((t) => now - t < 3600_000)) map.delete(k);
    if (map.size >= MAX_VISITORS) return false;
  }
  const recent = (map.get(ip) ?? []).filter((t) => now - t < 3600_000);
  if (recent.length >= limit) { map.set(ip, recent); return false; }
  recent.push(now);
  map.set(ip, recent);
  return true;
}

export function allowAsk(ip: string, now = Date.now()): boolean {
  return allowHourly(perIp, askLimit(), ip, now);
}

export function allowPreviewMiss(ip: string, now = Date.now()): boolean {
  return allowHourly(previewPerIp, previewMissLimit(), ip, now);
}

/** A TRY THAT COST NOTHING IS NOT COUNTED: no key, a refused key, no budget
 *  left, a match that did not load. Otherwise the true reason would turn
 *  into "you've asked a lot" after a few honest tries. */
const giveBack = (map: Map<string, number[]>, ip: string) => {
  const rest = (map.get(ip) ?? []).slice(0, -1);
  if (rest.length) map.set(ip, rest); else map.delete(ip);
};
export const giveBackAsk = (ip: string) => giveBack(perIp, ip);
export const giveBackPreviewMiss = (ip: string) => giveBack(previewPerIp, ip);

function roll(now: Date) {
  const d = now.toISOString().slice(0, 10);
  if (d !== day) { day = d; calls = 0; usd = 0; }
  return d;
}

/** Books one LLM call at the most it could cost. False: the day's calls or
 *  dollars are spent, and the call must not be made. */
export function takeDailyCall(worstUsd = 0, now = new Date()): boolean {
  roll(now);
  if (calls >= dailyCap() || usd + worstUsd > dailyUsdCap()) return false;
  calls += 1;
  usd += worstUsd;
  return true;
}

/** Corrects a booked call to what it cost. A call the provider refused cost
 *  nothing and gives its place back, so a bad key does not use up the day. */
export function settleDailyCall(worstUsd: number, actualUsd: number) {
  usd = Math.max(0, usd - worstUsd + actualUsd);
  if (actualUsd === 0) calls = Math.max(0, calls - 1);
}

/** Budget used today on this instance (for the status read). */
export function budgetUsed(now = new Date()) {
  const d = roll(now);
  return { day: d, calls, cap: dailyCap(), usd: Math.round(usd * 10_000) / 10_000, usdCap: dailyUsdCap(), problem: budgetProblem() };
}

// --- the provider's own refusals ------------------------------------------
// A refused key or a spent limit will refuse the next call too, so VAR stops
// asking for a while instead of making every visitor wait for the same no.
let paused: { until: number; why: unknown } | null = null;

export function pauseProvider(why: unknown, ms: number, now = Date.now()) { paused = { until: now + ms, why }; }

/** The refusal that paused the provider, while it is paused. */
export function providerPause(now = Date.now()): unknown {
  if (paused && now >= paused.until) paused = null;
  return paused?.why ?? null;
}

/** Test hook: forget every counter. */
export function resetLimits() { perIp.clear(); previewPerIp.clear(); day = ""; calls = 0; usd = 0; paused = null; }
