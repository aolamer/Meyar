import type {
  BilingualText,
  CheckResult,
  DecidedBy,
  Evidence,
  ReasonCode,
} from "../report/model.js";
import { CheckResultSchema } from "../report/model.js";
import type { CheckKind, Rule, RulePack } from "../rules/schema.js";
import type { MissionId } from "../scan/events.js";
import type { ScanOptions } from "../scan/options.js";

/** An element the navigator pointed at during a mission. */
export interface ObservedElement {
  ref: string;
  role: string;
  text: string;
}

export type MissionOutcome =
  | { state: "done" }
  | { state: "blocked"; reason: ReasonCode }
  | { state: "exhausted" };

/** What a mission observed, as far as checks are concerned. */
export interface MissionObservation {
  mission: MissionId;
  outcome: MissionOutcome;
  elements: readonly ObservedElement[];
  pageUrl: string | null;
  screenshots: readonly string[];
}

/** Builds evidence entries on the page the mission was on. */
export interface CheckEvidence {
  screenshot(label: BilingualText, file: string): Evidence;
  value(label: BilingualText, value: string): Evidence;
  location(label: BilingualText): Evidence;
}

export interface CheckContext {
  rule: Rule;
  pack: RulePack;
  options: ScanOptions;
  observation: MissionObservation;
  evidence: CheckEvidence;
}

/**
 * One check module per rule kind. The module declares the kind it decides and
 * the mission that must observe the store for it; run() returns the single
 * result of that rule.
 */
export interface CheckModule {
  kind: CheckKind;
  mission: MissionId;
  run(context: CheckContext): CheckResult;
}

export interface CheckResultInput {
  status: CheckResult["status"];
  decidedBy?: DecidedBy;
  reason?: ReasonCode;
  summary: BilingualText;
  evidence?: Evidence[];
  facts?: Record<string, unknown>;
}

/**
 * Builds a result from a rule, copying its title and fix. Throws when the
 * invariants of the report schema are broken, so a module cannot emit an
 * invalid result.
 */
export function buildCheckResult(rule: Rule, input: CheckResultInput): CheckResult {
  return CheckResultSchema.parse({
    ruleId: rule.id,
    group: rule.group,
    severity: rule.severity,
    status: input.status,
    title: rule.title,
    summary: input.summary,
    fix: rule.fix,
    evidence: input.evidence ?? [],
    ...(input.decidedBy !== undefined ? { decidedBy: input.decidedBy } : {}),
    ...(input.reason !== undefined ? { reason: input.reason } : {}),
    ...(input.facts !== undefined ? { facts: input.facts } : {}),
  });
}
