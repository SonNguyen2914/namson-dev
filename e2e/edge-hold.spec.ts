import { createRequire } from "node:module";
import { expect, test } from "@playwright/test";
import {
  AHEAD, LIVE, SERVER_KEEP_MS, SETTLED, heldControl, holdFor, isShared,
} from "../src/lib/edgeHold";
import { agedBy, heldMs } from "../src/lib/heldAge";
import {
  LEAGUE_PROXY_ALLOWED, proxyLeague,
} from "../src/lib/suggesterProxy";
import cardHandler from "../src/pages/api/card/[competition]/[eventId]";
import tradingStatus from "../src/pages/api/ops/trading-status";
import tradingBook from "../src/pages/api/ops/trading-book";
import watchedStrip from "../src/pages/api/bet-suggester/watched-strip";

// ONE READ FOR EVERYBODY WATCHING THE SAME MATCH (2026-12-27).
//
// Hermetic: the handlers run as functions with `fetch` and the clock
// replaced. The built app and its pages are at the end.

const T0 = Date.parse("2026-12-27T20:00:00Z");
const MIN = 60_000;
const iso = (ms: number) => new Date(ms).toISOString();

type Out = { status: number; body: unknown; headers: Record<string, string> };
type Handler = (req: never, res: never) => unknown;

async function call(h: Handler, url: string, query: Record<string, unknown>,
  headers: Record<string, string> = {}): Promise<Out> {
  const out: Out = { status: 200, body: undefined, headers: {} };
  const res = {
    status(c: number) { out.status = c; return res; },
    json(b: unknown) { out.body = b; return res; },
    send(b: unknown) { out.body = b; return res; },
    setHeader(k: string, v: string) { out.headers[k.toLowerCase()] = v; return res; },
  };
  await h({ method: "GET", url, query, headers, socket: {} } as never, res as never);
  return out;
}
function league(path: string, headers: Record<string, string> = {}, url = `/api/${path}`) {
  const [prefix, ...segs] = path.split("?")[0].split("/");
  return call((q, s) => proxyLeague(q, s, prefix), url, { path: segs }, headers);
}
const card = (id = "401878768", headers: Record<string, string> = {}, query = "") =>
  call(cardHandler as Handler, `/api/card/epl-2026/${id}${query}`,
    { competition: "epl-2026", eventId: id }, headers);

const realFetch = globalThis.fetch;
const realNow = Date.now;
let now = T0;
let asked: { url: string; init?: RequestInit }[] = [];
let answer: (url: string) => Response | Promise<Response>;
test.beforeEach(() => {
  // a minute on, so that nothing an earlier test read is still young
  now = Math.max(now, T0) + MIN;
  Date.now = () => now;
  asked = [];
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    asked.push({ url: String(url), init });
    return answer(String(url));
  }) as typeof fetch;
});
test.afterEach(() => { globalThis.fetch = realFetch; Date.now = realNow; });

// ------------------------------------------------------- the answers, by route

const kicked = () => iso(now - 30 * MIN);
const match = (state: string, at: string, score = "1") =>
  ({ match: { id: "1", state, date: at, home: { score } } });
/** each shared route with a full answer from a match under way */
const SHARED: Record<string, () => unknown> = {
  "epl/match/401878768": () => match("in", kicked()),
  "comp/ligue1/match/401878768": () => match("in", kicked()),
  "minutes/epl/401878768": () => ({ available: true, state: "in", kickoff_utc: kicked() }),
  "live-performance/401878768": () => ({ latest: { minute: 30 }, kickoff: kicked() }),
  "news/fixture/401878768": () => ({ resolved_fixture:
    { fixture_id: 7, competition: "epl-2026", kickoff_utc: kicked() } }),
  "epl/scoreboard": () => ({ fixtures: [{ state: "in", date: kicked() }] }),
  "friendlies/scoreboard": () => ({ fixtures: [{ state: "in", date: kicked() }] }),
  "epl/markets": () => ({ games: [{ event_ticker: "x" }] }),
  "epl/odds": () => ({ odds: [{ espn_event_id: "1" }] }),
  "comp/ucl/fixtures?days=14": () => ({ fixtures: [{ state: "in", kickoff_utc: kicked() }] }),
  "comp/ucl/markets": () => ({ status: "ok", events: [{}] }),
  "friendlies/fixtures?days=2": () => ({ fixtures: [{ status: "1H", kickoff_utc: kicked() }] }),
  "friendlies/fixtures/12345": () => ({ fixture: { status: "1H", kickoff_utc: kicked() } }),
  "friendlies/markets": () => ({ fixtures: [{ status: "mapped" }] }),
  "xg/friendlies?days=1": () => ({ fixtures: [{}] }),
};
const LIVE_CONTROL = "public, s-maxage=3, stale-while-revalidate=2";

for (const [path, body] of Object.entries(SHARED)) {
  test(`${path} in play: 5 s in all, and says when it was read`, async () => {
    answer = () => Response.json(body());
    const r = await league(path);
    expect(r.status).toBe(200);
    expect(r.body).toEqual(body());
    expect(r.headers["cache-control"]).toBe(LIVE_CONTROL);
    expect(r.headers["x-read-at"]).toBe(`${now};max=5`);
  });

  test(`${path}: 50 at once are one read, and a failure is nobody's copy`, async () => {
    let open = () => {};
    const gate = new Promise<void>((ok) => { open = ok; });
    answer = async () => { await gate; return Response.json(body()); };
    const crowd = Array.from({ length: 50 }, () => league(path));
    await Promise.resolve();
    open();
    for (const r of await Promise.all(crowd)) expect(r.body).toEqual(body());
    expect(asked).toHaveLength(1);

    now += SERVER_KEEP_MS;
    for (const status of [404, 429, 500, 502, 503]) {
      answer = () => Response.json({ detail: "busy" }, { status, headers: { "retry-after": "9" } });
      const n = asked.length;
      const bad = await league(path);
      expect(bad.status).toBe(status);
      expect(bad.headers["cache-control"]).toBeUndefined();
      expect(bad.headers["x-read-at"]).toBeUndefined();
      await league(path);
      expect(asked.length - n, `a ${status} was kept`).toBe(2);
    }
    answer = () => Response.json(body());
    expect((await league(path)).status, "an outage outlived itself").toBe(200);
  });
}

test("what is not an answer is passed on and forgotten", async () => {
  const NOT: [string, unknown][] = [
    ["epl/match/1", {}], ["epl/match/1", { match: null }], ["epl/match/1", null],
    ["minutes/epl/1", { available: false, code: "read_failed" }],
    ["live-performance/1", { latest: null, series: [] }],
    ["news/fixture/1", { resolved_fixture: { fixture_id: null } }],
    ["news/fixture/1", { availability: { state: "plane_dormant" } }],
    ["epl/scoreboard", { fixtures: [] }], ["epl/markets", { games: [], unavailable: ["x"] }],
    ["epl/odds", { odds: [] }], ["epl/odds", { odds: [{}], errors: { approval: "X" } }],
    ["comp/ucl/markets", { status: "unavailable", events: [{}] }],
    ["friendlies/fixtures?days=2", { fixtures: [] }],
  ];
  for (const [path, body] of NOT) {
    answer = () => Response.json(body);
    const n = asked.length;
    for (let i = 0; i < 2; i++) {
      const r = await league(path);
      expect(r.headers["cache-control"], `${path} ${JSON.stringify(body)}`).toBeUndefined();
      expect(r.headers["x-read-at"]).toBeUndefined();
    }
    expect(asked.length - n, `${path} ${JSON.stringify(body)} was kept`).toBe(2);
  }
  // not JSON, and a redirect
  answer = () => new Response("<html>", { status: 200 });
  expect((await league("epl/match/2"))).toMatchObject({ status: 502, headers: {} });
  answer = () => new Response(null, { status: 307, headers: { location: "https://x.invalid" } });
  expect((await league("epl/match/2"))).toMatchObject({ status: 502, headers: {} });
});

test("an answer the backend marks private, or that sets a cookie, is not shared",
  async () => {
    for (const headers of [{ "cache-control": "no-store" }, { "cache-control": "private, max-age=9" },
                           { "set-cookie": "a=b" }] as Record<string, string>[]) {
      answer = () => Response.json(match("in", kicked()), { headers });
      const n = asked.length;
      for (let i = 0; i < 2; i++) {
        expect((await league("epl/match/3")).headers["cache-control"]).toBeUndefined();
      }
      expect(asked.length - n).toBe(2);
    }
  });

// ------------------------------------------------------------- how long

test("the hold follows the match", () => {
  const h = new Headers();
  const hold = (state: string | undefined, at: number) =>
    holdFor("epl/match/1", match(state as string, iso(at)), h, T0);
  expect(hold("pre", T0 + 3 * 60 * MIN)).toEqual(AHEAD);
  // the last hold before the match ends where the live window begins
  expect(hold("pre", T0 + 15 * MIN + 12_000)).toEqual({ fresh: 12, stale: 0 });
  for (const m of [15, 10, 1, 0, -1, -20]) expect(hold("pre", T0 + m * MIN)).toEqual(LIVE);
  // half time, extra time, a word nobody knows, a match at full time
  for (const s of ["in", "HT", "ET", "unheard-of", "post"]) {
    expect(hold(s, T0 - 110 * MIN), s).toEqual(LIVE);
  }
  expect(hold("post", T0 - 5 * 60 * MIN)).toEqual(SETTLED);
  // still running five hours later: a long delay is not a result
  expect(hold("in", T0 - 5 * 60 * MIN)).toEqual(LIVE);
  // no date, or a date that is no date
  expect(holdFor("epl/match/1", { match: { state: "pre" } }, h, T0)).toEqual(LIVE);
  expect(holdFor("epl/match/1", match("pre", "soon"), h, T0)).toEqual(LIVE);
  // an old copy the backend serves in place of a failed read
  expect(holdFor("epl/match/1", { ...match("post", iso(T0 - 9e7)), stale: true }, h, T0))
    .toEqual(LIVE);
  // one match in play makes the whole list live
  expect(holdFor("epl/scoreboard", { fixtures: [
    { state: "post", date: iso(T0 - 9e7) }, { state: "in", date: iso(T0 - MIN) },
    { state: "pre", date: iso(T0 + 9e7) }] }, h, T0)).toEqual(LIVE);
  expect(LIVE.fresh + LIVE.stale).toBeLessThanOrEqual(5);
});

test("what this server's copy has used is taken off what the CDN may use", async () => {
  expect(heldControl(LIVE, 0)).toBe(LIVE_CONTROL);
  for (let age = 0; age <= 7000; age += 50) {
    const c = heldControl(LIVE, age);
    const n = (re: RegExp) => Number(re.exec(c ?? "")?.[1] ?? 0);
    const cdn = n(/s-maxage=(\d+)/) + n(/revalidate=(\d+)/);
    if (c) expect(age / 1000 + cdn, `${age}`).toBeLessThanOrEqual(5);
    else expect(age).toBeGreaterThan(4000);
  }
  answer = () => Response.json(match("in", kicked()));
  await league("epl/match/4");
  const read = now;
  now += 1500;
  const later = await league("epl/match/4");
  expect(asked).toHaveLength(1);
  expect(later.headers["cache-control"]).toBe("public, s-maxage=1, stale-while-revalidate=2");
  expect(later.headers["x-read-at"], "a copy must say when it was READ").toBe(`${read};max=5`);
  now += 500;
  await league("epl/match/4");
  expect(asked).toHaveLength(2);
});

/** The CDN as Vercel documents it: one copy per key; fresh for s-maxage; for
 *  the stale window served while ONE request refreshes it; nothing without
 *  the header. */
function cdn(origin: (path: string) => Promise<Out>) {
  const kept = new Map<string, { out: Out; at: number; fresh: number; stale: number; busy: boolean }>();
  const store = (path: string, out: Out) => {
    const m = /s-maxage=(\d+)(?:, stale-while-revalidate=(\d+))?/.exec(out.headers["cache-control"] ?? "");
    if (out.status === 200 && m) {
      kept.set(path, { out, at: now, fresh: Number(m[1]) * 1000,
        stale: Number(m[2] ?? 0) * 1000, busy: false });
    }
    return out;
  };
  return async (path: string): Promise<Out> => {
    const k = kept.get(path);
    const age = k ? now - k.at : Infinity;
    if (k && age < k.fresh) return k.out;
    if (k && age < k.fresh + k.stale) {
      if (!k.busy) {
        k.busy = true;
        void origin(path).then((o) => { k.busy = false; store(path, o); });
      }
      return k.out;
    }
    return store(path, await origin(path));
  };
}

test("a goal, a red card and the whistle arrive within 5 s for everyone, "
  + "through both copies and two regions", async () => {
    const kick = now;
    /** the truth, changing at awkward moments */
    const truth = (t: number) => {
      const s = (t - kick) / 1000;
      return { state: s < 7 ? "pre" : s < 611 ? "in" : "post",
               score: String([33.3, 191.7, 402.1].filter((g) => s >= g).length) };
    };
    answer = () => {
      const w = truth(now);
      return Response.json(match(w.state, iso(kick), w.score));
    };
    const regions = [cdn((p) => league(p)), cdn((p) => league(p))];
    let worst = 0;
    let served = 0;
    for (let i = 0; i < 7000; i++) {
      now += 97 + (i * 37) % 11;
      const o = await regions[i % 3 === 0 ? 1 : 0]("epl/match/5");
      await Promise.resolve();
      const m = (o.body as { match: { state: string; home: { score: string } } }).match;
      const readAt = Number(o.headers["x-read-at"].split(";")[0]);
      // what is shown is what was true when the answer says it was read
      expect({ state: m.state, score: m.home.score }).toEqual(truth(readAt));
      worst = Math.max(worst, now - readAt);
      served += 1;
    }
    expect(worst).toBeLessThanOrEqual(5000);
    expect(worst, "nothing was shared").toBeGreaterThan(1000);
    expect(asked.length).toBeLessThan(served / 15);
  });

test("a read that never ends is not waited for by everyone after it", async () => {
  answer = () => new Promise<Response>(() => {});
  void league("epl/match/21");
  await Promise.resolve();
  answer = () => Response.json(match("in", kicked()));
  now += 10_000;
  let joined = true;
  void league("epl/match/21").then(() => { joined = false; });
  await new Promise((ok) => setTimeout(ok, 20));
  expect(joined, "a read still within its time is shared").toBe(true);
  now += 10_000;
  expect((await league("epl/match/21")).status).toBe(200);
  expect(asked).toHaveLength(2);
});

test("a late read does not replace the copy a newer one left", async () => {
  let late: (r: Response) => void = () => {};
  answer = () => new Promise<Response>((ok) => { late = ok; });
  const first = league("epl/match/22");
  await Promise.resolve();
  now += 20_000;
  answer = () => Response.json(match("in", kicked(), "2"));
  await league("epl/match/22");
  late(Response.json(match("in", kicked(), "1")));
  await first;
  expect((await league("epl/match/22")).body).toMatchObject({ match: { home: { score: "2" } } });
  expect(asked).toHaveLength(2);
});

test("many other matches do not end the sharing of this one", async () => {
  answer = () => Response.json(match("in", kicked()));
  for (let i = 0; i < 230; i++) await league(`epl/match/${5000 + i}`);
  const n = asked.length;
  await league("epl/match/23");
  await league("epl/match/23");
  expect(asked.length - n).toBe(1);
  const kept = (globalThis as { __sharedReads?: Map<string, unknown> }).__sharedReads;
  expect(kept?.size).toBeLessThanOrEqual(200);
});

test("a match whose prices could not be read is not held like a whole answer", () => {
  const far = match("pre", iso(T0 + 3 * 60 * MIN));
  const done = match("post", iso(T0 - 9 * 60 * MIN));
  for (const part of [
    { book_meta: { status: "unavailable" } }, { book_match: { status: "unavailable" } },
    { books: { status: "unavailable" } },
    { book_meta: { status: "ok", families: { totals: { status: "unavailable" } } } },
  ]) {
    for (const m of [far, done]) {
      expect(holdFor("epl/match/1", { ...m, ...part }, new Headers(), T0),
        JSON.stringify(part)).toEqual(LIVE);
    }
  }
  expect(holdFor("epl/match/1", { ...far, book_meta: { status: "ok" } }, new Headers(), T0))
    .toEqual(AHEAD);
});

test("a stopped backend is named the same when two routes shared the read", async () => {
  // each route is built apart: a second copy of the modules, one shared store
  const load = createRequire(__filename);
  const own = () => {
    for (const k of Object.keys(load.cache)) {
      if (/[\\/]src[\\/](lib|pages)[\\/]/.test(k)) delete load.cache[k];
    }
  };
  own();
  const other = load("../src/pages/api/card/[competition]/[eventId]").default as Handler;
  expect(other, "the control: a second copy").not.toBe(cardHandler);
  answer = async () => Response.json(
    { status: "error", code: 404, message: "Application not found" }, { status: 404 });
  const [news, c] = await Promise.all([
    league("news/fixture/401878768"),
    call(other, "/api/card/epl-2026/401878768",
      { competition: "epl-2026", eventId: "401878768" })]);
  own();
  expect(asked).toHaveLength(1);
  for (const r of [news, c]) {
    expect(r).toMatchObject({ status: 503, body: { reason: "backend_unreachable" },
      headers: { "cache-control": "private, no-store" } });
  }
});

// ----------------------------------------------------- nothing of a caller's

test("nothing of a caller's is forwarded or kept", async () => {
    answer = () => Response.json(match("in", kicked()));
    for (const h of [{ cookie: "a=b" }, { authorization: "Bearer x" },
                     { "x-admin-token": "t" }] as Record<string, string>[]) {
      const r = await league("epl/match/6", { ...h, "if-none-match": "\"x\"" });
      expect(r.status).toBe(200);
      expect(r.headers["cache-control"]).toBeUndefined();
    }
    expect(asked).toHaveLength(1);
    expect(asked[0].init?.headers).toEqual({ "Content-Type": "application/json" });
  });

test("no operator route is shared, and none answers with a shared header", async () => {
  for (const r of ["ops/trading-status", "ops/trading-kill", "ops/trading-halt",
    "ops/trading-kill-lift", "bet-suggester/watched-strip", "analyst/status",
    "admin/trading/status", "mls/journal", "mls/risk", "comp/ucl/journal",
    "comp/ucl/status", "laliga/status", "comp/ucl/drift", "picker/board",
    "epl/match/1/saved-rung", "epl/match/1/", "x/epl/match/1"]) {
    expect(isShared(r), r).toBe(false);
  }
  // every shared route is one its proxy forwards
  for (const path of Object.keys(SHARED)) {
    expect(LEAGUE_PROXY_ALLOWED[path.split("/")[0]], path).toBeDefined();
  }
  answer = () => Response.json({ ...match("in", kicked()), card: {}, fixtures: [{}] });
  for (const h of [tradingStatus, tradingBook, watchedStrip] as Handler[]) {
    const n = asked.length;
    for (let i = 0; i < 2; i++) {
      const r = await call(h, "/api/ops/x", {}, { "x-admin-token": "test-token" });
      expect(r.headers["cache-control"] ?? "").not.toMatch(/s-maxage|public/);
      expect(r.headers["x-read-at"]).toBeUndefined();
    }
    expect(asked.length - n, "an operator read was shared").toBe(2);
  }
});

test("only the route's own address is held, and an unknown key is refused",
  async () => {
    answer = () => Response.json(match("in", kicked()));
    await league("epl/match/401878768");
    const r = await league("epl/match/401878768", {}, "/api/epl/match/1");
    expect(r.headers["cache-control"]).toBeUndefined();
    expect(asked).toHaveLength(1);
    expect((await league("epl/match/401878768?x=1")).status).toBe(400);
    expect((await card("401878768", {}, "?x=1")).status).toBe(400);
    expect(asked).toHaveLength(1);
  });

// --------------------------------------------------------------------- the card

const cardBody = (state: string, at: string, espn = "401878768") => ({
  content_hash: "h", live_tick: { age_seconds: 4 },
  card: { layers: { identity: { espn_event_id: espn, status: state, kickoff_utc: at } } } });
const cardAnswers = (state: string, at: () => string, espn?: string) => (u: string) =>
  u.includes("/news/fixture/") ? Response.json({ resolved_fixture:
    { fixture_id: 7, competition: "epl-2026", kickoff_utc: at() } })
    : Response.json(cardBody(state, at(), espn));

test("the card: one crowd, two reads, the bytes untouched, on the match's clock",
  async () => {
    answer = cardAnswers("in", kicked);
    const crowd = await Promise.all(Array.from({ length: 40 }, () => card()));
    expect(asked.map((a) => new URL(a.url).pathname))
      .toEqual(["/api/news/fixture/401878768", "/api/epl-2026/card/7"]);
    for (const r of crowd) {
      expect(r.status).toBe(200);
      expect(r.body).toBe(JSON.stringify(cardBody("in", kicked())));
      expect(r.headers["cache-control"]).toBe(LIVE_CONTROL);
      expect(r.headers["x-read-at"]).toBe(`${now};max=5`);
    }
    // the hub's own news read is the card's resolver read
    await league("news/fixture/401878768");
    expect(asked).toHaveLength(2);
    expect((await card("401878768", { cookie: "a=b" })).headers["cache-control"])
      .toBeUndefined();

    now += MIN;
    const later = now + 3 * 60 * MIN;
    answer = cardAnswers("pre", () => iso(later));
    expect((await card()).headers["cache-control"])
      .toBe("public, s-maxage=15, stale-while-revalidate=15");
  });

test("a card of another match, and a card that failed, carry no hold", async () => {
  answer = cardAnswers("in", kicked, "999");
  const wrong = await card();
  expect(wrong.status).toBe(502);
  expect(wrong.headers["cache-control"]).toBeUndefined();
  now += MIN;
  answer = (u) => u.includes("/news/") ? cardAnswers("in", kicked)(u)
    : Response.json({ detail: "card unavailable" }, { status: 503, headers: { "retry-after": "7" } });
  const down = await card();
  expect(down.status).toBe(503);
  expect(down.headers).toEqual({ "retry-after": "7", "content-type": "application/json" });
});

// ------------------------------------------------------------------ the page's age

test("the age on the page starts when the backend answered", () => {
  const r = (v?: string) => ({ headers: new Headers(v ? { "x-read-at": v } : {}) });
  expect(heldMs(r(), T0)).toBe(0);
  expect(heldMs(r("junk"), T0)).toBe(0);
  expect(heldMs(r(`${T0 - 4200};max=5`), T0)).toBe(4200);
  expect(heldMs(r(`${T0 + 800};max=5`), T0)).toBe(0);
  // a device clock an hour wrong: the most it can be, never "just now"
  expect(heldMs(r(`${T0 - 3_600_000};max=5`), T0)).toBe(5000);
  expect(heldMs(r(`${T0 + 3_600_000};max=5`), T0)).toBe(5000);
  // a copy kept far past its time says so by the CDN's own count, which no
  // device clock can make wrong
  const old = { headers: new Headers({ "x-read-at": `${T0 - 600_000};max=5`, age: "598" }) };
  expect(heldMs(old, T0)).toBe(598_000);
  expect(agedBy(40, 4200)).toBe(44);
  expect(agedBy(40.5, 0)).toBe(40.5);
  expect(agedBy(null, 4200)).toBeNull();
});
