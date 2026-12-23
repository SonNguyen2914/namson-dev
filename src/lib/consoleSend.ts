/** HOW LONG A PRESS ON THE CONSOLE WAITS FOR ITS ANSWER: a phone that lost its
 *  signal must not sit on "Sending…" for ever. Longer than the proxy's own
 *  15 s (lib/suggesterProxy.ts), so its answer is the one that is read. */
export const SEND_MS = 20_000;

/** A LIFT NAMES THE STOPS IT ENDS: what its request carries. null = this
 *  backend sends no ids, so no body. An empty list is sent as one: "I was
 *  shown none" must never become a lift that names nothing and ends all. */
export const liftBody = (ids: readonly string[] | null): { headers: Record<string, string>; body?: string } =>
  ids === null ? { headers: {} }
    : { headers: { "content-type": "application/json" }, body: JSON.stringify({ stop_ids: ids }) };

/** A header value the browser refuses to send at all: the request fails
 *  before it leaves, so it must not read as "it may have gone through". */
export const cannotBeSent = (v: string): boolean =>
  [...v.trim()].some((c) => c > "\u00ff" || c === "\0" || c === "\r" || c === "\n");
