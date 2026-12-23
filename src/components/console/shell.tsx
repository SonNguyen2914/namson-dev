// THE CONSOLE'S SHELL (redesign, 2026-10-07): the operator status rail —
// the three-second answer — and the view navigation, both persistent
// above every view.
//
// THE RAIL IS CALM WHEN NORMAL. A normal state is a grey dot and ink text;
// only an abnormal one takes amber or red, and always with a word and a
// distinct dot shape (degraded ◆, broken ■, off ○). Each item is a link to
// where it is looked into.
import { type ReactNode, useEffect, useRef } from "react";
import {
  type AttentionItem, KILL_OFF_WORDS, KILL_REREAD_WORDS, KILL_UNREAD_WORDS, KILL_WAIT_WORDS, holdInForce, killObeyed, killRereads, killUnread, pendingStop, pendingWords, stopIds,
} from "../../lib/consoleModel";
import { isObj, num, str } from "../../lib/tradingConsole";
import { Dot, StatusPill, type State, agoIso, whenShort } from "./primitives";
import { operatorHalt } from "./Emergency";
import { VIEWS, type ViewKey, hrefOf } from "./route";

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj | null => (isObj(v) ? v : null);

export interface RailItem {
  key: string; label: string; value: string; state: State; title: string; href?: string;
}

/** The rail's items, from the status read alone. `now` is the backend's
 *  clock (lib/consoleTime.ts serverNow). `unread`: the last good read is over
 *  45 s old — then no pill says what it said as if it were so now. */
export function railItems(d: Obj, now: number, unread = false): RailItem[] {
  const halt = obj(d.halt);
  const ip = obj(d.in_play_trading);
  const learning = obj(d.learning);
  const last = obj(d.last_tick);
  const killed = d.kill === true;
  const halted = halt?.active === true;
  const items: RailItem[] = [];
  // TRADING: what stops it first
  const oh = operatorHalt(d, now);
  // set here and not saved yet: the first pill says so itself, because on a
  // phone it is the one that is read
  const killWaits = pendingWords(d, "kill"), haltWaits = pendingWords(d, "halt");
  const unsaved = (kind: "kill" | "halt") => (pendingStop(d, kind)?.outlasted === false ? " · not saved" : "");
  // more than one of a kind: a shorter new one would change nothing else here
  const times = (kind: "kill" | "halt") => { const n = stopIds(d, kind)?.length ?? 0; return n > 1 ? ` ×${n}` : ""; };
  const hm = (iso: string | null) => (iso ? ` · until ${whenShort(iso, now)}` : "");
  // switched on, and the newest tick did not get as far as trading
  const hold = holdInForce(d, now);
  let trading: [string, State, string];
  const killNotRead = killUnread(d);
  const rereads = killRereads(d, now);
  // THE LAST GOOD READ IS OLD, FIRST (2026-12-22): a kill or a halt it named
  // may have ended since, exactly as "live" may have
  if (unread) {
    const said = killNotRead ? "the kill switch could not be read" : killed || rereads ? "a kill was set"
      : oh.active ? "an operator halt held" : halted ? "a loss halt held" : null;
    trading = ["NOT CONFIRMED", "warn", "The status has not been read for over 45 seconds, so this page cannot say whether it is trading."
      + (said ? ` The last read said ${said}.` : "")];
  } else if (killNotRead) trading = ["STOPPED", "bad", `The kill switch could not be read. ${KILL_UNREAD_WORDS}`];
  else if (killed && unsaved("kill")) trading = [killObeyed(d) ? "KILLED, NOT SAVED" : "KILL SET, NOT SAVED", "bad",
    `${killWaits} ${killObeyed(d) ? "A kill is in force: nothing is placed." : d.enabled === false ? KILL_OFF_WORDS : KILL_WAIT_WORDS}`];
  else if (killed) trading = killObeyed(d) ? ["KILLED", "bad", "A kill is in force: nothing is placed."]
    : d.enabled === false ? ["KILL SET, TRADING OFF", "bad", KILL_OFF_WORDS]
      : ["KILL SET, WAITING", "bad", KILL_WAIT_WORDS];
  else if (rereads) trading = ["KILL SET, BEING READ", "bad", KILL_REREAD_WORDS];
  else if (oh.active) trading = [unsaved("halt") ? "HALTED, NOT SAVED" : "HALTED", "bad", haltWaits ? `An operator halt holds: no new buys; positions held. ${haltWaits}`
    : "An operator halt holds: no new buys; positions held, protective sells continue."];
  else if (halted) trading = ["HALTED", "bad", `A loss halt holds (${str(halt?.reason) ?? "reason not sent"}).`];
  else if (d.enabled === false) trading = ["DISABLED", "warn", "TRADING_ENABLED is not true: the cancel-first pass only."];
  else if (d.paper_only === true) trading = ["PAPER ONLY", "warn", "TRADING_PAPER_ONLY: it runs and learns and sends no real order."];
  else if (hold) trading = [hold.value, hold.severity === "critical" ? "bad" : "warn", `${hold.title}. ${hold.detail}`];
  else if (d.enabled === true) trading = ["LIVE", "info", "Real orders may be placed inside the caps."];
  else trading = ["NOT STATED", "warn", "The status route did not say whether trading is enabled."];
  items.push({ key: "trading", label: "Trading", value: trading[0], state: trading[1], title: trading[2],
    href: hrefOf("overview", { focus: "safety" }) });
  // AGENT: is it ticking
  const lastAt = str(last?.at);
  // under an old read, as of that read: its age since is this page's, not the trader's
  const gen = Date.parse(String(d.generated_at ?? ""));
  const age = lastAt ? (unread && Number.isFinite(gen) ? gen : now) - Date.parse(lastAt) : NaN;
  items.push(!last ? { key: "agent", label: "Agent", value: "NO TICK", state: "bad",
    title: "No tick on record.", href: hrefOf("system") }
    : !Number.isFinite(age) ? { key: "agent", label: "Agent", value: "CLOCK NOT SENT", state: "warn",
      title: "The newest tick has no readable time.", href: hrefOf("system") }
      : { key: "agent", label: "Agent", value: age > 120_000 ? "NOT TICKING" : "RUNNING",
        state: age > 120_000 ? "warn" : "info",
        title: "From the newest tick's clock: it ticks at least once a minute; past 2 minutes this says not ticking.",
        href: hrefOf("system") });
  items.push({ key: "env", label: "Env", value: (str(d.env) ?? "not stated").toUpperCase(),
    state: str(d.env) ? "info" : "warn", title: "TRADING_ENV on the backend service" });
  // FEED (in play)
  // AN OLD READ IS NOT HEALTH: until a tick reads the feed again, last
  // week's "healthy" and "active" are not said (2026-12-21)
  const ipAt = Date.parse(String(ip?.at ?? ""));
  const ipOld = Number.isFinite(ipAt) && now - ipAt > 5 * 60_000;
  const fh = ipOld ? undefined : ip?.feed_healthy;
  items.push({ key: "feed", label: "Feed", value: ipOld ? "NOT READ YET" : fh === true ? "HEALTHY" : fh === false ? "UNHEALTHY" : "—",
    state: fh === false ? (ip?.enabled === true ? "warn" : "off") : fh === true ? "info" : "off",
    title: ipOld ? `The newest tick that read the live Kalshi price feed was ${agoIso(ip?.at, now)} ago.`
      : "The live Kalshi price feed, as the newest in-play tick read it", href: hrefOf("trading", { tab: "inplay" }) });
  items.push({ key: "inplay", label: "In-play",
    value: ip?.enabled === true ? (ipOld ? "ENABLED" : ip.active === true ? "ACTIVE" : "ENABLED · IDLE") : ip?.enabled === false ? "OFF" : "—",
    state: ip?.enabled === true ? "info" : "off",
    title: "TRADING_INPLAY_ENABLED, and whether the newest in-play tick was active", href: hrefOf("trading", { tab: "inplay" }) });
  items.push({ key: "learning", label: "Learning",
    value: !learning ? "not on this backend" : typeof learning.error === "string" ? "READ FAILED"
      : learning.enabled === true ? "ON" : learning.enabled === false ? "OFF" : "—",
    state: learning && typeof learning.error === "string" ? "warn" : learning?.enabled === true ? "info" : "off",
    title: "TRADING_LEARNING_ENABLED — the learner's arms (experimental)", href: hrefOf("model") });
  items.push({ key: "tick", label: "Last tick", value: lastAt ? `${agoIso(lastAt, now)} ago` : "—",
    state: !lastAt ? "warn" : age > 120_000 ? "warn" : "info",
    title: lastAt ? `${lastAt}${num(last?.elapsed_s) !== null ? ` · took ${num(last?.elapsed_s)!.toFixed(1)} s` : ""} · outcome ${str(last?.outcome) ?? "not sent"}` : "no tick",
    href: hrefOf("system") });
  const killUntil = typeof d.kill_until === "string" && d.kill_until !== "" ? d.kill_until : null;
  items.push({ key: "kill", label: "Kill", value: killNotRead ? "NOT READ" : killed ? `ACTIVE${times("kill")}${hm(killUntil)}${unsaved("kill")}` : rereads ? `SET, BEING READ${times("kill")}${hm(killUntil)}` : d.kill === false ? "OFF" : "—",
    state: killed || rereads ? "bad" : d.kill === false ? "info" : "warn",
    title: killNotRead ? KILL_UNREAD_WORDS : rereads ? KILL_REREAD_WORDS : killed ? `A kill is in force (TRADING_KILL or an operator kill — the status route does not say which).${killWaits ? ` ${killWaits}` : ""}` : "No kill in force.",
    href: hrefOf("overview", { focus: "safety" }) });
  items.push({ key: "halt", label: "Halt",
    value: halted ? (str(halt?.reason) ?? "ACTIVE").replace(/_/g, " ").toUpperCase()
      : oh.active ? `ACTIVE${times("halt")}${hm(oh.until)}${unsaved("halt")}` : halt?.active === false ? "NONE" : "—",
    state: halted || oh.active ? "bad" : halt?.active === false ? "info" : "warn",
    title: halted ? `${str(halt?.rearm) ?? ""}${haltWaits ? ` An operator halt holds too. ${haltWaits}` : ""}`
      : oh.active ? haltWaits ? `An operator halt holds: no new buys, positions held. ${haltWaits}` : "An operator halt holds: no new buys, resting buys cancelled, positions held, protective sells continue."
      : "No loss halt or operator halt holds.", href: hrefOf("overview", { focus: "safety" }) });
  return !unread ? items : items.map((it) => it.key === "trading" ? it
    : { ...it, value: `${it.value} (old)`, state: it.state === "bad" ? "warn" : it.state,
      title: `From a status read over 45 seconds old. ${it.title}` });
}

/** THE RAIL'S CONTROLS MENU (quiet pass): while Safety & control is folded
 *  into the rail, its lift control and its how-to-stop words live here — a
 *  small disclosure, apart from the filters and the nav. Always drawn, the
 *  open Safety panel or not: on a phone that panel's buttons are a scroll
 *  away. The two copies share one memory (./Emergency.tsx). */
function ControlsMenu({ children, startOpen }: { children: ReactNode; startOpen: boolean }) {
  const ref = useRef<HTMLDetailsElement | null>(null);
  // open on arrival only: the operator closes it like any other time
  const first = useRef(startOpen);
  useEffect(() => { if (first.current && ref.current) ref.current.open = true; }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && ref.current?.open) ref.current.open = false; };
    const onDown = (e: MouseEvent) => {
      if (ref.current?.open && !ref.current.contains(e.target as Node)) ref.current.open = false;
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("mousedown", onDown);
    return () => { window.removeEventListener("keydown", onKey); window.removeEventListener("mousedown", onDown); };
  }, []);
  return (
    <details ref={ref} data-testid="rail-controls" className="relative shrink-0">
      <summary className="flex cursor-pointer list-none items-center gap-1 whitespace-nowrap rounded-md border border-tc-line-strong px-2 py-1 text-[11.5px] text-ink-mid outline-none hover:bg-tc-hover hover:text-ink-hi focus-visible:ring-2 focus-visible:ring-accent [&::-webkit-details-marker]:hidden">
        Controls <span aria-hidden className="text-[9px] text-ink-faint">▾</span>
      </summary>
      <div className="absolute right-0 top-full z-50 mt-1 max-h-[calc(100dvh-160px)] w-[min(380px,calc(100vw-32px))] space-y-2.5 overflow-y-auto overscroll-contain rounded-lg border border-tc-line-strong bg-tc-panel p-3 shadow-2xl">
        {children}
      </div>
    </details>
  );
}

export function OperatorStatusBar({ d, now, unread = false, attention, freshness, controls, controlsOpen = false, alerts = [], onAck }: {
  d: Obj; now: number; /** the last good status read is over 45 s old */ unread?: boolean; attention: AttentionItem[]; freshness: ReactNode;
  /** the safety controls, in the menu at the rail's end */
  controls?: ReactNode;
  /** a stop was pressed before the console could open: its answer is there */
  controlsOpen?: boolean;
  /** answers to KILL, HALT or a lift that need him: on every view, whatever
   *  menu or panel they were pressed in has closed since */
  alerts?: string[]; onAck?: () => void;
}) {
  const items = railItems(d, now, unread);
  const crit = attention.filter((a) => a.severity === "critical").length;
  const warn = attention.filter((a) => a.severity === "warning").length;
  return (
    <div data-testid="ops-strip" className="border-b border-tc-line bg-tc-app/95">
      {/* below lg the freshness takes a line of its own (2026-12-22): on a
          phone nothing else says how old these pills are */}
      <div className="mx-auto flex max-w-[1760px] flex-wrap items-center gap-x-3 px-4 py-1.5 sm:px-6 lg:flex-nowrap">
        <div className="tc-scroll tap-floor-room flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto" role="list" aria-label="operator status">
          {items.map((it) => (
            <span role="listitem" key={it.key}>
              <StatusPill testid={`rail-${it.key}`} state={it.state} label={it.label} value={it.value}
                title={it.title} href={it.href} />
            </span>
          ))}
        </div>
        {controls && <ControlsMenu startOpen={controlsOpen}>{controls}</ControlsMenu>}
        <div className="flex shrink-0 basis-full items-center gap-2 lg:basis-auto">
          <a href={hrefOf("overview", { focus: "attention" })} data-testid="rail-attention"
            className={`hidden items-center gap-1.5 whitespace-nowrap rounded-md px-2 py-1 text-[12px] outline-none lg:flex hover:bg-tc-hover focus-visible:ring-2 focus-visible:ring-accent ${
              crit ? "text-neg" : warn ? "text-warn" : "text-ink-low"}`}>
            <Dot state={crit ? "bad" : warn ? "warn" : "info"} />
            {crit + warn === 0 ? "all clear" : `${crit + warn} attention`}
          </a>
          {freshness}
        </div>
      </div>
      {alerts.length > 0 && (
        <div data-testid="rail-stop-alert" className="mx-auto flex max-w-[1760px] items-center gap-3 border-t border-warn/40 px-4 py-1 sm:px-6">
          <div className="min-w-0 flex-1 space-y-1 text-[12.5px] leading-snug text-warn">
            {alerts.map((t) => <p key={t}>◆ {t}</p>)}
          </div>
          <button type="button" data-testid="rail-stop-alert-ok" onClick={onAck} aria-label="I have read this: hide it here"
            className="min-h-11 min-w-11 shrink-0 touch-manipulation rounded-md border border-tc-line-strong px-2.5 text-[12.5px] text-ink-mid outline-none hover:bg-tc-hover focus-visible:ring-2 focus-visible:ring-accent">
            OK
          </button>
        </div>
      )}
      <span className="sr-only">experimental, unproven · {str(d.label) ?? ""} · strategy {str(d.strategy) ?? "not stated"}</span>
    </div>
  );
}

export function ViewNav({ view, counts }: { view: ViewKey; counts: Partial<Record<ViewKey, ReactNode>> }) {
  return (
    <nav aria-label="console views" className="tc-scroll tap-floor-room -mb-px flex min-w-0 items-end gap-1 overflow-x-auto">
      {VIEWS.map((v) => {
        const on = v.key === view;
        return (
          <a key={v.key} href={hrefOf(v.key)} data-testid={`nav-${v.key}`} aria-current={on ? "page" : undefined}
            className={`relative flex items-center gap-1.5 whitespace-nowrap px-3 pb-2.5 pt-2 text-[13px] outline-none transition-colors focus-visible:ring-2 focus-visible:ring-accent ${
              on ? "font-semibold text-ink-hi" : "text-ink-mid hover:text-ink-hi"}`}>
            {v.label}
            {counts[v.key] !== undefined && counts[v.key] !== null && (
              <span className="tc-num text-[11px] font-normal text-ink-low">{counts[v.key]}</span>
            )}
            <span aria-hidden className={`absolute inset-x-2 bottom-0 h-[2px] rounded-full ${on ? "bg-accent" : "bg-transparent"}`} />
          </a>
        );
      })}
    </nav>
  );
}
