import { randomUUID } from "node:crypto";
import { personaLaunchArgs } from "../browser/persona.js";
import { createBrowserSession } from "../browser/session.js";
import type { SandboxOrders } from "../config/orders.js";
import type { CoverRecord, EntryRecord } from "../entry/act.js";
import type { GatewayFile } from "../pack/schema.js";
import { PRODUCT_NAME } from "../product.js";
import type { Blocking } from "../run/evaluate.js";
import type { OpenedSurface, OrderDoor } from "../run/run.js";
import { runScenario, type ScenarioOutcome } from "../run/runner.js";
import { orderParts, type Scenario } from "../run/scenario.js";
import type {
  Observation,
  OrderEventFields,
  OrderFieldsDiff,
  Reason,
  ReportOrder,
  RuleResult,
  StepRecord,
} from "../run/types.js";
import { createSiteScope, type SiteScope } from "../safety/scope.js";
import { RunError } from "../scan/errors.js";
import { eventsDuringStep } from "../signals/recorder.js";
import type { TrackingEvent } from "../signals/types.js";
import { WebSurface } from "../surface/web.js";
import { judgeWatched, type OrderOutcome, watchedNames } from "../watch/judge.js";
import { markPlaced, markUnknown, type OrderChange, settleById, writeWritten } from "./list.js";
import { isLiveUrl, liveHostsOf, liveLaunchArgs, withoutLive } from "./live-host.js";
import { type Placed, placeOrder } from "./place.js";
import { type GatewayWatch, type MarkProof, proofText, proveMark, watchGateways } from "./proof.js";
import { readLines } from "./read.js";
import { type AccountValues, signIn, signInText } from "./sign-in.js";
import { toPayment, toPaymentText } from "./to-payment.js";

// Spec 010 (FR-074 to FR-081, FR-085): the door of an order test on a sandbox. It opens the store in a browser that keeps
// its network at the payment step, refuses the live store's host by a route, walks the journey before the sign-in, proves
// the sandbox's mark on the first page, signs in, walks the rest, and places the order through place.ts. Each order is
// written down before its press and marked in the list after its answer. Nothing here keeps a value: the report holds
// states, codes and totals only.

const DEFAULT_ANSWER_MS = 30_000;
/** What the order's own event needs after the answer's wait: no order begins without this much time left (time_cap). */
const EVENT_MS = 20_000;

/** The door's options, as the command line gives them for a sandbox test. */
export interface SandboxDoorOptions {
  readonly sandbox: SandboxOrders;
  /** The live store's address when the profile has one: its host is refused by a route, never opened (FR-075). */
  readonly liveAddress: string | null;
  readonly gateways: readonly GatewayFile[];
  /** The test account's values, read from the environment by the caller; null when none is set. */
  readonly account: AccountValues | null;
  readonly currency: string;
  /** The folder of the orders list on this machine (orders/list.ts). */
  readonly listDir: string;
  readonly now?: () => Date;
  /** Seconds to wait after an answer, so that the order's event can arrive. */
  readonly waitSeconds: number;
  /** How long the store has to answer after the press (default 30000 ms). */
  readonly answerMs?: number;
}

/** What the door keeps of a surface it opened: its session, its web surface and the gateway watch it started. */
interface Held {
  readonly session: Awaited<ReturnType<typeof createBrowserSession>>;
  readonly surface: WebSurface;
  readonly gateways: GatewayWatch;
}

/** The walk stopped before the order: the journey's own step that failed or was refused says why. */
const WALK_STOPPED = "The journey stopped before the order.";

/** The judgement of one walked journey: the step of its order, and what the order came to. */
interface Walked {
  readonly orderStep: number;
  readonly outcome: OrderOutcome;
}

/** Ranks a result for the one that stands for its event: a fail first, then not confirmed, then a pass, then the rest. */
function rankOf(result: RuleResult): number {
  if (result.status === "fail") return 0;
  if (result.status === "could_not_test" && result.reason === "order_not_confirmed") return 1;
  if (result.status === "pass") return 2;
  return 3;
}

/** One result for each id: the one that ranks first, with the occurrences of all of them added up (FR-085). */
function oneResultPerId(results: readonly RuleResult[]): RuleResult[] {
  const groups = new Map<string, RuleResult[]>();
  for (const result of results) {
    groups.set(result.ruleId, [...(groups.get(result.ruleId) ?? []), result]);
  }
  return [...groups.values()].flatMap((group) => {
    const [pick] = [...group].sort((a, b) => rankOf(a) - rankOf(b));
    if (pick === undefined || pick.tracking === undefined) return pick === undefined ? [] : [pick];
    const occurrences = group.reduce(
      (sum, result) => ({
        judged: sum.judged + (result.tracking?.occurrences.judged ?? 0),
        passed: sum.passed + (result.tracking?.occurrences.passed ?? 0),
      }),
      { judged: 0, passed: 0 },
    );
    return [{ ...pick, tracking: { ...pick.tracking, occurrences } }];
  });
}

/** A sign-in that stopped: a wall for a second site, a code or a CAPTCHA; a failure for every other reason. */
function signInStop(why: string): { readonly outcome: "wall" | "failed"; readonly reason: Reason } {
  if (why === "other_site" || why === "captcha" || why === "one_time_code") {
    return { outcome: "wall", reason: "blocked_by_wall" };
  }
  return { outcome: "failed", reason: "step_failed" };
}

/** The parameter names of each planned event, by its platform and name, sorted; a name and never a value (the recorder keeps names only). */
function fieldsOfEvents(
  events: readonly TrackingEvent[],
  planned: ReadonlySet<string>,
): OrderEventFields[] {
  const byName = new Map<string, Set<string>>();
  for (const event of events) {
    if (!planned.has(event.name)) continue;
    // Two platforms may use one name (AddPaymentInfo), and each has fields of its own.
    const key = `${event.platform} ${event.name}`;
    const names = byName.get(key) ?? new Set<string>();
    for (const name of [...Object.keys(event.params), ...event.identifying, ...event.otherNames]) {
      names.add(name);
    }
    byName.set(key, names);
  }
  return [...byName].map(([event, names]) => ({ event, names: [...names].sort() }));
}

/**
 * The journeys that differ only in the payment method, with the same steps in the same order but for `place_order`, and
 * neither expects a declined card (FR-085). Only the placed orders count; the fields that differ are named, never valued.
 */
export function differingFields(
  journeys: readonly Scenario[],
  orders: readonly ReportOrder[],
  walked: ReadonlyMap<string, { readonly orderStep: number }>,
): OrderFieldsDiff[] {
  const placed = orders.filter((order) => order.state === "placed" && order.fields !== undefined);
  const keyed = placed.flatMap((order) => {
    const journey = journeys.find((candidate) => candidate.id === order.journey);
    const step = walked.get(order.journey)?.orderStep;
    if (journey === undefined || step === undefined) return [];
    if (journey.steps.some((item) => item.expect === "declined")) return [];
    const key = JSON.stringify(
      journey.steps.map((item, index) =>
        index === step
          ? [item.verb, item.page, item.variant, item.place ?? null, item.option ?? null]
          : [
              item.verb,
              item.target,
              item.page,
              item.variant,
              item.place ?? null,
              item.option ?? null,
            ],
      ),
    );
    return [{ key, method: order.method, fields: order.fields ?? [] }];
  });
  const diffs: OrderFieldsDiff[] = [];
  for (const [i, first] of keyed.entries()) {
    for (const second of keyed.slice(i + 1)) {
      if (first.key !== second.key || first.method === second.method) continue;
      diffs.push(...compareFields(first.method, first.fields, second.method, second.fields));
    }
  }
  return diffs;
}

/** The names each event has with one method and lacks with the other, one entry per event where they differ. */
function compareFields(
  firstMethod: string,
  first: readonly OrderEventFields[],
  secondMethod: string,
  second: readonly OrderEventFields[],
): OrderFieldsDiff[] {
  const events = [...new Set([...first, ...second].map((item) => item.event))].sort();
  return events.flatMap((event) => {
    const a = new Set(first.find((item) => item.event === event)?.names ?? []);
    const b = new Set(second.find((item) => item.event === event)?.names ?? []);
    const onlyFirst = [...a].filter((name) => !b.has(name)).sort();
    const onlySecond = [...b].filter((name) => !a.has(name)).sort();
    if (onlyFirst.length === 0 && onlySecond.length === 0) return [];
    return [{ event, methods: [firstMethod, secondMethod], onlyFirst, onlySecond }];
  });
}

/** The order test door for a sandbox store (spec 010, FR-074 to FR-081, FR-085). */
export function sandboxDoor(options: SandboxDoorOptions): OrderDoor {
  const answerMs = options.answerMs ?? DEFAULT_ANSWER_MS;
  const now = options.now ?? (() => new Date());
  const liveHosts = liveHostsOf(options.liveAddress);
  const sandboxHost = new URL(options.sandbox.address).hostname.toLowerCase();
  const sandboxHostPort = new URL(options.sandbox.address).host;
  /** The sign-in's scope: the store itself, with neither the checkout's extra site nor the live store (FR-075). */
  const signInScope = (): SiteScope =>
    withoutLive(createSiteScope(new URL(options.sandbox.address).origin), liveHosts);
  const held = new WeakMap<OpenedSurface, Held>();
  const walked = new Map<string, Walked>();
  const listed: ReportOrder[] = [];
  let fieldDiffs: OrderFieldsDiff[] = [];

  return {
    scope(storeUrl) {
      if (storeUrl.host !== sandboxHostPort) {
        throw new RunError(
          "invalid_options",
          "The store's address is not orders.sandbox.address: an order test runs on the sandbox only.",
        );
      }
      return withoutLive(
        createSiteScope(storeUrl.origin, options.sandbox.checkout_site),
        liveHosts,
      );
    },

    async open(openOptions) {
      const session = await createBrowserSession({
        scope: openOptions.scope,
        startUrl: openOptions.startUrl,
        productName: PRODUCT_NAME,
        productVersion: openOptions.version,
        sandbox: openOptions.sandbox,
        headed: openOptions.headed,
        settleMs: openOptions.settleMs,
        // The live store's hosts do not resolve in this browser, so nothing in it reaches them (FR-075); the persona's
        // arguments are kept beside them.
        launchArgs: [
          ...liveLaunchArgs(liveHosts),
          ...(personaLaunchArgs(openOptions.persona) ?? []),
        ],
        persona: openOptions.persona,
        ...(openOptions.signals === undefined ? {} : { signals: openOptions.signals }),
        atPayment: "keep",
      });
      // Before the first page: no request to the live store's host leaves the browser, a second guard (FR-075).
      if (liveHosts.size > 0) {
        await session.page.context().route(
          (url) => isLiveUrl(liveHosts, url),
          (route) => route.abort(),
        );
      }
      const surface = new WebSurface(session);
      const gateways = watchGateways(session.page, {
        gateways: options.gateways,
        storeAddress: options.sandbox.address,
      });
      const opened: OpenedSurface = {
        surface,
        persona: session.persona,
        blockedNavigations: () => surface.blockedNavigations,
        prompts: () => surface.prompts,
        close: async () => {
          gateways.stop();
          await surface.close();
        },
      };
      held.set(opened, { session, surface, gateways });
      return opened;
    },

    async walk({ scenario, opened, runner }) {
      const parts = orderParts(scenario);
      if (typeof parts === "string") throw new RunError("invalid_options", parts);
      const kept = held.get(opened);
      if (kept === undefined) {
        throw new RunError("invalid_options", "An order test walks only the surfaces it opened");
      }
      const { session, surface } = kept;
      const { place } = parts;
      const steps: StepRecord[] = [];
      const observations = new Map<string, Map<string, Observation>>();
      const leftApp: ScenarioOutcome["leftApp"][number][] = [];
      const entry: EntryRecord[] = [];
      const covers: CoverRecord[] = [];
      let blocking: Blocking | null = null;
      const absorb = (part: ScenarioOutcome): void => {
        steps.push(...part.steps);
        for (const [page, seen] of part.observations) {
          const merged = observations.get(page) ?? new Map<string, Observation>();
          for (const [id, observation] of seen) if (!merged.has(id)) merged.set(id, observation);
          observations.set(page, merged);
        }
        leftApp.push(...part.leftApp);
        entry.push(...part.entry);
        covers.push(...part.covers);
        blocking ??= part.blocking;
      };
      const record = (
        index: number,
        verb: string,
        outcome: StepRecord["outcome"],
        reason: Reason | null,
      ): void => {
        steps.push({ scenario: scenario.id, index, verb, outcome, element: null, reason });
      };
      /** Every journey step with no record is skipped, as the runner writes the steps after a stop. Sorted by index. */
      const finish = (): ScenarioOutcome => {
        const recorded = new Set(steps.map((step) => step.index));
        scenario.steps.forEach((step, index) => {
          if (!recorded.has(index)) record(index, step.verb, "skipped", null);
        });
        steps.sort((a, b) => a.index - b.index);
        walked.set(
          scenario.id,
          walked.get(scenario.id) ?? { orderStep: place.index, outcome: "not_known" },
        );
        return { steps, observations, blocking, leftApp, entry, covers };
      };
      const listedAs = (order: Omit<ReportOrder, "journey" | "where" | "by" | "method">): void => {
        listed.push({
          journey: scenario.id,
          where: "sandbox",
          by: "meyar",
          method: place.method,
          ...order,
        });
      };
      /** A walk that ends before the order: nothing is pressed, and the journey's order is `not_placed`. */
      const stopBeforeOrder = (why: string, message: string): ScenarioOutcome => {
        listedAs({ total: null, orderNumber: null, state: "not_placed", why, message });
        return finish();
      };

      // Refused before any page: a sign-in with no account, and a method the sandbox does not name.
      if (parts.signIn !== null && options.account === null) {
        blocking = { kind: "not_supplied" };
        record(parts.signIn, "sign_in", "refused", "not_supplied");
        return stopBeforeOrder("no_account", "The test account is not set in the environment.");
      }
      if (!options.sandbox.methods.includes(place.method)) {
        blocking = { kind: "safety" };
        record(place.index, "place_order", "refused", "blocked_by_safety");
        return stopBeforeOrder("method_not_allowed", "The method is not one the sandbox names.");
      }

      // The mark is proven once, after the first step that is done, and the answer is kept: a store without it stops
      // there, before anything is typed (FR-075, O-S2). Every later step asks the same answer (runner.proceed).
      const proof: { mark: MarkProof | null } = { mark: null };
      const proceed = async (): Promise<boolean> => {
        if (proof.mark === null)
          proof.mark = await proveMark(session.page, options.sandbox.address);
        return proof.mark.ok;
      };
      // The journey before the sign-in.
      absorb(
        await runScenario({
          ...runner,
          surface,
          scenario: parts.before,
          proceed,
          // The sign-in types into the login page the journey's last step reaches (spec 010, orders).
          loginEnds: parts.signIn !== null,
        }),
      );
      const mark = proof.mark;
      if (mark === null) return stopBeforeOrder("walk_stopped", WALK_STOPPED);
      if (!mark.ok) {
        blocking ??= { kind: "safety" };
        record(place.index, "place_order", "refused", "blocked_by_safety");
        return stopBeforeOrder("sandbox_not_proven", proofText(mark.why, null));
      }
      if (blocking !== null) return stopBeforeOrder("walk_stopped", WALK_STOPPED);

      // The sign-in, when the journey names one: the test account, on the store's own sign-in page.
      if (parts.signIn !== null && options.account !== null) {
        surface.signals?.openVisit({ scenario: scenario.id, step: parts.signIn, page: null });
        const result = await signIn(session.page, {
          scope: signInScope(),
          account: options.account,
        });
        if (!result.ok) {
          const stop = signInStop(result.why);
          blocking = { kind: stop.outcome === "wall" ? "wall" : "failed" };
          record(parts.signIn, "sign_in", stop.outcome === "wall" ? "wall" : "failed", stop.reason);
          return stopBeforeOrder(result.why, signInText(result.why));
        }
        record(parts.signIn, "sign_in", "done", null);
      }

      // The journey between the sign-in and the order, with the journey's own step indexes.
      if (parts.after.steps.length > 0) {
        absorb(
          await runScenario({
            ...runner,
            surface,
            scenario: parts.after,
            stepOffset: parts.afterOffset,
            proceed,
          }),
        );
        if (blocking !== null) return stopBeforeOrder("walk_stopped", WALK_STOPPED);
      }

      // The order is not begun when the time left cannot hold its answer and its event.
      if (runner.deadline - Date.now() < answerMs + EVENT_MS) {
        blocking = { kind: "time_cap" };
        record(place.index, "place_order", "time_cap", "time_cap");
        return stopBeforeOrder("time_cap", "The time left is too short for an order.");
      }
      surface.signals?.openVisit({ scenario: scenario.id, step: place.index, page: null });
      const checkoutLines = await readLines(session.page);
      const payment = await toPayment(session, surface, {});
      if (!payment.ok) {
        // A form that is not complete, or a control that is missing: the step failed, nothing was pressed.
        blocking = { kind: "failed" };
        record(place.index, "place_order", "failed", "step_failed");
        return stopBeforeOrder(payment.why, toPaymentText(payment.why));
      }

      // The order's id is written down by the press's own call, so the list can find it after the answer.
      const written: { id: string | null } = { id: null };
      const placed: Placed = await placeOrder({
        session,
        method: place.method,
        ...(place.expect === undefined ? {} : { expect: place.expect }),
        gateways: kept.gateways,
        gatewayList: options.gateways,
        prove: async () => {
          const mark = await proveMark(session.page, options.sandbox.address);
          return mark.ok ? { ok: true } : { ok: false, message: proofText(mark.why, null) };
        },
        user: options.account?.user ?? null,
        checkoutLines,
        writeDown: (facts) => {
          const id = randomUUID();
          written.id = id;
          return writeWritten(options.listDir, {
            id,
            host: sandboxHost,
            day: now().toISOString().slice(0, 10),
            journey: scenario.id,
            method: facts.method,
            total: facts.halalas,
            currency: options.currency,
          });
        },
        timeoutMs: answerMs,
      });

      // The list's refusal does not hide the order: its message is added to the order's.
      const listing = (change: OrderChange | null, message: string | null): string | null => {
        if (change === null || change.ok) return message;
        return message === null ? change.message : `${message} ${change.message}`;
      };
      const listId = written.id;
      if (placed.state === "placed") {
        const change =
          listId === null ? null : markPlaced(options.listDir, listId, placed.orderNumber);
        record(place.index, "place_order", "done", null);
        listedAs({
          total: placed.halalas,
          orderNumber: placed.orderNumber,
          state: "placed",
          why: null,
          message: listing(change, null),
        });
        walked.set(scenario.id, { orderStep: place.index, outcome: "confirmed" });
      } else if (placed.state === "declined") {
        const change = listId === null ? null : settleById(options.listDir, listId);
        if (place.expect === "declined") record(place.index, "place_order", "done", null);
        else {
          blocking = { kind: "failed" };
          record(place.index, "place_order", "failed", "step_failed");
        }
        listedAs({
          total: placed.halalas,
          orderNumber: null,
          state: "declined",
          why: null,
          message: listing(change, null),
          ...(place.expect === "declined" ? { expected: "declined" as const } : {}),
        });
        walked.set(scenario.id, { orderStep: place.index, outcome: "declined" });
      } else if (placed.state === "unknown") {
        const change = listId === null ? null : markUnknown(options.listDir, listId);
        blocking = { kind: "failed" };
        record(place.index, "place_order", "failed", "step_failed");
        listedAs({
          total: placed.halalas,
          orderNumber: null,
          state: "unknown",
          why: null,
          message: listing(change, null),
        });
        walked.set(scenario.id, { orderStep: place.index, outcome: "not_known" });
      } else {
        // Nothing was pressed: a written order that was not pressed is settled, and the step is refused.
        const change =
          placed.written && listId !== null ? settleById(options.listDir, listId) : null;
        blocking = { kind: "safety" };
        record(place.index, "place_order", "refused", "blocked_by_safety");
        listedAs({
          total: placed.halalas,
          orderNumber: null,
          state: "not_placed",
          why: placed.why,
          message: listing(change, placed.message),
        });
        walked.set(scenario.id, { orderStep: place.index, outcome: "not_known" });
      }
      if (placed.state !== "not_placed") {
        // The order's event may arrive after the answer: the wait is the caller's (waitSeconds).
        await new Promise((resolve) => setTimeout(resolve, options.waitSeconds * 1000));
      }
      return finish();
    },

    followed(plan, pack, platform, name) {
      return watchedNames(plan, pack, platform, name);
    },

    judge(input) {
      const results: RuleResult[] = [];
      // The fields of each placed order's event at the order step (FR-085), read as the watched judge reads them.
      const planned = new Set(input.plan.events.map((event) => event.name));
      for (const [index, order] of listed.entries()) {
        if (order.state !== "placed") continue;
        const outcome = walked.get(order.journey);
        const handover = input.visits.find(
          (visit) => visit.scenario === order.journey && visit.step === outcome?.orderStep,
        );
        if (handover === undefined) continue;
        const fields = fieldsOfEvents(eventsDuringStep(input.visits, handover), planned);
        listed[index] = { ...order, fields };
      }
      fieldDiffs = differingFields(input.journeys, listed, walked);
      for (const journey of input.journeys) {
        const outcome = walked.get(journey.id);
        if (outcome === undefined) continue;
        const judgement = judgeWatched({
          plan: input.plan,
          pack: input.pack,
          profile: input.profile,
          journey,
          scenario: journey.id,
          visits: input.visits,
          steps: input.steps.filter((step) => step.scenario === journey.id),
          orderStep: outcome.orderStep,
          pressed: input.pressed,
          measured: input.measured,
          outcome: outcome.outcome,
        });
        results.push(...judgement.results);
      }
      return oneResultPerId(results);
    },

    orders() {
      return listed;
    },

    orderFields() {
      return fieldDiffs;
    },
  };
}
