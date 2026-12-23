// KILL AND HALT — THE OPERATOR'S EMERGENCY BUTTONS (Son, 2026-10-07; this
// overrides the redesign's "no new kill button" default).
//
//   KILL  "stop everything": the backend journals an operator kill; its
//         tick cancels every resting agent order and places nothing.
//         POST /api/ops/trading-kill {minutes} → /api/admin/trading/kill
//   HALT  "stop buying, keep protecting": no new buys, resting buys
//         cancelled, positions held, protective sells continue.
//         POST /api/ops/trading-halt {minutes} → /api/admin/trading/halt
//
// Neither can lift or override TRADING_KILL on Railway, and no word here
// says "resume". The kill's lift stays the one "Lift operator kill"
// (TradingKillLift); the halt gets its own lift, shown while one holds.
//
// TWO PRESSES, IN THE PAGE (never window.confirm): the first press arms the
// button — "Confirm KILL 24 h · 5" counting down — and a second press within
// five seconds sends; otherwise it disarms. The duration is chosen first:
// 24 hours unless another is chosen for this one press (2026-12-22), one hour, or
// until the end of the trading day (from the status route's
// `trading_day.ends_at`, America/Los_Angeles).
//
// NEVER A SILENT NO-OP: every answer is said — the backend's "until", a
// refusal, a missing token, a timeout — and a backend without the halt
// route (no `operator_halt` in its status, or a 404 on the POST) shows
// HALT disabled, "not on this backend yet".
import { useEffect, useRef, useState } from "react";
import { isObj } from "../../lib/tradingConsole";
import { saysBackendOffline } from "../../lib/backendOffline";
import { SEND_MS, cannotBeSent, liftBody } from "../../lib/consoleSend";
import { PENDING_HALT_WORDS, STATUS_OLD_MS, killUnread, pendingStop, shorterWords, stopIds } from "../../lib/consoleModel";
import { steadyNow } from "../../lib/consoleTime";
import { liftAll, ConfirmLift, LIFT_UNSURE, NO_LIFT_NOW, liftUnsure, stopChanged } from "../TradingKillLift";
import { Info, when, whenShort } from "./primitives";
import { useTradingSecret } from "../OperatorToken";
import { secondFactorHeader, secondFactorRefusal, secretNotSent } from "../../lib/tradingSecondFactor";

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj | null => (isObj(v) ? v : null);
export type Action = "kill" | "halt";
type Dur = "hour" | "today" | "day";
export interface Outcome {
  ok: boolean; text: string;
  /** a stop the backend named an end for: which one, and until when */
  stop?: { action: Action; until: string };
  /** a lift that ended a kill, or may have (../TradingKillLift) */
  mayHaveLifted?: boolean;
  /** a stop that holds for now and is not saved yet: a restart loses it */
  unsaved?: { action: Action; until: string };
  /** a stop that failed or was not confirmed: the end he asked for */
  wanted?: string;
}
/** the answer and the "no halt here" finding, held ABOVE the controls: the
 *  controls move between the Safety panel and the rail's menu as the
 *  status changes, and the answer must not vanish with the move */
export interface EmergencyMemory {
  said: Outcome | null; setSaid: (o: Outcome, about: Action) => void;
  /** the OTHER stop's answer, while it needs him: `said` is about the one
   *  pressed last, and must not take its place, calm or not */
  otherOpen: (Outcome & { about: Action }) | null;
  /** a kill lift worked, or may have: what a KILL press said is over */
  dropKillAnswer: () => void;
  haltMissing: boolean; setHaltMissing: (b: boolean) => void;
  /** TWO COPIES, ONE SET OF CONTROLS (2026-12-21). The rail's menu is always
   *  on screen, beside the Safety panel's own copy while that is open. What
   *  is armed, what is being sent and how long for live here, so both draw
   *  the same thing and a press in one cannot be sent again from the other */
  armed: { action: Action; at: number } | null; arm: (action: Action, at: number) => void;
  /** every answer that needs the operator, for the rail on every view, until
   *  another answer comes or he says he has read it */
  alerts: string[]; ack: () => void;
  /** for a screen reader: what is armed, sent or answered, in one place */
  spoken: string;
  /** its send is answered; the other stop, armed since, stays armed and
   *  keeps the length it shows */
  disarm: (action: Action) => void;
  pending: ReadonlySet<Flight>;
  /** claims a send; false when that send is already out */
  begin: (k: Flight) => boolean; end: (k: Flight) => void;
  dur: Dur; setDur: (d: Dur) => void;
  haltLift: Ask;
  lift: LiftMemory;
  /** the token was cleared: nothing said or asked with it stays */
  reset: () => void;
}
type Flight = Action | "halt-lift" | "kill-lift";
/** the last answer, when it came, and whether a later status showed its stop */
export interface Said extends Outcome { at: number; seen: boolean; about?: Action }
/** the newest answer about each stop, and which of the two came last */
interface Answers { kill: Said | null; halt: Said | null; newest: Action }
const NO_ANSWERS: Answers = { kill: null, halt: null, newest: "kill" };
/** THE ONE LIFT BEING ASKED, and the stops it was asked of: their ids as the
 *  operator was shown them, FIXED when the question opens, and what tells
 *  whether they are still the ones in force (`shown`). */
interface Question { of: Action; ids: string[] | null; shown: string }
interface Ask {
  asking: boolean; setAsking: (b: boolean) => void;
  /** false while no status is held (a read was refused, and the console is
   *  still drawn from the one before): nothing says which stops hold now */
  can: boolean;
  /** what a confirmed lift names: null = a backend without ids, so no body;
   *  undefined = no question is open, so nothing may be sent */
  ids: string[] | null | undefined;
  /** how many stops of this kind are in force, and the longest one's end
   *  where that is known to be an operator's */
  count: number; until: string | null;
}
/** the kill lift's question, its send and its answer (../TradingKillLift) */
export interface LiftMemory extends Ask {
  busy: boolean; begin: () => boolean; end: () => void;
  /** this backend records a lift even with nothing to lift (it also sends
   *  `pending_stops`; one that does not send it writes nothing then) */
  recorded: boolean;
  outcome: Outcome | null; setOutcome: (o: Outcome | null) => void;
}

/** WHILE NO STATUS HAS BEEN READ: nothing is known, and the stops are still
 *  offered. `operator_halt` present = HALT is not held back as "not on this
 *  backend"; an app without it answers 404, and that is said. */
export const NO_STATUS: Obj = { operator_halt: null };

/** The one memory, held by the page (pages/ops/trading.tsx) above every copy:
 *  a stop pressed before the console could open keeps its answer when it does. */
export function useEmergencyMemory(statusAt: number, d: Obj, serverMs: number): EmergencyMemory {
  const [answers, setAnswers] = useState<Answers>(NO_ANSWERS);
  const [acked, setAcked] = useState<string[]>([]);
  const setSaid = (o: Outcome, about: Action) => {
    setAcked([]);
    setAnswers((a) => ({ ...a, [about]: { ...o, about, at: steadyNow(), seen: false }, newest: about }));
  };
  const dropKillAnswer = () => setAnswers((a) => ({ ...a, kill: null }));
  for (const k of ["kill", "halt"] as const) {
    const a = answers[k];
    if (a && !a.seen && statusAt > a.at && ((a.stop && stopInForce(k, d, serverMs) === true)
      || (a.unsaved && recordedUntil(a.unsaved, d)))) {
      setAnswers({ ...answers, [k]: { ...a, seen: true } });
    }
    // A FAILED PRESS IS SETTLED, for good, once a later status shows a saved
    // stop that lasts as long as the one he asked for: it went through after
    // all, or another did. A shorter one that held before settles nothing
    if (a?.wanted && statusAt > a.at && lastsUntil(k, a.wanted, d)) setAnswers({ ...answers, [k]: null });
  }
  const said = answerNow(answers[answers.newest], d, statusAt, serverMs);
  const other: Action = answers.newest === "kill" ? "halt" : "kill";
  const otherSaid = answerNow(answers[other], d, statusAt, serverMs);
  const otherOpen = otherSaid && !otherSaid.ok ? { ...otherSaid, about: other } : null;
  const [lifted, setLiftedRaw] = useState<Outcome | null>(null);
  const setLifted = (o: Outcome | null) => { setLiftedRaw(o); if (o) setAcked([]); };
  const open = [otherOpen, said && !said.ok ? said : null, lifted && !lifted.ok ? lifted : null]
    .flatMap((o) => (o ? [o.text] : []));
  const alerts = [...new Set(open)].filter((t) => !acked.includes(t));
  // A 404 ON THE HALT LASTS ONLY UNTIL THE NEXT GOOD STATUS READ: HALT must
  // come back with the app
  const [haltMissingAt, setHaltMissingAt] = useState<{ statusAt: number; ms: number } | null>(null);
  const [armed, setArmed] = useState<{ action: Action; at: number } | null>(null);
  const [dur, setDur] = useState<Dur>("day");
  const [ask, setAsk] = useState<Question | null>(null);
  // PRESSING A STOP TAKES A LIFT'S QUESTION BACK: no "Confirm lift" may stay
  // beside the button that is being pressed. One already sent is left alone
  // (which one is armed, for an answer that arrives with an older render)
  const armedNow = useRef<Action | null>(null);
  // a press that lapsed: said aloud, until there is something newer to say
  const [lapsed, setLapsed] = useState<Action | null>(null);
  const unarm = () => { armedNow.current = null; setArmed(null); };
  const arm = (action: Action, at: number) => {
    armedNow.current = action;
    setArmed({ action, at });
    setLapsed(null);
    setAsk(null);
  };
  // A LIFT'S QUESTION IS ABOUT THE STOPS IT WAS ASKED OF (2026-12-22): with
  // another one in force it closes. A shorter new stop leaves the end as it
  // was, so the ids tell; the end only where the backend sends no ids
  const until: Record<Action, string> = { kill: String(d.kill_until ?? ""), halt: String(obj(d.operator_halt)?.until ?? "") };
  const ids: Record<Action, string[] | null> = { kill: stopIds(d, "kill"), halt: stopIds(d, "halt") };
  const shown = (of: Action) => (ids[of] ? `ids ${[...ids[of]].sort().join(" ")}` : `until ${until[of]}`);
  const [pending, setPending] = useState<ReadonlySet<Flight>>(() => new Set());
  const out = useRef(new Set<Flight>());
  const begin = (k: Flight) => {
    if (out.current.has(k)) return false;
    out.current.add(k);
    setPending(new Set(out.current));
    return true;
  };
  const end = (k: Flight) => {
    out.current.delete(k);
    setPending(new Set(out.current));
  };
  // it disarms by itself, whichever copy (if any) is still drawn
  useEffect(() => {
    if (armed === null) return;
    // counted from here, not from a time of day: a clock that is set must
    // not keep it armed
    const t = setTimeout(() => {
      unarm();
      if (!out.current.has(armed.action)) setLapsed(armed.action);
    }, ARM_MS);
    return () => clearTimeout(t);
  }, [armed]);
  // and so does a lift's question
  useEffect(() => {
    if (ask === null) return;
    const t = setTimeout(() => setAsk(null), ASK_MS);
    return () => clearTimeout(t);
  }, [ask]);
  // THE PAGE PUT AWAY: nothing half pressed waits for him, and a length
  // chosen for one press is not the length of the next
  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState !== "hidden") return;
      unarm(); setAsk(null); setDur("day");
    };
    document.addEventListener("visibilitychange", onHide);
    return () => document.removeEventListener("visibilitychange", onHide);
  }, []);
  // ONE QUESTION AT A TIME: asking one lift closes the other. A lift that is
  // out keeps its line, "Sending…", until it is answered
  const question = (of: Action): Ask => {
    // THE IDS COME FROM A STATUS OR THERE IS NO QUESTION: without one the lift
    // would go out without names, and end stops nobody was shown
    const can = statusAt > 0;
    const mine = can && ask?.of === of && ask.shown === shown(of) ? ask : null;
    // under TRADING_KILL `kill_until` is five minutes from now, at every read:
    // such an end is not said to be an operator's
    const echo = of === "kill" && !(Date.parse(until.kill) > serverMs + 6 * 60_000);
    return {
      can, asking: pending.has(`${of}-lift`) || mine !== null,
      setAsking: (b) => setAsk((a) => (b ? !can ? a : { of, ids: ids[of], shown: shown(of) } : a?.of === of ? null : a)),
      ids: mine?.ids, count: ids[of]?.length ?? 0, until: echo ? null : until[of] || null,
    };
  };
  const sending = (["kill", "halt"] as const).filter((k) => pending.has(k)).map((k) => `Sending ${k.toUpperCase()}.`);
  const answered = [...new Set([otherOpen?.text, said?.text, lifted?.text])].filter(Boolean).join(" ");
  const [heard, setHeard] = useState("");
  if (heard !== answered) { setHeard(answered); setLapsed(null); }
  const spoken = armed && !pending.has(armed.action) ? `${armed.action.toUpperCase()} armed. Press again within 5 seconds to send.`
    : sending.length > 0 ? sending.join(" ")
      // not the old answer over again: that would sound like this press's own
      : lapsed ? `${lapsed.toUpperCase()} not sent.` : answered;
  return { said, setSaid, otherOpen, alerts, ack: () => setAcked(open), spoken, dropKillAnswer, armed, arm,
    // the length was for this press; one armed meanwhile keeps the length it shows
    disarm: (action) => {
      if (armedNow.current !== null && armedNow.current !== action) return;
      unarm(); setDur("day");
    }, pending, begin, end, dur, setDur,
    // with no status read at all, nothing could bring HALT back: never held
    // then, and never for longer than a status read counts as new
    haltMissing: statusAt > 0 && haltMissingAt !== null && haltMissingAt.statusAt === statusAt
      && serverMs - haltMissingAt.ms < STATUS_OLD_MS,
    setHaltMissing: (b) => setHaltMissingAt(b ? { statusAt, ms: serverMs } : null),
    haltLift: question("halt"),
    reset: () => { setAnswers(NO_ANSWERS); setLifted(null); unarm(); setLapsed(null); setAsk(null); setDur("day"); },
    lift: { recorded: "pending_stops" in d, outcome: lifted, setOutcome: setLifted, ...question("kill"),
      busy: pending.has("kill-lift"), begin: () => begin("kill-lift"), end: () => end("kill-lift") } };
}

const ARM_MS = 5_000;
/** a lift's question stays on screen this long */
const ASK_MS = 15_000;

/** minutes until the trading day ends, 1..1440; null when not sent, or when
 *  that end has passed (an old status): never a stop of one minute */
export function minutesToDayEnd(d: Obj, now: number): number | null {
  const ends = Date.parse(String(obj(d.trading_day)?.ends_at ?? ""));
  if (!Number.isFinite(ends) || ends <= now) return null;
  return Math.min(1440, Math.max(1, Math.ceil((ends - now) / 60_000)));
}

/** the operator halt the status route reports, if any */
export function operatorHalt(d: Obj, now: number): { served: boolean; active: boolean; until: string | null } {
  if (!("operator_halt" in d)) return { served: false, active: false, until: null };
  const h = obj(d.operator_halt);
  const until = typeof h?.until === "string" && h.until !== "" ? h.until : null;
  const t = until ? Date.parse(until) : NaN;
  const active = h?.active === true || (Number.isFinite(t) && t > now);
  return { served: true, active, until };
}

const RAILWAY = "set TRADING_KILL = true on Railway";
/** NOBODY KNOWS WHETHER IT WENT THROUGH. The pill alone is no proof: it also
 *  turns for a stop that is not saved, and then this page says "not saved" */
const LOOK = (NAME: string) => `Look at the first pill. If it is not ${
  NAME === "KILL" ? "KILL SET or KILLED" : "HALTED"}, or this page says 'not saved', press ${NAME} again.`;
/** the same before any status was read: there is no pill to look at */
const BLIND = (NAME: string) => `This page cannot show whether it holds. Press ${NAME} again, or ${RAILWAY}.`;
/** an answer's words where no pill is drawn */
export const blindWords = (t: string) => ["KILL", "HALT"].reduce((x, n) => x.replace(LOOK(n), BLIND(n)), t);
const unsure = (NAME: string, why: string) => `${NAME} NOT CONFIRMED: ${why}. ${LOOK(NAME)}`;

const offlineWords = (what: string) => `${what} NOT SENT: the trading app is offline, so nothing was changed. An order already resting on Kalshi stays there. Press again when the app is back.`;

/** what a failed halt lift says. Its own words: a lift that failed must not
 *  tell anyone to press until the page reads HALTED. */
function describeLiftFailure(status: number, body: unknown): string {
  if (saysBackendOffline(status, body)) return offlineWords("Halt lift");
  if (liftUnsure(status, body)) return LIFT_UNSURE;
  if (status === 401) return "Halt lift not sent: no operator token.";
  if (status === 403) return "Halt lift refused: token rejected. Nothing was changed.";
  return `Halt lift refused: HTTP ${status}.`;
}

/** what the halt lift's answer says. `recorded` and `names` as in describeLift
 *  (../TradingKillLift). Exported for tests. */
export function describeHaltLift(status: number, body: unknown, recorded = false, names: readonly string[] | null = null): Outcome {
  const b = obj(body) ?? {};
  const other = stopChanged("HALT", status, body, names);
  if (other) return other;
  if (status === 404 && b.available === false) return { ok: false, text: "Lifting the halt is not on this backend yet." };
  if (status < 200 || status >= 300 || typeof b.lifted !== "boolean") return { ok: false, text: describeLiftFailure(status, body) };
  const newer = obj(b.operator_halt);
  if (newer) {
    return { ok: false, text: `${b.lifted ? "Lifted, but another" : "Another"} operator halt holds until ${when(newer.until)}. Lift again to end it.` };
  }
  return { ok: true, text: b.lifted
    ? "Operator halt lifted. Buying is allowed again only where nothing else holds it (the kill, a loss halt, TRADING_KILL)."
    : names ? "No operator HALT was in force here. A stop this page did not show is not lifted."
    : recorded ? "No operator halt was in force here. The lift was saved, and ends any earlier halt another copy of the app still holds."
      : "Nothing to lift — no operator halt was in force." };
}

/** WHAT IS STILL TRUE OF THE LAST ANSWER (2026-12-22). "KILL set — until
 *  14:42" is said only while it is: not past its end, and not once a status
 *  read made after the answer says otherwise. If that read had shown the stop
 *  before, it ended early (lifted elsewhere, or lost), and that is said; if no
 *  read ever showed it, that is said too: it never took. */
export function answerNow(said: Said | null, d: Obj, statusAt: number, serverMs: number): Outcome | null {
  if (said && statusAt === 0 && blindWords(said.text) !== said.text) return { ok: false, text: blindWords(said.text) };
  if (said?.unsaved) return unsavedNow(said, said.unsaved, d, statusAt, serverMs);
  if (!said || !said.ok || !said.stop) return said;
  const { action, until } = said.stop;
  if (Date.parse(until) <= serverMs) return null;
  if (statusAt <= said.at || stopInForce(action, d, serverMs) !== false) return said;
  if (said.seen) return endedEarly(action);
  const NAME = action === "kill" ? "KILL" : "HALT";
  return { ok: false, text: `${NAME} NOT CONFIRMED: the newest status does not show it. Press ${NAME} again, or ${RAILWAY}.` };
}
const endedEarly = (action: Action): Outcome => {
  const NAME = action.toUpperCase();
  return { ok: false, text: `${NAME} HAS ENDED EARLY: the newest status no longer shows it. If you did not lift it, press ${NAME} again.` };
};
/** the end of a SAVED stop that lasts at least as long as `stop`, by this
 *  status; null when it shows none, or the stop still waits to be saved */
function recordedUntil(stop: { action: Action; until: string }, d: Obj): string | null {
  if (!("pending_stops" in d) || pendingStop(d, stop.action)) return null;
  const held = stop.action === "kill" ? d.kill_until : obj(d.operator_halt)?.until;
  // a second of slack: the two answers may round the same time differently
  return typeof held === "string" && Date.parse(held) >= Date.parse(stop.until) - 1_000 ? held : null;
}
/** a saved stop, by this status, that lasts to `end`. A minute of slack: that
 *  end was reckoned here, before the press was on its way */
function lastsUntil(action: Action, end: string, d: Obj): boolean {
  if (pendingStop(d, action) || (action === "kill" && (d.kill !== true || killUnread(d)))) return false;
  const held = action === "kill" ? d.kill_until : obj(d.operator_halt)?.until;
  return typeof held === "string" && Date.parse(held) >= Date.parse(end) - 60_000;
}
/** the answer to a stop that was not saved, as the newest status has it: still
 *  waiting, saved since (a tick writes it), overtaken by a kill, or gone */
function unsavedNow(said: Said, stop: { action: Action; until: string }, d: Obj, statusAt: number, serverMs: number): Outcome | null {
  if (Date.parse(stop.until) <= serverMs) return null;
  if (statusAt <= said.at || !("pending_stops" in d)) return said;
  const waits = pendingStop(d, stop.action);
  if (waits) return waits.outlasted ? { ok: true, unsaved: stop, text: shorterWords(stop.action) } : said;
  const NAME = stop.action === "kill" ? "KILL" : "HALT";
  const held = recordedUntil(stop, d);
  if (held) return { ok: true, text: `${NAME} is saved now. It holds until ${whenShort(held, serverMs)}.` };
  // saved once: over early, unless another one holds
  if (said.seen) return stopInForce(stop.action, d, serverMs) === false ? endedEarly(stop.action) : null;
  // a kill that cannot be read is no proof either way
  if (killUnread(d) || typeof d.kill !== "boolean" || (stop.action === "kill" && stopInForce("kill", d, serverMs) === null)) return said;
  if (d.kill) {
    return { ok: false, text: `Your ${NAME} press was not saved, but a kill is in force now (TRADING_KILL or another press). If you set TRADING_KILL, you are done.` };
  }
  return { ok: false, text: `${NAME} IS GONE: it was never saved and the app does not show it now. Press ${NAME} again, or ${RAILWAY}.` };
}
/** is the operator's stop in force, by this status? null = it does not say.
 *  AN APP THAT HAS JUST STARTED says `kill: false` until its first tick has
 *  read the journal, while `kill_until` already names the kill's end: such a
 *  kill is not over */
function stopInForce(action: Action, d: Obj, serverMs: number): boolean | null {
  if (action === "kill") {
    return d.kill === true ? true : d.kill !== false || Date.parse(String(d.kill_until ?? "")) > serverMs ? null : false;
  }
  const h = operatorHalt(d, serverMs);
  return h.served ? h.active : null;
}

/** what an answer says, in plain words. Exported for tests. */
export function describeEmergency(action: Action, status: number, body: unknown): Outcome & { missing?: boolean } {
  const b = obj(body) ?? {};
  const NAME = action === "kill" ? "KILL" : "HALT";
  if (status >= 200 && status < 300) {
    const until = [b.until, b.kill_until, b.halt_until, obj(b.operator_halt)?.until]
      .find((x): x is string => typeof x === "string" && x !== "") ?? null;
    // SET ONLY WHEN THE BACKEND NAMES ITS END: a 200 that says ok:false, or
    // whose body could not be read, is not a stop
    if (b.ok === false || !until) {
      return { ok: false, text: unsure(NAME, "the answer named no end time") };
    }
    // an earlier press may outlast this one (`this_until`, 2026-12-22)
    const mine = typeof b.this_until === "string" && Date.parse(b.this_until) < Date.parse(until) ? b.this_until : null;
    const set = !mine ? `${whenShort(until)}. Saved. ${action === "kill"
      ? "The trader's next tick cancels its resting orders and places nothing."
      : "The trader's next tick cancels its resting buys; no new buy goes out."}`
      : b.source === "pending" ? `${whenShort(mine)}. Saved. An earlier, longer one (until ${whenShort(until)}) is not saved yet.`
        : `${whenShort(until)}: an earlier, longer one holds. This press is saved until ${whenShort(mine)}.`;
    return { ok: true, stop: { action, until }, text: `${NAME} set — until ${set}` };
  }
  if (status === 404 && b.available === false) {
    return { ok: false, missing: true, text: `${NAME} was NOT set. Press ${NAME} again in a minute, or ${RAILWAY}. The app is restarting or too old.` };
  }
  // the edge answered for a stopped app: the press never reached it
  if (saysBackendOffline(status, body)) return { ok: false, text: offlineWords(NAME) };
  if (status === 401) return { ok: false, text: `${NAME} not sent: no operator token.` };
  if (status === 403) return { ok: false, text: `${NAME} NOT SET: the operator token was refused. S${RAILWAY.slice(1)}.` };
  if (status === 503 && b.error === "not_confirmed") {
    const until = obj(b.pending)?.until;
    if (typeof until !== "string") {
      return { ok: false, text: `${NAME} DID NOT WORK: nothing is stopped. S${RAILWAY.slice(1)} now.` };
    }
    return { ok: false, unsaved: { action, until }, text: action === "kill"
      ? `KILL IS NOT SAVED. Press KILL once more now. Still not saved? S${RAILWAY.slice(1)}. It holds until ${whenShort(until)}, but a restart of the app loses it.`
      : `HALT IS NOT SAVED. Press HALT once more now. Still not saved? Press KILL, or ${RAILWAY}. ${PENDING_HALT_WORDS}` };
  }
  if (status === 409 && b.error === "not_in_force") {
    return { ok: false, text: `${NAME} IS NOT ON: a lift was pressed after it. Press ${NAME} again.` };
  }
  return { ok: false, text: unsure(NAME, status === 504 ? "no answer in time" : `the app answered with error ${status}`) };
}

/** a real 44 px target, not only a wider hit area around a small one */
const TALL = "min-h-11 min-w-11 touch-manipulation";
const RED = "min-h-11 min-w-16 touch-manipulation rounded-md border px-3 py-1 text-[12.5px] font-semibold tracking-[0.04em] outline-none transition-colors focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-40 aria-disabled:cursor-not-allowed aria-disabled:opacity-40";

function EmergencyButton({ action, minutes, now: serverMs, length, token, onDone, disabledWhy, testid, memory }: {
  memory: EmergencyMemory;
  action: Action; minutes: number | null; /** the backend's clock */ now: number; /** how long, on the button itself */ length: string; token: string; onDone: (o: Outcome & { missing?: boolean }) => void;
  disabledWhy: string | null; testid: string;
}) {
  const NAME = action === "kill" ? "KILL" : "HALT";
  const armedAt = memory.armed?.action === action ? memory.armed.at : null;
  const busy = memory.pending.has(action);
  const [now, setNow] = useState(0);
  useEffect(() => {
    if (armedAt === null) return;
    const t = setInterval(() => setNow(performance.now()), 200);
    return () => clearInterval(t);
  }, [armedAt]);
  const left = armedAt === null ? 0 : Math.min(5, Math.max(1, Math.ceil((ARM_MS - (now - armedAt)) / 1000)));
  const send = async () => {
    if (!memory.begin(action)) return;
    const wanted = new Date(serverMs + (minutes ?? 0) * 60_000).toISOString();
    let o: Outcome & { missing?: boolean };
    try {
      const r = await fetch(`/api/ops/trading-${action}`, {
        method: "POST", cache: "no-store",
        headers: { "x-admin-token": token, "content-type": "application/json" },
        body: JSON.stringify({ minutes }),
        // a phone that lost its signal must not sit on "Sending…"
        signal: AbortSignal.timeout(SEND_MS),
      });
      let body: unknown = null;
      try { body = await r.json(); } catch {
        /* SWALLOWED(emergency:post-body-parse) — registered in
           e2e/missing-is-not-zero.spec.ts with its closes_when. */
      }
      o = describeEmergency(action, r.status, body);
    } catch {
      /* SWALLOWED(emergency:post-no-answer) — registered in
         e2e/missing-is-not-zero.spec.ts with its closes_when. */
      o = { ok: false, text: unsure(NAME, "no answer came back") };
    }
    memory.end(action);
    memory.disarm(action);
    onDone(o.ok || o.unsaved ? o : { ...o, wanted });
  };
  const press = () => {
    if (busy || disabledWhy || minutes === null) return;
    if (armedAt === null) { const n = performance.now(); memory.arm(action, n); setNow(n); return; }
    void send();
  };
  const armed = armedAt !== null;
  return (
    <button type="button" data-testid={testid} data-armed={armed || undefined}
      disabled={!busy && (!!disabledWhy || minutes === null)} aria-disabled={busy || undefined} onClick={press}
      aria-describedby={`${testid}-what`}
      className={`${RED} ${armed ? "border-neg bg-neg text-white hover:bg-neg/90" : "border-neg/70 bg-neg/10 text-neg hover:bg-neg/20"}`}>
      {busy ? `Sending ${NAME}…` : armed ? `Confirm ${NAME} ${length} · ${left}` : NAME}
    </button>
  );
}

/** the halt's lift: inline Confirm / Cancel, like the kill's */
function HaltLift({ token, onDone, memory, idp }: {
  token: string; onDone: (o: Outcome) => void; memory: EmergencyMemory; idp: string;
}) {
  const { asking, setAsking, can, ids, count, until } = memory.haltLift;
  const busy = memory.pending.has("halt-lift");
  // ending a halt RAISES risk: the second factor rides along (2026-12-20);
  // KILL and HALT themselves lower it and never carry it
  const [secret, setSecret] = useTradingSecret();
  const lift = async () => {
    const unsent = secretNotSent(secret);
    if (unsent) { setAsking(false); onDone({ ok: false, text: unsent }); return; }
    // the ids of the question he answers, never of a newer status
    if (ids === undefined || !memory.begin("halt-lift")) return;
    const names = liftBody(ids);
    let o: Outcome;
    try {
      const r = await fetch("/api/ops/trading-halt-lift", { method: "POST", cache: "no-store",
        headers: { "x-admin-token": token, ...names.headers, ...secondFactorHeader(secret) },
        body: names.body, signal: AbortSignal.timeout(SEND_MS) });
      let body: unknown = null;
      try { body = await r.json(); } catch {
        /* SWALLOWED(emergency:lift-body-parse) — registered in
           e2e/missing-is-not-zero.spec.ts with its closes_when. */
      }
      const sf = secondFactorRefusal(r.status, body, secret.trim() !== "");
      o = sf ? { ok: false, text: sf } : describeHaltLift(r.status, body, memory.lift.recorded, ids);
    } catch {
      /* SWALLOWED(emergency:lift-no-answer) — registered in
         e2e/missing-is-not-zero.spec.ts with its closes_when. */
      o = { ok: false, text: LIFT_UNSURE };
    }
    memory.end("halt-lift");
    setAsking(false);
    // used once: the next lift asks for it again
    if (o.ok) setSecret("");
    onDone(o);
  };
  return !asking ? (
    <button type="button" data-testid={`${idp}halt-lift`} disabled={!can} title={can ? undefined : NO_LIFT_NOW} onClick={() => setAsking(true)}
      className={`${TALL} rounded-md border border-warn/60 px-2.5 py-1 text-[12.5px] text-warn disabled:opacity-40 outline-none hover:bg-warn/10 focus-visible:ring-2 focus-visible:ring-accent`}>
      Lift operator halt
    </button>
  ) : (
    <span className="inline-flex flex-wrap items-center gap-2">
      <span className="text-[12.5px] text-ink-hi">{count > 1 ? liftAll("HALT", count, until) : "Lift the operator halt?"}</span>
      <ConfirmLift of="HALT" testid={`${idp}halt-lift-confirm`} busy={busy} onConfirm={() => void lift()} />
      <button type="button" disabled={busy} onClick={() => setAsking(false)}
        className={`${TALL} rounded-md border border-tc-line-strong px-2.5 py-1 text-[12.5px] text-ink-mid outline-none hover:bg-tc-hover focus-visible:ring-2 focus-visible:ring-accent`}>
        Cancel
      </button>
    </span>
  );
}

/** KILL and HALT with their duration, their answers and the halt's lift */
export function EmergencyControls({ d, token, onDone, now, memory, idp = "", unread = false, bare = false }: {
  /** no console around it: KILL and HALT first, the lengths below them, and
   *  no word about a pill that is not drawn */
  bare?: boolean;
  /** the last good status read is over 45 s old: words only, no control */
  unread?: boolean;
  /** what this copy's ids start with: "" in the Safety panel, "menu-" in
   *  the rail's menu, so no id is on the page twice */
  idp?: string;
  d: Obj; token: string; onDone: () => void; /** the backend's clock */ now: number; memory: EmergencyMemory;
}) {
  const { said, setSaid, otherOpen, haltMissing, setHaltMissing, setDur } = memory;
  const today = minutesToDayEnd(d, now);
  // "until end of today" chosen before, and no such time now: 24 hours, never
  // a KILL that is held back without a word
  const dur = memory.dur === "today" && today === null ? "day" : memory.dur;
  const minutes = dur === "hour" ? 60 : dur === "day" ? 1440 : today;
  const halt = operatorHalt(d, now);
  const haltWhy = !halt.served || haltMissing ? "not on this backend yet" : null;
  const tokenWhy = token.trim() === "" ? "no operator token"
    : cannotBeSent(token) ? `the operator token has a character that cannot be sent: clear the field and paste it again, or ${RAILWAY}` : null;
  const done = (o: Outcome & { missing?: boolean }, action: Action) => {
    if (o.missing && action === "halt") setHaltMissing(true);
    setSaid(o, action);
    // a lift's old "no kill is in force" must not sit beside a new stop; that
    // the kill's lift is NOT CONFIRMED stays, unless a new KILL answers it
    if (action === "kill" || memory.lift.outcome?.ok) memory.lift.setOutcome(null);
    onDone();
  };
  const length = dur === "hour" ? "1 h" : dur === "day" ? "24 h" : `${Math.floor((today ?? 0) / 60)} h ${(today ?? 0) % 60} m`;
  const opts: [Dur, string, boolean][] = [
    ["hour", "1 hour", true],
    ["today", today === null ? "until end of today (day not sent)" : `until end of today (${Math.floor(today / 60)}h ${today % 60}m)`, today !== null],
    ["day", "24 hours", true],
  ];
  const lengths = (
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <span className="inline-flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-[0.08em] text-ink-low">
          Emergency
          <Info label="the emergency buttons" testid={`${idp}emergency-info`}>
            <span id={`${idp}emergency-kill-what`} className="block"><b className="text-ink-hi">KILL — stop everything.</b> Cancels every resting agent order and places nothing until it ends or is lifted.</span>
            <span id={`${idp}emergency-halt-what`} className="mt-1 block"><b className="text-ink-hi">HALT — stop buying, keep protecting.</b> No new buys, resting buys cancelled, positions held, protective sells continue (if the halt cannot be saved, protective sells are withdrawn too).</span>
            <span className="mt-1 block">Press once to arm, again within 5 s to send. Neither can lift or override TRADING_KILL on Railway.</span>
          </Info>
        </span>
        <fieldset className="flex flex-wrap items-center gap-1" aria-label="how long">
          {opts.map(([k, label, ok]) => (
            // THE LABEL IS THE TARGET (the touch floor reads a 13 px native radio
            // as too small): the radio is visually hidden, still focused and
            // read; the label wears the choice and the focus ring
            <label key={k} data-testid={`${idp}emergency-dur-${k}`} data-checked={dur === k || undefined}
              className={`relative flex min-h-11 touch-manipulation cursor-pointer items-center rounded-md border px-2 py-0.5 text-[11.5px] has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-accent ${
              dur === k ? "border-accent/60 text-ink-hi" : "border-tc-line text-ink-mid"} ${ok ? "" : "cursor-not-allowed opacity-40"}`}>
              <input type="radio" name={`${idp}emergency-duration`} value={k}
                checked={dur === k} disabled={!ok} onChange={() => setDur(k)}
                className="pointer-events-none absolute h-px w-px opacity-0" />
              {label}
            </label>
          ))}
        </fieldset>
      </div>
  );
  return (
    <div data-testid={`${idp}emergency`} className="space-y-2">
      {!bare && lengths}
      <div className="flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center gap-1.5">
          <EmergencyButton action="kill" now={now} minutes={minutes} length={length} token={token} testid={`${idp}emergency-kill`} memory={memory}
            disabledWhy={tokenWhy} onDone={(o) => done(o, "kill")} />
          <span className="text-[11.5px] text-ink-low">stop everything</span>
        </span>
        <span className="inline-flex items-center gap-1.5">
          <EmergencyButton action="halt" now={now} minutes={minutes} length={length} token={token} testid={`${idp}emergency-halt`} memory={memory}
            disabledWhy={haltWhy ?? tokenWhy} onDone={(o) => done(o, "halt")} />
          <span data-testid={`${idp}emergency-halt-note`} className={`text-[11.5px] ${haltWhy ? "text-warn" : "text-ink-low"}`}>
            {haltWhy ? `◆ HALT ${haltWhy}` : "stop buying, keep protecting"}
          </span>
        </span>
        {tokenWhy && <span className="text-[11.5px] text-warn">◆ {tokenWhy}</span>}
      </div>
      {memory.lift.count > 1 && (
        // a shorter new one changes neither the pill nor the end
        <p data-testid={`${idp}emergency-kill-count`} className="text-[12px] text-neg">
          ■ {memory.lift.count} KILLS ACTIVE{memory.lift.until ? `, the longest · until ${when(memory.lift.until, true)}` : ""}{unread ? " (old)" : ""}
        </p>
      )}
      {!memory.lift.can && !bare && <p data-testid={`${idp}lift-needs-status`} className="text-[12px] text-ink-low">{NO_LIFT_NOW}</p>}
      {halt.active && (
        <div className="flex flex-wrap items-center gap-2 text-[12px]">
          <span data-testid={`${idp}emergency-halt-active`} className="text-neg">■ {memory.haltLift.count > 1 ? `${memory.haltLift.count} HALTS ACTIVE` : "HALT ACTIVE"}{memory.haltLift.count > 1 && halt.until ? ", the longest" : ""}{halt.until ? ` · until ${when(halt.until, true)}` : ""}{unread ? " (old)" : ""}</span>
          <HaltLift token={token} memory={memory} idp={idp} onDone={(o) => { setSaid(o, "halt"); onDone(); }} />
        </div>
      )}
      {(["kill", "halt"] as const).map((k) => {
        const p = pendingStop(d, k);
        // not while the last answer, just below, says the same
        if (!p || said?.unsaved?.action === k || otherOpen?.unsaved?.action === k) return null;
        const NAME = k === "kill" ? "KILL" : "HALT";
        return (
          <p key={k} data-testid={`${idp}emergency-${k}-pending`} className="text-[12.5px] leading-snug text-warn">
            ◆ {unread ? "(old) " : ""}{p.outlasted ? shorterWords(k)
              : `${NAME} is not saved yet. A restart loses it. Press once more, or ${RAILWAY}.${k === "halt" ? ` ${PENDING_HALT_WORDS}` : ""}`}
          </p>
        );
      })}
      <StopAnswers memory={memory} idp={idp} bare={bare} />
      {bare && lengths}
    </div>
  );
}

/** what the last presses answered. Read out by the page's one live region
 *  (pages/ops/trading.tsx), not by each copy */
export function StopAnswers({ memory, idp = "", bare = false }: { memory: EmergencyMemory; idp?: string; bare?: boolean }) {
  const { said, otherOpen } = memory;
  const words = (t: string) => (bare ? blindWords(t) : t);
  return (
    <>
      {otherOpen && (
        <p data-testid={`${idp}emergency-${otherOpen.about}-open`}
          className="rounded-md border border-warn/40 px-3 py-1.5 text-[12.5px] leading-snug text-warn">
          {words(otherOpen.text)}
        </p>
      )}
      {said && (
        <p data-testid={`${idp}emergency-result`} data-ok={said.ok ? "true" : "false"}
          className={`rounded-md border px-3 py-1.5 text-[12.5px] leading-snug ${said.ok ? "border-tc-line-strong text-ink-hi" : "border-warn/40 text-warn"}`}>
          {words(said.text)}
        </p>
      )}
    </>
  );
}
