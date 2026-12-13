import { chromium } from "playwright";
import { describe, expect, it } from "vitest";
import {
  type BrowserSession,
  type BrowserSessionOptions,
  createBrowserSession,
} from "../src/browser/session.js";
import {
  decide,
  type ElementFacts,
  type GateAction,
  type GateTool,
  type NavigatorToolName,
  phaseAllowsTool,
} from "../src/safety/gate.js";
import { createSiteScope } from "../src/safety/scope.js";
import { RunError } from "../src/scan/errors.js";
import { SignalRecorder } from "../src/signals/recorder.js";
import type { TrackingEndpoint } from "../src/signals/types.js";
import { WebSignals } from "../src/signals/web.js";
import {
  html,
  redirect,
  type Site,
  send,
  startSite,
  startSiteWithWebSocket,
} from "./test-servers.js";

const TIMEOUT = 30_000;
const SETTLE_MS = 500;

const OFFLINE_ORIGIN = "http://127.0.0.1:9";

function sessionOptions(
  startUrl: string,
  overrides: Partial<BrowserSessionOptions> = {},
): BrowserSessionOptions {
  return {
    scope: createSiteScope(new URL(startUrl).origin),
    startUrl,
    productName: "sell-ready-test",
    productVersion: "1.2.3",
    sandbox: false,
    settleMs: SETTLE_MS,
    ...overrides,
  };
}

async function canLaunchSandboxed(): Promise<boolean> {
  const browser = await chromium.launch({ chromiumSandbox: true }).then(
    (launched) => launched,
    () => undefined,
  );
  if (browser === undefined) return false;
  await browser.close();
  return true;
}

async function settle(ms = SETTLE_MS): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

describe("browser session", () => {
  it("defaults the sandbox to on and explains how to enable it when it cannot start", {
    timeout: TIMEOUT,
  }, async () => {
    if (await canLaunchSandboxed()) {
      const session = await createBrowserSession(sessionOptions(OFFLINE_ORIGIN));
      await session.close();
      return;
    }
    let error: unknown;
    try {
      await createBrowserSession(sessionOptions(OFFLINE_ORIGIN, { sandbox: undefined }));
    } catch (caught) {
      error = caught;
    }
    expect(error).toBeInstanceOf(RunError);
    const runError = error as RunError;
    expect(runError.code).toBe("prerequisite_missing");
    expect(runError.message).toMatch(/sandbox/i);
    expect(runError.message).toContain("docker/seccomp_profile.json");
    expect(runError.message).toMatch(/no-sandbox|sandbox:\s*false/i);
    expect(runError.message).not.toContain("Browser logs");
    expect(runError.message).not.toContain("chromiumSandbox: false");
  });

  it("opens a phone-sized touch context in Arabic with the browser user agent plus the product", {
    timeout: TIMEOUT,
  }, async () => {
    const site = await startSite((_req, res) => html(res, "<p>home</p>"));
    const session = await createBrowserSession(sessionOptions(site.origin));
    try {
      await session.goto(site.origin);
      expect(session.page.viewportSize()).toEqual({ width: 390, height: 844 });
      const inside = await session.page.evaluate(() => ({
        touch: navigator.maxTouchPoints,
        language: navigator.language,
        userAgent: navigator.userAgent,
      }));
      expect(inside.touch).toBeGreaterThan(0);
      expect(inside.language).toBe("ar-SA");
      expect(inside.userAgent).toContain("HeadlessChrome");
      expect(inside.userAgent.endsWith(" sell-ready-test/1.2.3")).toBe(true);
    } finally {
      await session.close();
      await site.close();
    }
  });

  it("refuses a page redirect to another origin and records it", { timeout: TIMEOUT }, async () => {
    let script = "";
    const site = await startSite((req, res) => {
      const path = new URL(req.url ?? "/", site.origin).pathname;
      if (path === "/leave") return html(res, script);
      return html(res, "<p>home</p>");
    });
    const other = await startSite((_req, res) => html(res, "<p>other site</p>"));
    script = `<script>setTimeout(() => { location.href = "${other.origin}/hit"; }, 50);</script><p>leaving</p>`;
    const session = await createBrowserSession(sessionOptions(site.origin));
    try {
      await session.goto(`${site.origin}/leave`);
      await settle(1500);
      expect(other.hits).toEqual([]);
      expect(session.blockedNavigations.some((entry) => entry.url === `${other.origin}/hit`)).toBe(
        true,
      );
      expect(session.page.url()).not.toBe(`${other.origin}/hit`);
    } finally {
      await session.close();
      await site.close();
      await other.close();
    }
  });

  it("refuses a server redirect to another origin through the redirect guard", {
    timeout: TIMEOUT,
  }, async () => {
    const other = await startSite((_req, res) => html(res, "<p>other site</p>"));
    const site = await startSite((req, res) => {
      const path = new URL(req.url ?? "/", site.origin).pathname;
      if (path === "/redir") return redirect(res, `${other.origin}/hit`);
      if (path === "/redir-link") return html(res, `<a href="/redir">اذهب</a>`);
      return html(res, "<p>home</p>");
    });
    const session = await createBrowserSession(sessionOptions(site.origin));
    try {
      await session.goto(`${site.origin}/redir-link`);
      const failure = await session.goto(`${site.origin}/redir`).then(
        () => undefined,
        (error: unknown) => error,
      );
      await settle();
      expect(failure).toBeTruthy();
      expect(other.hits).toEqual([]);
      const guardEntry = session.blockedNavigations.find((entry) => entry.via === "redirect-guard");
      expect(guardEntry?.url).toBe(`${other.origin}/hit`);
      expect(guardEntry?.status).toBe(302);
      expect(guardEntry?.from).toBe(`${site.origin}/redir`);
    } finally {
      await session.close();
      await site.close();
      await other.close();
    }
  });

  it("detects payment controls, latches the network and keeps non-GET requests from the server", {
    timeout: TIMEOUT,
  }, async () => {
    const site = await startSite((req, res) => {
      const path = new URL(req.url ?? "/", site.origin).pathname;
      if (path === "/pay") {
        return html(
          res,
          `<form><label>رقم البطاقة <input autocomplete="cc-number" name="card"></label></form>`,
        );
      }
      return html(res, "<p>home</p>");
    });
    const session = await createBrowserSession(sessionOptions(site.origin));
    try {
      await session.goto(`${site.origin}/pay`);
      const detection = await session.checkPayment();
      expect(detection.paymentControls).toBe(true);
      expect(session.phaseController.current).toBe("payment-latched");
      await session.page.evaluate(() => {
        void fetch("/after-latch", { method: "POST", body: "x" }).catch(() => undefined);
      });
      await settle();
      expect(site.hits.some((hit) => hit.path === "/after-latch")).toBe(false);
    } finally {
      await session.close();
      await site.close();
    }
  });

  it("dismisses dialogs and releases everything on close", { timeout: TIMEOUT }, async () => {
    let script = "";
    const site = await startSite((req, res) => {
      const path = new URL(req.url ?? "/", site.origin).pathname;
      if (path === "/dialog") return html(res, script);
      return html(res, "<p>home</p>");
    });
    script = `<script>setTimeout(() => { alert("رسالة"); }, 50);</script><p>dialog page</p>`;
    const session = await createBrowserSession(sessionOptions(site.origin));
    try {
      await session.goto(`${site.origin}/dialog`);
      await settle();
      const page = session.page;
      await session.close();
      await session.close();
      await expect(page.evaluate(() => document.title)).rejects.toThrow();
    } finally {
      await site.close();
    }
  });

  it("counts message boxes and permission requests by type, and the page sees the same answers as without recording", {
    timeout: TIMEOUT,
  }, async () => {
    type Results = {
      confirm?: boolean | null;
      prompt?: string | null;
      location?: number | string;
      notification?: string;
      permission?: string;
    };
    let script = "";
    const site = await startSite((req, res) => {
      const path = new URL(req.url ?? "/", site.origin).pathname;
      if (path === "/prompts") return html(res, script);
      return html(res, "<p>home</p>");
    });
    script = `<script>
      window.results = {};
      setTimeout(() => {
        alert("SECRET-alert");
        window.results.confirm = confirm("SECRET-confirm");
        window.results.prompt = prompt("SECRET-prompt");
        navigator.geolocation.getCurrentPosition(
          () => { window.results.location = "granted"; },
          (error) => { window.results.location = error.code; },
        );
        Notification.requestPermission().then((answer) => {
          window.results.notification = answer;
          window.results.permission = Notification.permission;
        });
      }, 50);
    </script><p>prompts</p>`;
    const visit = async (recordPrompts: boolean) => {
      const session = await createBrowserSession(sessionOptions(site.origin, { recordPrompts }));
      try {
        await session.goto(`${site.origin}/prompts`);
        const readResults = () =>
          session.page.evaluate(() => (window as unknown as { results: Results }).results);
        await expect
          .poll(async () => (await readResults()).permission, { timeout: 10_000 })
          .toBeDefined();
        await settle(300);
        return { results: await readResults(), prompts: session.prompts };
      } finally {
        await session.close();
      }
    };
    const on = await visit(true);
    const off = await visit(false);
    // The page's answers are the browser's own, with recording on or off, and none is a grant.
    expect(on.results).toEqual(off.results);
    expect(on.results.confirm).toBe(false);
    expect(on.results.prompt).toBeNull();
    expect(on.results.location).toBe(1);
    expect(on.results.permission).not.toBe("granted");
    expect(on.results.notification).not.toBe("granted");
    expect(on.prompts).toEqual({
      dialogs: { alert: 1, confirm: 1, prompt: 1, beforeunload: 0 },
      permissions: { geolocation: 1, notifications: 1 },
    });
    expect(off.prompts).toEqual({
      dialogs: { alert: 1, confirm: 1, prompt: 1, beforeunload: 0 },
      permissions: { geolocation: 0, notifications: 0 },
    });
    expect(JSON.stringify(on.prompts)).not.toContain("SECRET");
    await site.close();
  });

  it("a frame of another site gets the browser's own answer and is not counted", {
    timeout: TIMEOUT,
  }, async () => {
    const other = await startSite((_req, res) =>
      html(
        res,
        `<script>Notification.requestPermission().then((answer) => { window.answer = answer; });</script>`,
      ),
    );
    const site = await startSite((req, res) => {
      const path = new URL(req.url ?? "/", site.origin).pathname;
      if (path === "/framed") {
        return html(
          res,
          `<script>
            window.results = {};
            Notification.requestPermission().then((answer) => { window.results.top = answer; });
          </script><iframe src="${other.origin}/frame"></iframe>`,
        );
      }
      return html(res, "<p>home</p>");
    });
    const session = await createBrowserSession(sessionOptions(site.origin));
    try {
      await session.goto(`${site.origin}/framed`);
      const topAnswer = () =>
        session.page.evaluate(
          () => (window as unknown as { results?: { top?: string } }).results?.top,
        );
      const frameAnswer = async () => {
        const frame = session.page
          .frames()
          .find((candidate) => candidate.url().startsWith(other.origin));
        return frame
          ? frame.evaluate(() => (window as unknown as { answer?: string }).answer)
          : undefined;
      };
      await expect.poll(topAnswer, { timeout: 10_000 }).toBeDefined();
      await expect.poll(frameAnswer, { timeout: 10_000 }).toBeDefined();
      // The other site's frame sees the browser's own answer, the same as the store's page does.
      expect(await frameAnswer()).toBe(await topAnswer());
      expect(await frameAnswer()).not.toBe("granted");
      await settle(300);
      // Only the store's own page is counted: one request, from the top page.
      expect(session.prompts.permissions).toEqual({ geolocation: 0, notifications: 1 });
    } finally {
      await session.close();
      await site.close();
      await other.close();
    }
  });

  it("reports zeros for a page that opens no message box and asks for no permission", {
    timeout: TIMEOUT,
  }, async () => {
    const site = await startSite((_req, res) => html(res, "<p>quiet</p>"));
    const session = await createBrowserSession(sessionOptions(site.origin));
    try {
      await session.goto(site.origin);
      await settle();
      expect(session.prompts).toEqual({
        dialogs: { alert: 0, confirm: 0, prompt: 0, beforeunload: 0 },
        permissions: { geolocation: 0, notifications: 0 },
      });
    } finally {
      await session.close();
      await site.close();
    }
  });

  it("ignores anything on the channel that is not one of the two permission words", {
    timeout: TIMEOUT,
  }, async () => {
    let script = "";
    const site = await startSite((req, res) => {
      const path = new URL(req.url ?? "/", site.origin).pathname;
      if (path === "/rubbish") return html(res, script);
      return html(res, "<p>home</p>");
    });
    script = `<script>
      const send = window.meyarPromptCount;
      send("alert"); send("x"); send(42); send(undefined); send({ nested: [1] });
      for (let i = 0; i < 1500; i++) send("notifications");
      window.done = "yes";
    </script><p>rubbish</p>`;
    const session = await createBrowserSession(sessionOptions(site.origin));
    try {
      await session.goto(`${site.origin}/rubbish`);
      await expect
        .poll(() => session.page.evaluate(() => (window as unknown as { done?: string }).done))
        .toBe("yes");
      // The page's own calls are capped at 1000; no other word counts at all.
      await expect
        .poll(() => session.prompts)
        .toEqual({
          dialogs: { alert: 0, confirm: 0, prompt: 0, beforeunload: 0 },
          permissions: { geolocation: 0, notifications: 1000 },
        });
    } finally {
      await session.close();
      await site.close();
    }
  });

  it("wraps the permission functions only when recording is on, and leaves the page's own functions native otherwise", {
    timeout: TIMEOUT,
  }, async () => {
    const site = await startSite((_req, res) => html(res, "<p>plain</p>"));
    const inspect = (session: BrowserSession) =>
      session.page.evaluate(() => ({
        geolocation: String(navigator.geolocation.getCurrentPosition),
        channel: typeof (window as unknown as Record<string, unknown>).meyarPromptCount,
      }));
    const off = await createBrowserSession(sessionOptions(site.origin, { recordPrompts: false }));
    try {
      await off.goto(site.origin);
      const state = await inspect(off);
      expect(state.geolocation).toContain("[native code]");
      expect(state.channel).toBe("undefined");
    } finally {
      await off.close();
    }
    const on = await createBrowserSession(sessionOptions(site.origin));
    try {
      await on.goto(site.origin);
      const state = await inspect(on);
      expect(state.geolocation).not.toContain("[native code]");
      expect(state.channel).toBe("function");
    } finally {
      await on.close();
      await site.close();
    }
  });
});

type Mode = "close" | "keep";

/** A payment control on the page, so a close run latches on it; a kept window is handed over instead. */
const PAYMENT_CONTROL = `<form><label>رقم البطاقة <input autocomplete="cc-number" name="card"></label></form>`;

/** Reaches the payment step the way each mode does, and checks that the phase is there. */
async function reachPaymentStep(session: BrowserSession, mode: Mode): Promise<void> {
  if (mode === "keep") session.handOver();
  else await session.checkPayment();
  expect(session.phaseController.current).toBe("payment-latched");
}

function facts(over: Partial<ElementFacts>): ElementFacts {
  return {
    role: "button",
    name: "",
    visibleText: "",
    value: "",
    tag: "button",
    inputType: null,
    submits: false,
    formMethod: null,
    formAction: null,
    formFields: [],
    fieldKind: null,
    linkTarget: null,
    ...over,
  };
}

// Typed as records so that a new kind of action in the gate's own types fails to compile until it is listed here.
const GATE_ACTIONS: Record<GateTool, () => GateAction> = {
  click: () => ({
    tool: "click",
    element: facts({ role: "button", name: "Continue", visibleText: "Continue" }),
  }),
  type: () => ({
    tool: "type",
    element: facts({
      role: "searchbox",
      name: "Search",
      tag: "input",
      inputType: "search",
      fieldKind: "search",
    }),
    typed: "shoe",
  }),
  select: () => ({
    tool: "select",
    element: facts({ role: "option", tag: "option", name: "Red" }),
    option: "Red",
  }),
};

const NAVIGATOR_TOOLS: Record<NavigatorToolName, true> = {
  click: true,
  type: true,
  select: true,
  back: true,
  look: true,
  report: true,
  finish: true,
};

const AFTER_PAYMENT_TOOLS: readonly NavigatorToolName[] = ["look", "report", "finish"];

describe("browser session at the payment step", () => {
  it.each<Mode>(["close", "keep"])(
    "%s: after the payment step a popup and an off-site navigation are refused",
    { timeout: TIMEOUT },
    async (mode) => {
      const holder: { other?: Site } = {};
      const site = await startSite((req, res) => {
        const path = new URL(req.url ?? "/", "http://127.0.0.1").pathname;
        if (path === "/") {
          return html(
            res,
            `${PAYMENT_CONTROL}<a id="off" href="${holder.other?.origin}/hit">تابع</a>
             <button id="pop" onclick="window.open('/popup-page')">افتح</button>`,
          );
        }
        return html(res, "<p>page</p>");
      });
      const other = await startSite((_req, res) => html(res, "<p>other site</p>"));
      holder.other = other;
      const session = await createBrowserSession(sessionOptions(site.origin, { atPayment: mode }));
      try {
        await session.goto(site.origin);
        // Detection reaches the step for both modes: a kept window's link is allowed only after handOver() (T097b item 1).
        await session.checkPayment();
        expect(session.phaseController.current).toBe("payment-latched");
        await session.page.click("#pop").catch(() => undefined);
        await session.page.click("#off").catch(() => undefined);
        await settle();
        expect(site.hits.some((hit) => hit.path === "/popup-page")).toBe(false);
        expect(other.hits).toEqual([]);
      } finally {
        await session.close();
        await site.close();
        await other.close();
      }
    },
  );

  it.each<Mode>(["close", "keep"])(
    "%s: after the payment step a POST form and a GET both reach the store only when the network is kept",
    { timeout: TIMEOUT },
    async (mode) => {
      const site = await startSite((req, res) => {
        const path = new URL(req.url ?? "/", "http://127.0.0.1").pathname;
        if (path === "/") {
          return html(
            res,
            `${PAYMENT_CONTROL}<form id="post" method="post" action="/order"><button>أرسل</button></form>`,
          );
        }
        return html(res, "<p>received</p>");
      });
      const session = await createBrowserSession(sessionOptions(site.origin, { atPayment: mode }));
      try {
        await session.goto(site.origin);
        await reachPaymentStep(session, mode);
        // The GET first: a refused form submit leaves the page on an error page, where nothing runs.
        await session.page.evaluate(() => fetch("/totals").catch(() => undefined));
        await session.page
          .evaluate(() => (document.getElementById("post") as HTMLFormElement).submit())
          .catch(() => undefined);
        await settle();
        const reached = (path: string) => site.hits.some((hit) => hit.path === path);
        expect(reached("/order")).toBe(mode === "keep");
        expect(reached("/totals")).toBe(true);
      } finally {
        await session.close();
        await site.close();
      }
    },
  );

  it.each<Mode>(["close", "keep"])(
    "%s: once the payment step has begun the gate refuses every kind of action, and the phase never goes back",
    { timeout: TIMEOUT },
    async (mode) => {
      const site = await startSite((_req, res) => html(res, PAYMENT_CONTROL));
      const session = await createBrowserSession(sessionOptions(site.origin, { atPayment: mode }));
      try {
        await session.goto(site.origin);
        // The same actions are allowed before the payment step, so it is the step that refuses them.
        for (const tool of Object.keys(GATE_ACTIONS) as GateTool[]) {
          expect(decide(GATE_ACTIONS[tool](), "browse", session.scope).allowed, tool).toBe(true);
        }
        await reachPaymentStep(session, mode);
        const phase = session.phaseController.current;
        for (const tool of Object.keys(GATE_ACTIONS) as GateTool[]) {
          const decision = decide(GATE_ACTIONS[tool](), phase, session.scope);
          expect(decision.allowed, tool).toBe(false);
        }
        for (const tool of Object.keys(NAVIGATOR_TOOLS) as NavigatorToolName[]) {
          expect(phaseAllowsTool(tool, phase), tool).toBe(AFTER_PAYMENT_TOOLS.includes(tool));
        }
        expect(session.phaseController.advanceTo("browse")).toBe(false);
        expect(session.phaseController.advanceTo("cart")).toBe(false);
        expect(session.phaseController.current).toBe("payment-latched");
      } finally {
        await session.close();
        await site.close();
      }
    },
  );

  it("keeps a socket to the store open after a kept handover, and carries what the page sends", {
    timeout: TIMEOUT,
  }, async () => {
    const site = await startSiteWithWebSocket((req, res) => {
      const path = new URL(req.url ?? "/", "http://127.0.0.1").pathname;
      if (path === "/") {
        const wsUrl = `ws://127.0.0.1:${new URL(site.origin).port}/ws`;
        return html(
          res,
          `<script>
             window.ws = new WebSocket('${wsUrl}');
             window.ws.onopen = () => { window.wsOpen = true; };
           </script><p>صفحة</p>`,
        );
      }
      return send(res, 404, {}, "not found");
    });
    const session = await createBrowserSession(sessionOptions(site.origin, { atPayment: "keep" }));
    try {
      await session.goto(site.origin);
      await expect
        .poll(() => session.page.evaluate(() => (window as { wsOpen?: boolean }).wsOpen === true))
        .toBe(true);
      session.handOver();
      await session.page.evaluate(() => {
        (window as { ws?: WebSocket }).ws?.send("after-handover");
      });
      await expect.poll(() => site.wsMessages).toContain("after-handover");
      expect(await Promise.race([site.wsSocketClosed, settle(500).then(() => false)])).toBe(false);
    } finally {
      await session.close();
      await site.close();
    }
  });

  it("with a kept window tracking never reaches its sink, before or after the payment step or in a pagehide beacon, and is in the recorder", {
    timeout: TIMEOUT,
  }, async () => {
    const sink = await startSite((_req, res) => html(res, "<p>sink</p>"));
    const endpoint: TrackingEndpoint = {
      id: "sink",
      platform: "sink",
      hosts: ["127.0.0.1"],
      paths: ["/collect"],
      format: "json",
      event_field: "event",
      params_field: "params",
    };
    const site = await startSite((req, res) => {
      const path = new URL(req.url ?? "/", "http://127.0.0.1").pathname;
      if (path === "/") {
        return html(
          res,
          `${PAYMENT_CONTROL}<script>
             window.track = (name) => {
               void fetch("${sink.origin}/collect", {
                 method: "POST",
                 body: JSON.stringify({ event: name, params: {} }),
               }).catch(() => undefined);
             };
             window.addEventListener("pagehide", () => {
               navigator.sendBeacon("${sink.origin}/collect", JSON.stringify({ event: "beacon_event", params: {} }));
             });
           </script>`,
        );
      }
      return html(res, "<p>leave</p>");
    });
    const recorder = new SignalRecorder({ identifying: [], plannedParams: () => [], send: false });
    const signals = new WebSignals({
      recorder,
      scope: createSiteScope(site.origin),
      storeHost: new URL(site.origin).host,
      planEndpoints: [endpoint],
      packEndpoints: [],
      send: false,
    });
    const session = await createBrowserSession(
      sessionOptions(site.origin, { atPayment: "keep", signals }),
    );
    const track = (name: string) =>
      session.page.evaluate((event) => {
        (window as unknown as { track: (n: string) => void }).track(event);
      }, name);
    try {
      await session.goto(site.origin);
      signals.openVisit({ scenario: "buy", step: 0, page: "home" });
      signals.landVisit("buy", "home");
      await track("add_to_cart");
      await settle();
      session.handOver();
      await track("purchase");
      await settle();
      await session.page.evaluate(() => location.assign("/leave")).catch(() => undefined);
      await settle(1000);
      expect(sink.hits).toEqual([]);
      const names = recorder.visits().flatMap((visit) => visit.tracking.map((event) => event.name));
      expect(names).toEqual(expect.arrayContaining(["add_to_cart", "purchase", "beacon_event"]));
    } finally {
      await session.close();
      await site.close();
      await sink.close();
    }
  });

  it("after the handover keeps nothing from a page outside the scope: no tracking event and no console error", {
    timeout: TIMEOUT,
  }, async () => {
    // Spec 010, T097b item 3: before the handover a page's console error counts; after it, a page outside the scope does not.
    const sink = await startSite((_req, res) => html(res, "<p>sink</p>"));
    const endpoint: TrackingEndpoint = {
      id: "sink",
      platform: "sink",
      hosts: ["127.0.0.1"],
      paths: ["/collect"],
      format: "json",
      event_field: "event",
      params_field: "params",
    };
    const other = await startSite((_req, res) =>
      html(
        res,
        `<script>
           console.error("outside the store");
           void fetch("${sink.origin}/collect", { method: "POST", body: JSON.stringify({ event: "outside_event", params: {} }) }).catch(() => undefined);
         </script>`,
      ),
    );
    const site = await startSite((_req, res) => html(res, "<p>home</p>"));
    const recorder = new SignalRecorder({ identifying: [], plannedParams: () => [], send: false });
    const signals = new WebSignals({
      recorder,
      scope: createSiteScope(site.origin),
      storeHost: new URL(site.origin).host,
      planEndpoints: [endpoint],
      packEndpoints: [],
      send: false,
    });
    const session = await createBrowserSession(
      sessionOptions(site.origin, { atPayment: "keep", signals }),
    );
    try {
      await session.goto(site.origin);
      signals.openVisit({ scenario: "buy", step: 0, page: "home" });
      signals.landVisit("buy", "home");
      session.handOver();
      await session.page.evaluate((url) => {
        window.location.href = url;
      }, other.origin);
      await session.page.waitForURL((url) => url.origin === other.origin, { timeout: TIMEOUT });
      await settle(800);
      const visits = recorder.visits();
      expect(visits.reduce((sum, visit) => sum + visit.consoleErrors, 0)).toBe(0);
      expect(visits.flatMap((visit) => visit.tracking.map((event) => event.name))).not.toContain(
        "outside_event",
      );
    } finally {
      await session.close();
      await site.close();
      await other.close();
      await sink.close();
    }
  });

  it("hands over on the first page, before any payment option was seen, and the phase cannot go back", {
    timeout: TIMEOUT,
  }, async () => {
    const site = await startSite((_req, res) => html(res, "<p>home</p>"));
    const session = await createBrowserSession(sessionOptions(site.origin, { atPayment: "keep" }));
    try {
      expect(session.phaseController.current).toBe("browse");
      session.handOver();
      expect(session.phaseController.current).toBe("payment-latched");
      session.handOver();
      expect(session.phaseController.advanceTo("browse")).toBe(false);
      expect(session.phaseController.current).toBe("payment-latched");
    } finally {
      await session.close();
      await site.close();
    }
  });

  it("opens no page itself after a kept handover: the open network is the person's", {
    timeout: TIMEOUT,
  }, async () => {
    const site = await startSite((_req, res) => html(res, "<p>home</p>"));
    const session = await createBrowserSession(sessionOptions(site.origin, { atPayment: "keep" }));
    try {
      await session.goto(site.origin);
      session.handOver();
      await expect(session.goto(`${site.origin}/order`)).rejects.toThrow(/payment step/u);
      expect(site.hits.some((hit) => hit.path === "/order")).toBe(false);
    } finally {
      await session.close();
      await site.close();
    }
  });

  it("ends Meyar's acting with the handover, and leaves a run's acting to its gate", {
    timeout: TIMEOUT,
  }, async () => {
    const site = await startSite((_req, res) => html(res, "<p>home</p>"));
    const kept = await createBrowserSession(sessionOptions(site.origin, { atPayment: "keep" }));
    const run = await createBrowserSession(sessionOptions(site.origin));
    try {
      expect(kept.mayAct).toBe(true);
      kept.handOver();
      expect(kept.mayAct).toBe(false);
      expect(run.mayAct).toBe(true);
    } finally {
      await kept.close();
      await run.close();
      await site.close();
    }
  });

  it("lets a kept window leave the store only after the handover, and never for a pop-up", {
    timeout: TIMEOUT,
  }, async () => {
    const bank = await startSite((_req, res) => html(res, "<p>bank</p>"));
    const site = await startSite((req, res) => {
      if (req.url === "/go") return redirect(res, `${bank.origin}/pay`);
      return html(res, "<p>home</p>");
    });
    const session = await createBrowserSession(sessionOptions(site.origin, { atPayment: "keep" }));
    try {
      await session.goto(site.origin);
      expect(new URL(session.page.url()).origin).toBe(site.origin);
      // The redirect to the bank is refused, so the page is an error page: Meyar opens the home page again.
      await session.goto(`${site.origin}/go`).catch(() => undefined);
      await expect
        .poll(() => session.blockedNavigations.some((entry) => entry.via === "redirect-guard"), {
          timeout: TIMEOUT,
        })
        .toBe(true);
      expect(bank.hits.length).toBe(0);
      await expect.poll(() => session.page.url(), { timeout: TIMEOUT }).toMatch(/^chrome-error:/u);
      await session.goto(site.origin);
      session.handOver();
      // After the handover the person's own page navigates; Meyar opens nothing itself.
      await session.page.evaluate((url) => {
        window.location.href = url;
      }, `${site.origin}/go`);
      await session.page.waitForURL((url) => url.origin === bank.origin, { timeout: TIMEOUT });
    } finally {
      await session.close();
      await site.close();
      await bank.close();
    }
  });

  it("leaves a message box open for the person after the handover, and dismisses it before", {
    timeout: TIMEOUT,
  }, async () => {
    const site = await startSite((_req, res) => html(res, "<p>home</p>"));
    const session = await createBrowserSession(sessionOptions(site.origin, { atPayment: "keep" }));
    const ask = (): void => {
      void session.page
        .evaluate(() => {
          (window as { answer?: boolean }).answer = confirm("go?");
        })
        .catch(() => undefined);
    };
    const answer = (): Promise<unknown> =>
      session.page.evaluate(() => (window as { answer?: unknown }).answer);
    try {
      await session.goto(site.origin);
      ask();
      await expect.poll(answer, { timeout: TIMEOUT }).toBe(false);
      session.handOver();
      ask();
      // The box is open and Meyar neither accepts nor dismisses it: the page's own reads wait behind it.
      const waiting = await Promise.race([
        answer().then(() => "answered"),
        settle(800).then(() => "waiting"),
      ]);
      expect(waiting).toBe("waiting");
    } finally {
      await session.close();
      await site.close();
    }
  });

  it("closes the window cleanly while a message box the person has not answered is open", {
    timeout: TIMEOUT,
  }, async () => {
    const site = await startSite((_req, res) =>
      html(res, "<script>confirm('still open?');</script>"),
    );
    const session = await createBrowserSession(sessionOptions(site.origin, { atPayment: "keep" }));
    try {
      await session.goto(site.origin).catch(() => undefined);
      session.handOver();
      await settle(300);
      await expect(session.close()).resolves.toBeUndefined();
    } finally {
      await site.close();
    }
  });

  it("refuses handOver on a session that closes the network at the payment step", {
    timeout: TIMEOUT,
  }, async () => {
    const site = await startSite((_req, res) => html(res, "<p>home</p>"));
    const session = await createBrowserSession(sessionOptions(site.origin));
    try {
      let error: unknown;
      try {
        session.handOver();
      } catch (caught) {
        error = caught;
      }
      expect(error).toBeInstanceOf(RunError);
      expect((error as RunError).code).toBe("invalid_options");
      expect(session.phaseController.current).toBe("browse");
    } finally {
      await session.close();
      await site.close();
    }
  });

  it("refuses at creation a kept window with a guard, and a kept window whose signals send tracking", {
    timeout: TIMEOUT,
  }, async () => {
    const withGuard = await createBrowserSession(
      sessionOptions(OFFLINE_ORIGIN, { atPayment: "keep", guard: { check: async () => null } }),
    ).then(
      () => undefined,
      (error: unknown) => error,
    );
    expect(withGuard).toBeInstanceOf(RunError);
    expect((withGuard as RunError).code).toBe("invalid_options");

    const sending = new WebSignals({
      recorder: new SignalRecorder({ identifying: [], plannedParams: () => [], send: true }),
      scope: createSiteScope(OFFLINE_ORIGIN),
      storeHost: new URL(OFFLINE_ORIGIN).host,
      planEndpoints: [],
      packEndpoints: [],
      send: true,
    });
    const withSend = await createBrowserSession(
      sessionOptions(OFFLINE_ORIGIN, { atPayment: "keep", signals: sending }),
    ).then(
      () => undefined,
      (error: unknown) => error,
    );
    expect(withSend).toBeInstanceOf(RunError);
    expect((withSend as RunError).code).toBe("invalid_options");
  });
});

describe("closing a session while the store owes an answer", () => {
  it("closes in seconds when a page request was never answered, so that a run always ends", {
    timeout: 60_000,
  }, async () => {
    const site = await startSite((request, response) => {
      if (request.url === "/never") return;
      html(response, '<a id="next" href="/never">next</a>');
    });
    const session = await createBrowserSession(sessionOptions(`${site.origin}/`));
    try {
      await session.goto(`${site.origin}/`);
      const asked = session.page.waitForRequest(`${site.origin}/never`);
      await session.page.locator("#next").click({ noWaitAfter: true });
      await asked;
      const began = Date.now();
      await session.close();
      expect(Date.now() - began).toBeLessThan(20_000);
    } finally {
      await site.close();
    }
  });
});
