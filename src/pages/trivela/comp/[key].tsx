// One page for every viewer competition — Champions League, Leagues Cup,
// ASEAN Championship.
//
// Five more were served here until 2026-08-24, when the operator retired
// Conference League, Europa League, Brasileirão, Liga Profesional
// Argentina and USL Championship. This page needed no per-competition
// edit for that: the registry is the backend's, and a retired key now
// answers 404 with the reason, which the not-served state below renders
// instead of retrying an outage that will never end.
//
// Deliberately ONE page rather than eight. The three league match pages in
// this repo are the cautionary tale: copied per league, they drifted apart
// on fee arithmetic and only one of them is correct. Everything that varies
// between these competitions — display name, accent, Kalshi series, and the
// reason there is no model — is served by the backend registry.
//
// These are NOT the league hubs. Those centre a model's odds board; this
// centres the market and the cross-league strength read, and states the
// missing model with the numbers behind it, because an empty odds board
// with no explanation is what reads as broken.
import Head from "next/head";
import Seo, { useCanonicalPath } from "../../../components/Seo";
import { useRouter } from "next/router";
import { useState } from "react";
import { usePoll } from "../../../lib/usePoll";
import { failedAnswer } from "../../../lib/retryAfter";
import { failureOf, NEVER_ANSWERED } from "../../../lib/httpFailure";
import FieldAxes, { Ratings } from "../../../components/FieldAxes";
import ErrorBoundary from "../../../components/ErrorBoundary";
import { fetchRatings } from "../../../lib/fieldApi";
import { RatingsAsOfLine } from "../../../components/RatingsAsOf";

import { ARCHIVE, ArchiveMenu } from "../../../components/ArchiveMenu";
import { RouteProgress, TopBar } from "../../../components/chrome";
import { Eyebrow, Reveal } from "../../../components/ui";
import MarketVsRead, { MarketVsReadInline, type MarketVsReadData }
  from "../../../components/MarketVsRead";
import TournamentView from "../../../components/TournamentView";
import { hueOf } from "../../../lib/leagueHue";
import { shortClubPair } from "../../../lib/clubName";
import { shareChips } from "../../../lib/pointsShare";
import { TZ, dayLabel, groupByDay } from "../../../lib/matchday";

type SideRating = {
  club?: string; rated?: boolean; reason?: string; reason_words?: string;
  rating?: number; source?: string; provider_rank?: number | null;
  country?: string | null; match_tier?: string;
};
type Strength = {
  available?: boolean;
  expected_points_share?: { home: number; away: number } | null;
  rating_difference?: number | null; elo_difference?: number | null;
  pair_confidence?: string; source?: string;
  home?: SideRating; away?: SideRating;
};
type Fixture = {
  fixture_id: number; kickoff_utc?: string; status?: string;
  status_long?: string; elapsed?: number | null; round?: string | null;
  venue?: string | null;
  home: { name?: string; crest?: string | null };
  away: { name?: string; crest?: string | null };
  goals?: { home: number | null; away: number | null };
  strength?: Strength;
  market_vs_read?: MarketVsReadData | null;
  kalshi_event?: string | null;
  meaning?: {
    round?: string | null;
    tie?: { leg?: number; first_leg?: string; means?: string };
    stakes?: { means?: string; format?: string;
               home?: { played?: number; w?: number; d?: number;
                        d_shootout?: number;
                        l?: number; points?: number | null;
                        points_range?: number[] | null };
               away?: { played?: number; w?: number; d?: number;
                        d_shootout?: number;
                        l?: number; points?: number | null;
                        points_range?: number[] | null } };
  } | null;
  news?: { absences?: unknown[]; status?: string } | null;
  weather?: { available?: boolean; place?: string;
              temperature_c?: number;
              precipitation_probability_pct?: number;
              wind_speed_kmh?: number } | null;
};
type Payload = {
  display?: string; accent?: string; count?: number;
  with_strength_read?: number; finished_hidden?: number;
  fixtures?: Fixture[]; framing?: string;
  model?: { state?: string; why?: string; instead?: string;
            note?: string | null };
  strength_notes?: { estimate_class?: string; estimate_meaning?: string };
  /** whether /api/comp/{key}/tournament serves this competition */
  tournament_surface?: boolean;
};
type Markets = {
  status?: string; series?: string; means?: string;
  listed_events?: number; tradeable_events?: number;
};

/** API-Football's in-play short statuses beyond the two halves: a cup
 *  knockout in extra time (ET), at the break before it (BT) or in its
 *  shootout (P) is live, not a kickoff still to come. */
const LIVE_STATUS: Record<string, string> = {
  "1H": "LIVE", "2H": "LIVE", HT: "LIVE", LIVE: "LIVE", INT: "LIVE",
  ET: "LIVE ET", BT: "ET BREAK", P: "PENS",
};

function when(f: Fixture) {
  const live = f.status ? LIVE_STATUS[f.status] : undefined;
  if (live) {
    return f.status === "BT" || f.status === "P"
      ? live : `${live} ${f.elapsed ?? ""}'`;
  }
  if (!f.kickoff_utc) return "";
  const d = new Date(f.kickoff_utc);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleTimeString("en-US", {
    timeZone: TZ,
    hour: "numeric", minute: "2-digit",
  });
}

/** The read, or the NAMED reason there is none. Each percentage carries its
 *  own club — a bare "64% / 36%" does not say which side is which. */
function Read({ s, home, away }: {
  s?: Strength; home?: string; away?: string;
}) {
  const e = s?.expected_points_share;
  if (!e) {
    const why = s?.home?.rated === false ? s?.home?.reason : s?.away?.reason;
    return (
      <span className="font-mono text-[10px] text-ink-faint"
        title={s?.home?.reason_words || s?.away?.reason_words || ""}>
        {why === "name_ambiguous" ? "ambiguous name"
          : why === "provider_request_failed" ? "ratings unread" : "no read"}
      </span>
    );
  }
  const hi = e.home >= e.away;
  const pct = shareChips(e.home, e.away);
  const label = shortClubPair(s?.home?.club || home, s?.away?.club || away);
  const d = s?.rating_difference ?? s?.elo_difference;
  return (
    <span className="whitespace-nowrap font-mono text-[10px]">
      <span className={hi ? "text-accent" : "text-ink-low"}>
        {label.home} {pct.home}%
      </span>
      <span className="px-1 text-ink-faint">·</span>
      <span className={!hi ? "text-accent" : "text-ink-low"}>
        {pct.away}% {label.away}
      </span>
      {typeof d === "number" && (
        <span className="pl-1.5 text-ink-faint">
          Δ{d > 0 ? "+" : ""}{d.toFixed(0)}
        </span>
      )}
    </span>
  );
}

/* ONE MOUNT PER COMPETITION (2026-10-25). Next keeps this page mounted
   across a client-side change of `[key]` — the Archive menu's Link from
   `/comp/ucl` to `/comp/asean` is exactly that — so every piece of state
   below used to carry over: the last competition's payload drawn under
   the new URL (its title, fixtures and Kalshi count), its failed ratings
   read named as this one's, and a retired key's "not served" page that
   followed the reader to a served one. Keying the body by the
   competition makes a new key a new page, every state with it, instead
   of listing resets that the next added state would forget. */
export default function CompViewer() {
  const router = useRouter();
  const key = typeof router.query.key === "string" ? router.query.key : null;
  return <CompViewerBody key={key ?? ""} compKey={key} />;
}

function CompViewerBody({ compKey: key }: { compKey: string | null }) {
  // A finished competition served by this page (ASEAN) lives in the
  // Archive dropdown — so the dropdown must be HERE too, marking it
  // current, or the archive is a door that locks behind you.
  const archiveKey =
    key != null && ARCHIVE.some((a) => a.key === key) ? key : undefined;
  const [d, setD] = useState<Payload | null>(null);
  const [mk, setMk] = useState<Markets | null>(null);
  const [days, setDays] = useState(14);
  const [onlyRated, setOnlyRated] = useState(false);
  // NAMED, NOT A BOOLEAN (audit F10): the status and the backend's own
  // sentence, so a failed read says what failed.
  const [err, setErr] = useState<string | null>(null);
  // A key the backend does not serve is an answer, not a failed read, so
  // it is kept apart from `err`. Any later answer that is not a 404
  // clears it.
  const [gone, setGone] = useState<string | null>(null);
  /* THE CROSS-LEAGUE FIELD. Its own request, deliberately: it is a
     frozen artifact read and does not change on the 60s fixture poll,
     so it is read once per key and never on that interval. */
  const [rat, setRat] = useState<Ratings | null>(null);
  /* A FAILED READ IS NOT AN ABSENT FIELD. Rendering nothing here would
     say this competition has no cross-league rating, which is a claim
     about the measurement rather than about the request. */
  const [ratErr, setRatErr] = useState<string | null>(null);

  // THE FIXTURES AND THE BOOK, every 60s through lib/usePoll (audit F5):
  // never overlapping, paused in a hidden tab, backing off while they
  // fail. A 404 on the fixtures means this key is not served, and the
  // backend sends the reason in `detail`. It is asked again at the backed-
  // off pace rather than never (2026-12-21): a tab that met a 404 during a
  // deploy or an outage stayed "not served" until it was reloaded.
  usePoll(async (signal) => {
    if (!key) return "stop";
    const markets = fetch(`/api/comp/${key}/markets`, { signal })
      .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
      .then((j) => { if (!signal.aborted) setMk(j); })
      .catch(() => {
        /* SWALLOWED(comp:kalshi-market-counts) — registered in
           e2e/missing-is-not-zero.spec.ts with its closes_when. */
      });
    let r: Response;
    try {
      r = await fetch(`/api/comp/${key}/fixtures?days=${days}`, { signal });
    } catch {
      if (!signal.aborted) setErr(NEVER_ANSWERED);
      await markets;
      return "failed";
    }
    if (r.status === 404) {
      const body = await r.json().catch(() => null);
      const why = body && typeof body.detail === "string" ? body.detail : null;
      if (!signal.aborted) setGone(why || "this competition is not served here");
      return "failed";
    }
    if (!signal.aborted) setGone(null);
    if (!r.ok) {
      const why = await failureOf(r);
      if (!signal.aborted) setErr(why);
      await markets;
      return failedAnswer(r);
    }
    const j = await r.json();
    if (signal.aborted) return "stop";
    setD(j); setErr(null);
    await markets;
    return "ok";
  }, 60000, [key, days]);

  // ONE GOOD READ AND IT STOPS: a frozen artifact does not change on a
  // poll. A failed one is asked again, backing off, so the field comes
  // back with the rest of the page after an outage.
  usePoll(async (signal) => {
    if (!key) return "stop";
    /* THE FIELD IS READ THROUGH `fetchRatings`, NOT BY HAND.
       ------------------------------------------------------------------
       This was its own `fetch(...).then(r => r.ok ? r.json() : reject)`,
       and what that skipped is the guard `fieldApi` writes out in
       capitals: A 200 IS NOT A PAYLOAD. `r.json()` alone hands a literal
       `null` back TYPED as `Ratings`, so a backend answering `200 null`
       set `rat = null` with `ratErr = null` — and the two states this
       page is careful to keep apart everywhere else collapse into one.
       `FieldAxes` then hits `if (!data) return null` and THE WHOLE PANEL
       DISAPPEARS with no message: not "the field could not be read", not
       "nobody has measured this competition", just an absence where a
       table was, which is indistinguishable from a page that never had
       one.
       IT IS THE SAME PANEL AS THE PAGE NEXT DOOR. `/trivela/ratings`
       draws this component off this endpoint through this function; a
       viewer that reached it by a weaker route was one surface of one
       read holding itself to a lower standard than the other.
       AND THE SENTENCES COME WITH IT. `fetchRatings` names each failure
       in words the reader can act on — a dead connection, a non-JSON
       body, the backend's own `detail` — where this branch could only
       ever say "answered 503". `readFailure` in the component is written
       against those sentences. */
    try {
      const j = await fetchRatings(key, signal);
      if (signal.aborted) return "stop";
      setRat(j); setRatErr(null);
      return "stop";
    } catch (e) {
      if (signal.aborted) return "stop";
      setRatErr(e instanceof Error ? e.message
                                   : "the field read did not answer");
      return "failed";
    }
  }, 60000, [key]);

  const canonical = useCanonicalPath();
  const all = d?.fixtures || [];
  const shown = onlyRated ? all.filter((f) => f.strength?.available) : all;
  const ratedCount = all.filter((f) => f.strength?.available).length;
  const groups = groupByDay(shown
    .map((f) => ({ id: String(f.fixture_id), date: f.kickoff_utc || "", f }))
    .filter((x) => x.date));
  const byDesign = d?.model?.state === "no_model_by_design";
  /* THE HUE IS A REFERENCE, NOT A COLOUR. `accent` arrives as
     `var(--lg-{key}, var(--lg-cup))` — see Viewer.accent in the
     backend's src/competitions.py — so the value resolves against the
     one place the colour lives, the `--lg-*` tokens in globals.css.
     Before the payload lands there is nothing to resolve, and `hueOf`
     answers from those same tokens rather than from a fourth copy of a
     hex: the page opens on the competition's own light instead of
     flashing an unrelated blue and correcting itself. */
  const vars = {
    "--accent": d?.accent || hueOf(key ?? ""),
  } as React.CSSProperties;

  // A key the backend does not serve gets its own page rather than the
  // board with every panel empty. The old behaviour rendered "Loading",
  // a blank no-model card and a zero count, then re-fetched forever —
  // a permanent state wearing a transient one's clothes, which is the
  // empty-state rule this repo already applies to a missing prediction.
  if (gone) {
    return (
      <div style={vars} className="min-h-screen bg-bs font-sans text-ink-mid">
        <Head><title>Not served · market viewer · namson.dev</title></Head>
        <RouteProgress />
        <TopBar left={<ArchiveMenu current={archiveKey} />}
          back={{ href: "/trivela", label: "board" }}
          title="market viewer" />
        <main className="mx-auto max-w-5xl px-5 pb-24 pt-10">
          <Eyebrow>not served here</Eyebrow>
          <h1 className="mt-3 text-3xl font-semibold tracking-tight text-ink-hi">
            {String(key || "This competition")}
          </h1>
          <section className="mt-8 rounded-2xl border border-line bg-elev p-5">
            <p className="max-w-3xl text-sm leading-relaxed text-ink-low">
              {gone}
            </p>
          </section>
        </main>
      </div>
    );
  }

  return (
    <div style={vars} className="min-h-screen bg-bs font-sans text-ink-mid">
      <Seo title={`${d?.display || "Competition"} · market viewer · namson.dev`} path={canonical}
        description={`${d?.display || "A competition"}'s fixtures, Kalshi prices and a cross-league strength read. Observational, not advice.`} />
      <RouteProgress />
      <TopBar left={<ArchiveMenu current={archiveKey} />}
        back={{ href: "/trivela", label: "board" }}
        title={d?.display || "Competition"} />
      <main className="mx-auto max-w-5xl px-5 pb-24 pt-10">
        <Eyebrow>{(d?.display || String(key || "competition")).toLowerCase()} · viewer</Eyebrow>
        {/* A FAILED READ IS NOT A LOADING ONE (audit F10). The H1 said
            "Loading" for ever when the fixtures read failed; before a
            payload the page names the key it was asked for, and says
            that the read failed and how. */}
        <h1 className="mt-3 text-3xl font-semibold tracking-tight text-ink-hi">
          {d?.display || (err ? String(key || "Competition") : "Loading")}
        </h1>
        {err && !d && (
          <p data-testid="comp-read-failed" role="status"
            className="mt-4 rounded-xl border border-warn/40 bg-warn/5 px-4 py-3 text-[12px] leading-relaxed text-warn">
            The competition read failed: {err}. Nothing on this page is a
            claim about this competition until it answers — retrying, less
            often while it keeps failing.
          </p>
        )}
        {/* A REFRESH THAT FAILED IS NOT A PAGE THAT IS UP TO DATE — the
            match hub's rule (MatchHub `feed-stale`). The 60s poll keeps
            the last good payload when it fails, which is right, and this
            line is what says the fixtures below are held. */}
        {err && d && (
          <p data-testid="feed-stale" role="status"
            className="mt-4 rounded-xl border border-warn/40 px-4 py-2.5 font-mono text-[10px] leading-relaxed text-warn">
            the last refresh FAILED ({err}) — every fixture and count below
            is held from the previous successful fetch, not current.
            Retrying — less often while it keeps failing.
          </p>
        )}

        {/* The missing model, with the reason — and the two reasons are
            NOT the same claim. A cup can never support one; a league
            simply has not had one built. DRAWN ONLY OFF A PAYLOAD
            (audit F10): before one arrives, "no model · not built yet"
            would be a claim this page never read. */}
        {d && (
        <section className="mt-8 rounded-2xl border border-line bg-elev p-5">
          <Eyebrow tone="accent">
            {byDesign ? "no model · by design" : "no model · not built yet"}
          </Eyebrow>
          <p className="mt-3 max-w-3xl text-sm leading-relaxed text-ink-low">
            {d?.model?.why}
          </p>
          {d?.model?.note && (
            <p className="mt-2 max-w-3xl font-mono text-[10px] leading-relaxed text-ink-faint">
              {d.model.note}
            </p>
          )}
          <p className="mt-3 max-w-3xl text-[11px] leading-relaxed text-ink-faint">
            {d?.model?.instead}
          </p>
        </section>
        )}

        {/* THE CROSS-LEAGUE FIELD, directly under the "no model" block
            because it is what that block's `instead` sentence points at:
            the competition has no rating of its own, and this is the
            strength read used in its place. Above the fixtures, so a
            reader meets the field before the individual ties. */}
        {/* ITS OWN BOUNDARY: a shape the field cannot draw takes down
            the field, never the viewer around it (React unmounts the
            whole tree when a render throws). */}
        <ErrorBoundary resetKey={rat} fallback={() => (
          <section data-testid="field-axes-crashed"
            className="mt-8 rounded-2xl border border-warn/40 bg-warn/5 p-5">
            <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-warn">
              the field could not be drawn
            </p>
            <p className="mt-2 max-w-2xl text-[13px] leading-relaxed text-ink-low">
              The ratings read answered in a shape this page cannot draw.
              That is a fault in this page or the payload, not a claim
              that this competition has no cross-league rating.
            </p>
          </section>
        )}>
          <FieldAxes data={rat} error={ratErr} />
        </ErrorBoundary>
        {/* AS OF THE LAST FINISHED MATCH the field includes, live or
            frozen (Son, 2026-10-14). Nothing when the read sent no
            block — never a guessed date. */}
        {rat?.axes && rat.ratings_as_of && (
          <p className="mt-2"><RatingsAsOfLine asOf={rat.ratings_as_of} /></p>
        )}

        {/* WC26-style tournament surface — groups, bracket, champion
            forecast. Mounted once the fixtures read has settled, and asked
            only when that payload's `tournament_surface` flag is not
            false: the backend's registry says which competitions have
            one, so no per-competition frontend code, and ucl and
            leagues-cup no longer log a 404 on every load. A missing flag
            (older backend, failed fixtures read) still asks, and the 404
            switch decides. */}
        {key && (d || err) && (
          <TournamentView compKey={key} surface={d?.tournament_surface} />
        )}

        <div className="mt-8 flex flex-wrap items-center gap-3 font-mono text-[10px] uppercase tracking-wide">
          {/* MISSING IS NOT ZERO. This read `{d?.count ?? 0} upcoming`
              and `ratedCount` off an empty array, so a fixtures read
              that never landed printed "0 UPCOMING · 0 WITH A STRENGTH
              READ" — a count of the competition — directly above the
              line saying the fixtures were unavailable. The counts are
              a fact about a payload, so they are drawn only when there
              is a payload. */}
          {d ? (
            <span className="text-ink-faint">
              {d.count} upcoming · {ratedCount} with a strength read
              {d.finished_hidden ? ` · ${d.finished_hidden} finished hidden` : ""}
              {mk?.tradeable_events != null
                ? ` · ${mk.tradeable_events} tradeable on kalshi` : ""}
            </span>
          ) : (
            <span className="text-ink-faint">
              fixture counts not read
            </span>
          )}
          {/* state said, not only coloured (audit W10-A11Y-08) */}
          <button onClick={() => setOnlyRated((v) => !v)}
            aria-pressed={onlyRated}
            aria-label={`rated only — showing ${onlyRated
              ? `rated only · ${ratedCount}` : d ? `all ${d.count}` : "all"}`}
            className={`rounded-md border px-2 py-1 ${onlyRated
              ? "border-accent/50 text-accent" : "border-line text-ink-faint"}`}>
            {onlyRated ? `rated only · ${ratedCount}`
              : d ? `all ${d.count}` : "all"}
          </button>
          {[3, 7, 14, 30].map((n) => (
            <button key={n} onClick={() => setDays(n)}
              aria-pressed={days === n}
              aria-label={`${n} days`}
              className={`rounded-md border px-2 py-1 ${days === n
                ? "border-accent/50 text-accent" : "border-line text-ink-faint"}`}>
              {n}d
            </button>
          ))}
        </div>


        {groups.map(({ key: dk, list }) => (
          <Reveal key={dk}>
            <div className="mt-6">
              <div className="mb-2 flex items-baseline justify-between">
                <h2 className="font-mono text-[11px] uppercase tracking-[0.16em] text-accent">
                  {dayLabel(list[0].date)}
                </h2>
                <span className="font-mono text-[10px] uppercase tracking-wide text-ink-faint">
                  {list.length} {list.length === 1 ? "match" : "matches"}
                </span>
              </div>
              <div className="divide-y divide-line overflow-hidden rounded-xl border border-line">
                {list.map(({ f }) => (
                  <details key={f.fixture_id} className="group">
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3">
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm text-ink-hi">
                        {f.home?.name}{" "}
                        <span className="text-ink-faint">v</span>{" "}
                        {f.away?.name}
                      </div>
                      <div className="mt-0.5 truncate font-mono text-[10px] uppercase tracking-wide text-ink-faint">
                        {when(f)}
                        {/* round matters for a cup: most of a Conference
                            League season IS qualifying */}
                        {f.round ? ` · ${f.round}` : ""}
                        {f.venue ? ` · ${f.venue}` : ""}
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center text-right">
                      {!f.market_vs_read?.available && (
                        <Read s={f.strength} home={f.home?.name}
                          away={f.away?.name} />
                      )}
                      <MarketVsReadInline d={f.market_vs_read} />
                    </div>
                  </summary>
                  <div className="px-4 pb-4">
                    {/* what the match MEANS — derived context, never a
                        model input. Rendered ABOVE the numbers because
                        "second leg, trailing 3-1" changes how every
                        number below should be read. */}
                    {(f.meaning?.tie?.means || f.meaning?.stakes) && (
                      <div className="mt-3 rounded-xl border border-line bg-elev px-4 py-3">
                        {f.meaning?.tie?.means && (
                          <p className="text-sm leading-relaxed text-ink-mid">
                            {f.meaning.tie.means}
                          </p>
                        )}
                        {f.meaning?.stakes?.home && (() => {
                          // MISSING IS NOT ZERO, AND HERE THE ZERO WAS
                          // ARITHMETICALLY IMPOSSIBLE. A record with no
                          // points figure printed "0 pts" beside its own
                          // wins — "3W 1D 0L · 0 pts" — which no reader
                          // can reconcile with the numbers next to it,
                          // and which is a claim about a group table.
                          // Same for the draw count: `d` is ASEAN's key
                          // and `d_shootout` is Leagues Cup's, so a
                          // competition that sends neither was drawn as
                          // nil draws rather than as unread. Every part
                          // is now derived from the field that carries
                          // it, and an absent field says so.
                          const rec = (r?: { played?: number; w?: number;
                            d?: number; d_shootout?: number; l?: number;
                            points?: number | null;
                            points_range?: number[] | null }) => {
                            if (!r) return "no matches yet";
                            const draws = r.d ?? r.d_shootout;
                            const wdl = [
                              r.w != null ? `${r.w}W` : null,
                              draws != null ? `${draws}D` : null,
                              r.l != null ? `${r.l}L` : null,
                            ].filter(Boolean).join(" ");
                            const pts = r.points != null ? `${r.points} pts`
                              : r.points_range
                                ? `${r.points_range[0]}–${r.points_range[1]} pts`
                                : "points not published";
                            return wdl ? `${wdl} · ${pts}`
                              : `record not published · ${pts}`;
                          };
                          return (
                            <p className="font-mono text-[11px] leading-relaxed text-ink-low">
                              group phase · {shortClubPair(f.home?.name, f.away?.name).home}{" "}
                              {rec(f.meaning?.stakes?.home)}
                              <span className="px-1.5 text-ink-faint">·</span>
                              {shortClubPair(f.home?.name, f.away?.name).away}{" "}
                              {rec(f.meaning?.stakes?.away)}
                            </p>
                          );
                        })()}
                        {f.meaning?.stakes?.means && !f.meaning?.stakes?.home && (
                          <p className="font-mono text-[11px] text-ink-low">
                            {f.meaning.stakes.means}
                          </p>
                        )}
                        {f.meaning?.stakes?.format && (
                          <p className="mt-1.5 font-mono text-[10px] leading-relaxed text-ink-faint">
                            {f.meaning.stakes.format}
                          </p>
                        )}
                        {f.weather?.available && (
                          <p className="mt-1.5 font-mono text-[10px] leading-relaxed text-ink-faint">
                            kickoff weather · {f.weather.temperature_c}°C
                            {f.weather.precipitation_probability_pct != null &&
                              ` · rain ${f.weather.precipitation_probability_pct}%`}
                            {f.weather.wind_speed_kmh != null &&
                              ` · wind ${f.weather.wind_speed_kmh} km/h`}
                            {f.weather.place && ` · ${f.weather.place}`}
                          </p>
                        )}
                        {f.news && (f.news.absences?.length ?? 0) > 0 && (
                          <p className="mt-1.5 font-mono text-[10px] uppercase tracking-wide text-accent">
                            {f.news.absences?.length} reported absence(s) —
                            see match news
                          </p>
                        )}
                      </div>
                    )}
                    <MarketVsRead d={f.market_vs_read} s={f.strength} />
                  </div>
                  </details>
                ))}
              </div>
            </div>
          </Reveal>
        ))}

        {/* "NOTHING SCHEDULED" IS AN ANSWER, so it waits for one. */}
        {!groups.length && !err && (
          <p data-testid="comp-no-fixtures"
            className="mt-6 rounded-xl border border-line px-4 py-6 text-center font-mono text-[11px] uppercase tracking-wide text-ink-faint">
            {!d ? "reading fixtures…"
              : all.length ? "no fixture in this window has a strength read"
                : "no upcoming fixtures in this window"}
          </p>
        )}

        <details className="mt-10 rounded-xl border border-line bg-elev">
          <summary className="cursor-pointer px-4 py-3 font-mono text-[10px] uppercase tracking-[0.14em] text-ink-faint">
            what these numbers are, and are not
          </summary>
          <div className="space-y-2 px-4 pb-4 font-mono text-[10px] leading-relaxed text-ink-faint">
            <p>{d?.framing}</p>
            {d?.strength_notes?.estimate_meaning && (
              <p>{d.strength_notes.estimate_meaning}</p>
            )}
            <p>
              The strength read is an expected POINTS share with draws
              counted as half — not a win probability — from clubelo.com or
              worldclubratings.com, whichever covers both clubs. The two
              publish different expectation scales and are never mixed
              inside one pairing.
            </p>
            {mk?.listed_events != null && mk?.tradeable_events != null && (
              <p>
                Kalshi {mk.series} carries {mk.listed_events} events but only{" "}
                {mk.tradeable_events} have an open market; the rest are
                settled.
              </p>
            )}
          </div>
        </details>
      </main>
    </div>
  );
}
