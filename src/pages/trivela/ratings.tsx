// THE FIELD — namson.dev/trivela/ratings
//
// "create a stat page on the web, put in on the left upper side of the
//  web for me to check rankings and tier rankings anytime i need"
//                                          (operator, 2026-09-09)
//
// REBUILT 2026-09-23 TO THE DESIGN THE OPERATOR APPROVED — the artifact
// "The Pinned-Pass Field". The page used to draw ONE competition's field
// (`FieldAxes` over `/api/comp/{key}/ratings`, the Champions League by
// default). It now draws three things, behind one switch:
//
//   LEAGUES  every current-season club of the eight declared board
//            columns, on the union corpus at the pinned pass count —
//            GET /api/field/leagues
//   CUPS     the measured cup fields, ONE TABLE PER CUP — any number
//            selected, never merged, ranked or scaled against each
//            other, because no two share both a corpus and a pass
//            count — GET /api/field/cups
//   NATIONAL TEAMS (approved 2026-09-24) the four Championships
//            competitions, one table each on ONE SHARED AXIS, because all
//            four are cut from one national-team corpus at one pass
//            count — GET /api/field/nations. Read the first time the view
//            is shown, like the cups, so the other two never ask for it.
//
// `FieldAxes` and `fieldApi` are untouched and still serve the
// competition viewer and the board card; only this page's content moved.
// The component rules — ladder is data, one table one axis, rows ranked
// by value, bridges read first, a within-league read for one league —
// are written down beside the code that keeps them, in
// components/PinnedPassField.tsx.
//
// `?comp=` STILL WORKS, for any link made to the old page: a cup key (or
// an alias — `leaguescup` opens the field it shares with `campeones`)
// opens the Cups view with exactly that field selected.
//
// NOTHING HERE IS A RECOMMENDATION, and the page adds no verb the reader
// could act on. It shows; it does not decide.
import Seo from "../../components/Seo";
import { useRouter } from "next/router";
import { useCallback, useEffect, useRef, useState } from "react";

import { ArchiveMenu } from "../../components/ArchiveMenu";
import {
  CupsView, FLIP, FieldMode, LeaguesView, ModeSwitch, NationsView,
  sameClubTwoFields,
} from "../../components/PinnedPassField";
import { RatingsAsOfLine } from "../../components/RatingsAsOf";
import { Eyebrow } from "../../components/ui";
import {
  Collapse, NavChip, RouteProgress, SkeletonRows, TopBar,
} from "../../components/chrome";
import {
  CupFields, LeagueField, NationFields, countWord, fetchCupFields,
  fetchLeagueField, fetchNationFields, nationsSnapshot, shortSha,
} from "../../lib/fieldPageApi";

/** Where the last view is remembered. Browser storage is a per-viewer
 *  convenience here and nothing more: every read and write is guarded,
 *  and the page renders the same without it. */
const MODE_KEY = "field-page-mode";

type Read<T> = { data: T | null; error: string | null; loading: boolean };
const idle = <T,>(): Read<T> => ({ data: null, error: null, loading: false });

function ReadFailed({ what, error, testId }: {
  what: string; error: string; testId: string;
}) {
  return (
    <div data-testid={testId} className="mt-8 rounded-2xl border border-live/30 bg-live/5 p-5">
      <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-live">
        the {what} could not be read
      </p>
      <p className="mt-2 max-w-2xl font-mono text-[12px] leading-relaxed text-live">{error}</p>
      <p className="mt-2.5 max-w-2xl text-[13px] leading-relaxed text-ink-low">
        A failed read, not an empty list.
      </p>
    </div>
  );
}

/** THE BAKED NATIONAL FIELD, DRAWN ONLY UNDER A FAILED LIVE READ
 *  (cleanup D7). `nationsSnapshot()` is the home page's dated copy of
 *  GET /api/field/nations, trimmed to team and overall rating: no band,
 *  tier or floor. So it is a dated LIST under the failure, never the
 *  field, and it says so before a single number. Highest rating first,
 *  the field's own order; each competition folded, so the failure above
 *  stays the first thing read. */
function NationsSnapshotList() {
  const snap = nationsSnapshot();
  return (
    <section data-testid="nations-snapshot"
      className="mt-6 rounded-2xl border border-line p-5">
      <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-ink-faint">
        not live · from {snap.fetched}
      </p>
      <p className="mt-2 max-w-2xl text-[13px] leading-relaxed text-ink-low">
        The live read failed. These are the overall ratings
        of {snap.fetched}, not today&apos;s, without bands or tiers.
      </p>
      <div className="mt-4 space-y-2">
        {snap.competitions.map((c) => {
          const teams = [...c.teams].sort((a, b) =>
            b.elo - a.elo || a.team.localeCompare(b.team));
          return (
            <details key={c.key} data-testid="nations-snapshot-comp"
              data-comp={c.key} className="group">
              <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 text-[13px] text-ink-mid hover:text-ink-hi [&::-webkit-details-marker]:hidden">
                <span>{c.display}</span>
                <span className="font-mono text-[11px] text-ink-faint">
                  {countWord(teams.length)} teams
                </span>
              </summary>
              <ol className="mb-3 mt-1 max-w-md space-y-0.5 font-mono text-[12px] text-ink-mid">
                {teams.map((t, i) => (
                  <li key={t.team} className="flex justify-between gap-3">
                    <span><span className="text-ink-faint">{i + 1}.</span> {t.team}</span>
                    <span className="tabular-nums">{Math.round(t.elo)}</span>
                  </li>
                ))}
              </ol>
            </details>
          );
        })}
      </div>
    </section>
  );
}

export default function FieldPage() {
  const router = useRouter();
  const [mode, setMode] = useState<FieldMode>("leagues");
  const [flip, setFlip] = useState(0);
  const [leagues, setLeagues] = useState<Read<LeagueField>>(
    { data: null, error: null, loading: true });
  const [cups, setCups] = useState<Read<CupFields>>(idle);
  const [cupAsked, setCupAsked] = useState<string | null>(null);
  const [nations, setNations] = useState<Read<NationFields>>(idle);

  /* THE LAST VIEW, and `?comp=`, read once the router knows the query.
     In an effect, never in render: the server has no storage and no
     query, and the first client render must match it. */
  useEffect(() => {
    if (!router.isReady) return;
    const raw = router.query.comp;
    const comp = typeof raw === "string" && raw !== "" ? raw : null;
    let remembered: string | null = null;
    try { remembered = window.localStorage.getItem(MODE_KEY); } catch {
      /* SWALLOWED(field:mode-read) — registered in
         e2e/missing-is-not-zero.spec.ts with its closes_when. */
    }
    const t = setTimeout(() => {
      if (comp) { setCupAsked(comp); setMode("cups"); }
      else if (remembered === "cups" || remembered === "nations") {
        setMode(remembered);
      }
    }, 0);
    return () => clearTimeout(t);
  }, [router.isReady, router.query.comp]);

  useEffect(() => {
    const ac = new AbortController();
    const t = setTimeout(() => {
      void fetchLeagueField(ac.signal)
        .then((d) => { if (!ac.signal.aborted) setLeagues({ data: d, error: null, loading: false }); })
        .catch((e) => {
          if (ac.signal.aborted) return;
          setLeagues({ data: null, loading: false,
            error: e instanceof Error ? e.message : String(e) });
        });
    }, 0);
    return () => { clearTimeout(t); ac.abort(); };
  }, []);

  /* The cup read is fetched the first time the Cups view is shown, and
     not before: a page that opens on Leagues does not pay for it, and a
     cup artifact that fails cannot blank the league table. */
  /* THE FLAG IS THE REQUEST, not the loading state: a `loading` in the
     dependency would re-run this effect the moment the read began and
     its cleanup would abort the very read it had just started. So the
     read is started once, from a ref, and never torn down by its own
     progress. */
  const cupsStarted = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  useEffect(() => {
    if (mode !== "cups" || cupsStarted.current) return;
    cupsStarted.current = true;
    let fired = false;
    const t = setTimeout(() => {
      fired = true;
      setCups({ data: null, error: null, loading: true });
      void fetchCupFields()
        .then((d) => {
          if (mounted.current) setCups({ data: d, error: null, loading: false });
        })
        .catch((e) => {
          if (!mounted.current) return;
          setCups({ data: null, loading: false,
            error: e instanceof Error ? e.message : String(e) });
        });
    }, 0);
    /* Torn down before the timer fired (the view flipped straight back):
       nothing was asked, so the next visit may ask. Once it has fired the
       read is left to land — it is the same read either way. */
    return () => {
      if (!fired) { clearTimeout(t); cupsStarted.current = false; }
    };
  }, [mode]);

  /* THE NATIONAL READ, the same way and for the same reasons: asked for
     the first time the view is shown and never before, so the Leagues and
     Cups views never call /api/field/nations, and a national bundle that
     fails cannot blank either of them. */
  const nationsStarted = useRef(false);
  useEffect(() => {
    if (mode !== "nations" || nationsStarted.current) return;
    nationsStarted.current = true;
    let fired = false;
    const t = setTimeout(() => {
      fired = true;
      setNations({ data: null, error: null, loading: true });
      void fetchNationFields()
        .then((d) => {
          if (mounted.current) setNations({ data: d, error: null, loading: false });
        })
        .catch((e) => {
          if (!mounted.current) return;
          setNations({ data: null, loading: false,
            error: e instanceof Error ? e.message : String(e) });
        });
    }, 0);
    return () => {
      if (!fired) { clearTimeout(t); nationsStarted.current = false; }
    };
  }, [mode]);

  const choose = useCallback((m: FieldMode) => {
    if (m === mode) return;
    setMode(m);
    setFlip((f) => f + 1);
    try { window.localStorage.setItem(MODE_KEY, m); } catch {
      /* SWALLOWED(field:mode-write) — registered in
         e2e/missing-is-not-zero.spec.ts with its closes_when. */
    }
  }, [mode]);

  const L = leagues.data;
  const C = cups.data;
  const overall = L?.axes.overall?.rows ?? [];
  const zb = overall.filter((r) => r.bridge_fixtures === 0).length;
  const bf = overall.filter((r) => r.below_floor === true).length;
  const nCols = L?.columns.length ?? 0;
  const reps = overall.map((r) => r.jackknife_replicates)
    .filter((x): x is number => x != null);
  const repLo = reps.length ? Math.min(...reps) : null;
  const repHi = reps.length ? Math.max(...reps) : null;
  const same = L?.live_ucl_field?.same_fit === true;
  const example = C ? sameClubTwoFields(C.cups) : null;
  const leagueFit = (c: { corpus_sha256?: string | null;
    passes?: number | string | null }) => !!L && c.corpus_sha256 === L.corpus_sha256
      && String(c.passes) === String(L.passes);

  const N = nations.data;
  const nComps = N?.competitions ?? [];
  const oneFit = N?.shared_axis?.one_measurement === true;
  /* THE NATIONAL LEDE'S FACTS, every one read off the payload: how many
     internationals, over what window, at what count, and what the floor
     said on each axis across the four fields. */
  const goalRows = nComps.flatMap((c) => ["attack", "defence"]
    .flatMap((a) => c.axes[a]?.rows ?? []));
  const goalBelow = goalRows.filter((r) => r.below_floor === true).length;
  const ovrRows = nComps.flatMap((c) => c.axes.overall?.rows ?? []);
  const ovrBelow = ovrRows.filter((r) => r.below_floor === true).length;
  const yearOf = (d?: string | null) => d ? d.slice(0, 4) : null;
  const dayOf = (d?: string | null) => {
    if (!d) return null;
    const t = new Date(d);
    return Number.isNaN(t.getTime()) ? d : t.toLocaleDateString("en-GB",
      { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
  };

  const tag = mode === "cups"
    ? "one table per cup"
    : mode === "nations"
      ? N ? `${countWord(nComps.length)} competitions · ${
          oneFit ? "one scale" : "separate scales"
        } · ${N.passes ?? "an unstated number of"} passes`
        : "national teams"
      : L ? `${countWord(nCols)} columns · one scale`
        : "one scale";
  const modeSwitch = <ModeSwitch mode={mode} onChange={choose} />;
  const flipClass = flip > 0 ? FLIP : "";

  return (
    <div className="min-h-screen bg-bs font-sans text-ink-mid">
      <Seo title="Team ratings · namson.dev" path="/trivela/ratings"
        description="Club ratings on one cross-league scale, plus cup and national-team ratings, with 95% intervals and tiers." />
      <RouteProgress />
      <TopBar left={<ArchiveMenu />} title="ratings">
        <NavChip href="/trivela">board</NavChip>
        <NavChip href="/trivela/ratings" active>ratings</NavChip>
      </TopBar>

      <main className="mx-auto max-w-5xl px-5 pb-24 pt-8">
        <Eyebrow>rankings &amp; tier rankings</Eyebrow>
        <h1 className="mt-2 text-2xl font-medium tracking-tight text-ink-hi">
                    Team ratings
          <span data-testid="field-tag"
            className="ml-2.5 align-middle font-mono text-[11px] font-normal uppercase tracking-[0.16em] text-ink-faint">
            {tag}
          </span>
        </h1>

        <div key={`lede-${mode}`} className={flipClass}>
          {mode === "leagues" ? (
            <>
              <p data-testid="field-lede"
                className="mt-3 max-w-3xl text-[13.5px] leading-relaxed text-ink-low">
                Every club of {countWord(nCols || 8)} leagues on{" "}
                <b className="font-semibold text-ink-mid">one scale</b>, from league
                and international cup matches.{" "}
                {same ? (
                  <><span data-testid="same-fit">The live Champions League ratings
                    use the same scale</span>.{" "}</>
                ) : null}
                <b className="font-semibold text-ink-mid">Read bridges
                first:</b>{" "}a club with none has a hollow ring and no interval,
                because it has no evidence against other leagues.
              </p>
              {L && (
                <p data-testid="field-fit"
                  className="mt-3 max-w-3xl border-l-2 border-line-strong pl-3.5 text-[12.5px] leading-relaxed text-ink-low">
                  {overall.length} clubs · {countWord(zb)} with no bridge ·{" "}
                  {bf === 0 ? "none" : bf} below the evidence floor · corpus{" "}
                  <code className="font-mono text-[11px] text-ink-mid">{shortSha(L.corpus_sha256) ?? "not stated"}</code>{" "}
                  · {L.passes} passes · {L.jackknife_replicates ?? "unknown"}{" "}
                  replicates.{" "}
                  {!same && L.live_ucl_field
                    ? "The live Champions League ratings use another scale: do not compare."
                    : ""}
                </p>
              )}
            </>
          ) : mode === "nations" ? (
            <>
              <p data-testid="field-lede"
                className="mt-3 max-w-3xl text-[13.5px] leading-relaxed text-ink-low">
                Every senior men&rsquo;s national team in{" "}
                {N ? countWord(nComps.length) : "the"} competitions
                {N && nComps.length ? (
                  <> &mdash; {nComps.map((c, i) => (
                    <span key={c.key}>{i === 0 ? "" : i === nComps.length - 1 ? " and " : ", "}{c.display}</span>
                  ))} &mdash;</>
                ) : null}{" "}
                rated on{" "}
                <b className="font-semibold text-ink-mid">{oneFit || !N
                  ? "one scale" : "the national-team scale"}</b>
                {N ? (
                  <>: <span data-testid="nations-corpus">{N.fixtures != null
                    ? `${N.fixtures.toLocaleString("en-US")} internationals` : "an unstated number of internationals"}
                  {N.window?.start ? ` from ${yearOf(N.window.start)}` : ""}
                  {N.window?.end ? ` to ${dayOf(N.window.end)}` : ""}
                  {N.confederations?.length
                    ? ` across ${countWord(N.confederations.length)} confederations` : ""}</span>,
                                    at{" "}
                  <b data-testid="nations-passes" className="font-semibold text-ink-mid">{N.passes ?? "an unstated number of"} passes</b>.</>
                ) : "."}
              </p>
              {N && (
                <p data-testid="nations-comparable"
                  className="mt-3 max-w-3xl border-l-2 border-line-strong pl-3.5 text-[12.5px] leading-relaxed text-ink-low">
                  {oneFit ? (
                    <><b className="font-semibold text-ink-mid">These tables can be
                      compared with each other.</b></>
                  ) : (
                    <><b className="font-semibold text-ink-mid">Do not compare these
                      tables</b>: each has its own scale.</>
                  )}{" "}
                  Friendlies count
                  {N.friendly_only_bridge_teams != null
                    ? <>: {N.friendly_only_bridge_teams} teams meet other
                      confederations only there</> : ""}.{" "}
                  {goalRows.length && goalBelow === goalRows.length ? (
                    /* the WHY is the backend's own sentence, on hover — a
                       width claim typed here was computed nowhere on the
                       page (audit F9, 2026-09-25) */
                    <><b className="font-semibold text-ink-mid"
                      title={N.below_floor_note ?? undefined}
                      data-testid="nation-floor-why">Attack and defence are
                      below the evidence floor for every team</b></>
                  ) : (
                    <>{goalBelow} of {goalRows.length} attack and defence rows are
                      below the evidence floor</>
                  )}.{" "}
                  {ovrRows.length ? (ovrBelow === 0
                    ? "Overall is above it for every team."
                    : `${ovrBelow} of ${ovrRows.length} overall rows are below it.`) : ""}
                  {N.band === "within_confederation" && (
                    <>{" "}Within a table, read the &plusmn; band; across tables, read
                      the faint line under a bar.</>
                  )}
                </p>
              )}
            </>
          ) : (
            <>
              <p data-testid="field-lede"
                className="mt-3 max-w-3xl text-[13.5px] leading-relaxed text-ink-low">
                <b className="font-semibold text-ink-mid">Each cup has its own
                scale</b>.{" "}
                {C?.cups.map((c, i) => (
                  <span key={c.key}>
                    {i === 0 ? "The " : i === C.cups.length - 1 ? " and the " : "; the "}
                    {c.display}: {c.passes} passes, corpus{" "}
                    <code className="font-mono text-[11px] text-ink-mid">{shortSha(c.corpus_sha256)}</code>
                    {leagueFit(c) ? " (same scale as Leagues)" : ""}
                    {i === C.cups.length - 1 ? "." : ""}
                  </span>
                ))}
              </p>
              <p data-testid="cups-incomparable"
                className="mt-3 max-w-3xl border-l-2 border-line-strong pl-3.5 text-[12.5px] leading-relaxed text-ink-low">
                <b className="font-semibold text-ink-mid">Do not compare ratings
                between cups</b>
                {example ? (
                  <>: <span data-testid="cups-example">{example.club} is{" "}
                    <b className="font-semibold text-ink-mid">{example.va.toFixed(1)}</b>{" "}
                    in the {example.a.display} field and{" "}
                    <b className="font-semibold text-ink-mid">{example.vb.toFixed(1)}</b>{" "}
                    in the {example.b.display} field, on two scales</span>.</>
                ) : "."}{" "}
                {C && C.cups.every((c) => c.carries_bridge_counts === false)
                  ? "Bridge counts are not sent for cups."
                  : ""}
              </p>
            </>
          )}
          {/* AS OF THE LAST FINISHED MATCH (Son, 2026-10-14): the ratings
              are rebuilt after finished matches; this says which match
              they reach and whether this view is live or frozen.
              Nothing is drawn when the payload sent no block. */}
          {(() => {
            const a = mode === "leagues" ? L?.ratings_as_of
              : mode === "nations" ? N?.ratings_as_of : C?.ratings_as_of;
            return a ? (
              <p className="mt-2.5"><RatingsAsOfLine asOf={a} /></p>
            ) : null;
          })()}
        </div>

        {mode === "leagues" && (
          leagues.loading ? (
            <div className="mt-6">{modeSwitch}
              <div data-testid="field-loading" className="mt-4"><SkeletonRows rows={8} height="h-9" /></div></div>
          ) : leagues.error ? (
            <div className="mt-6">{modeSwitch}
              <ReadFailed what="league field" error={leagues.error} testId="field-read-error" /></div>
          ) : L ? (
            <div key={`view-${flip}`} className={flipClass}>
              <LeaguesView data={L} modeSwitch={modeSwitch} />
            </div>
          ) : null
        )}
        {mode === "cups" && (
          cups.error ? (
            <div className="mt-6">{modeSwitch}
              <ReadFailed what="cup fields" error={cups.error} testId="cups-read-error" /></div>
          ) : C ? (
            C.cups.length ? (
              <div key={`view-${flip}`} className={flipClass}>
                <CupsView data={C} initial={cupAsked} modeSwitch={modeSwitch}
                  active={mode === "cups"} />
              </div>
            ) : (
              <div className="mt-6">{modeSwitch}
                <p data-testid="cups-none" className="mt-6 text-[13px] text-ink-low">
                  No cup has been rated yet.
                </p></div>
            )
          ) : (
            <div className="mt-6">{modeSwitch}
              <div data-testid="cups-loading" className="mt-4"><SkeletonRows rows={8} height="h-9" /></div></div>
          )
        )}

        {mode === "nations" && (
          nations.error ? (
            <div className="mt-6">{modeSwitch}
              <ReadFailed what="national-team field" error={nations.error}
                testId="nations-read-error" />
              <NationsSnapshotList /></div>
          ) : N ? (
            nComps.length ? (
              <div key={`view-${flip}`} className={flipClass}>
                <NationsView data={N} modeSwitch={modeSwitch}
                  active={mode === "nations"} />
              </div>
            ) : (
              <div className="mt-6">{modeSwitch}
                <p data-testid="nations-none" className="mt-6 text-[13px] text-ink-low">
                  No national-team competition has been rated yet.
                </p></div>
            )
          ) : (
            <div className="mt-6">{modeSwitch}
              <div data-testid="nations-loading" className="mt-4"><SkeletonRows rows={8} height="h-9" /></div></div>
          )
        )}

        <Collapse eyebrow="legend" title="How to read a row" defaultOpen={false}
          className="mt-12 border-t border-line pt-5">
          <dl data-testid="field-legend"
            className="grid grid-cols-[auto_1fr] gap-x-[18px] gap-y-2.5 text-[13px]">
            {([
              ["bridges", <>Matches against other leagues.{" "}
                <b className="font-semibold text-ink-mid">Read it before the band:</b>{" "}
                with none, a narrow band means no evidence.</>],
              ["the pip", <>League colour with bridges, a{" "}
                <b className="font-semibold text-ink-mid">hollow ring</b> with none.</>],
              ["95% band", <>A delete-d jackknife
                {L?.jackknife_replicates != null ? ` over ${L.jackknife_replicates} replicates` : ""}
                {repLo != null && repHi != null
                  ? <>, <b className="font-semibold text-ink-mid">{repLo === repHi ? repLo : `${repLo}–${repHi}`}</b> per club</>
                  : ""}.</>],
              ["interval", <>All bars in a table share{" "}
                <b className="font-semibold text-ink-mid">one axis</b>. A hatch
                means no bridges.</>],
              ["tier", <>Fifths of the clubs in that column. A range means the
                interval reaches more than one tier.</>],
              ["floor", <>Too little evidence to place the club:{" "}
                <b className="font-semibold text-ink-mid">marked and kept</b>. Hover
                the mark for the reason.</>],
              ["passes", <>How often the fit repeats; ratings change with it
                {mode !== "nations" && L?.published_sweep?.length ? ` (tried: ${L.published_sweep.join(", ")})` : ""}.
                Used here:{" "}
                <b className="font-semibold text-ink-mid">{mode === "nations"
                  ? N?.passes ?? "not stated" : L?.passes ?? "not stated"}</b>.
                Attack and defence do not use it.</>],
            ] as const).map(([k, v]) => (
              <div key={k} className="contents">
                <dt className="whitespace-nowrap pt-[3px] font-mono text-[9.5px] uppercase tracking-[0.14em] text-ink-faint">{k}</dt>
                <dd className="text-ink-low">{v}</dd>
              </div>
            ))}
          </dl>
        </Collapse>

        <div className="mt-16 border-t border-line pt-6 font-mono text-[11px] leading-relaxed text-ink-faint">
          <p data-testid="field-charter">
            No number here is a probability or an edge. Nothing here is a recommendation: you are the one who picks.
          </p>
          {L && (
            <p data-testid="field-source" className="mt-3">
              {mode === "leagues" ? "Source" : "Leagues"}: <code className="text-ink-low">{L.source}</code>
              {L.slices_sha256 ? <> (sha256 {shortSha(L.slices_sha256)})</> : null}
              {/* the leagues' own pass count, never beside another table's */}
              {mode === "leagues" ? `, ${L.passes} passes` : ""}. Colours mark leagues, not verdicts.
            </p>
          )}
          {mode === "nations" && N && (
            <p data-testid="nations-source" className="mt-3">
              National teams: <code className="text-ink-low">{N.source}</code>
              {N.field_sha256 ? <> (sha256 {shortSha(N.field_sha256)})</> : null}
              {N.served_because ? <> &mdash; {N.served_because}</> : null}.
            </p>
          )}
        </div>
      </main>
    </div>
  );
}
