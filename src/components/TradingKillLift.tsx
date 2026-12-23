// LIFT THE OPERATOR KILL, IN THE SAFETY & CONTROL PANEL (2026-10-06;
// redesigned 2026-10-07: the copy never says "resume", and the button
// names what it lifts — the OPERATOR kill — and what it cannot).
//
// The backend journals an operator kill until a bounded time (POST
// /api/admin/trading/kill); this lifts it early through
// /api/ops/trading-kill-lift, which answers `{lifted, kill_until}`.
// `kill_until` non-null means a kill is still in force after the lift: with
// `env_kill` true it is TRADING_KILL on the Railway service (or its
// five-minute echo across containers), which nothing on this page can lift;
// otherwise an operator kill pressed after the lift, which another lift ends.
//
// CONFIRMATION IS INLINE (Confirm / Cancel), never window.confirm. The
// answer is said in plain words; `onDone` asks the page to read the
// status again at once.
import { useEffect, useState } from "react";
import { saysBackendOffline } from "../lib/backendOffline";
import { SEND_MS, liftBody } from "../lib/consoleSend";
import { when, whenShort } from "../lib/consoleTime";
import type { LiftMemory } from "./console/Emergency";
import { Info } from "./console/primitives";
import { useTradingSecret } from "./OperatorToken";
import { secondFactorHeader, secondFactorRefusal, secretNotSent } from "../lib/tradingSecondFactor";

type Obj = Record<string, unknown>;
export interface Outcome {
  ok: boolean; text: string;
  /** it lifted a kill, or may have: an older KILL answer is not to be trusted */
  mayHaveLifted?: boolean;
}

const isObj = (v: unknown): v is Obj =>
  typeof v === "object" && v !== null && !Array.isArray(v);

const STILL = "Only unsetting it there ends it, within 5 minutes.";

/** A LIFT NOBODY CONFIRMED (2026-12-22): 503 `not_confirmed`, any other
 *  server error, no answer, or one that cannot be read. It may have been
 *  kept, so it neither failed nor worked. Both lifts. */
export const LIFT_UNSURE = "Lift not confirmed. The trader may be running again. To keep it stopped, press KILL. "
  + "To lift it, look at the first pill: if it still shows the stop, press Lift again.";
export const liftUnsure = (status: number, body: unknown): boolean =>
  !saysBackendOffline(status, body) && (status >= 500 || (status >= 200 && status < 300 && typeof (isObj(body) ? body.lifted : null) !== "boolean"));

/** THE BACKEND LIFTED NOTHING (409 `stop_changed`): a stop is in force that
 *  the question did not name. Never sent again by itself. An empty list was
 *  sent when the status named none, or its list could not be read: then it is
 *  not claimed that the page had not shown the stop. Both lifts. */
export function stopChanged(NAME: "KILL" | "HALT", status: number, body: unknown, names: readonly string[] | null): Outcome | null {
  const b = isObj(body) ? body : {};
  if (status !== 409 || b.error !== "stop_changed") return null;
  const until = typeof b.until === "string" && b.until !== "" ? ` until ${whenShort(b.until)}` : "";
  return { ok: false, mayHaveLifted: false, text: names?.length
    ? `Nothing was lifted. Another ${NAME} is in force${until} that this page had not shown. Look at it, then press Lift again if you still want to.`
    : `Nothing was lifted. A ${NAME} is in force${until}, but the status did not name it. After the next status, press Lift again if you still want to.` };
}
/** why a lift is not offered just now */
export const NO_LIFT_NOW = "Lifting waits until the status can be read again.";
/** the question when it is about more than one stop */
export const liftAll = (NAME: "KILL" | "HALT", count: number, until: string | null): string =>
  `Lift all ${count} operator ${NAME}s?${until ? ` The longest holds until ${whenShort(until)}.` : ""}`;

/** What the backend's answer says, in plain words. Exported for tests.
 *  `recorded`: this backend saves a lift even with nothing to lift
 *  here (an older one writes nothing then, and that must not be claimed).
 *  `names`: what the lift named; it ends no other. null = it named none. */
export function describeLift(status: number, body: unknown, recorded = false, names: readonly string[] | null = null): Outcome {
  const other = stopChanged("KILL", status, body, names);
  if (other) return other;
  const b = isObj(body) ? body : {};
  const until = typeof b.kill_until === "string" && b.kill_until !== ""
    ? b.kill_until : null;
  if (status >= 200 && status < 300 && typeof b.lifted === "boolean") {
    if (b.env_kill === true && !until) {
      // the backend says TRADING_KILL is set (its `env_kill`), with no end
      return { ok: false, text: `${b.lifted ? "Operator kill lifted, but"
        : "Nothing lifted:"} TRADING_KILL is set on Railway. ${STILL}`, mayHaveLifted: b.lifted };
    }
    if (until && b.env_kill !== true) {
      return { ok: false, text: `${b.lifted ? "Lifted, but another" : "Another"} operator kill is still in force until ${when(until)}. Lift again to end it.`, mayHaveLifted: b.lifted };
    }
    if (until) {
      return { ok: false, text: `${b.lifted ? "Operator kill lifted, but a"
        : "Nothing lifted: a"} kill is still in force until ${when(until)}: TRADING_KILL on Railway. `
        + STILL, mayHaveLifted: b.lifted };
    }
    return b.lifted
      ? { ok: true, text: "Operator kill lifted: no kill is in force now. "
          + "The trader may place on its next tick, but only where nothing else holds it "
          + "(a loss halt, trading off, paper-only)." }
      : names ? { ok: true, text: "No operator KILL was in force here. A stop this page did not show is not lifted." }
      : recorded ? { ok: true, text: "No operator kill was in force here. The lift was saved, "
          + "and ends any earlier kill another copy of the app still holds." }
      : { ok: true, text: "Nothing to lift — no operator kill was in force." };
  }
  if (liftUnsure(status, body)) return { ok: false, text: LIFT_UNSURE, mayHaveLifted: true };
  const code = typeof b.error === "string" ? b.error : null;
  const detail = typeof b.detail === "string" ? b.detail : null;
  let why: string;
  if (saysBackendOffline(status, body)) why = "not sent — the trading app is offline, so nothing was changed";
  else if (status === 403) why = "token rejected. Nothing was changed";
  else if (status === 404 || b.available === false) {
    why = "lifting the kill is not available on this backend yet";
  } else {
    why = `HTTP ${status}${code ? ` · ${code}` : ""}${detail ? ` — ${detail}` : ""}`;
  }
  return { ok: false, text: `Lift failed: ${why}.` };
}

const BTN = "min-h-11 min-w-11 touch-manipulation whitespace-nowrap rounded-md border px-2.5 py-1 text-[12.5px] outline-none transition-colors focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-40 aria-disabled:opacity-40";

/** ONE HURRIED DOUBLE TAP MUST NOT LIFT A STOP (2026-12-22): on a phone
 *  the confirming button may be drawn where "Lift" was, so it takes no press for
 *  its first half second. Both lifts. */
const SETTLE_MS = 500;
export function ConfirmLift({ of, testid, busy, onConfirm }: { /** the stop it ends, on the button itself */ of: "KILL" | "HALT"; testid: string; busy: boolean; onConfirm: () => void }) {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setReady(true), SETTLE_MS);
    return () => clearTimeout(t);
  }, []);
  return (
    <button type="button" data-testid={testid} disabled={!busy && !ready} aria-disabled={busy || undefined}
      onClick={() => { if (!busy) onConfirm(); }}
      className={`${BTN} border-warn/60 bg-warn/10 font-medium text-warn hover:bg-warn/20`}>
      {busy ? "Sending…" : `Confirm: lift ${of}`}
    </button>
  );
}

export function TradingKillLift({ token, onDone, active = false, memory, idp = "" }: {
  token: string; onDone: (o: Outcome) => void;
  /** the answer, held ABOVE this control (2026-12-21): a lift that works
   *  folds the Safety panel this sits in, and its answer went with it */
  memory: LiftMemory;
  /** what this copy's ids start with (console/Emergency.tsx) */
  idp?: string;
  /** the status says a kill is in force: the control is drawn loud */
  active?: boolean;
}) {
  // shared with the other copy on the page: one question, one send, one answer
  const { asking, setAsking, can, ids, count, until, busy, begin, end, outcome, setOutcome } = memory;
  // ending a kill RAISES risk: the second factor rides along (2026-12-20)
  const [secret, setSecret] = useTradingSecret();

  const lift = async () => {
    const unsent = secretNotSent(secret);
    if (unsent) { setAsking(false); setOutcome({ ok: false, text: unsent }); return; }
    // the ids of the question he answers, never of a newer status
    if (ids === undefined || !begin()) return;
    const names = liftBody(ids);
    let o: Outcome;
    try {
      const r = await fetch("/api/ops/trading-kill-lift", {
        method: "POST", cache: "no-store",
        headers: { "x-admin-token": token, ...names.headers, ...secondFactorHeader(secret) },
        body: names.body,
        signal: AbortSignal.timeout(SEND_MS),
      });
      let body: unknown = null;
      try { body = await r.json(); } catch {
        /* SWALLOWED(killlift:post-body-parse) — registered in
           e2e/missing-is-not-zero.spec.ts with its closes_when. */
      }
      const sf = secondFactorRefusal(r.status, body, secret.trim() !== "");
      o = sf ? { ok: false, text: sf } : describeLift(r.status, body, memory.recorded, ids);
    } catch {
      /* SWALLOWED(killlift:post-no-answer) — registered in
         e2e/missing-is-not-zero.spec.ts with its closes_when. */
      o = { ok: false, text: LIFT_UNSURE, mayHaveLifted: true };
    }
    end();
    setAsking(false);
    // used once: the next lift asks for it again
    if (o.ok) setSecret("");
    setOutcome(o);
    onDone(o);
  };

  return (
    <div data-testid={`${idp}kill-lift`} className="text-[12.5px] text-ink-mid">
      <div className="flex flex-wrap items-center gap-2">
        <span className="mr-1 inline-flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-[0.08em] text-ink-low">
          Operator kill
          <Info label="the operator kill" testid={`${idp}kill-lift-info`}>
            Re-enables trading only if backend TRADING_KILL is not active: it
            ends a kill set through the backend&apos;s kill route and cannot lift
            TRADING_KILL on the Railway service.
          </Info>
        </span>
        {!asking ? (
          <button type="button" disabled={busy || !can}
            onClick={() => { setOutcome(null); setAsking(true); }}
            className={`${BTN} ${active ? "border-warn/60 text-warn hover:bg-warn/10" : "border-tc-line-strong text-ink-mid hover:bg-tc-hover hover:text-ink-hi"}`}>
            Lift operator kill
          </button>
        ) : (
          <>
            <span className="text-[12.5px] text-ink-hi">
              {count > 1 ? liftAll("KILL", count, until) : "Lift the operator kill?"} If TRADING_KILL is not set and no halt
              holds, the trader may place on its next tick.
            </span>
            <ConfirmLift of="KILL" testid={`${idp}kill-lift-confirm`} busy={busy} onConfirm={() => void lift()} />
            <button type="button" data-testid={`${idp}kill-lift-cancel`} disabled={busy}
              onClick={() => setAsking(false)}
              className={`${BTN} border-tc-line-strong text-ink-mid hover:bg-tc-hover`}>
              Cancel
            </button>
          </>
        )}
      </div>
      {outcome && (
        <p data-testid={`${idp}kill-lift-result`} data-ok={outcome.ok ? "true" : "false"}
          className={`mt-2 rounded-md border px-3 py-2 text-[12.5px] leading-snug ${
            outcome.ok ? "border-tc-line-strong text-ink-hi" : "border-warn/40 text-warn"}`}>
          {outcome.text}
        </p>
      )}
    </div>
  );
}
