import { randomUUID } from "node:crypto";
import type { Page } from "playwright";
import { personaLaunchArgs } from "../browser/persona.js";
import { createBrowserSession } from "../browser/session.js";
import type { SandboxOrders } from "../config/orders.js";
import type { CoverRecord, EntryRecord } from "../entry/act.js";
import type { GatewayFile } from "../pack/schema.js";
import { PRODUCT_NAME } from "../product.js";
import type { Blocking } from "../run/evaluate.js";
import type { OpenedSurface, OrderDoor } from "../run/run.js";
import {
  languageAfter,
  type RunnerInput,
  runScenario,
  type ScenarioOutcome,
} from "../run/runner.js";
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
import { attachWindow, type WatchedWindow } from "../watch/session.js";
import {
  markPlaced,
  markUnknown,
  type OrderChange,
  type OrderFacts,
  settleById,
  writeWritten,
} from "./list.js";
import { isLiveUrl, liveHostsOf, liveLaunchArgs, withoutLive } from "./live-host.js";
import { type OrderReading, type Placed, placeOrder } from "./place.js";
import { type GatewayWatch, proofText, proveMark, watchGateways } from "./proof.js";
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

/** What the door keeps of a surface it opened: its session, its web surface and the gateway watch it started. */
export interface Held {
  readonly session: Awaited<ReturnType<typeof createBrowserSession>>;
  readonly surface: WebSurface;
  readonly gateways: GatewayWatch;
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

/** A check's answer on the page: it may go on, or it may not, with the code and the words the door reports. */
export type Verdict =
  | { readonly ok: true }
  | { readonly ok: false; readonly why: string; readonly message: string };

/** A refusal before any page is read for the journey's method: a code and a message that says what to do. */
export interface MethodRefusal {
  readonly why: string;
  readonly message: string;
}

/** The person who places an order on a live store after Meyar walked there (spec 010, live handover). */
export interface PersonSide {
  /** The window's minutes: the most the window is open, before the time left is taken off. */
  readonly minutes: number;
  readonly signal?: () => AbortSignal;
  /** The person's word once the window has ended: yes, no, or nothing that counts as either. */
  readonly ask: (journey: string) => Promise<"yes" | "no" | "not_answered">;
  /** Called when the window is handed over, with where the walk stopped: the checkout or the payment step. */
  readonly onTurn?: (facts: {
    readonly journey: string;
    readonly where: "checkout" | "payment";
  }) => void;
}

/**
 * What differs between the two doors (spec 010, FR-085): the sandbox and the live store walk the same steps, and only
 * these answers differ. Nothing in the walk asks which store it is on; it asks the side.
 */
export interface WalkSide {
  readonly where: "sandbox" | "live";
  /** The host the orders are written under in the list. */
  readonly host: string;
  readonly listDir: string;
  readonly currency: string;
  readonly now: () => Date;
  readonly answerMs: number;
  readonly waitSeconds: number;
  /** The test account, or null when none is set. */
  readonly account: AccountValues | null;
  /** The gateways a card's proof is read against; a live store types no card and passes none. */
  readonly gateways: readonly GatewayFile[];
  /** The scope the window and the sign-in are held to. */
  readonly scope: () => SiteScope;
  /** True when Meyar orders only after a sign-in (a live store: nobody knows whose account would pay otherwise). */
  readonly needsSignIn: boolean;
  /**
   * True when a check answer is kept for the whole walk (the sandbox's mark is proven once), false when every done step
   * asks again (a live store's mark is read at each step).
   */
  readonly cached: boolean;
  /** The sign-in's scope: the store itself, with neither a checkout site nor the other store. */
  readonly signInScope: () => SiteScope;
  /** Why the method may not be placed here, before any page is read; null when it may. */
  refusal(method: string, expect: "declined" | undefined): MethodRefusal | null;
  /** True for a method that a person pays by, after Meyar walked to the payment step. */
  handsOver(method: string): boolean;
  /** The person, for a handover. Null on a side with none. */
  readonly person: PersonSide | null;
  /** The check after each done step and before the order: the mark, or the rule for a live store. */
  check(page: Page): Promise<Verdict>;
  /** The check placeOrder makes just before the press. */
  prove(
    page: Page,
  ): Promise<{ readonly ok: true } | { readonly ok: false; readonly message: string }>;
  /** The side's own limits, read just before the press; the message of the first that breaks, or null. */
  limit?: (facts: OrderReading) => string | null;
  /** Writes the order down before the press. Not ok: no press. */
  writeDown(
    facts: OrderFacts,
  ): { readonly ok: true } | { readonly ok: false; readonly message: string };
}

/** What the door keeps across its walks: the walked journeys' outcomes and the orders the list reports. */
export interface DoorState {
  readonly walked: Map<string, Walked>;
  readonly listed: ReportOrder[];
}

/** One journey's walk as the walk's input. */
export interface WalkInput {
  readonly scenario: Scenario;
  readonly runner: Omit<RunnerInput, "scenario" | "surface" | "stepOffset">;
}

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

/** The walk stopped before the order: the journey's own step that failed or was refused says why. */
export const WALK_STOPPED = "The journey stopped before the order.";
/** The window was closed while Meyar still walked: nobody could have ordered in it. */
const WINDOW_CLOSED =
  "The window was closed before it was handed over, so nobody ordered in it. Run again, and leave it open until Meyar says that it is your turn.";
/** The person said the store did not confirm the order: Meyar placed none, and the list holds nothing for it. */
const PERSON_NO =
  "The person said the store did not confirm the order. Meyar placed none, and writes nothing for a person's order.";
/** The person gave no word: the order may be placed, so it stays unknown until someone checks the store. */
const PERSON_UNKNOWN =
  "The person did not say whether the store confirmed the order, so it is unknown. Check the store before another order.";

/** The judgement of one walked journey: the step of its order, and what the order came to. */
export interface Walked {
  readonly orderStep: number;
  readonly outcome: OrderOutcome;
}

/** The way to the payment step. A browser that went away reads as a page that cannot be read: the run keeps its report. */
async function wayToPayment(held: Held): Promise<Awaited<ReturnType<typeof toPayment>>> {
  try {
    return await toPayment(held.session, held.surface, {});
  } catch {
    return { ok: false, why: "cannot_read" };
  }
}

/**
 * The walk of one order journey, the same for both doors (spec 010, FR-085): the walk before the sign-in, the sign-in, the
 * walk after it, the order's record and its states, and the judging's inputs. The side answers what differs.
 */
export async function walkOrder(
  side: WalkSide,
  state: DoorState,
  held: Held,
  input: WalkInput,
): Promise<ScenarioOutcome> {
  const { scenario, runner } = input;
  const parts = orderParts(scenario);
  if (typeof parts === "string") throw new RunError("invalid_options", parts);
  const { session, surface } = held;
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
    state.walked.set(
      scenario.id,
      state.walked.get(scenario.id) ?? { orderStep: place.index, outcome: "not_known" },
    );
    return { steps, observations, blocking, leftApp, entry, covers };
  };
  const listedAs = (
    order: Omit<ReportOrder, "journey" | "where" | "by" | "method">,
    by: "meyar" | "person" = "meyar",
  ): void => {
    state.listed.push({
      journey: scenario.id,
      where: side.where,
      by,
      method: place.method,
      ...order,
    });
  };
  /** A walk that ends before the order: nothing is pressed, and the journey's order is `not_placed`. */
  const stopBeforeOrder = (why: string, message: string): ScenarioOutcome => {
    listedAs({ total: null, orderNumber: null, state: "not_placed", why, message });
    return finish();
  };

  // Refused before any page is read: a sign-in with no account, a journey with no sign-in on a side that needs one, and
  // a method the side does not allow.
  if (parts.signIn !== null && side.account === null) {
    blocking = { kind: "not_supplied" };
    record(parts.signIn, "sign_in", "refused", "not_supplied");
    return stopBeforeOrder("no_account", "The test account is not set in the environment.");
  }
  const handover = side.handsOver(place.method);
  // A person may pay with their own account, or sign in themselves in the window.
  if (side.needsSignIn && !handover && parts.signIn === null) {
    blocking = { kind: "safety" };
    record(place.index, "place_order", "refused", "blocked_by_safety");
    return stopBeforeOrder(
      "no_sign_in",
      "A journey on a live store must sign in first, so that Meyar knows whose account pays. Add a sign_in step.",
    );
  }
  const refusal = side.refusal(place.method, place.expect);
  if (refusal !== null) {
    blocking = { kind: "safety" };
    record(place.index, "place_order", "refused", "blocked_by_safety");
    return stopBeforeOrder(refusal.why, refusal.message);
  }

  // A handover attaches its window before the first step, on the door's own surface (spec 010, live handover).
  const window = handover ? await attachWindow(session, { scope: side.scope(), surface }) : null;

  // The mark is proven once, after the first step that is done, and the answer is kept: a store without it stops
  // there, before anything is typed (FR-075, O-S2). A live store asks at every done step (runner.proceed).
  const proof: { verdict: Verdict | null } = { verdict: null };
  const proceed = async (): Promise<boolean> => {
    if (side.cached && proof.verdict !== null) return proof.verdict.ok;
    proof.verdict = await side.check(session.page);
    return proof.verdict.ok;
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
  /** Why the walk may not go on after a part of it: the side's check says it first, then the step that stopped. Null: go on. */
  const stopped = (): ScenarioOutcome | null => {
    const { verdict } = proof;
    if (verdict !== null && !verdict.ok) {
      blocking ??= { kind: "safety" };
      record(place.index, "place_order", "refused", "blocked_by_safety");
      return stopBeforeOrder(verdict.why, verdict.message);
    }
    return blocking === null && verdict !== null
      ? null
      : stopBeforeOrder("walk_stopped", WALK_STOPPED);
  };
  const beforeSignIn = stopped();
  if (beforeSignIn !== null) return beforeSignIn;

  // The sign-in, when the journey names one: the test account, on the store's own sign-in page.
  if (parts.signIn !== null && side.account !== null) {
    surface.signals?.openVisit({ scenario: scenario.id, step: parts.signIn, page: null });
    const result = await signIn(session.page, {
      scope: side.signInScope(),
      account: side.account,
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
        switchedTo: languageAfter(parts.before.steps),
        proceed,
      }),
    );
    const afterSignIn = stopped();
    if (afterSignIn !== null) return afterSignIn;
  }

  if (window !== null && side.person !== null) {
    // The way to the payment step is the automatic order's; a checkout that asks for an address is handed over there.
    const payment = await wayToPayment(held);
    if (!payment.ok && payment.why !== "address_needed") {
      blocking = { kind: "failed" };
      record(place.index, "place_order", "failed", "step_failed");
      return stopBeforeOrder(payment.why, toPaymentText(payment.why));
    }
    // The window stays open for the smaller of the person's minutes and the time left, and never past the deadline.
    const left = Math.floor((runner.deadline - Date.now()) / 60_000);
    const minutes = Math.min(side.person.minutes, left);
    if (minutes < 1) {
      blocking = { kind: "time_cap" };
      record(place.index, "place_order", "time_cap", "time_cap");
      return stopBeforeOrder("time_cap", "The time left is too short for the person's window.");
    }
    // The mark is checked again, as at the press, before anything is handed over.
    const again = await side.check(session.page);
    if (!again.ok) {
      blocking ??= { kind: "safety" };
      record(place.index, "place_order", "refused", "blocked_by_safety");
      return stopBeforeOrder(again.why, again.message);
    }
    surface.signals?.openVisit({ scenario: scenario.id, step: place.index, page: null });
    const signal = side.person.signal;
    let watched: WatchedWindow;
    try {
      watched = await window.giveToPerson({
        minutes,
        ...(signal === undefined ? {} : { signal: signal() }),
      });
    } catch {
      blocking = { kind: "failed" };
      record(place.index, "place_order", "failed", "step_failed");
      return stopBeforeOrder("window_closed", WINDOW_CLOSED);
    }
    side.person.onTurn?.({ journey: scenario.id, where: payment.ok ? "payment" : "checkout" });
    // Meyar touches neither the page nor the session from here on: the window ends by itself, then the person is asked.
    await watched.ended;
    const word = await side.person.ask(scenario.id);
    if (word === "yes") {
      record(place.index, "place_order", "done", null);
      listedAs(
        { total: null, orderNumber: null, state: "placed", why: null, message: null },
        "person",
      );
      state.walked.set(scenario.id, { orderStep: place.index, outcome: "confirmed" });
    } else if (word === "no") {
      blocking = { kind: "failed" };
      record(place.index, "place_order", "failed", "step_failed");
      listedAs(
        {
          total: null,
          orderNumber: null,
          state: "not_placed",
          why: "person_said_no",
          message: PERSON_NO,
        },
        "person",
      );
      state.walked.set(scenario.id, { orderStep: place.index, outcome: "not_known" });
    } else {
      blocking = { kind: "failed" };
      record(place.index, "place_order", "failed", "step_failed");
      listedAs(
        { total: null, orderNumber: null, state: "unknown", why: null, message: PERSON_UNKNOWN },
        "person",
      );
      state.walked.set(scenario.id, { orderStep: place.index, outcome: "not_known" });
    }
    return finish();
  }

  // The order is not begun when the time left cannot hold its answer and its event.
  if (runner.deadline - Date.now() < side.answerMs + EVENT_MS) {
    blocking = { kind: "time_cap" };
    record(place.index, "place_order", "time_cap", "time_cap");
    return stopBeforeOrder("time_cap", "The time left is too short for an order.");
  }
  surface.signals?.openVisit({ scenario: scenario.id, step: place.index, page: null });
  const checkoutLines = await readLines(session.page);
  const payment = await wayToPayment(held);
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
    gateways: held.gateways,
    gatewayList: side.gateways,
    prove: async () => side.prove(session.page),
    user: side.account?.user ?? null,
    checkoutLines,
    ...(side.limit === undefined ? {} : { limit: side.limit }),
    writeDown: (facts) => {
      const id = randomUUID();
      written.id = id;
      return side.writeDown({
        id,
        host: side.host,
        day: side.now().toISOString().slice(0, 10),
        journey: scenario.id,
        method: facts.method,
        total: facts.halalas,
        currency: side.currency,
      });
    },
    timeoutMs: side.answerMs,
  });

  // The list's refusal does not hide the order: its message is added to the order's.
  const listing = (change: OrderChange | null, message: string | null): string | null => {
    if (change === null || change.ok) return message;
    return message === null ? change.message : `${message} ${change.message}`;
  };
  const listId = written.id;
  if (placed.state === "placed") {
    const change = listId === null ? null : markPlaced(side.listDir, listId, placed.orderNumber);
    record(place.index, "place_order", "done", null);
    listedAs({
      total: placed.halalas,
      orderNumber: placed.orderNumber,
      state: "placed",
      why: null,
      message: listing(change, null),
    });
    state.walked.set(scenario.id, { orderStep: place.index, outcome: "confirmed" });
  } else if (placed.state === "declined") {
    const change = listId === null ? null : settleById(side.listDir, listId);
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
    state.walked.set(scenario.id, { orderStep: place.index, outcome: "declined" });
  } else if (placed.state === "unknown") {
    const change = listId === null ? null : markUnknown(side.listDir, listId);
    blocking = { kind: "failed" };
    record(place.index, "place_order", "failed", "step_failed");
    listedAs({
      total: placed.halalas,
      orderNumber: null,
      state: "unknown",
      why: null,
      message: listing(change, null),
    });
    state.walked.set(scenario.id, { orderStep: place.index, outcome: "not_known" });
  } else {
    // Nothing was pressed: a written order that was not pressed is settled, and the step is refused.
    const change = placed.written && listId !== null ? settleById(side.listDir, listId) : null;
    blocking = { kind: "safety" };
    record(place.index, "place_order", "refused", "blocked_by_safety");
    listedAs({
      total: placed.halalas,
      orderNumber: null,
      state: "not_placed",
      why: placed.why,
      message: listing(change, placed.message),
    });
    state.walked.set(scenario.id, { orderStep: place.index, outcome: "not_known" });
  }
  if (placed.state !== "not_placed") {
    // The order's event may arrive after the answer: the wait is the caller's (waitSeconds).
    await new Promise((resolve) => setTimeout(resolve, side.waitSeconds * 1000));
  }
  return finish();
}

/** The order test door for a sandbox store (spec 010, FR-074 to FR-081, FR-085). */
/** The judging and the report's lists, which both doors share (spec 010, FR-085): the names to keep, the judge, the orders. */
export function judgingOf(
  state: DoorState,
): Pick<OrderDoor, "followed" | "judge" | "orders" | "orderFields"> {
  let fieldDiffs: OrderFieldsDiff[] = [];
  return {
    followed(plan, pack, platform, name) {
      return watchedNames(plan, pack, platform, name);
    },

    judge(input) {
      const results: RuleResult[] = [];
      // The fields of each placed order's event at the order step (FR-085), read as the watched judge reads them.
      const planned = new Set(input.plan.events.map((event) => event.name));
      const listed = state.listed;
      for (const [index, order] of listed.entries()) {
        if (order.state !== "placed") continue;
        const outcome = state.walked.get(order.journey);
        const handover = input.visits.find(
          (visit) => visit.scenario === order.journey && visit.step === outcome?.orderStep,
        );
        if (handover === undefined) continue;
        const fields = fieldsOfEvents(eventsDuringStep(input.visits, handover), planned);
        listed[index] = { ...order, fields };
      }
      fieldDiffs = differingFields(input.journeys, listed, state.walked);
      for (const journey of input.journeys) {
        const outcome = state.walked.get(journey.id);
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
      return state.listed;
    },

    orderFields() {
      return fieldDiffs;
    },
  };
}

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
  const state: DoorState = { walked: new Map(), listed: [] };

  const side: WalkSide = {
    where: "sandbox",
    host: sandboxHost,
    listDir: options.listDir,
    currency: options.currency,
    now,
    answerMs,
    waitSeconds: options.waitSeconds,
    account: options.account,
    gateways: options.gateways,
    scope: signInScope,
    needsSignIn: false,
    cached: true,
    signInScope,
    refusal: (method) =>
      options.sandbox.methods.includes(method)
        ? null
        : { why: "method_not_allowed", message: "The method is not one the sandbox names." },
    handsOver: () => false,
    person: null,
    check: async (page) => {
      const mark = await proveMark(page, options.sandbox.address);
      return mark.ok
        ? { ok: true }
        : { ok: false, why: "sandbox_not_proven", message: proofText(mark.why, null) };
    },
    prove: async (page) => {
      const mark = await proveMark(page, options.sandbox.address);
      return mark.ok ? { ok: true } : { ok: false, message: proofText(mark.why, null) };
    },
    writeDown: (facts) => writeWritten(options.listDir, facts),
  };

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
      const kept = held.get(opened);
      if (kept === undefined) {
        throw new RunError("invalid_options", "An order test walks only the surfaces it opened");
      }
      return walkOrder(side, state, kept, { scenario, runner });
    },

    ...judgingOf(state),
  };
}
