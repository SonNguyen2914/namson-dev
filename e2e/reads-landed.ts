import { expect, type Page } from "@playwright/test";

// A MADE-UP CLOCK MOVES ONLY WHEN THE LAST ANSWERS ARE IN (2026-12-27).
//
// The page times its next read from the moment the last one's ANSWER has
// been taken in (lib/usePoll). A test that counts reads in a page.route
// handler sees the QUESTION. Moving the page's clock right after that count
// races the answer: when the answer is later, the page starts its 60 s after
// the jump, nothing moves the clock again, and the read never comes ("P4: La
// Liga polls the live three every minute", expected 3, received 2, main run
// 52174748653). A pause of a few hundred ms in between only makes it rarer.
//
// So the page counts what it is still waiting for. A read is over when its
// answer has arrived and, if the page reads the body, one turn of the event
// loop after the body is in: by then every `await` behind it has run and the
// next timer is set. The turn is a MessageChannel's, which page.clock does
// not hold.

/** Before `page.goto`: the page counts its unfinished reads. */
export async function watchReads(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { __readsOpen: number };
    w.__readsOpen = 0;
    const over = () => {
      const c = new MessageChannel();
      c.port1.onmessage = () => { c.port1.close(); w.__readsOpen -= 1; };
      c.port2.postMessage(0);
    };
    const real = window.fetch.bind(window);
    window.fetch = (...args) => {
      w.__readsOpen += 1;
      const answer = real(...args).then((r) => {
        for (const how of ["json", "text", "arrayBuffer", "blob"] as const) {
          const body = r[how].bind(r) as () => Promise<never>;
          r[how] = () => {
            w.__readsOpen += 1;
            const p = body();
            p.then(over, over);
            return p;
          };
        }
        return r;
      });
      answer.then(over, over);
      return answer;
    };
  });
}

/** Every read the page has made is answered and taken in. Call it after the
 *  read in question was seen to be made, and before the clock moves. */
export async function readsLanded(page: Page) {
  await expect.poll(() => page.evaluate(() =>
    (window as unknown as { __readsOpen?: number }).__readsOpen),
  { message: "reads the page still waits for", intervals: [10, 25, 50, 100] })
    .toBe(0);
}
