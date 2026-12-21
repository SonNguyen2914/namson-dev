import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { SITE_ORIGIN } from "../src/components/Seo";
import { pageRoutes } from "./page-routes";
import { COMPETITION_PAGES } from "./liveCompetitions";

// WHAT A SEARCH ENGINE AND A SHARED LINK READ (2026-12-21): the public
// pages describe themselves in the HTML the server sends, robots.txt and
// the sitemap agree with the pages that exist, and nothing public names
// the operator console.

const PUBLIC = join(__dirname, "..", "public");
const robots = readFileSync(join(PUBLIC, "robots.txt"), "utf8");
const sitemap = readFileSync(join(PUBLIC, "sitemap.xml"), "utf8");
const listed = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
const paths = listed.map((u) => new URL(u).pathname);

test("the sitemap lists every fixed public page once, and nothing else", () => {
  expect(listed.every((u) => u.startsWith(`${SITE_ORIGIN}/`))).toBe(true);
  expect(new Set(paths).size).toBe(paths.length);
  const fixed = pageRoutes().map((r) => r.template)
    .filter((t) => t !== "404" && !t.includes("[") && !t.startsWith("/ops"))
    .map((t) => (t === "/" ? t : t.replace(/\/$/, "")));
  const viewers = paths.filter((p) => p.startsWith("/trivela/comp/"));
  expect(paths.filter((p) => !viewers.includes(p)).sort()).toEqual(fixed.sort());
  expect(viewers.sort()).toEqual(["/trivela/comp/asean", "/trivela/comp/ucl"]);
  // the archive's own pages, read off its menu, are all in it
  for (const p of COMPETITION_PAGES) expect(paths).toContain(p);
});

test("robots.txt allows the site, keeps crawlers off the API, and does not "
  + "advertise the operator console", () => {
    expect(robots).toMatch(/^Allow: \/$/m);
    expect(robots).toMatch(/^Disallow: \/api\/$/m);
    expect(robots).toContain(`Sitemap: ${SITE_ORIGIN}/sitemap.xml`);
    expect(`${robots}${sitemap}`).not.toMatch(/ops|operator|admin/i);
  });

const attr = (html: string, re: RegExp) =>
  [...html.matchAll(re)].map((m) => m[1]);

test("every page in the sitemap describes itself in its served HTML",
  async ({ request }) => {
    const seen = new Set<string>();
    for (const p of paths) {
      const r = await request.get(p);
      expect(r.status(), p).toBe(200);
      const html = await r.text();
      const d = attr(html, /<meta name="description" content="([^"]*)"/g);
      expect(d, `${p}: description`).toHaveLength(1);
      expect(d[0].length, p).toBeGreaterThan(40);
      if (p.startsWith("/trivela/comp/")) continue; // prerendered as [key]
      expect(seen.has(d[0]), `${p} repeats another page's description`).toBe(false);
      seen.add(d[0]);
      const url = `${SITE_ORIGIN}${p}`;
      expect(attr(html, /<link rel="canonical" href="([^"]*)"/g), p).toEqual([url]);
      expect(attr(html, /<meta property="og:url" content="([^"]*)"/g), p).toEqual([url]);
      expect(attr(html, /<meta property="og:type" content="([^"]*)"/g), p).toEqual(["website"]);
      expect(attr(html, /<meta property="og:title" content="([^"]*)"/g), p)
        .toEqual(attr(html, /<title[^>]*>([^<]+)<\/title>/g).slice(0, 1));
      expect(attr(html, /<meta property="og:description" content="([^"]*)"/g), p).toEqual(d);
    }
  });

test("a page prerendered as a template names its real address once it knows it",
  async ({ page, request }) => {
    const html = await (await request.get("/trivela/comp/ucl")).text();
    expect(html).not.toContain('rel="canonical"');
    await page.route("**/api/**", (r) => r.fulfill({ status: 503,
      contentType: "application/json", body: "{}" }));
    await page.goto("/trivela/comp/ucl?x=1");
    await expect(page.locator('link[rel="canonical"]'))
      .toHaveAttribute("href", `${SITE_ORIGIN}/trivela/comp/ucl`);
  });

test("the operator console stays noindex and carries no canonical",
  async ({ request }) => {
    const html = await (await request.get("/ops/trading")).text();
    expect(html).toMatch(/<meta name="robots" content="noindex/);
    expect(html).not.toContain('rel="canonical"');
  });
