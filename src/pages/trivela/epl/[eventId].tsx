// EPL match hub — a thin config over the shared MatchHub (2026-09-01).
// epl-2026-v0 is DARK and the EPL has no per-player strength feed, so
// this config strips the strength machinery and words every model slot
// as unapproved. Every string is the page's exact pre-refactor copy.
import MatchHub, { HubCfg } from "../../../components/MatchHub";

const CFG: HubCfg = {
  boardQuery: "epl",
  api: "/api/epl",
  tag: "EPL",
  boardLabel: "epl board",
  accentVars: {
    "--accent": "#b18cff",
    "--accent-dim": "rgba(177,140,255,0.35)",
    "--accent-faint": "rgba(177,140,255,0.10)",
    "--accent-ambient": "rgba(177,140,255,0.07)",
  } as React.CSSProperties,
  accentHex: "#b18cff",
  version: "epl-2026-v0",
  chip: (_model, run) =>
    run ? "epl-2026-v0 · shadow · not advice"
      : "epl-2026-v0 · dark — not approved",
  suggestion: "epl-2026",
  // the historical EPL page carried no temporal-basis panel; it gains
  // one the day its model lights up — flip this then
  temporal: false,
  marketFootnote:
    "No probabilities until epl-2026-v0 is approved",
  modelEmptyText: "model dark — not approved",
  likelihoodTooltip:
    "epl-2026-v0 shadow probability — empty while dark",
  netEdgeTooltip:
    "MODEL probability minus the CURRENT ask minus Kalshi's fee — empty " +
    "while dark",
  tableFootnote:
    "model cells are “—” while epl-2026-v0 is dark · shadow, not advice",
  howTheyPlayNote:
    "epl-2026-v0 goal rates; recent matches count more; goals only, no xG",
  lineups: {
    title: "lineups",
    rich: false,
    fetchedLine: "not the lineup frozen at T-10",
    darkRunText: "no model run saved yet",
    footnote: () =>
      "xi from espn · the model does not use lineups",
  },
  footer:
    "live data + real market prices · model dark until approved · not betting advice",
};

export default function EplMatchPage() {
  return <MatchHub cfg={CFG} />;
}
