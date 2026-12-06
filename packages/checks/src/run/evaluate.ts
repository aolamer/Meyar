import { evaluateExpression } from "../expr/expr.js";
import { isAbsent, type MeyarMap } from "../map/schema.js";
import type { LoadedRule } from "../pack/load.js";
import type { Observation, Reason, RuleResult, StaleWhy } from "./types.js";

/** Why a page was never reached, so the rules that needed it say the right thing. */
export type Blocking =
  | { readonly kind: "stale"; readonly element: string; readonly why: StaleWhy }
  | { readonly kind: "not_mapped"; readonly element: string }
  | { readonly kind: "safety" }
  | { readonly kind: "wall" }
  | { readonly kind: "time_cap" }
  | { readonly kind: "failed" };

export interface EvaluationContext {
  readonly map: MeyarMap;
  readonly constants: ReadonlyMap<string, number>;
  readonly profile: { readonly countries: readonly string[] };
  /** What the code saw, by page and element id. */
  readonly observations: ReadonlyMap<string, ReadonlyMap<string, Observation>>;
  readonly blocking: Blocking | null;
}

const EPSILON = 1e-9;

function resultFor(
  rule: LoadedRule,
  fields: Partial<RuleResult> & Pick<RuleResult, "status" | "reason">,
): RuleResult {
  return {
    ruleId: rule.id,
    title: rule.title,
    severity: rule.severity,
    measured: null,
    expected: null,
    elements: [],
    legal: rule.legal,
    source: rule.source,
    ...fields,
  };
}

function unreachedResult(rule: LoadedRule, blocking: Blocking | null, element: string): RuleResult {
  if (blocking?.kind === "stale") {
    return resultFor(rule, {
      status: "map_stale",
      reason: blocking.why,
      elements: [blocking.element],
    });
  }
  if (blocking?.kind === "not_mapped") {
    return resultFor(rule, {
      status: "could_not_test",
      reason: "not_mapped",
      elements: [blocking.element],
    });
  }
  const reason: Reason =
    blocking?.kind === "safety"
      ? "blocked_by_safety"
      : blocking?.kind === "wall"
        ? "blocked_by_wall"
        : blocking?.kind === "time_cap"
          ? "time_cap"
          : blocking?.kind === "failed"
            ? "step_failed"
            : "page_not_reached";
  return resultFor(rule, { status: "could_not_test", reason, elements: [element] });
}

/**
 * Decides one rule from what was observed. Order of precedence: not applicable; a stale element
 * (the map must be repaired); an element not in the map; a page never reached; an element the
 * developer confirmed absent (a failure); then the measurement itself.
 */
export function evaluateRule(rule: LoadedRule, context: EvaluationContext): RuleResult {
  if (
    rule.countries !== null &&
    !rule.countries.some((country) => context.profile.countries.includes(country))
  ) {
    return resultFor(rule, { status: "not_applicable", reason: "not_in_profile" });
  }

  const found = new Map<string, number>();
  let stale: { element: string; why: StaleWhy } | null = null;
  let notMapped: string | null = null;
  let unreached: string | null = null;
  let absent: string | null = null;

  for (const need of rule.needs) {
    const mapped = context.map.elements[need];
    if (mapped === undefined) {
      notMapped ??= need;
      continue;
    }
    if (isAbsent(mapped)) {
      absent ??= need;
      continue;
    }
    const observation = context.observations.get(mapped.page)?.get(need);
    if (observation === undefined) {
      unreached ??= need;
      continue;
    }
    if (observation.state === "stale") {
      stale ??= { element: need, why: observation.why };
      continue;
    }
    if (observation.value !== null) found.set(need, observation.value);
  }

  if (stale !== null)
    return resultFor(rule, { status: "map_stale", reason: stale.why, elements: [stale.element] });
  if (notMapped !== null) {
    return resultFor(rule, {
      status: "could_not_test",
      reason: "not_mapped",
      elements: [notMapped],
    });
  }
  if (unreached !== null) return unreachedResult(rule, context.blocking, unreached);
  if (absent !== null) {
    return resultFor(rule, {
      status: "fail",
      reason: "confirmed_absent",
      measured: { element: rule.measure, value: null },
      elements: [absent],
    });
  }

  const values = new Map<string, number>([...context.constants, ...found]);
  const measured = found.get(rule.measure);
  if (measured === undefined) {
    return resultFor(rule, {
      status: "could_not_test",
      reason: "unreadable_value",
      elements: [rule.measure],
    });
  }
  try {
    const expected = evaluateExpression(rule.expect.expr, values);
    const tolerance = rule.expect.kind === "equals" ? rule.expect.within : 0;
    const passes =
      rule.expect.kind === "equals"
        ? Math.abs(measured - expected) <= tolerance + EPSILON
        : rule.expect.kind === "at_least"
          ? measured >= expected - EPSILON
          : measured <= expected + EPSILON;
    return resultFor(rule, {
      status: passes ? "pass" : "fail",
      reason: null,
      measured: { element: rule.measure, value: measured },
      expected: { comparison: rule.expect.kind, value: expected, tolerance },
      elements: [...rule.needs],
    });
  } catch {
    return resultFor(rule, {
      status: "could_not_test",
      reason: "evaluation_error",
      elements: [...rule.needs],
    });
  }
}
