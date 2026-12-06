import type { BilingualText, CheckResult, ReasonCode } from "../report/model.js";
import type { CheckKind, Rule, RulePack } from "../rules/schema.js";
import type { MissionId } from "../scan/events.js";
import type { ScanOptions } from "../scan/options.js";
import type { CheckEvidence, CheckModule, MissionObservation } from "./types.js";
import { buildCheckResult } from "./types.js";

export interface CheckRunInput {
  pack: RulePack;
  options: ScanOptions;
  observations: ReadonlyMap<MissionId, MissionObservation>;
}

const NOTHING_OBSERVED: BilingualText = {
  ar: "لم يرصد الفاحص ما يكفي لتطبيق هذا الفحص.",
  en: "The scanner did not observe enough to run this check.",
};

const MISSION_BLOCKED: BilingualText = {
  ar: "لم يستطع الفاحص الوصول إلى هذا الجزء من المتجر.",
  en: "The scanner could not reach this part of the store.",
};

function evidenceFactory(observation: MissionObservation): CheckEvidence {
  const pageUrl = observation.pageUrl ?? "";
  return {
    screenshot: (label, file) => ({ type: "screenshot", pageUrl, label, file }),
    value: (label, value) => ({ type: "value", pageUrl, label, value }),
    location: (label) => ({ type: "location", pageUrl, label, value: pageUrl }),
  };
}

function nothingObserved(observation: MissionObservation): boolean {
  return (
    observation.elements.length === 0 &&
    observation.screenshots.length === 0 &&
    observation.pageUrl === null
  );
}

/**
 * Keeps one check module per rule kind and turns a finished scan into exactly
 * one result for every enabled rule.
 */
export class CheckRegistry {
  readonly #modules = new Map<CheckKind, CheckModule>();

  register(module: CheckModule): void {
    if (this.#modules.has(module.kind)) {
      throw new Error(`A check for kind "${module.kind}" is already registered`);
    }
    this.#modules.set(module.kind, module);
  }

  module(kind: CheckKind): CheckModule | undefined {
    return this.#modules.get(kind);
  }

  /** One result per enabled rule, in rule order. */
  runAll(input: CheckRunInput): CheckResult[] {
    const results: CheckResult[] = [];
    for (const rule of input.pack.rules) {
      if (!rule.enabled) continue;
      results.push(this.runRule(rule, input));
    }
    return results;
  }

  runRule(rule: Rule, input: CheckRunInput): CheckResult {
    const module = this.#modules.get(rule.kind);
    if (module === undefined) {
      return this.untestable(rule, "not_observable", NOTHING_OBSERVED);
    }
    const observation = input.observations.get(module.mission);
    if (observation === undefined) {
      return this.untestable(rule, "not_observable", NOTHING_OBSERVED);
    }
    if (observation.outcome.state === "blocked") {
      return this.untestable(rule, observation.outcome.reason, MISSION_BLOCKED);
    }
    if (nothingObserved(observation)) {
      return this.untestable(rule, "not_observable", NOTHING_OBSERVED);
    }
    return module.run({
      rule,
      pack: input.pack,
      options: input.options,
      observation,
      evidence: evidenceFactory(observation),
    });
  }

  private untestable(rule: Rule, reason: ReasonCode, summary: BilingualText): CheckResult {
    return buildCheckResult(rule, { status: "could_not_test", reason, summary });
  }
}

export function createCheckRegistry(modules: readonly CheckModule[] = []): CheckRegistry {
  const registry = new CheckRegistry();
  for (const module of modules) registry.register(module);
  return registry;
}
