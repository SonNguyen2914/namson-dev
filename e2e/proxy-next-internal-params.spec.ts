import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { expect, test } from "@playwright/test";
import { getServerUtils } from "next/dist/server/server-utils";
import { queryBreach } from "../src/lib/suggesterProxy";

// NEXT'S OWN QUERY PARAMETERS NEVER REACH THE PROXY'S QUERY CHECK.
//
// Deployed on Vercel, a dynamic route's matched parameters are put on the
// FUNCTION's URL: `/api/epl/standings` arrives as
// `/api/epl/standings?nxtPleague=epl&nxtPpath=standings`. `queryBreach`
// refuses keys a route does not take, so if those survived to the handler
// every legitimate read would be a 400 in production and in no test.
//
// They do not survive. Read in Next 16.5.3 (node_modules/next/dist):
//   build/templates/pages-api.js   the wrapper around every pages/api file
//     awaits `routeModule.prepare(req, …)` and only then renders the
//     handler with that same `req`;
//   server/route-modules/route-module.js   `prepare` calls
//     `serverUtils.normalizeCdnUrl(req, …)` with no condition on where it
//     is running;
//   server/server-utils.js   `normalizeCdnUrl` rewrites `req.url` without
//     any `nxtP…` or `nxtI…` key and without the route's own names.
// So the proxy needs no exception for them. These tests hold that against
// the installed Next: an upgrade that changes it fails here by name.

const nodeRequire = createRequire(__filename);
const nextSource = (path: string) =>
  readFileSync(nodeRequire.resolve(`next/dist/${path}`), "utf8");

/** `url` as the handler sees it, run through Next's own normaliser with
 *  the parameter names `prepare` passes for this page. */
function asHandlerSees(url: string, page: string, params: string[]): string {
  const utils = getServerUtils({
    page, basePath: "", pageIsDynamic: true, caseSensitive: false,
    rewrites: { beforeFiles: [], afterFiles: [], fallback: [] },
  });
  const req = { url };
  utils.normalizeCdnUrl(req as never, params);
  return req.url;
}
const queryOf = (url: string) => url.split("?")[1] ?? "";

const CASES = [
  { route: "epl/standings", page: "/api/epl/[...path]", params: ["path"],
    fn: "nxtPpath=standings", left: "" },
  { route: "field/leagues", page: "/api/[league]/[...path]",
    params: ["league", "path"], fn: "nxtPleague=field&nxtPpath=leagues", left: "" },
  { route: "comp/ucl/fixtures", page: "/api/comp/[...path]", params: ["path"],
    fn: "days=14&nxtPpath=ucl&nxtPpath=fixtures", left: "days=14" },
  { route: "picker/board", page: "/api/picker/[...path]", params: ["path"],
    fn: "nxtPpath=board&days=8&leagues=ucl&nxtIpath=x", left: "days=8&leagues=ucl" },
];
for (const c of CASES) {
  test(`${c.route}?${c.fn} reaches the query check without Next's keys`, () => {
    // the control: unstripped, the check WOULD refuse this request
    expect(queryBreach(c.route, c.fn)).not.toBeNull();
    const seen = queryOf(asHandlerSees(`/api/${c.route}?${c.fn}`, c.page, c.params));
    expect(seen).toBe(c.left);
    expect(queryBreach(c.route, seen)).toBeNull();
  });
}

test("a caller's own unknown key is not stripped with them", () => {
  const seen = queryOf(asHandlerSees("/api/epl/standings?nxtPpath=standings&x=1",
    "/api/epl/[...path]", ["path"]));
  expect(seen).toBe("x=1");
  expect(queryBreach("epl/standings", seen)).not.toBeNull();
});

test("Next normalises the URL before it renders an API route", () => {
  const wrapper = nextSource("build/templates/pages-api.js");
  const prepared = wrapper.indexOf("routeModule.prepare(req, res");
  const rendered = wrapper.indexOf("routeModule.render(req, res");
  expect(prepared).toBeGreaterThan(-1);
  expect(rendered).toBeGreaterThan(prepared);
  expect(nextSource("server/route-modules/route-module.js"))
    .toContain("serverUtils.normalizeCdnUrl(req, combinedParamKeys)");
});

test("the built app: a function URL carrying Next's keys is answered, not refused",
  async ({ request }) => {
    for (const url of [
      "/api/epl/standings?nxtPpath=standings",
      "/api/site/stats?nxtPleague=site&nxtPpath=stats",
    ]) {
      const r = await request.get(`${url}&__standin_delay_ms=0`);
      expect(r.status(), `${url}: ${await r.text()}`).toBe(200);
    }
  });
