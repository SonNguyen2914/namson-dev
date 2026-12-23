import { createServer, request as httpRequest } from "node:http";
import type { AddressInfo } from "node:net";
import { expect, test, type Page } from "@playwright/test";
import killLift, { config as killConfig } from "../src/pages/api/ops/trading-kill-lift";
import haltLift, { config as haltConfig } from "../src/pages/api/ops/trading-halt-lift";
import { LIVE } from "./backend";
import { describeHaltLift } from "../src/components/console/Emergency";
import { describeLift } from "../src/components/TradingKillLift";
import { liftBody } from "../src/lib/consoleSend";
import { stopIds } from "../src/lib/consoleModel";
import { LIFT_BODY_MAX, LIFT_NAMES_MAX, parseLiftBody } from "../src/lib/operatorRelay";
import { at, qaBook, qaCandidates, qaLedger, qaStatusWithCareful } from "./console-fixtures";
import { hydrated } from "./operator-console";

// A LIFT NAMES THE STOPS IT ENDS (2026-12-22). Two tabs: one asks "Lift?" of
// an old KILL, a new one is pressed on the other. The status sends the id of
// every operator stop in force; the question keeps the ids it was asked of,
// the lift sends those, and the backend refuses it (409) while a stop that
// was not shown is in force. A backend without ids gets no body, as before.
// Hermetic: every read and POST is page.route'd; ids and tokens made up.

type Obj = Record<string, unknown>;
const TOKEN = "names-token-made-up";
const id = (n: number) => `operator:${n.toString(16).padStart(16, "0")}`;
const KINDS = ["kill", "halt"] as const;
const CHANGED = (kind: string) => ({ ok: false, error: "stop_changed", kind, until: at(30), detail: "another one is in force" });

test.describe("the relay, asked with real requests", () => {
  const real = globalThis.fetch;
  let sent: { url: string; type: string | null; body: unknown }[] = [];
  test.beforeEach(() => {
    sent = [];
    globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
      sent.push({ url: String(url), type: new Headers(init?.headers).get("content-type"), body: init?.body });
      return new Response(JSON.stringify(CHANGED("kill")), { status: 409, headers: { "content-type": "application/json" } });
    }) as typeof fetch;
  });
  test.afterEach(() => { globalThis.fetch = real; });
  /** the handler behind a real HTTP server, so what it reads is what a socket
   *  carried. `chunks` undefined: no body at all */
  async function call(h: unknown, headers: Record<string, string>, chunks?: string[]): Promise<{ code: number; body: string }> {
    const server = createServer((req, raw) => {
      const res = Object.assign(raw, {
        status(c: number) { raw.statusCode = c; return res; },
        json(b: unknown) { raw.setHeader("content-type", "application/json"); raw.end(JSON.stringify(b)); return res; },
        send(b: unknown) { raw.end(String(b)); return res; },
      });
      void (h as (a: unknown, b: unknown) => Promise<unknown>)(req, res);
    });
    await new Promise<void>((ok) => { server.listen(0, "127.0.0.1", ok); });
    try {
      return await new Promise((ok, fail) => {
        const req = httpRequest({ host: "127.0.0.1", port: (server.address() as AddressInfo).port, method: "POST",
          headers: { "x-admin-token": TOKEN, ...headers } }, (r) => {
          let body = "";
          r.on("data", (c) => { body += String(c); });
          r.on("end", () => ok({ code: r.statusCode!, body }));
        });
        req.on("error", fail);
        for (const c of chunks ?? []) req.write(c);
        req.end();
      });
    } finally {
      server.close();
    }
  }
  const JSON_TYPE = { "content-type": "application/json" };
  for (const [kind, h, config] of [["kill", killLift, killConfig], ["halt", haltLift, haltConfig]] as const) {
    test(`${kind}: no body is forwarded as no body, whatever the headers say of it`, async () => {
      // Next's parser would hand over {} for the JSON ones
      expect(config.api.bodyParser).toBe(false);
      for (const headers of [{}, { "content-length": "0" }, JSON_TYPE, { ...JSON_TYPE, "content-length": "0" },
        { ...JSON_TYPE, "transfer-encoding": "chunked" }] as Record<string, string>[]) {
        sent = [];
        expect((await call(h, headers)).code, JSON.stringify(headers)).toBe(409);
        expect(sent).toHaveLength(1);
        expect(new URL(sent[0].url).pathname).toBe(`/api/admin/trading/${kind}/lift`);
        expect(sent[0]).toMatchObject({ type: null, body: undefined });
      }
    });
    test(`${kind}: the ids cross, rebuilt, and the refusal comes back`, async () => {
      const res = await call(h, JSON_TYPE, ['{ "stop_ids": ["', `${id(1)}", "${id(2)}"] }`]);
      expect(sent).toHaveLength(1);
      expect(sent[0]).toMatchObject({ type: "application/json", body: JSON.stringify({ stop_ids: [id(1), id(2)] }) });
      expect(res.code).toBe(409);
      expect(res.body).toContain("stop_changed");
      await call(h, JSON_TYPE, ['{"stop_ids":[]}']);
      expect(sent[1].body).toBe('{"stop_ids":[]}');
    });
    test(`${kind}: a {} that was sent, and what cannot be read, is refused here`, async () => {
      for (const bad of ["{}", " ", "null", "[]", "{", "7", '""', ...[{ stop_ids: null }, { stop_ids: id(1) }, { stop_ids: [1] },
        { stop_ids: ["operator:0123"] }, { stop_ids: [`${id(1)}\n`] }, { stop_ids: [id(1).toUpperCase()] },
        { stop_id: [id(1)] }, { stop_ids: [id(1)], minutes: 5 },
        { stop_ids: Array.from({ length: LIFT_NAMES_MAX + 1 }, (_, i) => id(i)) }].map((b) => JSON.stringify(b)),
      `{"stop_ids":[]${" ".repeat(LIFT_BODY_MAX)}}`]) {
        for (const headers of [JSON_TYPE, {}]) {
          const res = await call(h, headers, [bad]);
          expect(res.code, bad.slice(0, 60)).toBe(400);
          expect(JSON.parse(res.body)).toMatchObject({ ok: false, error: "bad_request" });
        }
      }
      expect(sent).toEqual([]);
    });
  }
  test("a hundred ids fit", () => {
    const stop_ids = Array.from({ length: LIFT_NAMES_MAX }, (_, i) => id(i));
    expect(parseLiftBody(JSON.stringify({ stop_ids }))).toEqual({ ok: true, payload: { stop_ids } });
    expect(JSON.stringify({ stop_ids }).length).toBeLessThan(LIFT_BODY_MAX);
  });
  test("through the app itself: no body reaches the stand-in, a sent {} does not", async ({ request }) => {
    test.skip(LIVE, "posts to the lift routes: hermetic runs only");
    for (const kind of KINDS) {
      for (const headers of [{}, JSON_TYPE]) {
        const url = `/api/ops/trading-${kind}-lift`;
        const to = { headers: { "x-admin-token": TOKEN, ...headers } };
        expect((await request.post(url, to)).status(), kind).toBe(503);   // the stand-in's named 503, relayed
        expect((await request.post(url, { ...to, data: "{}" })).status(), kind).toBe(400);
      }
    }
  });
});

test("words, and what is sent", () => {
  expect(stopIds({}, "kill"), "an older backend").toBeNull();
  for (const bad of [null, {}, { kill: null }, { kill: [1] }, { kill: id(1) }]) expect(stopIds({ stop_ids: bad }, "kill")).toEqual([]);
  expect(liftBody(null)).toEqual({ headers: {} });
  expect(liftBody([]).body).toBe('{"stop_ids":[]}');
  for (const [NAME, o] of [["KILL", describeLift(409, CHANGED("kill"), true, [id(1)])], ["HALT", describeHaltLift(409, CHANGED("halt"), true, [id(1)])]] as const) {
    expect(o).toMatchObject({ ok: false, mayHaveLifted: false });
    expect(o.text).toMatch(new RegExp(`^Nothing was lifted\\. Another ${NAME} is in force until .* PT that this page had not shown\\. `
      + "Check it\\. Lift it only if you still want to\\.$"));
    expect(o.text.length).toBeLessThanOrEqual(170);
  }
  // the status named none, or its list could not be read
  for (const o of [describeLift(409, CHANGED("kill"), true, []), describeHaltLift(409, CHANGED("halt"), true, [])]) {
    expect(o.text).toMatch(/^Nothing was lifted\. A (KILL|HALT) is in force until .* PT, but the status did not name it\. Wait for the next status\. Lift it only if you still want to\.$/);
    expect(o.text).not.toContain("had not shown");
    expect(o.text.length).toBeLessThanOrEqual(170);
  }
  expect(describeLift(200, { lifted: false, kill_until: null, env_kill: false }, true, []).text)
    .toBe("No operator KILL was in force here. A stop not shown here is not lifted.");
  expect(describeHaltLift(200, { lifted: false, operator_halt: null }, true, []).text)
    .toBe("No operator HALT was in force here. A stop not shown here is not lifted.");
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 375, height: 667 } });
  const st = (kill: string[] | null, halt: string[] | null = kill): Obj => qaStatusWithCareful({
    kill: true, kill_until: at(300), operator_halt: { until: at(300), set_at: at(-5) }, pending_stops: { kill: null, halt: null },
    ...(kill ? { stop_ids: { kill, halt } } : {}) });
  const json = (status: number, body: unknown) => ({ status, contentType: "application/json", body: JSON.stringify(body) });

  async function open(page: Page, status: () => Obj, answer: (kind: string) => [number, unknown]) {
    const seen = { reads: 0, sent: [] as { kind: string; body: string | null }[] };
    await page.route("**/api/ops/trading-status", (r) => { seen.reads += 1; return r.fulfill(json(200, status())); });
    await page.route("**/api/ops/trading-book", (r) => r.fulfill(json(200, qaBook())));
    await page.route("**/api/ops/trading-candidates", (r) => r.fulfill(json(200, qaCandidates())));
    await page.route("**/api/ops/trading-ledger**", (r) => r.fulfill(json(200, qaLedger())));
    for (const kind of KINDS) {
      await page.route(`**/api/ops/trading-${kind}-lift`, (r) => {
        seen.sent.push({ kind, body: r.request().postData() });
        return r.fulfill(json(...answer(kind)));
      });
    }
    await page.goto("/ops/trading");
    await hydrated(page);
    await page.locator("#watch-token").fill(TOKEN);
    await expect(page.getByTestId("ops-safety")).toBeVisible();
    return seen;
  }
  const ask = (page: Page, kind: string) => (kind === "kill"
    ? page.getByTestId("kill-lift").getByRole("button", { name: "Lift operator kill" }) : page.getByTestId("halt-lift")).click();
  const result = (page: Page, kind: string) => page.getByTestId(kind === "kill" ? "kill-lift-result" : "emergency-result");
  /** another token is a new read at once */
  async function readAgain(page: Page, n: number) {
    const answered = page.waitForResponse("**/api/ops/trading-status");
    await page.locator("#watch-token").fill(`${TOKEN}-${n}`);
    await answered;
  }

  for (const kind of KINDS) {
    test(`${kind}: another stop with the same end closes the question; then both are named, counted and sent`, async ({ page }) => {
      const NAME = kind.toUpperCase();
      let d = st([id(1)]);
      const seen = await open(page, () => d, () => [200, { ok: true, lifted: true, kill_until: null, env_kill: false, operator_halt: null }]);
      await ask(page, kind);
      await expect(page.getByTestId(`${kind}-lift-confirm`)).toBeVisible();
      // the same stops in a new status: still the same question
      await readAgain(page, 2);
      await expect(page.getByTestId(`${kind}-lift-confirm`)).toBeVisible();
      d = st([id(1), id(2)]);
      await readAgain(page, 3);
      await expect(page.getByTestId(`${kind}-lift-confirm`)).toHaveCount(0);
      await expect(page.getByTestId(kind === "kill" ? "emergency-kill-count" : "emergency-halt-active")).toContainText(`2 ${NAME}S ACTIVE, the longest`);
      await expect(page.getByTestId(`rail-${kind}`)).toContainText("ACTIVE ×2");
      expect(seen.sent).toEqual([]);
      await ask(page, kind);
      // in the panel he pressed it in; the menu holds a hidden copy
      await expect(page.getByTestId("ops-safety").getByText(new RegExp(`Lift all 2 operator ${NAME}s\\? The longest: until .* PT\\.`))).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
      await page.getByTestId(`${kind}-lift-confirm`).click();
      await expect.poll(() => seen.sent).toEqual([{ kind, body: JSON.stringify({ stop_ids: [id(1), id(2)] }) }]);
    });

    test(`${kind}: refused for a stop not shown: said, the status is read, nothing is sent again`, async ({ page }) => {
      const seen = await open(page, () => st([id(1)]), () => [409, CHANGED(kind)]);
      await ask(page, kind);
      const reads = seen.reads;
      await page.getByTestId(`${kind}-lift-confirm`).click();
      await expect(result(page, kind)).toContainText("Nothing was lifted. Another");
      await expect(result(page, kind)).toHaveAttribute("data-ok", "false");
      // both kinds in the rail, whatever has closed since
      await expect(page.getByTestId("rail-stop-alert")).toContainText("Nothing was lifted. Another");
      await expect.poll(() => seen.reads).toBeGreaterThan(reads);
      await expect(page.getByTestId(`${kind}-lift-confirm`)).toHaveCount(0);
      expect(seen.sent).toEqual([{ kind, body: JSON.stringify({ stop_ids: [id(1)] }) }]);
    });

    test(`${kind}: a backend without ids gets no body; one that lists none gets an empty list`, async ({ page }) => {
      let d = st(null);
      const seen = await open(page, () => d, () => [200, { ok: true, lifted: false, kill_until: null, env_kill: false, operator_halt: null }]);
      await ask(page, kind);
      await page.getByTestId(`${kind}-lift-confirm`).click();
      await expect(result(page, kind)).toContainText("The lift is saved");
      d = st([]);
      await readAgain(page, 2);
      await ask(page, kind);
      await page.getByTestId(`${kind}-lift-confirm`).click();
      await expect(result(page, kind)).toContainText("A stop not shown here is not lifted");
      expect(seen.sent.map((s) => s.body)).toEqual([null, '{"stop_ids":[]}']);
    });
  }

  test("a 403 while a KILL is sending: the console stays, and no lift goes out of it", async ({ page }) => {
    const seen = await open(page, () => st([id(1)]), () => [200, { ok: true, lifted: true, kill_until: null }]);
    let answer: () => void = () => {};
    await page.route("**/api/ops/trading-kill", async (r) => {
      await new Promise<void>((ok) => { answer = ok; });
      await r.fulfill(json(504, { error: "backend_timeout" }));
    });
    // a question already open goes with the status it was asked on
    const press = page.getByTestId("emergency-kill");
    await press.click();
    await press.click();
    await expect(press).toHaveText("Sending KILL…");
    await ask(page, "kill");
    await expect(page.getByTestId("kill-lift-confirm")).toBeVisible();
    await page.route("**/api/ops/trading-status", (r) => r.fulfill(json(403, { detail: "operator credentials required" })));
    await readAgain(page, 2);
    await expect(page.getByTestId("kill-lift-confirm")).toHaveCount(0);
    await expect(page.getByTestId("ops-console")).toBeVisible();
    await expect(page.getByTestId("kill-lift").getByRole("button", { name: "Lift operator kill" })).toBeDisabled();
    await expect(page.getByTestId("halt-lift")).toBeDisabled();
    await expect(page.getByTestId("lift-needs-status")).toBeVisible();
    // not even by a press that gets past the disabled button
    await page.evaluate(() => {
      for (const b of document.querySelectorAll<HTMLButtonElement>('[data-testid="halt-lift"], [data-testid="kill-lift"] button')) { b.disabled = false; b.click(); }
    });
    await expect(page.locator('[data-testid$="-lift-confirm"]')).toHaveCount(0);
    answer();
    await expect(page.getByTestId("ops-refused")).toBeVisible();
    expect(seen.sent).toEqual([]);
  });

  test("the end of TRADING_KILL is not said to be a kill's longest", async ({ page }) => {
    let d: Obj = { ...st([id(1), id(2)]), kill_until: at(5) };
    await open(page, () => d, () => [200, {}]);
    await ask(page, "kill");
    await expect(page.getByTestId("kill-lift")).toContainText("Lift all 2 operator KILLs?");
    await expect(page.getByTestId("kill-lift")).not.toContainText("The longest: until");
    await expect(page.getByTestId("emergency-kill-count")).toHaveText("■ 2 KILLS ACTIVE");
    d = st([id(1), id(2)]);
    await readAgain(page, 2);
    await expect(page.getByTestId("kill-lift")).toContainText("The longest: until");
  });
});
