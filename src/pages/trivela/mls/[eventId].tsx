// MLS match hub — a thin config over the shared MatchHub (2026-09-01).
// Son's Jul 23 layout lives in components/MatchHub.tsx now; this file
// carries only what makes MLS itself: the crest red, the live model's
// wording, the per-player strength feed (official MLS stats — the only
// league with one), and the card-v1 competition slug. Every string here
// is the page's exact pre-refactor copy.
import MatchHub, { HubCfg } from "../../../components/MatchHub";

const CFG: HubCfg = {
  boardQuery: "mls",
  api: "/api/mls",
  tag: "MLS",
  boardLabel: "mls board",
  accentVars: {
    "--accent": "#d50032",
    "--accent-dim": "rgba(213,0,50,0.35)",
    "--accent-faint": "rgba(213,0,50,0.10)",
    "--accent-ambient": "rgba(213,0,50,0.07)",
  } as React.CSSProperties,
  accentHex: "#d50032",
  version: "mls-2026-v0",
  // the chip is deliberately static: mls-2026-v0 is approved and running,
  // and the historical page never showed a dark variant
  chip: () => "mls-2026-v0 · shadow · not advice",
  suggestion: "mls-2026",
  temporal: true,
  marketFootnote:
    "where the lines differ, model and market disagree · shadow, not advice",
  modelEmptyText: "no completed prediction run yet",
  likelihoodTooltip: "mls-2026-v0 shadow probability",
  netEdgeTooltip:
    "MODEL probability (saved earlier) minus the CURRENT ask minus " +
    "Kalshi's fee — two different moments",
  tableFootnote:
    "“—” where the model has no price · shadow, not advice",
  howTheyPlayNote:
    "mls-2026-v0 goal rates; recent matches count more",
  lineups: {
    title: "lineups + absentees",
    rich: true,
    fetchedLine: "not the lineup frozen at T-10",
    darkRunText: "no model run saved yet",
    footnote: (strength) =>
      "xi from espn · xg/90 from official mls stats ·" +
      (strength ? " " : " strength unavailable · ") +
      "the model does not use lineups",
  },
  footer:
    "live data + real market prices · shadow model, observational " + "only · not betting advice",
};

export default function MlsMatchPage() {
  return <MatchHub cfg={CFG} />;
}
