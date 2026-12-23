// THE CONSOLE'S DERIVATIONS (redesign, 2026-10-07).
//
// Pure functions from the four reads (status, book, candidates, ledger)
// to what the operator console draws ABOUT them: the decision badge a
// candidate wears, the group a reason code belongs to, the exceptions
// aggregated for the Attention list, the newest tick's funnel and the
// sentence that explains a zero. Nothing here fetches, and nothing here
// invents a number: every count is one the backend sent, summed or
// sorted; a value it did not send stays null ("missing is not zero").
//
// The reason GROUPS are presentation only — a way to rank why nothing was
// placed. They change no decision; the raw code is always one interaction
// away (the drawer's TECHNICAL DETAILS, the bar's secondary line).
import {
  type Candidate, type Candidates, type Decision, PLAIN_WORDS, REGISTRY_WORDS,
  SKIP_WORDS, decisionWords, isObj, num, str,
} from "./tradingConsole";
import { whenShort } from "./consoleTime";

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj | null => (isObj(v) ? v : null);

// ------------------------------------------------------- decision badges

/** The badge states the console draws. `tone` is the ONLY colour rule:
 *  neutral for routine skips, caution (amber) for operational holds, danger
 *  (red) for real errors; placed is ink, never gold and never green — a
 *  placement is the trader's rule at work, not a verdict. */
export type BadgeTone = "placed" | "neutral" | "muted" | "caution" | "danger";
export interface Badge { key: string; label: string; tone: BadgeTone }

/** Reasons that mean a shock cool-down holds (PLAIN). */
export const COOLDOWN_REASONS = new Set(["inplay_cooldown", "inplay_recent_goal_or_red"]);

export function decisionBadge(d: Pick<Decision, "action" | "reason">): Badge {
  switch (d.action) {
    case "placed": return { key: "placed", label: "Placed", tone: "placed" };
    case "skipped":
      return d.reason && COOLDOWN_REASONS.has(d.reason)
        ? { key: "cooldown", label: "Cooldown", tone: "caution" }
        : { key: "skipped", label: "Skipped", tone: "neutral" };
    case "not_eligible": return { key: "not_eligible", label: "Not eligible", tone: "muted" };
    case "refused": return { key: "blocked", label: "Blocked", tone: "caution" };
    case "not_run": return { key: "blocked", label: "Blocked", tone: "caution" };
    case "proposed": return { key: "proposed", label: "Proposed", tone: "neutral" };
    case "failed": return { key: "error", label: "Error", tone: "danger" };
    case "error": return { key: "error", label: "Error", tone: "danger" };
    default: return { key: "unknown", label: "Not stated", tone: "muted" };
  }
}

/** Every badge by its key, for filters and legends. */
export const BADGES: Record<string, Badge> = {
  placed: { key: "placed", label: "Placed", tone: "placed" },
  error: { key: "error", label: "Error", tone: "danger" },
  blocked: { key: "blocked", label: "Blocked", tone: "caution" },
  cooldown: { key: "cooldown", label: "Cooldown", tone: "caution" },
  proposed: { key: "proposed", label: "Proposed", tone: "neutral" },
  skipped: { key: "skipped", label: "Skipped", tone: "neutral" },
  not_eligible: { key: "not_eligible", label: "Not eligible", tone: "muted" },
  unknown: { key: "unknown", label: "Not stated", tone: "muted" },
};

/** What each badge means, for the legend and the filter's title. */
export const BADGE_MEANING: Record<string, string> = {
  placed: "an order the venue accepted this tick (backend action `placed`)",
  skipped: "the strategy considered the market and declined it (`skipped`)",
  cooldown: "skipped while a shock cool-down holds (`skipped` · inplay_cooldown / inplay_recent_goal_or_red)",
  not_eligible: "the catalogue held the market back before any strategy saw it (`not_eligible`)",
  blocked: "the risk engine refused it (`refused`), or the strategy could not run this tick — a halt, the kill switch, a failed account read (`not_run`)",
  proposed: "proposed, and nothing more was recorded about it (`proposed`)",
  error: "the order path could not place an approved order (`failed`), or the market raised (`error`)",
  unknown: "the payload named no action",
};

export const BADGE_ORDER = ["placed", "error", "blocked", "cooldown", "proposed",
  "skipped", "not_eligible", "unknown"];

// ------------------------------------------------------------ reasons

export type ReasonGroup = "data" | "market" | "model" | "timing" | "inplay"
  | "risk" | "news" | "duplicate" | "system" | "other";

export const GROUP_LABEL: Record<ReasonGroup, string> = {
  data: "Data & mapping", market: "Market quality", model: "Model & consensus",
  timing: "Timing", inplay: "In-play safety", risk: "Risk & safety",
  news: "News & shock", duplicate: "Duplication & order state",
  system: "System", other: "Not grouped",
};

const G = (group: ReasonGroup, codes: string[]) => codes.map((c) => [c, group] as const);
const REASON_GROUP = new Map<string, ReasonGroup>([
  ...G("data", ["fixture_unmapped", "kickoff_unknown", "candidate_unreadable",
    "market_not_trading", "not_in_trading_scope", "inplay_minute_unknown",
    "inplay_live_signals_unreadable", "inplay_dismissal_unwitnessed",
    "book_mismatch", "order_malformed", "shard_unfunded"]),
  ...G("market", ["no_bid_this_side", "no_bid_other_side", "crossed_book",
    "maker_price_unavailable", "stale_book", "inplay_book_stale",
    "inplay_book_thin", "would_cross", "maker_only", "fee_rounding_loses"]),
  ...G("model", ["no_edge", "no_fair_price", "no_price_either_source",
    "model_only_stale", "stale_consensus", "no_learning_context",
    "inplay_v2_no_learning_context", "inplay_no_live_model",
    "unproven_weight_over_cap", "inplay_edge_below_min"]),
  ...G("timing", ["outside_window", "outside_trading_window", "in_play",
    "inplay_too_late", "inplay_period_not_running", "inplay_fixture_not_live",
    "inplay_expiry_invalid", "inplay_expiry_too_long"]),
  ...G("inplay", ["inplay_cooldown", "inplay_recent_goal_or_red",
    "inplay_feed_unhealthy", "inplay_feed_unavailable", "inplay_dismissal_seen",
    "inplay_momentum_against", "inplay_xg15_against", "inplay_ratings_against",
    "inplay_sot15_against", "inplay_exit_too_dear", "inplay_exit_not_hot",
    "inplay_family_not_traded", "inplay_opposite_not_agents"]),
  ...G("risk", ["caps_exhausted", "per_order_cap", "per_match_cap",
    "bankroll_cap", "daily_loss_halt", "drawdown_halt", "drawdown_halted",
    "daily_anchor_missing", "starting_balance_unrecorded",
    "agent_pnl_unreadable", "limit_misconfigured", "halted", "killed",
    "kill_switch", "trading_disabled", "daily_budget_exhausted",
    "daily_budget_unreadable", "account_snapshot_stale", "account_unreadable",
    "approval_missing", "approval_mismatch", "approval_forged",
    "approval_expired", "careful_hour_cap", "careful_match_cap"]),
  ...G("news", ["news_since_consensus", "news_since_model",
    "market_moved_since_consensus", "market_moved_since_model",
    "news_guard_unreadable", "anomaly_avoid"]),
  ...G("duplicate", ["order_already_resting", "opposite_position_held",
    "client_order_id_spent"]),
  ...G("system", ["reconcile_failed", "pnl_unreadable", "journal_unwritable",
    "not_decided", "exception", "agent_on_request_thread"]),
]);

export function reasonGroup(code: string): ReasonGroup {
  const g = REASON_GROUP.get(code);
  if (g) return g;
  if (code.startsWith("trade_")) return "duplicate";
  if (code.startsWith("inplay_")) return "inplay";
  if (code.startsWith("approval_")) return "risk";
  return "other";
}

// ------------------------------------------------------- short tags

/** THE QUIET PASS'S REASON TAGS (2026-10-07): a reason code said in one to
 *  three words for the grid and the ranked bars. Presentation only — the
 *  backend's full plain words and the raw code stay one click away (the
 *  inspector, a hover). A code with no tag here is shown as its own words
 *  with the underscores dropped, never hidden. */
const TAG: Record<string, string> = {
  no_edge: "no edge", no_fair_price: "no fair price", no_price_either_source: "no price",
  model_only_stale: "stale model", stale_consensus: "stale odds", no_learning_context: "no learner context",
  inplay_v2_no_learning_context: "no learner context", inplay_no_live_model: "no live model",
  unproven_weight_over_cap: "weight over cap", inplay_edge_below_min: "edge below min",
  outside_window: "outside window", outside_trading_window: "outside window", in_play: "in play",
  inplay_too_late: "too late", inplay_period_not_running: "period stopped",
  inplay_fixture_not_live: "fixture not live", inplay_expiry_invalid: "bad expiry",
  inplay_expiry_too_long: "expiry too long",
  inplay_cooldown: "cooldown", inplay_recent_goal_or_red: "cooldown: goal/red",
  inplay_feed_unhealthy: "feed unhealthy", inplay_feed_unavailable: "feed unavailable",
  inplay_dismissal_seen: "red card", inplay_momentum_against: "momentum against",
  inplay_xg15_against: "xG against", inplay_ratings_against: "ratings against",
  inplay_sot15_against: "shots against", inplay_exit_too_dear: "exit too dear",
  inplay_exit_not_hot: "exit not hot", inplay_family_not_traded: "type not traded",
  inplay_opposite_not_agents: "opposite not ours",
  fixture_unmapped: "unmapped fixture", kickoff_unknown: "kickoff unknown",
  candidate_unreadable: "unreadable", market_not_trading: "not trading",
  not_in_trading_scope: "out of scope", inplay_minute_unknown: "minute unknown",
  inplay_live_signals_unreadable: "live stats unreadable", inplay_dismissal_unwitnessed: "card unwitnessed",
  book_mismatch: "book mismatch", order_malformed: "bad order", shard_unfunded: "shard unfunded",
  no_bid_this_side: "no bid", no_bid_other_side: "no bid (other side)", crossed_book: "crossed book",
  maker_price_unavailable: "no maker price", stale_book: "stale book", inplay_book_stale: "stale book",
  inplay_book_thin: "thin book", would_cross: "would cross", maker_only: "maker only",
  fee_rounding_loses: "fee rounding",
  caps_exhausted: "caps exhausted", per_order_cap: "per-order cap", per_match_cap: "per-match cap",
  bankroll_cap: "bankroll cap", daily_loss_halt: "daily loss halt", drawdown_halt: "drawdown halt",
  drawdown_halted: "drawdown halt", daily_anchor_missing: "no daily anchor",
  starting_balance_unrecorded: "no start balance", agent_pnl_unreadable: "P&L unreadable",
  limit_misconfigured: "limit misconfigured", halted: "halted", killed: "killed",
  kill_switch: "kill switch", trading_disabled: "trading disabled",
  daily_budget_exhausted: "budget spent", daily_budget_unreadable: "budget unreadable",
  account_snapshot_stale: "stale account", account_unreadable: "account unreadable",
  approval_missing: "no approval", approval_mismatch: "approval mismatch",
  approval_forged: "approval forged", approval_expired: "approval expired",
  careful_hour_cap: "hour cap", careful_match_cap: "match cap",
  news_since_consensus: "news since odds", news_since_model: "news since model",
  market_moved_since_consensus: "price moved", market_moved_since_model: "price moved",
  news_guard_unreadable: "news guard unreadable", anomaly_avoid: "anomaly",
  order_already_resting: "already resting", opposite_position_held: "opposite held",
  client_order_id_spent: "duplicate order",
  reconcile_failed: "reconcile failed", pnl_unreadable: "P&L unreadable",
  journal_unwritable: "journal unwritable", not_decided: "not decided", exception: "exception",
  agent_on_request_thread: "wrong thread",
};

/** A reason code in one to three words (never empty, never invented: an
 *  unknown code is its own name). */
export function reasonTag(code: string | null | undefined): string {
  if (!code) return "no reason sent";
  if (TAG[code]) return TAG[code];
  const m = /^\((\w+), no reason sent\)$/.exec(code);
  if (m) return `${m[1].replace(/_/g, " ")}, no reason`;
  return code.replace(/^inplay_/, "in-play ").replace(/_/g, " ");
}

/** The tag a candidate row wears: the code's tag, and a refusal by the
 *  risk engine (or a strategy that could not run) is said as blocked. */
export function rowTag(d: Pick<Decision, "action" | "reason">): string {
  if (d.action === "placed") return "order sent";
  const t = reasonTag(d.reason);
  return d.action === "refused" || d.action === "not_run" ? `blocked: ${t}` : t;
}

/** A code's plain words: the backend's PLAIN (mirrored), else the
 *  registry-derived words, else the older skip words, else null — the
 *  caller then says no words came with it. */
export function codeWords(code: string): string | null {
  return PLAIN_WORDS[code] ?? REGISTRY_WORDS[code] ?? SKIP_WORDS[code] ?? null;
}

export interface ReasonBar {
  code: string; words: string; tag: string; group: ReasonGroup; n: number; share: number;
}

/** {code: n} blocks summed, then ranked: the bars of "why not placed". */
export function rankReasons(blocks: (Record<string, number> | null | undefined)[],
  wordsFor: Record<string, string> = {}): ReasonBar[] {
  const m = new Map<string, number>();
  for (const b of blocks) {
    if (!b) continue;
    for (const [k, n] of Object.entries(b)) {
      if (typeof n === "number" && Number.isFinite(n) && n > 0) m.set(k, (m.get(k) ?? 0) + n);
    }
  }
  const total = [...m.values()].reduce((s, n) => s + n, 0);
  return [...m.entries()]
    .map(([code, n]) => ({ code, n, share: total ? n / total : 0, group: reasonGroup(code), tag: reasonTag(code),
      words: wordsFor[code] ?? codeWords(code) ?? `${code} (no plain words for this code yet)` }))
    .sort((a, b) => b.n - a.n || a.code.localeCompare(b.code));
}

/** A {kind: {reason: n}} journal block's reasons for the given kinds. */
export function reasonsOfKinds(byReason: unknown, kinds: string[]): Record<string, number> {
  const out: Record<string, number> = {};
  const o = obj(byReason);
  if (!o) return out;
  for (const k of kinds) {
    const r = obj(o[k]);
    if (!r) continue;
    for (const [code, n] of Object.entries(r)) {
      const x = num(n);
      if (x !== null) out[code] = (out[code] ?? 0) + x;
    }
  }
  return out;
}

/** The newest tick's not-placed reasons, from the candidate rows. */
export function rowReasons(rows: Candidate[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const r of rows) {
    if (r.decision.action === "placed") continue;
    const k = r.decision.reason ?? `(${r.decision.action}, no reason sent)`;
    out[k] = (out[k] ?? 0) + 1;
  }
  return out;
}

/** The words each not-placed reason is said in on the rows themselves,
 *  so the ranked bars and the grid never word one code two ways. */
export function rowReasonWords(rows: Candidate[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const r of rows) {
    if (r.decision.action === "placed") continue;
    const k = r.decision.reason ?? `(${r.decision.action}, no reason sent)`;
    if (!(k in out)) out[k] = decisionWords(r.decision).text;
  }
  return out;
}

/** The short reason a row shows: the backend's words, else the mirrors. */
export function shortReason(d: Decision): string {
  if (d.action === "placed") return d.words ?? "Placed";
  return decisionWords(d).text;
}

// ---------------------------------------------------- the newest tick

export interface TickSummary {
  at: string | null; elapsed_s: number | null; outcome: string | null;
  considered: number | null; shown: number; byBadge: Record<string, number>;
  placed: number; truncated: boolean;
  /** the sentence a zero gets — null when something was placed */
  zero: string | null;
}

export function tickSummary(status: Obj | null, c: Candidates | null): TickSummary {
  const last = obj(status?.last_tick);
  const byBadge: Record<string, number> = {};
  for (const r of c?.rows ?? []) {
    const b = decisionBadge(r.decision).key;
    byBadge[b] = (byBadge[b] ?? 0) + 1;
  }
  const placed = byBadge.placed ?? 0;
  let zero: string | null = null;
  if (c && placed === 0) {
    if (c.rows.length === 0) {
      zero = "No orders placed — the newest snapshot holds no rows.";
    } else {
      const top = rankReasons([rowReasons(c.rows)], rowReasonWords(c.rows)).slice(0, 2);
      const parts = BADGE_ORDER.filter((k) => k !== "placed" && byBadge[k])
        .map((k) => `${byBadge[k]} ${k === "not_eligible" ? "not eligible" : k}`);
      zero = `No orders placed — ${parts.join(", ")}.`
        + (top.length ? ` Most common: ${top.map((t) => `${t.tag} (${t.n})`).join(", ")}.` : "");
    }
  }
  return {
    at: str(last?.at), elapsed_s: num(last?.elapsed_s), outcome: str(last?.outcome),
    considered: c?.considered ?? null, shown: c?.rows.length ?? 0, byBadge, placed,
    truncated: c?.truncated ?? false, zero,
  };
}

/** A KILL NOBODY PRESSED (backend `kill_unreadable`, 2026-12-20): the
 *  trader could not read whether a kill is set, so it stops as if one were.
 *  A kill the journal did name (`kill_until`) is a real one. */
export function killUnread(d: Obj): boolean {
  return d.kill === true && d.kill_unreadable === true && str(d.kill_until) === null;
}
/** before anyone lifts a drawdown halt after an outage */
export const DRAWDOWN_FIRST = "Check that every settled market is counted before lifting it";
export const KILL_UNREAD_WORDS = "Nobody pressed it: the trader could not read the kill switch from its database,"
  + " so it cancels its own orders and places nothing. It clears by itself on the first tick that can read it;"
  + " lifting the kill does not help.";

/** A KILL THE APP HAS NOT READ AGAIN YET (2026-12-22). `kill` is what the
 *  process holds in memory, and that is empty after a start until the first
 *  tick reads the journal; `kill_until` is read from the journal for every
 *  status. So `kill: false` beside an end still ahead is a kill that is set,
 *  never "off" or "live". (The operator halt has no such gap: the status reads
 *  it from the journal each time.) `now`: the backend's clock. */
export function killRereads(d: Obj, now: number): boolean {
  return d.kill === false && Date.parse(String(d.kill_until ?? "")) > now;
}
export const KILL_REREAD_WORDS = "A kill is set, but this app has not read it yet: usually it has just started."
  + " The trader's next tick reads it before it does anything else.";

/** A KILL SET IS NOT A KILL OBEYED (2026-12-22). `kill` turns true the
 *  moment the kill is written; the trader's orders are cancelled by the next
 *  tick that ends `killed`. Until then one may still rest, or go out. */
export function killObeyed(d: Obj): boolean {
  return str(obj(d.last_tick)?.outcome) === "killed";
}
export const KILL_WAIT_WORDS = "The kill is set, but the newest tick has not carried it out yet:"
  + " an order may still rest, or still go out. The first pill turns to KILLED when a tick has.";
export const KILL_OFF_WORDS = "A kill is set and trading is switched off, so nothing is placed."
  + " No tick reports KILLED while trading is off.";

/** THE IDS OF EVERY OPERATOR STOP IN FORCE (backend `stop_ids`), saved or
 *  not; null on a backend that sends none. A list that cannot be read is an
 *  empty one: a lift that names nothing it saw is refused, never widened. */
export function stopIds(d: Obj, kind: "kill" | "halt"): string[] | null {
  if (!("stop_ids" in d)) return null;
  const ids = obj(d.stop_ids)?.[kind];
  return Array.isArray(ids) && ids.every((i) => typeof i === "string") ? ids : [];
}

/** A STOP THAT IS NOT SAVED YET (backend `pending_stops`, 2026-12-22): the
 *  pill has turned, but a restart of the app loses it.
 *  `outlasted`: a longer, saved one holds as well, so a restart loses
 *  only the shorter. null when none waits, or on a backend that sends no
 *  such field. */
export function pendingStop(d: Obj, kind: "kill" | "halt"): { until: string | null; outlasted: boolean } | null {
  const p = obj(obj(d.pending_stops)?.[kind]);
  if (!p) return null;
  const until = str(p.until);
  const held = kind === "kill" ? str(d.kill_until) : str(obj(d.operator_halt)?.until);
  return { until, outlasted: until !== null && held !== null && Date.parse(held) > Date.parse(until) };
}
export const PENDING_WORDS = "Not saved yet. A restart of the app loses it.";
export const PENDING_HALT_WORDS = "Until it is saved, all trader orders are withdrawn, protective sells too.";
/** a shorter stop that is not saved beside a longer one that is */
export const shorterWords = (kind: "kill" | "halt"): string =>
  `This shorter ${kind.toUpperCase()} is not saved, but a longer one is saved and holds. Nothing more to do.${
    kind === "halt" ? ` ${PENDING_HALT_WORDS}` : ""}`;
/** what to read about a stop that is not saved, or null */
export function pendingWords(d: Obj, kind: "kill" | "halt"): string | null {
  const p = pendingStop(d, kind);
  return !p ? null : p.outlasted ? shorterWords(kind) : kind === "halt" ? `${PENDING_WORDS} ${PENDING_HALT_WORDS}` : PENDING_WORDS;
}

/** THE LOSS HALT'S TWO LATER FIELDS, read only when the backend sends them
 *  (2026-12-22): why the re-arm token lifts nothing, and results still out */
export function rearmTokenWords(d: Obj): string | null {
  const h = obj(d.halt);
  if (h?.active !== true) return null;
  return h.token === "used_before" ? "This re-arm token was used before. Set a value never used before."
    : h.token === "empty" ? "The re-arm token is empty. Set a value never used before." : null;
}
export const WAITS_FOR_RESULTS = "Waiting for results: nothing is placed until they are in.";
export const waitsForResults = (d: Obj): boolean => !!obj(d.halt)?.pending_settlement;

/** past this the last good status read no longer says what is true now */
export const STATUS_OLD_MS = 45_000;

// ------------------------------------------------- why it is not trading

/** past this the newest tick is old: the loop ticks at least once a
 *  minute, and a slow tick still lands inside two */
export const TICK_OLD_MS = 120_000;

/** SWITCHED ON IS NOT TRADING (2026-12-21). The status route says whether
 *  trading is enabled, killed or halted; whether the newest tick got as far
 *  as trading is its `outcome`, and only `traded` did. Every other one
 *  placed nothing, and until now four of them read as "LIVE, all clear". */
export interface TickHold {
  /** the backend's outcome, or `no_tick` when there is none recent enough */
  code: string;
  /** the rail's word */
  value: string;
  title: string; detail: string;
  severity: "critical" | "warning";
}

const TOO_HIGH = " Until then the drawdown and the day's loss can read too high:"
  + " don't start the drawdown fresh because of them.";

const HOLD: Record<string, Omit<TickHold, "code">> = {
  fill_gap_open: { value: "CATCHING UP", severity: "warning",
    title: "Not trading yet: reading the fills made while the app was off",
    detail: "Its own orders are cancelled and nothing is placed until they are all read."
      + " Normal for the first few minutes after a restart; over 10 minutes is not, and usually means Kalshi is refusing the reads."
      + TOO_HIGH },
  pnl_unreadable: { value: "CATCHING UP", severity: "warning",
    title: "Not trading yet: the trader's own P&L is not complete",
    detail: "Markets that settled while the app was off are still being checked, or a fill could not be read."
      + " Its own orders are cancelled and nothing is placed. Normal for the first few minutes after a restart."
      + TOO_HIGH },
  reconcile_failed: { value: "KALSHI NOT READ", severity: "warning",
    title: "Not trading: the Kalshi account could not be read on the newest tick",
    detail: "Nothing is placed until it reads again. One right after a restart is normal;"
      + " several in a row mean Kalshi's limits or the API key." },
  journal_unwritable: { value: "CAN'T SAVE", severity: "critical",
    title: "Not trading: the trader cannot write to its database",
    detail: "It cancels its own orders and places nothing until it can. This is not normal after a restart." },
  locked_by_another_process: { value: "OTHER COPY", severity: "warning",
    title: "The other copy may be trading: another copy of the app holds the trader's lock",
    detail: "This copy is waiting and places nothing, but the other one may be placing real orders right now."
      + " Normal for a minute or two while a new version replaces the old one. Only the copy with the lock can trade." },
  halted: { value: "HOLDING", severity: "warning",
    title: "Not trading: the newest tick stopped at the loss limits, and no halt is recorded",
    detail: "Usually the drawdown is over its limit only because results are not checked yet."
      + " It clears by itself when they are." + TOO_HIGH },
  killed: { value: "KILLED ON LAST TICK", severity: "warning",
    title: "The newest tick still ran under a kill",
    detail: "No kill is in force now; the next tick reads that." },
};
const OFF_TICK: Omit<TickHold, "code"> = { value: "OFF ON LAST TICK", severity: "warning",
  title: "The newest tick ran with trading switched off",
  detail: "Trading is switched on now; the next tick reads that." };
for (const c of ["observed", "cancel_only", "paper_inplay", "disabled"]) HOLD[c] = OFF_TICK;

/** how many ticks ended that way today, when the backend counted them */
function ticksToday(d: Obj, code: string): string {
  const n = num(obj(obj(obj(d.today)?.by_reason)?.tick)?.[code]);
  return n !== null && n > 0 ? ` ${n} tick${n === 1 ? "" : "s"} ended this way today.` : "";
}

/** Why the newest tick did not trade, or null when it did. An outcome this
 *  page has no words for is said by its code, never passed over. */
export function tickHold(d: Obj, now: number): TickHold | null {
  const last = obj(d.last_tick);
  const at = str(last?.at);
  const age = at ? now - Date.parse(at) : NaN;
  if (!last || (Number.isFinite(age) && age > TICK_OLD_MS)) {
    return { code: "no_tick", value: "NO RECENT TICK", severity: "warning",
      title: last ? `Not trading: the trader's last tick was ${span(age)} ago` : "Not trading: the trader has no tick on record",
      detail: "Trading is switched on, but nothing is placed while it is not ticking."
        + " After a restart the first tick can take about 4 minutes. The figures below are from its last ticks." };
  }
  const code = str(last.outcome);
  // MISSING IS NOT "TRADED" (2026-12-22)
  if (code === null) {
    return { code: "no_outcome", value: "NOT CONFIRMED", severity: "warning",
      title: "Not known whether it is trading: the newest tick did not say how it ended",
      detail: "Only a tick that ends \"traded\" went as far as trading." };
  }
  if (code === "traded") {
    return Number.isFinite(age) ? null : { code: "no_clock", value: "NOT CONFIRMED", severity: "warning",
      title: "Not known whether it is trading: the newest tick has no readable time",
      detail: "It ended \"traded\", but nothing says when." };
  }
  if (code === "halted" && waitsForResults(d)) {
    return { code, value: "HOLDING", severity: "warning", title: WAITS_FOR_RESULTS,
      detail: "The drawdown is over its limit only because some results are not in yet. It clears by itself when they are."
        + TOO_HIGH + ticksToday(d, code) };
  }
  const h = HOLD[code];
  return h ? { code, ...h, detail: h.detail + ticksToday(d, code) }
    : { code, value: "NOT CONFIRMED", severity: "warning",
      title: `Not known whether it is trading: the newest tick ended "${code}"`,
      detail: "This page has no words for that outcome yet. Only a tick that ends \"traded\" went as far as trading." };
}

/** the hold that answers "why is nothing placed", or null when the kill, a
 *  halt or the switch already does */
export function holdInForce(d: Obj, now: number): TickHold | null {
  if (d.enabled !== true || d.kill === true || killRereads(d, now) || obj(d.halt)?.active === true) return null;
  return tickHold(d, now);
}

/** "3 min", "7 h", "6 days" */
function span(ms: number): string {
  const m = Math.round(ms / 60_000);
  if (m < 120) return `${m} min`;
  const h = Math.round(m / 60);
  return h < 48 ? `${h} hours` : `${Math.floor(h / 24)} days`;
}

// ------------------------------------------------------------ attention

export type Severity = "critical" | "warning" | "info";
export interface AttentionItem {
  id: string; severity: Severity; subsystem: string; title: string;
  detail?: string; count?: number | null; at?: string | null;
  /** where it is looked into: a view and its hash query */
  link?: { view: string; params?: Record<string, string> };
}

const SEV_RANK: Record<Severity, number> = { critical: 0, warning: 1, info: 2 };

export interface ReadState {
  kind: "idle" | "ok" | "unavailable" | "refused" | "not_ready" | "error";
  status?: number; detail?: string;
}

export interface AttentionInput {
  status: Obj | null; statusRead: ReadState; statusAgeMs: number | null;
  candidates: Candidates | null; candidatesRead: ReadState;
  bookRead: ReadState; book: { notListed: number; unmarked: number } | null;
  ledgerRead: ReadState; ledger: { incomplete: boolean; unknown: number | null; scanPartial: boolean } | null;
  now: number;
}

/** the newest settlement pass raised (backend journal_settlements) */
export const settlementPassFailed = (d: Obj): boolean =>
  str(obj(obj(d.settlement_reads)?.latest)?.outcome) === "error";
/** no drawdown figure: not a drawdown of 0 */
export const drawdownMissing = (d: Obj): boolean => num(obj(d.drawdown)?.used) === null;

const sumOf = (v: unknown): number => {
  const o = obj(v);
  if (!o) return 0;
  return Object.values(o).reduce<number>((s, n) => s + (num(n) ?? 0), 0);
};

/** EVERY EXCEPTION THE READS CARRY, IN ONE LIST — most severe first.
 *  Severity: critical = it cannot or may not trade, or a read failed so the
 *  console cannot say; warning = something degraded that blocks or
 *  distorts trades; info = routine-but-worth-knowing counts. */
export function attention(i: AttentionInput): AttentionItem[] {
  const out: AttentionItem[] = [];
  const d = i.status;
  const push = (a: AttentionItem) => out.push(a);
  const rd = (name: string, view: string, r: ReadState) => {
    if (r.kind === "refused") push({ id: `${name}-refused`, severity: "critical", subsystem: name,
      title: `${name} read refused — token rejected`, detail: r.detail, link: { view } });
    else if (r.kind === "not_ready") push({ id: `${name}-not-ready`, severity: "critical", subsystem: name,
      title: "Trading plane not ready", detail: r.detail, link: { view } });
    else if (r.kind === "error") push({ id: `${name}-error`, severity: "warning", subsystem: name,
      title: `Could not read ${name}${r.status ? ` (HTTP ${r.status})` : ""}`, detail: r.detail, link: { view } });
    else if (r.kind === "unavailable") push({ id: `${name}-unavailable`, severity: "info", subsystem: name,
      title: `${name} not available on this backend`, link: { view } });
  };
  rd("status", "overview", i.statusRead);
  if (i.statusAgeMs !== null && i.statusAgeMs > 45_000) {
    push({ id: "status-stale", severity: "warning", subsystem: "status",
      title: `Status has not refreshed for ${Math.round(i.statusAgeMs / 1000)} seconds`,
      detail: "Every figure from the status route is older than three read cadences.",
      link: { view: "overview" } });
  }
  if (d) {
    // an old read's kill or halt may have ended since
    const old = i.statusAgeMs !== null && i.statusAgeMs > STATUS_OLD_MS ? " (old)" : "";
    if (killUnread(d)) {
      push({ id: "kill", severity: "critical", subsystem: "safety",
        title: `Stopped to be safe: the kill switch could not be read${old}`, detail: KILL_UNREAD_WORDS,
        link: { view: "overview", params: { focus: "safety" } } });
    } else if (killRereads(d, i.now)) {
      push({ id: "kill", severity: "critical", subsystem: "safety",
        title: `Kill set, being read again${old}`, detail: KILL_REREAD_WORDS,
        at: str(d.kill_until), link: { view: "overview", params: { focus: "safety" } } });
    } else if (d.kill === true) {
      // the detail is cut to one line on a phone: the title says it too
      const waits = pendingWords(d, "kill");
      push({ id: "kill", severity: "critical", subsystem: "safety",
        title: `Kill switch active${waits && !pendingStop(d, "kill")!.outlasted ? ", not saved yet" : ""}${old}`,
        detail: (waits ? `${waits} ` : "") + (typeof d.kill_until === "string" ? "TRADING_KILL or an operator kill · ends" : "TRADING_KILL or an operator kill · no end time sent"),
        at: str(d.kill_until), link: { view: "overview", params: { focus: "safety" } } });
    }
    // KILLED, AND STILL ORDERS (2026-12-22): counted at the last account
    // read, which a tick takes before its own cancels
    const resting = num(d.open_agent_orders);
    if (d.kill === true && resting !== null && resting > 0) {
      push({ id: "kill-orders", severity: "critical", subsystem: "safety",
        title: `Killed, but ${resting} of the trader's order${resting === 1 ? " was" : "s were"} still resting at the last account read (${
          str(d.account_read_at) ? whenShort(d.account_read_at, i.now) : "time not sent"})${old}`,
        detail: "They can still fill. The tick that carries out the kill cancels them, and the next account read should say 0. If it does not, cancel them on Kalshi.",
        link: { view: "portfolio" } });
    }
    // the operator halt: buys stopped by hand
    const oh = obj(d.operator_halt);
    const ohUntil = str(oh?.until);
    if (oh && (oh.active === true || (ohUntil !== null && Date.parse(ohUntil) > i.now))) {
      const waits = pendingWords(d, "halt");
      push({ id: "operator-halt", severity: "critical", subsystem: "safety",
        title: `Operator halt active${ohUntil ? ` until ${whenShort(ohUntil, i.now)}` : ""}${
          waits && !pendingStop(d, "halt")!.outlasted ? ", not saved yet" : ""}: no new buys${old}`,
        detail: waits ? `${waits} Positions are held.`
          : "Resting buys are cancelled, positions are held, protective sells continue.",
        link: { view: "overview", params: { focus: "safety" } } });
    }
    const halt = obj(d.halt);
    if (halt?.active === true) {
      push({ id: "halt", severity: "critical", subsystem: "safety",
        title: `Trading halted — ${str(halt.reason) ?? "reason not sent"}${old}`,
        detail: (rearmTokenWords(d) ? `${rearmTokenWords(d)} ` : "") + (halt.reason === "drawdown_halt" ? `${DRAWDOWN_FIRST} · ${str(halt.rearm) ?? "re-arm not sent"}`
          : str(halt.rearm) ?? "") || undefined, at: str(halt.since),
        link: { view: "overview", params: { focus: "safety" } } });
    }
    if (d.enabled === false) {
      push({ id: "disabled", severity: "warning", subsystem: "safety",
        title: "Trading disabled (TRADING_ENABLED is not true)",
        detail: "Ticks run the cancel-first pass only; nothing new is placed.",
        link: { view: "overview", params: { focus: "safety" } } });
    }
    if (d.paper_only === true) {
      push({ id: "paper", severity: "info", subsystem: "safety",
        title: str(d.mode_banner) ?? "Paper only — no real orders",
        link: { view: "overview", params: { focus: "safety" } } });
    }
    const last = obj(d.last_tick);
    const lastAt = str(last?.at);
    if (!last) {
      push({ id: "no-tick", severity: "warning", subsystem: "agent", title: "No tick on record" });
    } else if (lastAt) {
      const age = i.now - Date.parse(lastAt);
      if (Number.isFinite(age) && age > 120_000) {
        push({ id: "tick-old", severity: "warning", subsystem: "agent",
          title: `Last tick ${span(age)} ago`,
          detail: d.enabled === false ? "Normal while trading is disabled: a tick with nothing to cancel is not recorded."
            : "The trader normally ticks at least once a minute; this console flags a tick older than 2 minutes.",
          at: lastAt, link: { view: "system" } });
      }
      // the outcome, whatever the tick's age; under a kill, a halt or the
      // switch being off, that item already says it
      const hold = holdInForce(d, Date.parse(lastAt));
      const oc = str(last.outcome) ?? "";
      if (hold) {
        push({ id: "tick-outcome", severity: hold.severity, subsystem: "agent",
          title: hold.title, detail: `${oc} · ${hold.detail}`, at: lastAt, link: { view: "system" } });
      } else if (/error|fail|refus|unreadable|exception/i.test(oc)) {
        push({ id: "tick-outcome", severity: "warning", subsystem: "agent",
          title: `Newest tick outcome: ${oc}`, at: lastAt, link: { view: "system" } });
      }
      if (last.truncated === true || (obj(last.shed) && Object.keys(obj(last.shed)!).length > 0)) {
        push({ id: "tick-shed", severity: "info", subsystem: "journal",
          title: "Newest tick row was over the journal cap",
          detail: last.truncated === true ? "stored as a marker (truncated)"
            : `blocks left out: ${Object.keys(obj(last.shed)!).join(", ")}`,
          link: { view: "system" } });
      }
    }
    // the daily budget
    const b = obj(d.daily_budget);
    if (b && b.readable === false) {
      push({ id: "budget-unreadable", severity: "warning", subsystem: "risk",
        title: "Daily budget unreadable", detail: str(b.why) ?? undefined, link: { view: "overview" } });
    } else if (b && num(b.remaining) !== null && num(b.remaining)! <= 0) {
      push({ id: "budget-spent", severity: "warning", subsystem: "risk",
        title: "Daily budget exhausted — new orders cannot fit", link: { view: "overview" } });
    }
    if (b && (num(b.refused_today) ?? 0) > 0) {
      push({ id: "budget-refused", severity: "info", subsystem: "risk",
        title: "Orders refused by the daily budget today", count: num(b.refused_today),
        link: { view: "trading", params: { reason: "daily_budget_exhausted" } } });
    }
    // in play
    const ip = obj(d.in_play_trading);
    if (ip && ip.enabled === true) {
      if (ip.feed_healthy === false) push({ id: "feed", severity: "warning", subsystem: "in-play feed",
        title: "Live price feed unhealthy", at: str(ip.at), link: { view: "trading", params: { tab: "inplay" } } });
      if (ip.feed_available === false) push({ id: "feed-na", severity: "warning", subsystem: "in-play feed",
        title: "Live price feed unavailable", at: str(ip.at), link: { view: "trading", params: { tab: "inplay" } } });
      if (ip.global_cooldown === true) push({ id: "global-cool", severity: "warning", subsystem: "in-play",
        title: "Global shock cool-down holds", link: { view: "trading", params: { tab: "inplay" } } });
    }
    if (ip && (num(ip.cooldowns_active) ?? 0) > 0) {
      push({ id: "cooldowns", severity: "info", subsystem: "in-play", title: "Shock cool-downs active",
        count: num(ip.cooldowns_active), link: { view: "trading", params: { tab: "inplay" } } });
    }
    const gaps = sumOf(ip?.feed_gaps);
    if (gaps > 0) push({ id: "feed-gaps", severity: "info", subsystem: "in-play feed",
      title: "Feed gaps since the tick before", count: gaps, link: { view: "trading", params: { tab: "inplay" } } });
    // coverage and catalogue
    const u = obj(d.universe);
    if (u && typeof u.error === "string") push({ id: "universe-error", severity: "warning",
      subsystem: "catalogue", title: "Coverage read failed on the tick", detail: u.error, link: { view: "system" } });
    const unmapped = sumOf(u?.fixture_unmapped_by_why);
    if (unmapped > 0) push({ id: "unmapped", severity: "info", subsystem: "catalogue",
      title: "Markets not linked to a fixture", count: unmapped, at: str(d.universe_at), link: { view: "system" } });
    const noPrice = sumOf(u?.no_fair_price_by_why);
    if (noPrice > 0) push({ id: "no-price", severity: "info", subsystem: "catalogue",
      title: "Markets with no fair price", count: noPrice, at: str(d.universe_at), link: { view: "system" } });
    const staleBooks = num(obj(u?.refusals_by_reason)?.stale_book);
    if (staleBooks && staleBooks > 0) push({ id: "stale-books", severity: "info", subsystem: "catalogue",
      title: "Markets refused for a stale book", count: staleBooks, link: { view: "system" } });
    // settlements and fills
    const s = obj(d.settlement_reads);
    if (settlementPassFailed(d)) push({ id: "settle-pass", severity: "warning", subsystem: "settlement",
      title: "The newest settlement check failed: settled markets may not be counted yet",
      detail: "Until a check works, the P&L, the day's loss and the drawdown can be wrong.",
      at: str(obj(s?.latest)?.at), link: { view: "system" } });
    // a block that was never sent is an older backend; the Safety panel says it
    if (obj(d.drawdown) && drawdownMissing(d)) push({ id: "drawdown-missing", severity: "warning", subsystem: "risk",
      title: "Drawdown not measured: this page cannot say how close the drawdown halt is",
      link: { view: "overview" } });
    if (s && typeof s.error === "string") push({ id: "settle-error", severity: "warning", subsystem: "settlement",
      title: "Settlement-read summary failed", detail: s.error, link: { view: "system" } });
    const ambiguous = num(s?.unknown_result);
    if (ambiguous && ambiguous > 0) push({ id: "settle-ambiguous", severity: "warning", subsystem: "settlement",
      title: "Settlement results unclear (not one clean yes/no)", count: ambiguous, link: { view: "system" } });
    const fr = obj(d.fill_reads);
    if (fr && typeof fr.error === "string") push({ id: "fill-error", severity: "warning", subsystem: "fills",
      title: "Fill-read summary failed", detail: fr.error, link: { view: "system" } });
    const unreadable = num(fr?.unreadable_today);
    if (unreadable && unreadable > 0) push({ id: "fills-unreadable", severity: "warning", subsystem: "fills",
      title: "Fills unreadable today", count: unreadable, link: { view: "system" } });
    // hand-over
    const h = obj(d.handover);
    if (h && typeof h.closes_error === "string") push({ id: "closes-error", severity: "warning",
      subsystem: "hand-over", title: "Risk-lowering closes could not be counted", detail: h.closes_error,
      link: { view: "portfolio" } });
    const vanished = num(h?.vanished_ambiguous);
    if (vanished && vanished > 0) push({ id: "vanished", severity: "warning", subsystem: "hand-over",
      title: "Handed-over contracts vanished ambiguously", count: vanished, link: { view: "portfolio" } });
    if (h && typeof h.outcome === "string" && /fail|error/i.test(h.outcome)) push({ id: "reconcile",
      severity: "warning", subsystem: "reconcile", title: `Hand-over reconcile: ${h.outcome}`, link: { view: "portfolio" } });
    // careful strategy
    const ct = obj(obj(d.careful)?.tick);
    const de = num(ct?.data_errors);
    if (de && de > 0) push({ id: "careful-data", severity: "warning", subsystem: "careful",
      title: "Edges above the ceiling — probable data errors, never bet", count: de, link: { view: "model" } });
    // blocks the backend says failed
    for (const [k, label] of [["learning", "learner summary"], ["news_guard", "news guard"],
      ["anomaly_avoid", "anomaly avoidance"], ["journal_retention", "journal retention"],
      ["careful", "careful strategy"]] as const) {
      const blk = obj(d[k]);
      if (blk && typeof blk.error === "string") push({ id: `${k}-error`, severity: "warning",
        subsystem: label, title: `The ${label} block failed on the backend`, detail: blk.error,
        link: { view: k === "journal_retention" ? "system" : "model" } });
    }
    const v2 = obj(ip?.v2);
    if (v2 && typeof v2.error === "string") push({ id: "v2-error", severity: "warning", subsystem: "in-play v2",
      title: "The in-play v2 summary failed on the backend", detail: v2.error,
      link: { view: "trading", params: { tab: "inplay" } } });
  }
  // the other reads
  rd("candidates", "trading", i.candidatesRead);
  const c = i.candidates;
  if (c) {
    if (c.stale === true) push({ id: "cand-stale", severity: "warning", subsystem: "candidates",
      title: "Newest candidate snapshot is too old to serve",
      detail: c.age_s === null ? undefined : `${Math.round(c.age_s / 60)} minutes old`, link: { view: "trading" } });
    if (c.cut > 0) push({ id: "cand-cut", severity: "info", subsystem: "candidates",
      title: "Candidate snapshot cut to its bound", count: c.cut, link: { view: "trading" } });
    if (c.unreadable > 0) push({ id: "cand-unreadable", severity: "warning", subsystem: "candidates",
      title: "Candidate rows unreadable (no ticker)", count: c.unreadable, link: { view: "trading" } });
    const errs = c.rows.filter((r) => decisionBadge(r.decision).key === "error").length;
    if (errs > 0) push({ id: "cand-errors", severity: "warning", subsystem: "candidates",
      title: "Markets that errored or failed to place this tick", count: errs,
      link: { view: "trading", params: { decision: "error" } } });
  }
  rd("book", "portfolio", i.bookRead);
  if (i.book && i.book.notListed > 0) push({ id: "book-not-listed", severity: "info", subsystem: "book",
    title: "Positions or orders on markets the trader does not track", count: i.book.notListed,
    link: { view: "portfolio" } });
  if (i.book && i.book.unmarked > 0) push({ id: "book-unmarked", severity: "info", subsystem: "book",
    title: "Positions with no live price", count: i.book.unmarked, link: { view: "portfolio" } });
  rd("ledger", "trades", i.ledgerRead);
  if (i.ledger?.incomplete) push({ id: "ledger-incomplete", severity: "warning", subsystem: "ledger",
    title: "Ledger P&L incomplete — a fill could not be read", count: i.ledger.unknown,
    link: { view: "trades" } });
  if (i.ledger?.scanPartial) push({ id: "ledger-partial", severity: "info", subsystem: "ledger",
    title: "Ledger read only the newest journal rows", link: { view: "trades" } });
  return out.sort((a, b) => SEV_RANK[a.severity] - SEV_RANK[b.severity]);
}

// ------------------------------------------------------- safety, folded

/** WHEN THE SAFETY PANEL UNFOLDS (quiet pass, 2026-10-07). While every
 *  safety state is normal, Safety & control folds into the status rail
 *  (its states are already pills there; its controls sit in the rail's
 *  Controls menu). It unfolds on the Overview — big, first — the moment
 *  any of these holds, and each is said in a word or two. Nothing here
 *  decides anything; it reads the same fields the rail and the old panel
 *  read, and a field the backend did not send counts as NOT normal. */
export function safetyTriggers(d: Obj, o: {
  now: number; statusFailed: boolean; statusStale: boolean; readsFailed: string[];
  /** the last good status read is over 45 s old: what it said may be over */
  unread?: boolean;
}): string[] {
  const out: string[] = [];
  const old = o.unread ? " (old)" : "";
  const share = (b: Obj | null) => {
    const u = num(b?.used), l = num(b?.limit);
    return u !== null && l !== null && l > 0 ? u / l : null;
  };
  if (killUnread(d)) out.push(`kill switch not read${old}`);
  else if (d.kill === true) out.push(`kill on${old}`);
  else if (killRereads(d, o.now)) out.push(`kill set, being read${old}`);
  else if (d.kill !== false) out.push("kill not stated");
  const halt = obj(d.halt);
  if (halt?.active === true) out.push(`halt hit${old}`);
  else if (halt?.active !== false) out.push("halt not stated");
  // the operator halt (2026-10-07): buys stopped by hand
  const oh = obj(d.operator_halt);
  const ohUntil = Date.parse(String(oh?.until ?? ""));
  if (oh && (oh.active === true || (Number.isFinite(ohUntil) && ohUntil > o.now))) out.push(`operator halt${old}`);
  if (d.enabled === false) out.push("trading disabled");
  else if (d.enabled !== true) out.push("trading not stated");
  if (d.paper_only === true) out.push("paper only");
  const b = obj(d.daily_budget);
  if (b && b.readable === false) out.push("budget unreadable");
  else if (b && ((share(b) ?? 0) >= 0.8 || (num(b.remaining) !== null && num(b.remaining)! <= 0))) out.push("budget ≥ 80%");
  if (drawdownMissing(d)) out.push("drawdown not measured");
  else if ((share(obj(d.drawdown)) ?? 0) >= 0.8) out.push("drawdown ≥ 80%");
  if (settlementPassFailed(d)) out.push("settlement check failed");
  if ((share(obj(d.daily_loss)) ?? 0) >= 0.8) out.push("daily loss ≥ 80%");
  const last = obj(d.last_tick);
  const at = str(last?.at);
  const age = at ? o.now - Date.parse(at) : NaN;
  if (!last || !Number.isFinite(age) || age > TICK_OLD_MS) out.push("agent not ticking");
  else if (holdInForce(d, o.now)) out.push("newest tick did not trade");
  if (o.statusFailed) out.push("status read failing");
  else if (o.statusStale) out.push("status stale");
  for (const r of o.readsFailed) out.push(`${r} read failing`);
  return out;
}
