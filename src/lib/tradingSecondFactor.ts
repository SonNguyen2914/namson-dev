// THE TRADING OPERATOR SECRET, ON THE CONSOLE'S SIDE (Son, 2026-12-20,
// security item 8).
//
// The backend's writes that RAISE the trader's risk — hand-over, careful
// `promote` / `competition_on`, lifting the kill, lifting the halt — need
// a second factor, TRADING_OPERATOR_SECRET, in `X-Trading-Operator-Secret`
// as well as the operator token. The operator types it into its own
// password field on /ops/trading (components/OperatorToken.tsx holds it,
// under the token's rules: React state only, never localStorage,
// sessionStorage, a cookie, the URL or a log; a reload forgets it).
//
// The console sends it ONLY on those presses, and the proxy forwards it
// only to its allowlist (lib/operatorRelay.ts SECOND_FACTOR_PATHS), so a
// risk-lowering press (kill, halt, take back, competition off) never
// carries it. A 403 that names the missing or wrong factor is said in
// plain words, not as "token rejected".
//
// This module is imported by client components: it holds no secret and
// reads nothing.

import { cannotBeSent } from "./consoleSend";

/** the request header the proxy reads (lower-case, as fetch sends it) */
export const SECOND_FACTOR_REQUEST_HEADER = "x-trading-operator-secret";

export const SECOND_FACTOR_MESSAGE = "This action needs the trading operator secret";

/** WHAT TO SAY INSTEAD OF SENDING, when the secret as typed cannot travel in
 *  a header (a curly quote or a hidden space from a copy); null when it can. */
export const secretNotSent = (secret: string): string | null => cannotBeSent(secret)
  ? "Not sent: the trading secret has a character that cannot be sent. Clear that field and paste it again. Nothing was changed."
  : null;

/** The header for a risk-raising press: the secret as typed, trimmed;
 *  nothing at all when none is held. */
export function secondFactorHeader(secret: string): Record<string, string> {
  const s = secret.trim();
  return s ? { [SECOND_FACTOR_REQUEST_HEADER]: s } : {};
}

/** When `status`/`body` is the backend's refusal for a missing or wrong
 *  second factor, the sentence to show; otherwise null. `held` says
 *  whether the tab held a secret when it pressed. */
export function secondFactorRefusal(status: number, body: unknown,
  held: boolean): string | null {
  if (status !== 403) return null;
  const b = typeof body === "object" && body !== null && !Array.isArray(body)
    ? body as Record<string, unknown> : {};
  const detail = typeof b.detail === "string" ? b.detail : "";
  if (!/x-trading-operator-secret|trading_operator_secret|second factor/i.test(detail)) {
    return null;
  }
  // the backend itself is not set up: no secret typed here would help
  if (/not set on this server|equals ADMIN_TOKEN/i.test(detail)) {
    return `${SECOND_FACTOR_MESSAGE} — and the backend is refusing every such action: ${detail}.`;
  }
  return held
    ? `${SECOND_FACTOR_MESSAGE} — the secret entered was not accepted. Nothing was changed.`
    : `${SECOND_FACTOR_MESSAGE} — enter it in the "trading secret" field beside the operator token. Nothing was changed.`;
}
