import { identifyingNames, splitParams } from "./identifying.js";
import type { RawEvent, TrackingEndpoint, TrackingEvent } from "./types.js";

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

/** Mutable working state of one visit. Read out only through `visits()`. */
interface Visit {
  readonly scenario: string;
  readonly step: number;
  readonly page: string | null;
  readonly openedAtMs: number;
  readonly consent: ConsentState;
  readonly documentId: string | null;
  closedAtMs: number | null;
  readonly calls: StoreCall[];
  consoleErrors: number;
  readonly tracking: TrackingEvent[];
  readonly unreadable: Map<string, number>;
  droppedCalls: number;
  droppedTracking: number;
}

/**
 * The recorder: plain data, fed by the browser session (web) and the app log (Android). It keeps
 * what contracts/report.md and signals.json need and nothing else. A request is parsed at once
 * (`trackingRequest`), so no raw URL, body or header is ever held here.
 */
export class SignalRecorder {
  private readonly identifying: readonly string[];
  private readonly plannedParams: (platform: string, name: string) => readonly string[];
  private readonly send: boolean;
  private readonly visitList: Visit[] = [];
  private readonly byDocument = new Map<string, Visit>();
  private readonly openByScenario = new Map<string, Visit>();
  private readonly consentByScenario = new Map<string, ConsentState>();
  private latchAtMs: number | null = null;
  private runCalls = 0;
  private runTracking = 0;
  private beforeFirst = 0;

  constructor(options: RecorderOptions) {
    this.identifying = identifyingNames(options.identifying);
    this.plannedParams = options.plannedParams;
    this.send = options.send;
  }

  /** Inputs that arrived before any visit opened, and so could not be assigned. */
  get beforeFirstVisit(): number {
    return this.beforeFirst;
  }

  /** Sets the consent state the journey's next visits open with. */
  setConsent(scenario: string, state: ConsentState): void {
    this.consentByScenario.set(scenario, state);
  }

  /** Closes the scenario's open visit and opens a new one with the journey's consent state. */
  openVisit(input: OpenVisitInput): void {
    const previous = this.openByScenario.get(input.scenario);
    if (previous !== undefined) previous.closedAtMs = input.atMs;
    const visit: Visit = {
      scenario: input.scenario,
      step: input.step,
      page: input.page,
      openedAtMs: input.atMs,
      consent: this.consentByScenario.get(input.scenario) ?? "not_asked",
      documentId: input.documentId,
      closedAtMs: null,
      calls: [],
      consoleErrors: 0,
      tracking: [],
      unreadable: new Map(),
      droppedCalls: 0,
      droppedTracking: 0,
    };
    this.visitList.push(visit);
    this.openByScenario.set(input.scenario, visit);
    if (input.documentId !== null) this.byDocument.set(input.documentId, visit);
  }

  /** The payment latch closed at `atMs`. Only the first latch counts. */
  latch(atMs: number): void {
    if (this.latchAtMs === null) this.latchAtMs = atMs;
  }

  storeCall(input: StoreCallInput): void {
    const visit = this.assign(input.documentId, input.atMs);
    if (visit === null) return;
    const call: StoreCall = {
      method: input.method,
      pattern: patternOf(input.url),
      status: input.status,
      outcome: input.outcome,
      answerMs: input.answerMs,
    };
    if (visit.calls.length >= PER_VISIT_CAP || this.runCalls >= PER_RUN_CAP) {
      visit.droppedCalls += 1;
      return;
    }
    visit.calls.push(call);
    this.runCalls += 1;
  }

  consoleError(input: ConsoleErrorInput): void {
    const visit = this.assign(input.documentId, input.atMs);
    if (visit === null) return;
    visit.consoleErrors += 1;
  }

  trackingRequest(input: TrackingRequestInput): void {
    const visit = this.assign(input.documentId, input.atMs);
    if (visit === null) return;
    if (input.events.length === 0) {
      visit.unreadable.set(input.endpoint.id, (visit.unreadable.get(input.endpoint.id) ?? 0) + 1);
      return;
    }
    for (const raw of input.events) {
      this.keepTracking(visit, {
        platform: input.endpoint.platform,
        endpoint: input.endpoint.id,
        name: raw.name,
        params: raw.params,
        consentSignal: raw.consentSignal ?? null,
        atMs: input.atMs,
        delivered: input.delivered,
      });
    }
  }

  /**
   * An app log event, assigned to the visit open at its time. The app is not a network request,
   * so Meyar refused nothing: it counts as let through.
   */
  appEvent(input: AppEventInput): void {
    const visit = this.assign(null, input.atMs);
    if (visit === null) return;
    this.keepTracking(visit, {
      platform: input.platform,
      endpoint: input.platform,
      name: input.name,
      params: input.params,
      consentSignal: null,
      atMs: input.atMs,
      delivered: true,
    });
  }

  /** Every visit, in the order they opened. Copies: the caller cannot change the recorder. */
  visits(): readonly VisitRecord[] {
    return this.visitList.map((visit) => ({
      scenario: visit.scenario,
      step: visit.step,
      page: visit.page,
      openedAtMs: visit.openedAtMs,
      consent: visit.consent,
      recordable: this.isRecordable(visit),
      calls: [...visit.calls],
      consoleErrors: visit.consoleErrors,
      tracking: [...visit.tracking],
      unreadable: Object.fromEntries(visit.unreadable),
      dropped: { calls: visit.droppedCalls, tracking: visit.droppedTracking },
    }));
  }

  /** The step's counts for report.json, summed over the visits the step opened. */
  stepSignals(scenario: string, step: number): StepSignals {
    const matching = this.visitList.filter((v) => v.scenario === scenario && v.step === step);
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
      for (const count of visit.unreadable.values()) unreadable += count;
      delivered += visit.tracking.filter((e) => e.delivered).length;
      droppedCalls += visit.droppedCalls;
      droppedTracking += visit.droppedTracking;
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

  /**
   * The visit a web input belongs to: the visit that opened its document (research 10, so an
   * unload beacon counts for the step that opened the page). Without a known document, the visit
   * open at `atMs`. Null, and counted in `beforeFirstVisit`, when no visit has opened yet.
   */
  private assign(documentId: string | null, atMs: number): Visit | null {
    const byDocument = documentId === null ? undefined : this.byDocument.get(documentId);
    if (byDocument !== undefined) return byDocument;
    let found: Visit | null = null;
    for (const visit of this.visitList) {
      if (visit.openedAtMs <= atMs) found = visit;
    }
    if (found === null) this.beforeFirst += 1;
    return found;
  }

  private keepTracking(
    visit: Visit,
    event: {
      readonly platform: string;
      readonly endpoint: string;
      readonly name: string;
      readonly params: RawEvent["params"];
      readonly consentSignal: TrackingEvent["consentSignal"];
      readonly atMs: number;
      readonly delivered: boolean;
    },
  ): void {
    if (visit.tracking.length >= PER_VISIT_CAP || this.runTracking >= PER_RUN_CAP) {
      visit.droppedTracking += 1;
      return;
    }
    const split = splitParams(
      event.params,
      this.plannedParams(event.platform, event.name),
      this.identifying,
    );
    visit.tracking.push({
      platform: event.platform,
      endpoint: event.endpoint,
      name: event.name,
      atMs: event.atMs,
      consentSignal: event.consentSignal,
      delivered: event.delivered,
      params: split.params,
      identifying: split.identifying,
      otherNames: split.otherNames,
    });
    this.runTracking += 1;
  }

  /**
   * A visit is recordable unless Meyar sends requests (`send: true`) and the latch closed while it
   * was open or after it opened. A visit that ended before the latch closed stays recordable.
   */
  private isRecordable(visit: Visit): boolean {
    if (!this.send || this.latchAtMs === null) return true;
    return visit.closedAtMs !== null && visit.closedAtMs <= this.latchAtMs;
  }
}

function isFailed(call: StoreCall): boolean {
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
