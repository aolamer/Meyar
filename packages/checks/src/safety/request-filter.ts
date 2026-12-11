import type { BrowserContext, Frame, Page, Request, Route, WebSocketRoute } from "playwright";
import { RunError } from "../scan/errors.js";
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
  | "service-worker";

export interface BlockedRequest {
  readonly kind: BlockedRequestKind;
  readonly url: string;
  readonly method: string | undefined;
}

/**
 * The signals' two hooks (spec 008). The filter decides; the hooks only record. A tracking request
 * is recorded, then refused the way an ad blocker refuses it, unless `send` is on and the network
 * is still open.
 */
export interface FilterSignals<Match extends object = object> {
  /** True only when the profile sends tracking requests on a stage that is not live, not in audit mode. */
  readonly send: boolean;
  /** The tracking endpoint the address belongs to, or null. Reads the address only. */
  matchTracking(url: string): Match | null;
  recordTracking(request: Request, match: Match, delivered: boolean): void;
  /** The filter refused this request; a refused call is never a failed call of the store. */
  refused(request: Request): void;
}

export interface RequestFilterOptions {
  readonly scope: SiteScope;
  /** The one page the tool drives; every other page in the context is refused. */
  readonly page: Page;
  /** The phase source; the network latch closes once this reports payment-latched or beyond. */
  phases(): SafetyPhaseName;
  /** Bounded wait for the page to settle before the network latch closes. */
  readonly settleMs?: number;
  /** The signals' hooks; absent, the filter behaves exactly as before spec 008. */
  readonly signals?: FilterSignals;
}

export interface RequestFilter {
  readonly blocked: readonly BlockedRequest[];
  readonly networkClosed: boolean;
  /** Waits for the page to settle, then closes the network. Safe to call again. */
  latch(): Promise<void>;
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
  const { scope, page } = options;
  const settleMs = options.settleMs ?? DEFAULT_SETTLE_MS;
  const blocked: BlockedRequest[] = [];
  const sockets = new Set<SocketPair>();
  let latching: Promise<void> | null = null;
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

  function record(kind: BlockedRequestKind, url: string, method: string | undefined): void {
    blocked.push({ kind, url, method });
  }

  const phaseLatched = (): boolean => isAtLeast(options.phases(), "payment-latched");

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
    // A tracking request (spec 008) is recorded, then refused as a blocker refuses it. It goes out
    // only with `send` on and the network open; after the latch it is still recorded (FR-014). A
    // top-level navigation is never tracking: the rules below decide it, as before.
    const signals = options.signals;
    const topDocument = request.resourceType() === "document" && frame === page.mainFrame();
    const tracking = signals === undefined || topDocument ? null : signals.matchTracking(url);
    if (signals !== undefined && tracking !== null) {
      const deliver = signals.send && !latched && !networkClosed;
      signals.recordTracking(request, tracking, deliver);
      if (deliver) {
        allow(route);
      } else {
        void route.abort("blockedbyclient").catch(() => undefined);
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
      allow(route);
      return;
    }
    if (request.resourceType() === "document" && frame === page.mainFrame()) {
      if (scope.allows(url)) {
        allow(route);
        return;
      }
      record("off-site-navigation", url, method);
      refuse(route);
      return;
    }
    allow(route);
  }

  function handleSocket(ws: WebSocketRoute): void {
    const url = ws.url();
    if (!scope.allows(wsToHttpUrl(url))) {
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

  await context.route("**/*", handleRoute);
  await context.routeWebSocket(() => true, handleSocket);

  return {
    get blocked(): readonly BlockedRequest[] {
      return blocked;
    },
    get networkClosed(): boolean {
      return networkClosed;
    },
    latch: () => startLatch(),
  };
}
