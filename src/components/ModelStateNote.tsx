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
        {version} is <em>dark</em>: not approved, so no model numbers are shown.
      </>
    );
  }
  if (state === "unavailable") {
    return (
      <>
        The model&apos;s state could not be read.
      </>
    );
  }
  if (state === "approved_no_runs") {
    return (
      <>
        {version} has no complete run yet, so no model number.
      </>
    );
  }
  return (
    <>
      Model numbers are {version} shadow output, never advice.
    </>
  );
}
