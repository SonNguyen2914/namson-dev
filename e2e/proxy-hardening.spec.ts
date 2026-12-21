import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import * as proxyLib from "../src/lib/suggesterProxy";
import { CUP_BOARD_COLUMNS } from "../src/lib/cupsTab";
import { DEFAULT_DAYS } from "../src/lib/pickerApi";
import { SOON_ASK_DAYS } from "../src/lib/boardSoon";
import { detailText } from "../src/lib/httpFailure";
import { readFailure } from "../src/lib/providerFailure";
import cardHandler from "../src/pages/api/card/[competition]/[eventId]";
import watchedStrip from "../src/pages/api/bet-suggester/watched-strip";
import tapeNow from "../src/pages/api/bet-suggester/tape-now";
import liveWatchlist from "../src/pages/api/bet-suggester/live-watchlist/index";
import resolveWatchlist from "../src/pages/api/bet-suggester/live-watchlist/resolve";
import syncPositions from "../src/pages/api/bet-suggester/live-watchlist/sync-positions";
import tradingStatus from "../src/pages/api/ops/trading-status";
import tradingBook from "../src/pages/api/ops/trading-book";
import tradingKill from "../src/pages/api/ops/trading-kill";

// THE PROXY SURFACE, HARDENED (website review 2026-12-21: S1, S4, S7, P3).
//
//   S1  a query key a route does not take is refused, so no made-up
//       parameter can buy a fresh CDN miss and a fresh board build;
//   S4  a backend redirect is a named 502 and is never followed;
//   S7  every relay answers application/json, whatever the upstream sent;
//   P3  the slow-changing public reads may be held at the edge, and
//       nothing live, dated, credentialed or failed may.
//
// HERMETIC. The handlers run as functions with `fetch` replaced, so no
// request leaves this process; the last block goes through the built
// app's real proxy to the local stand-in.

type Out = { status: number; body: unknown; headers: Record<string, string> };
type Handler = (req: never, res: never) => unknown;

async function call(h: Handler, o: {
  method?: string; url?: string; query?: Record<string, unknown>;
  headers?: Record<string, string>; body?: unknown;
}): Promise<Out> {
  const out: Out = { status: 200, body: undefined, headers: {} };
  const res = {
    status(c: number) { out.status = c; return res; },
    json(b: unknown) {
      out.body = b; out.headers["content-type"] = "application/json"; return res;
    },
    send(b: unknown) { out.body = b; return res; },
    setHeader(k: string, v: string) { out.headers[k.toLowerCase()] = v; return res; },
  };
  await h({ method: o.method ?? "GET", url: o.url ?? "", query: o.query ?? {},
    headers: o.headers ?? {}, body: o.body, socket: {} } as never, res as never);
  return out;
}

/** One GET through the league proxy, as the catch-all would make it. */
function league(path: string, headers: Record<string, string> = {}) {
  const [p, ...rest] = path.split("?");
  const [prefix, ...segs] = p.split("/");
  return call((q, s) => proxyLib.proxyLeague(q, s, prefix), {
    url: `/api/${path}`, headers,
    query: { path: segs, ...Object.fromEntries(new URLSearchParams(rest.join("?"))) },
  });
}

const realFetch = globalThis.fetch;
let asked: { url: string; init?: RequestInit }[] = [];
let answer: (url: string) => Response = () => Response.json({ ok: 1 });
test.beforeEach(() => {
  asked = [];
  answer = () => Response.json({ ok: 1 });
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    asked.push({ url: String(url), init });
    return answer(String(url));
  }) as typeof fetch;
});
test.afterEach(() => { globalThis.fetch = realFetch; });

const CUPS = CUP_BOARD_COLUMNS.join(",");
const PAGES = join(__dirname, "..", "src", "pages", "trivela");

// ---------------------------------------------------------------- S1

test.describe("S1: a route takes its own query keys and no others", () => {
  /** What the site itself asks, spelled as its readers spell it. */
  const SITE_ASKS = [
    `picker/board?days=${DEFAULT_DAYS}`, `picker/review?back=${DEFAULT_DAYS}`,
    `picker/board?days=${DEFAULT_DAYS}&leagues=${encodeURIComponent(CUPS)}`,
    `picker/review?back=${DEFAULT_DAYS}&leagues=${encodeURIComponent(CUPS)}`,
    `championships/board?days=${DEFAULT_DAYS}`,
    `championships/review?back=${DEFAULT_DAYS}`,
    `board/soon?days=${SOON_ASK_DAYS}`,
    "mls/schedule?days=7", "epl/schedule", "epl/standings", "epl/odds",
    "epl/markets/discovery", "friendlies/fixtures?days=2",
    "friendlies/fixtures/12345", "xg/friendlies?days=1",
    "comp/ucl/fixtures?days=14", "comp/ucl/match/401915416",
    "field/leagues", "site/stats", "news/fixture/401915416",
  ];
  for (const path of SITE_ASKS) {
    test(`forwards ${path.slice(0, 70)}, verbatim`, async () => {
      const r = await league(path);
      expect(r.status, JSON.stringify(r.body)).toBe(200);
      expect(asked.map((a) => new URL(a.url).pathname + new URL(a.url).search))
        .toEqual([`/api/${path}`]);
    });
  }

  test("every narrowed page's column set is one the boards answer", async () => {
    // read off the pages, so a third narrowed page fails here by name
    // rather than drawing an error in production
    const narrowed = readdirSync(PAGES).filter((f) => f.endsWith(".tsx"))
      .flatMap((f) => [...readFileSync(join(PAGES, f), "utf8")
        .matchAll(/^\s+only=\{\[([^\]]*)\]\}/gm)]
        .map((m) => m[1].replace(/["\s]/g, "")));
    expect(narrowed.sort()).toEqual(["eflcup", "ucl"]);
    for (const l of narrowed) {
      for (const p of [`picker/board?days=${DEFAULT_DAYS}`,
                       `picker/review?back=${DEFAULT_DAYS}`]) {
        expect((await league(`${p}&leagues=${l}`)).status, `${p} ${l}`).toBe(200);
      }
    }
  });

  /** What the e2e specs ask and the site does not: refused on an app the
   *  harness did not start, which is every deployment. */
  const HARNESS_ONLY = [
    "mls/schedule?days=7&__holdout_probe=1",
    "picker/board?days=2", "picker/board?days=8&leagues=mls",
    "picker/review?back=1", "picker/review?back=7",
    "picker/review?back=8&leagues=mls", "picker/review?back=8&shots=false",
  ];
  test("the harness's keys and values pass only under its own variable",
    async () => {
      const was = process.env.SUGGESTER_E2E_QUERY_KEYS;
      try {
        for (const [value, status] of [["on", 200], ["1", 400], ["", 400]] as const) {
          process.env.SUGGESTER_E2E_QUERY_KEYS = value;
          for (const path of HARNESS_ONLY) {
            expect((await league(path)).status, `${path} under "${value}"`)
              .toBe(status);
          }
        }
        // and it opens nothing else
        process.env.SUGGESTER_E2E_QUERY_KEYS = "on";
        for (const path of ["picker/board?days=3", "picker/board?days=8&shots=true",
                            "picker/review?back=8&shots=1", "mls/schedule?cb=1"]) {
          expect((await league(path)).status, path).toBe(400);
        }
      } finally {
        if (was === undefined) delete process.env.SUGGESTER_E2E_QUERY_KEYS;
        else process.env.SUGGESTER_E2E_QUERY_KEYS = was;
      }
    });

  const REFUSED = [
    "picker/board?days=8&x=1", "picker/board?days=8&date=20261221",
    "picker/board?days=8&leagues=ucl&leagues=mls",
    "picker/board?days=8&leagues=uel", "picker/board?days=8&leagues=eflcup,ucl",
    "picker/board?days=8&leagues=", "picker/board?days=9", "picker/board?days=08",
    "picker/board?=1", "picker/review?back=30", "picker/review?back=8&shots=1",
    "championships/board?days=7", "championships/board?days=8&date=20261221",
    "championships/review?back=8&date=20261221",
    "board/soon?days=4&_=17", "mls/schedule?days=7&cb=1", "mls/standings?days=7",
    "epl/scoreboard?t=1", "field/leagues?v=2", "site/stats?x=1",
    "comp/ucl/match/401915416?x=1", "comp/ucl/ratings?days=1",
    "friendlies/fixtures/12345?x=1",
    ...HARNESS_ONLY,
  ];
  for (const path of REFUSED) {
    test(`refuses ${path}, asking no backend`, async () => {
      const r = await league(path);
      expect(r.status).toBe(400);
      const b = r.body as { error: string; reason: string; detail: string };
      expect(b.error).toBe("invalid_parameter");
      expect(b.reason).toBe("invalid_parameter");
      expect(b.detail.toLowerCase()).toContain("no backend was contacted");
      expect(r.headers["cache-control"]).toBeUndefined();
      expect(asked).toEqual([]);
    });
  }

  test("respelling an accepted query still passes: the limit QUERY_KEYS states",
    async () => {
      // not a wish: if one of these starts being refused, the comment on
      // QUERY_KEYS is out of date and says so here
      for (const q of ["days=8&&&", "%64ays=8", "days=%38", "leagues=ucl&days=8"]) {
        expect(proxyLib.queryBreach("picker/board", q), q).toBeNull();
      }
      expect(proxyLib.queryBreach("epl/standings", "&&&")).toBeNull();
    });

  test("an old tab's cup list is told to reload, in words the card prints whole",
    async () => {
      const old = [...CUP_BOARD_COLUMNS].slice(0, -1).join(",");
      for (const path of [
        `picker/board?days=${DEFAULT_DAYS}&leagues=${encodeURIComponent(old)}`,
        `picker/review?back=${DEFAULT_DAYS}&leagues=${encodeURIComponent(old)}`,
        `championships/board?days=${DEFAULT_DAYS - 1}`,
      ]) {
        const r = await league(path);
        expect(r.status, path).toBe(400);
        // the two steps the page takes between this body and its card
        const said = readFailure(detailText(r.body, r.status));
        expect(said?.said, path).toMatch(/older version.*Reload the page/);
        expect(said?.redacted, path).toBe(false);
      }
    });

  test("the caller's own key is not quoted back", async () => {
    const r = await league("mls/schedule?%3Cscript%3E=1");
    expect(r.status).toBe(400);
    expect(JSON.stringify(r.body)).not.toContain("script");
  });
});

// ------------------------------------------------- S4 and S7, per relay

const TOKEN = { "x-admin-token": "test-token" };
const resolved = () => Response.json({
  resolved_fixture: { fixture_id: 7, competition: "mls-2026" } });
/** Each relay, and the backend path its final answer comes from; anything
 *  asked before that (the resolver) gets a good answer. */
const RELAYS: { name: string; h: Handler; last: string;
  o: Parameters<typeof call>[1] }[] = [
  { name: "trading-status", h: tradingStatus as Handler,
    last: "/api/admin/trading/status", o: { headers: TOKEN } },
  { name: "trading-book (operatorRelay)", h: tradingBook as Handler,
    last: "/api/admin/trading/", o: { headers: TOKEN } },
  { name: "trading-kill (operatorRelay write)", h: tradingKill as Handler,
    last: "/api/admin/trading/kill",
    o: { method: "POST", headers: TOKEN, body: { minutes: 5 } } },
  { name: "watched-strip", h: watchedStrip as Handler,
    last: "/api/bet-suggester/watched-strip", o: { headers: TOKEN } },
  { name: "tape-now", h: tapeNow as Handler,
    last: "/api/admin/live/tape-now", o: { method: "POST", headers: TOKEN } },
  { name: "live-watchlist GET", h: liveWatchlist as Handler,
    last: "/api/admin/live/watchlist", o: { headers: TOKEN } },
  { name: "sync-positions", h: syncPositions as Handler,
    last: "/api/admin/live/watchlist/sync-positions",
    o: { method: "POST", headers: TOKEN } },
  { name: "card", h: cardHandler as Handler, last: "/api/mls-2026/card/7",
    o: { query: { competition: "mls-2026", eventId: "401878768" } } },
];
const HTML = "<!doctype html><script>alert(1)</script>";

for (const r of RELAYS) {
  test(`S7: ${r.name} never relays an HTML body as HTML`, async () => {
    const upstream = (status: number, body: string) => (u: string) =>
      u.includes(r.last) ? new Response(body, { status,
        headers: { "content-type": "text/html" } }) : resolved();

    answer = upstream(200, HTML);
    const page = await call(r.h, r.o);
    expect(asked.some((a) => a.url.includes(r.last))).toBe(true);
    expect(page.headers["content-type"]).toBe("application/json");
    expect(page.status, "a 2xx that is no payload may not stay a 2xx").toBe(502);
    expect(page.body).toMatchObject({
      reason: "backend_response_not_json", upstream_status: 200, body: HTML });

    answer = upstream(503, HTML);
    const down = await call(r.h, r.o);
    expect(down.status).toBe(503);
    expect(down.headers["content-type"]).toBe("application/json");

    // JSON mislabelled upstream: the bytes are untouched, the label is ours
    answer = upstream(200, '{"a": 1.0}');
    const mislabelled = await call(r.h, r.o);
    expect(mislabelled.status).toBe(200);
    expect(mislabelled.body).toBe('{"a": 1.0}');
    expect(mislabelled.headers["content-type"]).toBe("application/json");
  });

  test(`S4: ${r.name} names a redirect and does not follow it`, async () => {
    answer = (u) => u.includes(r.last)
      ? new Response(null, { status: 307,
        headers: { location: "https://elsewhere.invalid/internal" } })
      : resolved();
    const out = await call(r.h, r.o);
    expect(out.status).toBe(502);
    const body = typeof out.body === "string" ? JSON.parse(out.body) : out.body;
    expect(body).toMatchObject({ reason: "backend_redirected", upstream_status: 307 });
    expect(JSON.stringify(body)).not.toContain("elsewhere");
    for (const a of asked) expect(a.init?.redirect, a.url).toBe("manual");
  });
}

test("S7: the bulk resolver's gate refusal is application/json too", async () => {
  answer = () => new Response(HTML, { status: 403,
    headers: { "content-type": "text/html" } });
  const out = await call(resolveWatchlist as Handler,
    { method: "POST", body: { event_ids: ["401878768"] } });
  expect(out.status).toBe(403);
  expect(out.headers["content-type"]).toBe("application/json");
  expect(out.body).toMatchObject({ reason: "backend_response_not_json" });
});

test("S4: the league proxy names a redirect as a 502, uncached", async () => {
  for (const status of [301, 302, 307, 308]) {
    answer = () => new Response(null, { status,
      headers: { location: "https://elsewhere.invalid/" } });
    const out = await league("epl/standings");
    expect(out.status).toBe(502);
    expect(out.body).toMatchObject({ reason: "backend_redirected", upstream_status: status });
    expect(out.headers["cache-control"]).toBeUndefined();
  }
  for (const a of asked) expect(a.init?.redirect).toBe("manual");
});

test("S4: a resolver that redirects is reported by its own status", async () => {
  answer = () => new Response(null, { status: 302 });
  const out = await call(cardHandler as Handler,
    { query: { competition: "mls-2026", eventId: "401878768" } });
  expect(out.status).toBe(502);
  expect((out.body as { error: string }).error).toContain("resolver returned 302");
});

// --------------------------------------------------------------- N-5

test("N-5: Retry-After is relayed from a 429 or 503, well-formed only", async () => {
  const DATE = "Mon, 21 Dec 2026 08:00:00 GMT";
  const relays: [string, () => Promise<Out>][] = [
    ["proxy()", () => league("epl/standings")],
    ["relayJson", () => call(tradingStatus as Handler, { headers: TOKEN })],
  ];
  const cases: [number, string, string | undefined][] = [
    [429, "30", "30"], [503, "120", "120"], [503, DATE, DATE],
    [503, "1234567", undefined], [503, "-1", undefined], [503, "1.5", undefined],
    [429, "soon", undefined], [503, `${DATE}, 5`, undefined],
    [503, "2026-12-21T08:00:00Z", undefined],
    [500, "30", undefined], [404, "30", undefined], [200, "30", undefined],
  ];
  for (const [name, ask] of relays) {
    for (const [status, sent, want] of cases) {
      const headers = { "retry-after": sent };
      answer = () => Response.json({ detail: "no" }, { status, headers });
      const out = await ask();
      expect(out.status, name).toBe(status);
      expect(out.headers["retry-after"], `${name} ${status} ${sent}`).toBe(want);
    }
    // a gateway's own 503 page says when to come back too
    answer = () => new Response(HTML, { status: 503, headers: { "retry-after": "9" } });
    expect((await ask()).headers["retry-after"], name).toBe("9");
    answer = () => Response.json({}, { status: 503 });
    expect((await ask()).headers["retry-after"], name).toBeUndefined();
  }
});

// ---------------------------------------------------------------- P3

test.describe("P3: slow-changing public reads may be held at the edge", () => {
  const HELD: Record<string, [number, number]> = {
    "field/leagues": [300, 600], "field/cups": [300, 600],
    "field/nations": [300, 600], "site/stats": [600, 3600],
    "comp/ucl/ratings": [300, 900], "comp/leagues-cup/ratings": [300, 900],
    "comp/ucl/tournament": [60, 240],
    "epl/standings": [60, 120], "ligue1/standings": [60, 120],
    "mls/schedule?days=7": [60, 120], "friendlies/schedule?days=7": [60, 120],
    // unchanged since C-19
    "picker/board?days=8": [60, 600], "board/soon?days=4": [60, 600],
  };
  for (const [path, [fresh, stale]] of Object.entries(HELD)) {
    test(`${path}: ${fresh}s fresh, ${stale}s stale`, async () => {
      expect((await league(path)).headers["cache-control"])
        .toBe(`public, s-maxage=${fresh}, stale-while-revalidate=${stale}`);
      // never with a credential, a cookie, or an answer that is not a 200
      for (const h of [{ cookie: "a=b" }, { authorization: "Bearer x" }, TOKEN]) {
        expect((await league(path, h as Record<string, string>))
          .headers["cache-control"], JSON.stringify(h)).toBeUndefined();
      }
      for (const status of [404, 500, 503]) {
        answer = () => Response.json({ detail: "no" }, { status });
        expect((await league(path)).headers["cache-control"], String(status))
          .toBeUndefined();
      }
      answer = () => new Response(HTML, { status: 200 });
      expect((await league(path)).headers["cache-control"]).toBeUndefined();
    });
  }

  /** 200s that mean "not yet" or "the read failed", in the backend's own
   *  shapes (site_stats.assemble, comp_tournament, the schedule and
   *  standings routes). */
  const NOT_READY: [string, unknown][] = [
    ["site/stats", { schema: "site-stats-v1", figures: {}, pending: ["markets"] }],
    ["comp/asean/tournament", { available: false, reason: "the fixture read FAILED" }],
    ["mls/schedule?days=7", { fixtures: [], generated_at: "x" }],
    ["epl/standings", { tables: [], generated_at: "x" }],
    ["bundesliga/standings", { tables: null }],
    ["mls/standings", { conferences: [], generated_at: "x" }],
    ["picker/board?days=8", { available: false }],
    ["field/leagues", null],
  ];
  for (const [path, body] of NOT_READY) {
    test(`a not-ready 200 on ${path} is held 15s and never served stale: `
      + JSON.stringify(body).slice(0, 40), async () => {
      answer = () => Response.json(body);
      const r = await league(path);
      expect(r.status).toBe(200);
      expect(r.body).toEqual(body);
      expect(r.headers["cache-control"]).toBe("public, s-maxage=15");
      // and the short hold is no way round the credential rule
      expect((await league(path, { cookie: "a=b" })).headers["cache-control"])
        .toBeUndefined();
    });
  }

  test("a ready 200 keeps its full hold, and a route never held stays so",
    async () => {
      for (const [path, body, control] of [
        ["site/stats", { pending: [], figures: {} },
          "public, s-maxage=600, stale-while-revalidate=3600"],
        ["comp/asean/tournament", { available: true, groups: [] },
          "public, s-maxage=60, stale-while-revalidate=240"],
        ["mls/standings", { conferences: [{ conference: "East", entries: [] }] },
          "public, s-maxage=60, stale-while-revalidate=120"],
        // only the TOP level is read: one empty column is not a failed board
        ["picker/board?days=8", { rows: [], leagues: { epl: { fixtures: [] } } },
          "public, s-maxage=60, stale-while-revalidate=600"],
      ] as const) {
        answer = () => Response.json(body);
        expect((await league(path)).headers["cache-control"], path).toBe(control);
      }
      answer = () => Response.json({ fixtures: [] });
      expect((await league("epl/scoreboard")).headers["cache-control"])
        .toBeUndefined();
    });

  const LIVE_READS = [
    "epl/match/401878768", "epl/match/401878768/saved-rung",
    "comp/ucl/match/401915416", "comp/ucl/fixtures?days=14",
    "comp/ucl/markets", "comp/ucl/status", "minutes/epl/401878768",
    "live-performance/401878768", "epl/scoreboard", "epl/markets",
    "epl/markets/discovery", "epl/odds", "laliga/status",
    "friendlies/fixtures?days=2", "news/fixture/401878768",
  ];
  for (const path of LIVE_READS) {
    test(`${path} is never held`, async () => {
      const r = await league(path);
      expect(r.status, JSON.stringify(r.body)).toBe(200);
      expect(r.headers["cache-control"]).toBeUndefined();
    });
  }
});

// ------------------------------------------ through the app's real proxy

test("the built app: an unknown key is a 400, a held read carries its header",
  async ({ request }) => {
    const bad = await request.get("/api/mls/schedule?days=7&cb=1");
    expect(bad.status()).toBe(400);
    expect((await bad.json()).reason).toBe("invalid_parameter");
    expect(bad.headers()["cache-control"] ?? "").not.toMatch(/s-maxage/);

    const ok = await request.get("/api/epl/standings?__standin_delay_ms=0");
    expect(ok.status()).toBe(200);
    expect(ok.headers()["cache-control"])
      .toBe("public, s-maxage=60, stale-while-revalidate=120");
    const failed = await request.get("/api/epl/standings");
    expect(failed.status()).toBe(503);
    expect(failed.headers()["cache-control"] ?? "").not.toMatch(/s-maxage/);
  });
