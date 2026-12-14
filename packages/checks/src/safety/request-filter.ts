import { createHash } from "node:crypto";
import type {
  BrowserContext,
  CDPSession,
  Frame,
  Page,
  Request,
  Route,
  WebSocketRoute,
} from "playwright";
import { RunError } from "../scan/errors.js";
import { localAnswer } from "./local-answer.js";
import { isAtLeast, type SafetyPhaseName } from "./phases.js";
import type { SiteScope } from "./scope.js";

const DEFAULT_SETTLE_MS = 2000;
const REFUSED_CLOSE_CODE = 1008;

export type BlockedRequestKind =
  | "off-site-navigation"
  | "second-page"
  | "latched-request"
  | "latched-navigation"
  | "latched-socket"
  | "off-site-socket"
  | "service-worker"
  | "guard-refused";

export interface BlockedRequest {
  readonly kind: BlockedRequestKind;
  readonly url: string;
  readonly method: string | undefined;
  /** Present only for a `guard-refused` entry: the reason the guard gave, or `guard_error`. */
  readonly reason?: string;
}

/** What the guard reads of one request. Playwright's lower-case resource type, or CDP's lowered. */
export interface GuardedRequest {
  readonly url: string;
  readonly method: string;
  readonly resourceType: string;
  readonly isTopDocument: boolean;
  /**
   * The three below are present only for a method other than GET and HEAD (spec 011). `body` is the request's body as
   * text, or null when there is none or it is not text; `methodOverride` is true when a header asks the server to treat
   * the request as another method.
   */
  readonly body?: string | null;
  readonly contentType?: string | null;
  readonly methodOverride?: boolean;
}

export interface RequestGuard {
  /** Asked for every request the filter would otherwise let go, and for every request the browser sends while a page is being left. null lets it go; a string refuses it and is the reason. */
  check(request: GuardedRequest): Promise<string | null>;
  /** True refuses every WebSocket. */
  readonly refuseSockets?: boolean;
}

/**
 * The signals' two hooks (spec 008). The filter decides; the hooks only record. A tracking request
 * is recorded, then answered by Meyar itself and sent nowhere, unless `send` is on and the network
 * is still open.
 */
export interface FilterSignals<Match extends object = object> {
  /** True only when the profile sends tracking requests on a stage that is not live, not in audit mode. */
  readonly send: boolean;
  /** The tracking endpoint the address belongs to, or null. Reads the address only. */
  matchTracking(url: string): Match | null;
  recordTracking(request: Request, match: Match, delivered: boolean): void;
  /** A tracking request sent while the page was being left, which only the browser layer sees. */
  recordLeaving(request: LeavingRequest, match: Match, delivered: boolean): void;
  /** The filter refused this request; a refused call is never a failed call of the store. */
  refused(request: Request): void;
}

/** A request the browser sent for a page while it was being left: what the browser layer reads of it. */
export interface LeavingRequest {
  readonly url: string;
  readonly method: string;
  readonly body: string | null;
  readonly contentType: string | null;
}

/** The part of CDP's `Fetch.requestPaused` the browser layer reads. */
interface PausedRequest {
  readonly requestId: string;
  readonly resourceType: string;
  readonly request: {
    readonly url: string;
    readonly method: string;
    readonly postData?: string;
    /** The body as base64 bytes; `postData` alone is lossy for a body that is not text. */
    readonly postDataEntries?: readonly { readonly bytes?: string }[];
    readonly headers: Readonly<Record<string, string>>;
  };
}

/** The headers a server framework reads as "treat this POST as another method". */
const OVERRIDE_HEADERS: readonly string[] = [
  "x-http-method-override",
  "x-http-method",
  "x-method-override",
];

const isWrite = (method: string): boolean => method !== "GET" && method !== "HEAD";

/** The body as text, or null when there is none, or when the bytes are not text. */
function textOf(bytes: Buffer | null): string | null {
  if (bytes === null) return null;
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return text.includes("\u0000") ? null : text;
  } catch {
    return null;
  }
}

/** What the guard is told about a write: its body, its type and whether it asks to be another method. */
function writeFacts(
  bytes: Buffer | null,
  headers: Readonly<Record<string, string>>,
): { body: string | null; contentType: string | null; methodOverride: boolean } {
  const named = Object.entries(headers).map(
    ([name, value]) => [name.toLowerCase(), value] as const,
  );
  return {
    body: textOf(bytes),
    contentType: named.find(([name]) => name === "content-type")?.[1] ?? null,
    methodOverride: named.some(([name]) => OVERRIDE_HEADERS.includes(name)),
  };
}

/**
 * One request, for telling the browser layer it was already judged. It holds everything the guard reads: an approval
 * whose own request never left (a page gave it up) must not carry another that the guard would judge differently.
 */
function writeKey(
  method: string,
  url: string,
  resourceType: string,
  facts: ReturnType<typeof writeFacts>,
  bytes: Buffer | null,
): string {
  return JSON.stringify([
    method,
    url,
    // The browser layer calls a `fetch` an XHR; to a guard they are the same thing, a script's request.
    resourceType === "xhr" ? "fetch" : resourceType,
    facts.contentType,
    facts.methodOverride,
    bytes === null ? null : createHash("sha256").update(bytes).digest("hex"),
  ]);
}

function pausedBytes(request: PausedRequest["request"]): Buffer | null {
  const entries = request.postDataEntries;
  if (entries !== undefined && entries.length > 0) {
    return Buffer.concat(entries.map((entry) => Buffer.from(entry.bytes ?? "", "base64")));
  }
  return request.postData === undefined ? null : Buffer.from(request.postData, "utf8");
}

/**
 * What the network does once the phase is payment-latched. `close` (the default, and every run) shuts it. `keep` leaves it
 * open for a watched journey's window (spec 010, research 24): the phase still refuses every action in the gate.
 */
export type AtPayment = "close" | "keep";

export interface RequestFilterOptions {
  readonly scope: SiteScope;
  /** The one page the tool drives; every other page in the context is refused. */
  readonly page: Page;
  /** The phase source; with `close`, the network latch closes once this reports payment-latched or beyond. */
  phases(): SafetyPhaseName;
  /** Bounded wait for the page to settle before the network latch closes. */
  readonly settleMs?: number;
  /** The signals' hooks; absent, the filter behaves exactly as before spec 008. */
  readonly signals?: FilterSignals;
  /** An extra caller-supplied rule asked before any request the filter would let go; absent, it is not consulted. */
  readonly guard?: RequestGuard;
  /** Absent means `close`. */
  readonly atPayment?: AtPayment;
  /**
   * Asked for a top-level navigation or a WebSocket that leaves the scope (spec 010, W-S7). True only after the person was
   * handed the window; absent, or false, the scope holds as before. Never asked for a pop-up or a second page.
   */
  readonly personMayLeave?: () => boolean;
}

export interface RequestFilter {
  readonly blocked: readonly BlockedRequest[];
  readonly networkClosed: boolean;
  /** Waits for the page to settle, then closes the network. Safe to call again. With `keep` it closes nothing. */
  latch(): Promise<void>;
}

/**
 * Refuses a `keep` session that a guard or a tracking send would make unsafe. A research guard needs the network
 * closed at the payment step, and a send would let tracking leave after it. Called before any browser starts.
 */
export function assertAtPaymentOptions(
  atPayment: AtPayment | undefined,
  parts: { readonly guard?: RequestGuard; readonly signals?: Pick<FilterSignals, "send"> },
): void {
  if (atPayment !== "keep") return;
  if (parts.guard !== undefined) {
    throw new RunError(
      "invalid_options",
      "atPayment keep cannot be combined with a request guard: a guarded visit closes the network at the payment step",
    );
  }
  if (parts.signals?.send === true) {
    throw new RunError(
      "invalid_options",
      "atPayment keep cannot send tracking: turn off send on the signals, a kept network never lets tracking out",
    );
  }
}

/** The browser context of a filtered run must always be created with these options. */
export const contextOptionsBlockingServiceWorkers = {
  serviceWorkers: "block",
} as const;

interface SocketPair {
  pageSide: WebSocketRoute;
  serverSide: WebSocketRoute;
}

function wsToHttpUrl(url: string): string {
  if (url.startsWith("wss://")) return `https://${url.slice("wss://".length)}`;
  if (url.startsWith("ws://")) return `http://${url.slice("ws://".length)}`;
  return url;
}

/**
 * The network half of the safety layers (research.md R5): refuses off-site
 * top-level navigation, every request from a second page or popup, and, once
 * the payment latch has settled, every non-GET request and every navigation,
 * closing WebSockets on both sides. Service workers must be blocked on the
 * context itself; the filter refuses to run where one is already active.
 */
export async function createRequestFilter(
  context: BrowserContext,
  options: RequestFilterOptions,
): Promise<RequestFilter> {
  assertAtPaymentOptions(options.atPayment, options);
  const { scope, page } = options;
  const settleMs = options.settleMs ?? DEFAULT_SETTLE_MS;
  // With `keep` the payment step closes nothing: the filter rules stay those of before the step.
  const keepsNetwork = options.atPayment === "keep";
  const personMayLeave = (): boolean => options.personMayLeave?.() === true;
  const blocked: BlockedRequest[] = [];
  const sockets = new Set<SocketPair>();
  let latching: Promise<void> | null = null;
  /** Tracking requests the page route let go, by method and address, not yet seen by the browser layer. */
  const sentByPage = new Map<string, number>();
  /**
   * Writes the page route asked the guard about and let go, not yet seen by the browser layer (spec 011): the guard is
   * asked once about a request, so that what it counts is counted once. A redirect's repeated request is another one.
   */
  const judgedByPage = new Map<string, number>();
  let networkClosed = false;

  if (context.serviceWorkers().length > 0) {
    throw new RunError(
      "invalid_options",
      "the browser context must be created with service workers blocked before a scan",
    );
  }
  context.on("serviceworker", (worker) => {
    record("service-worker", worker.url(), undefined);
  });

  function record(
    kind: BlockedRequestKind,
    url: string,
    method: string | undefined,
    reason?: string,
  ): void {
    // After the handover the window is the person's: no address is kept from it (spec 010, T097b item 4).
    const forget = personMayLeave() ? "" : url;
    // Without a reason the entry keeps today's exact shape.
    blocked.push(
      reason === undefined ? { kind, url: forget, method } : { kind, url: forget, method, reason },
    );
  }

  const phaseLatched = (): boolean =>
    !keepsNetwork && isAtLeast(options.phases(), "payment-latched");

  function startLatch(): Promise<void> {
    latching ??= (async () => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        await Promise.race([
          page.waitForLoadState("load").catch(() => undefined),
          new Promise<void>((resolve) => {
            timer = setTimeout(resolve, settleMs);
          }),
        ]);
      } finally {
        clearTimeout(timer);
      }
      networkClosed = true;
      const open = [...sockets];
      sockets.clear();
      for (const pair of open) {
        void pair.pageSide
          .close({ code: REFUSED_CLOSE_CODE, reason: "latched" })
          .catch(() => undefined);
        void pair.serverSide
          .close({ code: REFUSED_CLOSE_CODE, reason: "latched" })
          .catch(() => undefined);
      }
    })();
    return latching;
  }

  function allow(route: Route): void {
    void route.continue().catch(() => undefined);
  }

  function refuse(route: Route): void {
    options.signals?.refused(route.request());
    void route.abort().catch(() => undefined);
  }

  /**
   * The one door every request the filter would let go walks through. With no guard it is the old
   * `allow`, so behaviour is unchanged; with one, a reason (or a failing guard) refuses the request
   * and is recorded. `permit` never rejects, so the route handler may call it and move on.
   */
  async function permit(route: Route, request: Request, isTopDocument: boolean): Promise<void> {
    const guard = options.guard;
    if (guard === undefined) {
      allow(route);
      return;
    }
    const url = request.url();
    const method = request.method();
    const bytes = isWrite(method) ? request.postDataBuffer() : null;
    let reason: string | null;
    try {
      reason = await guard.check({
        url,
        method,
        resourceType: request.resourceType(),
        isTopDocument,
        ...(isWrite(method) ? writeFacts(bytes, request.headers()) : {}),
      });
    } catch {
      // A guard that fails must fail closed: the request goes nowhere.
      record("guard-refused", url, method, "guard_error");
      refuse(route);
      return;
    }
    if (reason === null) {
      if (isWrite(method)) {
        const facts = writeFacts(bytes, request.headers());
        const key = writeKey(method, url, request.resourceType(), facts, bytes);
        judgedByPage.set(key, (judgedByPage.get(key) ?? 0) + 1);
      }
      allow(route);
      return;
    }
    record("guard-refused", url, method, reason);
    refuse(route);
  }

  function handleRoute(route: Route): void {
    const request = route.request();
    const url = request.url();
    const method = request.method();
    if (request.serviceWorker() !== null) {
      record("service-worker", url, method);
      refuse(route);
      return;
    }
    let frame: Frame | null;
    try {
      frame = request.frame();
    } catch {
      // A navigation issued before its frame exists belongs to a new page or popup.
      record("second-page", url, method);
      refuse(route);
      return;
    }
    if (frame === null || frame.page() !== page) {
      record("second-page", url, method);
      refuse(route);
      return;
    }
    const latched = phaseLatched();
    if (latched) void startLatch();
    // A tracking request (spec 008) is recorded, then answered here (spec 010). It goes out
    // only with `send` on and the network open; after the latch it is still recorded (FR-014). A
    // top-level navigation is never tracking: the rules below decide it, as before.
    const signals = options.signals;
    const topDocument = request.resourceType() === "document" && frame === page.mainFrame();
    const tracking = signals === undefined || topDocument ? null : signals.matchTracking(url);
    if (signals !== undefined && tracking !== null) {
      const deliver = signals.send && !latched && !networkClosed;
      signals.recordTracking(request, tracking, deliver);
      if (deliver) {
        // The browser layer pauses it again on its way out: it is told this one is decided.
        const key = `${method} ${url}`;
        sentByPage.set(key, (sentByPage.get(key) ?? 0) + 1);
        allow(route);
      } else {
        const { status, headers, body } = localAnswer({
          resourceType: request.resourceType(),
          headers: request.headers(),
        });
        void route.fulfill({ status, headers: { ...headers }, body }).catch(() => undefined);
      }
      return;
    }
    // The settle wait lets a page load its totals; nothing may move the page or submit a form.
    if (latched && request.isNavigationRequest()) {
      if (frame === page.mainFrame() || method !== "GET") {
        record("latched-navigation", url, method);
        refuse(route);
        return;
      }
    }
    if (networkClosed) {
      if (request.isNavigationRequest()) {
        record("latched-navigation", url, method);
        refuse(route);
        return;
      }
      if (method !== "GET") {
        record("latched-request", url, method);
        refuse(route);
        return;
      }
      void permit(route, request, false);
      return;
    }
    if (request.resourceType() === "document" && frame === page.mainFrame()) {
      if (scope.allows(url) || personMayLeave()) {
        void permit(route, request, true);
        return;
      }
      record("off-site-navigation", url, method);
      refuse(route);
      return;
    }
    void permit(route, request, false);
  }

  function handleSocket(ws: WebSocketRoute): void {
    const url = ws.url();
    if (options.guard?.refuseSockets === true) {
      // The guard's socket rule comes first: no other rule decides a socket the guard refuses.
      record("guard-refused", url, undefined, "socket");
      void ws.close({ code: REFUSED_CLOSE_CODE, reason: "socket" }).catch(() => undefined);
      return;
    }
    if (!scope.allows(wsToHttpUrl(url)) && !personMayLeave()) {
      record("off-site-socket", url, undefined);
      void ws.close({ code: REFUSED_CLOSE_CODE, reason: "off-site" }).catch(() => undefined);
      return;
    }
    if (phaseLatched()) void startLatch();
    if (networkClosed || phaseLatched()) {
      record("latched-socket", url, undefined);
      void ws.close({ code: REFUSED_CLOSE_CODE, reason: "latched" }).catch(() => undefined);
      return;
    }
    let serverSide: WebSocketRoute;
    try {
      serverSide = ws.connectToServer();
    } catch {
      void ws.close({ code: REFUSED_CLOSE_CODE, reason: "unavailable" }).catch(() => undefined);
      return;
    }
    const pair: SocketPair = { pageSide: ws, serverSide };
    sockets.add(pair);
    ws.onClose(() => {
      sockets.delete(pair);
      void pair.serverSide.close().catch(() => undefined);
    });
    serverSide.onClose(() => {
      sockets.delete(pair);
      void pair.pageSide.close().catch(() => undefined);
    });
  }

  /**
   * A request sent while a page is being left (a `pagehide` beacon, a keepalive fetch) outlives its
   * page: the browser sends it, and no page route sees it. The browser layer pauses what the browser
   * itself sends, so these meet the same rules: a tracking request is recorded and answered here unless
   * it may go, and nothing is sent once the network is closed. A navigation is the page route's.
   */
  async function handleLeaving(browserSession: CDPSession, paused: PausedRequest): Promise<void> {
    const { url, method } = paused.request;
    const pass = (): Promise<unknown> =>
      browserSession.send("Fetch.continueRequest", { requestId: paused.requestId });
    const fail = (): Promise<unknown> =>
      browserSession.send("Fetch.failRequest", {
        requestId: paused.requestId,
        errorReason: "BlockedByClient",
      });
    const answer = (): Promise<unknown> => {
      const { status, headers, body } = localAnswer({
        resourceType: paused.resourceType.toLowerCase(),
        headers: paused.request.headers,
      });
      return browserSession.send("Fetch.fulfillRequest", {
        requestId: paused.requestId,
        responseCode: status,
        responseHeaders: Object.entries(headers).map(([name, value]) => ({ name, value })),
        body: body.toString("base64"),
      });
    };
    if (paused.resourceType === "Document") {
      await pass();
      return;
    }
    const latched = phaseLatched();
    const key = `${method} ${url}`;
    const sent = sentByPage.get(key) ?? 0;
    if (sent > 0) {
      // The page route recorded and let this one go; it was not sent while a page was left.
      if (sent === 1) sentByPage.delete(key);
      else sentByPage.set(key, sent - 1);
      await (latched || networkClosed ? fail() : pass());
      return;
    }
    const signals = options.signals;
    const tracking = signals === undefined ? null : signals.matchTracking(url);
    if (signals !== undefined && tracking !== null) {
      const deliver = signals.send && !latched && !networkClosed;
      const headers = paused.request.headers;
      const contentType =
        Object.entries(headers).find(([name]) => name.toLowerCase() === "content-type")?.[1] ??
        null;
      signals.recordLeaving(
        { url, method, body: paused.request.postData ?? null, contentType },
        tracking,
        deliver,
      );
      await (deliver ? pass() : answer());
      return;
    }
    if ((latched || networkClosed) && method !== "GET") {
      record("latched-request", url, method);
      await fail();
      return;
    }
    // A request sent while a page is being left never met the page route, so the guard sees it here:
    // a pagehide POST beacon must be refused by the same rule that refuses it in the page.
    const guard = options.guard;
    const bytes = isWrite(method) ? pausedBytes(paused.request) : null;
    if (guard !== undefined && isWrite(method)) {
      const facts = writeFacts(bytes, paused.request.headers);
      const judged = writeKey(method, url, paused.resourceType.toLowerCase(), facts, bytes);
      const count = judgedByPage.get(judged) ?? 0;
      if (count > 0) {
        // The page route asked the guard about this one; it is not a second request.
        if (count === 1) judgedByPage.delete(judged);
        else judgedByPage.set(judged, count - 1);
        await pass();
        return;
      }
    }
    if (guard !== undefined) {
      let reason: string | null;
      try {
        reason = await guard.check({
          url,
          method,
          resourceType: paused.resourceType.toLowerCase(),
          isTopDocument: false,
          ...(isWrite(method) ? writeFacts(bytes, paused.request.headers) : {}),
        });
      } catch {
        record("guard-refused", url, method, "guard_error");
        await fail();
        return;
      }
      if (reason !== null) {
        record("guard-refused", url, method, reason);
        await fail();
        return;
      }
    }
    await pass();
  }

  const browser = context.browser();
  if (browser !== null) {
    const browserSession = await browser.newBrowserCDPSession();
    browserSession.on("Fetch.requestPaused", (paused: PausedRequest) => {
      void handleLeaving(browserSession, paused).catch(() => undefined);
    });
    await browserSession.send("Fetch.enable", { patterns: [{ urlPattern: "*" }] });
  }
  await context.route("**/*", handleRoute);
  await context.routeWebSocket(() => true, handleSocket);

  return {
    get blocked(): readonly BlockedRequest[] {
      return blocked;
    },
    get networkClosed(): boolean {
      return networkClosed;
    },
    latch: () => (keepsNetwork ? Promise.resolve() : startLatch()),
  };
}
