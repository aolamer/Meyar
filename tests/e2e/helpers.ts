import type { RuleResult, RunReport } from "../../packages/checks/src/run/types.js";

/** The result of one rule of the run, by id; the sa-commerce pack has several rules now. */
export function resultOf(
  report: RunReport | null | undefined,
  ruleId = "checkout.vat",
): RuleResult | undefined {
  return report?.results.find((result) => result.ruleId === ruleId);
}

/** Approves every scenario of a hand-written scenarios file, the way a developer would with --yes. */
export async function approveAll(file: string): Promise<void> {
  const { main } = await import("../../packages/checks/src/cli/main.js");
  const code = await main(["scenarios", "approve", "--scenarios", file, "--yes"], {
    out: () => {},
    err: () => {},
  });
  if (code !== 0) throw new Error(`Approving ${file} stopped with exit code ${code}`);
}
