import { expect, test } from "@playwright/test";
import { NOWHERE } from "./page-routes";

// /trivela/epl and its three siblings answered 404 while every match page
// under them was served (website review 2026-12-21).

for (const league of ["laliga", "epl", "mls", "ligamx"]) {
  test(`/trivela/${league} goes to that league, for now`, async ({ request }) => {
    const r = await request.get(`/trivela/${league}`, { maxRedirects: 0 });
    expect(r.status()).toBe(307);
    expect(r.headers()["location"]).toBe(`/trivela/leagues?league=${league}`);
    const match = await request.get(`/trivela/${league}/761439`, { maxRedirects: 0 });
    expect(match.status(), "a match page was redirected").toBe(200);
  });
}

test("the 404 page answers 404 and points at the board", async ({ request }) => {
  const r = await request.get(NOWHERE);
  expect(r.status()).toBe(404);
  const main = /<main[\s\S]*<\/main>/.exec(await r.text())?.[0] ?? "";
  expect(main).toContain("can be reached from the board");
  expect(main).not.toContain("became the landing");
  expect([...main.matchAll(/href="([^"]*)"/g)].map((m) => m[1])).toEqual(["/trivela"]);
});
