import { expect, test } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { COMPS, SHORT } from "../src/lib/landingField";

/* THE LANDING'S DOTS ARE DRAWN ONCE (website review P6, 2026-12-21).

   Each 5 s step of the hero's cycle used to render all ~293 dots again to
   move a class. Now the plane names the lit competition in `data-sel` and
   landing.module.css does the rest, so a pick touches no dot. CSS cannot
   compare two attributes, so every competition needs its own selector:
   the first test fails when one is missing.

   Hermetic: the page's one read is refused; the field is baked. */

const CSS = fs.readFileSync(path.join(__dirname, "..", "src/components/landing/landing.module.css"), "utf8");

test("every competition has its lit line in the stylesheet, on its own plane only", () => {
  const ids = (plane: string, dot: string) =>
    [...CSS.matchAll(new RegExp(`\\${plane}\\[data-sel="(\\d+)"\\] \\${dot}\\[data-c="(\\d+)"\\]`, "g"))]
      .map((m) => { expect(m[1], m[0]).toBe(m[2]); return Number(m[1]); });
  const half = (h: string) => COMPS.filter((c) => c.half === h).map((c) => c.i);
  expect(ids(".plane", ".dot")).toEqual(half("L"));
  expect(ids(".plane", ".focusDot i")).toEqual(half("L"));
  expect(ids(".nat", ".nd")).toEqual(half("N"));
});

for (const reducedMotion of ["no-preference", "reduce"] as const) {
  test(`a pick lights its competition and renders no dot again (${reducedMotion})`, async ({ browser }) => {
    const ctx = await browser.newContext({ reducedMotion, viewport: { width: 1440, height: 900 } });
    const page = await ctx.newPage();
    await page.route("**/api/**", (r) => r.fulfill({ status: 503, contentType: "application/json", body: "{}" }));
    await page.goto("/");
    const tab = (name: string) => page.getByRole("tab", { name, exact: true });
    await tab("All 11").click();
    await page.waitForTimeout(500);   // the fonts and the hero's own measuring settle
    const watched = await page.evaluate(() => {
      const w = window as unknown as { touched: number; props: [Element, string, unknown][] };
      const dots = [...document.querySelectorAll("#field [data-n][data-c]")];
      // React hangs each element's current props on its node; a component
      // that renders again hangs a new object there, changed or not
      const key = Object.keys(dots[0]).find((k) => k.startsWith("__reactProps$"))!;
      w.touched = 0;
      const seen = new MutationObserver((l) => { w.touched += l.length; });
      dots.forEach((d) => seen.observe(d, { attributes: true }));
      w.props = dots.map((d) => [d, key, (d as unknown as Record<string, unknown>)[key]]);
      return { dots: dots.length, key: Boolean(key) };
    });
    expect(watched).toEqual({ dots: 295, key: true });   // 154 + 139, and the derby pair's two lights
    for (const key of ["laliga", "bundesliga", "unl", "afcon"]) {
      const c = COMPS.find((x) => x.k === key)!;
      await tab(SHORT[key]).click();
      // the lit dots are exactly that competition's, by what is painted;
      // the derby pair's plane dots are hidden and their lights stand in
      await expect.poll(() => page.evaluate(() => {
        const lit = [...document.querySelectorAll<HTMLElement>("#field [data-n][data-c]")]
          .filter((e) => e.style.visibility !== "hidden" && Number(getComputedStyle(e).opacity) === 1);
        return { n: lit.length, of: [...new Set(lit.map((e) => Number(e.dataset.c)))] };
      }), { message: key }).toEqual({ n: c.n, of: [c.i] });
    }
    const after = await page.evaluate(() => {
      const w = window as unknown as { touched: number; props: [Element, string, unknown][] };
      return { touched: w.touched, rendered: w.props.filter(
        ([d, key, p]) => (d as unknown as Record<string, unknown>)[key] !== p).length };
    });
    expect(after).toEqual({ touched: 0, rendered: 0 });
    await ctx.close();
  });
}
