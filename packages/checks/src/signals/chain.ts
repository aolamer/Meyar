/**
 * The judge of the chains of the tracking plan (spec 010, T079; contracts/tracking-plan.md "Chains"). Pure, like
 * judge.ts: it reads the run's visits and steps and returns one RuleResult per link (`tracking.<chain>.<event>`). It
 * opens no file and sends nothing, and no value goes into a result. A chain's values are the shopper's (a search word),
 * so they are read from `followed` in memory, and a result names only the detail that failed.
 */
import { appliesTo, appliesToPlatform, inScope, type Profile } from "../profile.js";
import type {
  Reason,
  RuleResult,
  StoppedStep,
  TrackingDetail,
  TrackingVerdict,
} from "../run/types.js";
import { absenceBlock, checkField, type JourneyStepKind } from "./judge.js";
import type { ChainRef, PlannedChain, PlannedEvent, Reachability, TrackingPlan } from "./plan.js";
import type { VisitRecord } from "./recorder.js";
import type { ParamValue, RawParamValue, TrackingEndpoint, TrackingEvent } from "./types.js";

/** A plain number: no sign on zero, no leading zero, no exponent. `"01"` is text, so it is not equal to `"1"`. */
const PLAIN_NUMBER = /^-?(0|[1-9]\d*)(\.\d+)?$/u;

export interface ChainJudgeInput {
  readonly plan: TrackingPlan;
  readonly profile: Profile;
  /** The pack's and the plan's endpoints: which endpoints a platform has. */
  readonly endpoints: readonly TrackingEndpoint[];
  /** From `chainReachability()` (plan.ts), for the same plan and surface. */
  readonly reachability: readonly Reachability[];
  readonly visits: readonly VisitRecord[];
  readonly steps: readonly JourneyStepKind[];
}

/** One link's outcome in one account, or over the journeys. `untested` says why nothing was decided. */
interface Outcome {
  readonly kind: "pass" | "fail" | "untested";
  readonly verdict: TrackingVerdict | null;
  readonly reason: Reason | null;
  /** On a failed detail: its name as the later event calls it, such as `items.search_term`. */
  readonly param: string | null;
  readonly stoppedAt?: StoppedStep;
  /** The step of the journey the outcome is about: the first event's step, or the link's own. */
  readonly step: number;
}

/** An event sent in the journey, with the step of the visit it was sent in. */
interface Sent {
  readonly event: TrackingEvent;
  readonly step: number;
}

/** A journey's judgement: an outcome for each link, and how many accounts were judged in it. */
interface JourneyResult {
  readonly scenario: string;
  readonly links: ReadonlyMap<string, Outcome>;
  readonly accounts: number;
}

// ---- values -------------------------------------------------------------------------------------------------------

/** A value a detail can hold: text or a number. A list, an object or an empty text is no value. */
function scalarOf(value: RawParamValue | undefined): ParamValue | undefined {
  if (value === undefined || typeof value === "object") return undefined;
  return value === "" ? undefined : value;
}

/** Equal as text after trimming, and as numbers when both read as plain numbers (`1` and `1.0`). */
export function sameValue(a: ParamValue, b: ParamValue): boolean {
  const x = String(a).trim();
  const y = String(b).trim();
  if (x === y) return true;
  return PLAIN_NUMBER.test(x) && PLAIN_NUMBER.test(y) && Number(x) === Number(y);
}

/** The products of the event, in memory. A chain on Meta reads `contents`, the others `items`. */
function productsOf(
  chain: PlannedChain,
  event: TrackingEvent,
): readonly Readonly<Record<string, ParamValue>>[] {
  const list = event.followed?.[chain.list];
  return Array.isArray(list) ? (list as readonly Readonly<Record<string, ParamValue>>[]) : [];
}

/** A product's value of the chain's followed field, or undefined for a journey chain (no field). */
function keyOfProduct(
  chain: PlannedChain,
  product: Readonly<Record<string, ParamValue>>,
): ParamValue | undefined {
  if (chain.follows.kind === "journey") return undefined;
  return scalarOf(product[chain.follows.field]);
}

/** The products of the event whose followed field equals the key; every product when there is no key. */
function productsMatching(
  chain: PlannedChain,
  event: TrackingEvent,
  key: ParamValue | undefined,
): readonly Readonly<Record<string, ParamValue>>[] {
  const products = productsOf(chain, event);
  if (key === undefined) return products;
  return products.filter((product) => {
    const value = keyOfProduct(chain, product);
    return value !== undefined && sameValue(value, key);
  });
}

/** The key of a product-following chain's first event: its one product's field. Undefined when it has not exactly one. */
function singleKey(chain: PlannedChain, event: TrackingEvent): ParamValue | undefined {
  const products = productsOf(chain, event);
  return products.length === 1 && products[0] !== undefined
    ? keyOfProduct(chain, products[0])
    : undefined;
}

/** The followed field of each product of the first event. A product without it cannot be followed. */
function productKeys(chain: PlannedChain, event: TrackingEvent): (ParamValue | undefined)[] {
  return productsOf(chain, event).map((product) => keyOfProduct(chain, product));
}

// ---- the first event ----------------------------------------------------------------------------------------------

/** Whether the event meets every `starts.where` expectation: a top-level name, or each product for a product field. */
function whereHolds(chain: PlannedChain, event: TrackingEvent): boolean {
  return chain.starts.where.every((item) => {
    if (!item.ref.product) {
      const value = scalarOf(event.followed?.[item.ref.name]);
      const record: Record<string, ParamValue> =
        value === undefined ? {} : { [item.ref.name]: value };
      return checkField(item.ref.name, item.expect, record).state === "ok";
    }
    const products = productsOf(chain, event);
    return (
      products.length > 0 &&
      products.every((product) => checkField(item.ref.name, item.expect, product).state === "ok")
    );
  });
}

/**
 * The first event that counts (contracts/tracking-plan.md "Which first event"), as an index in the account's list, or
 * null. A product: the last first event followed by a later event of `then[0]` holding its product (the search goes
 * backwards, so no other first event for that product is between them); else the last first event before the first `then[0]`; else the last one. The
 * journey and products: the last first event before the first later event of the chain, or the last one.
 */
function chooseFirst(
  chain: PlannedChain,
  sent: readonly Sent[],
  candidates: readonly number[],
): number | null {
  const [firstLater] = chain.then;
  if (chain.follows.kind === "product") {
    const keyAt = (index: number): ParamValue | undefined =>
      singleKey(chain, sentEvent(sent, index));
    for (let at = candidates.length - 1; at >= 0; at -= 1) {
      const index = candidates[at] ?? -1;
      const key = keyAt(index);
      if (key === undefined) continue;
      const later = sent.findIndex(
        (item, position) =>
          position > index &&
          item.event.name === firstLater &&
          productsMatching(chain, item.event, key).length > 0,
      );
      if (later < 0) continue;
      return index;
    }
    const thenFirst = sent.findIndex((item) => item.event.name === firstLater);
    const before = thenFirst < 0 ? candidates : candidates.filter((index) => index < thenFirst);
    return before.at(-1) ?? null;
  }
  const laterAt = sent.findIndex((item) => chain.then.includes(item.event.name));
  const before = laterAt < 0 ? candidates : candidates.filter((index) => index < laterAt);
  return before.at(-1) ?? null;
}

function sentEvent(sent: readonly Sent[], index: number): TrackingEvent {
  const item = sent[index];
  if (item === undefined) throw new Error(`no event at ${index}`);
  return item.event;
}

// ---- the details --------------------------------------------------------------------------------------------------

/** How one carried detail compares: the same, changed, or absent from the later event. */
type Comparison = "same" | "changed" | "missing";

function compareValues(from: ParamValue | undefined, to: ParamValue | undefined): Comparison {
  if (to === undefined || from === undefined) return "missing";
  return sameValue(from, to) ? "same" : "changed";
}

/** The first event's value of a detail that is not a product's: its own name, from the followed record. */
function ownValue(event: TrackingEvent, name: string): ParamValue | undefined {
  return scalarOf(event.followed?.[name]);
}

/** A detail against the values that can hold it: the same when one is equal, missing when none is there. */
function compareAny(
  from: ParamValue | undefined,
  held: readonly (ParamValue | undefined)[],
): Comparison {
  const present = held.filter((value): value is ParamValue => value !== undefined);
  if (present.length === 0) return "missing";
  return present.some((value) => compareValues(from, value) === "same") ? "same" : "changed";
}

/**
 * One carried detail compared between the first event and a later one. The followed product can be on several lines of a
 * cart (two sizes, or one added earlier from elsewhere), so any line that holds the detail is enough. For a products chain
 * the caller gives each product's key in turn.
 */
function compareDetail(
  chain: PlannedChain,
  first: TrackingEvent,
  later: TrackingEvent,
  carry: PlannedChain["carries"][number],
  key: ParamValue | undefined,
): Comparison {
  const { from, to } = carry;
  const fromValue = from.product
    ? scalarOf(
        productsMatching(chain, first, key).find(
          (product) => scalarOf(product[from.name]) !== undefined,
        )?.[from.name],
      )
    : ownValue(first, from.name);
  const held = to.product
    ? productsMatching(chain, later, key).map((product) => scalarOf(product[to.name]))
    : [ownValue(later, to.name)];
  return compareAny(fromValue, held);
}

/**
 * Every carried detail in the plan's order. The first that is missing or changed decides the link; a products chain
 * compares each of the first event's products with the later event's product of the same key.
 */
function firstFailingDetail(
  chain: PlannedChain,
  first: TrackingEvent,
  later: TrackingEvent,
): { readonly verdict: "chain_missing" | "chain_changed"; readonly param: string } | null {
  for (const carry of chain.carries) {
    // A products chain asks each product for a detail of a product; a detail of the event itself is asked once.
    const keys: readonly (ParamValue | undefined)[] =
      chain.follows.kind === "products" && carry.to.product
        ? productKeys(chain, first)
        : [singleKey(chain, first)];
    for (const key of keys) {
      const comparison = compareDetail(chain, first, later, carry, key);
      if (comparison === "same") continue;
      const verdict = comparison === "missing" ? "chain_missing" : "chain_changed";
      const param = carry.to.product ? `${chain.list}.${carry.to.name}` : carry.to.name;
      return { verdict, param };
    }
  }
  return null;
}

/**
 * Whether the first event holds every carried detail, on each of its products for a detail of a product. A chain needs
 * that before it can be tested: without it the later event would be blamed for what was never there.
 */
function carriesAll(chain: PlannedChain, first: TrackingEvent): boolean {
  return chain.carries.every((carry) => {
    if (!carry.from.product) return ownValue(first, carry.from.name) !== undefined;
    return productsOf(chain, first).every(
      (product) => scalarOf(product[carry.from.name]) !== undefined,
    );
  });
}

// ---- one account, one journey -------------------------------------------------------------------------------------

/** Groups the events by the account that received them; an event with none is one nameless account. */
function accountsOf(sent: readonly Sent[]): Sent[][] {
  const groups = new Map<string | undefined, Sent[]>();
  for (const item of sent) {
    const group = groups.get(item.event.account) ?? [];
    group.push(item);
    groups.set(item.event.account, group);
  }
  return [...groups.values()];
}

/** The plan event's platform, as the chain compares it: its own, or its endpoint's. */
function platformOfPlanned(
  event: PlannedEvent,
  endpoints: readonly TrackingEndpoint[],
): string | null {
  return (
    event.platform ?? endpoints.find((endpoint) => endpoint.id === event.endpoint)?.platform ?? null
  );
}

/**
 * Whether a plan event's `on` was done in the journey after the given step. `tried` takes a step that was not done too:
 * a journey that stopped at the first event's step is still one the chain belongs to.
 */
function onHappensAfter(
  input: ChainJudgeInput,
  on: PlannedEvent["on"],
  journey: string,
  afterStep: number,
  tried = false,
): boolean {
  return input.visits.some((visit) => {
    if (visit.scenario !== journey || visit.step <= afterStep) return false;
    const step = input.steps.find((item) => item.scenario === journey && item.index === visit.step);
    // The visit opens before its step runs, so a step that was not done has one too (judge.ts).
    if (step?.stoppedAt !== undefined && !tried) return false;
    const pageOk = !("page" in on) || visit.page === on.page;
    const stepOk = on.step === undefined || step?.kind === on.step;
    return pageOk && stepOk;
  });
}

/** The step of the journey that stopped it, if any. */
function stoppedOf(input: ChainJudgeInput, journey: string): StoppedStep | undefined {
  return input.steps.find((step) => step.scenario === journey && step.stoppedAt !== undefined)
    ?.stoppedAt;
}

/** The outcome of one link in one account, with the first event's account already chosen. */
function linkOutcome(
  chain: PlannedChain,
  input: ChainJudgeInput,
  journey: string,
  sent: readonly Sent[],
  firstAt: number,
  thenAt: number,
  endpointIds: readonly string[],
): Outcome {
  const first = sent[firstAt] as Sent;
  const name = chain.then[thenAt] as string;
  const later = sent.filter((item, index) => index > firstAt && item.event.name === name);
  const untested = (reason: Reason, extra: Partial<Outcome> = {}): Outcome => ({
    kind: "untested",
    verdict: null,
    reason,
    param: null,
    step: first.step,
    ...extra,
  });
  const failed = (verdict: TrackingVerdict, param: string | null, step: number): Outcome => ({
    kind: "fail",
    verdict,
    reason: null,
    param,
    step,
  });

  // 1. Nothing sent after the first event.
  if (later.length === 0) {
    // Only what came from the first event on: an earlier page that could not be read says nothing about this link.
    const visits = input.visits.filter(
      (visit) => visit.scenario === journey && visit.step >= first.step,
    );
    const block = absenceBlock(visits, endpointIds);
    if (block !== null) return untested(block);
    const planned = input.plan.events.some(
      (event) =>
        event.name === name &&
        platformOfPlanned(event, input.endpoints) === chain.platform &&
        onHappensAfter(input, event.on, journey, first.step),
    );
    const laterSent = chain.then
      .slice(thenAt + 1)
      .some((other) => sent.some((item, index) => index > firstAt && item.event.name === other));
    // The event's own step was done, or a later event came: it should have been sent, wherever the journey stopped after.
    if (planned || laterSent) return failed("fail_not_sent", null, first.step);
    const stoppedAt = stoppedOf(input, journey);
    if (stoppedAt !== undefined) return untested("step_not_reached", { stoppedAt });
    const named = chain.journeys?.includes(journey) === true;
    return named ? failed("fail_not_sent", null, first.step) : untested("no_occurrence");
  }

  // 2. Sent, but none holds the product the chain follows.
  const holder = later.find((item) => {
    if (chain.follows.kind === "journey") return true;
    if (chain.follows.kind === "product") {
      const key = singleKey(chain, first.event);
      return key !== undefined && productsMatching(chain, item.event, key).length > 0;
    }
    return productKeys(chain, first.event).every(
      (key) => productsMatching(chain, item.event, key).length > 0,
    );
  });
  if (holder === undefined) return failed("chain_missing_product", null, first.step);

  // 3. Once: sent more than once to the account, or once for the same order number.
  if (chain.once.includes(name)) {
    const counts = new Map<string, number>();
    for (const item of later) {
      const id = String(item.event.followed?.transaction_id ?? "");
      counts.set(id, (counts.get(id) ?? 0) + 1);
    }
    if ([...counts.values()].some((count) => count > 1)) {
      return failed("fail_times", null, first.step);
    }
  }

  // 4. The details, against the first event that holds the product.
  const detail = firstFailingDetail(chain, first.event, holder.event);
  if (detail !== null) return failed(detail.verdict, detail.param, first.step);
  return { kind: "pass", verdict: "pass", reason: null, param: null, step: first.step };
}

/**
 * One account of a journey: the first event that counts, then every link judged alone. Null when the account has no
 * first event that can be tested (its first event was not seen, held no product, or lacked a carried detail).
 */
function judgeAccount(
  chain: PlannedChain,
  input: ChainJudgeInput,
  journey: string,
  sent: readonly Sent[],
  endpointIds: readonly string[],
): ReadonlyMap<string, Outcome> | null {
  const candidates = sent
    .map((item, index) => ({ item, index }))
    .filter(({ item }) => item.event.name === chain.starts.event && whereHolds(chain, item.event))
    .map(({ index }) => index);
  const firstAt = chooseFirst(chain, sent, candidates);
  if (firstAt === null) return null;
  const first = sent[firstAt]?.event;
  if (first === undefined) return null;
  if (chain.follows.kind === "product" && singleKey(chain, first) === undefined) return null;
  if (chain.follows.kind === "products") {
    const keys = productKeys(chain, first);
    if (keys.length === 0 || keys.includes(undefined)) return null;
  }
  if (!carriesAll(chain, first)) return null;
  const links = new Map<string, Outcome>();
  chain.then.forEach((name, thenAt) => {
    links.set(name, linkOutcome(chain, input, journey, sent, firstAt, thenAt, endpointIds));
  });
  return links;
}

/**
 * One journey judged: every account with a first event, each on its own, and the worst outcome of each link decides it.
 * Without any account that could start, every link is not tested, and `step_not_reached` when the journey stopped
 * before the step its planned first event names.
 */
function judgeJourney(
  chain: PlannedChain,
  input: ChainJudgeInput,
  journey: string,
  endpointIds: readonly string[],
): JourneyResult {
  const sent: Sent[] = input.visits
    .filter((visit) => visit.scenario === journey)
    .flatMap((visit) =>
      visit.tracking
        .filter((event) =>
          chain.endpoint !== null
            ? event.endpoint === chain.endpoint
            : event.platform === chain.platform,
        )
        .map((event) => ({ event, step: visit.step })),
    )
    .sort((a, b) => a.event.atMs - b.event.atMs);
  const accounts = accountsOf(sent);
  const judged: ReadonlyMap<string, Outcome>[] = [];
  for (const account of accounts) {
    const links = judgeAccount(chain, input, journey, account, endpointIds);
    if (links !== null) judged.push(links);
  }
  if (judged.length === 0) {
    const stoppedAt = stoppedOf(input, journey);
    const planned = input.plan.events.find(
      (event) =>
        event.name === chain.starts.event &&
        platformOfPlanned(event, input.endpoints) === chain.platform,
    );
    const onStop =
      stoppedAt !== undefined &&
      planned !== undefined &&
      input.steps.some(
        (step) =>
          step.scenario === journey &&
          step.stoppedAt !== undefined &&
          (planned.on.step === undefined || step.kind === planned.on.step) &&
          ("page" in planned.on ? step.page === planned.on.page : true),
      );
    const reason: Reason = onStop ? "step_not_reached" : "chain_not_started";
    const links = new Map<string, Outcome>(
      chain.then.map((name) => [
        name,
        {
          kind: "untested",
          verdict: null,
          reason,
          param: null,
          step: -1,
          ...(onStop ? { stoppedAt } : {}),
        },
      ]),
    );
    return { scenario: journey, links, accounts: 0 };
  }
  const links = new Map<string, Outcome>();
  for (const name of chain.then) {
    const outcomes = judged.map((account) => account.get(name) as Outcome);
    links.set(name, worst(outcomes));
  }
  return { scenario: journey, links, accounts: judged.length };
}

/** The worst of the outcomes: a failure first, then a could-not-test, then a pass. */
function worst(outcomes: readonly Outcome[]): Outcome {
  return (
    outcomes.find((item) => item.kind === "fail") ??
    outcomes.find((item) => item.kind === "untested") ??
    (outcomes[0] as Outcome)
  );
}

// ---- journeys, results -------------------------------------------------------------------------------------------

/** Every journey the run has, in the order they first appear in its visits and steps. */
function journeyNames(input: ChainJudgeInput): string[] {
  const names: string[] = [];
  for (const scenario of [
    ...input.visits.map((visit) => visit.scenario),
    ...input.steps.map((step) => step.scenario),
  ]) {
    if (!names.includes(scenario)) names.push(scenario);
  }
  return names;
}

/**
 * The journeys a chain is judged in: its own `journeys`, else every journey where its first event was seen, or where the
 * plan has an event of that name and platform that happens.
 */
function journeysOf(
  chain: PlannedChain,
  input: ChainJudgeInput,
  journeyList: readonly string[],
): string[] {
  if (chain.journeys !== null) return [...chain.journeys];
  return journeyList.filter((journey) => {
    const planned = input.plan.events.some(
      (event) =>
        event.name === chain.starts.event &&
        platformOfPlanned(event, input.endpoints) === chain.platform &&
        onHappensAfter(input, event.on, journey, -1, true),
    );
    const seen = input.visits.some(
      (visit) =>
        visit.scenario === journey &&
        visit.tracking.some(
          (event) => event.name === chain.starts.event && event.platform === chain.platform,
        ),
    );
    return planned || seen;
  });
}

/** The endpoints a chain's events are read from: its own endpoint, or every endpoint of its platform. */
function endpointIdsOf(chain: PlannedChain, endpoints: readonly TrackingEndpoint[]): string[] {
  if (chain.endpoint !== null) return [chain.endpoint];
  return endpoints
    .filter((endpoint) => endpoint.platform === chain.platform)
    .map((endpoint) => endpoint.id);
}

/** The result's title: the chain's own, else the platform and the event's name. */
function titleOf(chain: PlannedChain, name: string): RuleResult["title"] {
  if (chain.title !== null) return chain.title;
  const text = `${chain.platform ?? chain.endpoint ?? ""} ${name}`;
  return { ar: text, en: text };
}

/**
 * Judges every chain of the plan, one result for each link (`tracking.<chain>.<event>`), in the plan's order. A link is
 * `fail` when a judged journey failed it, `pass` when one passed, else could not be tested for the first journey's reason.
 */
export function judgeChains(input: ChainJudgeInput): RuleResult[] {
  const reach = new Map(input.reachability.map((item) => [item.id, item]));
  const journeyList = journeyNames(input);
  const results: RuleResult[] = [];
  for (const chain of input.plan.chains) {
    const endpointIds = endpointIdsOf(chain, input.endpoints);
    const judgedJourneys = journeysOf(chain, input, journeyList).map((journey) =>
      judgeJourney(chain, input, journey, endpointIds),
    );
    for (const name of chain.then) {
      const ruleId = `tracking.${chain.id}.${name}`;
      const platform = chain.platform ?? chain.endpoint ?? "";
      const verdicts = judgedJourneys.map((journey) => ({
        journey,
        outcome: journey.links.get(name) as Outcome,
      }));
      const failed = verdicts.find((item) => item.outcome.kind === "fail");
      const passed = verdicts.find((item) => item.outcome.kind === "pass");
      const counts = {
        judged: verdicts.filter((item) => item.outcome.kind !== "untested").length,
        passed: verdicts.filter((item) => item.outcome.kind === "pass").length,
      };
      const finish = (
        status: RuleResult["status"],
        reason: Reason | null,
        tracking: TrackingDetail,
        scenario: string | null,
      ): void => {
        results.push({
          ruleId,
          title: titleOf(chain, name),
          severity: chain.severity,
          status,
          reason,
          measured: null,
          expected: null,
          elements: [],
          scenario,
          legal: false,
          source: null,
          tracking,
        });
      };
      const none = { judged: 0, passed: 0 };
      const detail = (
        verdict: TrackingVerdict | null,
        param: string | null,
        counts: { judged: number; passed: number },
        decidedBy: { scenario: string; step: number } | null,
        accounts: number,
        stoppedAt?: StoppedStep,
      ): TrackingDetail => ({
        platform,
        name,
        verdict,
        param,
        occurrences: counts,
        decidedBy,
        chain: chain.id,
        ...(accounts > 1 ? { accounts } : {}),
        ...(stoppedAt === undefined ? {} : { stoppedAt }),
      });

      if (!inScope(ruleId, input.profile)) {
        finish("not_applicable", "out_of_scope", detail(null, null, none, null, 0), null);
        continue;
      }
      if (!appliesToPlatform(chain.appliesTo, input.profile)) {
        finish("not_applicable", "not_on_platform", detail(null, null, none, null, 0), null);
        continue;
      }
      if (!appliesTo(chain.appliesTo, input.profile)) {
        finish("not_applicable", "not_in_profile", detail(null, null, none, null, 0), null);
        continue;
      }
      const reachable = reach.get(ruleId);
      if (reachable?.state === "out_of_reach") {
        finish("could_not_test", reachable.reason, detail(null, null, none, null, 0), null);
        continue;
      }
      if (failed !== undefined) {
        const outcome = failed.outcome;
        finish(
          "fail",
          null,
          detail(
            outcome.verdict,
            outcome.param,
            counts,
            { scenario: failed.journey.scenario, step: outcome.step },
            failed.journey.accounts,
          ),
          failed.journey.scenario,
        );
        continue;
      }
      if (passed !== undefined) {
        const outcome = passed.outcome;
        finish(
          "pass",
          null,
          detail(
            "pass",
            null,
            counts,
            { scenario: passed.journey.scenario, step: outcome.step },
            passed.journey.accounts,
          ),
          passed.journey.scenario,
        );
        continue;
      }
      const first = verdicts[0];
      const outcome = first?.outcome ?? null;
      const reason: Reason = outcome?.reason ?? "no_occurrence";
      finish(
        "could_not_test",
        reason,
        detail(null, null, counts, null, 0, outcome?.stoppedAt),
        first?.journey.scenario ?? null,
      );
    }
  }
  return results;
}

/**
 * The names of a platform's event that a chain needs kept in memory (`followed`): the first event's and the later events'
 * details, the followed field's product list, what `starts.where` reads, and `transaction_id` for an event in `once`. A name
 * that only a chain needs is still counted among the event's other names in what is written (the recorder).
 */
export function followedNames(plan: TrackingPlan, platform: string, name: string): string[] {
  const names = new Set<string>();
  for (const chain of plan.chains) {
    if (chain.platform !== platform) continue;
    const add = (ref: ChainRef): void => {
      names.add(ref.product ? chain.list : ref.name);
    };
    if (chain.starts.event === name) {
      for (const item of chain.starts.where) add(item.ref);
      for (const carry of chain.carries) add(carry.from);
      if (chain.follows.kind !== "journey") names.add(chain.list);
    }
    if (chain.then.includes(name)) {
      for (const carry of chain.carries) add(carry.to);
      if (chain.follows.kind !== "journey") names.add(chain.list);
      if (chain.once.includes(name)) names.add("transaction_id");
    }
  }
  return [...names].sort();
}
