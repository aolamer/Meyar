import { createRequire } from "node:module";
import { type Browser, type BrowserContext, chromium, type Page, type Response } from "playwright";
import { type DetectionResult, detectPayment } from "../safety/payment-detect.js";
import { isAtLeast, PhaseController } from "../safety/phases.js";
import { installRedirectGuard, type RedirectGuard } from "../safety/redirect-guard.js";
import {
  type AtPayment,
  assertAtPaymentOptions,
  contextOptionsBlockingServiceWorkers,
  createRequestFilter,
  type RequestFilter,
  type RequestGuard,
} from "../safety/request-filter.js";
import type { SiteScope } from "../safety/scope.js";
import { RunError } from "../scan/errors.js";
import type { WebSignals } from "../signals/web.js";
import {
  type PersonaRecord,
  personaContextOptions,
  personaLaunchArgs,
  verifyPersona,
  type WebPersona,
} from "./persona.js";
import { installPromptRecording, type PromptRecord, PromptRecorder } from "./prompts.js";
import { startErrorMessage } from "./start-error.js";

export interface BrowserSessionOptions {
  readonly scope: SiteScope;
  /** The address the scan starts from. Only code may navigate; navigators have no way to call this. */
  readonly startUrl: string;
  readonly productName: string;
  readonly productVersion: string;
  /** The Chromium sandbox stays on. `false` needs an explicit choice of the caller. */
  readonly sandbox?: boolean;
  readonly headed?: boolean;
  /** Bounded wait before the network latch closes, passed to the request filter. */
  readonly settleMs?: number;
  /** The conditions to set and read back before any page is visited; the default browser conditions when absent. */
  readonly persona?: WebPersona;
  /** The run's signals (spec 008): listeners on the page and the request filter's tracking hooks. */
  readonly signals?: WebSignals;
  /**
   * An extra caller-supplied rule asked before any request the filter would let go (spec 009's research
   * visit passes one); absent, the filter behaves exactly as before. Fails closed on a guard error.
   */
  readonly guard?: RequestGuard;
  /**
   * Replaces the `productName/productVersion` tail of the context's user agent with this text, joined
   * to the browser's own default by one space (spec 009: the visit announces itself as `Meyar/<version>`).
   * Absent, the tail is `productName/productVersion`, as always.
   */
  readonly userAgentSuffix?: string;
  /** Extra command-line arguments for `chromium.launch` (spec 009: the tests' host-resolver rule). */
  readonly launchArgs?: readonly string[];
  /**
   * The only way out for this browser's traffic (spec 011: a research visit's egress point). Absent, the browser connects
   * for itself, as every run of the user's own store does.
   */
  readonly proxy?: {
    readonly server: string;
    readonly username: string;
    readonly password: string;
  };
  /**
   * Counts the page's permission requests (spec 010) by wrapping the page's permission functions. On by
   * default; a research visit passes false, because a page could see the wrapping.
   */
  readonly recordPrompts?: boolean;
  /**
   * What the network does at the payment step (spec 010, research 24). `close`, the default, is every run; `keep` is
   * the window of a watched journey, handed over with `handOver()`. Refused with a guard, or with signals that send.
   */
  readonly atPayment?: AtPayment;
  /**
   * The caller handles Ctrl+C itself (spec 010, W-S8). Absent, the browser library closes the browser and ends the program
   * on it, which would lose the report of a watched window.
   */
  readonly ownInterrupt?: boolean;
}

/**
 * Whether the person was handed the window (spec 010, W-S7). Only `handOver()` sets it; the request filter and the redirect
 * guard read it through `personMayLeave`, and the dialog handler reads it on every message box.
 */
class Handover {
  #done = false;

  get done(): boolean {
    return this.#done;
  }

  mark(): void {
    this.#done = true;
  }
}

export type BlockedNavigationVia = "request-filter" | "redirect-guard";

export interface BlockedNavigation {
  readonly url: string;
  readonly via: BlockedNavigationVia;
  /** The URL that answered with the redirect; only the redirect guard records it. */
  readonly from: string | null;
  readonly status: number | null;
}

/** The version of the Playwright in use, whose browser is the one to install. */
function playwrightVersion(): string {
  const require = createRequire(import.meta.url);
  return (require("playwright/package.json") as { version: string }).version;
}

const SAFETY_INSTALL_UNAVAILABLE =
  "The browser safety layers could not be installed, so no page was visited.";

async function browserUserAgent(browser: Browser): Promise<string> {
  const probe = await browser.newContext();
  try {
    const page = await probe.newPage();
    return await page.evaluate(() => navigator.userAgent);
  } finally {
    await probe.close().catch(() => undefined);
  }
}

/**
 * The one browser session of a scan. It owns the page the tool drives, the
 * safety layers around it and the phase controller. Everything a navigator
 * needs is exposed; goto is for the code that starts the scan, never for a
 * navigator. Dialogs are dismissed, never accepted.
 */
const PROXY_ONLY_ARGS: readonly string[] = [
  "--proxy-bypass-list=<-loopback>",
  "--force-webrtc-ip-handling-policy=disable_non_proxied_udp",
];

export class BrowserSession {
  readonly page: Page;
  readonly scope: SiteScope;
  readonly phaseController: PhaseController;
  readonly startUrl: string;
  /** The persona the browser was set to and read back as; null when the session has no persona. */
  readonly persona: PersonaRecord | null;
  /** The run's signals, or null when the session records none. */
  readonly signals: WebSignals | null;
  readonly #browser: Browser;
  readonly #prompts: PromptRecorder;
  readonly #context: BrowserContext;
  readonly #filter: RequestFilter;
  readonly #guard: RedirectGuard;
  readonly #atPayment: AtPayment;
  readonly #handover: Handover;
  #closed = false;

  /** Every response of every page of the session, as it arrives. */
  watchResponses(listener: (response: Response) => void): void {
    this.#context.on("response", listener);
  }

  constructor(parts: {
    browser: Browser;
    context: BrowserContext;
    page: Page;
    filter: RequestFilter;
    guard: RedirectGuard;
    scope: SiteScope;
    phases: PhaseController;
    startUrl: string;
    persona: PersonaRecord | null;
    signals?: WebSignals | null;
    prompts?: PromptRecorder;
    atPayment: AtPayment;
    handover?: Handover;
  }) {
    this.#browser = parts.browser;
    this.#atPayment = parts.atPayment;
    this.#handover = parts.handover ?? new Handover();
    this.#prompts = parts.prompts ?? new PromptRecorder();
    this.#context = parts.context;
    this.page = parts.page;
    this.#filter = parts.filter;
    this.#guard = parts.guard;
    this.scope = parts.scope;
    this.phaseController = parts.phases;
    this.startUrl = parts.startUrl;
    this.persona = parts.persona;
    this.signals = parts.signals ?? null;
    this.page.on("dialog", (dialog) => {
      this.#prompts.recordDialog(dialog.type());
      // After the handover the message box is the person's: it is neither accepted nor dismissed here.
      if (this.#handover.done) return;
      void dialog.dismiss().catch(() => undefined);
    });
  }

  /** Message boxes and permission requests since the session began, by type; never their text. */
  get prompts(): PromptRecord {
    return this.#prompts.snapshot();
  }

  /** Off-site top-level navigations the request filter and the redirect guard refused. */
  get blockedNavigations(): readonly BlockedNavigation[] {
    const refused = this.#filter.blocked
      .filter((entry) => entry.kind === "off-site-navigation")
      .map(
        (entry): BlockedNavigation => ({
          url: entry.url,
          via: "request-filter",
          from: null,
          status: null,
        }),
      );
    const redirected = this.#guard.blocked.map(
      (entry): BlockedNavigation => ({
        url: entry.url,
        via: "redirect-guard",
        from: entry.from,
        status: entry.status,
      }),
    );
    return [...refused, ...redirected];
  }

  /**
   * Whether Meyar may still act on the page. False for a kept window once the phase is payment-latched; a run's session
   * is always true here, because its gate and its shut network hold instead.
   */
  get mayAct(): boolean {
    return !(
      this.#atPayment === "keep" && isAtLeast(this.phaseController.current, "payment-latched")
    );
  }

  /** Off-site pop-ups and second pages the request filter refused, since the session began. */
  get popupsRefused(): number {
    return this.#filter.blocked.filter((entry) => entry.kind === "second-page").length;
  }

  /** Runs `listener` once when the driven page closes or the browser goes away. Used by watch/ only. */
  onWindowGone(listener: () => void): void {
    this.page.once("close", listener);
    this.#browser.once("disconnected", listener);
  }

  /** Navigates the driven page. Only the code that runs the scan calls this. */
  async goto(url: string): Promise<void> {
    // With `close` the shut network refuses this. With `keep` it is open for the person, so it is refused here.
    if (!this.mayAct) {
      throw new RunError("invalid_options", "no page is opened by Meyar after the payment step");
    }
    await this.page.goto(url);
  }

  /**
   * Runs the payment and checkout detectors on the current page. When the
   * phase has become payment-latched, waits for the request filter's settle
   * period before returning, so nothing is sent after the network closes.
   */
  async checkPayment(): Promise<DetectionResult> {
    const detection = await detectPayment(this.page, this.phaseController);
    // With `keep` the payment step closes nothing, so there is no settle wait and no latch to record.
    if (isAtLeast(this.phaseController.current, "payment-latched") && this.#atPayment === "close") {
      await this.#filter.latch();
      this.signals?.latch();
    }
    return detection;
  }

  /**
   * Hands the window to a person (spec 010, W-S1): the phase goes to payment-latched at once, even on the first page, so
   * every action is refused from then on. Only a session created with `atPayment: "keep"` can be handed over. Nothing here
   * can undo it, and the phase controller never goes back.
   */
  handOver(): void {
    if (this.#atPayment !== "keep") {
      throw new RunError(
        "invalid_options",
        'handOver needs a session created with atPayment: "keep"; a run closes the network at the payment step instead',
      );
    }
    this.phaseController.advanceTo("payment-latched");
    this.#handover.mark();
    this.signals?.handedOver();
  }

  /** Closes the safety layers, the context and the browser. Safe to call again. */
  async close(): Promise<void> {
    if (this.#closed) return;
    this.#closed = true;
    // A store that never answered leaves its request open, and the browser then answers none of these: each has its own
    // limit, so that a run always ends with its report. Closing the browser ends what the first two left.
    await within(this.#guard.close(), 3_000);
    await within(this.#context.close(), 3_000);
    await within(this.#browser.close(), 10_000);
  }
}

/** Waits for the work, its failure included, but never longer than the limit. */
async function within(work: Promise<unknown>, limitMs: number): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, limitMs);
  });
  await Promise.race([work.catch(() => undefined), limit]);
  clearTimeout(timer);
}

/**
 * Opens the browser with the Chromium sandbox taken from the options, and
 * installs the request filter and the redirect guard before any navigation.
 * A sandbox that cannot start, or a safety layer that fails to install,
 * aborts the session with a RunError; the browser is never retried without
 * the sandbox.
 */
export async function createBrowserSession(
  options: BrowserSessionOptions,
): Promise<BrowserSession> {
  // Refused before any browser starts, so the refusal is not mistaken for a safety layer that failed to install.
  assertAtPaymentOptions(options.atPayment, options);
  const atPayment = options.atPayment ?? "close";
  const sandbox = options.sandbox ?? true;
  const headed = options.headed ?? false;
  // The caller's arguments win when both are given; a research visit passes no persona, so its
  // arguments land here alone and an ordinary run keeps exactly the persona's arguments.
  const ownArgs = options.launchArgs ?? personaLaunchArgs(options.persona);
  // Behind a proxy nothing may go round it: not the loopback, which Chromium leaves out by default, and not WebRTC's UDP.
  const launchArgs =
    options.proxy === undefined ? ownArgs : [...(ownArgs ?? []), ...PROXY_ONLY_ARGS];
  let browser: Browser;
  try {
    browser = await chromium.launch({
      chromiumSandbox: sandbox,
      headless: !headed,
      ...(options.ownInterrupt === true ? { handleSIGINT: false } : {}),
      ...(options.proxy === undefined ? {} : { proxy: { ...options.proxy } }),
      // Playwright's option wants a mutable array; the caller may hand a readonly one.
      ...(launchArgs === undefined ? {} : { args: [...launchArgs] }),
    });
  } catch (error) {
    throw new RunError(
      "prerequisite_missing",
      startErrorMessage(error, { sandbox, version: playwrightVersion() }),
    );
  }

  let context: BrowserContext | undefined;
  try {
    const defaultAgent = await browserUserAgent(browser);
    const userAgent =
      options.userAgentSuffix === undefined
        ? `${defaultAgent} ${options.productName}/${options.productVersion}`
        : `${defaultAgent} ${options.userAgentSuffix}`;
    const base = {
      ...contextOptionsBlockingServiceWorkers,
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      locale: "ar-SA",
      acceptDownloads: false,
      userAgent,
    };
    context = await browser.newContext(
      options.persona === undefined ? base : { ...base, ...personaContextOptions(options.persona) },
    );
    const prompts = new PromptRecorder();
    // Before the first page and navigation, so every page script sees the wrapped functions or none.
    if (options.recordPrompts ?? true) {
      await installPromptRecording(context, prompts, options.scope);
    }
    const page = await context.newPage();
    const phases = new PhaseController();
    const handover = new Handover();
    let filter: RequestFilter;
    let guard: RedirectGuard;
    try {
      filter = await createRequestFilter(context, {
        scope: options.scope,
        page,
        phases: () => phases.current,
        settleMs: options.settleMs,
        atPayment,
        personMayLeave: () => handover.done,
        ...(options.signals === undefined ? {} : { signals: options.signals }),
        ...(options.guard === undefined ? {} : { guard: options.guard }),
      });
      guard = await installRedirectGuard(context, page, options.scope, () => handover.done);
    } catch {
      await context.close().catch(() => undefined);
      await browser.close().catch(() => undefined);
      throw new RunError("prerequisite_missing", SAFETY_INSTALL_UNAVAILABLE);
    }
    // Read on the blank page, before any navigation: a refused persona never sees a site.
    const persona =
      options.persona === undefined ? null : await verifyPersona(page, options.persona);
    // Attached after the persona is read on the blank page, before the first navigation.
    options.signals?.attach(page);
    return new BrowserSession({
      browser,
      context,
      page,
      filter,
      guard,
      scope: options.scope,
      phases,
      startUrl: options.startUrl,
      persona,
      signals: options.signals ?? null,
      prompts,
      atPayment,
      handover,
    });
  } catch (error) {
    if (context !== undefined) await context.close().catch(() => undefined);
    await browser.close().catch(() => undefined);
    throw error;
  }
}
