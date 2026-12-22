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
import { saysBackendOffline } from "../lib/backendOffline";
import { when } from "../lib/consoleTime";
import type { LiftMemory } from "./console/Emergency";
import { Info } from "./console/primitives";
import { useTradingSecret } from "./OperatorToken";
import { secondFactorHeader, secondFactorRefusal } from "../lib/tradingSecondFactor";

type Obj = Record<string, unknown>;
export interface Outcome { ok: boolean; text: string }

const isObj = (v: unknown): v is Obj =>
  typeof v === "object" && v !== null && !Array.isArray(v);

const STILL = "TRADING_KILL on Railway (or its echo, up to 5 minutes after "
  + "it is unset) cannot be lifted here — only unsetting it on the backend "
  + "service does.";

/** A LIFT THE DATABASE DID NOT CONFIRM (503 `not_confirmed`, 2026-12-22): its
 *  row may have been kept, so it neither failed nor worked. Both lifts. */
export const LIFT_UNSURE = "Lift not confirmed: it may have taken effect. Look at the pill, then press again if needed.";
export const liftUnsure = (status: number, body: unknown): boolean =>
  status === 503 && isObj(body) && body.error === "not_confirmed";

/** What the backend's answer says, in plain words. Exported for tests.
 *  `recorded`: this backend writes a lift down even with nothing to lift
 *  here (an older one writes nothing then, and that must not be claimed). */
export function describeLift(status: number, body: unknown, recorded = false): Outcome {
  const b = isObj(body) ? body : {};
  const until = typeof b.kill_until === "string" && b.kill_until !== ""
    ? b.kill_until : null;
  if (status >= 200 && status < 300 && typeof b.lifted === "boolean") {
    if (b.env_kill === true && !until) {
      // the backend says TRADING_KILL is set (its `env_kill`), with no end
      return { ok: false, text: `${b.lifted ? "Operator kill lifted, but"
        : "Nothing lifted:"} TRADING_KILL is set on the backend. ${STILL}` };
    }
    if (until && b.env_kill !== true) {
      return { ok: false, text: `${b.lifted ? "Lifted, but a" : "A"} newer operator kill is still in force until ${when(until)}. Lift again to end it.` };
    }
    if (until) {
      return { ok: false, text: `${b.lifted ? "Operator kill lifted, but a"
        : "Nothing lifted: a"} kill is still in force until ${when(until)}. `
        + STILL };
    }
    return b.lifted
      ? { ok: true, text: "Operator kill lifted — no kill is in force now. "
          + "Trading re-enables only where nothing else holds it (a loss "
          + "halt, TRADING_ENABLED, paper-only); its next tick may place." }
      : recorded ? { ok: true, text: "No operator kill was in force here. The lift was recorded, "
          + "and ends any earlier kill another container still holds." }
      : { ok: true, text: "Nothing to lift — no operator kill was in force." };
  }
  if (liftUnsure(status, body)) return { ok: false, text: LIFT_UNSURE };
  const code = typeof b.error === "string" ? b.error : null;
  const detail = typeof b.detail === "string" ? b.detail : null;
  let why: string;
  if (saysBackendOffline(status, body)) why = "not sent — the trading app is offline, so nothing was changed";
  else if (status === 403) why = "token rejected";
  else if (status === 404 || b.available === false) {
    why = "lifting the kill is not available on this backend yet";
  } else if (status === 504) {
    why = "no answer in time — the status above is read again to show "
      + "whether it went through";
  } else {
    why = `HTTP ${status}${code ? ` · ${code}` : ""}${detail ? ` — ${detail}` : ""}`;
  }
  return { ok: false, text: `Lift failed: ${why}.` };
}

const BTN = "whitespace-nowrap rounded-md border px-2.5 py-1 text-[12.5px] outline-none transition-colors focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-40";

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
  const { asking, setAsking, busy, begin, end, outcome, setOutcome } = memory;
  // ending a kill RAISES risk: the second factor rides along (2026-12-20)
  const [secret] = useTradingSecret();

  const lift = async () => {
    if (!begin()) return;
    let o: Outcome;
    try {
      const r = await fetch("/api/ops/trading-kill-lift", {
        method: "POST", cache: "no-store",
        headers: { "x-admin-token": token, ...secondFactorHeader(secret) },
      });
      let body: unknown = null;
      try { body = await r.json(); } catch {
        /* SWALLOWED(killlift:post-body-parse) — registered in
           e2e/missing-is-not-zero.spec.ts with its closes_when. */
      }
      const sf = secondFactorRefusal(r.status, body, secret.trim() !== "");
      o = sf ? { ok: false, text: sf } : describeLift(r.status, body, memory.recorded);
    } catch {
      /* SWALLOWED(killlift:post-no-answer) — registered in
         e2e/missing-is-not-zero.spec.ts with its closes_when. */
      o = { ok: false, text: "Lift failed: no answer came back — the status "
        + "above is read again to show whether it went through." };
    }
    end();
    setAsking(false);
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
          <button type="button" disabled={busy}
            onClick={() => { setOutcome(null); setAsking(true); }}
            className={`${BTN} ${active ? "border-warn/60 text-warn hover:bg-warn/10" : "border-tc-line-strong text-ink-mid hover:bg-tc-hover hover:text-ink-hi"}`}>
            Lift operator kill
          </button>
        ) : (
          <>
            <span className="text-[12.5px] text-ink-hi">
              Lift the operator kill? If TRADING_KILL is not set and no halt
              holds, the trader may place on its next tick.
            </span>
            <button type="button" data-testid={`${idp}kill-lift-confirm`} disabled={busy}
              onClick={() => void lift()}
              className={`${BTN} border-warn/60 bg-warn/10 font-medium text-warn hover:bg-warn/20`}>
              {busy ? "Sending…" : "Confirm lift"}
            </button>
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
          role={outcome.ok ? "status" : "alert"}
          className={`mt-2 rounded-md border px-3 py-2 text-[12.5px] leading-snug ${
            outcome.ok ? "border-tc-line-strong text-ink-hi" : "border-warn/40 text-warn"}`}>
          {outcome.text}
        </p>
      )}
    </div>
  );
}
