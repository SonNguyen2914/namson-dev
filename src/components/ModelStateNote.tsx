// What a league hub's market section says about its model, from the state
// the odds read sent (`model_state`). La Liga and Liga MX printed a fixed
// "dark, no model number renders" paragraph whatever that read answered;
// EplDashboard has followed it from the start.

export type ModelState =
  | "loading" | "dark" | "approved_no_runs" | "approved" | "unavailable";

/** A payload's `model_state`, or "unavailable" for one that names none:
 *  an absence is never read as "dark". */
export function modelStateOf(v: unknown): ModelState {
  return v === "dark" || v === "approved_no_runs" || v === "approved"
    ? v : "unavailable";
}

export function ModelStateNote({ state, version }: {
  state: ModelState; version: string;
}) {
  if (state === "dark") {
    return (
      <>
        {version} is <em>dark</em>{" "}— unapproved, so no model number
        appears anywhere on this page until it earns approval through
        prospective evaluation.
      </>
    );
  }
  if (state === "unavailable") {
    return (
      <>
        The model&apos;s state could not be read, so this page makes no
        claim about it either way.
      </>
    );
  }
  if (state === "approved_no_runs") {
    return (
      <>
        {version} is approved for shadow collection and has no complete run
        yet, so there is no model number to show.
      </>
    );
  }
  return (
    <>
      Any model number shown beside them is {version} shadow output —
      observational, never advice.
    </>
  );
}
