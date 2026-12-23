// THE CONSOLE APPLICATION (redesign, 2026-10-07): the shell above every
// view, and the ONE place that holds the console's UI state — the view,
// the candidates' filters, search and sort, the ledger's client filters,
// which inspector is open — so a refresh (a poll replacing data) never
// resets a filter, closes a drawer, collapses a row or moves the scroll.
//
// Mounted only once the status has answered (pages/ops/trading.tsx): the
// book, the candidates and the ledger are read from here
// (useSectionReads), never for a plane that refused or is not ready.
import { type ReactNode, useEffect, useMemo, useState } from "react";
import { STATUS_OLD_MS, attention, holdInForce, killRereads, type ReadState, safetyTriggers } from "../../lib/consoleModel";
import { serverNow } from "../../lib/consoleTime";
import { TradingKillLift } from "../TradingKillLift";
import { liveTotals } from "../../lib/tradingConsole";
import { accountUnread } from "../TradingBook";
import { Freshness, ago } from "./primitives";
import { CollapseAllControls, CollapseProvider } from "./collapse";
import { SortProvider, useTableSort } from "./sorting";
import { EmergencyControls, type EmergencyMemory, type Outcome } from "./Emergency";
import { OperatorStatusBar, ViewNav } from "./shell";
import { useHashRoute } from "./route";
import { type Read, unreadWords, useSectionReads } from "./useConsoleData";
import { Overview, StopHowTo } from "./Overview";
import { TradingView, type CandFilters, NO_CAND_FILTERS, candFiltersFrom, candParams } from "./TradingView";
import { PortfolioView } from "./PortfolioView";
import { TradesView, type LedgerClientFilters, NO_LEDGER_CLIENT } from "./TradesView";
import { PerformanceView } from "./PerformanceView";
import { ModelView } from "./ModelView";
import { SystemView } from "./SystemView";

type Obj = Record<string, unknown>;

const asReadState = (r: Read): ReadState => r.kind === "error"
  ? { kind: "error", status: r.status, detail: r.detail }
  : r.kind === "refused" || r.kind === "not_ready" ? { kind: r.kind, detail: r.detail }
    : { kind: r.kind };

type AppProps = Parameters<typeof ConsoleAppInner>[0];
/** the sort store sits above everything that sorts (./sorting.tsx) */
export function ConsoleApp(p: AppProps) {
  return <SortProvider><ConsoleAppInner {...p} /></SortProvider>;
}

function ConsoleAppInner({ d, statusAt, statusRead, statusStale, now, token, bumpStatus, tokenField, emergency, touched }: {
  d: Obj; statusAt: number; statusRead: Read; statusStale: boolean; now: number;
  token: string; bumpStatus: () => void; tokenField: ReactNode; emergency: EmergencyMemory;
  /** the page was touched within the last second */ touched: boolean;
}) {
  const reads = useSectionReads(token);
  const { route, go, replaceParams } = useHashRoute();
  const view = route.view;
  // THE STATUS IS READ AGAINST THE BACKEND'S OWN CLOCK (2026-12-22): `srv`
  // for the ages of what it carries and for how long KILL and HALT are sent,
  // `now` (this device's) for how long ago this page read something
  const srv = serverNow(d.generated_at, statusAt, now);
  const unread = now - statusAt > STATUS_OLD_MS;

  // A STOP PRESSED BEFORE THIS OPENED (pages/ops/trading.tsx): its answer is
  // in the Controls menu, which then starts open, not behind a calm pill
  const [stopSaid] = useState(() => emergency.said !== null || emergency.otherOpen !== null);

  // ---- UI state that outlives every refresh and every view switch
  // THE CANDIDATES' SORT rides in the hash (deep links) and is remembered
  // per viewer like every other table's (./sorting.tsx)
  const candSort = useTableSort("candidates");
  const [cand, setCand] = useState<CandFilters>(() => (candSort.sort
    ? { ...NO_CAND_FILTERS, sort: candSort.sort.key, dir: candSort.sort.dir } : NO_CAND_FILTERS));
  const setCandSort = candSort.set;
  useEffect(() => {
    setCandSort(cand.sort ? { key: cand.sort, dir: cand.dir } : null);
  }, [cand.sort, cand.dir, setCandSort]);
  const [candSel, setCandSel] = useState<string | null>(null);
  const [ledgerClient, setLedgerClient] = useState<LedgerClientFilters>(NO_LEDGER_CLIENT);
  const [ledgerOpen, setLedgerOpen] = useState<Set<number>>(() => new Set());
  const [posSel, setPosSel] = useState<string | null>(null);
  const [tradingTab, setTradingTab] = useState<"candidates" | "inplay">("candidates");

  // a link INTO a view (Attention, Why not placed, a deep link) carries its
  // filters in the hash query: read them when the route changes
  const routeKey = `${route.view}?${new URLSearchParams(route.params).toString()}`;
  const [seenRoute, setSeenRoute] = useState("");
  if (routeKey !== seenRoute) {
    // adjusting state to a new route, during render (no effect cascade)
    setSeenRoute(routeKey);
    if (route.view === "trading") {
      // a link that names no sort keeps the one in force
      if (Object.keys(route.params).some((k) => k !== "tab")) {
        setCand((cur) => {
          const f = candFiltersFrom(route.params);
          return route.params.sort ? f : { ...f, sort: cur.sort, dir: cur.dir };
        });
      }
      setTradingTab(route.params.tab === "inplay" ? "inplay" : "candidates");
    }
  }
  useEffect(() => {
    if (route.params.focus) {
      const el = document.querySelector(`[data-focus="${route.params.focus}"]`);
      if (el) el.scrollIntoView({ block: "start" });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routeKey]);

  // the candidates' filters are written back to the hash (no history entry)
  useEffect(() => {
    if (view !== "trading") return;
    replaceParams("trading", { ...candParams(cand), ...(tradingTab === "inplay" ? { tab: "inplay" } : {}) });
  }, [view, cand, tradingTab, replaceParams]);

  const book = reads.book.last?.data ?? null;
  const candidates = reads.candidates.last?.data ?? null;
  const ledger = reads.ledger.last?.data ?? null;

  const nowBucket = Math.floor(srv / 30_000);
  const items = useMemo(() => attention({
    status: d, statusRead: asReadState(statusRead),
    statusAgeMs: statusStale ? now - statusAt : null,
    candidates, candidatesRead: asReadState(reads.candidates.read),
    bookRead: asReadState(reads.book.read),
    book: book ? {
      notListed: book.totals.notListedPositions + book.totals.notListedOrders,
      unmarked: liveTotals(book.positions.map((p) => p.live)).unmarked,
    } : null,
    ledgerRead: asReadState(reads.ledger.read),
    ledger: ledger ? {
      incomplete: ledger.summary ? !ledger.summary.complete : false,
      unknown: ledger.summary?.totals?.unknown ?? null,
      scanPartial: ledger.page?.scan_complete === false,
    } : null,
    // the clock only matters at half-minute grain here: keep the list stable
    now: nowBucket * 30_000,
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [d, statusRead, statusStale, candidates, reads.candidates.read, book, reads.book.read,
    ledger, reads.ledger.read, nowBucket]);

  // SAFETY & CONTROL UNFOLDS only while something is not normal
  const readsFailed = ([["candidates", reads.candidates.read], ["book", reads.book.read], ["ledger", reads.ledger.read]] as const)
    .filter(([, r]) => r.kind === "error" || r.kind === "refused" || r.kind === "not_ready").map(([n]) => n);
  const safety = safetyTriggers(d, {
    now: srv, unread, statusFailed: statusRead.kind === "error" || statusRead.kind === "not_ready" || statusRead.kind === "refused",
    statusStale, readsFailed: [...readsFailed],
  });
  // "KILL set — until 17:45" is over once the kill is lifted, or may be
  // AND IT STAYS while a stop is armed or being sent, or its answer needs him
  // (2026-12-22): the panel must not fold away between two presses on it
  // THE RAIL'S ANSWERS come and go above the page and move all of it: not
  // within a second of a touch, nor while a second press is awaited
  const [railAlerts, setRailAlerts] = useState<string[]>(emergency.alerts);
  if (!touched && emergency.armed === null && railAlerts.join("\n") !== emergency.alerts.join("\n")) setRailAlerts(emergency.alerts);
  const holding = railAlerts.length > 0 || emergency.armed !== null || emergency.pending.size > 0 || emergency.alerts.length > 0;
  const [unfolded, setUnfolded] = useState(false);
  const drawn = safety.length > 0 || (unfolded && holding);
  if (drawn !== unfolded) setUnfolded(drawn);
  const why = safety.length > 0 ? safety : drawn ? ["your last press"] : [];
  const onKillLift = (o: Outcome) => {
    if (o.ok || o.mayHaveLifted) emergency.dropKillAnswer();
    bumpStatus();
  };
  const day = (d.trading_day && typeof d.trading_day === "object" ? d.trading_day : {}) as Obj;
  // ALWAYS THERE (2026-12-21): the Safety panel's own copy can be a long
  // scroll away on a phone, and an emergency is when it is open
  const controls = (
    <>
      <EmergencyControls idp="menu-" d={d} token={token} onDone={bumpStatus} now={srv} memory={emergency} unread={unread} />
      <TradingKillLift idp="menu-" token={token} onDone={onKillLift} active={d.kill === true || killRereads(d, srv)} memory={emergency.lift} />
      <div className="flex items-center justify-between gap-3">
        <StopHowTo idp="menu-" />
        <span data-testid="controls-day" className="tc-num text-[11.5px] text-ink-low"
          title={`trading day · ${typeof day.tz === "string" ? day.tz : "zone not sent"}${day.valid === false ? " (zone unreadable: UTC)" : ""} · ends ${typeof day.ends_at === "string" ? day.ends_at : "not sent"}`}>
          day {typeof day.day === "string" ? day.day : "—"}
        </span>
      </div>
    </>
  );

  const counts = {
    trading: candidates ? String(candidates.rows.length) : undefined,
    portfolio: book && !accountUnread(book) ? String(book.positions.length + book.orders.length) : undefined,
    trades: ledger ? String(reads.ledger.rows.length) : undefined,
  };

  // WHY NOTHING IS PLACED, in words on every view (a phone has no hover).
  // Not while the status itself is unread: that is said above instead.
  const hold = statusStale || d.paper_only === true ? null : holdInForce(d, srv);

  const statusFresh = (
    <Freshness testid="fresh-status" at={statusAt} now={now} cadenceMs={15_000}
      failed={statusRead.kind === "error" || statusRead.kind === "not_ready"} label="status" />
  );

  return (
    <div data-testid="ops-console" data-stale={statusStale || undefined}>
      <div className="sticky top-[var(--topbar-h,48px)] z-40">
        <OperatorStatusBar d={d} now={srv} unread={unread} attention={items} freshness={statusFresh} controls={controls} controlsOpen={stopSaid}
          alerts={railAlerts} onAck={emergency.ack} />
      </div>
      <div className="border-b border-tc-line bg-tc-app">
        <div className="mx-auto flex max-w-[1760px] flex-wrap items-end justify-between gap-x-6 gap-y-2 px-4 pt-3 sm:px-6">
          <div className="min-w-0">
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <h1 className="text-[18px] font-semibold tracking-[-0.01em] text-ink-hi">Trading console</h1>
              <span data-testid="ops-disclosure"
                title="The agent's numbers are its own bookkeeping of a small, capped experiment. Model probabilities are unvalidated; an estimated edge is not proof. Nothing here is advice."
                className="rounded-[4px] border border-warn/30 px-1.5 py-[1px] text-[10.5px] font-medium uppercase tracking-[0.08em] text-warn/90">
                experimental · unproven · not advice
              </span>
            </div>
            <ViewNav view={view} counts={counts} />
          </div>
          <div className="pb-2.5">{tokenField}</div>
        </div>
      </div>

      <main className="mx-auto max-w-[1760px] px-4 pb-24 pt-4 sm:px-6">
        {statusRead.kind === "not_ready" && (
          <p data-testid="ops-not-ready" role="alert"
            className="mb-4 rounded-md border border-warn/40 px-3 py-2 text-[12.5px] text-warn">
            ◆ trading plane not ready — {statusRead.detail} · showing the last good read, {ago(now - statusAt)} old
            <span className="mt-1 block text-ink-mid">{unreadWords(statusRead)}</span>
          </p>
        )}
        {statusRead.kind === "error" && (
          <p data-testid="ops-error" role="alert"
            className="mb-4 rounded-md border border-warn/40 px-3 py-2 text-[12.5px] text-warn">
            ◆ status read failed{statusRead.status ? ` (HTTP ${statusRead.status})` : ""} — {statusRead.detail} · showing the last good read, {ago(now - statusAt)} old
            <span className="mt-1 block text-ink-mid">{unreadWords(statusRead)}</span>
          </p>
        )}

        {hold && (
          <div data-testid="tick-hold" data-code={hold.code} role="status"
            className={`mb-4 rounded-md border px-3 py-2 text-[12.5px] leading-snug ${
              hold.severity === "critical" ? "border-neg/40 text-neg" : "border-warn/40 text-warn"}`}>
            <p className="font-semibold">{hold.severity === "critical" ? "■" : "◆"} {hold.title}</p>
            <p className="mt-0.5 text-ink-mid">{hold.detail}</p>
          </div>
        )}

        <CollapseProvider view={view}>
        <div className="-mt-1 mb-2 flex justify-end"><CollapseAllControls /></div>
        {view === "overview" && (
          <Overview d={d} now={now} srv={srv} unread={unread} token={token} reads={reads} attention={items}
            bumpStatus={bumpStatus} go={go} statusStale={statusStale} statusAt={statusAt} safety={why}
            emergency={emergency} onKillLift={onKillLift} />
        )}
        {view === "trading" && (
          <TradingView d={d} now={now} source={reads.candidates} filters={cand} setFilters={setCand}
            selected={candSel} setSelected={setCandSel} tab={tradingTab}
            setTab={(t) => { setTradingTab(t); }} />
        )}
        {view === "portfolio" && (
          <PortfolioView d={d} now={now} token={token} source={reads.book} onPosted={reads.bumpBook}
            selected={posSel} setSelected={setPosSel} />
        )}
        {view === "trades" && (
          <TradesView now={now} source={reads.ledger} client={ledgerClient} setClient={setLedgerClient}
            open={ledgerOpen} setOpen={setLedgerOpen}
            statusDailyLimit={numOrNull((d.daily_loss as Obj | undefined)?.limit)} />
        )}
        {view === "performance" && (
          <PerformanceView now={now} source={reads.ledger} go={go}
            statusDailyLimit={numOrNull((d.daily_loss as Obj | undefined)?.limit)} />
        )}
        {view === "model" && <ModelView d={d} now={now} token={token} />}
        {view === "system" && <SystemView d={d} now={srv} candidates={candidates} go={go} />}
        </CollapseProvider>

        <p className="mt-8 font-mono text-[10.5px] text-ink-faint">
          {typeof d.version === "string" ? d.version : "status version not stated"} · generated {typeof d.generated_at === "string" ? d.generated_at : "—"}
        </p>
      </main>
    </div>
  );
}

function numOrNull(v: unknown): number | null {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
}
