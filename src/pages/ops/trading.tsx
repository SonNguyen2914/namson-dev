// /ops/trading — THE OPERATOR'S TRADING CONSOLE.
//
// Son, 2026-10-03: "I need to track what the trader doing." Redesigned
// 2026-10-07 from one long stack of sections into an operator application:
// a persistent status rail (the three-second answer — can it trade, is it
// killed or halted, is it ticking, is the feed healthy) and seven views —
// Overview, Trading, Portfolio, Trades, Performance, Model, System — under
// /ops/trading with a bare hash (`#trading`); the default view carries no
// hash. components/console/* holds the views; this file holds the token
// and the status read, exactly as before.
//
// THE TOKEN (option A). Typed into a password field and held in React
// state ONLY — never localStorage, sessionStorage, a cookie, an env var,
// the URL or the bundle. A reload forgets it. Without one the page shows
// the field and makes no request at all.
//
// ONE TOKEN PER VISIT (2026-10-03). The state is the tab's, held in
// components/OperatorToken.tsx above every page, so the token typed into
// the board's watch panel is already here after the Trading chip's
// client-side hop: it is used at once, with no debounce wait.
//
// THE TRADING SECRET (2026-12-20, security item 8). A second password
// field beside the token, under the same rules (components/OperatorToken
// .tsx). It is the backend's TRADING_OPERATOR_SECRET, sent only with the
// presses that RAISE risk (lib/tradingSecondFactor.ts) — never on a read.
//
// THE POLL. The status every 15 s while a token is held, through
// lib/usePoll: no overlap, nothing while the tab is hidden, backoff after
// failures. A 403 stops the poll until the token changes. The last good
// read stays on screen after a failed one, with its age, never presented
// as current. The book, the candidates and the ledger are read only once
// the status has answered (components/console/useConsoleData.tsx).
//
// LINKED FOR THE OPERATOR ONLY. The header's Trading chip points here, and
// it is drawn only while the tab holds a token; a visitor's pages carry no
// link to it. noindex.
//
// EXPERIMENTAL, UNPROVEN. The agent's numbers are its own bookkeeping of a
// small, capped experiment. Nothing on this page is advice and nothing
// here is evidence of an edge.
import Head from "next/head";
import { useEffect, useState } from "react";
import { NavChip, RouteProgress, TopBar } from "../../components/chrome";
import { useOperatorToken, useTradingSecret } from "../../components/OperatorToken";
import { ConsoleApp } from "../../components/console/ConsoleApp";
import ErrorBoundary from "../../components/ErrorBoundary";
import { EmergencyControls, NO_STATUS, StopAnswers, blindWords, useEmergencyMemory } from "../../components/console/Emergency";
import { cannotBeSent } from "../../lib/consoleSend";
import { clockTime, serverNow, steadyNow } from "../../lib/consoleTime";
import { ago } from "../../components/console/primitives";
import { unreadWords, useNow, useStatusRead } from "../../components/console/useConsoleData";

const TOKEN_DEBOUNCE_MS = 600;
const STALE_MS = 45_000;
/** a first read still unanswered after this is treated as one that failed */
const SLOW_MS = 5_000;

/** the page keeps still this long after a touch */
const STILL_MS = 1_000;
/** out of sight this long, the second factor is dropped */
const HIDDEN_MS = 120_000;

/** whether the page was touched within the last second */
function useTouched(on: boolean): boolean {
  const [touched, setTouched] = useState(false);
  useEffect(() => {
    if (!on) return;
    let t: ReturnType<typeof setTimeout> | undefined;
    const down = () => {
      setTouched(true);
      clearTimeout(t);
      t = setTimeout(() => setTouched(false), STILL_MS);
    };
    window.addEventListener("pointerdown", down, true);
    return () => { window.removeEventListener("pointerdown", down, true); clearTimeout(t); setTouched(false); };
  }, [on]);
  return touched;
}

/** A CHARACTER NO HEADER CAN CARRY (2026-12-22): a pasted curly quote, a
 *  hidden space or an accent makes the browser refuse to send the read at
 *  all, which used to be said as "check this device's connection". Says
 *  WHERE it is, never what it is. */
function badCharacter(v: string): string | null {
  const i = [...v].findIndex((c) => !/^[\x20-\x7e]$/.test(c));
  return i < 0 ? null : `character ${i + 1} cannot be sent (often a curly quote or hidden space). Clear the field and paste again.`;
}

export default function TradingConsole() {
  // the TAB's token, shared with the board (components/OperatorToken.tsx)
  const [token, setToken] = useOperatorToken();
  // the SECOND FACTOR (2026-12-20, security item 8), typed separately and
  // held under the token's rules; only the risk-raising presses send it
  const [secret, setSecret] = useTradingSecret();
  // LEAVING THE PAGE DROPS IT (2026-12-22): the token goes on to the board,
  // the second factor is for this page alone
  useEffect(() => {
    const drop = () => setSecret("");
    // two minutes out of sight is leaving it too; a phone may stop the timer
    // meanwhile, so the time is also read when the page is back
    let away: number | null = null;
    let t: ReturnType<typeof setTimeout> | undefined;
    const onSight = () => {
      clearTimeout(t);
      if (document.visibilityState === "hidden") { away = steadyNow(); t = setTimeout(drop, HIDDEN_MS); return; }
      if (away !== null && steadyNow() - away >= HIDDEN_MS) drop();
      away = null;
    };
    window.addEventListener("pagehide", drop);
    document.addEventListener("visibilitychange", onSight);
    return () => {
      clearTimeout(t);
      window.removeEventListener("pagehide", drop);
      document.removeEventListener("visibilitychange", onSight);
      drop();
    };
  }, [setSecret]);
  const typed = token.trim();
  // ARRIVING WITH A TOKEN IS NOT TYPING ONE: armed from the first render
  const [armed, setArmed] = useState(typed);
  const status = useStatusRead(armed);
  const read = status.source.read;
  const last = status.source.last;
  const now = useNow(last !== null || armed !== "", 1_000);

  const emergency = useEmergencyMemory(last?.at ?? 0, last?.data ?? NO_STATUS,
    last ? serverNow(last.data.generated_at, last.at, now) : now);

  // THE STOPS DO NOT WAIT FOR THE STATUS (2026-12-22): KILL and HALT are
  // their own routes, and may work when the status read does not
  const waiting = armed !== "" && !last && read.kind === "idle";
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!waiting) return;
    const t = setTimeout(() => setSlow(true), SLOW_MS);
    return () => { clearTimeout(t); setSlow(false); };
  }, [waiting]);
  // THE PAGE DOES NOT CHANGE UNDER A FINGER: not between two presses, not
  // while one is sent, and not within a second of a touch. A status that
  // comes back, or one that is refused, changes it after that
  const busy = emergency.armed !== null || emergency.pending.size > 0;
  const touched = useTouched(armed !== "");
  const hold = busy || touched;
  const [kept, setKept] = useState(last);
  if (last && kept !== last) setKept(last);
  const [opened, setOpened] = useState(false);
  const [stopsUp, setStopsUp] = useState(false);
  if (last && !opened && !(stopsUp && hold)) setOpened(true);
  if (!last && opened && !hold) setOpened(false);
  const shown = opened ? last ?? kept : null;
  // (a token no header can carry would make them dead: that is said instead)
  const stopsOnly = armed !== "" && !shown && !cannotBeSent(armed)
    && ((!last && (read.kind === "error" || read.kind === "not_ready" || (waiting && slow)))
      || (stopsUp && (last !== null || busy)));
  if (stopsOnly !== stopsUp) setStopsUp(stopsOnly);
  // a console that could not be drawn is tried again with the next status,
  // and like the rest not under a finger. ONCE: one that failed twice would
  // swap the page at every status, so then he opens it himself
  const [crashes, setCrashes] = useState(0);
  const [drawKey, setDrawKey] = useState(0);
  if (last && !hold && crashes < 2 && drawKey !== last.at) setDrawKey(last.at);
  /** the `drawKey` that could not be drawn */
  const [failedKey, setFailedKey] = useState<number | null>(null);
  if (!shown && failedKey !== null) setFailedKey(null);
  const failed = failedKey === drawKey;
  // THE TOKEN FIELDS ARE DRAWN IN ONE PLACE (2026-12-28), with the console and
  // without it. They used to be part of each, so the first status made two new
  // fields: what was being typed then stopped arriving, and half a secret was
  // left. Only what stands around them changes; the console puts its bar and
  // its title into the two places kept for them
  const [bar, setBar] = useState<HTMLElement | null>(null);
  const [title, setTitle] = useState<HTMLElement | null>(null);
  const open = shown !== null && !failed;

  const refused = read.kind === "refused";
  const { clear } = status;
  // A REAL DEBOUNCE: every keystroke restarts the clock, so a half-typed
  // token is never sent. Clearing the field disarms at once and drops what
  // was read with the old token.
  useEffect(() => {
    if (typed === "" || typed === armed) return;
    const t = setTimeout(() => {
      // another token: the refusal was the old one's, and would hold KILL back
      if (refused) clear();
      setArmed(typed);
    }, TOKEN_DEBOUNCE_MS);
    return () => clearTimeout(t);
  }, [typed, armed, refused, clear]);
  const onToken = (v: string) => {
    setToken(v);
    if (v.trim() === "") {
      // clearing the token is leaving: the second factor goes with it
      setSecret("");
      setArmed("");
      emergency.reset();
      status.clear();
      setOpened(false);
      setKept(null);
    }
  };

  const age = last ? now - last.at : 0;
  const stale = last !== null && (read.kind !== "ok" || age > STALE_MS);

  const badToken = badCharacter(typed);
  const badSecret = badCharacter(secret.trim());

  const tokenField = (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <label htmlFor="watch-token" className="flex items-center gap-2">
        <span className="text-[10.5px] font-medium uppercase tracking-[0.08em] text-ink-low">
          operator token
        </span>
        <input id="watch-token" type="password" value={token}
          autoComplete="off" spellCheck={false}
          onChange={(e) => onToken(e.target.value)}
          className="h-7 w-44 max-w-full rounded-md border border-tc-line-strong bg-tc-raised px-2 font-mono text-[16px] text-ink-hi sm:text-[12px] outline-none transition-colors hover:border-ink-faint focus-visible:ring-2 focus-visible:ring-accent" />
      </label>
      <label htmlFor="trading-secret" className="flex items-center gap-2"
        title="TRADING_OPERATOR_SECRET. Needed for hand-over, competition on, and lifting a kill or halt. Kept in this tab only.">
        <span className="text-[10.5px] font-medium uppercase tracking-[0.08em] text-ink-low">
          trading secret
        </span>
        {/* "off" is ignored on password fields: a browser would put the saved
            operator token here, or offer to save the second factor. A one-time
            code is neither filled from saved passwords nor saved as one. */}
        <input id="trading-secret" data-testid="trading-secret" type="password"
          value={secret} autoComplete="one-time-code" data-1p-ignore data-lpignore="true" spellCheck={false}
          onChange={(e) => setSecret(e.target.value)}
          className="h-7 w-36 max-w-full rounded-md border border-tc-line-strong bg-tc-raised px-2 font-mono text-[16px] text-ink-hi sm:text-[12px] outline-none transition-colors hover:border-ink-faint focus-visible:ring-2 focus-visible:ring-accent" />
      </label>
      <span data-testid="ops-state" data-stale={stale || undefined}
        title={armed === "" ? "this tab only; a reload forgets it" : undefined}
        className={`tc-num text-[11.5px] ${stale ? "text-warn" : "text-ink-low"}`}>
        {armed === "" ? "this tab only"
          : read.kind === "idle" && !last ? "reading…"
          : last ? `last updated ${clockTime(last.at)}`
            + (stale ? ` · stale, ${ago(age)} old` : "")
          : ""}
      </span>
      {(badToken || badSecret) && (
        <p data-testid="bad-character" role="alert" className="basis-full text-[12.5px] leading-snug text-warn">
          {badToken && <span className="block">◆ Operator token: {badToken}</span>}
          {badSecret && <span className="block">◆ Trading secret: {badSecret}</span>}
        </p>
      )}
    </div>
  );

  /** without the console: why the stops are offered, and nothing else is */
  const why = failed && shown
    ? crashes < 2 ? "The console failed to load; it retries at the next status. This says nothing about the trader."
      : "The console failed twice. This says nothing about the trader."
    : !stopsOnly ? null
      : last ? "The status is back: the console opens when your press is done."
        : "The status could not be read: not known what the trader is doing.";
  const redraw = failed && crashes >= 2;
  const gate = (
    <>
      {why && (
        // first, before what went wrong; in it the two buttons first
        <section data-testid="stops-only" aria-label="emergency stops" className="mt-4 border-t border-tc-line pt-3">
          <EmergencyControls bare d={NO_STATUS} token={armed} onDone={status.bump} now={now} memory={emergency} />
          <p className="mt-3 text-[12.5px] leading-snug text-ink-mid">{why} KILL and HALT can still be sent.</p>
          {redraw && (
            <button type="button" data-testid="ops-redraw" onClick={() => setDrawKey((k) => k + 1)}
              className="mt-2 min-h-11 min-w-11 touch-manipulation rounded-md border border-tc-line-strong px-3 text-[12.5px] text-ink-hi outline-none hover:bg-tc-hover focus-visible:ring-2 focus-visible:ring-accent">
              Open the console again
            </button>
          )}
        </section>
      )}
      {!why && armed !== "" && (
        // refused, or asked again: what a stop answered is not lost
        <div className="mt-3 space-y-2 empty:hidden"><StopAnswers memory={emergency} bare /></div>
      )}
      {read.kind === "refused" && (
        <div data-testid="ops-refused" role="alert"
          className="mt-3 rounded-md border border-neg/40 bg-neg/[0.06] px-3 py-2 text-[12.5px] text-neg">
          token rejected ({read.detail})
          <span className="mt-1 block text-ink-mid">
            KILL and HALT need an accepted token. To stop the trader without one, set TRADING_KILL = true on Railway.
          </span>
          <button type="button" data-testid="ops-try-again" onClick={() => { status.clear(); status.bump(); }}
            className="mt-2 block min-h-11 min-w-11 touch-manipulation rounded-md border border-tc-line-strong px-3 text-[12.5px] text-ink-hi outline-none hover:bg-tc-hover focus-visible:ring-2 focus-visible:ring-accent">
            Try again
          </button>
        </div>
      )}
      {read.kind === "not_ready" && (
        <p data-testid="ops-not-ready" role="alert"
          className="mt-3 rounded-md border border-warn/40 px-3 py-2 text-[12.5px] text-warn">
          trading not ready — {read.detail}
          <span className="mt-1 block text-ink-mid">{unreadWords(read)}</span>
        </p>
      )}
      {read.kind === "error" && !(badToken && read.status === 0) && (
        <p data-testid="ops-error" role="alert"
          className="mt-3 rounded-md border border-warn/40 px-3 py-2 text-[12.5px] text-warn">
          the status read failed{read.status ? ` (HTTP ${read.status})` : ""} — {read.detail}
          <span className="mt-1 block text-ink-mid">{unreadWords(read)}</span>
        </p>
      )}
    </>
  );

  return (
    <div className="min-h-screen bg-tc-app font-sans text-ink-mid">
      <Head>
        <title>Trading console · namson.dev</title>
        <meta name="robots" content="noindex, nofollow" />
      </Head>
      <RouteProgress />
      {/* ALWAYS HERE, so a screen reader hears it change: what is armed, sent
          or answered. The visible copies carry no role of their own */}
      <p data-testid="stop-spoken" aria-live="assertive" aria-atomic="true" className="sr-only">{armed === "" ? "" : shown ? emergency.spoken : blindWords(emergency.spoken)}</p>
      {/* THE WAY BACK TO EVERYTHING (Son, 2026-10-03): the logo goes home,
          the back arrow and the chips go to the board, the leagues and the
          field. The Trading chip itself is TopBar's, drawn — and lit as
          this page — only while the tab holds a token. */}
      {/* "← board" goes TO THE BOARD, the BOARD chip's own target — never
          history.back() (Son, 2026-10-07: it stepped back through every
          console view he had visited before reaching the board) */}
      <TopBar back={{ href: "/trivela", label: "board", direct: true }}
        title="trading console" inner="max-w-[1760px] px-4 sm:px-6">
        <NavChip href="/trivela">board</NavChip>
        <NavChip href="/trivela/leagues">leagues</NavChip>
        <NavChip href="/trivela/ratings">field</NavChip>
      </TopBar>

      <div data-testid={open ? "ops-console" : undefined} data-stale={(open && stale) || undefined}>
        <div ref={setBar} className="contents" />
        <div role={open ? undefined : "main"}
          className={open ? "border-b border-tc-line bg-tc-app" : "mx-auto max-w-[1760px] px-4 pb-24 pt-8 sm:px-6"}>
          <div className={open ? "mx-auto flex max-w-[1760px] flex-wrap items-end justify-between gap-x-6 gap-y-2 px-4 pt-3 sm:px-6"
            : "max-w-xl"}>
            <div ref={setTitle} className={open ? "min-w-0" : "hidden"} />
            {!open && (
              <div>
                <h1 className="text-[18px] font-semibold tracking-[-0.01em] text-ink-hi">Trading console</h1>
                <p className="mt-1 flex flex-wrap items-center gap-2 text-[13px] text-ink-low">
                  Operator only
                  <span title="What the trader is doing. No edge is claimed."
                    className="rounded-[4px] border border-warn/30 px-1.5 py-[1px] text-[10.5px] font-medium uppercase tracking-[0.08em] text-warn/90">
                    experimental · unproven · not advice
                  </span>
                </p>
              </div>
            )}
            <div className={open ? "pb-2.5" : "mt-5 rounded-lg border border-tc-line bg-tc-panel px-4 py-4"}>
              {tokenField}
              {!open && gate}
            </div>
          </div>
        </div>
        {shown && bar && title && (
          // IF THE CONSOLE CANNOT BE DRAWN, THE STOPS STILL ARE (2026-12-22)
          <ErrorBoundary resetKey={drawKey} fallback={() => null}
            onCatch={() => { setCrashes((n) => n + 1); setFailedKey(drawKey); }}>
            <ConsoleApp d={shown.data} statusAt={shown.at} statusRead={read}
              statusStale={stale} now={now} token={armed} bumpStatus={status.bump}
              slots={{ bar, title }} emergency={emergency} touched={touched} />
          </ErrorBoundary>
        )}
      </div>
    </div>
  );
}
