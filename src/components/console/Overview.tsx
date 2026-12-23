// OVERVIEW (redesign, 2026-10-07): the answers in priority order —
// SAFETY (can it trade, killed, halted), CAPITAL & RISK (money at risk,
// the day, capacity left), ATTENTION (what is wrong, aggregated), the
// NEWEST TICK (what it just did and why nothing traded), the OPEN BOOK,
// and a PERFORMANCE snapshot. Every figure is the backend's; a value it
// did not send reads "—", never 0. Account-wide and agent-only figures
// carry a class tag (ACCT / AGENT).
import type { ReactNode } from "react";
import {
  BADGES, DRAWDOWN_FIRST, KILL_OFF_WORDS, KILL_UNREAD_WORDS, KILL_WAIT_WORDS, type AttentionItem, type Severity,
  drawdownMissing, holdInForce, killObeyed, killRereads, KILL_REREAD_WORDS, killUnread, pendingWords, rearmTokenWords, tickSummary,
  WAITS_FOR_RESULTS, waitsForResults,
} from "../../lib/consoleModel";
import { compLabel, isObj, liveTotals, num, str } from "../../lib/tradingConsole";
import { TradingKillLift } from "../TradingKillLift";
import { type EmergencyMemory, EmergencyControls, type Outcome, operatorHalt } from "./Emergency";
import {
  ACCOUNT_UNREAD, AccountRead, BOOK_OLD_MS, NotSent, OwnerChip, accountUnread, bookDollars, bookPl, plTone,
} from "../TradingBook";
import { serverNow } from "../../lib/consoleTime";
import { DailyPnlChart } from "./charts";
import {
  DASH, DecisionBadge, Disclosure, Dot, EmptyNote, ErrorNote, Freshness, Info, InfoNote, Label, Metric, ago,
  Panel, RiskBar, SubHead, Tech, agoIso, clockTime, count, numOf, pnlTone, usd, when, whenShort,
} from "./primitives";
import { hrefOf } from "./route";
import { badgeItems, bad, barItem, freshItem, items as sum, plain, readItem, warn } from "./summaries";
import type { SectionReads } from "./useConsoleData";

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj | null => (isObj(v) ? v : null);

const SEV: Record<Severity, { dot: "bad" | "warn" | "info"; word: string; cls: string }> = {
  critical: { dot: "bad", word: "Critical", cls: "text-neg" },
  warning: { dot: "warn", word: "Warning", cls: "text-warn" },
  info: { dot: "info", word: "Info", cls: "text-ink-mid" },
};

// ------------------------------------------------------------- safety

function SafetyCell({ label, value, state, sub, inline, testid }: {
  label: string; value: ReactNode; state: "ok" | "warn" | "bad" | "off" | "info";
  /** the gloss — behind the ⓘ */
  sub?: ReactNode;
  /** a state the operator must see (the kill's end, the halt's re-arm) */
  inline?: ReactNode; testid?: string;
}) {
  return (
    <div data-testid={testid} data-state={state} className="min-w-0">
      <span className="flex items-center gap-1.5">
        <Label>{label}</Label>
        {sub && <Info label={label}>{sub}</Info>}
      </span>
      <div className={`mt-0.5 flex items-center gap-2 text-[14px] font-semibold ${
        state === "bad" ? "text-neg" : state === "warn" ? "text-warn" : "text-ink-hi"}`}>
        <Dot state={state} />{value}
      </div>
      {inline && <div className="mt-0.5 text-[11.5px] leading-snug text-ink-low">{inline}</div>}
    </div>
  );
}

/** HOW TO STOP IT and WHAT THIS CONSOLE CAN CHANGE — the words that used
 *  to sit open on the Safety panel, now one ⓘ away wherever the lift
 *  control is (the unfolded panel, or the rail's Controls menu). */
export function StopHowTo({ idp = "" }: { idp?: string }) {
  return (
    <span data-testid={`${idp}ops-stop`} className="inline-flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-[0.08em] text-ink-low">
      How to stop
      <Info label="how to stop it" testid={`${idp}ops-stop-info`}>
        <span className="block">
          Set <code className="font-mono text-ink-hi">TRADING_KILL=true</code> on the Railway backend service (the
          next tick places nothing), or delete the agent&apos;s Kalshi API key.
        </span>
        <span className="mt-1.5 block text-ink-low">
          This console places nothing. It changes these things: KILL (an operator kill for a chosen time: every
          resting agent order cancelled, nothing placed) and HALT (an operator halt: no new buys, protective sells
          continue (if the halt cannot be saved, protective sells are withdrawn too)), each lifted early by its own lift; which of your positions the trader may manage (a take-back
          also cancels the trader&apos;s own resting orders on that market, on its next tick); and the careful
          strategy&apos;s per-competition switch (off = paper only for that strategy; it does NOT stop Picker or signal
          bets: use HALT or KILL for those). It cannot lift TRADING_KILL on Railway.
        </span>
      </Info>
    </span>
  );
}

/** SAFETY & CONTROL, UNFOLDED: drawn only while something is not normal
 *  (consoleModel.safetyTriggers) — otherwise its states are the rail's
 *  pills and its controls the rail's Controls menu. `triggers` says why
 *  it is open, in a word or two each. */
export function SafetyPanel({ d, srv, unread, token, bumpStatus, triggers, emergency, onKillLift }: {
  d: Obj; /** the backend's clock */ srv: number;
  /** the last good status read is over 45 s old */ unread: boolean; token: string; bumpStatus: () => void; triggers: string[]; emergency: EmergencyMemory;
  onKillLift: (o: Outcome) => void;
}) {
  const halt = obj(d.halt);
  const killed = d.kill === true;
  const halted = halt?.active === true;
  const day = obj(d.trading_day);
  const ip = obj(d.in_play_trading);
  const opHalt = operatorHalt(d, srv).active;
  // set, and not read again by this app yet: as loud as a kill
  const rereads = killRereads(d, srv);
  const stopped = killed || rereads || halted;
  // an old read's kill or halt may have ended since: said, and not in red
  const loud = stopped && !unread;
  const old = unread ? " (old)" : "";
  const hold = d.paper_only === true ? null : holdInForce(d, srv);
  const killWaits = killed ? pendingWords(d, "kill") : null;
  const waiting = killed && !killUnread(d) && !killObeyed(d);
  return (
    <section data-testid="ops-safety" data-focus="safety" aria-labelledby="safety-h"
      data-collapsed="false" data-locked="true"
      className={`rounded-lg border ${loud ? "border-neg/50 bg-neg/[0.04]" : "border-warn/40 bg-tc-panel"}`}>
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-tc-line px-4 py-2">
        <h2 id="safety-h" className="text-[13px] font-semibold text-ink-hi">
          {/* NEVER FOLDS: it is only drawn while an alarm holds, and an alarm
              is exactly what must stay open (collapse rule, 2026-10-07) */}
          <button type="button" data-testid="panel-toggle" aria-expanded="true" aria-controls="safety-body"
            aria-disabled="true" title="Can't collapse while an alarm holds"
            className="-ml-1 inline-flex cursor-default items-center gap-1.5 rounded px-1 outline-none focus-visible:ring-2 focus-visible:ring-accent">
            <span aria-hidden className="text-[9px] text-ink-faint">■</span>Safety &amp; control
          </button>
        </h2>
        <span data-testid="safety-why" className={`text-[11.5px] ${loud ? "text-neg" : "text-warn"}`}>
          {loud ? "■" : "◆"} {triggers.join(" · ")}
        </span>
      </header>
      <div id="safety-body">
      <div className="grid grid-cols-2 gap-x-6 gap-y-3 px-4 py-2.5 lg:grid-cols-6">
        <SafetyCell testid="safety-trading" label="Real trading"
          value={unread ? "Not confirmed" : rereads ? "Kill set, being read" : waiting ? (d.enabled === false ? "Kill set, trading off" : "Kill set, waiting")
            : stopped ? "Blocked" : opHalt ? "Buys halted" : d.enabled === true ? (d.paper_only === true ? "Paper only" : hold ? (hold.code === "locked_by_another_process" ? "Other copy may be trading" : "On, not trading") : "Enabled")
            : d.enabled === false ? "Disabled" : "Not stated"}
          state={unread ? "warn" : stopped || opHalt ? "bad" : d.enabled === false || d.paper_only === true || hold ? "warn" : d.enabled === true ? "info" : "warn"}
          sub={unread ? "The status has not been read for over 45 seconds: a kill or a halt below may have ended since."
            : rereads ? KILL_REREAD_WORDS
            : waiting ? (d.enabled === false ? KILL_OFF_WORDS : KILL_WAIT_WORDS)
            : stopped ? `${killed ? "the kill" : "a loss halt"} holds; TRADING_ENABLED is ${d.enabled === true ? "on" : "off"}`
            : d.paper_only === true ? (str(d.mode_banner) ?? "no real orders are sent")
            : d.enabled === false ? "TRADING_ENABLED is not true: cancel-first pass only" : "TRADING_ENABLED"} />
        <SafetyCell testid="safety-kill" label="Kill switch"
          value={`${killUnread(d) ? "Could not be read" : killed ? "ACTIVE" : rereads ? "Set, being read" : d.kill === false ? "Off" : "Not stated"}${old}`}
          state={killed || rereads ? (unread ? "warn" : "bad") : d.kill === false ? "info" : "warn"}
          inline={killUnread(d) ? KILL_UNREAD_WORDS : rereads ? <>until {when(d.kill_until, true)}</> : killed && (waiting || killWaits || (typeof d.kill_until === "string" && d.kill_until !== "")) ? <>
            {typeof d.kill_until === "string" && d.kill_until !== "" ? <>until {when(d.kill_until, true)}</> : null}
            {killWaits && <span data-testid="kill-pending" className="block text-warn">{killWaits}</span>}
            {waiting && <span data-testid="kill-waiting" className="block text-warn">{d.enabled === false ? KILL_OFF_WORDS : KILL_WAIT_WORDS}</span>}
          </> : undefined}
          sub={killed ? "Source not stated by the status route — TRADING_KILL or an operator kill."
            : "TRADING_KILL or an operator kill"} />
        <SafetyCell testid="safety-halt" label="Loss halt"
          value={`${halted ? (str(halt?.reason) ?? "ACTIVE").replace(/_/g, " ") : halt?.active === false ? "None" : "Not stated"}${old}`}
          state={halted ? (unread ? "warn" : "bad") : halt?.active === false ? "info" : "warn"}
          inline={halted ? <>since {when(halt?.since)}{halt?.reason === "drawdown_halt" ? <span className="block">{DRAWDOWN_FIRST}.</span> : null}
            {rearmTokenWords(d) && <span data-testid="halt-token" className="block text-warn">{rearmTokenWords(d)}</span>}</>
            : waitsForResults(d) ? <span data-testid="halt-waits" className="text-warn">{WAITS_FOR_RESULTS}</span> : undefined}
          sub={halted ? <>re-arm: {str(halt?.rearm) ?? "not sent"}</> : "daily loss or drawdown"} />
        <SafetyCell testid="safety-env" label="Environment" value={(str(d.env) ?? "not stated").toUpperCase()}
          state="info" sub={<>strategy <Tech>{str(d.strategy) ?? DASH}</Tech></>} />
        <SafetyCell testid="safety-inplay" label="In-play"
          value={ip?.enabled === true ? (ip.active === true && !(srv - Date.parse(String(ip.at ?? "")) > 5 * 60_000) ? "Active" : "Enabled") : ip?.enabled === false ? "Off" : DASH}
          state={ip?.enabled === true ? "info" : "off"}
          sub={ip ? <><Tech>{str(ip.strategy) ?? "strategy not sent"}</Tech>{ip.active === true ? " · active" : ""}</> : undefined} />
        <SafetyCell testid="safety-day" label="Trading day" value={str(day?.day) ?? DASH} state="info"
          sub={day ? <>{str(day.tz) ?? "zone not sent"}{day.valid === false ? " (zone unreadable: UTC)" : ""} · ends {when(day.ends_at)}</> : undefined} />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-x-8 gap-y-2 border-t border-tc-line px-4 py-2">
        <EmergencyControls d={d} token={token} onDone={bumpStatus} now={srv} memory={emergency} unread={unread} />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-x-8 gap-y-2 border-t border-tc-line px-4 py-2">
        <TradingKillLift token={token} onDone={onKillLift} active={killed || rereads} memory={emergency.lift} />
        <StopHowTo />
      </div>
      </div>
    </section>
  );
}

// ------------------------------------------------------ capital & risk

function DailyBudget({ d }: { d: Obj }) {
  const b = obj(d.daily_budget);
  if (!b || b.used === undefined) {
    return (
      <div data-testid="careful-budget-absent">
        <Label>Daily budget</Label>
        <p className="mt-1 text-[12px] text-ink-low" title="this backend sends no daily budget">not served yet</p>
      </div>
    );
  }
  if (b.readable === false) {
    return (
      <div data-testid="careful-budget">
        <Label>Daily budget</Label>
        <p className="mt-1 text-[12px] text-warn">◆ unreadable — {str(b.why) ?? "no reason sent"}</p>
      </div>
    );
  }
  return (
    <div data-testid="careful-budget">
      <RiskBar label="Daily budget" cls="agent" used={b.used} limit={b.limit} gainAware={false}
        flag={numOf(b.remaining) !== null && numOf(b.remaining)! <= 0
          ? <span className="tc-num text-warn">◆ spent · remaining {usd(b.remaining)}</span> : undefined}
        sub={<>
          <span className="tc-num block">remaining <span className="text-ink-hi">{usd(b.remaining)}</span>
          {" · "}realised (net) {usd(b.realised)} · open {usd(b.open_positions)} · resting {usd(b.resting_orders)}</span>
          <span className="block">
            Every new order must fit with its own worst case · day {str(b.trading_day) ?? DASH} {str(b.trading_day_tz) ?? ""}
            {(numOf(b.refused_today) ?? 0) > 0 ? ` · ${count(b.refused_today)} refused today` : ""}
          </span>
        </>} />
    </div>
  );
}

function KickoffHours({ d }: { d: Obj }) {
  const c = obj(d.careful);
  const usage = obj(obj(c?.tick)?.usage);
  if (!usage) return null;
  const hours = Object.entries(obj(usage.hour) ?? {});
  const cap = numOf(usage.hour_max);
  const worst = hours.reduce<[string, number] | null>((m, [h, v]) => {
    const x = numOf(v);
    return x !== null && (!m || x > m[1]) ? [h, x] : m;
  }, null);
  return (
    <div>
      <RiskBar label="Busiest kickoff hour" cls="agent" used={worst ? worst[1] : 0} limit={usage.hour_max} gainAware={false}
        sub={worst ? `Kickoff ${when(worst[0])} · per-hour cap (CAREFUL_HOUR_MAX) ${usd(usage.hour_max)} per kickoff hour.` : "Nothing at risk in any kickoff hour."} />
      {hours.length > 0 && (
        <ul data-testid="careful-hours" className="mt-1 flex flex-wrap gap-x-4 gap-y-0.5 text-[11.5px]">
          {hours.map(([h, v]) => (
            <li key={h} className="flex gap-1.5 whitespace-nowrap" title={`${usd(v)} of ${usd(usage.hour_max)} at kickoff ${when(h)}`}>
              <span className="text-ink-low">{whenShort(h)}</span>
              <span className={`tc-num ${cap !== null && (numOf(v) ?? 0) >= cap * 0.8 ? "text-warn" : "text-ink-hi"}`}>
                {cap !== null && (numOf(v) ?? 0) >= cap * 0.8 ? "◆ " : ""}{usd(v)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** THE CAPS COUNT THE TRADER'S OWN TRADES (backend #245, 2026-10-12): the
 *  $50 cap holds `agent_at_risk` against `agent_limit`; `total_at_risk` /
 *  `total_limit` are the whole account, Son's manual trades included, and
 *  can read past 100% with nothing breached. The trader's own figure is
 *  shown only when the backend sent it and read it (`cap_basis` is not
 *  `account_fail_closed`); otherwise the old account-wide figures, said so. */
function atRisk(d: Obj): { own: boolean } {
  const own = numOf(d.agent_at_risk) !== null && numOf(d.agent_limit) !== null
    && d.cap_basis !== "account_fail_closed";
  return { own };
}

function AtRiskMeter({ d }: { d: Obj }) {
  const { own } = atRisk(d);
  if (!own) {
    return (
      <div data-testid="meter-risk" data-basis="account">
        <RiskBar label="At risk (account-wide)" cls="account" used={d.total_at_risk} limit={d.total_limit}
          gainAware={false}
          sub={d.cap_basis === "account_fail_closed"
            ? "The trader's own share could not be read, so the caps count the whole account (fail closed): every position and order, manual trades included."
            : "Worst-case exposure of the whole account, manual trades included (this backend sends no trader-only figure)."} />
      </div>
    );
  }
  return (
    <div data-testid="meter-risk" data-basis="agent">
      <RiskBar label="Trader at risk" cls="agent" used={d.agent_at_risk} limit={d.agent_limit}
        gainAware={false}
        sub="Worst-case exposure of the trader's own positions and orders, against its own cap. Manual trades are not counted here; a separate account-wide cash guard keeps the whole account, manual trades included, within its cash." />
      <div data-testid="meter-risk-account" className="tc-num mt-1 text-[11.5px] leading-snug text-ink-low">
        Account <span className="text-ink-mid">{usd(d.total_at_risk)}</span>
        {" · "}cash guard <span className="text-ink-mid">{usd(d.cash_limit)}</span>
      </div>
    </div>
  );
}

/** FIGURES FROM BEFORE AN OUTAGE (2026-12-21). The status route serves the
 *  newest tick that read the account, however old, so for the first minutes
 *  after a week off the cash and "today" are last week's. */
const ACCOUNT_OLD_MS = BOOK_OLD_MS;
function moneyAge(d: Obj, now: number): { old: boolean; lastDay: boolean } {
  const read = Date.parse(String(d.account_read_at ?? ""));
  const risk = Date.parse(String(d.risk_at ?? ""));
  const day = Date.parse(String(obj(d.trading_day)?.starts_at ?? ""));
  return { old: Number.isFinite(read) && now - read > ACCOUNT_OLD_MS,
    lastDay: Number.isFinite(risk) && Number.isFinite(day) && risk < day };
}

export function CapitalPanel({ d, now, srv, stale, statusAt }: { d: Obj; now: number; srv: number; stale: boolean; statusAt: number }) {
  const pnl = obj(d.pnl) ?? {};
  const daily = obj(d.daily_loss) ?? {};
  const dd = obj(d.drawdown) ?? {};
  const play = obj(d.in_play) ?? {};
  const dayUsed = numOf(daily.used);
  const { old, lastDay } = moneyAge(d, srv);
  const b = obj(d.daily_budget);
  const usage = obj(obj(obj(d.careful)?.tick)?.usage);
  const worstHour = usage ? Math.max(0, ...Object.values(obj(usage.hour) ?? {}).map((v) => numOf(v) ?? 0)) : null;
  const summary = sum(
    plain(`equity ${usd(d.marked_equity)}`),
    old ? warn(`account read ${agoIso(d.account_read_at, srv)} ago`, "account old") : null,
    plain(`${lastDay ? "last measured day" : "today"} ${dayUsed === null ? DASH : usd(-dayUsed, true)}`),
    atRisk(d).own ? barItem("trader at risk", d.agent_at_risk, d.agent_limit)
      : barItem("at risk (account-wide)", d.total_at_risk, d.total_limit),
    !b || b.used === undefined ? null
      : b.readable === false ? warn("budget unreadable")
        : numOf(b.remaining) !== null && numOf(b.remaining)! <= 0 ? warn(`budget spent`, "budget spent")
          : barItem("budget", b.used, b.limit),
    barItem("daily loss", daily.used, daily.limit),
    drawdownMissing(d) ? warn("drawdown not measured") : barItem("drawdown", dd.used, dd.limit),
    usage && worstHour !== null ? barItem("kickoff hour", worstHour, usage.hour_max) : null,
    stale ? warn(`status stale ${Math.round((now - statusAt) / 1000)} s`, "status stale") : null,
  );
  return (
    <Panel testid="ops-money" title="Capital & risk" cid="capital" summary={summary}
      meta={<span className={old ? "text-warn" : undefined}>{old ? "◆ " : ""}account {agoIso(d.account_read_at, srv) ? `${agoIso(d.account_read_at, srv)} ago` : DASH}{stale ? <span className="text-warn"> · ◆ status stale, {Math.round((now - statusAt) / 1000)} s old</span> : null}</span>}>
      {old && (
        <p data-testid="money-old" className="mb-3 text-[12px] leading-snug text-warn">
          ◆ Read {when(d.account_read_at)}. {lastDay ? "The day's loss and budget are that day's, not today's. " : ""}
          All of this updates when the trader next reads the account.
        </p>
      )}
      <div className="grid grid-cols-2 gap-x-6 gap-y-3 md:grid-cols-4">
        <Metric size="lg" label="Cash" cls="account" value={usd(d.balance)}
          sub={`Read ${when(d.account_read_at)}`} />
        <Metric size="lg" label="Equity" cls="account" value={usd(d.marked_equity)}
          sub={`Marked equity · bankroll cap ${usd(d.bankroll_cap)}`} />
        <Metric size="lg" label="Agent P&L" cls="agent" value={usd(pnl.agent_total, true)}
          tone={pnlTone(pnl.agent_total)} sub={<>Since start <span className={`tc-num ${pnlTone(pnl.agent_since_start)}`}>{usd(pnl.agent_since_start, true)}</span></>} />
        <Metric size="lg" label={lastDay ? "Last measured day" : "Today"} cls="agent" testid="cap-today"
          value={dayUsed === null ? DASH : usd(-dayUsed, true)} tone={dayUsed === null ? "text-ink-hi" : pnlTone(-dayUsed)}
          sub="The day's loss as the daily halt measures it (halt measure), signed as a result." />
      </div>
      <div className="mt-2.5 grid grid-cols-2 gap-x-6 gap-y-2.5 border-t border-tc-line pt-2.5 md:grid-cols-4">
        <Metric size="sm" label="Realized" cls="account" value={usd(pnl.realized_total, true)}
          sub="Realized on open markets — Kalshi's figure, manual trades included." />
        <Metric size="sm" label="In play" cls="agent" value={usd(play.cost)}
          sub={`At cost · ${count(play.positions)} positions · live ${usd(play.live_mark_total)}`} />
        <Metric size="sm" label="Open orders" value={`${count(d.open_agent_orders)} agent · ${count(d.open_other_orders)} manual`}
          sub={`${count(d.placed_today)} placed · ${count(d.fills_today)} fills today`} />
        <Metric size="sm" label="Risk read" value={when(d.risk_at ?? d.account_at, true)} sub="The tick that measured the limits." />
      </div>
      <div className="mt-3 grid gap-x-8 gap-y-3 border-t border-tc-line pt-2.5 md:grid-cols-2">
        <AtRiskMeter d={d} />
        <DailyBudget d={d} />
        <RiskBar testid="meter-daily" label="Daily loss" cls="agent" used={daily.used} limit={daily.limit}
          sub="The daily loss halt: halts trading for the day at the limit." />
        <RiskBar testid="meter-drawdown" label="Drawdown" cls="agent" used={dd.used} limit={dd.limit}
          flag={drawdownMissing(d) ? <span className="text-warn">◆ not measured: this is not zero</span> : undefined}
          sub="Halts until TRADING_REARM_TOKEN is set to a value never used before." />
        <KickoffHours d={d} />
      </div>
    </Panel>
  );
}

// ------------------------------------------------------------ attention

function AttentionList({ items, go, compact = false }: {
  items: AttentionItem[]; go: (v: string, p?: Record<string, string>) => void; compact?: boolean;
}) {
  if (items.length === 0) return null;
  return (
    <ul className="divide-y divide-tc-line">
      {items.map((a) => {
        const s = SEV[a.severity];
        const body = (
          <>
            <span className="mt-[5px]"><Dot state={s.dot} /></span>
            <span className="min-w-0 flex-1 overflow-hidden">
              <span className="flex items-baseline justify-between gap-2">
                <span className={`text-[12.5px] leading-snug ${a.severity === "info" ? "text-ink-hi" : s.cls} ${a.severity === "critical" ? "font-semibold" : ""}`}>
                  <span className="sr-only">{s.word}: </span>{a.title}
                </span>
                {a.count !== undefined && a.count !== null && (
                  <span className="tc-num shrink-0 text-[12.5px] text-ink-hi">{a.count.toLocaleString("en-US")}</span>
                )}
              </span>
              {!compact || a.detail ? (
                <span className="block truncate text-[11px] leading-snug text-ink-low"
                  title={`${a.subsystem}${a.detail ? ` · ${a.detail}` : ""}${a.at ? ` · ${when(a.at)}` : ""}`}>
                  {a.subsystem}{a.at ? ` · ${whenShort(a.at)}` : ""}{a.detail ? ` · ${a.detail}` : ""}
                </span>
              ) : null}
            </span>
            {a.link && <span aria-hidden className="mt-[2px] text-[11px] text-ink-faint">→</span>}
          </>
        );
        return (
          <li key={a.id} data-testid="attention-item" data-severity={a.severity} data-id={a.id}>
            {a.link ? (
              <a href={hrefOf(a.link.view, a.link.params)}
                onClick={(e) => { e.preventDefault(); go(a.link!.view, a.link!.params); }}
                className={`flex gap-2.5 rounded-md px-3 ${compact ? "py-1.5" : "py-2"} outline-none transition-colors hover:bg-tc-hover focus-visible:ring-2 focus-visible:ring-accent`}>
                {body}
              </a>
            ) : <div className={`flex gap-2.5 px-3 ${compact ? "py-1.5" : "py-2"}`}>{body}</div>}
          </li>
        );
      })}
    </ul>
  );
}

export function AttentionPanel({ items, go }: {
  items: AttentionItem[]; go: (v: string, p?: Record<string, string>) => void;
}) {
  const crit = items.filter((i) => i.severity === "critical").length;
  const warn = items.filter((i) => i.severity === "warning").length;
  const info = items.length - crit - warn;
  const ids = (sev: string) => items.filter((i) => i.severity === sev).map((i) => i.id).sort().join(",");
  const summary = items.length === 0 ? [plain("all clear")] : sum(
    crit ? bad(`${crit} critical`, `critical:${ids("critical")}`) : null,
    warn ? { t: `${warn} warning`, tone: "warn" as const, key: `warning:${ids("warning")}` } : null,
    plain(`${info} info`),
  );
  return (
    <Panel testid="ops-attention" id="attention" title="Attention" cid="attention" summary={summary}
      meta={<span className="tc-num">{crit ? <span className="text-neg">{crit} critical · </span> : null}{warn ? <span className="text-warn">{warn} warning · </span> : null}{info} info</span>}
      bodyClass="px-1 py-1">
      <div data-focus="attention" />
      {items.length === 0 ? (
        <p data-testid="attention-none" className="flex items-center gap-1.5 px-3 py-2.5 text-[12.5px] text-ink-low">
          All clear
          <Info label="what was checked">
            Checked: kill, halt, trading switch, ticks, feed, cool-downs, catalogue, settlement and fill reads,
            hand-over, careful data errors, and every read this console makes.
          </Info>
        </p>
      ) : (
        <div className="tc-scroll max-h-[560px] overflow-y-auto">
          {crit + warn === 0 && (
            <p className="px-3 pb-0.5 pt-2 text-[11px] font-medium uppercase tracking-[0.08em] text-ink-low">Routine</p>
          )}
          <AttentionList items={items.filter((i) => i.severity !== "info")} go={go} />
          {info > 0 && (crit + warn > 0 ? (
            <div className="border-t border-tc-line px-3 pb-2">
              <Disclosure testid="attention-routine" summary={`Routine (${info})`}>
                <AttentionList items={items.filter((i) => i.severity === "info")} go={go} compact />
              </Disclosure>
            </div>
          ) : <AttentionList items={items} go={go} compact />)}
        </div>
      )}
    </Panel>
  );
}

// --------------------------------------------------------- newest tick

function Funnel({ steps }: { steps: { label: string; n: number | null; title?: string }[] }) {
  return (
    <ol className="flex flex-wrap items-stretch gap-y-2">
      {steps.map((s, i) => (
        <li key={s.label} className="flex items-center" title={s.title}>
          <div className="min-w-[78px] pr-3">
            <div className="tc-num text-[16px] font-medium text-ink-hi">{s.n === null ? DASH : s.n.toLocaleString("en-US")}</div>
            <div className="text-[10.5px] uppercase tracking-[0.08em] text-ink-low">{s.label}</div>
          </div>
          {i < steps.length - 1 && <span aria-hidden className="pr-3 text-ink-faint">›</span>}
        </li>
      ))}
    </ol>
  );
}

export function LatestTick({ d, reads, now, srv, go }: {
  d: Obj; reads: SectionReads; now: number; srv: number; go: (v: string, p?: Record<string, string>) => void;
}) {
  const c = reads.candidates.last?.data ?? null;
  const t = tickSummary(d, c);
  const u = obj(d.universe);
  const ct = obj(obj(d.careful)?.tick);
  const r = reads.candidates.read;
  const de = num(ct?.data_errors) ?? 0;
  const summary = sum(
    plain(t.at ? `${agoIso(t.at, srv)} ago` : "no tick on record"),
    c ? plain(`${t.placed} placed`) : null,
    t.considered !== null ? plain(`${t.considered.toLocaleString("en-US")} considered`) : null,
    ...badgeItems(t.byBadge),
    r.kind === "error" || r.kind === "refused" ? warn("candidates read failed") : null,
    de > 0 ? warn(`${de} data errors`, "data errors") : null,
    d.paper_only === true ? warn("paper only") : null,
  );
  return (
    <Panel testid="ops-tick" title="Newest tick" cid="tick" summary={summary}
      meta={<span className="tc-num">{t.at ? <>{clockTime(t.at)} · {agoIso(t.at, srv)} ago</> : "no tick on record"}{t.elapsed_s !== null ? ` · ${t.elapsed_s.toFixed(1)} s` : ""}{t.outcome ? <> · <Tech>{t.outcome}</Tech></> : null}</span>}
      actions={<a href={hrefOf("trading")} onClick={(e) => { e.preventDefault(); go("trading"); }}
        className="text-[12px] text-ink-mid outline-none hover:text-ink-hi focus-visible:ring-2 focus-visible:ring-accent">Candidates →</a>}>
      <div className="space-y-3">
        <div>
          <SubHead info="The catalogue, as the tick read it.">Coverage</SubHead>
          {u ? (
            <Funnel steps={[
              { label: "known", n: num(u.known) }, { label: "in scope", n: num(u.in_scope) },
              { label: "priced", n: num(u.priced) }, { label: "eligible", n: num(u.eligible) }]} />
          ) : <InfoNote>no coverage block on record</InfoNote>}
        </div>
        <div>
          <SubHead right={c ? <Freshness at={reads.candidates.last!.at} now={now} cadenceMs={reads.candidates.cadenceMs} /> : undefined}>Decisions</SubHead>
          {r.kind === "unavailable" ? <InfoNote>Candidates not on this backend</InfoNote>
            : r.kind === "error" || r.kind === "refused" ? <InfoNote tone="warn">◆ candidates read failed</InfoNote>
              : !c ? <InfoNote>reading…</InfoNote> : (
                <>
                  <Funnel steps={[
                    { label: "considered", n: t.considered, title: "markets the tick considered" },
                    { label: "decided", n: c.decided, title: "markets a strategy decided on" },
                    { label: "in snapshot", n: t.shown, title: "rows in the bounded snapshot" },
                    { label: "placed", n: t.placed }]} />
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    {Object.entries(t.byBadge).sort((a, b) => b[1] - a[1]).map(([k, n]) => (
                      <button key={k} type="button" onClick={() => go("trading", { decision: k })}
                        className="flex items-center gap-1.5 rounded-md px-1 py-0.5 outline-none hover:bg-tc-hover focus-visible:ring-2 focus-visible:ring-accent">
                        <DecisionBadge testid="tick-badge" badge={BADGES[k] ?? BADGES.unknown} />
                        <span className="tc-num text-[12px] text-ink-hi">{n}</span>
                      </button>
                    ))}
                  </div>
                  {t.zero && <p data-testid="tick-zero" className="mt-2 text-[12.5px] leading-snug text-ink-mid">{t.zero}</p>}
                </>
              )}
        </div>
        {ct && (
          <div>
            <SubHead info="The careful strategy's gate on the newest tick.">Careful gate</SubHead>
            <Funnel steps={[
              { label: "candidates", n: num(ct.candidates) }, { label: "qualifying", n: num(ct.qualifying) },
              { label: "funded", n: num(ct.funded) }, { label: "paper rows", n: num(ct.paper_rows) }]} />
            <p className="mt-1 flex items-center gap-1.5 text-[11.5px] text-ink-low">
              <span>swaps {count(ct.swaps)} · data errors{" "}
              <span className={(num(ct.data_errors) ?? 0) > 0 ? "text-warn" : "text-ink-hi"}>{(num(ct.data_errors) ?? 0) > 0 ? "◆ " : ""}{count(ct.data_errors)}</span>
              {d.paper_only === true ? <span className="text-warn"> · PAPER ONLY</span> : ""}</span>
              <Info label="data errors">
                Edges above the ceiling: probable data errors, never bet.
                {d.paper_only === true ? " Paper only: nothing real is sent." : ""}
              </Info>
            </p>
          </div>
        )}
      </div>
    </Panel>
  );
}

// ------------------------------------------------------------ the book

export function BookSnapshot({ reads, now, go }: {
  reads: SectionReads; now: number; go: (v: string, p?: Record<string, string>) => void;
}) {
  const src = reads.book;
  const book = src.last?.data ?? null;
  const live = book ? liveTotals(book.positions.map((p) => p.live)) : null;
  const agentOrders = book ? book.orders.filter((o) => o.owner === "trader").length : 0;
  const summary = book && accountUnread(book) ? sum(warn(ACCOUNT_UNREAD, "account not read")) : book ? sum(
    plain(`${count(book.totals.positions)} positions`),
    plain(`${count(book.totals.orders)} orders`),
    live && live.value !== null ? plain(`live ${bookDollars(live.value)}`) : null,
    live ? plain(bookPl(live.unrealised)) : null,
    freshItem(src.last!.at, now, src.cadenceMs, src.read.kind === "error", ago),
  ) : sum(readItem("book", src.read) ?? plain("reading…"));
  return (
    <Panel testid="ops-book-snapshot" title="Open positions & orders" cid="book" summary={summary}
      meta={book ? <Freshness at={src.last!.at} now={now} cadenceMs={src.cadenceMs} failed={src.read.kind === "error"} /> : undefined}
      actions={<a href={hrefOf("portfolio")} onClick={(e) => { e.preventDefault(); go("portfolio"); }}
        className="text-[12px] text-ink-mid outline-none hover:text-ink-hi focus-visible:ring-2 focus-visible:ring-accent">Portfolio →</a>}>
      {src.read.kind === "unavailable" ? <InfoNote>Book not on this backend</InfoNote>
        : src.read.kind === "error" && !book ? <ErrorNote tone="warn">Could not read account positions (HTTP {src.read.status}) — {src.read.detail}</ErrorNote>
          : src.read.kind === "refused" ? <ErrorNote>token rejected — the backend refused the book read</ErrorNote>
            : !book ? <InfoNote>reading the book…</InfoNote> : accountUnread(book) ? <AccountRead book={book} ms={0} /> : (
              <>
                <AccountRead book={book} ms={serverNow(book.generated_at, src.last!.at, now)} />
                <div className="grid grid-cols-2 gap-x-6 gap-y-3 md:grid-cols-4">
                  <Metric size="md" label="Positions" value={count(book.totals.positions)}
                    sub={`Agent manages ${count(book.totals.managed)} · manual ${count(book.totals.manual)} contracts`} />
                  <Metric size="md" label="Resting orders" value={count(book.totals.orders)}
                    sub={`${agentOrders} agent · ${book.orders.length - agentOrders} manual`} />
                  <Metric size="md" label="Live value" value={live?.value === null || !live ? DASH : bookDollars(live.value)}
                    sub={live ? `${live.marked} of ${book.positions.length} with a live mark` : undefined} />
                  <Metric size="md" label="Unrealised" value={live ? bookPl(live.unrealised) : DASH}
                    tone={live ? plTone(live.unrealised).replace("text-ink-mid", "text-ink-hi") : "text-ink-hi"}
                    sub="Display only — the halts count in-play at cost." />
                </div>
                {book.positions.length === 0 ? (
                  <div className="mt-2.5"><EmptyNote>No open positions{book.totals.notListedPositions > 0 ? " on tracked markets" : ""}</EmptyNote></div>
                ) : (
                  <div className="tc-scroll mt-2.5 overflow-x-auto">
                    <table className="w-full min-w-[520px] border-collapse text-[12.5px]">
                      <thead>
                        <tr className="text-left">
                          {["market", "side", "owner", "live value", "unrealised"].map((h, i) => (
                            <th key={h} scope="col" className={`whitespace-nowrap border-b border-tc-line px-2 py-1 text-[10.5px] font-medium uppercase tracking-[0.08em] text-ink-low first:pl-0 ${i >= 3 ? "text-right" : ""}`}>{h}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {book.positions.slice(0, 6).map((p) => (
                          <tr key={`${p.ticker}|${p.side}`} data-testid="ov-position">
                            <td className="max-w-[300px] border-b border-tc-line py-1 pr-2">
                              <span className="block truncate text-ink-hi" title={`${p.title} · ${p.competition ? compLabel(p.competition) : "competition not stated"}`}>{p.title}</span>
                              {p.in_play && <span className="block text-[11px] text-live">in play</span>}
                            </td>
                            <td className="border-b border-tc-line px-2 py-1 font-medium uppercase text-ink-hi">{p.side}</td>
                            <td className="border-b border-tc-line px-2 py-1">
                              <span className="flex flex-nowrap gap-1">
                                {p.own > 0 && <OwnerChip tone="trader" n={p.own} />}
                                {p.handed_over > 0 && <OwnerChip tone="handed" n={p.handed_over} />}
                                {p.manual > 0 && <OwnerChip tone="yours" n={p.manual} />}
                                <NotSent p={p} />
                              </span>
                            </td>
                            <td className="tc-num whitespace-nowrap border-b border-tc-line px-2 py-1 text-right text-ink-hi">{bookDollars(p.live.live_value_dollars)}</td>
                            <td className={`tc-num whitespace-nowrap border-b border-tc-line py-1 pl-2 text-right ${plTone(p.live.unrealised_pl_dollars)}`}>{bookPl(p.live.unrealised_pl_dollars)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {book.positions.length > 6 && (
                      <p className="mt-1 text-[11.5px] text-ink-low">+{book.positions.length - 6} more</p>
                    )}
                  </div>
                )}
                {book.pending && book.pending.filter((q) => q.status === "queued").length > 0 && (
                  <p className="mt-1.5 flex items-center gap-1.5 text-[12px] text-ink-mid">
                    {book.pending.filter((q) => q.status === "queued").length} hand-over(s) queued
                    <Info label="queued hand-overs">They hand over at the next live price.</Info>
                  </p>
                )}
              </>
            )}
    </Panel>
  );
}

// ------------------------------------------------------- performance

export function PerformanceSnapshot({ reads, now, go, limit }: {
  reads: SectionReads; now: number; go: (v: string, p?: Record<string, string>) => void; limit: number | null;
}) {
  const src = reads.ledger;
  const l = src.last?.data ?? null;
  const t = l?.summary?.totals ?? null;
  const days = (l?.summary?.by_day ?? []).slice().sort((a, b) => a.key.localeCompare(b.key)).slice(-21);
  const filtered = Object.values(src.filters).some((v) => v !== "");
  const wlu = t ? `${t.won ?? "?"}–${t.lost ?? "?"}–${t.unsettled ?? "?"}` : DASH;
  const summary = t ? sum(
    plain(`settled ${usd(t.settled_pnl_dollars, true)}`),
    plain(wlu),
    plain(`fees ${usd(t.fees_dollars)}`),
    filtered ? warn("filtered") : null,
    src.read.kind === "error" ? warn("ledger read failed") : null,
  ) : sum(readItem("ledger", src.read) ?? plain(l ? "summary not sent" : "reading…"));
  return (
    <Panel testid="ops-perf-snapshot" title="Performance" cid="performance" summary={summary}
      info="The trader's own orders and handed-over contracts only. A small sample: no figure here is evidence of an edge."
      meta={<>{l ? <Freshness at={src.last!.at} now={now} cadenceMs={src.cadenceMs} /> : null}{filtered ? <span className="text-warn"> · ◆ filtered</span> : null}</>}
      actions={<a href={hrefOf("performance")} onClick={(e) => { e.preventDefault(); go("performance"); }}
        className="text-[12px] text-ink-mid outline-none hover:text-ink-hi focus-visible:ring-2 focus-visible:ring-accent">Performance →</a>}>
      {src.read.kind === "unavailable" ? <InfoNote>Ledger not on this backend</InfoNote>
        : !l ? (src.read.kind === "error" ? <ErrorNote tone="warn">Could not read the ledger (HTTP {src.read.status}) — {src.read.detail}</ErrorNote>
          : <InfoNote>reading the ledger…</InfoNote>)
          : !t ? <InfoNote>the ledger summary was not sent</InfoNote> : (
            <div className="grid gap-x-8 gap-y-4 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
              <div className="grid grid-cols-3 gap-x-4 gap-y-3 self-start">
                <Metric size="md" label="Settled P&L" cls="agent" value={usd(t.settled_pnl_dollars, true)} tone={pnlTone(t.settled_pnl_dollars)}
                  sub={`Over ${t.won !== null && t.lost !== null ? t.won + t.lost : "?"} settled`} />
                <Metric size="md" label="W–L–U" value={wlu} sub="Won · lost · unsettled" />
                <Metric size="md" label="Fees" value={usd(t.fees_dollars)} sub={`Filled cost ${usd(t.cost_dollars)}`} />
                <Metric size="sm" label="Orders" value={count(t.orders)} sub={`${count(t.filled)} filled · ${count(t.not_filled)} not`} />
                <Metric size="sm" label="Open cost" value={usd(t.open_cost_dollars)} sub="Filled, unsettled" />
                <Metric size="sm" label="Rows" value={count(t.rows)} sub="Orders and hand-overs" />
              </div>
              <div>
                {days.length ? <DailyPnlChart days={days} limit={l.summary?.daily_loss_limit_dollars ?? limit} height={120} />
                  : <InfoNote>no day in this window</InfoNote>}
              </div>
            </div>
          )}
    </Panel>
  );
}

// -------------------------------------------------------------- view

export function Overview({ d, now, srv, unread, token, reads, attention, bumpStatus, go, statusStale, statusAt, safety, emergency, onKillLift }: {
  d: Obj; now: number; srv: number; unread: boolean; token: string; reads: SectionReads; attention: AttentionItem[];
  bumpStatus: () => void; go: (v: string, p?: Record<string, string>) => void;
  statusStale: boolean; statusAt: number;
  /** why Safety & control is unfolded — empty while everything is normal */
  safety: string[];
  emergency: EmergencyMemory; onKillLift: (o: Outcome) => void;
}) {
  const limit = numOf(obj(d.daily_loss)?.limit);
  return (
    <div className="grid grid-cols-12 gap-3">
      {safety.length > 0 && (
        <div className="col-span-12"><SafetyPanel d={d} srv={srv} unread={unread} token={token} bumpStatus={bumpStatus} triggers={safety} emergency={emergency} onKillLift={onKillLift} /></div>
      )}
      <div className="col-span-12 xl:col-span-8"><CapitalPanel d={d} now={now} srv={srv} stale={statusStale} statusAt={statusAt} /></div>
      <div className="col-span-12 xl:col-span-4"><AttentionPanel items={attention} go={go} /></div>
      <div className="col-span-12 xl:col-span-5"><LatestTick d={d} reads={reads} now={now} srv={srv} go={go} /></div>
      <div className="col-span-12 xl:col-span-7"><BookSnapshot reads={reads} now={now} go={go} /></div>
      <div className="col-span-12"><PerformanceSnapshot reads={reads} now={now} go={go} limit={limit} /></div>
    </div>
  );
}
