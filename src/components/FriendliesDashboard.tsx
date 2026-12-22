// Club Friendlies — a MARKET-WATCHING surface, deliberately modelless.
//
// No model runs here and none is planned — not dark, not pending: never.
// Rotation, arbitrary substitutions and low motivation make friendlies
// structurally worthless as forecast evidence, so this page shows live
// scores and raw Kalshi books, states that plainly, and stops. It
// detects nothing structural across KXCLUBFGAME (the market hunter that
// once did was deleted on 2026-10-21, and its link with it).
//
// MARKET-IMPLIED PROBABILITIES (2026-07-29) do not soften that line.
// Son asked for predictions on friendlies; the platform cannot produce
// them, and the reason is structural: team ratings are
// competition-scoped (the backend's model fits on
// competition_slug="mls-2026", the only approved model) while friendlies
// span the global club universe, so zero of these clubs hold a rating
// anywhere in the system. What the page CAN show is the probability set
// the exchange's own asks imply once the overround is stripped out —
// authored by the book, not by this site.
//
// The labelling is therefore the feature, not decoration:
//   - "market-implied · vig stripped", attributed to Kalshi and to the
//     time WE read it. Never "prediction", "forecast", "model", "edge",
//     or "fair value" — inside this block those words would relabel
//     someone else's arithmetic as our claim. Asserted statically over
//     the rendered output in e2e/friendlies.spec.ts.
//   - the vig removed and the per-leg spreads render BESIDE the
//     percentages, so a reader sees the width of the number instead of a
//     clean figure that hides it.
//   - the fee-adjusted breakeven renders too, and is the honest part: it
//     shows the implied percentage is NOT a price anyone can get.
//   - a stale book's numbers are visibly stale; an incomplete book shows
//     no probabilities at all, and a below-$1 book shows the anomaly in
//     words with nothing normalized.
import { useState } from "react";
import { failedRead, feedDown, readJson as j, slateHeading, type FailedRead } from "../lib/feedRead";
import { pollReads, usePoll } from "../lib/usePoll";
import { TZ, dayKeyOf, dayLabel, fmtDate, groupByDay, localDay } from "../lib/matchday";
import { CrestImage } from "./CrestImage";
import { Eyebrow, Reveal } from "./ui";

type Side = { name?: string; short?: string; abbrev?: string; logo?: string;
  score?: string; record?: string };
type Fixture = { id: string; date: string; state: "pre" | "in" | "post" | null;
  detail?: string; minute?: string; venue?: string; home: Side; away: Side };
type BookRow = { ticker: string; label?: string; yes_ask?: string;
  yes_bid?: string; status?: string };
type GameBook = { event_ticker: string; title?: string; markets: BookRow[] };
type Freshness = { state?: string; age_seconds?: number } | null;
// The market-implied block, exactly as the backend serves it. Every
// numeric field is a STRING because the backend computes in exact
// Decimal — parsing to a float here is for display only, and never
// feeds another calculation.
type ImpliedLeg = { ticker?: string; label?: string; is_draw?: boolean;
  ask_dollars?: string | null; bid_dollars?: string | null;
  spread_dollars?: string | null; implied_probability?: string | null;
  fee_dollars?: string | null; cost_dollars?: string | null;
  breakeven_probability?: string | null };
type Implied = {
  state: "priced" | "sum_below_one" | "incomplete";
  reason?: string | null;
  basis?: string; method?: string | null;
  legs: ImpliedLeg[];
  sum_ask_dollars?: string | null; sum_bid_dollars?: string | null;
  overround_dollars?: string | null; shortfall_dollars?: string | null;
  sum_implied_probability?: string | null;
  fee_reference_contracts?: number; fee_policy_version?: string;
  freshness?: Freshness; captured_at?: string | null;
  attribution?: string;
} | null;
type MappedRow = { fixture_id?: string; home?: string; away?: string;
  status: "mapped" | "unmapped" | "ambiguous" | "no_open_markets"
    | "unresolved_name" | "unavailable" | "registry_incomplete";
  book: GameBook | null; candidates: string[]; freshness?: Freshness;
  implied?: Implied };
type Listed = { count?: number; truncated?: boolean; complete?: boolean };

// --- league-derived xG form ------------------------------------------------
// Son's rule: a club's xG rating comes from the league that club plays in.
// Each rating is fitted ONLY on that league's fixtures and is relative to that
// league's own average, so it is a statement about a club inside its own
// competition and nowhere else.
//
// The consequence is the whole reason this block is careful: TWO OF THESE
// NUMBERS CANNOT BE COMPARED. A Bundesliga 1.31 and a J1 1.08 are fitted on
// different populations against different means; subtracting them produces a
// figure with no referent. So the UI shows both, labels each with its league
// and sample size, says plainly that they are not comparable, and derives no
// match probability from them — the backend refuses that arithmetic in its own
// types (CrossCompetitionArithmetic), and this surface must not present
// anything that looks like the result of it.
//
// Every unrated club renders NAMED WORDS, never a blank and never a zero.
// `attack`/`defence` are display-only; nothing here feeds another calculation.
type XgRating = {
  team_name?: string; attack: number; defence: number; n_fixtures: number;
  competition_key?: string; league_id?: number; season?: number;
  source?: string; window_start?: string | null; window_end?: string | null;
  comparable_across_competitions?: boolean;
};
type XgSide = {
  club?: string; rated: boolean; reason?: string | null;
  reason_words?: string | null;
  league?: { league_id?: number; season?: number; league_name?: string;
    league_country?: string } | null;
  rating?: XgRating | null;
};
type XgBlock = {
  home: XgSide; away: XgSide;
  same_competition?: boolean; comparable?: boolean;
  not_comparable_note?: string;
  forecast?: null; forecast_available?: boolean;
} | null;
type XgFixture = { espn_event_id?: string; home?: string; away?: string;
  xg?: XgBlock };

// LOADING, FAILED AND EMPTY ARE THREE DIFFERENT FACTS.
// This file already knew it for the SCOREBOARD — `notDeployed` and
// `unreachable` are two named failures rather than one blank — and did
// not for the three reads beside it. A failed markets read left `maps`
// as `{}`, which every fixture card renders as "no Kalshi book matched
// this fixture"; a failed xG read left `xg` as `{}`, which renders as
// "no xG form for these clubs". Both are CLAIMS, and neither read
// happened. The type is LaligaDashboard.tsx's `settle()`, redeclared
// here because that file is another owner's and src/lib is not this
// change's to add to.
type Load<T> = { s: "loading" } | FailedRead | { s: "ok"; d: T };
const settle = <T,>(v: T | null | undefined): Load<T> =>
  v == null ? { s: "error" } : { s: "ok", d: v };

export default function FriendliesDashboard() {
  const [today, setToday] = useState<Fixture[] | null>(null);
  const [week, setWeek] = useState<Load<Fixture[]>>({ s: "loading" });
  const [maps, setMaps] = useState<Load<Record<string, MappedRow>>>({ s: "loading" });
  const [xg, setXg] = useState<Load<Record<string, XgBlock>>>({ s: "loading" });
  const [listed, setListed] = useState<Listed | null>(null);
  // 404 means the deployed backend does not serve /api/friendlies yet —
  // this page can be ahead of the API it reads. Say so in words instead
  // of skeleton-loading forever.
  const [notDeployed, setNotDeployed] = useState(false);
  /** the scoreboard's latest read, when it failed */
  const [down, setDown] = useState<FailedRead | null>(null);
  // THE SLOW READ, every 5 minutes (2026-12-21), as on La Liga: the week.
  // Still a poll rather than one read per mount, so a failed one is asked
  // again, which is what the page says.
  usePoll(async (signal) => {
    let alive = true;
    signal.addEventListener("abort", () => { alive = false; });
    const { get, settled } = pollReads(signal);
    get("/api/friendlies/schedule?days=7").then(j)
      .then((d) => alive && setWeek(settle<Fixture[]>(d?.fixtures ?? [])))
      .catch((e) => alive && setWeek(failedRead(e)));
    return settled();
  }, 5 * 60_000, []);

  // THE LIVE READS, every 60s through lib/usePoll: never overlapping,
  // paused in a hidden tab, backing off while they keep failing
  // (audit F5 — this was a bare setInterval).
  usePoll(async (signal) => {
    let alive = true;
    signal.addEventListener("abort", () => { alive = false; });
    const { get, settled } = pollReads(signal);
    get("/api/friendlies/scoreboard")
      .then((r) => {
        // set by every answer, so a later one that is not a 404 clears it
        if (alive) setNotDeployed(r.status === 404);
        if (r.status === 404) return null;
        return j(r);
      })
      .then((d) => { if (alive && d) { setToday(d.fixtures); setDown(null); } })
      // set on EVERY failed read, held fixtures or not: with nothing
      // held it is the notice below, with fixtures held it is the
      // `feed-stale` line, and the next good read clears it either way
      .catch((e) => { if (alive) setDown(failedRead(e)); });
    get("/api/friendlies/markets").then(j)
      .then((d) => {
        if (!alive) return;
        const m: Record<string, MappedRow> = {};
        for (const row of d.fixtures ?? []) {
          if (row.fixture_id) m[row.fixture_id] = row;
        }
        setMaps({ s: "ok", d: m });
        setListed(d.listed ?? null);
      }).catch(() => alive && setMaps({ s: "error" }));
    // League-derived xG form. An absent entry renders nothing at all
    // rather than an empty rating row — the card must never imply a
    // measurement it does not have. A FAILED read used to leave the
    // same empty map, so "we did not ask" rendered as "these clubs
    // have no xG form"; it is named now instead.
    get("/api/xg/friendlies?days=1").then(j)
      .then((d) => {
        if (!alive) return;
        const x: Record<string, XgBlock> = {};
        for (const row of (d.fixtures ?? []) as XgFixture[]) {
          if (row.espn_event_id) x[row.espn_event_id] = row.xg ?? null;
        }
        setXg({ s: "ok", d: x });
      }).catch(() => alive && setXg({ s: "error" }));
    return settled();
  }, 60000, []);

  // The heading is DERIVED from the fixtures (ESPN's bucket is a
  // matchday, not a calendar day) and fixtures group by LOCAL day —
  // both rules imported from lib/matchday, not re-derived.
  const days = today ? groupByDay(today) : [];
  // HANDED DOWN ONLY WHEN THEY WERE READ. An empty map from a failed
  // read is a card saying "no book matched" / "no xG form", which are
  // claims about Kalshi and about the clubs.
  const mapsRead = maps.s === "ok" ? maps.d : {};
  const xgRead = xg.s === "ok" ? xg.d : {};
  const allToday = days.length === 0
    || days.every((g) => localDay(g.list[0].date) === dayKeyOf(new Date()));
  const showDayLabels = days.length > 1 || !allToday;
  const slate = slateHeading({ s: today === null ? "loading" : down ? "error" : "ok" },
    [maps, xg], allToday, "ESPN club.friendly feed");

  if (notDeployed) {
    return (
      <Notice>
        The deployed backend does not serve the friendlies API yet
        (/api/friendlies returned 404). This page is ahead of the API it
        reads — nothing is broken, and nothing is being estimated in the
        meantime.
      </Notice>
    );
  }
  if (down && today === null) {
    return (
      <Notice>
        {down.offline ? "The server is offline right now" : "The scoreboard read failed"}
        {" "}— no fixtures or books to show. Asking again by itself. This page
        renders provider data only; it never fills gaps with estimates.
      </Notice>
    );
  }

  return (
    <div className="space-y-14">
      {/* The framing IS the feature: what this surface is, and is not. */}
      <Reveal>
        <section className="rounded-3xl border border-line bg-elev px-6 py-8">
          <Eyebrow tone="accent">market-watching surface</Eyebrow>
          <p className="mt-4 max-w-2xl text-sm leading-relaxed text-ink-hi">
            Friendlies get live scores and raw Kalshi books — and that is
            the whole page. <strong>No model runs here, and none is
            planned</strong>: rotation, arbitrary substitutions and low
            motivation make friendlies structurally worthless as forecast
            evidence, so no predictions, no shadow odds and no locks
            exist on this surface.
          </p>
          {/* The addition that keeps the scope line true rather than
              contradicted: a matched book also gets the probabilities IT
              implies. Those are the market's view of the match. This site
              performs the arithmetic and is not the author of the
              numbers — the distinction the whole surface rests on. */}
          <p className="mt-3 max-w-2xl text-sm leading-relaxed text-ink-hi">
            Where a book matches a fixture, the card also shows the
            probabilities <strong>that book implies</strong> once the
            exchange&apos;s margin is stripped out.{" "}
            <strong>Those are the market&apos;s own view, not this
            site&apos;s</strong> — arithmetic on prices Kalshi set, shown
            with the margin removed and the spread left visible.
          </p>
          {/* League-derived xG form, and the constraint that governs it.
              This is placed in the framing block — not buried under a card —
              because a reader who takes two of these numbers as comparable
              has been misled by the layout, and no per-card footnote fixes
              that. The backend refuses the arithmetic in its own types; this
              paragraph is the reader-facing half of the same rule. */}
          <p className="mt-3 max-w-2xl text-sm leading-relaxed text-ink-hi">
            Each club also shows its <strong>xG form from its own
            league</strong> — expected goals created and conceded relative to
            that league&apos;s average, fitted only on that league&apos;s
            fixtures, with the league and the number of matches named beside
            it.{" "}
            <strong>The two clubs&apos; numbers are not comparable to each
            other</strong>: they come from different leagues, fitted on
            different populations against different averages, so the
            difference between them would mean nothing.{" "}
            <strong>No match probability is derived from them</strong>, here
            or anywhere — a club whose league has no expected-goals data says
            so in words rather than showing a blank or a zero.
          </p>
          <p className="mt-3 max-w-2xl text-xs leading-relaxed text-ink-low">
            Prices are the exchange&apos;s own, shown ask / bid —
            observational, not advice.
          </p>
        </section>
      </Reveal>

      <Reveal>
        <section>
          <Eyebrow className="mb-2" tone="accent">espn{slate.live}</Eyebrow>
          <h3 className="mb-6 text-lg font-medium text-ink-hi">
            {slate.note === null ? "Friendlies"
              : allToday ? "Today's friendlies" : "Next friendlies"}
            {slate.note && (
              <span className="text-sm font-normal text-ink-low"> {slate.note}</span>
            )}
          </h3>
          {/* A REFRESH THAT FAILED IS NOT A PAGE THAT IS UP TO DATE —
              the match hub's rule (MatchHub `feed-stale`). The fixtures
              below are the last good scoreboard, and this says so. */}
          {down && today !== null && (
            <p data-testid="feed-stale" role="status"
              className="mb-4 rounded-xl border border-warn/40 px-4 py-2.5 font-mono text-[10px] leading-relaxed text-warn">
              the last refresh FAILED ({down.offline
                ? "the server is offline right now" : "the scoreboard read failed"})
              — every fixture and score below is held from the previous
              successful fetch, not current. Retrying — less often while
              it keeps failing.
            </p>
          )}
          {(maps.s === "error" || xg.s === "error") && (
            <Empty>
              {maps.s === "error" && xg.s === "error"
                ? "the kalshi market read and the xG form read both failed"
                : maps.s === "error"
                  ? "the kalshi market read failed"
                  : "the xG form read failed"}
              {" "}— the cards below carry no book and no rating for that
              reason, which is not the same as there being none
            </Empty>
          )}
          {today === null ? (
            <Empty>loading fixtures…</Empty>
          ) : days.length === 0 ? (
            <Empty>no club friendlies in ESPN&apos;s bucket</Empty>
          ) : (
            <div className="space-y-8">
              {days.map((g) => (
                <div key={g.key}>
                  {showDayLabels && (
                    <h4 className="mb-3 font-mono text-[11px] uppercase tracking-wide text-ink-faint">
                      {dayLabel(g.list[0].date)}
                    </h4>
                  )}
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    {g.list.map((f) => (
                      <FixtureCard key={f.id} f={f} m={mapsRead[f.id]}
                        x={xgRead[f.id]} />
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
          {listed?.count != null && (
            <p className="mt-6 max-w-2xl text-xs leading-relaxed text-ink-low">
              {listed.complete === false ? (
                // a failed registry page makes the count a FLOOR — say
                // so rather than presenting a partial census as the
                // census (P0-2)
                <>Kalshi census incomplete — a fetch failed partway, so{" "}
                {`${listed.count} club-friendly match events`}
                {" "}listed is a floor, not the count. </>
              ) : (
                <>Kalshi lists{" "}
                {`${listed.count}${listed.truncated ? "+" : ""} club-friendly match events`}
                {" "}— far more than ESPN&apos;s bucket carries. </>
              )}
              Books shown above are only those matched to an ESPN fixture
              by date and both team names.
            </p>
          )}
        </section>
      </Reveal>

      <Reveal>
        <section>
          <Eyebrow className="mb-2" tone="accent">next seven days</Eyebrow>
          <h3 className="mb-6 text-lg font-medium text-ink-hi">Fixtures</h3>
          {week.s === "loading" ? (
            <Empty>loading schedule…</Empty>
          ) : week.s === "error" ? (
            <Empty>{feedDown(week, "friendlies schedule")}</Empty>
          ) : week.d.length === 0 ? (
            <Empty>no club friendlies in the next seven days</Empty>
          ) : (
            <div className="divide-y divide-line rounded-2xl border border-line">
              {week.d.slice(0, 40).map((f) => (
                <div key={f.id}
                  className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
                  <span className="w-28 shrink-0 font-mono text-[11px] uppercase tracking-wide text-ink-faint">
                    {fmtDate(f.date)}
                  </span>
                  <span className="flex-1 truncate text-ink-hi">
                    {f.home.short || f.home.name}
                    <span className="text-ink-faint"> vs </span>
                    {f.away.short || f.away.name}
                  </span>
                  <span className="hidden truncate font-mono text-[10px] text-ink-faint sm:block">
                    {f.venue}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      </Reveal>
    </div>
  );
}

function Notice({ children }: { children: React.ReactNode }) {
  return (
    <p className="rounded-2xl border border-dashed border-line px-5 py-10 text-center text-sm leading-relaxed text-ink-low">
      {children}
    </p>
  );
}

function Empty({ children }: { children: React.ReactNode }) {
  return (
    <p className="rounded-2xl border border-dashed border-line px-4 py-8 text-center font-mono text-[11px] uppercase tracking-[0.15em] text-ink-faint">
      {children}
    </p>
  );
}

function TeamLine({ s, live, xg }: { s: Side; live: boolean; xg?: XgSide }) {
  return (
    <div>
      <div className="flex items-center justify-between gap-2">
        <span className="flex min-w-0 items-center gap-2">
          {s.logo && (
            <CrestImage src={s.logo} size={20} />
          )}
          <span className="truncate text-sm text-ink-hi">{s.name}</span>
        </span>
        <span className={`font-mono text-sm tabular-nums ${
          live ? "text-accent" : "text-ink-hi"}`}>{s.score}</span>
      </div>
      <XgForm xg={xg} />
    </div>
  );
}

// One club's league-derived xG form, beside its name.
//
// A rated club reads e.g. "xG form from Bundesliga, n=34 · 1.31 for / 0.88
// against". An unrated one reads the REASON, in words, because the reasons are
// different facts: a league measured to carry no expected-goals data is not the
// same as a club with too few matches, and neither is a league we have not
// looked at. A blank or a 0.00 would collapse all three into a number the data
// does not support.
//
// Undefined (no entry at all) renders NOTHING — the ratings feed may simply not
// have loaded, and an empty row would assert an absence we cannot claim.
function XgForm({ xg }: { xg?: XgSide }) {
  if (!xg) return null;
  if (!xg.rated) {
    return (
      <p data-testid="xg-form"
        className="mt-0.5 font-mono text-[9px] uppercase tracking-wide text-ink-faint">
        {xg.reason_words || "no xG form available"}
      </p>
    );
  }
  const r = xg.rating!;
  const league = xg.league?.league_name || `league ${r.league_id}`;
  return (
    <p data-testid="xg-form"
      className="mt-0.5 flex flex-wrap items-baseline gap-x-1.5 font-mono text-[9px] uppercase tracking-wide text-ink-faint">
      <span>
        xG form from {league}, n={r.n_fixtures}
      </span>
      <span className="tabular-nums text-ink-low">
        {r.attack.toFixed(2)} for / {r.defence.toFixed(2)} against
      </span>
    </p>
  );
}

// The card-level restatement of the constraint, rendered only where BOTH clubs
// actually carry a rating — which is the only situation in which a reader could
// be tempted to compare them. Wording is deliberately plain and deliberately
// free of forecast vocabulary: inside a fixture card, those words would relabel
// two leagues' form as a view about the match.
function XgNotComparable({ x }: { x?: XgBlock }) {
  if (!x || !x.home?.rated || !x.away?.rated) return null;
  return (
    <p data-testid="xg-not-comparable"
      className="mt-1.5 rounded-lg border border-dashed border-line px-2 py-1 font-mono text-[9px] leading-relaxed text-ink-faint">
      the two figures above are <strong>not comparable</strong> — each is
      relative to its own league&apos;s average, on a different set of
      matches. nothing about this fixture is derived from them.
    </p>
  );
}

// The fixture's Kalshi state, in words when there is no price to show —
// and each non-priced state is a DIFFERENT set of words, because they
// are different truths (review P0-1/P0-2, 2026-07-29):
//   unmapped            no listed event matched at all
//   ambiguous           more than one matched; picking one silently is
//                       the bug this surface exists to avoid
//   unresolved_name     one candidate, but only a near-miss name match
//                       (B-team shape) — never priced on a guess
//   no_open_markets     the book was FETCHED and nothing trades
//   unavailable         the fetch FAILED — "couldn't look" is not
//                       "closed"
//   registry_incomplete the event registry itself was partial — absence
//                       cannot be claimed
// A mapped-but-stale book prices WITH its age on display.
function StateLine({ children }: { children: React.ReactNode }) {
  return (
    <p className="mt-2 font-mono text-[10px] uppercase tracking-wide text-ink-faint">
      {children}
    </p>
  );
}

function BookState({ m }: { m?: MappedRow }) {
  if (!m) {
    return <StateLine>kalshi state unknown — no mapping data</StateLine>;
  }
  switch (m.status) {
    case "ambiguous":
      return (
        <StateLine>
          ambiguous kalshi match ({m.candidates.length} candidates) — not
          guessing, no price shown
        </StateLine>
      );
    case "unresolved_name":
      return (
        <StateLine>
          name not exact on kalshi ({m.candidates[0] ?? "candidate"}) —
          not pricing a near-miss
        </StateLine>
      );
    case "unavailable":
      return (
        <StateLine>
          kalshi book unavailable — fetch failed, no claim about the book
        </StateLine>
      );
    case "registry_incomplete":
      return (
        <StateLine>
          kalshi registry incomplete — couldn&apos;t check this fixture
        </StateLine>
      );
    case "no_open_markets":
      return <StateLine>kalshi book closed — nothing trades</StateLine>;
    case "unmapped":
      return <StateLine>no kalshi book matched</StateLine>;
  }
  if (!m.book) {
    // an unknown status never masquerades as an absence claim
    return <StateLine>kalshi state unknown — no mapping data</StateLine>;
  }
  const stale = m.freshness?.state === "stale";
  return (
    <div className="mt-2 space-y-1 rounded-lg bg-accent/10 px-2 py-1.5">
      {m.book.markets.map((r) => (
        <div key={r.ticker}
          className="flex items-center justify-between font-mono text-[10px]">
          <span className="truncate text-ink-low">{r.label}</span>
          <span className="tabular-nums">
            <span className="text-ink-hi">{cents(r.yes_ask)}</span>
            <span className="text-ink-faint"> / {cents(r.yes_bid)}</span>
          </span>
        </div>
      ))}
      <p className="pt-0.5 text-right font-mono text-[9px] uppercase tracking-wide text-ink-faint">
        {stale && (
          <span className="mr-2 rounded bg-elev px-1 py-0.5 text-live">
            stale · {m.freshness?.age_seconds ?? "?"}s old
          </span>
        )}
        ask / bid · exchange prices, not advice
      </p>
      <MarketImplied imp={m.implied} />
    </div>
  );
}

// What the book itself implies, with the exchange's margin removed.
//
// This is ARITHMETIC ON OBSERVED PRICES and the copy has to keep saying
// so — inside this block the words "prediction", "forecast", "model",
// "edge" and "fair value" are banned, because any of them would relabel
// Kalshi's numbers as ours. The framing block above carries the fuller
// statement (and is where the phrase "no model runs here" belongs).
//
// Each non-priced state renders DIFFERENT words and no percentages:
//   incomplete     the arithmetic's preconditions were not met (a
//                  missing leg, an empty ask side, an unproven 3-way).
//                  A 2-way is never renormalized — that would invent a
//                  draw price.
//   sum_below_one  asks summing under $1 are a structural anomaly, not
//                  a probability set. Nothing is normalized.
function MarketImplied({ imp }: { imp?: Implied }) {
  if (!imp) return null;
  if (imp.state === "incomplete") {
    return (
      <p data-testid="market-implied"
        className="mt-1.5 font-mono text-[9px] uppercase tracking-wide text-ink-faint">
        book incomplete ({incompleteWords(imp.reason)}) — no implied
        probabilities computed
      </p>
    );
  }
  if (imp.state === "sum_below_one") {
    return (
      <p data-testid="market-implied"
        className="mt-1.5 font-mono text-[9px] uppercase tracking-wide text-ink-faint">
        asks sum to {cents(imp.sum_ask_dollars)} — under $1, a structural
        anomaly rather than a probability set. nothing normalized.
      </p>
    );
  }
  const stale = imp.freshness?.state === "stale";
  const spreads = imp.legs
    .map((l) => centNumber(l.spread_dollars))
    .filter((n): n is number => n !== null);
  // min/max, not first/last: the widest leg is the one that matters and
  // book order is the provider's, not sorted
  const lo = spreads.length ? Math.min(...spreads) : null;
  const hi = spreads.length ? Math.max(...spreads) : null;
  return (
    <div data-testid="market-implied"
      className="mt-1.5 rounded-lg border border-line px-2 py-1.5">
      <p className="flex items-center justify-between font-mono text-[9px] uppercase tracking-wide text-ink-faint">
        <span>market-implied · vig stripped</span>
        <span>{stale ? "" : "implied / breakeven"}</span>
        {stale && (
          <span className="rounded bg-elev px-1 py-0.5 text-live">
            stale book · {imp.freshness?.age_seconds ?? "?"}s old
          </span>
        )}
      </p>
      {imp.legs.map((leg) => (
        <div key={leg.ticker}
          className="flex items-center justify-between font-mono text-[10px]">
          <span className="truncate text-ink-low">{leg.label}</span>
          <span className="tabular-nums">
            <span className="text-ink-hi">{pct(leg.implied_probability)}</span>
            <span className="text-ink-faint">
              {" "}/ {cents(leg.breakeven_probability)}
            </span>
          </span>
        </div>
      ))}
      {/* the width of the number, beside the number */}
      <p className="pt-1 font-mono text-[9px] leading-relaxed text-ink-faint">
        {cents(imp.overround_dollars)} of margin removed from{" "}
        {cents(imp.sum_ask_dollars)} of asks
        {lo !== null && hi !== null && (
          <> · spreads {lo === hi ? `${lo}¢` : `${lo}–${hi}¢`}</>
        )}
      </p>
      <p className="font-mono text-[9px] leading-relaxed text-ink-faint">
        breakeven = ask + kalshi&apos;s taker fee on a{" "}
        {imp.fee_reference_contracts ?? 100}-contract order, so the
        implied percentages are not prices anyone can get.
      </p>
      <p className="font-mono text-[9px] leading-relaxed text-ink-faint">
        kalshi&apos;s own asks{readAt(imp.captured_at)} · this site does
        the arithmetic, not the pricing — observational, not advice.
      </p>
    </div>
  );
}

function incompleteWords(reason?: string | null) {
  switch (reason) {
    case "leg_count": return "not three legs";
    case "partition_unproven": return "3-way structure unproven";
    case "missing_ask": return "a leg has no ask";
    case "book_unavailable": return "book could not be read";
    default: return "no book";
  }
}

// Local time of OUR read, never the exchange's: Kalshi publishes no
// quote timestamp (its updated_time is the market-definition clock and
// has been seen ~30h stale on live markets). Rendered from fetched data
// only, so it cannot mismatch SSR.
function readAt(iso?: string | null) {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return `, read ${d.toLocaleTimeString("en-US", { timeZone: TZ })}`;
}

function FixtureCard({ f, m, x }: { f: Fixture; m?: MappedRow; x?: XgBlock }) {
  const live = f.state === "in";
  // A finished match keeps its result detail (FT); anything not yet
  // under way shows WHEN it kicks off (local time — rendered only
  // client-side after fetch, so it cannot mismatch SSR).
  const when = f.state === "post"
    ? f.detail
    : (fmtDate(f.date, "short") || f.detail);
  return (
    <div className={`rounded-xl border p-3 ${
      live ? "glow glow-accent border-accent/40 bg-elev" : "border-line"}`}>
      <TeamLine s={f.home} live={live} xg={x?.home} />
      <div className="my-1.5 h-px bg-line" />
      <TeamLine s={f.away} live={live} xg={x?.away} />
      <XgNotComparable x={x} />
      <div className="mt-2 flex justify-between font-mono text-[10px] uppercase tracking-wide text-ink-faint">
        <span className={live ? "text-accent" : undefined}>
          {live ? `LIVE ${f.minute ?? ""}` : when}
        </span>
        <span className="truncate pl-2">{f.venue}</span>
      </div>
      <BookState m={m} />
    </div>
  );
}

function cents(v?: string | null) {
  const n = v ? Math.round(parseFloat(v) * 100) : NaN;
  return Number.isFinite(n) ? `${n}¢` : "—";
}

// Same conversion, as a number, for the spread range. Null (not NaN)
// when absent, so an unpriced side cannot become a 0¢ spread.
function centNumber(v?: string | null) {
  if (v === null || v === undefined) return null;
  const n = Math.round(parseFloat(v) * 100);
  return Number.isFinite(n) ? n : null;
}

// A market-implied probability, display-only. One decimal: the exact
// set is guaranteed to sum to 1 by the backend, and rounding for display
// never feeds another calculation.
function pct(v?: string | null) {
  const n = v ? parseFloat(v) * 100 : NaN;
  return Number.isFinite(n) ? `${n.toFixed(1)}%` : "—";
}
