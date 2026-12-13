import { evaluateExpression } from "../expr/expr.js";
import { isAbsent, type MeyarMap } from "../map/schema.js";
import type { Measure } from "../measure.js";
import type { LoadedRule } from "../pack/load.js";
import { appliesTo, appliesToPlatform, inScope, type Profile, severityFor } from "../profile.js";
import { SIGNALS_PAGE } from "../signals/calls.js";
import {
  type Observation,
  type Reason,
  type ResultStatus,
  type RuleResult,
  STATIC_PAGE,
  type StaleWhy,
  type StaticMissing,
} from "./types.js";

/** Why a page was never reached, so the rules that needed it say the right thing. */
export type Blocking =
  | { readonly kind: "stale"; readonly element: string; readonly why: StaleWhy }
  | { readonly kind: "not_mapped"; readonly element: string }
  | { readonly kind: "not_supplied" }
  | { readonly kind: "safety" }
  | { readonly kind: "wall" }
  | { readonly kind: "not_settled" }
  /** A layer covered the page or the element, and no approved entry step closed it (spec 010). */
  | { readonly kind: "covered"; readonly element: string }
  | { readonly kind: "time_cap" }
  | { readonly kind: "failed" };

export interface EvaluationContext {
  readonly map: MeyarMap;
  readonly constants: ReadonlyMap<string, number>;
  readonly profile: Profile;
  /** What the code saw, by page and element id. */
  readonly observations: ReadonlyMap<string, ReadonlyMap<string, Observation>>;
  readonly blocking: Blocking | null;
}

const EPSILON = 1e-9;

function resultFor(
  rule: LoadedRule,
  profile: Profile,
  fields: Partial<RuleResult> & Pick<RuleResult, "status" | "reason">,
): RuleResult {
  return {
    ruleId: rule.id,
    title: rule.title,
    severity: severityFor(rule.severity, rule.severityByStage, profile),
    measured: null,
    expected: null,
    elements: [],
    scenario: null,
    legal: rule.legal,
    source: rule.source,
    ...fields,
  };
}

function unreachedResult(
  rule: LoadedRule,
  profile: Profile,
  blocking: Blocking | null,
  element: string,
): RuleResult {
  if (blocking?.kind === "stale") {
    return resultFor(rule, profile, {
      status: "map_stale",
      reason: blocking.why,
      elements: [blocking.element],
    });
  }
  if (blocking?.kind === "covered") {
    return resultFor(rule, profile, {
      status: "could_not_test",
      reason: "covered",
      elements: [blocking.element],
    });
  }
  if (blocking?.kind === "not_mapped") {
    return resultFor(rule, profile, {
      status: "could_not_test",
      reason: "not_mapped",
      elements: [blocking.element],
    });
  }
  const reason: Reason =
    blocking?.kind === "not_supplied"
      ? "not_supplied"
      : blocking?.kind === "safety"
        ? "blocked_by_safety"
        : blocking?.kind === "wall"
          ? "blocked_by_wall"
          : blocking?.kind === "time_cap"
            ? "time_cap"
            : blocking?.kind === "not_settled"
              ? "not_settled"
              : blocking?.kind === "failed"
                ? "step_failed"
                : "page_not_reached";
  return resultFor(rule, profile, { status: "could_not_test", reason, elements: [element] });
}

/**
 * Decides one rule from what was observed. Order of precedence: not applicable to this project; a
 * stale element (the map must be repaired); an element not in the map; a page never reached; a
 * rule that does not apply because an element is confirmed absent or reads zero; an element the
 * developer confirmed absent (a failure); then the measurement itself.
 */
export function evaluateRule(rule: LoadedRule, context: EvaluationContext): RuleResult {
  const { profile } = context;
  if (!inScope(rule.id, profile)) {
    return resultFor(rule, profile, { status: "not_applicable", reason: "out_of_scope" });
  }
  if (!appliesToPlatform(rule.appliesTo, profile)) {
    return resultFor(rule, profile, { status: "not_applicable", reason: "not_on_platform" });
  }
  if (!appliesTo(rule.appliesTo, profile)) {
    return resultFor(rule, profile, { status: "not_applicable", reason: "not_in_profile" });
  }

  const measuredElement = rule.measure.element;
  const presence = rule.measure.as === "present";
  const found = new Map<string, number>();
  const readings = new Map<string, Readonly<Partial<Record<Measure, number>>>>();
  const present = new Set<string>();
  let stale: { element: string; why: StaleWhy } | null = null;
  let notMapped: string | null = null;
  let unreached: string | null = null;
  let missing: { element: string; reason: StaticMissing } | null = null;
  let blockedRead: {
    element: string;
    reason: "not_settled" | "partial_list" | "not_on_page" | "covered";
  } | null = null;
  let absent: string | null = null;
  let notApplicableBecauseAbsent: string | null = null;
  let notApplicableBecauseZero: string | null = null;

  for (const need of rule.needs) {
    const id = need.element;
    const mapped = context.map.elements[id];
    // A static element needs no locator: what the served page holds decides, unless the developer
    // confirmed in the map that it is absent.
    if (need.layer === "static" && (mapped === undefined || !isAbsent(mapped))) {
      const read = context.observations.get(STATIC_PAGE)?.get(id);
      if (read === undefined || read.state === "stale" || read.state === "blocked") {
        unreached ??= id;
      } else if (read.state === "missing") {
        missing ??= { element: id, reason: read.reason };
      } else {
        present.add(id);
        readings.set(id, read.readings);
      }
      continue;
    }
    // A signal element is a count over the run; a named call is read on visits to the page the map
    // gives it (spec 008). Neither has a locator, so neither can be stale or confirmed absent.
    if (need.layer === "signal" || need.layer === "call") {
      const page = need.layer === "signal" ? SIGNALS_PAGE : context.map.calls?.[id]?.page;
      if (page === undefined) {
        notMapped ??= id;
        continue;
      }
      const read = context.observations.get(page)?.get(id);
      if (read === undefined || read.state !== "found") {
        unreached ??= id;
        continue;
      }
      present.add(id);
      readings.set(id, read.readings);
      if (read.value !== null) found.set(id, read.value);
      continue;
    }
    if (mapped === undefined) {
      notMapped ??= id;
      continue;
    }
    if (isAbsent(mapped)) {
      if (presence && id === measuredElement) continue;
      if (need.ifAbsent === "zero") found.set(id, 0);
      else if (need.ifAbsent === "not_applicable") notApplicableBecauseAbsent ??= id;
      else absent ??= id;
      continue;
    }
    const observation = context.observations.get(mapped.page)?.get(id);
    if (observation === undefined) {
      unreached ??= id;
      continue;
    }
    if (observation.state === "stale") {
      stale ??= { element: id, why: observation.why };
      continue;
    }
    if (observation.state === "missing") {
      missing ??= { element: id, reason: observation.reason };
      continue;
    }
    if (observation.state === "blocked") {
      blockedRead ??= { element: id, reason: observation.reason };
      continue;
    }
    present.add(id);
    readings.set(id, observation.readings);
    if (observation.value !== null) {
      found.set(id, observation.value);
      if (observation.value === 0 && need.ifZero === "not_applicable") {
        notApplicableBecauseZero ??= id;
      }
    }
  }

  if (stale !== null) {
    return resultFor(rule, profile, {
      status: "map_stale",
      reason: stale.why,
      elements: [stale.element],
    });
  }
  if (notMapped !== null) {
    return resultFor(rule, profile, {
      status: "could_not_test",
      reason: "not_mapped",
      elements: [notMapped],
    });
  }
  if (missing !== null) {
    return resultFor(rule, profile, {
      status: "could_not_test",
      reason: missing.reason,
      elements: [missing.element],
    });
  }
  if (blockedRead !== null) {
    return resultFor(rule, profile, {
      status: "could_not_test",
      reason: blockedRead.reason,
      elements: [blockedRead.element],
    });
  }
  if (unreached !== null) return unreachedResult(rule, profile, context.blocking, unreached);
  if (notApplicableBecauseAbsent !== null) {
    return resultFor(rule, profile, {
      status: "not_applicable",
      reason: "confirmed_absent",
      elements: [notApplicableBecauseAbsent],
    });
  }
  if (notApplicableBecauseZero !== null) {
    return resultFor(rule, profile, {
      status: "not_applicable",
      reason: "zero_value",
      elements: [notApplicableBecauseZero],
    });
  }
  if (absent !== null) {
    return resultFor(rule, profile, {
      status: "fail",
      reason: "confirmed_absent",
      measured: { element: measuredElement, value: null, as: rule.measure.as },
      elements: [absent],
    });
  }

  const values = new Map<string, number>([...context.constants, ...found]);
  const as = rule.measure.as;
  const measured = presence
    ? present.has(measuredElement)
      ? 1
      : 0
    : as === "value"
      ? found.get(measuredElement)
      : readings.get(measuredElement)?.[as];
  if (measured === undefined) {
    return resultFor(rule, profile, {
      status: "could_not_test",
      reason: "unreadable_value",
      elements: [measuredElement],
    });
  }
  const needIds = rule.needs.map((need) => need.element);
  try {
    const expected = evaluateExpression(rule.expect.expr, values);
    const tolerance =
      rule.expect.kind === "equals" || rule.expect.kind === "not_equals" ? rule.expect.within : 0;
    const difference = Math.abs(measured - expected);
    const passes =
      rule.expect.kind === "equals"
        ? difference <= tolerance + EPSILON
        : rule.expect.kind === "not_equals"
          ? difference > tolerance + EPSILON
          : rule.expect.kind === "at_least"
            ? measured >= expected - EPSILON
            : measured <= expected + EPSILON;
    return resultFor(rule, profile, {
      status: passes ? "pass" : "fail",
      reason: null,
      measured: { element: measuredElement, value: measured, as: rule.measure.as },
      expected: { comparison: rule.expect.kind, value: expected, tolerance },
      elements: needIds,
    });
  } catch {
    return resultFor(rule, profile, {
      status: "could_not_test",
      reason: "evaluation_error",
      elements: needIds,
    });
  }
}

/** What one journey read, by page and element id. */
export interface JourneyReadings {
  readonly scenario: string;
  readonly observations: ReadonlyMap<string, ReadonlyMap<string, Observation>>;
}

/**
 * The pages a rule reads in the browser, sorted. Static, signal and named-call elements are read
 * over the whole run, so they do not say which pages a journey must have reached. An element the
 * developer confirmed absent reads no page.
 */
export function pagesOf(rule: LoadedRule, map: MeyarMap): readonly string[] {
  const pages = new Set<string>();
  for (const need of rule.needs) {
    if (need.layer !== "browser") continue;
    const mapped = map.elements[need.element];
    if (mapped === undefined || isAbsent(mapped)) continue;
    pages.add(mapped.page);
  }
  return [...pages].sort();
}

/** How bad a status is when a rule is decided once per journey: the worst one counts. */
const BADNESS: Record<ResultStatus, number> = {
  not_applicable: 0,
  pass: 1,
  could_not_test: 2,
  map_stale: 3,
  fail: 4,
};

function byScenario(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * The worst result. On a tie, the journey whose id sorts first names it, so the order of the
 * journeys never matters.
 */
function worstOf(results: readonly RuleResult[]): RuleResult {
  return results.reduce((worst, result) => {
    const difference = BADNESS[result.status] - BADNESS[worst.status];
    if (difference > 0) return result;
    if (difference === 0 && byScenario(result.scenario ?? "", worst.scenario ?? "") < 0) {
      return result;
    }
    return worst;
  });
}

/** The page a need outside the browser is read on; undefined for a browser element or an unmapped call. */
function runWidePage(need: LoadedRule["needs"][number], map: MeyarMap): string | undefined {
  if (need.layer === "static") return STATIC_PAGE;
  if (need.layer === "signal") return SIGNALS_PAGE;
  return need.layer === "call" ? map.calls?.[need.element]?.page : undefined;
}

/** One journey's browser readings, with the run-wide static, signal and call readings the rule needs. */
function readingsFor(
  rule: LoadedRule,
  map: MeyarMap,
  journey: ReadonlyMap<string, ReadonlyMap<string, Observation>>,
  runWide: ReadonlyMap<string, ReadonlyMap<string, Observation>>,
): ReadonlyMap<string, ReadonlyMap<string, Observation>> {
  const readings = new Map(journey);
  for (const need of rule.needs) {
    const page = runWidePage(need, map);
    const seen = page === undefined ? undefined : runWide.get(page)?.get(need.element);
    if (page === undefined || seen === undefined) continue;
    readings.set(page, new Map([...(readings.get(page) ?? []), [need.element, seen]]));
  }
  return readings;
}

/**
 * Decides a rule whose elements are on more than one page (spec 010, FR-073). It is decided once
 * for each journey that reached every one of those pages, from that journey's own readings only,
 * so a value read in one journey never pairs with a page of another. The worst result counts, and
 * it names its journey. When no journey reached them all, the journey that got furthest decides
 * it, as a page not reached is decided today. Static, signal and call readings come from the whole run.
 */
export function evaluateRuleByJourney(
  rule: LoadedRule,
  context: Omit<EvaluationContext, "observations">,
  journeys: readonly JourneyReadings[],
  runWide: ReadonlyMap<string, ReadonlyMap<string, Observation>>,
): RuleResult {
  const pages = pagesOf(rule, context.map);
  const reachedOf = (journey: JourneyReadings): number =>
    pages.filter((page) => journey.observations.has(page)).length;
  const decide = (journey: JourneyReadings): RuleResult => ({
    ...evaluateRule(rule, {
      ...context,
      observations: readingsFor(rule, context.map, journey.observations, runWide),
    }),
    scenario: journey.scenario,
  });

  const reached = journeys.filter((journey) => reachedOf(journey) === pages.length);
  if (reached.length > 0) return worstOf(reached.map(decide));

  const furthest = [...journeys].sort(
    (a, b) => reachedOf(b) - reachedOf(a) || byScenario(a.scenario, b.scenario),
  )[0];
  return furthest === undefined
    ? evaluateRule(rule, { ...context, observations: runWide })
    : decide(furthest);
}
