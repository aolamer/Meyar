import type { CheckResult, Verdict } from "../report/model.js";

/**
 * A blocker that fails makes the store not ready. Otherwise a blocker that
 * could not be tested leaves the verdict incomplete. Everything else is ready.
 * Disabled rules do not appear in results and a run error produces no verdict.
 */
export function deriveVerdict(results: readonly CheckResult[]): Verdict {
  let incomplete = false;
  for (const result of results) {
    if (result.severity !== "blocker") continue;
    if (result.status === "fail") return "not_ready";
    if (result.status === "could_not_test") incomplete = true;
  }
  return incomplete ? "incomplete" : "ready";
}
