// Liga MX match hub — a thin config over the shared MatchHub
// (2026-09-01). Distinctives: the market section keeps its dark pill,
// and no card-v1 competition is wired yet — so no suggestion card and no
// Card nav chip. (The rail's "sim xG" was a Liga MX switch until
// 2026-10-07; every league's rail xG is the simulator's, so MatchHub now
// says so for every league.) Every string is the page's exact pre-refactor copy.
import MatchHub, { HubCfg } from "../../../components/MatchHub";

const CFG: HubCfg = {
  boardQuery: "ligamx",
  api: "/api/ligamx",
  tag: "Liga MX",
  boardLabel: "liga mx board",
  accentVars: {
    "--accent": "#0fbe66",
    "--accent-dim": "rgba(15,190,102,0.35)",
    "--accent-faint": "rgba(15,190,102,0.10)",
    "--accent-ambient": "rgba(15,190,102,0.07)",
  } as React.CSSProperties,
  accentHex: "#0fbe66",
  version: "liga-mx-2026-v0",
  chip: (_model, run) =>
    run ? "liga-mx-2026-v0 · shadow · not advice"
      : "liga-mx-2026-v0 · dark — not approved",
  marketPill: (run) =>
    run ? "shadow · not advice" : "model dark · not advice",
  temporal: true,
  marketFootnote:
    "where the lines differ, model and market disagree · no " +
    "probabilities until liga-mx-2026-v0 is approved",
  modelEmptyText:
    "liga-mx-2026-v0 is dark — not approved",
  likelihoodTooltip:
    "liga-mx-2026-v0 shadow probability — empty while dark",
  netEdgeTooltip:
    "MODEL probability minus the CURRENT ask minus Kalshi's fee — empty " +
    "while dark",
  tableFootnote:
    "model cells are “—” while liga-mx-2026-v0 is dark · never advice",
  howTheyPlayNote:
    "liga-mx-2026-v0 goal rates; recent matches count more; goals only, " +
    "no xG",
  lineups: {
    title: "lineups + absentees",
    rich: true,
    fetchedLine: "not an input to any model",
    darkRunText:
      "no model run — liga-mx-2026-v0 is dark",
    footnote: () =>
      "xi from espn · no player xg · the model does not use lineups",
  },
  footer:
    "live data + real market prices · model dark until approved · not betting advice",
};

export default function LigamxMatchPage() {
  return <MatchHub cfg={CFG} />;
}
