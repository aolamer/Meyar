import type { CDPSession, Page } from "playwright";
import { type BrowserSession, createBrowserSession } from "../browser/session.js";
import type { SiteScope } from "../safety/scope.js";
import { RunError } from "../scan/errors.js";
import type { WebSignals } from "../signals/web.js";
import { WebSurface } from "../surface/web.js";

// Spec 010 (US8, W-S1, W-S5, W-S7, W-S8): the window a person watches. Before the handover Meyar walks it, as a run does, with
// no network kept open at the payment step. The handover ends Meyar's ability to act for good; after it the window has no
// page, no surface and no action, only an end.

/** The minutes a watched window is open when the command gives none. */
export const WATCH_MINUTES = 15;
/** The longest a watched window may stay open, in minutes. */
export const MAX_WATCH_MINUTES = 30;

const MS_PER_MINUTE = 60_000;
const SIGN_ID = "meyar-sign-host";
// The sign's words. Nothing about payment or orders: the payment detector reads the page's words.
const SIGN_WORDS = {
  meyar: ["معيار يعمل الآن. لا تضغط شيئًا.", "Meyar is working. Please do not press anything."],
  person: [
    "دورك الآن. معيار يراقب ولا يضغط شيئًا.",
    "Your turn. Meyar is watching and presses nothing.",
  ],
} as const;

/**
 * The sign's script. It runs in its own world, reads nothing from the page, and draws in the main frame only, once the
 * document has an element to hold it. The badge is a closed shadow root with no pointer events, so a press reaches the
 * control under it, and its styles are set through the element's style object, since a page's policy blocks style text.
 */
export function signScript(turn: "meyar" | "person"): string {
  const words = JSON.stringify(SIGN_WORDS[turn]);
  return `(function () {
  if (window.top !== window) return;
  var WORDS = ${words};
  function draw() {
    var root = document.documentElement;
    if (!root) { setTimeout(draw, 10); return; }
    var earlier = document.getElementById(${JSON.stringify(SIGN_ID)});
    if (earlier) earlier.remove();
    var host = document.createElement("div");
    host.id = ${JSON.stringify(SIGN_ID)};
    host.setAttribute("aria-hidden", "true");
    var hostStyle = host.style;
    hostStyle.setProperty("position", "fixed");
    hostStyle.setProperty("inset-inline-end", "8px");
    hostStyle.setProperty("inset-block-end", "8px");
    hostStyle.setProperty("z-index", "2147483647");
    hostStyle.setProperty("pointer-events", "none");
    var shadow = host.attachShadow({ mode: "closed" });
    var box = document.createElement("div");
    var boxStyle = box.style;
    boxStyle.setProperty("background", "#1f2937");
    boxStyle.setProperty("color", "#ffffff");
    boxStyle.setProperty("font", "14px/1.4 sans-serif");
    boxStyle.setProperty("padding", "8px 12px");
    boxStyle.setProperty("border-radius", "8px");
    boxStyle.setProperty("max-width", "280px");
    boxStyle.setProperty("pointer-events", "none");
    for (var i = 0; i < WORDS.length; i++) {
      var line = document.createElement("p");
      line.textContent = WORDS[i];
      line.style.setProperty("margin", "0");
      line.style.setProperty("direction", i === 0 ? "rtl" : "ltr");
      box.appendChild(line);
    }
    shadow.appendChild(box);
    root.appendChild(host);
  }
  draw();
})();`;
}

export interface WatchSessionOptions {
  readonly scope: SiteScope;
  readonly startUrl: string;
  readonly version: string;
  /** Refused when it sends (assertAtPaymentOptions does that). */
  readonly signals: WebSignals;
  readonly sandbox?: boolean;
  /** True by default: a person must see the window. Tests pass false. */
  readonly headed?: boolean;
  /** Tests only: the stand-in's way in. The command line never sets it. */
  readonly launchArgs?: readonly string[];
}

export interface WatchEnd {
  readonly how: "closed" | "time_limit";
  /** The main frame showed a page outside the scope after the handover. */
  readonly leftStore: boolean;
  /** The main frame showed the store again after that. */
  readonly cameBack: boolean;
  readonly popupsRefused: number;
}

/** After the handover. It has no page, no surface and no action: only its end. */
export interface WatchedWindow {
  readonly ended: Promise<WatchEnd>;
  close(): Promise<void>;
}

export interface WatchSession {
  /** For the walk, before the handover. */
  readonly surface: WebSurface;
  giveToPerson(options: {
    readonly minutes: number;
    readonly signal?: AbortSignal;
  }): Promise<WatchedWindow>;
  close(): Promise<void>;
}

/** Opens the watched window on the start address, with the network kept at the payment step. */
export async function openWatchSession(options: WatchSessionOptions): Promise<WatchSession> {
  const session = await createBrowserSession({
    scope: options.scope,
    startUrl: options.startUrl,
    productName: "meyar",
    productVersion: options.version,
    ...(options.sandbox === undefined ? {} : { sandbox: options.sandbox }),
    headed: options.headed ?? true,
    ...(options.launchArgs === undefined ? {} : { launchArgs: options.launchArgs }),
    signals: options.signals,
    atPayment: "keep",
    ownInterrupt: true,
  });
  try {
    // Meyar's own sign is drawn on every page from the first one, in a world of its own (T097b item 3).
    const window = await attachWindow(session, { scope: options.scope });
    await session.goto(options.startUrl);
    return window;
  } catch (error) {
    await session.close().catch(() => undefined);
    throw error;
  }
}

/** What a window needs beside its session: the scope its pages are held to, and the surface the walk reads them with. */
export interface AttachOptions {
  readonly scope: SiteScope;
  /** The surface the walk before the handover acts on. Absent: a new one is made over the session. */
  readonly surface?: WebSurface;
}

/**
 * Draws Meyar's sign on the session's pages and returns the window over them (spec 010, live handover). It is the same
 * window `openWatchSession` makes, for a session the caller already opened; the caller owns the session until the handover.
 */
export async function attachWindow(
  session: BrowserSession,
  options: AttachOptions,
): Promise<WatchSession> {
  const sign = await SignHolder.open(session.page, "meyar");
  return new WatchWindowSession(
    session,
    options.scope,
    sign,
    options.surface ?? new WebSurface(session),
  );
}

/** The sign's script in the page's own world: a new script replaces the one that was there before it. */
class SignHolder {
  #identifier: string;
  readonly #cdp: CDPSession;

  private constructor(cdp: CDPSession, identifier: string) {
    this.#cdp = cdp;
    this.#identifier = identifier;
  }

  static async open(page: Page, turn: "meyar" | "person"): Promise<SignHolder> {
    const cdp = await page.context().newCDPSession(page);
    // A session scripts new documents only once its Page domain is on.
    await cdp.send("Page.enable");
    const { identifier } = await cdp.send("Page.addScriptToEvaluateOnNewDocument", {
      source: signScript(turn),
      worldName: "meyar-sign",
      runImmediately: true,
    });
    return new SignHolder(cdp, identifier);
  }

  async replace(turn: "meyar" | "person"): Promise<void> {
    await this.#cdp.send("Page.removeScriptToEvaluateOnNewDocument", {
      identifier: this.#identifier,
    });
    const { identifier } = await this.#cdp.send("Page.addScriptToEvaluateOnNewDocument", {
      source: signScript(turn),
      worldName: "meyar-sign",
      runImmediately: true,
    });
    this.#identifier = identifier;
  }

  async detach(): Promise<void> {
    await this.#cdp.detach().catch(() => undefined);
  }
}

class WatchWindowSession implements WatchSession {
  readonly surface: WebSurface;
  readonly #session: BrowserSession;
  readonly #sign: SignHolder;
  readonly #ended: Promise<WatchEnd>;
  #resolveEnded: (end: WatchEnd) => void = () => undefined;
  #handed = false;
  #finished = false;
  #leftStore = false;
  #cameBack = false;
  #timer: ReturnType<typeof setTimeout> | undefined;
  #signal: AbortSignal | undefined;
  readonly #onAbort = (): void => {
    void this.#finish("closed");
  };

  constructor(session: BrowserSession, scope: SiteScope, sign: SignHolder, surface: WebSurface) {
    this.#session = session;
    this.#sign = sign;
    this.surface = surface;
    this.#ended = new Promise<WatchEnd>((resolve) => {
      this.#resolveEnded = resolve;
    });
    // Closed by the person, or by the browser going away: the window ends at once.
    session.onWindowGone(() => {
      void this.#finish("closed");
    });
    session.page.on("framenavigated", (frame) => {
      if (!this.#handed || frame !== session.page.mainFrame()) return;
      const url = frame.url();
      if (!/^https?:/u.test(url)) return;
      if (scope.allows(url)) {
        if (this.#leftStore) this.#cameBack = true;
      } else {
        this.#leftStore = true;
      }
    });
  }

  async giveToPerson(options: {
    readonly minutes: number;
    readonly signal?: AbortSignal;
  }): Promise<WatchedWindow> {
    if (this.#handed || this.#finished) {
      throw new RunError(
        "invalid_options",
        "the window was already handed over: a handover happens once",
      );
    }
    if (!(options.minutes > 0 && options.minutes <= MAX_WATCH_MINUTES)) {
      throw new RunError(
        "invalid_options",
        `a watched window stays open for more than 0 and at most ${MAX_WATCH_MINUTES} minutes; pass minutes in that range`,
      );
    }
    // First the ability to act ends, on whichever page the window is; then the sign changes; then the clock starts.
    this.#session.handOver();
    this.#handed = true;
    await this.#sign.replace("person");
    this.#timer = setTimeout(() => {
      void this.#finish("time_limit");
    }, options.minutes * MS_PER_MINUTE);
    if (options.signal !== undefined) {
      this.#signal = options.signal;
      if (options.signal.aborted) this.#onAbort();
      else options.signal.addEventListener("abort", this.#onAbort, { once: true });
    }
    return Object.freeze({
      ended: this.#ended,
      close: async (): Promise<void> => {
        await this.#finish("closed");
      },
    });
  }

  async close(): Promise<void> {
    await this.#finish("closed");
  }

  /** Ends the window once: the browser is closed before `ended` resolves. A second call does nothing. */
  async #finish(how: "closed" | "time_limit"): Promise<void> {
    if (this.#finished) return;
    this.#finished = true;
    if (this.#timer !== undefined) clearTimeout(this.#timer);
    this.#signal?.removeEventListener("abort", this.#onAbort);
    const popupsRefused = this.#session.popupsRefused;
    await this.#sign.detach();
    await this.#session.close();
    this.#resolveEnded({
      how,
      leftStore: this.#leftStore,
      cameBack: this.#cameBack,
      popupsRefused,
    });
  }
}
