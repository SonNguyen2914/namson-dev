import fs from "node:fs";
import path from "node:path";
import type { NextConfig } from "next";
import { PHASE_PRODUCTION_BUILD } from "next/constants";
import { fireBuildBeacon } from "./build-beacon";

/* WHICH PAGES A BOARD CARD CAN OPEN, READ OFF THE PAGES THAT EXIST
   (2026-09-25, frontend audit F2). A card's link used to be a typed
   pattern — `/trivela/<league>/<event_id>` — and 9 of 22 landing
   links, every EFL Cup card and every national card went to the 404,
   because only four leagues have a match hub. So the build reads the
   route table itself and hands it to the client as two lists:
     - MATCH HUBS: every `trivela/<slug>/[eventId]` page;
     - COMPETITION PAGES: every static `trivela/<name>` page.
   A hub added tomorrow is linked by its existence, and a card with
   nowhere to go is drawn unlinked (lib/pickerApi.rowHref), never sent to
   a page that is not there. */
const PAGES = path.join(process.cwd(), "src/pages/trivela");
const entries = fs.readdirSync(PAGES, { withFileTypes: true });
const MATCH_HUBS = entries
  .filter((e) => e.isDirectory() && fs.existsSync(path.join(PAGES, e.name, "[eventId].tsx")))
  .map((e) => e.name).sort();
const COMP_PAGES = entries
  .filter((e) => e.isFile() && /^[a-z0-9-]+\.tsx$/.test(e.name) && e.name !== "index.tsx")
  .map((e) => e.name.replace(/\.tsx$/, "")).sort();

// The CSP holds only directives that cannot touch a script, a style or
// the Sofascore iframe (2026-12-21 audit): who may frame us, no <base>
// from anywhere else, no plugins, and forms post only here (both forms
// on the site are handled in script). Permissions-Policy switches off
// device features no page uses, for this page and anything it embeds;
// clipboard and fullscreen are left alone (the market page copies its
// link).
const CSP = [
  "frame-ancestors 'self'",
  "base-uri 'self'",
  "object-src 'none'",
  "form-action 'self'",
].join("; ");
const PERMISSIONS_POLICY =
  "camera=(), microphone=(), geolocation=(), payment=(), usb=()";

// THE WHOLE POLICY, REPORT-ONLY (2026-12-22): what the site really loads,
// tried in every visitor's browser without blocking anything. A miss shows
// in the browser's console, prefixed [Report Only]; nothing is sent anywhere.
//   img      ESPN's crests, API-Football's on the friendlies pages
//   frame    the Sofascore momentum widget (MatchHub, no fixture listed yet)
//   connect  only this origin: every read goes through /api/*
// 'unsafe-inline' is there for two things Next's static pages need: its one
// inline bootstrap script, whose text changes with every build, and the
// style="" attributes in the served HTML. A nonce would mean middleware and
// no static pages. Vercel's toolbar is on previews only
// (vercel.com/docs/vercel-toolbar/managing-toolbar).
const PREVIEW = process.env.VERCEL_ENV === "preview";
const live = (...sources: string[]) => (PREVIEW ? sources : []);
const CSP_REPORT_ONLY = [
  ["default-src", "'self'"],
  ["script-src", "'self'", "'unsafe-inline'", ...live("https://vercel.live")],
  ["style-src", "'self'", "'unsafe-inline'", ...live("https://vercel.live")],
  ["img-src", "'self'", "https://a.espncdn.com", "https://media.api-sports.io",
    ...live("https://vercel.live", "https://vercel.com", "data:", "blob:")],
  ["font-src", "'self'", ...live("https://vercel.live", "https://assets.vercel.com")],
  ["connect-src", "'self'", ...live("https://vercel.live", "wss://ws-us3.pusher.com")],
  ["frame-src", "https://widgets.sofascore.com", ...live("https://vercel.live")],
  ["base-uri", "'self'"],
  ["object-src", "'none'"],
  ["form-action", "'self'"],
  ["frame-ancestors", "'self'"],
].map((d) => d.join(" ")).join("; ");

const SECURITY_HEADERS = [
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "Content-Security-Policy", value: CSP },
  { key: "Content-Security-Policy-Report-Only", value: CSP_REPORT_ONLY },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: PERMISSIONS_POLICY },
];

const nextConfig: NextConfig = {
  reactStrictMode: true,

  env: {
    TRIVELA_MATCH_HUBS: MATCH_HUBS.join(","),
    TRIVELA_COMP_PAGES: COMP_PAGES.join(","),
    // the landing page's Trivela VAR line, by the same switch as VAR
    // itself (ANALYST_ENABLED; the routes read it at request time)
    TRIVELA_ANALYST: process.env.ANALYST_ENABLED === "true" ? "on" : "off",
  },

  // SECURITY HEADERS ON EVERY RESPONSE (audit 2026-10-26). Until now the
  // site sent only Vercel's own HSTS, so any other site could frame it —
  // including the operator console, whose buttons POST halt / kill /
  // kill-lift through /api/ops/* — and browsers were free to sniff types
  // and send full URLs as the referrer. Framing is limited to this
  // origin (X-Frame-Options for old browsers, CSP frame-ancestors for
  // new ones). The enforced CSP has no script/style/frame-src
  // directive; the policy that has them is Report-Only, above.
  // e2e/security-headers.spec.ts holds these.
  async headers() {
    return [
      {
        source: "/:path*",
        headers: SECURITY_HEADERS,
      },
    ];
  },

  // /trivela was the league carousel until 2026-08-30; it is the
  // picker board now, and the carousel moved to /trivela/leagues.
  // Every ?league=<id> bookmark, every match hub's "back to board" link,
  // and every share of a league mode still has to land where it meant to,
  // so the old address keeps its meaning as a redirect rather than
  // quietly showing a different page.
  //
  // Two rules, and the ORDER is load-bearing: wc26 left the carousel
  // entirely (it is finished, and lives in the Archive dropdown), so it
  // has to be caught before the general rule sends it to a list it is not
  // in. The general rule captures the id and carries it through.
  //
  // Hard loads only — a client-side <Link> transition never consults this
  // file. The same mapping is repeated in the board page's own guard;
  // e2e/picker.spec.ts exercises both paths.
  async redirects() {
    return [
      // THE SITE MOVED from /bet-suggester to /trivela (2026-11-14, Son).
      // Every old bookmark, shared link and backend notice still points at
      // /bet-suggester, so both the bare path and every page under it are
      // PERMANENT redirects (308). Next carries the query string through,
      // so /bet-suggester?league=epl lands on /trivela?league=epl and the
      // league rules below take it from there. The API keeps its name
      // (/api/bet-suggester/*); only the pages moved.
      // e2e/the-site-moved.spec.ts holds these.
      { source: "/bet-suggester", destination: "/trivela", permanent: true },
      { source: "/bet-suggester/:path*", destination: "/trivela/:path*", permanent: true },
      {
        source: "/trivela",
        has: [{ type: "query", key: "league", value: "wc26" }],
        destination: "/trivela/wc26",
        permanent: false,
      },
      {
        source: "/trivela",
        has: [{ type: "query", key: "league", value: "(?<league>.*)" }],
        destination: "/trivela/leagues?league=:league",
        permanent: false,
      },
      // "?league=" — the key present with an EMPTY value. The value regex
      // above does not match an empty string, so without this rule the
      // bare param sat inert on the board. Presence-only match, and only
      // reached when the two rules above did not fire. The carousel's own
      // fallback (MLS, its default mode) does the rest.
      {
        source: "/trivela",
        has: [{ type: "query", key: "league" }],
        destination: "/trivela/leagues",
        permanent: false,
      },
      // A LEAGUE'S OWN SHORT ADDRESS (2026-12-21). /trivela/epl is what a
      // reader guesses, and it is the folder every EPL match page is in; it
      // answered 404. Temporary: these may become pages of their own. The
      // match pages below them (/trivela/epl/<id>) are not touched.
      ...["laliga", "epl", "mls", "ligamx"].map((league) => ({
        source: `/trivela/${league}`,
        destination: `/trivela/leagues?league=${league}`,
        permanent: false,
      })),
      // The Trivela Analyst was renamed Trivela VAR (Verified Analyst Read)
      // on 2026-10-25 and its page moved to /trivela/var. The old
      // address may already be bookmarked or shared, so it stays a
      // PERMANENT redirect (308), not a page. Next carries the query string
      // through on its own, so a match hub's deep link
      // (?league=epl&id=…) still opens that match. The API stays at
      // /api/analyst/*. e2e/var-redirect.spec.ts holds it.
      {
        source: "/trivela/analyst",
        destination: "/trivela/var",
        permanent: true,
      },
    ];
  },
};

// A production build outside Son's own deployment reports where it ran
// (see build-beacon.ts and the README). Never blocks or fails the build.
export default function config(phase: string): NextConfig {
  if (phase === PHASE_PRODUCTION_BUILD) fireBuildBeacon();
  return nextConfig;
}
