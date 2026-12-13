import { closestNames } from "../closest.js";
import { namesIn } from "../expr/expr.js";
import { isAbsent, type MeyarMap } from "../map/schema.js";
import { type Area, areasOf, prefixOf } from "../pack/areas.js";
import type { LoadedPack, LoadedRule } from "../pack/load.js";
import { appliesTo, type Platform, type Profile } from "../profile.js";
import { RunError } from "../scan/errors.js";
import type { PlannedChain, PlannedEvent, TrackingPlan } from "../signals/plan.js";
import { ADDRESS_PARTS } from "./forms.js";
import { VERB_ELEMENT } from "./runner.js";
import { approvalStatus, landingPageOf, type RawStep, type Scenario } from "./scenario.js";

/** What the developer asked for, as names: an area, a journey or a rule each by its id, or everything. */
export interface ChoiceRequest {
  readonly areas: readonly string[];
  readonly scenarios: readonly string[];
  /** Rule ids of the pack, `tracking.<event id>` for a tracking event, or `tracking.<chain>.<event>` for a link. */
  readonly rules: readonly string[];
  readonly all: boolean;
}

/** A choice as the run keeps it, in memory and in the report. */
export interface Choice {
  readonly kind: "all" | "part";
  readonly areas: readonly string[];
  readonly scenarios: readonly string[];
  readonly rules: readonly string[];
  readonly source: "option" | "profile" | "asked";
}

export interface ChoiceInput {
  readonly pack: LoadedPack;
  readonly profile: Profile;
  readonly map: MeyarMap;
  readonly scenarios: readonly Scenario[];
  readonly plan: TrackingPlan | null;
}

export interface ResolvedChoice {
  readonly choice: Choice;
  /** Ids of the pack's rules to decide. */
  readonly rules: ReadonlySet<string>;
  /** Ids of the plan's events to judge. */
  readonly events: ReadonlySet<string>;
  /** The chains' links to judge, as `tracking.<chain>.<event>`, the id a result has (T080). */
  readonly links: ReadonlySet<string>;
  /** The journeys to walk, in file order. Approval is checked by the caller. */
  readonly walk: readonly Scenario[];
  /** Rules, events and links (as `tracking.<id>`, the id a result has) that apply to the profile and were not chosen. */
  readonly notChosen: readonly string[];
}

export interface ChoiceItem {
  readonly id: string;
  readonly title: { ar: string; en: string };
  /** The journeys the area walks on its own, in file order. */
  readonly journeys: readonly string[];
  /** True when a rule in the area reads signals from all traffic, so it takes every journey. */
  readonly everyJourney: boolean;
  /** How many rules (or, for the tracking area, events) the area holds, whatever the profile. */
  readonly rules: number;
}

/** The id and title of the tracking area, present only when the project has a tracking plan. */
const TRACKING_AREA_ID = "tracking";
const TRACKING_TITLE = { ar: "التتبع", en: "Tracking" };
const TRACKING_PREFIX = "tracking.";

/** What a rule or an event reads, and where: the pages, the journey steps it is judged on, or all traffic. */
interface Reads {
  readonly pages: ReadonlySet<string>;
  readonly steps: ReadonlySet<string>;
  /** A page and a step that must be one step: an event `on` both. Each is `[page, verb]`. */
  readonly pairs: readonly (readonly [string, string])[];
  readonly everyJourney: boolean;
}

/** The area list the choice works on: the pack's areas, then the tracking area when there is a plan. */
function areasWithTracking(input: Pick<ChoiceInput, "pack" | "plan">): readonly Area[] {
  const areas = areasOf(input.pack);
  if (input.plan === null) return areas;
  return [...areas, { id: TRACKING_AREA_ID, title: TRACKING_TITLE, rules: [TRACKING_AREA_ID] }];
}

/** The part of a choice that names nothing at all. A choice of only `all: false` is empty. */
export function isEmptyChoice(request: ChoiceRequest): boolean {
  return (
    !request.all &&
    request.areas.length === 0 &&
    request.scenarios.length === 0 &&
    request.rules.length === 0
  );
}

/**
 * The choice a profile's `scope` stands for. `all` is everything; a list holds area ids, or the rule
 * prefixes that 0.3.3 took. An area id wins; any other name is a prefix and means the rules with that
 * prefix. Undefined means the profile saved no choice, so the caller asks or lists instead.
 */
export function choiceFromScope(
  scope: "all" | readonly string[] | undefined,
  input: Pick<ChoiceInput, "pack" | "plan">,
): ChoiceRequest | null {
  if (scope === undefined) return null;
  if (scope === "all") return { areas: [], scenarios: [], rules: [], all: true };
  const areaIds = new Set(areasWithTracking(input).map((area) => area.id));
  const areas = scope.filter((name) => areaIds.has(name));
  const prefixes = new Set(scope.filter((name) => !areaIds.has(name)));
  const rules = input.pack.rules
    .filter((rule) => prefixes.has(prefixOf(rule.id)))
    .map((rule) => rule.id);
  return { areas, scenarios: [], rules, all: false };
}

/** The rules, events and links a choice names directly, by an area, a rule id, or the tracking plan. */
interface Picked {
  readonly rules: Set<string>;
  readonly events: Set<string>;
  readonly links: Set<string>;
}

/** One link of a chain: its result id, the chain and the later event it judges (T080). */
export interface ChainLink {
  readonly id: string;
  readonly chain: PlannedChain;
  readonly event: string;
}

/** The id a link's result has: `tracking.<chain>.<event>`. */
export function linkRuleId(chainId: string, event: string): string {
  return `${TRACKING_PREFIX}${chainId}.${event}`;
}

/** Every link of every chain in the plan, in the plan's order. */
function linksOf(plan: TrackingPlan | null): ChainLink[] {
  return (plan?.chains ?? []).flatMap((chain) =>
    chain.then.map((event) => ({ id: linkRuleId(chain.id, event), chain, event })),
  );
}

/** Turns what the developer asked for into the rules, events and journeys a run uses. */
export function resolveChoice(
  request: ChoiceRequest,
  source: Choice["source"],
  input: ChoiceInput,
): ResolvedChoice {
  if (isEmptyChoice(request)) {
    throw new RunError(
      "invalid_options",
      "Nothing was chosen to check. Name an area, a journey or a rule, or choose all.",
    );
  }
  const platform: Platform = input.profile.platform ?? "web";
  const platformJourneys = input.scenarios.filter((scenario) => scenario.platform === platform);
  const events = input.plan?.events ?? [];
  const links = linksOf(input.plan);
  const direct: Picked = { rules: new Set(), events: new Set(), links: new Set() };

  if (request.all) {
    if (request.areas.length + request.scenarios.length + request.rules.length > 0) {
      throw new RunError(
        "invalid_options",
        "--all goes alone: remove the --area, --scenario and --rule options, or drop --all",
      );
    }
    for (const rule of input.pack.rules) direct.rules.add(rule.id);
    for (const event of events) direct.events.add(event.id);
    for (const link of links) direct.links.add(link.id);
    return finish(input, source, request, direct, direct, platformJourneys, new Set(), true);
  }

  const areas = areasWithTracking(input);
  for (const name of request.areas) {
    const area = areas.find((candidate) => candidate.id === name);
    if (area === undefined) {
      throw unknownName(
        "area",
        name,
        areas.map((candidate) => candidate.id),
        true,
      );
    }
    for (const rule of input.pack.rules) {
      if (area.rules.includes(prefixOf(rule.id))) direct.rules.add(rule.id);
    }
    if (area.id === TRACKING_AREA_ID) {
      for (const event of events) direct.events.add(event.id);
      for (const link of links) direct.links.add(link.id);
    }
  }

  const ruleNames = [
    ...input.pack.rules.map((rule) => rule.id),
    ...events.map((event) => `${TRACKING_PREFIX}${event.id}`),
    ...links.map((link) => link.id),
  ];
  for (const name of request.rules) {
    const rule = input.pack.rules.find((candidate) => candidate.id === name);
    if (rule !== undefined) {
      direct.rules.add(rule.id);
      continue;
    }
    const event = events.find((candidate) => `${TRACKING_PREFIX}${candidate.id}` === name);
    if (event !== undefined) {
      direct.events.add(event.id);
      continue;
    }
    const link = links.find((candidate) => candidate.id === name);
    if (link !== undefined) {
      direct.links.add(link.id);
      continue;
    }
    throw unknownName("rule", name, ruleNames, false);
  }

  const namedIds = new Set<string>();
  for (const name of request.scenarios) {
    const scenario = input.scenarios.find((candidate) => candidate.id === name);
    if (scenario === undefined) {
      throw unknownName(
        "journey",
        name,
        input.scenarios.map((candidate) => candidate.id),
        false,
      );
    }
    if (scenario.platform !== platform) {
      throw new RunError(
        "invalid_options",
        `The journey ${name} is for ${scenario.platform}; this run is for ${platform === "web" ? "the web" : platform}.`,
      );
    }
    namedIds.add(scenario.id);
  }

  // A named journey adds the rules and events the named journeys can decide together, and no journey.
  const named = platformJourneys.filter((scenario) => namedIds.has(scenario.id));
  const chosen: Picked = {
    rules: new Set(direct.rules),
    events: new Set(direct.events),
    links: new Set(direct.links),
  };
  for (const rule of input.pack.rules) {
    if (
      appliesTo(rule.appliesTo, input.profile) &&
      decidedBy(readsOfRule(rule, input.map), named)
    ) {
      chosen.rules.add(rule.id);
    }
  }
  for (const event of events) {
    if (appliesTo(event.appliesTo, input.profile) && decidedBy(readsOfEvent(event, input), named)) {
      chosen.events.add(event.id);
    }
  }
  // A named journey takes the links of each chain that judges it (T080).
  for (const link of links) {
    if (
      appliesTo(link.chain.appliesTo, input.profile) &&
      named.some((scenario) => chainJudges(link.chain, events, scenario))
    ) {
      chosen.links.add(link.id);
    }
  }

  return finish(input, source, request, direct, chosen, platformJourneys, namedIds, false);
}

/**
 * The journeys to walk and what was not chosen. The walk is the journeys named, plus the journeys that
 * reach a rule or event chosen directly. Rules and events added only because a named journey decides
 * them add no journey.
 */
function finish(
  input: ChoiceInput,
  source: Choice["source"],
  request: ChoiceRequest,
  direct: Picked,
  chosen: Picked,
  platformJourneys: readonly Scenario[],
  namedIds: ReadonlySet<string>,
  all: boolean,
): ResolvedChoice {
  const events = input.plan?.events ?? [];
  const links = linksOf(input.plan);
  const walkIds = new Set<string>(namedIds);
  if (all) for (const scenario of platformJourneys) walkIds.add(scenario.id);
  for (const rule of input.pack.rules) {
    if (!direct.rules.has(rule.id)) continue;
    const reads = readsOfRule(rule, input.map);
    for (const scenario of platformJourneys) if (reaches(reads, scenario)) walkIds.add(scenario.id);
  }
  for (const event of events) {
    if (!direct.events.has(event.id)) continue;
    const reads = readsOfEvent(event, input);
    for (const scenario of platformJourneys) if (reaches(reads, scenario)) walkIds.add(scenario.id);
  }
  // A chosen link adds the journeys its chain is judged on, as a chosen event adds the journeys it is on (T080).
  for (const link of links) {
    if (!direct.links.has(link.id)) continue;
    for (const scenario of platformJourneys) {
      if (chainJudges(link.chain, events, scenario)) walkIds.add(scenario.id);
    }
  }
  const notChosen = [
    ...input.pack.rules
      .filter((rule) => appliesTo(rule.appliesTo, input.profile) && !chosen.rules.has(rule.id))
      .map((rule) => rule.id),
    ...events
      .filter((event) => appliesTo(event.appliesTo, input.profile) && !chosen.events.has(event.id))
      .map((event) => `${TRACKING_PREFIX}${event.id}`),
    ...links
      .filter(
        (link) => appliesTo(link.chain.appliesTo, input.profile) && !chosen.links.has(link.id),
      )
      .map((link) => link.id),
  ];
  return {
    choice: {
      kind: all ? "all" : "part",
      areas: all ? [] : request.areas,
      scenarios: all ? [] : request.scenarios,
      rules: all ? [] : request.rules,
      source,
    },
    rules: chosen.rules,
    events: chosen.events,
    links: chosen.links,
    walk: platformJourneys.filter((scenario) => walkIds.has(scenario.id)),
    notChosen,
  };
}

/**
 * The walked journeys that nothing in the run is set to judge (spec 010, US7). A journey is judged when a chosen rule
 * that applies to the profile reads one of its pages or steps (or every journey), a chosen event that applies is on one
 * of its pages or steps, or a chain with a chosen link that applies judges it: the chain names the journey, or the
 * chain's first event is on one of its pages or steps. Pure.
 */
export function journeysNothingJudges(
  input: ChoiceInput,
  walk: readonly Scenario[],
  chosen: ResolvedChoice,
): readonly string[] {
  const events = input.plan?.events ?? [];
  const ruleReads = input.pack.rules
    .filter((rule) => chosen.rules.has(rule.id) && appliesTo(rule.appliesTo, input.profile))
    .map((rule) => readsOfRule(rule, input.map));
  const eventReads = events
    .filter((event) => chosen.events.has(event.id) && appliesTo(event.appliesTo, input.profile))
    .map((event) => readsOfEventOn(event));
  // A whole plan judges every chain that applies; a part judges only the chains with a chosen link (T080).
  const chains = (input.plan?.chains ?? []).filter(
    (chain) =>
      appliesTo(chain.appliesTo, input.profile) &&
      (chosen.choice.kind === "all" ||
        chain.then.some((event) => chosen.links.has(linkRuleId(chain.id, event)))),
  );
  return walk
    .filter((scenario) => {
      const judged =
        ruleReads.some((reads) => reaches(reads, scenario)) ||
        eventReads.some((reads) => touches(reads, scenario)) ||
        chains.some((chain) => chainJudges(chain, events, scenario));
      return !judged;
    })
    .map((scenario) => scenario.id);
}

/** Whether a chain judges a journey: it names the journey, or its first event is on a page or step of it. */
export function chainJudges(
  chain: PlannedChain,
  events: readonly PlannedEvent[],
  scenario: Scenario,
): boolean {
  if (chain.journeys?.includes(scenario.id) === true) return true;
  // The plan's event of the chain's first event: the same name, on the chain's platform or endpoint.
  const first = events.find(
    (event) => event.name === chain.starts.event && onChainsPlatform(chain, event),
  );
  return first !== undefined && touches(readsOfEventOn(first), scenario);
}

function onChainsPlatform(chain: PlannedChain, event: PlannedEvent): boolean {
  return (
    (chain.endpoint !== null && event.endpoint === chain.endpoint) ||
    (chain.platform !== null && event.platform === chain.platform)
  );
}

/** The chains with at least one chosen link, in the plan's order; all of them when there is no choice (T080). */
export function chainsWithChosenLinks(
  plan: TrackingPlan,
  choice: ResolvedChoice | undefined,
): readonly PlannedChain[] {
  if (choice === undefined) return plan.chains;
  return plan.chains.filter((chain) =>
    chain.then.some((event) => choice.links.has(linkRuleId(chain.id, event))),
  );
}

/**
 * The events a run waits for: the chosen ones, and every event of a chain with a chosen link. Without the second, a
 * link chosen alone would be read before its event was sent, and fail a store that sends it a moment later.
 */
export function watchedEvents(
  plan: TrackingPlan,
  choice: ResolvedChoice | undefined,
): readonly PlannedEvent[] {
  if (choice === undefined) return plan.events;
  const chains = chainsWithChosenLinks(plan, choice);
  return plan.events.filter(
    (event) =>
      choice.events.has(event.id) ||
      chains.some(
        (chain) =>
          onChainsPlatform(chain, event) &&
          (chain.starts.event === event.name || chain.then.includes(event.name)),
      ),
  );
}

/** The choosable areas and journeys for the profile's platform, for a list the developer picks from. */
export function choosable(input: ChoiceInput): {
  readonly areas: readonly ChoiceItem[];
  readonly scenarios: readonly { id: string; title: string; approved: boolean }[];
} {
  const platform: Platform = input.profile.platform ?? "web";
  const platformJourneys = input.scenarios.filter((scenario) => scenario.platform === platform);
  const events = input.plan?.events ?? [];
  const areas = areasWithTracking(input).map((area): ChoiceItem => {
    const rules = input.pack.rules.filter((rule) => area.rules.includes(prefixOf(rule.id)));
    const isTracking = area.id === TRACKING_AREA_ID;
    const areaEvents = isTracking ? events : [];
    // The tracking area holds the chains' links as well, and the journeys their chains are judged on (T080).
    const areaChains = isTracking ? (input.plan?.chains ?? []) : [];
    const reads = [
      ...rules.map((rule) => readsOfRule(rule, input.map)),
      ...areaEvents.map((event) => readsOfEvent(event, input)),
    ];
    return {
      id: area.id,
      title: area.title,
      journeys: platformJourneys
        .filter(
          (scenario) =>
            reads.some((read) => reaches(read, scenario)) ||
            areaChains.some((chain) => chainJudges(chain, events, scenario)),
        )
        .map((scenario) => scenario.id),
      everyJourney: reads.some((read) => read.everyJourney),
      rules: rules.length + areaEvents.length + (isTracking ? linksOf(input.plan).length : 0),
    };
  });
  const scenarios = platformJourneys.map((scenario) => ({
    id: scenario.id,
    title: scenario.title,
    approved: approvalStatus(scenario) === "approved",
  }));
  return { areas, scenarios };
}

/** The pages a rule reads on: its browser and call needs. Static needs are read from the served page and add none. */
function readsOfRule(rule: LoadedRule, map: MeyarMap): Reads {
  const pages = new Set<string>();
  let everyJourney = false;
  for (const need of rule.needs) {
    if (need.layer === "static") continue;
    if (need.layer === "signal") {
      everyJourney = true;
      continue;
    }
    const page = pageOf(need.element, need.layer === "call", map);
    if (page !== null) pages.add(page);
  }
  return { pages, steps: new Set(), pairs: [], everyJourney };
}

/**
 * The page and step an event is judged on. `{ page, step }` is one step that lands on the page and has the verb, so
 * it is read as a pair; a `{ page }` alone or a `{ step }` alone is read as a page or a step.
 */
function readsOfEventOn(event: PlannedEvent): Reads {
  const on = event.on;
  if (!("page" in on))
    return { pages: new Set(), steps: new Set([on.step]), pairs: [], everyJourney: false };
  if (on.step !== undefined) {
    return { pages: new Set(), steps: new Set(), pairs: [[on.page, on.step]], everyJourney: false };
  }
  return { pages: new Set([on.page]), steps: new Set(), pairs: [], everyJourney: false };
}

/** The pages an event is judged on: its `on` page or the step it fires on, and the pages of the elements its parameters compare. */
function readsOfEvent(event: PlannedEvent, input: ChoiceInput): Reads {
  const on = readsOfEventOn(event);
  const pages = new Set<string>(on.pages);
  const names = Object.values(event.params).flatMap((param) =>
    "expr" in param ? namesIn(param.expr) : [],
  );
  for (const name of names) {
    if (!input.pack.elements.has(name)) continue;
    const page = pageOf(name, false, input.map);
    if (page !== null) pages.add(page);
  }
  return { pages, steps: on.steps, pairs: on.pairs, everyJourney: false };
}

/** The page a mapped element or a named call sits on; null when the map places it nowhere. */
function pageOf(name: string, isCall: boolean, map: MeyarMap): string | null {
  if (isCall) return map.calls?.[name]?.page ?? null;
  const mapped = map.elements[name];
  if (mapped === undefined || isAbsent(mapped)) return null;
  return mapped.page;
}

/** Whether a journey reaches a page the reads name, or has a step they name. All-traffic reads take every journey. */
function reaches(reads: Reads, scenario: Scenario): boolean {
  return reads.everyJourney || touches(reads, scenario);
}

function touches(reads: Reads, scenario: Scenario): boolean {
  const reached = scenario.steps.some((step) => {
    const page = landingPageOf(step);
    return (page !== null && reads.pages.has(page)) || reads.steps.has(step.verb as string);
  });
  return reached || reads.pairs.some(([page, verb]) => hasPair(scenario.steps, page, verb));
}

/** Whether one step of a journey lands on the page and has the verb: the same step, for both. */
function hasPair(steps: readonly Scenario["steps"][number][], page: string, verb: string): boolean {
  return steps.some((step) => landingPageOf(step) === page && (step.verb as string) === verb);
}

/**
 * Whether the named journeys, taken together, can decide these reads: every page and step they read is
 * reached, and they read at least one such page or step, or they read signals from all traffic.
 */
function decidedBy(reads: Reads, journeys: readonly Scenario[]): boolean {
  if (journeys.length === 0) return false;
  const pages = new Set<string>();
  const verbs = new Set<string>();
  const steps = journeys.flatMap((scenario) => scenario.steps);
  for (const step of steps) {
    const page = landingPageOf(step);
    if (page !== null) pages.add(page);
    verbs.add(step.verb as string);
  }
  const covered =
    [...reads.pages].every((page) => pages.has(page)) &&
    [...reads.steps].every((verb) => verbs.has(verb)) &&
    reads.pairs.every(([page, verb]) => hasPair(steps, page, verb));
  const touched =
    [...reads.pages].some((page) => pages.has(page)) ||
    [...reads.steps].some((verb) => verbs.has(verb)) ||
    reads.pairs.some(([page, verb]) => hasPair(steps, page, verb));
  return covered && (touched || reads.everyJourney);
}

/** The refusal for a name that is no area, journey or rule: the kind, the closest names, and for an area all of them. */
function unknownName(
  kind: "area" | "journey" | "rule",
  name: string,
  known: readonly string[],
  listAll: boolean,
): RunError {
  const closest = closestNames(name, known);
  const hint = closest.length === 0 ? "" : ` Closest ${kind}s: ${closest.join(", ")}.`;
  const all = listAll ? ` Known ${kind}s: ${known.join(", ")}.` : "";
  return new RunError(
    "invalid_options",
    `Unknown ${kind} "${name}".${hint}${all} Check the spelling, or pick one of the names listed.`,
  );
}

/** A step of a journey whose element the map does not have: the journey, its step number (from 1), the verb and the element. */
export interface UnmappedStep {
  readonly journey: string;
  readonly step: number;
  readonly verb: string;
  readonly element: string;
}

/** The elements a step needs on the page (run/runner.ts): none for a verb the map does not name, and none for consent. */
export function elementsOfStep(step: Pick<RawStep, "verb" | "target">): readonly string[] {
  if (step.verb === "search") return ["search.input"];
  if (step.verb === "open_item" || step.verb === "choose" || step.verb === "press") {
    return step.target === null ? [] : [step.target];
  }
  if (step.verb === "open_cart") return ["cart.open"];
  if (step.verb === "set_quantity") return ["cart.quantity"];
  if (step.verb === "remove_from_cart") return ["cart.remove"];
  if (step.verb === "apply_coupon") return ["cart.coupon_field", "cart.coupon_apply"];
  if (step.verb === "switch_language") return ["layout.language"];
  if (step.verb === "back") return [];
  if (step.verb === "sort") return step.target === null ? [] : [`catalogue.sort_${step.target}`];
  if (step.verb === "fill_contact") {
    return step.target === "phone"
      ? ["checkout.mobile"]
      : ADDRESS_PARTS.map((part) => `checkout.${part}`);
  }
  const id = VERB_ELEMENT[step.verb];
  return id === undefined ? [] : [id];
}

/**
 * The steps of the chosen journeys whose element the map lacks (FR-047), named before any page opens. An element the map
 * marks absent is not missing; nor is one the pack does not define, since a proposal could not fill it. Consent is
 * not named: a site without a banner is a fact the run reports. A fill of the address names its first unmapped part only.
 */
export function unmappedSteps(
  walk: readonly Scenario[],
  map: MeyarMap,
  pack: LoadedPack,
): readonly UnmappedStep[] {
  const found: UnmappedStep[] = [];
  for (const scenario of walk) {
    scenario.steps.forEach((step, index) => {
      if (step.verb === "consent") return;
      // An absent element is in the map (marked absent), so only a name the map does not hold is missing.
      const missing = elementsOfStep(step).find(
        (id) => pack.elements.has(id) && map.elements[id] === undefined,
      );
      if (missing !== undefined) {
        found.push({
          journey: scenario.id,
          step: index + 1,
          verb: step.verb as string,
          element: missing,
        });
      }
    });
  }
  return found;
}
