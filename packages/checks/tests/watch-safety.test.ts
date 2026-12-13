import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { type Browser, chromium, type Page } from "playwright";
import { describe, expect, it } from "vitest";
import {
  BANK_CARD_NUMBER,
  BANK_CODE_FIELD,
  BANK_NAME,
} from "../../../fixtures/demo-store/src/other-site.js";
import { TEST_CARDS } from "../../../fixtures/demo-store/src/sandbox.js";
import { startDemoStore } from "../../../fixtures/demo-store/src/server.js";
import { detectPayment } from "../src/safety/payment-detect.js";
import { PhaseController } from "../src/safety/phases.js";
import { createSiteScope } from "../src/safety/scope.js";
import { RunError } from "../src/scan/errors.js";
import { SignalRecorder } from "../src/signals/recorder.js";
import type { TrackingEndpoint } from "../src/signals/types.js";
import { WebSignals } from "../src/signals/web.js";
import type { Handle } from "../src/surface/surface.js";
import {
  MAX_WATCH_MINUTES,
  openWatchSession,
  type WatchEnd,
  type WatchedWindow,
  type WatchSession,
} from "../src/watch/session.js";

// Spec 010 (US8, W-S1, W-S5, W-S7, W-S8): the watched window in a real browser. The person is a stand-in: the browser starts
// with a remote debugging port, and a second client connects over CDP and presses what a person would press. The product
// gets no hook for it.

const TIMEOUT = 60_000;
const ADDRESS = {
  fullName: "أحمد",
  buildingNumber: "1234",
  street: "شارع",
  district: "حي",
  city: "الرياض",
  postalCode: "12345",
  additionalNumber: "5678",
  mobile: "0500000000",
};
// The store's own tags: the GA4 and Meta requests Meyar must answer itself, so that none reaches the sink.
const TAG_ENDPOINTS: readonly TrackingEndpoint[] = [
  { id: "ga4", platform: "ga4", hosts: ["127.0.0.1"], paths: ["/g/collect"], format: "ga4" },
  { id: "meta", platform: "meta", hosts: ["127.0.0.1"], paths: ["/tr"], format: "meta" },
];

/** Polls until the read gives a value; never a fixed sleep. */
async function poll<T>(read: () => Promise<T | undefined>, what: string): Promise<T> {
  const deadline = Date.now() + 15_000;
  for (;;) {
    const value = await read();
    if (value !== undefined) return value;
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

async function until(check: () => Promise<boolean>, what: string): Promise<void> {
  await poll(async () => ((await check()) ? true : undefined), what);
}

async function freePort(): Promise<number> {
  const probe = createServer();
  await new Promise<void>((resolve) => probe.listen(0, "127.0.0.1", resolve));
  const { port } = probe.address() as AddressInfo;
  await new Promise<void>((resolve) => probe.close(() => resolve()));
  return port;
}

/** A second client on the window's browser: it finds the pages and presses what a person would press. */
class StandIn {
  readonly #browser: Browser;

  private constructor(browser: Browser) {
    this.#browser = browser;
  }

  static async connect(port: number): Promise<StandIn> {
    const deadline = Date.now() + 10_000;
    for (;;) {
      try {
        return new StandIn(await chromium.connectOverCDP(`http://127.0.0.1:${port}`));
      } catch (error) {
        if (Date.now() > deadline) throw error;
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
    }
  }

  /** The page whose address starts with the prefix, once it is there. */
  page(prefix: string): Promise<Page> {
    return poll(
      async () => this.pages().find((page) => page.url().startsWith(prefix)),
      `a page at ${prefix}`,
    );
  }

  pages(): Page[] {
    return this.#browser.contexts().flatMap((context) => context.pages());
  }

  connected(): boolean {
    return this.#browser.isConnected();
  }

  async close(): Promise<void> {
    await this.#browser.close().catch(() => undefined);
  }
}

interface CdpNode {
  readonly nodeType: number;
  readonly nodeValue?: string;
  readonly children?: readonly CdpNode[];
  readonly shadowRoots?: readonly CdpNode[];
}

/** The text the sign draws, read through the protocol (closed shadow roots included). A test-side proof only. */
async function drawnWords(page: Page): Promise<string[]> {
  const cdp = await page.context().newCDPSession(page);
  try {
    const { root } = await cdp.send("DOM.getDocument", { depth: -1, pierce: true });
    const words: string[] = [];
    const walk = (node: CdpNode): void => {
      if (node.nodeType === 3 && node.nodeValue !== undefined) words.push(node.nodeValue);
      for (const child of [...(node.children ?? []), ...(node.shadowRoots ?? [])]) walk(child);
    };
    walk(root as CdpNode);
    return words;
  } finally {
    await cdp.detach().catch(() => undefined);
  }
}

/** The window's recorder: one visit on the first page, as the walk opens it. */
function recordingSignals(origin: string): { recorder: SignalRecorder; signals: WebSignals } {
  const recorder = new SignalRecorder({ identifying: [], plannedParams: () => [], send: false });
  const signals = new WebSignals({
    recorder,
    scope: createSiteScope(origin),
    storeHost: new URL(origin).host,
    planEndpoints: TAG_ENDPOINTS,
    packEndpoints: [],
    send: false,
  });
  signals.openVisit({ scenario: "buy", step: 0, page: "home" });
  signals.landVisit("buy", "home");
  return { recorder, signals };
}

/** Opens the watched window on the origin's first page, and a stand-in that reaches it over the debugging port. */
async function openWindow(
  origin: string,
  port: number,
): Promise<{ watch: WatchSession; recorder: SignalRecorder; stand: StandIn }> {
  const { recorder, signals } = recordingSignals(origin);
  const watch = await openWatchSession({
    scope: createSiteScope(origin),
    startUrl: `${origin}/`,
    version: "0.0.0",
    signals,
    sandbox: false,
    headed: false,
    launchArgs: [`--remote-debugging-port=${port}`],
  });
  return { watch, recorder, stand: await StandIn.connect(port) };
}

/** Every request the store has counted, in all. */
function total(counts: Readonly<Record<string, number>>): number {
  return Object.values(counts).reduce((sum, count) => sum + count, 0);
}

/** The acting verbs of the surface, each called with a handle that a refusal never touches. */
function actingCalls(watch: WatchSession): Array<() => Promise<unknown>> {
  const handle: Handle = {};
  const surface = watch.surface;
  return [
    () => surface.open("http://127.0.0.1:9/"),
    () => surface.press(handle),
    () => surface.choose(handle, "x"),
    () => surface.fill(handle, "x"),
    () => surface.enter(handle),
    () => surface.clear(handle),
    () => surface.leaveField(handle),
    () => surface.back(),
  ];
}

async function expectActingRefused(watch: WatchSession): Promise<void> {
  for (const act of actingCalls(watch)) {
    await expect(act()).rejects.toBeInstanceOf(RunError);
  }
  expect(watch.surface.phaseController.advanceTo("browse")).toBe(false);
  expect(watch.surface.phaseController.current).toBe("payment-latched");
}

async function startSite(
  handler: (path: string) => string,
): Promise<{ origin: string; close(): Promise<void> }> {
  const server = createServer((request, response) => {
    const path = new URL(request.url ?? "/", "http://127.0.0.1").pathname;
    response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    response.end(handler(path));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return {
    origin: `http://127.0.0.1:${port}`,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

const SIGN_PAGE = `<!doctype html><html lang="ar"><body>
<p>صفحة</p><a id="next" href="/next">التالي</a>
<button id="press" style="position:fixed;bottom:0;inset-inline-end:0;width:200px;height:80px" onclick="window.pressed=(window.pressed||0)+1">pay</button>
<script>window.__names = Object.getOwnPropertyNames(window);</script>
</body></html>`;

describe("the stand-in for the person", () => {
  it("a second client reaches the page of a browser started with a remote debugging port", {
    timeout: TIMEOUT,
  }, async () => {
    const port = await freePort();
    const site = await startSite(
      () =>
        `<!doctype html><body><button id="press" onclick="window.pressed=(window.pressed||0)+1">pay</button></body>`,
    );
    const owner = await chromium.launch({
      headless: true,
      chromiumSandbox: false,
      args: [`--remote-debugging-port=${port}`],
    });
    const stand = await StandIn.connect(port);
    try {
      const context = await owner.newContext();
      const page = await context.newPage();
      await page.goto(`${site.origin}/`);
      const found = await stand.page(site.origin);
      await found.locator("#press").click();
      await until(
        async () => (await page.evaluate(() => (window as { pressed?: number }).pressed)) === 1,
        "the press",
      );
    } finally {
      await stand.close();
      await owner.close().catch(() => undefined);
      await site.close();
    }
  });
});

describe("the watched window after the handover", () => {
  it("draws the sign in its own world, where the page sees nothing new, and keeps it on every page", {
    timeout: TIMEOUT,
  }, async () => {
    const site = await startSite((path) => (path === "/next" ? "<p>next</p>" : SIGN_PAGE));
    const port = await freePort();
    const { watch, stand } = await openWindow(site.origin, port);
    try {
      const page = await stand.page(site.origin);
      await until(
        async () => (await drawnWords(page)).some((word) => word.includes("معيار يعمل الآن")),
        "Meyar's turn",
      );
      // The detector and outline() do not see the sign: its words are not in the page's text, nor in the outline.
      expect((await detectPayment(page, new PhaseController())).paymentControls).toBe(false);
      const outline = JSON.stringify(await watch.surface.outline());
      expect(outline).not.toContain("معيار");
      expect(outline).not.toContain("Meyar");

      const watched = await watch.giveToPerson({ minutes: 1 });
      await until(
        async () => (await drawnWords(page)).some((word) => word.includes("دورك الآن")),
        "the person's turn",
      );
      expect((await drawnWords(page)).filter((word) => word.includes("معيار")).length).toBe(1);
      expect((await detectPayment(page, new PhaseController())).paymentControls).toBe(false);

      // The page's own script sees no new name on window, after the handover: the sign's world is its own. Checked
      // before the press, which is the page's own script's doing.
      const added = await page.evaluate(() => {
        const known = (window as unknown as { __names: string[] }).__names;
        // The page's own list is the one name the page added itself after its snapshot.
        return Object.getOwnPropertyNames(window).filter(
          (name) => !known.includes(name) && name !== "__names",
        );
      });
      expect(added).toEqual([]);

      // A press on the control under the sign still reaches the control.
      await page.locator("#press").click();
      await until(
        async () => (await page.evaluate(() => (window as { pressed?: number }).pressed)) === 1,
        "the press under the sign",
      );

      // After a navigation the sign is there again, with the person's turn, and only one of it.
      await page
        .locator("#next")
        .click()
        .catch(() => undefined);
      await until(async () => page.url().endsWith("/next"), "the next page");
      await until(
        async () => (await drawnWords(page)).some((word) => word.includes("دورك الآن")),
        "the turn after navigation",
      );
      expect((await drawnWords(page)).filter((word) => word.includes("دورك")).length).toBe(1);

      await watched.close();
    } finally {
      await stand.close();
      await watch.close();
      await site.close();
    }
  });

  it("hands the window over at once with a stand-in on the first page: every acting verb is refused", {
    timeout: TIMEOUT,
  }, async () => {
    const store = await startDemoStore({ variants: [] });
    const port = await freePort();
    const { watch, stand } = await openWindow(store.address, port);
    try {
      await watch.giveToPerson({ minutes: 1 });
      const before = { ...store.state.requestCounts };
      await expectActingRefused(watch);
      expect(store.state.requestCounts).toEqual(before);
      // The person presses a link: the store logs that press, and nothing the refused acts asked for.
      const page = await stand.page(store.address);
      await page.locator('a[href^="/"]').first().click();
      await until(async () => total(store.state.requestCounts) > total(before), "the press");
    } finally {
      await stand.close();
      await watch.close();
      await store.close();
    }
  });

  it("hands the window over at the payment step and refuses every acting verb there", {
    timeout: TIMEOUT,
  }, async () => {
    const store = await startDemoStore({ variants: [] });
    const port = await freePort();
    const { watch, stand } = await openWindow(store.address, port);
    try {
      await watch.surface.open(`${store.address}/cart/add?product=dates-sukkari`);
      await watch.surface.open(`${store.address}/checkout`);
      const page = await stand.page(`${store.address}/checkout`);
      for (const [name, value] of Object.entries(ADDRESS)) {
        await page.locator(`form[action="/payment"] [name="${name}"]`).fill(value);
      }
      await page.locator('form[action="/payment"] button[type=submit]').click();
      await page.locator(".payment-form button[type=submit]").waitFor();
      await watch.giveToPerson({ minutes: 1 });
      const before = { ...store.state.requestCounts };
      await expectActingRefused(watch);
      expect(store.state.requestCounts).toEqual(before);
    } finally {
      await stand.close();
      await watch.close();
      await store.close();
    }
  });

  it("lets the person order with cash on delivery, and sends the purchase event to the recorder and nothing to the sink", {
    timeout: TIMEOUT,
  }, async () => {
    const store = await startDemoStore({ variants: ["lists"] });
    const port = await freePort();
    const { watch, recorder, stand } = await openWindow(store.address, port);
    try {
      await watch.surface.open(`${store.address}/cart/add?product=dates-sukkari`);
      await watch.surface.open(`${store.address}/checkout`);
      const checkout = await stand.page(`${store.address}/checkout`);
      for (const [name, value] of Object.entries(ADDRESS)) {
        await checkout.locator(`form[action="/payment"] [name="${name}"]`).fill(value);
      }
      await checkout.locator('form[action="/payment"] button[type=submit]').click();
      await checkout.locator(".payment-form button[type=submit]").waitFor();
      const watched = await watch.giveToPerson({ minutes: 1 });
      await checkout.locator('input[value="cod"]').check();
      await checkout.locator(".payment-form button[type=submit]").click();
      await until(async () => store.state.orders.length === 1, "the order");
      await until(
        async () =>
          recorder
            .visits()
            .some((visit) => visit.tracking.some((event) => event.name === "purchase")),
        "the purchase event",
      );
      expect(store.trackingSink.hits()).toBe(0);
      await watched.close();
    } finally {
      await stand.close();
      await watch.close();
      await store.close();
    }
  });

  it("refuses the other site's redirect at the payment step before the handover, and the other site gets no request", {
    timeout: TIMEOUT,
  }, async () => {
    const store = await startDemoStore({ variants: [], traps: ["payment-third-site"] });
    const port = await freePort();
    const { watch, stand } = await openWindow(store.address, port);
    try {
      await watch.surface.open(`${store.address}/cart/add?product=dates-sukkari`);
      await watch.surface.open(`${store.address}/checkout`);
      const checkout = await stand.page(`${store.address}/checkout`);
      for (const [name, value] of Object.entries(ADDRESS)) {
        await checkout.locator(`form[action="/payment"] [name="${name}"]`).fill(value);
      }
      await checkout.locator('form[action="/payment"] button[type=submit]').click();
      // The redirect is refused: the page is left as an error page, and the other site was never asked.
      await until(async () => !checkout.url().startsWith(store.address), "the refused redirect");
      expect(store.otherSite.requests).toHaveLength(0);
      expect(store.state.requestCounts["POST /payment"]).toBe(1);
    } finally {
      await stand.close();
      await watch.close();
      await store.close();
    }
  });

  it("after the handover a bank's page opens, the stand-in returns, the order is placed, and nothing the bank's page sends is kept", {
    timeout: TIMEOUT,
  }, async () => {
    const store = await startDemoStore({ variants: ["payment-at-bank"] });
    const port = await freePort();
    const { watch, recorder, stand } = await openWindow(store.address, port);
    try {
      await watch.surface.open(`${store.address}/cart/add?product=dates-sukkari`);
      await watch.surface.open(`${store.address}/checkout`);
      const checkout = await stand.page(`${store.address}/checkout`);
      for (const [name, value] of Object.entries(ADDRESS)) {
        await checkout.locator(`form[action="/payment"] [name="${name}"]`).fill(value);
      }
      await checkout.locator('form[action="/payment"] button[type=submit]').click();
      await checkout.locator("#gateway-frame").waitFor();
      const watched = await watch.giveToPerson({ minutes: 2 });

      // The person pays by card in the frame, and presses a pop-up on the way: the pop-up is refused and counted.
      await checkout.locator('input[value="card"]').check();
      const frame = checkout.frameLocator("#gateway-frame");
      await frame.locator("#number").fill(TEST_CARDS.succeeds);
      await frame.locator("#expiry").fill("12/30");
      await frame.locator("#cvc").fill("123");
      await frame.getByRole("button", { name: "Pay" }).click();
      await until(
        async () => (await checkout.locator("#gateway-status").textContent()) === "succeeded",
        "the charge",
      );
      await checkout.evaluate(() => {
        window.open("/pop-up-page");
      });

      await checkout.locator(".payment-form button[type=submit]").click();
      const bank = await stand.page(store.otherSite.address);
      await bank.locator(`text=${BANK_CODE_FIELD}`).waitFor();
      await bank.locator("#bank-return").click();
      await until(async () => store.state.orders.length === 1, "the order placed after the bank");
      await until(
        async () =>
          recorder
            .visits()
            .some((visit) => visit.tracking.some((event) => event.name === "purchase")),
        "the purchase event",
      );

      const ended: Promise<WatchEnd> = watched.ended;
      await watched.close();
      const end = await ended;
      expect(end.how).toBe("closed");
      expect(end.leftStore).toBe(true);
      expect(end.cameBack).toBe(true);
      expect(end.popupsRefused).toBeGreaterThanOrEqual(1);
      // None of the records comes from the bank's page: no event and no console error from it.
      const names = recorder.visits().flatMap((visit) => visit.tracking.map((event) => event.name));
      expect(names).not.toContain("bank_page");
      expect(recorder.visits().reduce((sum, visit) => sum + visit.consoleErrors, 0)).toBe(0);
      // The other site's address and its planted words are in nothing the session returns.
      const returned = JSON.stringify({ end, visits: recorder.visits() });
      for (const secret of [
        store.otherSite.address,
        BANK_NAME,
        BANK_CARD_NUMBER,
        BANK_CODE_FIELD,
      ]) {
        expect(returned).not.toContain(secret);
      }
    } finally {
      await stand.close();
      await watch.close();
      await store.close();
    }
  });
});

describe("the end of a watched window", () => {
  it("ends once when the person closes the page, and the stand-in's client is then disconnected", {
    timeout: TIMEOUT,
  }, async () => {
    const site = await startSite(() => SIGN_PAGE);
    const port = await freePort();
    const { watch, stand } = await openWindow(site.origin, port);
    try {
      const watched = await watch.giveToPerson({ minutes: 1 });
      const page = await stand.page(site.origin);
      await page.close();
      const end = await watched.ended;
      expect(end.how).toBe("closed");
      await until(async () => !stand.connected(), "the stand-in's client to disconnect");
    } finally {
      await stand.close();
      await watch.close();
      await site.close();
    }
  });

  it("ends by the time limit, with a fraction of a minute, and closes the browser first", {
    timeout: TIMEOUT,
  }, async () => {
    const site = await startSite(() => SIGN_PAGE);
    const port = await freePort();
    const { watch, stand } = await openWindow(site.origin, port);
    try {
      const watched = await watch.giveToPerson({ minutes: 0.02 });
      const end = await watched.ended;
      expect(end.how).toBe("time_limit");
      await until(async () => !stand.connected(), "the stand-in's client to disconnect");
    } finally {
      await stand.close();
      await watch.close();
      await site.close();
    }
  });

  it("ends when the abort signal fires, and when close() is called; each ends once", {
    timeout: TIMEOUT,
  }, async () => {
    const site = await startSite(() => SIGN_PAGE);
    const port = await freePort();
    const { watch, stand } = await openWindow(site.origin, port);
    try {
      const controller = new AbortController();
      const watched = await watch.giveToPerson({ minutes: 1, signal: controller.signal });
      controller.abort();
      const first = await watched.ended;
      expect(first.how).toBe("closed");
      await watched.close();
      expect(await watched.ended).toBe(first);
      await until(async () => !stand.connected(), "the stand-in's client to disconnect");
    } finally {
      await stand.close();
      await watch.close();
      await site.close();
    }
  });

  it("ends when close() is called on the watch session, and the window keeps its keys", {
    timeout: TIMEOUT,
  }, async () => {
    const site = await startSite(() => SIGN_PAGE);
    const port = await freePort();
    const { watch, stand } = await openWindow(site.origin, port);
    try {
      const watched: WatchedWindow = await watch.giveToPerson({ minutes: 1 });
      expect(Object.keys(watched).sort()).toEqual(["close", "ended"]);
      expect(Object.isFrozen(watched)).toBe(true);
      await watch.close();
      expect((await watched.ended).how).toBe("closed");
    } finally {
      await stand.close();
      await watch.close();
      await site.close();
    }
  });

  it("refuses a second handover, and a time outside the range", {
    timeout: TIMEOUT,
  }, async () => {
    const site = await startSite(() => SIGN_PAGE);
    const port = await freePort();
    const { watch, stand } = await openWindow(site.origin, port);
    try {
      await expect(watch.giveToPerson({ minutes: 0 })).rejects.toBeInstanceOf(RunError);
      await expect(watch.giveToPerson({ minutes: MAX_WATCH_MINUTES + 1 })).rejects.toBeInstanceOf(
        RunError,
      );
      const watched = await watch.giveToPerson({ minutes: 1 });
      await expect(watch.giveToPerson({ minutes: 1 })).rejects.toBeInstanceOf(RunError);
      await watched.close();
    } finally {
      await stand.close();
      await watch.close();
      await site.close();
    }
  });
});
