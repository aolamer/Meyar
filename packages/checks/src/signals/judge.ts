/**
 * The judge of the tracking plan (spec 008; data-model.md "Occurrence", "Planned-event check" and
 * "State: consent per journey"; contracts/report.md). Pure: it takes what the run recorded and
 * returns one RuleResult per planned event, and the store's own text for signals.json. It reads no
 * file, opens no page and sends nothing. No text value the store sent goes into a RuleResult.
 */
import { type Expr, evaluateExpression, namesIn } from "../expr/expr.js";
import type { Measure } from "../measure.js";
import { appliesTo, appliesToPlatform, inScope, type Profile } from "../profile.js";
import type {
  Observation,
  Reason,
  ResultStatus,
  RuleResult,
  StaleWhy,
  StoppedStep,
  TrackingDetail,
  TrackingVerdict,
} from "../run/types.js";
import type {
  Expectation,
  FieldExpectation,
  PlannedEvent,
  Reachability,
  TrackingPlan,
} from "./plan.js";
import { eventsDuringStep, type VisitRecord } from "./recorder.js";
import type { ParamValue, RawParamValue, TrackingEndpoint, TrackingEvent } from "./types.js";

/** The expectations that compare a value with the value itself: text, number, type or pattern. */
type ValueExpectation = Exclude<FieldExpectation, { readonly kind: "present" }>;

/** The expectation of an `each` block (T076). */
type ProductsExpectation = Extract<Expectation, { readonly kind: "products" }>;

/** A plan number is compared within this much (contracts/tracking-plan.md). */
const LITERAL_TOLERANCE = 0.000001;
/** The same float slack evaluate.ts allows. */
const EPSILON = 1e-9;

/** A journey step's kind, as the plan's `on.step` names it (`open`, `add_to_cart`, ...). */
export interface JourneyStepKind {
  readonly scenario: string;
  readonly index: number;
  readonly kind: string;
  /** The page the step lands on when it is done; absent or null when it names none. */
  readonly page?: string | null;
  /**
   * Set when the step did not end as done: the step that stopped the journey, this one or one before it. What was or was
   * not sent during such a step says nothing about the store (spec 010, FR-039).
   */
  readonly stoppedAt?: StoppedStep;
}

/** A journey whose consent step found the banner and pressed it, at that step. */
export interface PressedBanner {
  readonly scenario: string;
  readonly step: number;
}

/**
 * An element measured on a journey's page, for the expressions of a plan (`product.price`). Only
 * `found` and `stale` readings are used; the other states of Observation are the rules' own.
 */
export interface MeasuredElement {
  readonly scenario: string;
  /** The step whose page the element was measured on. */
  readonly step: number;
  readonly element: string;
  readonly observation: Extract<Observation, { readonly state: "found" | "stale" }>;
}

export interface JudgeInput {
  readonly plan: TrackingPlan;
  readonly profile: Profile;
  /** Every endpoint of the run: the pack's and the plan's. Used to tell which endpoints a platform has. */
  readonly endpoints: readonly TrackingEndpoint[];
  /** From `reachability()` (plan.ts), for the same plan, platform and approved journeys. */
  readonly reachability: readonly Reachability[];
  /** Every visit of the run, in the order they opened (SignalRecorder.visits()). */
  readonly visits: readonly VisitRecord[];
  /** The kind of every step of every journey that ran. */
  readonly steps: readonly JourneyStepKind[];
  /** The journeys whose consent step found and pressed the banner. */
  readonly pressed: readonly PressedBanner[];
  /** The elements measured on each journey's pages, with their stale state. */
  readonly measured: readonly MeasuredElement[];
  /** The pack's constants, which an expression may name. */
  readonly constants: ReadonlyMap<string, number>;
  /** The elements that no journey could measure, since the map has no place for them, and why. */
  readonly unplaced?: ReadonlyMap<string, "not_mapped" | "confirmed_absent">;
}

/** A text value the store sent that made a parameter fail. For signals.json only (contracts/report.md). */
export interface StoreTextFinding {
  readonly ruleId: string;
  readonly param: {
    readonly name: string;
    readonly sent: string;
    readonly expected: string | null;
  };
}

export interface JudgeOutput {
  readonly results: readonly RuleResult[];
  readonly storeText: readonly StoreTextFinding[];
}

type Expected = NonNullable<RuleResult["expected"]>;

/** One measured reading: the measure, its number, and what it is expected to be. */
interface Reading {
  readonly as: Measure;
  readonly value: number;
  readonly expected: Expected;
}

interface TextFinding {
  readonly name: string;
  readonly sent: string;
  readonly expected: string | null;
}

type Outcome =
  | {
      readonly state: "judged";
      readonly verdict: TrackingVerdict;
      readonly reading: Reading;
      readonly param: string | null;
      readonly text: TextFinding | null;
    }
  | { readonly state: "blocked"; readonly reason: Reason; readonly element?: string }
  | { readonly state: "stale"; readonly element: string; readonly why: StaleWhy };

interface Occurrence {
  readonly scenario: string;
  readonly step: number;
  readonly outcome: Outcome;
  /** The accounts the event was sent to in this occurrence; 0 when none was sent (T036). */
  readonly accounts: number;
}

/** What one parameter expectation decided on one sent event. */
type Check =
  | { readonly state: "ok"; readonly reading: Reading }
  | {
      readonly state: "fail";
      readonly reading: Reading;
      readonly text: TextFinding | null;
      /** The parameter, or the product's place and field (`items.2.item_list_id`), that failed. */
      readonly param?: string;
    }
  | { readonly state: "stale"; readonly element: string; readonly why: StaleWhy }
  | { readonly state: "blocked"; readonly reason: Reason; readonly element?: string };

type Resolved =
  | { readonly state: "value"; readonly value: number }
  | { readonly state: "stale"; readonly element: string; readonly why: StaleWhy }
  | { readonly state: "blocked"; readonly reason: Reason; readonly element?: string };

/** What the judge needs for one planned event's occurrences, built once per run. */
interface Environment {
  readonly endpoints: readonly TrackingEndpoint[];
  /** Journey name to the step whose consent press found the banner. */
  readonly pressed: ReadonlyMap<string, number>;
  /** Journey name to the elements measured on it. */
  readonly measured: ReadonlyMap<string, readonly MeasuredElement[]>;
  readonly constants: ReadonlyMap<string, number>;
  readonly unplaced: ReadonlyMap<string, "not_mapped" | "confirmed_absent">;
}

function equalsTo(value: number, tolerance: number): Expected {
  return { comparison: "equals", value, tolerance };
}

function presenceReading(present: boolean): Reading {
  return { as: "present", value: present ? 1 : 0, expected: equalsTo(1, 0) };
}

function matchReading(matches: boolean): Reading {
  return { as: "matches", value: matches ? 1 : 0, expected: equalsTo(1, 0) };
}

function judged(
  verdict: TrackingVerdict,
  reading: Reading,
  param: string | null,
  text: TextFinding | null,
): Outcome {
  return { state: "judged", verdict, reading, param, text };
}

function blocked(reason: Reason): Outcome {
  return { state: "blocked", reason };
}

/** The text a store sent is kept only when it is text; a number or a list carries no text to keep. */
function textOf(name: string, value: unknown, expected: string | null): TextFinding | null {
  return typeof value === "string" ? { name, sent: value, expected } : null;
}

function timesCount(times: "once" | number): number {
  return times === "once" ? 1 : times;
}

/**
 * The sends of each account the events went to, in the order the accounts first appear. An event
 * with no account counts as one nameless account, so a run whose tags name none counts as before.
 */
function sendsPerAccount(sent: readonly TrackingEvent[]): number[] {
  const counts = new Map<string | undefined, number>();
  for (const item of sent) counts.set(item.account, (counts.get(item.account) ?? 0) + 1);
  return [...counts.values()];
}

/** The plan event's name on the recorded event: the endpoint when the plan names one, else the platform. */
function sameEvent(event: PlannedEvent, sent: TrackingEvent): boolean {
  if (sent.name !== event.name) return false;
  return event.endpoint !== null
    ? sent.endpoint === event.endpoint
    : sent.platform === event.platform;
}

/** The endpoints whose requests the visit must have read for an absence to count as a failure. */
function endpointIdsOf(event: PlannedEvent, env: Environment): string[] {
  if (event.endpoint !== null) return [event.endpoint];
  return env.endpoints.filter((endpoint) => endpoint.platform === event.platform).map((e) => e.id);
}

/**
 * The value of an expression over the elements measured earlier in the same journey (the latest
 * reading at or before the visit's step), then the pack's constants. A stale reading gives `stale`.
 */
function resolve(expr: Expr, scenario: string, step: number, env: Environment): Resolved {
  const values = new Map<string, number>();
  const readings = env.measured.get(scenario) ?? [];
  for (const name of namesIn(expr)) {
    let latest: MeasuredElement | undefined;
    for (const reading of readings) {
      if (reading.element !== name || reading.step > step) continue;
      if (latest === undefined || reading.step >= latest.step) latest = reading;
    }
    if (latest !== undefined) {
      const observation = latest.observation;
      if (observation.state === "stale") {
        return { state: "stale", element: name, why: observation.why };
      }
      if (observation.value === null) {
        return { state: "stale", element: name, why: "unreadable_value" };
      }
      values.set(name, observation.value);
      continue;
    }
    const constant = env.constants.get(name);
    if (constant === undefined) {
      const reason = env.unplaced.get(name) ?? "page_not_reached";
      return { state: "blocked", reason, element: name };
    }
    values.set(name, constant);
  }
  try {
    return { state: "value", value: evaluateExpression(expr, values) };
  } catch {
    return { state: "blocked", reason: "evaluation_error" };
  }
}

function ok(reading: Reading): Check {
  return { state: "ok", reading };
}

function fail(reading: Reading, text: TextFinding | null): Check {
  return { state: "fail", reading, text };
}

/** A value against a text, number, type or pattern expectation. Its text is kept only for signals.json. */
function compareValue(name: string, expectation: ValueExpectation, value: RawParamValue): Check {
  switch (expectation.kind) {
    case "text": {
      const matches = typeof value === "string" && value === expectation.value;
      return matches
        ? ok(matchReading(true))
        : fail(matchReading(false), textOf(name, value, expectation.value));
    }
    case "number": {
      if (typeof value !== "number") return fail(matchReading(false), textOf(name, value, null));
      const reading: Reading = {
        as: "value",
        value,
        expected: equalsTo(expectation.value, LITERAL_TOLERANCE),
      };
      return Math.abs(value - expectation.value) <= LITERAL_TOLERANCE + EPSILON
        ? ok(reading)
        : fail(reading, null);
    }
    case "type": {
      const matches =
        expectation.type === "list" ? Array.isArray(value) : typeof value === expectation.type;
      return matches
        ? ok(matchReading(true))
        : fail(matchReading(false), textOf(name, value, null));
    }
    case "pattern": {
      const matches = typeof value === "string" && new RegExp(expectation.pattern, "u").test(value);
      return matches
        ? ok(matchReading(true))
        : fail(matchReading(false), textOf(name, value, expectation.pattern));
    }
  }
}

/**
 * One field of one product. A product holds a field only when it has a value: an empty one is
 * absent, so `present` fails on it (T076).
 */
export function checkField(
  name: string,
  expectation: FieldExpectation,
  product: Readonly<Record<string, ParamValue>>,
): Check {
  const value = Object.hasOwn(product, name) ? product[name] : undefined;
  if (value === undefined || value === "") return fail(presenceReading(false), null);
  if (expectation.kind === "present") return ok(presenceReading(true));
  return compareValue(name, expectation, value);
}

/**
 * Every field of one product, in the order the plan lists them. The first one that fails names the
 * product's place (1-based) and the field, never the value (T076).
 */
function checkFields(
  list: string,
  index: number,
  each: ProductsExpectation["each"],
  product: Readonly<Record<string, ParamValue>>,
): Check {
  for (const [field, expectation] of Object.entries(each)) {
    const check = checkField(field, expectation, product);
    if (check.state === "ok") continue;
    if (check.state !== "fail") return check;
    // No text finding: a product field may hold a shopper's search word, and a finding is written to a file.
    return { ...check, text: null, param: `${list}.${index + 1}.${field}` };
  }
  return ok(matchReading(true));
}

/**
 * A product block against the event's product list: every product holds the fields, or with `any`
 * one does. An event with no products fails as a missing list does.
 */
function checkProducts(
  name: string,
  expectation: ProductsExpectation,
  value: RawParamValue,
): Check {
  if (!Array.isArray(value)) return fail(matchReading(false), null);
  const products = value as readonly Readonly<Record<string, ParamValue>>[];
  if (products.length === 0) return fail(presenceReading(false), null);
  let first: Check | null = null;
  for (const [index, product] of products.entries()) {
    const check = checkFields(name, index, expectation.each, product);
    if (expectation.any) {
      if (check.state === "ok") return check;
      first ??= check;
    } else if (check.state !== "ok") {
      return check;
    }
  }
  return expectation.any ? (first ?? fail(presenceReading(false), null)) : ok(matchReading(true));
}

/**
 * One parameter expectation against one sent event. Presence is checked first: a parameter the
 * store did not send fails with `present` 0, whatever the expectation.
 */
function checkParam(
  name: string,
  expectation: Expectation,
  sent: TrackingEvent,
  visitStep: number,
  scenario: string,
  env: Environment,
): Check {
  const has = Object.hasOwn(sent.params, name) || sent.identifying.includes(name);
  if (expectation.kind === "present") {
    return has ? ok(presenceReading(true)) : fail(presenceReading(false), null);
  }
  if (!has) return fail(presenceReading(false), null);
  // An identifying name may only be planned as present (plan.ts refuses the rest), so a value here is a
  // defensive stop: its value is never kept, so there is nothing to compare.
  const value = sent.params[name];
  if (value === undefined) return fail(matchReading(false), null);

  switch (expectation.kind) {
    case "text":
    case "number":
    case "type":
    case "pattern":
      return compareValue(name, expectation, value);
    case "products":
      return checkProducts(name, expectation, value);
    case "equals":
    case "at_least":
    case "at_most": {
      const expr = expectation.expr;
      const resolved = resolve(expr, scenario, visitStep, env);
      if (resolved.state === "stale") return resolved;
      if (resolved.state === "blocked") return resolved;
      if (typeof value !== "number") return fail(matchReading(false), textOf(name, value, null));
      if (expectation.kind === "equals") {
        const reading: Reading = {
          as: "value",
          value,
          expected: equalsTo(resolved.value, expectation.within),
        };
        return Math.abs(value - resolved.value) <= expectation.within + EPSILON
          ? ok(reading)
          : fail(reading, null);
      }
      const isAtLeast = expectation.kind === "at_least";
      const reading: Reading = {
        as: "value",
        value,
        expected: {
          comparison: isAtLeast ? "at_least" : "at_most",
          value: resolved.value,
          tolerance: 0,
        },
      };
      const passes = isAtLeast
        ? value >= resolved.value - EPSILON
        : value <= resolved.value + EPSILON;
      return passes ? ok(reading) : fail(reading, null);
    }
  }
}

/**
 * The verdict on one occurrence: one visit where the plan event's `on` matched. Order: the
 * consent cases first, then the count, then the parameters (data-model.md "Occurrence").
 */
function judgeOccurrence(
  event: PlannedEvent,
  visit: VisitRecord,
  env: Environment,
  consentCheck: boolean,
): Outcome {
  const sent = visit.tracking.filter((item) => sameEvent(event, item));
  const pressedAt = env.pressed.get(visit.scenario);
  // A send before consent fails only when this journey later pressed the banner (FR-021).
  const beforeConsent =
    consentCheck &&
    event.consent === "after" &&
    visit.consent === "not_asked" &&
    pressedAt !== undefined &&
    visit.step <= pressedAt;

  if (sent.length === 0) {
    const block = absenceBlock([visit], endpointIdsOf(event, env));
    if (block !== null) return blocked(block);
    if (beforeConsent) {
      return judged(
        "pass",
        { as: "before_consent", value: 0, expected: equalsTo(0, 0) },
        null,
        null,
      );
    }
    if (event.consent === "after" && visit.consent === "not_asked") {
      return blocked("consent_not_given");
    }
    const expected: Expected =
      event.times === null
        ? { comparison: "at_least", value: 1, tolerance: 0 }
        : equalsTo(timesCount(event.times), 0);
    return judged("fail_not_sent", { as: "times", value: 0, expected }, null, null);
  }

  if (beforeConsent) {
    return judged(
      "fail_before_consent",
      { as: "before_consent", value: sent.length, expected: equalsTo(0, 0) },
      null,
      null,
    );
  }
  if (event.times !== null) {
    const planned = timesCount(event.times);
    // Each account is counted on its own: an event sent to two accounts is one send to each (T035).
    const wrong = sendsPerAccount(sent).find((count) => count !== planned);
    if (wrong !== undefined) {
      return judged(
        "fail_times",
        { as: "times", value: wrong, expected: equalsTo(planned, 0) },
        null,
        null,
      );
    }
  }

  // The reading of a pass: the first planned parameter that is not presence, else presence itself.
  let decisive: Reading | null = null;
  let presence: Reading = presenceReading(true);
  const entries = Object.entries(event.params);
  for (const [index, item] of sent.entries()) {
    for (const [name, expectation] of entries) {
      const check = checkParam(name, expectation, item, visit.step, visit.scenario, env);
      if (check.state === "stale") {
        return { state: "stale", element: check.element, why: check.why };
      }
      if (check.state === "blocked") return check;
      if (check.state === "fail") {
        return judged("fail_param", check.reading, check.param ?? name, check.text);
      }
      if (index === 0) {
        if (expectation.kind === "present") presence = check.reading;
        else decisive ??= check.reading;
      }
    }
  }
  return judged("pass", decisive ?? presence, null, null);
}

/**
 * Why an absence cannot be read as a failure, or null when it can: a visit that could not be recorded, an endpoint the
 * visits could not read, or requests past the per-visit cap (counted, not kept: a missing event then cannot be told from
 * a dropped one). Shared by the events (judgeOccurrence) and the chains (chain.ts), so both give the same reasons.
 */
export function absenceBlock(
  visits: readonly VisitRecord[],
  endpointIds: readonly string[],
): Reason | null {
  if (visits.some((visit) => !visit.recordable)) return "network_latched";
  if (visits.some((visit) => endpointIds.some((id) => (visit.unreadable[id] ?? 0) > 0))) {
    return "endpoint_unreadable";
  }
  if (visits.some((visit) => visit.dropped.tracking > 0)) return "signals_capped";
  return null;
}

/** The result id of a planned event: `tracking.<id>`. */
export function resultIdOf(event: PlannedEvent): string {
  return `tracking.${event.id}`;
}

function titleOf(event: PlannedEvent, platform: string): RuleResult["title"] {
  if (event.title !== null) return event.title;
  const text = `${platform} ${event.name}`;
  return { ar: text, en: text };
}

/**
 * Judges every planned event against the run. A result is `fail` when any occurrence failed, else
 * `pass` when any passed, else the first occurrence's could-not-test reason (or `no_occurrence`).
 */
export function judgeTracking(input: JudgeInput): JudgeOutput {
  const reach = new Map(input.reachability.map((item) => [item.id, item]));
  const stepOf = new Map(input.steps.map((step) => [`${step.scenario}\u0000${step.index}`, step]));
  const measured = new Map<string, MeasuredElement[]>();
  for (const item of input.measured) {
    const list = measured.get(item.scenario) ?? [];
    list.push(item);
    measured.set(item.scenario, list);
  }
  const env: Environment = {
    endpoints: input.endpoints,
    pressed: new Map(input.pressed.map((item) => [item.scenario, item.step])),
    measured,
    constants: input.constants,
    unplaced: input.unplaced ?? new Map(),
  };
  const profile = input.profile;
  const results: RuleResult[] = [];
  const storeText: StoreTextFinding[] = [];

  for (const event of input.plan.events) {
    const ruleId = resultIdOf(event);
    const platform =
      event.platform ??
      input.endpoints.find((endpoint) => endpoint.id === event.endpoint)?.platform ??
      event.endpoint ??
      "";
    const detail = (
      verdict: TrackingVerdict | null,
      param: string | null,
      counts: { judged: number; passed: number },
      decidedBy: { scenario: string; step: number } | null,
    ): TrackingDetail => ({
      platform,
      name: event.name,
      verdict,
      param,
      occurrences: { judged: counts.judged, passed: counts.passed },
      decidedBy,
    });
    const finish = (
      status: ResultStatus,
      reason: Reason | null,
      tracking: TrackingDetail,
      extra: Partial<RuleResult> = {},
    ): void => {
      results.push({
        ruleId,
        title: titleOf(event, platform),
        severity: event.severity,
        status,
        reason,
        measured: null,
        expected: null,
        elements: [],
        scenario: null,
        legal: false,
        source: null,
        tracking,
        ...extra,
      });
    };
    const none = { judged: 0, passed: 0 };

    if (!inScope(ruleId, profile)) {
      finish("not_applicable", "out_of_scope", detail(null, null, none, null));
      continue;
    }
    if (!appliesToPlatform(event.appliesTo, profile)) {
      finish("not_applicable", "not_on_platform", detail(null, null, none, null));
      continue;
    }
    if (!appliesTo(event.appliesTo, profile)) {
      finish("not_applicable", "not_in_profile", detail(null, null, none, null));
      continue;
    }

    const reachable = reach.get(event.id);
    if (reachable?.state === "out_of_reach") {
      finish("could_not_test", reachable.reason, detail(null, null, none, null));
      continue;
    }
    const consentCheck = !(reachable?.state === "ok" && reachable.consentCheck === false);

    const occurrences: Occurrence[] = [];
    for (const visit of input.visits) {
      const step = stepOf.get(`${visit.scenario}\u0000${visit.step}`);
      // A page with a step (`open_item` on `product`) matches the step of that kind that lands on the page.
      const matches =
        "page" in event.on
          ? visit.page === event.on.page &&
            (event.on.step === undefined || step?.kind === event.on.step)
          : step?.kind === event.on.step;
      // The visit opens before its step runs, so a step that never landed has one too. It is no occurrence.
      if (!matches || step?.stoppedAt !== undefined) continue;
      // A step's occurrence holds what the step's press sent, from whichever page sent it. A page beside the step only
      // says which step of that kind is meant.
      const judgedVisit =
        event.on.step === undefined
          ? visit
          : { ...visit, tracking: eventsDuringStep(input.visits, visit) };
      const sentHere = judgedVisit.tracking.filter((item) => sameEvent(event, item));
      occurrences.push({
        scenario: visit.scenario,
        step: visit.step,
        outcome: judgeOccurrence(event, judgedVisit, env, consentCheck),
        accounts: sendsPerAccount(sentHere).length,
      });
    }

    for (const occurrence of occurrences) {
      if (occurrence.outcome.state === "judged" && occurrence.outcome.text !== null) {
        const text = occurrence.outcome.text;
        storeText.push({
          ruleId,
          param: { name: text.name, sent: text.sent, expected: text.expected },
        });
      }
    }

    const failed = occurrences.filter(
      (item) => item.outcome.state === "judged" && item.outcome.verdict !== "pass",
    );
    const passed = occurrences.filter(
      (item) => item.outcome.state === "judged" && item.outcome.verdict === "pass",
    );
    const counts = { judged: failed.length + passed.length, passed: passed.length };
    const deciding = failed[0] ?? passed[0];

    if (deciding !== undefined && deciding.outcome.state === "judged") {
      const outcome = deciding.outcome;
      const decidedBy = { scenario: deciding.scenario, step: deciding.step };
      // The number of accounts is given only when there is more than one; which accounts is never kept (FR-041).
      const accounts = deciding.accounts > 1 ? { accounts: deciding.accounts } : {};
      finish(
        outcome.verdict === "pass" ? "pass" : "fail",
        null,
        {
          ...detail(
            outcome.verdict,
            outcome.verdict === "fail_param" ? outcome.param : null,
            counts,
            decidedBy,
          ),
          ...accounts,
        },
        {
          measured: {
            element: ruleId,
            value: outcome.reading.value,
            as: outcome.reading.as,
          },
          expected: outcome.reading.expected,
          scenario: deciding.scenario,
        },
      );
      continue;
    }

    const first = occurrences[0];
    if (first === undefined) {
      const { on } = event;
      const stoppedAt = input.steps.find(
        (step) =>
          step.stoppedAt !== undefined &&
          ("page" in on ? step.page === on.page : step.kind === on.step),
      )?.stoppedAt;
      if (stoppedAt === undefined) {
        finish("could_not_test", "no_occurrence", detail(null, null, none, null));
        continue;
      }
      finish(
        "could_not_test",
        "step_not_reached",
        { ...detail(null, null, none, null), stoppedAt },
        {
          elements: stoppedAt.element === null ? [] : [stoppedAt.element],
          scenario: stoppedAt.scenario,
        },
      );
      continue;
    }
    if (first.outcome.state === "stale") {
      finish("map_stale", first.outcome.why, detail(null, null, counts, null), {
        elements: [first.outcome.element],
      });
      continue;
    }
    const blockedBy = first.outcome.state === "blocked" ? first.outcome : null;
    finish(
      "could_not_test",
      blockedBy?.reason ?? "page_not_reached",
      detail(null, null, counts, null),
      { elements: blockedBy?.element === undefined ? [] : [blockedBy.element] },
    );
  }

  return { results, storeText };
}
