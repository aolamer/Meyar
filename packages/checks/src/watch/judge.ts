/**
 * The judge of a watched window (spec 010, US8, FR-064, FR-085; contracts/report.md "Watched journeys"). Meyar walks a
 * journey to the payment step, then a person places the order. What the store sent after the handover is in one more
 * visit (`orderStep`), and an order's event is judged there. Pure, like judge.ts and chain.ts: it reads what the
 * recorder kept, opens no file and sends nothing. It judges through judgeTracking and judgeChains, on copies of the plan
 * and of the pack's lists; the caller's objects are never changed. No order number and no account goes into a result.
 */
import type { LoadedPack } from "../pack/load.js";
import { type Platform, type Profile, platformOf } from "../profile.js";
import type { Scenario } from "../run/scenario.js";
import type { Reason, RuleResult, TrackingDetail, TrackingVerdict } from "../run/types.js";
import { followedNames, judgeChains } from "../signals/chain.js";
import {
  type JourneyStepKind,
  judgeTracking,
  type MeasuredElement,
  type PressedBanner,
} from "../signals/judge.js";
import {
  chainReachability,
  type PlannedChain,
  type PlannedEvent,
  type Reachability,
  reachability,
  type StepKind,
  type TrackingPlan,
} from "../signals/plan.js";
import { eventsDuringStep, type VisitRecord } from "../signals/recorder.js";
import type { TrackingEndpoint, TrackingEvent } from "../signals/types.js";

/** The step of the handover. Only an order's event is judged at it (plan.ts STEP_KINDS). */
const PLACE_ORDER: StepKind = "place_order";
/** Refund is a listed order event that stays out of reach: a refund is not an order. */
const REFUND = "refund";
/** The names that carry an order's number, in the order they are read. */
const ORDER_NUMBER_KEYS = ["transaction_id", "order_id"] as const;

/** confirmed: the store confirmed an order. declined: a test card that had to be refused was. not_known: nobody said yes. */
export type OrderOutcome = "confirmed" | "declined" | "not_known";

export interface WatchJudgeInput {
  readonly plan: TrackingPlan;
  readonly pack: LoadedPack;
  readonly profile: Profile;
  /** The journey that was walked, or null when the window was handed over at its first page. */
  readonly journey: Scenario | null;
  /** The scenario name on the visits: the journey's id, or the name the caller gave when there is none. */
  readonly scenario: string;
  readonly visits: readonly VisitRecord[];
  /** The walked steps only. */
  readonly steps: readonly JourneyStepKind[];
  readonly orderStep: number;
  readonly pressed: readonly PressedBanner[];
  readonly measured: readonly MeasuredElement[];
  readonly outcome: OrderOutcome;
}

export interface WatchJudgement {
  readonly results: readonly RuleResult[];
  /** Plan events and chains that this journey has nothing to do with. */
  readonly notInJourney: number;
}

/** Where an event or a link is sent from: the plan's endpoint, or its platform. */
interface Source {
  readonly endpoint: string | null;
  readonly platform: string | null;
}

/** The scenario and step a judgement is decided at. */
interface Where {
  readonly scenario: string;
  readonly step: number;
}

/** One planned event as it is judged: the copy, whether it is judged at all, and whether it is moved to the handover. */
interface Placement {
  readonly copy: PlannedEvent;
  readonly judged: boolean;
  /** null when the event is judged in the walk; else whether it is an order's event (true) or a later one (false). */
  readonly order: boolean | null;
}

interface PlaceContext {
  readonly pack: LoadedPack;
  readonly endpoints: readonly TrackingEndpoint[];
  readonly walked: readonly VisitRecord[];
  readonly kinds: ReadonlyMap<string, string>;
  readonly handover: readonly TrackingEvent[];
}

// ---- names and sources -------------------------------------------------------------------------------------------

function platformOfEvent(event: PlannedEvent, endpoints: readonly TrackingEndpoint[]): string {
  return event.platform ?? endpoints.find((item) => item.id === event.endpoint)?.platform ?? "";
}

function platformOfChain(chain: PlannedChain, endpoints: readonly TrackingEndpoint[]): string {
  return chain.platform ?? endpoints.find((item) => item.id === chain.endpoint)?.platform ?? "";
}

/** Whether the pack lists the name as an order's event on the platform. Refund is never one. */
function isOrderName(pack: LoadedPack, platform: string, name: string): boolean {
  if (name === REFUND) return false;
  return pack.tracking?.outOfReach.not_reachable_order?.[platform]?.includes(name) === true;
}

/** The pack with no order's event in its out-of-reach lists (refund stays), so an order's event can be in reach. */
function withOrdersInReach(pack: LoadedPack): LoadedPack {
  const tracking = pack.tracking;
  if (tracking === null || tracking === undefined) return pack;
  const orders = tracking.outOfReach.not_reachable_order ?? {};
  const kept = Object.fromEntries(
    Object.entries(orders).map(([platform, names]) => [
      platform,
      names.filter((name) => name === REFUND),
    ]),
  );
  return {
    ...pack,
    tracking: {
      ...tracking,
      outOfReach: { ...tracking.outOfReach, not_reachable_order: kept },
    },
  };
}

/** Whether a recorded event is the one a source names (the endpoint when there is one, else the platform). */
function isSent(item: TrackingEvent, name: string, source: Source): boolean {
  if (item.name !== name) return false;
  return source.endpoint !== null
    ? item.endpoint === source.endpoint
    : item.platform === source.platform;
}

// ---- where an event is judged -------------------------------------------------------------------------------------

function kindKey(scenario: string, index: number): string {
  return `${scenario}\u0000${index}`;
}

/** Whether a walked visit is one the event's `on` names. The same visits judge.ts counts. */
function occursIn(
  event: PlannedEvent,
  visits: readonly VisitRecord[],
  kinds: ReadonlyMap<string, string>,
): boolean {
  const on = event.on;
  return visits.some((visit) => {
    const kind = kinds.get(kindKey(visit.scenario, visit.step));
    if ("page" in on) return visit.page === on.page && (on.step === undefined || kind === on.step);
    return kind === on.step;
  });
}

/**
 * The copy of an event judged at the handover: its `on` is the place-order step, and it is judged on what it holds. An
 * order's event keeps its consent (a store that was not allowed to send says nothing about the order); a later event
 * does not count its times or its consent, since a person may open a page twice (FR-064).
 */
function atHandover(event: PlannedEvent, keepConsent: boolean): PlannedEvent {
  return {
    ...event,
    on: { step: PLACE_ORDER },
    times: null,
    ...(keepConsent ? {} : { consent: "any" as const }),
  };
}

function place(event: PlannedEvent, context: PlaceContext): Placement {
  const platform = platformOfEvent(event, context.endpoints);
  if (isOrderName(context.pack, platform, event.name)) {
    return { copy: atHandover(event, true), judged: true, order: true };
  }
  if (occursIn(event, context.walked, context.kinds)) {
    return { copy: event, judged: true, order: null };
  }
  if (context.handover.some((item) => isSent(item, event.name, event))) {
    return { copy: atHandover(event, false), judged: true, order: false };
  }
  // No occurrence in the walk and nothing sent after the handover: the journey has nothing to do with it.
  return { copy: event, judged: false, order: null };
}

// ---- the order number and repeats ---------------------------------------------------------------------------------

/** The order number of a sent event, read in memory: transaction_id, else order_id; "" when it has none. */
function orderNumberOf(item: TrackingEvent): string {
  for (const key of ORDER_NUMBER_KEYS) {
    const value = item.followed?.[key];
    if (typeof value === "string" && value !== "") return value;
    if (typeof value === "number") return String(value);
  }
  return "";
}

/** Whether one account was sent the same order number twice. Events with no number count as one number. */
function repeatedNumber(items: readonly TrackingEvent[], name: string, source: Source): boolean {
  const seen = new Set<string>();
  for (const item of items) {
    if (!isSent(item, name, source)) continue;
    const key = `${item.account ?? ""}\u0000${orderNumberOf(item)}`;
    if (seen.has(key)) return true;
    seen.add(key);
  }
  return false;
}

// ---- results -------------------------------------------------------------------------------------------------------

function detailOf(result: RuleResult): TrackingDetail | null {
  return result.tracking ?? null;
}

function failed(result: RuleResult, verdict: TrackingVerdict, where: Where): RuleResult {
  const detail = detailOf(result);
  if (detail === null) return result;
  return {
    ...result,
    status: "fail",
    reason: null,
    measured: null,
    expected: null,
    elements: [],
    scenario: where.scenario,
    tracking: {
      ...detail,
      verdict,
      param: null,
      occurrences: { judged: 1, passed: 0 },
      decidedBy: where,
    },
  };
}

function passed(result: RuleResult, where: Where): RuleResult {
  const detail = detailOf(result);
  if (detail === null) return result;
  return {
    ...result,
    status: "pass",
    reason: null,
    measured: null,
    expected: null,
    elements: [],
    scenario: where.scenario,
    tracking: {
      ...detail,
      verdict: "pass",
      param: null,
      occurrences: { judged: 1, passed: 1 },
      decidedBy: where,
    },
  };
}

function unconfirmed(result: RuleResult, where: Where): RuleResult {
  const detail = detailOf(result);
  if (detail === null) return result;
  const reason: Reason = "order_not_confirmed";
  return {
    ...result,
    status: "could_not_test",
    reason,
    measured: null,
    expected: null,
    elements: [],
    scenario: where.scenario,
    tracking: {
      ...detail,
      verdict: null,
      param: null,
      occurrences: { judged: 0, passed: 0 },
      decidedBy: null,
    },
  };
}

interface OrderFacts {
  readonly sent: boolean;
  /** The account was sent the same order number twice (rule 5). Only for an order's event. */
  readonly repeated: boolean;
  readonly outcome: OrderOutcome;
  readonly where: Where;
}

/**
 * The result of an order's event, or of a link to it, from what the store sent and what the person said (rules 2 to 5,
 * FR-064). Sent: a declined payment fails it, and a repeat fails it. Not sent: confirmed keeps the failure, not_known is
 * could-not-test, declined passes. A result that is not a not-sent failure, such as a visit that was not recorded, keeps
 * its own reason.
 */
function settleOrder(result: RuleResult, facts: OrderFacts): RuleResult {
  const { sent, repeated, outcome, where } = facts;
  if (sent && outcome === "declined") return failed(result, "fail_sent_without_order", where);
  if (sent) return repeated ? failed(result, "fail_times", where) : result;
  if (detailOf(result)?.verdict !== "fail_not_sent") return result;
  if (outcome === "declined") return passed(result, where);
  if (outcome === "not_known") return unconfirmed(result, where);
  return result;
}

// ---- the judgement -------------------------------------------------------------------------------------------------

/**
 * An event judged at the handover has no occurrence in the walk by design: the place-order step is not one of the walked
 * steps. So its "no occurrence" is no reason to leave it out of reach; its other reasons (listed, server side, surface)
 * stand.
 */
function reachHandover(
  reaches: readonly Reachability[],
  placements: readonly Placement[],
): Reachability[] {
  return reaches.map((item): Reachability => {
    const moved = placements.some((p) => p.copy.id === item.id && p.order !== null);
    return item.state === "out_of_reach" && item.reason === "no_occurrence" && moved
      ? { id: item.id, state: "ok" }
      : item;
  });
}

/** The plan's events and chains judged for one watched journey (spec 010, US8). */
export function judgeWatched(input: WatchJudgeInput): WatchJudgement {
  const { plan, pack, profile } = input;
  const platform: Platform = platformOf(profile);
  const endpoints = [...(pack.tracking?.endpoints ?? []), ...plan.endpoints];
  const handover = input.visits.find(
    (visit) => visit.scenario === input.scenario && visit.step === input.orderStep,
  );
  const walked = input.visits.filter((visit) => visit !== handover);
  const handoverEvents = handover === undefined ? [] : eventsDuringStep(input.visits, handover);
  const steps: JourneyStepKind[] = [
    ...input.steps,
    { scenario: input.scenario, index: input.orderStep, kind: PLACE_ORDER, page: null },
  ];
  const kinds = new Map(steps.map((step) => [kindKey(step.scenario, step.index), step.kind]));

  const placements = plan.events.map((event) =>
    place(event, { pack, endpoints, walked, kinds, handover: handoverEvents }),
  );
  const copyPlan: TrackingPlan = { ...plan, events: placements.map((item) => item.copy) };
  const packCopy = withOrdersInReach(pack);
  const journeys: Scenario[] = input.journey === null ? [] : [input.journey];
  const reach = new Map(
    reachHandover(
      reachability(copyPlan, packCopy, journeys, platform, { walked: true }),
      placements,
    ).map((item) => [item.id, item] as const),
  );

  const events = judgeTracking({
    plan: {
      ...copyPlan,
      events: placements.flatMap((item) => (item.judged ? [item.copy] : [])),
      chains: [],
    },
    profile,
    endpoints,
    reachability: [...reach.values()],
    visits: input.visits,
    steps,
    pressed: input.pressed,
    measured: input.measured,
    constants: pack.constants,
  });
  const where: Where = { scenario: input.scenario, step: input.orderStep };
  const movedByRule = new Map(
    placements.flatMap((item) =>
      item.order === null ? [] : [[`tracking.${item.copy.id}`, item] as [string, Placement]],
    ),
  );
  const eventResults = events.results.map((result) => {
    const item = movedByRule.get(result.ruleId);
    if (item === undefined || item.order !== true) return result;
    if (reach.get(item.copy.id)?.state !== "ok") return result;
    return settleOrder(result, {
      sent: handoverEvents.some((sent) => isSent(sent, item.copy.name, item.copy)),
      repeated: repeatedNumber(handoverEvents, item.copy.name, item.copy),
      outcome: input.outcome,
      where,
    });
  });

  // A chain is judged in the journeys it names, or in every journey (chains with no journeys), as in a run.
  const chains = plan.chains.filter(
    (chain) => chain.journeys === null || chain.journeys.includes(input.scenario),
  );
  const chainReach = new Map(
    chainReachability(copyPlan, packCopy, platform).map((item) => [item.id, item]),
  );
  const chainResults = judgeChains({
    plan: { ...copyPlan, chains },
    profile,
    endpoints,
    reachability: [...chainReach.values()],
    visits: input.visits,
    steps,
  });
  const linkOf = new Map(
    chains.flatMap((chain) =>
      chain.then.map((name): [string, { chain: PlannedChain; name: string }] => [
        `tracking.${chain.id}.${name}`,
        { chain, name },
      ]),
    ),
  );
  const settledChains = chainResults.map((result) => {
    const link = linkOf.get(result.ruleId);
    if (link === undefined || chainReach.get(result.ruleId)?.state !== "ok") return result;
    if (!isOrderName(pack, platformOfChain(link.chain, endpoints), link.name)) return result;
    return settleOrder(result, {
      sent: handoverEvents.some((sent) => isSent(sent, link.name, link.chain)),
      repeated: false,
      outcome: input.outcome,
      where,
    });
  });

  const notInChains = plan.chains.length - chains.length;
  const notInEvents = placements.filter((item) => !item.judged).length;
  return {
    results: [...eventResults, ...settledChains],
    notInJourney: notInEvents + notInChains,
  };
}

/**
 * The names the recorder must keep in memory for a platform's event: followedNames(), and for an order's event its order
 * number (transaction_id, order_id). They are read in memory and never written.
 */
export function watchedNames(
  plan: TrackingPlan,
  pack: LoadedPack,
  platform: string,
  name: string,
): string[] {
  const names = new Set(followedNames(plan, platform, name));
  if (isOrderName(pack, platform, name)) {
    for (const key of ORDER_NUMBER_KEYS) names.add(key);
  }
  return [...names].sort();
}
