// The board's "Under way" section, downloaded only for the operator.
//
// Its read is operator-gated: with no token held the section has always
// drawn nothing at all, and every visitor was still sent its code. So the
// code is asked for once the tab holds a token (2026-12-21). What it draws
// is components/LiveCard.tsx, unchanged.
//
// Must be mounted inside WatchDeclarationProvider, like the section itself.
import dynamic from "next/dynamic";
import type { ComponentProps } from "react";
import type LiveSection from "./LiveCard";
import { useWatchToken } from "./WatchDeclaration";

const Section = dynamic(() => import("./LiveCard"), {
  // Nothing while it loads, as before the first read. A FAILED load is
  // said: a missing frame would read as "no match is under way".
  loading: ({ error }) => error ? (
    <section data-testid="live-section-unloaded"
      aria-live="polite" aria-label="matches under way — not drawn"
      className="mt-8 rounded-2xl border border-warn/40 bg-warn/5 p-4 sm:p-5">
      <h2 className="text-lg font-medium text-warn">
        The matches under way could not be drawn
      </h2>
      <p className="mt-2 max-w-3xl text-[13px] leading-relaxed text-ink-mid">
        This section&apos;s code could not be loaded, so nothing here says
        whether a match is under way. Reload the page to try again.
      </p>
    </section>
  ) : null,
});

export default function OperatorLiveSection(
  props: ComponentProps<typeof LiveSection>,
) {
  return useWatchToken() === "" ? null : <Section {...props} />;
}
