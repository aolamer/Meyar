import { identifyingNames, splitParams } from "./identifying.js";
import type { RawEvent, SplitParams, TrackingEndpoint, TrackingEvent } from "./types.js";

/** The journey's consent state (data-model.md "State: consent per journey"). */
export type ConsentState = "not_asked" | "given" | "no_banner";

/** How a store call ended (data-model.md "Store call"). */
export type CallOutcome = "answered" | "failed" | "cancelled" | "refused";

/** A store call as kept: the pattern, never the URL (research 1, data-model.md). */
export interface StoreCall {
  readonly method: string;
  readonly pattern: string;
  readonly status: number | null;
  readonly outcome: CallOutcome;
  readonly answerMs: number | null;
  /**
   * The answer checked against a named call's shape: the count of failing fields and their JSON
   * paths, never a value. Absent when no shape applied or the answer was not checked.
   */
  readonly shape?: { readonly errors: number; readonly paths: readonly string[] };
}

/** One page or screen of a journey, with what was recorded on it. */
export interface VisitRecord {
  readonly scenario: string;
  readonly step: number;
  readonly page: string | null;
  readonly openedAtMs: number;
  readonly consent: ConsentState;
  readonly recordable: boolean;
  readonly calls: readonly StoreCall[];
  readonly consoleErrors: number;
  readonly tracking: readonly TrackingEvent[];
  /** Unreadable tracking requests, counted by endpoint id. */
  readonly unreadable: Readonly<Record<string, number>>;
  readonly dropped: { readonly calls: number; readonly tracking: number };
}

/** The counts contracts/report.md puts in `steps[].signals` of report.json. Numbers only. */
export interface StepSignals {
  readonly calls: { readonly total: number; readonly failed: number; readonly slowestMs: number };
  readonly consoleErrors: number;
  readonly tracking: {
    readonly events: number;
    readonly unreadable: number;
    readonly delivered: number;
  };
  readonly dropped: { readonly calls: number; readonly tracking: number };
  readonly consent: ConsentState;
}

export interface RecorderOptions {
  /** The pack's identifying names; the built-in ones are always added (identifying.ts). */
  readonly identifying: readonly string[];
  /** The planned parameter names of an event, by platform and event name. */
  readonly plannedParams: (platform: string, name: string) => readonly string[];
  /** True when Meyar lets tracking requests through (`send: true`), false when it refuses them. */
  readonly send: boolean;
  /**
   * The names a chain of the plan needs of an event (T078). Their values are kept in memory as `followed`, and never
   * written; a name that no planned parameter names still counts among `otherNames`. Empty by default.
   */
  readonly followedParams?: (platform: string, name: string) => readonly string[];
}

export interface OpenVisitInput {
  readonly scenario: string;
  readonly step: number;
  readonly page: string | null;
  readonly atMs: number;
  readonly documentId: string | null;
}

export interface StoreCallInput {
  readonly documentId: string | null;
  readonly atMs: number;
  readonly method: string;
  readonly url: string;
  readonly status: number | null;
  readonly outcome: CallOutcome;
  readonly answerMs: number | null;
  readonly shape?: StoreCall["shape"];
}

export interface ConsoleErrorInput {
  readonly documentId: string | null;
  readonly atMs: number;
}

export interface TrackingRequestInput {
  readonly documentId: string | null;
  readonly atMs: number;
  readonly endpoint: TrackingEndpoint;
  readonly events: readonly RawEvent[];
  readonly delivered: boolean;
}

export interface AppEventInput {
  readonly atMs: number;
  readonly name: string;
  readonly params: RawEvent["params"];
  readonly platform: "firebase";
}

/** Research 11: per visit and per run, the most kept. Beyond them only dropped counts rise. */
export const PER_VISIT_CAP = 200;
export const PER_RUN_CAP = 2_000;
/** The longest pattern kept for a store call. */
export const MAX_PATTERN_LENGTH = 200;

/** The meta of one visit. What it holds is worked out when the recorder is read. */
interface VisitMeta {
  readonly scenario: string;
  step: number;
  page: string | null;
  readonly openedAtMs: number;
  readonly consent: ConsentState;
  /** The document the step landed on; null until it landed, and always on an app. */
  documentId: string | null;
  closedAtMs: number | null;
}

/** One input as kept: no raw address, body or value survives the call that received it. */
type Input =
  | {
      readonly kind: "call";
      readonly documentId: string | null;
      readonly atMs: number;
      readonly call: StoreCall;
    }
  | { readonly kind: "console"; readonly documentId: string | null; readonly atMs: number }
  | {
      readonly kind: "unreadable";
      readonly documentId: string | null;
      readonly atMs: number;
      readonly endpoint: string;
    }
  | {
      readonly kind: "event";
      readonly documentId: string | null;
      readonly atMs: number;
      readonly event: TrackingEvent;
    };

/**
 * The recorder: plain data, fed by the browser session (web) and the app log. It keeps what
 * contracts/report.md and signals.json need and nothing else. A tracking request is parsed and
 * split at once (`trackingRequest`), so no raw URL, body or header is ever held here.
 *
 * Which visit an input belongs to is decided when the recorder is read (research 10). A visit opens
 * when its step starts and learns its document when the step lands. An input from a document goes
 * to the latest visit that landed on that document and had opened by the input's time: so the
 * `add_to_cart` event a press sends counts for the press, the `page_view` of a new page counts for
 * the step that opened it, and an unload beacon counts for the last step on the page it leaves.
 * An input with no document, or from a document no visit landed on, goes to the visit open at its
 * time. On an app every input is assigned by time.
 */
export class SignalRecorder {
  private readonly identifying: readonly string[];
  private readonly plannedParams: (platform: string, name: string) => readonly string[];
  private readonly send: boolean;
  private readonly followedParams: (platform: string, name: string) => readonly string[];
  private readonly metas: VisitMeta[] = [];
  private readonly inputs: Input[] = [];
  private readonly openByScenario = new Map<string, VisitMeta>();
  private readonly consentByScenario = new Map<string, ConsentState>();
  private latchAtMs: number | null = null;
  private runCalls = 0;
  private runTracking = 0;
  private droppedAtRun = { calls: 0, tracking: 0 };

  constructor(options: RecorderOptions) {
    this.identifying = identifyingNames(options.identifying);
    this.plannedParams = options.plannedParams;
    this.send = options.send;
    this.followedParams = options.followedParams ?? (() => []);
  }

  /** Inputs that arrived before any visit opened, and so could not be assigned. */
  get beforeFirstVisit(): number {
    return this.assignAll().beforeFirst;
  }

  /** Sets the consent state the journey's next visits open with. */
  setConsent(scenario: string, state: ConsentState): void {
    this.consentByScenario.set(scenario, state);
  }

  /** Closes the scenario's open visit and opens a new one with the journey's consent state. */
  openVisit(input: OpenVisitInput): void {
    const previous = this.openByScenario.get(input.scenario);
    if (previous !== undefined) previous.closedAtMs = input.atMs;
    const meta: VisitMeta = {
      scenario: input.scenario,
      step: input.step,
      page: input.page,
      openedAtMs: input.atMs,
      consent: this.consentByScenario.get(input.scenario) ?? "not_asked",
      documentId: input.documentId,
      closedAtMs: null,
    };
    this.metas.push(meta);
    this.openByScenario.set(input.scenario, meta);
  }

  /** The scenario's open visit landed: on this document, and on this page when the step names one. */
  landVisit(scenario: string, landed: { documentId: string | null; page?: string | null }): void {
    const meta = this.openByScenario.get(scenario);
    if (meta === undefined) return;
    meta.documentId = landed.documentId;
    if (landed.page !== undefined && landed.page !== null) meta.page = landed.page;
  }

  /** The payment latch closed at `atMs`. Only the first latch counts. */
  latch(atMs: number): void {
    if (this.latchAtMs === null) this.latchAtMs = atMs;
  }

  storeCall(input: StoreCallInput): void {
    if (this.runCalls >= PER_RUN_CAP) {
      this.droppedAtRun.calls += 1;
      return;
    }
    this.runCalls += 1;
    this.inputs.push({
      kind: "call",
      documentId: input.documentId,
      atMs: input.atMs,
      call: {
        method: input.method,
        pattern: patternOf(input.url),
        status: input.status,
        outcome: input.outcome,
        answerMs: input.answerMs,
        ...(input.shape === undefined ? {} : { shape: input.shape }),
      },
    });
  }

  consoleError(input: ConsoleErrorInput): void {
    this.inputs.push({ kind: "console", documentId: input.documentId, atMs: input.atMs });
  }

  trackingRequest(input: TrackingRequestInput): void {
    if (input.events.length === 0) {
      this.inputs.push({
        kind: "unreadable",
        documentId: input.documentId,
        atMs: input.atMs,
        endpoint: input.endpoint.id,
      });
      return;
    }
    for (const raw of input.events) {
      this.keepEvent(input.documentId, input.atMs, {
        platform: input.endpoint.platform,
        endpoint: input.endpoint.id,
        name: raw.name,
        params: raw.params,
        consentSignal: raw.consentSignal ?? null,
        delivered: input.delivered,
        account: raw.account,
      });
    }
  }

  /**
   * An app log event, assigned to the visit open at its time. The app is not a network request,
   * so Meyar refused nothing: it counts as let through.
   */
  appEvent(input: AppEventInput): void {
    this.keepEvent(null, input.atMs, {
      platform: input.platform,
      endpoint: input.platform,
      name: input.name,
      params: input.params,
      consentSignal: null,
      delivered: true,
    });
  }

  /** Every visit, in the order they opened. Copies: the caller cannot change the recorder. */
  visits(): readonly VisitRecord[] {
    return this.assignAll().visits;
  }

  /** The step's counts for report.json, summed over the visits the step opened. */
  stepSignals(scenario: string, step: number): StepSignals {
    const matching = this.visits().filter((v) => v.scenario === scenario && v.step === step);
    let total = 0;
    let failed = 0;
    let slowestMs = 0;
    let consoleErrors = 0;
    let events = 0;
    let unreadable = 0;
    let delivered = 0;
    let droppedCalls = 0;
    let droppedTracking = 0;
    for (const visit of matching) {
      for (const call of visit.calls) {
        total += 1;
        if (isFailed(call)) failed += 1;
        if (call.answerMs !== null && call.answerMs > slowestMs) slowestMs = call.answerMs;
      }
      consoleErrors += visit.consoleErrors;
      events += visit.tracking.length;
      for (const count of Object.values(visit.unreadable)) unreadable += count;
      delivered += visit.tracking.filter((e) => e.delivered).length;
      droppedCalls += visit.dropped.calls;
      droppedTracking += visit.dropped.tracking;
    }
    const last = matching.at(-1);
    return {
      calls: { total, failed, slowestMs },
      consoleErrors,
      tracking: { events, unreadable, delivered },
      dropped: { calls: droppedCalls, tracking: droppedTracking },
      consent: last?.consent ?? this.consentByScenario.get(scenario) ?? "not_asked",
    };
  }

  /** Splits at once: the planned, non-identifying values only; the raw event goes no further. */
  private keepEvent(
    documentId: string | null,
    atMs: number,
    event: {
      readonly platform: string;
      readonly endpoint: string;
      readonly name: string;
      readonly params: RawEvent["params"];
      readonly consentSignal: TrackingEvent["consentSignal"];
      readonly delivered: boolean;
      readonly account?: string;
    },
  ): void {
    if (this.runTracking >= PER_RUN_CAP) {
      this.droppedAtRun.tracking += 1;
      return;
    }
    this.runTracking += 1;
    const split: SplitParams = splitParams(
      event.params,
      this.plannedParams(event.platform, event.name),
      this.identifying,
    );
    const followedNames = this.followedParams(event.platform, event.name);
    const followed =
      followedNames.length === 0
        ? undefined
        : splitParams(event.params, followedNames, this.identifying).params;
    this.inputs.push({
      kind: "event",
      documentId,
      atMs,
      event: {
        platform: event.platform,
        endpoint: event.endpoint,
        name: event.name,
        atMs,
        consentSignal: event.consentSignal,
        delivered: event.delivered,
        ...(event.account === undefined ? {} : { account: event.account }),
        params: split.params,
        identifying: split.identifying,
        otherNames: split.otherNames,
        ...(followed === undefined ? {} : { followed }),
      },
    });
  }

  /** Builds every visit's contents from the inputs, as research 10 assigns them. */
  private assignAll(): { visits: VisitRecord[]; beforeFirst: number } {
    const built = this.metas.map((meta) => ({
      meta,
      calls: [] as StoreCall[],
      consoleErrors: 0,
      tracking: [] as TrackingEvent[],
      unreadable: {} as Record<string, number>,
      dropped: { calls: 0, tracking: 0 },
    }));
    let beforeFirst = 0;
    for (const input of this.inputs) {
      const index = this.visitIndexOf(input.documentId, input.atMs);
      if (index < 0) {
        beforeFirst += 1;
        continue;
      }
      const visit = built[index] as (typeof built)[number];
      if (input.kind === "call") {
        if (visit.calls.length >= PER_VISIT_CAP) visit.dropped.calls += 1;
        else visit.calls.push(input.call);
      } else if (input.kind === "console") {
        visit.consoleErrors += 1;
      } else if (input.kind === "unreadable") {
        visit.unreadable[input.endpoint] = (visit.unreadable[input.endpoint] ?? 0) + 1;
      } else if (visit.tracking.length >= PER_VISIT_CAP) {
        visit.dropped.tracking += 1;
      } else {
        visit.tracking.push(input.event);
      }
    }
    // What the run cap refused is counted on the last visit, where the run was when it happened.
    const last = built.at(-1);
    if (last !== undefined) {
      last.dropped.calls += this.droppedAtRun.calls;
      last.dropped.tracking += this.droppedAtRun.tracking;
    }
    const visits = built.map(
      (visit): VisitRecord => ({
        scenario: visit.meta.scenario,
        step: visit.meta.step,
        page: visit.meta.page,
        openedAtMs: visit.meta.openedAtMs,
        consent: visit.meta.consent,
        recordable: this.isRecordable(visit.meta),
        calls: visit.calls,
        consoleErrors: visit.consoleErrors,
        tracking: visit.tracking,
        unreadable: visit.unreadable,
        dropped: visit.dropped,
      }),
    );
    return { visits, beforeFirst };
  }

  /** The index of the visit an input belongs to, or -1 when no visit had opened by its time. */
  private visitIndexOf(documentId: string | null, atMs: number): number {
    if (documentId !== null) {
      let landedEarly = -1;
      let firstLanded = -1;
      for (const [index, meta] of this.metas.entries()) {
        if (meta.documentId !== documentId) continue;
        if (firstLanded < 0) firstLanded = index;
        if (meta.openedAtMs <= atMs) landedEarly = index;
      }
      if (landedEarly >= 0) return landedEarly;
      if (firstLanded >= 0) return firstLanded;
    }
    let found = -1;
    for (const [index, meta] of this.metas.entries()) {
      if (meta.openedAtMs <= atMs) found = index;
    }
    return found;
  }

  /**
   * A visit is recordable unless Meyar sends requests (`send: true`) and the latch closed while it
   * was open or before it opened. A visit that ended before the latch closed stays recordable.
   */
  private isRecordable(meta: VisitMeta): boolean {
    if (!this.send || this.latchAtMs === null) return true;
    return meta.closedAtMs !== null && meta.closedAtMs <= this.latchAtMs;
  }
}

/** A call failed when it got no answer for a reason other than a cancel or a refusal, or answered 400 or more. */
export function isFailed(call: StoreCall): boolean {
  if (call.outcome === "failed") return true;
  return call.status !== null && call.status >= 400;
}

/**
 * The path, then `?` and the sorted query parameter names with no values, at most 200 characters.
 * An unparseable URL keeps no path at all.
 */
export function patternOf(url: string): string {
  let path: string;
  let names: string[];
  try {
    const parsed = new URL(url);
    path = parsed.pathname;
    names = [...new Set([...parsed.searchParams.keys()])].sort();
  } catch {
    return "(unparsed)";
  }
  const pattern = names.length === 0 ? path : `${path}?${names.join("&")}`;
  return pattern.length > MAX_PATTERN_LENGTH ? pattern.slice(0, MAX_PATTERN_LENGTH) : pattern;
}

/**
 * The tracking events of a step, for a plan event that names the step (`on: { step }`). A press's own
 * request is sent by the page the press leaves, so research 10 gives it to that page's visit. The step
 * still caused it: its events are the visit's own, plus those any page of the journey sent between the
 * step's start and the next step's.
 */
export function eventsDuringStep(
  visits: readonly VisitRecord[],
  visit: VisitRecord,
): readonly TrackingEvent[] {
  const journey = visits.filter((candidate) => candidate.scenario === visit.scenario);
  const next = journey.find((candidate) => candidate.openedAtMs > visit.openedAtMs);
  const until = next?.openedAtMs ?? Number.POSITIVE_INFINITY;
  const borrowed = journey
    .filter((candidate) => candidate !== visit)
    .flatMap((candidate) => candidate.tracking)
    .filter((event) => event.atMs >= visit.openedAtMs && event.atMs < until);
  return [...visit.tracking, ...borrowed];
}
