import { expect, test } from "@playwright/test";
import { PAGE_COUNT, pageRoutes } from "./page-routes";

// EVERY PAGE SERVES A TITLE (2026-12-21). next/head drops a <title> built
// from two children at server render, so /trivela, /trivela/ucl and
// /trivela/efl-cup were served with an empty one. Read off the HTML the
// server sends, before any script runs, for every page file there is.

const titlesOf = (html: string) =>
  [...html.replace(/<svg[\s\S]*?<\/svg>/g, "")
    .matchAll(/<title[^>]*>([^<]*)<\/title>/g)].map((m) => m[1].trim());

test("every page's HTML carries exactly one title, and it is not empty",
  async ({ request }) => {
    const routes = pageRoutes();
    expect(routes.length).toBe(PAGE_COUNT);
    const bad: string[] = [];
    for (const { url, template } of routes) {
      const t = titlesOf(await (await request.get(url)).text());
      if (t.length !== 1 || t[0].length < 5) {
        bad.push(`${template}: ${JSON.stringify(t)}`);
      }
    }
    expect(bad).toEqual([]);
  });
