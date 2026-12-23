// La Liga match hub — a thin config over the shared MatchHub
// (2026-09-01). laliga-2026-v0 is approval-gated: the chip and every
// model slot state dark explicitly until a run exists. Every string is
// the page's exact pre-refactor copy.
import MatchHub, { HubCfg } from "../../../components/MatchHub";

const CFG: HubCfg = {
  boardQuery: "laliga",
  api: "/api/laliga",
  tag: "La Liga",
  boardLabel: "la liga board",
  accentVars: {
    "--accent": "#ff4b44",
    "--accent-dim": "rgba(255,75,68,0.35)",
    "--accent-faint": "rgba(255,75,68,0.10)",
    "--accent-ambient": "rgba(255,75,68,0.07)",
  } as React.CSSProperties,
  accentHex: "#ff4b44",
  version: "laliga-2026-v0",
  chip: (model) =>
    model ? `${model.model_version ?? "laliga-2026-v0"} · shadow · not advice`
      : "laliga-2026-v0 · dark — not approved",
  suggestion: "la-liga-2026",
  temporal: true,
  marketFootnote:
    "where the lines differ, model and market disagree · shadow, not advice",
  modelEmptyText:
    "laliga-2026-v0 is dark — not approved",
  likelihoodTooltip: "laliga-2026-v0 shadow probability",
  netEdgeTooltip:
    "MODEL probability (saved earlier) minus the CURRENT ask minus " +
    "Kalshi's fee — two different moments",
  tableFootnote:
    "“—” where the model has no price · shadow, not advice",
  howTheyPlayNote:
    "laliga-2026-v0 goal rates; recent matches count more",
  lineups: {
    title: "lineups + absentees",
    rich: true,
    fetchedLine: "not the lineup frozen at T-10",
    darkRunText: "no model run saved yet",
    footnote: (strength) =>
      "xi from espn · no xg/90 ·" +
      (strength ? " " : " strength unavailable · ") +
      "the model does not use lineups",
  },
  footer:
    "live data + real market prices · shadow model, observational " + "only · not betting advice",
};

export default function LaLigaMatchPage() {
  return <MatchHub cfg={CFG} />;
}
