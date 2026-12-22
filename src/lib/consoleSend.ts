/** HOW LONG A PRESS ON THE CONSOLE WAITS FOR ITS ANSWER: a phone that lost its
 *  signal must not sit on "Sending…" for ever. Longer than the proxy's own
 *  15 s (lib/suggesterProxy.ts), so its answer is the one that is read. */
export const SEND_MS = 20_000;
