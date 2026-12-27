// Per-fixture SUGGESTION CARD proxy (card-v1, Phase B).
//
// The backend card route is keyed by the live plane's INTERNAL fixture
// id — GET /api/{competition}/card/{fixture_id} — but every frontend
// surface keys fixtures by ESPN event id. The one public resolver from
// an ESPN event id to the internal id is /api/news/fixture/{ref}, whose
// `resolved_fixture` names the fixture_id and its competition. So this
// route makes two backend reads: resolve, then fetch the card.
//
// An unresolvable or cross-competition reference fails EXPLICITLY with
// the reason in words (AGENTS.md: an ambiguous identity match must fail
// explicitly, never silently pick a fixture). The backend's own card
// statuses (404 unknown fixture, 503 plane dormant) pass through
// unchanged so the client can render the real status.
import { relayOffline } from "../../../../lib/backendOffline";
import type { NextApiRequest, NextApiResponse } from "next";
import { queryBreach, reachShared, readJson, relayJson, statusForUnreadableAnswer, timeoutAnswer } from "../../../../lib/suggesterProxy";

const COMPETITIONS = new Set(["mls-2026", "epl-2026", "la-liga-2026"]);

/** A hole in this route that is NOT closed, with the condition that
 *  closes it. Registered rather than quietly left, and registered
 *  rather than papered over with a wall this file cannot honestly
 *  build. */
export const CARD_PROXY_OPEN: Record<string, {
  finding: string; closes_when: string;
}> = {
  identity_guard_can_be_skipped_silently: {
    finding:
      "the wrong-fixture guard below reads "
      + "`JSON.parse(raw)?.card?.layers?.identity?.espn_event_id` and "
      + "compares it ONLY when that optional chain produces a truthy "
      + "value. Two different situations therefore pass the guard "
      + "without it ever running, and neither is distinguishable "
      + "from a card whose identity matched (a third, a body that is "
      + "not JSON, is refused by relayJson since 2026-12-21): the "
      + "backend moves or renames that path (card.py builds it at ONE "
      + "site, `\"espn_event_id\": fx.espn_event_id`); or the value is "
      + "null. A guard that is disabled by the very drift it exists to "
      + "survive is a guard that asserts presence rather than truth — "
      + "it went in because ONE transient wrong-fixture serve was "
      + "actually observed (event 761726 answering with fixture 144's "
      + "card, 5-match audit 2026-08-20), so a silent skip returns the "
      + "surface to the state that audit found. It is not closed here "
      + "because refusing on an absent key would 502 the card page on "
      + "a shape this route has never recorded off the emitter, and "
      + "guessing which absence is legitimate is how a plausible "
      + "hand-written contract gets written.",
    closes_when:
      "the card payload's identity block is RECORDED off "
      + "api/main.py's card emitter (as e2e/watched-strip.spec.ts's "
      + "fixtures were recorded, not written), so this route knows "
      + "whether `espn_event_id` can legitimately be absent or null on "
      + "a 200. If it cannot, the guard refuses on absence and this "
      + "record retires; if it can, the legitimate case is named here "
      + "and the guard refuses on every other absence.",
  },
};

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse
) {
  const competition = typeof req.query.competition === "string"
    ? req.query.competition : "";
  const eventId = typeof req.query.eventId === "string"
    ? req.query.eventId : "";
  if (req.method !== "GET" || !COMPETITIONS.has(competition)
      || !/^\d{1,12}$/.test(eventId)) {
    return res.status(404).json({ error: "unknown card route" });
  }
  // the card takes no query
  const route = `card/${competition}/${eventId}`;
  const bad = queryBreach(route, (req.url ?? "").split("?")[1] ?? "");
  if (bad) {
    return res.status(400).json({
      error: "invalid_parameter", reason: "invalid_parameter",
      detail: `${bad}. This refusal is authored here: no backend was contacted.`,
    });
  }
  try {
    const rg = await reachShared(
      `news/fixture/${eventId}`, `/api/news/fixture/${eventId}`);
    // a backend that did not answer in time is named as a timeout (504),
    // never as an unreachable one
    if (!rg.reached && rg.timedOut) {
      return res.status(504).json(timeoutAnswer());
    }
    if (!rg.reached) {
      return res.status(502).json({
        error: "Backend unreachable",
        reason: "backend_unreachable",
        detail: `the match could not be looked up (${rg.detail}); it may `
          + "still have a card",
      });
    }
    const rr = rg.res;
    if (relayOffline(res, rr)) return;
    if (!rr.ok) {
      return res.status(rr.status === 404 ? 404 : 502).json({
        error: `match ${eventId} could not be looked up (${rg.upstreamStatus})`,
      });
    }
    const rp = await readJson(rr);
    if (!rp.ok) {
      // AN ANSWER WE COULD NOT READ. Not "no such fixture" (that is the
      // 404 below, and it is a claim about the live plane) and not an
      // unreachable backend (that is the 502 above). The resolver's own
      // status travels as `upstream_status` so the three stay apart.
      //
      // THIS BRANCH IS ALWAYS 2xx: `!rr.ok` returned above it, so
      // `rr.status` here can only be a success code and
      // `res.status(rr.status)` shipped this error object under a 200
      // on every single occurrence — not a race, a certainty. A card
      // reader branching on `res.ok` took it for the card and read a
      // payload with no `card` key, which renders as a fixture with
      // nothing on it. statusForUnreadableAnswer computes the status
      // instead of this line choosing it.
      return res.status(statusForUnreadableAnswer(rr.status)).json({
        error: "resolver_response_not_json",
        reason: "backend_response_not_json",
        upstream_status: rr.status,
        detail: `${rp.why} — UNKNOWN whether match ${eventId} has a card`,
        body: rp.raw === null ? null : rp.raw.slice(0, 2000),
      });
    }
    const resolved = (rp.body as { resolved_fixture?: {
      fixture_id?: number; competition?: string | null } } | null)
      ?.resolved_fixture;
    if (!resolved?.fixture_id) {
      return res.status(404).json({
        error: `no card exists for match ${eventId}`,
      });
    }
    if (resolved.competition !== competition) {
      return res.status(404).json({
        error: `identity mismatch: match ${eventId} is in `
          + `${resolved.competition}, not ${competition}`,
      });
    }
    const cg = await reachShared(
      route, `/api/${competition}/card/${resolved.fixture_id}`);
    // a backend that did not answer in time is named as a timeout (504),
    // never as an unreachable one
    if (!cg.reached && cg.timedOut) {
      return res.status(504).json(timeoutAnswer());
    }
    if (!cg.reached) {
      return res.status(502).json({
        error: "Backend unreachable",
        reason: "backend_unreachable",
        detail: `the card for match ${resolved.fixture_id} was not read `
          + `(${cg.detail})`,
      });
    }
    const cr = cg.res;
    if (relayOffline(res, cr)) return;
    // Pass the backend's BYTES through untouched: content_hash is
    // sha256 over the backend's own serialization, and re-encoding here
    // (float formatting, accent escapes) made the hash unverifiable
    // from the dashboard (5-match audit, 2026-08-20). Parse a copy only
    // to guard identity.
    // BYTES, UNTOUCHED — content_hash is sha256 over the backend's own
    // serialization. A stream that breaks here is named for what it is:
    // the card route ANSWERED, and reporting it as unreachable would
    // send the dashboard a false sentence about the backend.
    let raw: string;
    try {
      raw = await cr.text();
    } catch (err) {
      return res.status(502).json({
        error: "Backend unreachable",
        reason: "backend_body_unreadable",
        upstream_status: cr.status,
        detail: `the backend answered ${cr.status}, but the card was cut `
          + `off (${String(err)}); it may exist`,
      });
    }
    if (cr.ok) {
      // The same audit caught ONE transient wrong-fixture serve (event
      // 761726 briefly answered with fixture 144's card). Whatever the
      // resolver race was, the card names its own espn_event_id — so
      // refuse loudly rather than hand the user another match's card.
      try {
        const espn = JSON.parse(raw)?.card?.layers?.identity
          ?.espn_event_id;
        if (espn && String(espn) !== eventId) {
          return res.status(502).json({
            error: `wrong card: asked for match ${eventId}, got ${espn}; `
              + "retry",
          });
        }
      } catch { /* not JSON: relayJson below names it */ }
      cg.held(req, res);
    }
    // CARD_PROXY_OPEN["identity_guard_can_be_skipped_silently"] applies
    // to the block above and is registered rather than closed here.
    // Always application/json; a body that is not JSON is wrapped, so
    // that case never reaches the caller as a card.
    return relayJson(res, cr, raw);
  } catch (err) {
    // Both backend reads on this route go through `reach`, so an
    // unreachable backend is answered above by name. Anything still
    // arriving here is this route's own bug and is labelled as one.
    return res.status(500).json({
      error: "proxy_route_failed",
      reason: "proxy_route_failed",
      detail: `this page's own server failed (${String(err)})`,
    });
  }
}
