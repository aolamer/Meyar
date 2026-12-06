import type { RuleResult, RunReport } from "../../packages/checks/src/run/types.js";

/** The result of one rule of the run, by id; the sa-commerce pack has several rules now. */
export function resultOf(
  report: RunReport | null | undefined,
  ruleId = "checkout.vat",
): RuleResult | undefined {
  return report?.results.find((result) => result.ruleId === ruleId);
}
