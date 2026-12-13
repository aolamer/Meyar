import type { Frame, Page, Request } from "playwright";
import type { LeavingRequest } from "../safety/request-filter.js";
import type { SiteScope } from "../safety/scope.js";
import type { SurfaceSignals } from "../surface/surface.js";
import { matchesCall } from "./calls.js";
import { matchEndpoint } from "./endpoints.js";
import { parseTrackingRequest } from "./parsers/index.js";
import type { CallOutcome, SignalRecorder, StoreCall } from "./recorder.js";
import { checkAnswer, MAX_SHAPE_ANSWER_BYTES, type Shape } from "./shape.js";
import type { TrackingEndpoint } from "./types.js";

/** The error Chromium gives a request the page itself aborted, as a fetch with an abort signal. */
const ABORTED = /ERR_ABORTED/u;
/** The line Chromium writes to the console for a resource that failed to load. */
const BROWSER_LOAD_ERROR = /^Failed to load resource\b/u;

export interface WebSignalsOptions {
  readonly recorder: SignalRecorder;
  readonly scope: SiteScope;
  /** The store's own `URL.host`, with its port when it is not the default. */
  readonly storeHost: string;
  /** Endpoints from the plan (tried first) and from the pack. */
  readonly planEndpoints: readonly TrackingEndpoint[];
  readonly packEndpoints: readonly TrackingEndpoint[];
  /**
   * True only when the profile says `send: true` on a stage that is not live and not in audit mode.
   * The request filter still refuses once the payment latch closes.
   */
  readonly send: boolean;
  /** Milliseconds since the start of the run, shared by every session of the run. */
  readonly now?: () => number;
  /**
   * Told apart from other sessions' documents: each scenario opens its own session, so the run
   * gives each a prefix and the recorder never mixes two sessions' first documents.
   */
  readonly documentPrefix?: string;
  /** The map's named calls that have an answer shape: their answers are checked here (T020). */
  readonly shapes?: readonly NamedShape[];
}

/** A named call with the shape its answer must have. */
export interface NamedShape {
  readonly method: string;
  readonly path: string;
  readonly shape: Shape;
}

/**
 * The browser side of the signals (research 1): page listeners that only listen, for the page's
 * calls to the store and its console errors, and the two hooks the request filter calls for
 * tracking requests. It never sends a request of its own (FR-001).
 *
 * A document is told apart by a counter that moves each time the main frame commits a navigation,
 * so a request sent while a page unloads still belongs to the page that sent it (research 10).
 */
export class WebSignals implements SurfaceSignals {
  readonly recorder: SignalRecorder;
  readonly send: boolean;
  readonly #options: WebSignalsOptions;
  readonly #now: () => number;
  readonly #started = new WeakMap<Request, { at: number; document: string }>();
  readonly #refused = new WeakSet<Request>();
  #document = 0;
  /** The document the main frame showed when its latest navigation started: the one being left. */
  #leaving: string | null = null;
  /** Whether the page being left, by its navigation's start, was outside the scope (after the handover only). */
  #leftOutside = false;
  #handedOver = false;
  #page: Page | null = null;

  constructor(options: WebSignalsOptions) {
    this.#options = options;
    this.recorder = options.recorder;
    this.send = options.send;
    const start = Date.now();
    this.#now = options.now ?? (() => Date.now() - start);
  }

  /** The document the main frame shows now. */
  documentId(): string {
    return `${this.#options.documentPrefix ?? ""}doc-${this.#document}`;
  }

  /** Opens the step's visit when the step starts; its document is known once it lands. */
  openVisit(visit: { scenario: string; step: number; page: string | null }): void {
    this.recorder.openVisit({ ...visit, atMs: this.#now(), documentId: null });
  }

  /** The step reached its page: the visit belongs to the document the page shows now. */
  landVisit(scenario: string, page: string | null): void {
    this.recorder.landVisit(scenario, { documentId: this.documentId(), page });
  }

  /** The payment latch closed. */
  latch(): void {
    this.recorder.latch(this.#now());
  }

  /**
   * The person was handed the window (spec 010, W-S7). From now on nothing from a page outside the scope is kept: no tracking
   * event, no store call and no console error (section 3). Before it nothing changes.
   */
  handedOver(): void {
    this.#handedOver = true;
  }

  /** Whether the main frame shows an address outside the scope, which after the handover silences what it sends. */
  #mainOutside(): boolean {
    return this.#page !== null && !this.#options.scope.allows(this.#page.url());
  }

  /** Whether the frame that sent a request has an http(s) address outside the scope. */
  #frameOutside(request: Request): boolean {
    try {
      const url = request.frame().url();
      return /^https?:/u.test(url) && !this.#options.scope.allows(url);
    } catch {
      return false;
    }
  }

  /** Whether a store call or a tracking request from this request is kept: never once the person has left the store. */
  #silent(request: Request): boolean {
    return this.#handedOver && (this.#mainOutside() || this.#frameOutside(request));
  }

  /** The endpoint a request belongs to, or null when it is not tracking. Reads the address only. */
  matchTracking(url: string): TrackingEndpoint | null {
    return matchEndpoint(
      url,
      this.#options.storeHost,
      this.#options.planEndpoints,
      this.#options.packEndpoints,
    );
  }

  /**
   * Parses a tracking request at once and records its events, split to what the plan names. The
   * request's address and body are read here and kept nowhere (FR-026).
   */
  recordTracking(request: Request, endpoint: TrackingEndpoint, delivered: boolean): void {
    if (this.#silent(request)) return;
    let body: string | null = null;
    let contentType: string | null = null;
    try {
      body = request.postData();
      contentType = request.headers()["content-type"] ?? null;
    } catch {
      body = null;
    }
    const events = parseTrackingRequest(
      { url: request.url(), method: request.method(), body, contentType },
      endpoint,
    );
    this.recorder.trackingRequest({
      documentId: this.#documentOf(request),
      atMs: this.#now(),
      endpoint,
      events,
      delivered,
    });
  }

  /**
   * A tracking request the browser sent while the page was being left. It belongs to the document
   * being left (research 10), which is the one shown when the leaving navigation started.
   */
  recordLeaving(request: LeavingRequest, endpoint: TrackingEndpoint, delivered: boolean): void {
    // A request sent while a page is being left counts for the page being left (section 3).
    if (this.#handedOver && this.#leftOutside) return;
    const events = parseTrackingRequest(request, endpoint);
    this.recorder.trackingRequest({
      documentId: this.#leaving ?? this.documentId(),
      atMs: this.#now(),
      endpoint,
      events,
      delivered,
    });
  }

  /** The request filter refused this request: it is never a failed call of the store. */
  refused(request: Request): void {
    this.#refused.add(request);
  }

  /** Attaches the listeners to the page the run drives. Listening only: no request is changed. */
  attach(page: Page): void {
    this.#page = page;
    page.on("framenavigated", (frame: Frame) => {
      if (frame === page.mainFrame()) this.#document += 1;
    });
    page.on("request", (request) => {
      if (request.isNavigationRequest() && this.#isMainFrame(request, page)) {
        this.#leaving = this.documentId();
        this.#leftOutside = !this.#options.scope.allows(page.url());
      }
      if (!this.#isStoreCall(request)) return;
      this.#started.set(request, { at: this.#now(), document: this.#documentOf(request) });
    });
    page.on("requestfinished", (request) => {
      void this.#finished(request);
    });
    page.on("requestfailed", (request) => {
      const started = this.#started.get(request);
      if (started === undefined) return;
      const errorText = request.failure()?.errorText ?? "";
      const outcome: CallOutcome = this.#refused.has(request)
        ? "refused"
        : ABORTED.test(errorText)
          ? "cancelled"
          : "failed";
      this.#call(request, started, null, outcome, null);
    });
    page.on("console", (message) => {
      if (message.type() !== "error") return;
      // The browser's own line for a failed load is not the page writing: the call is counted
      // once, as a failed call, where it belongs.
      if (BROWSER_LOAD_ERROR.test(message.text())) return;
      if (this.#handedOver && this.#mainOutside()) return;
      this.recorder.consoleError({ documentId: this.documentId(), atMs: this.#now() });
    });
    page.on("pageerror", () => {
      if (this.#handedOver && this.#mainOutside()) return;
      this.recorder.consoleError({ documentId: this.documentId(), atMs: this.#now() });
    });
  }

  async #finished(request: Request): Promise<void> {
    const started = this.#started.get(request);
    if (started === undefined) return;
    let status: number | null = null;
    try {
      status = (await request.response())?.status() ?? null;
    } catch {
      status = null;
    }
    const timing = request.timing();
    const answerMs = timing.responseStart >= 0 ? Math.round(timing.responseStart) : null;
    this.#call(request, started, status, "answered", answerMs, await this.#shapeOf(request));
  }

  /** The answer checked against the named call's shape, or undefined when none applies or it was not read. */
  async #shapeOf(request: Request): Promise<StoreCall["shape"]> {
    const shapes = this.#options.shapes ?? [];
    if (shapes.length === 0) return undefined;
    let path: string;
    try {
      path = new URL(request.url()).pathname;
    } catch {
      return undefined;
    }
    const named = shapes.find((candidate) =>
      matchesCall({ method: request.method(), pattern: path }, candidate),
    );
    if (named === undefined) return undefined;
    try {
      const response = await request.response();
      if (response === null) return undefined;
      const length = Number(response.headers()["content-length"] ?? "0");
      if (length >= MAX_SHAPE_ANSWER_BYTES) return undefined;
      const result = checkAnswer(
        named.shape,
        response.headers()["content-type"] ?? null,
        await response.text(),
      );
      return result === null ? undefined : { errors: result.errors, paths: result.paths };
    } catch {
      return undefined;
    }
  }

  #call(
    request: Request,
    started: { at: number; document: string },
    status: number | null,
    outcome: CallOutcome,
    answerMs: number | null,
    shape?: StoreCall["shape"],
  ): void {
    this.#started.delete(request);
    this.recorder.storeCall({
      documentId: started.document,
      atMs: started.at,
      method: request.method(),
      url: request.url(),
      status,
      outcome,
      answerMs,
      ...(shape === undefined ? {} : { shape }),
    });
  }

  /** A fetch or XHR from the driven page to the store's own site that is not a tracking request. */
  #isStoreCall(request: Request): boolean {
    const type = request.resourceType();
    if (type !== "fetch" && type !== "xhr") return false;
    let frame: Frame;
    try {
      frame = request.frame();
    } catch {
      return false;
    }
    if (this.#page === null || frame.page() !== this.#page) return false;
    if (this.#silent(request)) return false;
    const url = request.url();
    if (!this.#options.scope.allows(url)) return false;
    return this.matchTracking(url) === null;
  }

  /**
   * The document a request came from. The counter is read when the request is first seen, which is
   * before the next document commits, so an unload beacon keeps the page that sent it.
   */
  #isMainFrame(request: Request, page: Page): boolean {
    try {
      return request.frame() === page.mainFrame();
    } catch {
      // A navigation issued before its frame exists is a popup's, not the page's.
      return false;
    }
  }

  #documentOf(request: Request): string {
    const known = this.#started.get(request);
    return known === undefined ? this.documentId() : known.document;
  }
}
