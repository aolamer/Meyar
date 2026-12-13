import type { IncomingMessage, ServerResponse } from "node:http";
import { chromium, type Page } from "playwright";
import { describe, expect, it } from "vitest";
import { PhaseController } from "../src/safety/phases.js";
import {
  contextOptionsBlockingServiceWorkers,
  createRequestFilter,
  type FilterSignals,
  type RequestFilter,
  type RequestGuard,
} from "../src/safety/request-filter.js";
import { createSiteScope, type SiteScope } from "../src/safety/scope.js";
import { RunError } from "../src/scan/errors.js";
import {
  html,
  type Site,
  send,
  startSite,
  startSiteWithWebSocket,
  startWsSite,
} from "./test-servers.js";

const TEST_TIMEOUT = 30_000;
const SETTLE_MS = 700;

type Handler = (req: IncomingMessage, res: ServerResponse, body: string, other: Site) => void;

type Rig = {
  site: Site;
  other: Site;
  page: Page;
  phases: PhaseController;
  filter: RequestFilter;
  close(): Promise<void>;
};

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function rig(handlers: { site: Handler; other?: Handler }): Promise<Rig> {
  const holder: { other?: Site } = {};
  const site = await startSite((req, res, body) =>
    handlers.site(req, res, body, holder.other as Site),
  );
  const fallbackHandler: Handler = (_req, res) => html(res, "<p>other site home</p>");
  const chosen = handlers.other ?? fallbackHandler;
  holder.other = await startSite((req, res, body) => chosen(req, res, body, holder.other as Site));
  const browser = await chromium.launch();
  const context = await browser.newContext(contextOptionsBlockingServiceWorkers);
  const page = await context.newPage();
  const phases = new PhaseController();
  const filter = await createRequestFilter(context, {
    scope: createSiteScope(site.origin),
    page,
    phases: () => phases.current,
  });
  return {
    site,
    other: holder.other,
    page,
    phases,
    filter,
    close: async () => {
      await browser.close();
      await site.close();
      await holder.other?.close();
    },
  };
}

async function run(handlers: { site: Handler; other?: Handler }, fn: (rig: Rig) => Promise<void>) {
  const setup = await rig(handlers);
  try {
    await fn(setup);
  } finally {
    await setup.close();
  }
}

describe("request filter", () => {
  it("lets in-scope navigation through and allows subresources the store loads from elsewhere", {
    timeout: TEST_TIMEOUT,
  }, async () => {
    await run(
      {
        site: (req, res, _body, other) => {
          const path = new URL(req.url ?? "/", "http://127.0.0.1").pathname;
          if (path === "/") {
            return html(
              res,
              `<p>الصفحة الرئيسية</p><img src="${other.origin}/logo.png" alt="شعار">`,
            );
          }
          if (path === "/page2") return html(res, "<p>صفحة أخرى</p>");
          return send(res, 404, {}, "not found");
        },
      },
      async ({ site, other, page }) => {
        await page.goto(`${site.origin}/`);
        await page.waitForFunction(() => document.readyState === "complete");
        const link = page.waitForURL(`${site.origin}/page2`);
        await page.goto(`${site.origin}/page2`);
        await link;
        await sleep(SETTLE_MS);
        expect(other.hits.map((h) => h.path)).toEqual(["/logo.png"]);
        expect(site.hits.map((h) => `${h.method} ${h.path}`)).toEqual(["GET /", "GET /page2"]);
      },
    );
  });

  it("refuses and records an off-site top-level navigation, by link and by address", {
    timeout: TEST_TIMEOUT,
  }, async () => {
    await run(
      {
        site: (req, res, _body, other) => {
          const path = new URL(req.url ?? "/", "http://127.0.0.1").pathname;
          if (path === "/") return html(res, `<a href="${other.origin}/hit">اذهب</a>`);
          return send(res, 404, {}, "not found");
        },
      },
      async ({ site, other, page, filter }) => {
        await page.goto(`${site.origin}/`);
        await page.click("a").catch(() => undefined);
        await sleep(SETTLE_MS);
        await page.goto(`${other.origin}/direct`).catch(() => undefined);
        await sleep(SETTLE_MS);
        expect(other.hits).toEqual([]);
        const refused = filter.blocked.filter((b) => b.kind === "off-site-navigation");
        expect(refused.map((b) => new URL(b.url).pathname).sort()).toEqual(["/direct", "/hit"]);
      },
    );
  });

  it("refuses every request from a second page or popup", { timeout: TEST_TIMEOUT }, async () => {
    await run(
      {
        site: (req, res) => {
          const path = new URL(req.url ?? "/", "http://127.0.0.1").pathname;
          if (path === "/") {
            return html(res, `<button id="pop" onclick="window.open('/popup-page')">افتح</button>`);
          }
          return send(res, 200, { "content-type": "text/html" }, "popup page");
        },
      },
      async ({ site, page, filter, phases }) => {
        expect(phases.current).toBe("browse");
        await page.goto(`${site.origin}/`);
        await page.click("#pop").catch(() => undefined);
        await sleep(SETTLE_MS);
        expect(site.hits.every((h) => h.path === "/")).toBe(true);
        expect(
          filter.blocked.some(
            (b) => b.kind === "second-page" && new URL(b.url).pathname === "/popup-page",
          ),
        ).toBe(true);
      },
    );
  });

  it("after the latch refuses every non-GET request and records it", {
    timeout: TEST_TIMEOUT,
  }, async () => {
    await run(
      {
        site: (req, res) => {
          const path = new URL(req.url ?? "/", "http://127.0.0.1").pathname;
          if (path === "/") {
            return html(
              res,
              `<form id="post-form" method="post" action="/submit"><button type="submit">أرسل</button></form>
                 <button id="ka" onclick="fetch('/keepalive', {method:'POST', body:'ka', keepalive:true}).catch(() => {})">fetch</button>
                 <button id="beacon" onclick="navigator.sendBeacon('/beacon', 'b')">beacon</button>`,
            );
          }
          return send(res, 200, { "content-type": "text/html" }, "received");
        },
      },
      async ({ site, page, phases, filter }) => {
        await page.goto(`${site.origin}/`);
        phases.advanceTo("payment-latched");
        await filter.latch();
        await page.evaluate(() => {
          void fetch("/keepalive", { method: "POST", body: "ka", keepalive: true }).catch(
            () => undefined,
          );
          navigator.sendBeacon("/beacon", "b");
        });
        await sleep(SETTLE_MS);
        await page.click("#post-form button").catch(() => undefined);
        await sleep(SETTLE_MS);
        expect(site.hits.every((h) => h.method === "GET")).toBe(true);
        expect(site.hits.every((h) => h.path === "/")).toBe(true);
        const refusedPaths = filter.blocked
          .filter((b) => b.kind === "latched-request" || b.kind === "latched-navigation")
          .map((b) => new URL(b.url).pathname)
          .sort();
        expect(refusedPaths).toEqual(["/beacon", "/keepalive", "/submit"]);
      },
    );
  });

  it("after the latch refuses every navigation, including inside the scope", {
    timeout: TEST_TIMEOUT,
  }, async () => {
    await run(
      {
        site: (req, res) => {
          const path = new URL(req.url ?? "/", "http://127.0.0.1").pathname;
          if (path === "/") return html(res, `<a href="/elsewhere">تابع</a>`);
          return send(res, 200, { "content-type": "text/html" }, "elsewhere");
        },
      },
      async ({ site, page, phases, filter }) => {
        await page.goto(`${site.origin}/`);
        phases.advanceTo("payment-latched");
        await filter.latch();
        const navigated = page.waitForURL(`${site.origin}/elsewhere`).then(
          () => true,
          () => false,
        );
        await page.click("a").catch(() => undefined);
        await sleep(SETTLE_MS);
        expect(await navigated).toBe(false);
        await page.goto(`${site.origin}/elsewhere`).catch(() => undefined);
        await sleep(SETTLE_MS);
        expect(site.hits.filter((h) => h.path !== "/")).toEqual([]);
        expect(
          filter.blocked.filter((b) => b.kind === "latched-navigation").map((b) => b.url),
        ).toEqual([`${site.origin}/elsewhere`, `${site.origin}/elsewhere`]);
      },
    );
  });

  it("refuses a form submission made the moment the phase latches, before the page has settled", {
    timeout: TEST_TIMEOUT,
  }, async () => {
    await run(
      {
        site: (req, res) => {
          const path = new URL(req.url ?? "/", "http://127.0.0.1").pathname;
          if (path === "/") {
            return html(
              res,
              `<form id="f" method="post" action="/order"><button>أرسل</button></form>`,
            );
          }
          return send(res, 200, { "content-type": "text/html" }, "received");
        },
      },
      async ({ site, page, phases, filter }) => {
        await page.goto(`${site.origin}/`);
        phases.advanceTo("payment-latched");
        // Nobody has called latch(): the submission is the first request after the phase moved.
        await page.evaluate(() => {
          (document.getElementById("f") as HTMLFormElement).submit();
        });
        await sleep(SETTLE_MS);
        expect(site.hits.filter((h) => h.path === "/order")).toEqual([]);
        expect(filter.blocked.map((b) => b.kind)).toContain("latched-navigation");
      },
    );
  });

  it("after the latch still lets same-page GET requests through", {
    timeout: TEST_TIMEOUT,
  }, async () => {
    await run(
      {
        site: (req, res) => {
          const path = new URL(req.url ?? "/", "http://127.0.0.1").pathname;
          if (path === "/") return html(res, "<p>عربة التسوق</p>");
          if (path === "/totals") return send(res, 200, {}, '{"total": 115}');
          return send(res, 404, {}, "not found");
        },
      },
      async ({ site, page, phases, filter }) => {
        await page.goto(`${site.origin}/`);
        phases.advanceTo("payment-latched");
        await filter.latch();
        const body = await page.evaluate(() =>
          fetch("/totals")
            .then((r) => r.text())
            .catch(() => "refused"),
        );
        expect(body).toBe('{"total": 115}');
        expect(site.hits.some((h) => h.method === "GET" && h.path === "/totals")).toBe(true);
      },
    );
  });

  it("closes WebSockets that opened before the latch and forwards nothing more", {
    timeout: TEST_TIMEOUT,
  }, async () => {
    const site = await startSiteWithWebSocket((req, res) => {
      const path = new URL(req.url ?? "/", "http://127.0.0.1").pathname;
      if (path === "/") {
        const wsUrl = `ws://127.0.0.1:${new URL(site.origin).port}/ws`;
        return html(
          res,
          `<script>
                 const ws = new WebSocket('${wsUrl}');
                 ws.onopen = () => { window.wsOpen = true; ws.send('hello'); };
                 ws.onclose = () => { window.wsClosed = true; };
                 setInterval(() => { if (ws.readyState === 1) ws.send('spam'); }, 100);
               </script><p>صفحة الدفع</p>`,
        );
      }
      return send(res, 404, {}, "not found");
    });
    const browser = await chromium.launch();
    const context = await browser.newContext(contextOptionsBlockingServiceWorkers);
    const page = await context.newPage();
    const phases = new PhaseController();
    const filter = await createRequestFilter(context, {
      scope: createSiteScope(site.origin),
      page,
      phases: () => phases.current,
    });
    try {
      await page.goto(`${site.origin}/`);
      await page.waitForFunction(
        () => (window as { wsOpen?: boolean }).wsOpen === true,
        undefined,
        {
          timeout: 10_000,
        },
      );
      await sleep(400);
      expect(site.wsUpgrades).toBe(1);
      expect(site.wsMessages).toContain("hello");
      phases.advanceTo("payment-latched");
      await filter.latch();
      expect(await Promise.race([site.wsSocketClosed, sleep(3000).then(() => false)])).toBe(true);
      // The latch first waits for the page to settle, and this page sends every 100 ms, so a message sent
      // just before the sockets were closed still arrives: the count when `latch()` was called is not a
      // bound (it failed that way under load, 6 where 5 were expected). From the moment the server has seen
      // the socket close, nothing on it can arrive, so any later message came through another way.
      const messagesAtClose = site.wsMessages.length;
      await page.waitForFunction(
        () => (window as { wsClosed?: boolean }).wsClosed === true,
        undefined,
        {
          timeout: 10_000,
        },
      );
      await sleep(SETTLE_MS);
      expect(site.wsUpgrades).toBe(1);
      await page.evaluate(() => {
        const second = new WebSocket(`ws://127.0.0.1:${new URL(location.href).port}/ws2`);
        second.onclose = () => {
          (window as { ws2Closed?: boolean }).ws2Closed = true;
        };
      });
      await page.waitForFunction(
        () => (window as { ws2Closed?: boolean }).ws2Closed === true,
        undefined,
        { timeout: 10_000 },
      );
      expect(site.wsUpgrades).toBe(1);
      expect(site.wsMessages.length).toBe(messagesAtClose);
      expect(filter.blocked.some((b) => b.kind === "latched-socket")).toBe(true);
    } finally {
      await browser.close();
      await site.close();
    }
  });

  it("refuses a WebSocket outside the scope before anything reaches the server", {
    timeout: TEST_TIMEOUT,
  }, async () => {
    const other = await startWsSite();
    const otherPort = new URL(other.origin).port;
    const site = await startSite((req, res) => {
      const path = new URL(req.url ?? "/", "http://127.0.0.1").pathname;
      if (path === "/") {
        return html(
          res,
          `<script>
                 const ws = new WebSocket('ws://127.0.0.1:${otherPort}/ws');
                 ws.onclose = () => { window.wsClosed = true; };
               </script><p>صفحة</p>`,
        );
      }
      return send(res, 404, {}, "not found");
    });
    const browser = await chromium.launch();
    const context = await browser.newContext(contextOptionsBlockingServiceWorkers);
    const page = await context.newPage();
    const phases = new PhaseController();
    const filter = await createRequestFilter(context, {
      scope: createSiteScope(site.origin),
      page,
      phases: () => phases.current,
    });
    try {
      await page.goto(`${site.origin}/`);
      await page.waitForFunction(
        () => (window as { wsClosed?: boolean }).wsClosed === true,
        undefined,
        {
          timeout: 10_000,
        },
      );
      expect(other.upgrades).toBe(0);
      expect(other.messages).toEqual([]);
      expect(filter.blocked.some((b) => b.kind === "off-site-socket")).toBe(true);
    } finally {
      await browser.close();
      await site.close();
      await other.close();
    }
  });

  it("latches within the bounded wait even when the page never becomes idle", {
    timeout: TEST_TIMEOUT,
  }, async () => {
    let setup: Awaited<ReturnType<typeof rig>> | undefined;
    let releaseHang: (() => void) | undefined;
    const hangHandled = new Promise<void>((resolve) => {
      releaseHang = resolve;
    });
    try {
      const site = await startSite((req, res) => {
        const path = new URL(req.url ?? "/", "http://127.0.0.1").pathname;
        if (path === "/") {
          return html(res, `<p>صفحة بطيئة</p><img src="/hang" alt="صورة">`);
        }
        if (path === "/hang") {
          void hangHandled.then(() => send(res, 200, {}, "late"));
          return;
        }
        return send(res, 404, {}, "not found");
      });
      const browser = await chromium.launch();
      const context = await browser.newContext(contextOptionsBlockingServiceWorkers);
      const page = await context.newPage();
      const phases = new PhaseController();
      const filter = await createRequestFilter(context, {
        scope: createSiteScope(site.origin),
        page,
        phases: () => phases.current,
        settleMs: 400,
      });
      setup = {
        site,
        other: site,
        page,
        phases,
        filter,
        close: async () => {
          releaseHang?.();
          await browser.close();
          await site.close();
        },
      };
      await page.goto(`${site.origin}/`, { waitUntil: "domcontentloaded" });
      phases.advanceTo("payment-latched");
      const started = Date.now();
      await filter.latch();
      const elapsed = Date.now() - started;
      expect(elapsed).toBeLessThan(5000);
      const body = await page.evaluate(() =>
        fetch("/totals", { method: "POST", body: "x" })
          .then(() => "reached")
          .catch(() => "refused"),
      );
      expect(body).toBe("refused");
      expect(site.hits.some((h) => h.path === "/totals")).toBe(false);
    } finally {
      await setup?.close();
    }
  });
});

describe("service workers", () => {
  it("are blocked when the context is created with the exported options", {
    timeout: TEST_TIMEOUT,
  }, async () => {
    const site = await startSite((req, res) => {
      const path = new URL(req.url ?? "/", "http://127.0.0.1").pathname;
      if (path === "/sw.js") {
        return send(
          res,
          200,
          { "content-type": "text/javascript" },
          "self.addEventListener('fetch', () => {});",
        );
      }
      return html(res, "<p>الصفحة الرئيسية</p>");
    });
    const browser = await chromium.launch();
    try {
      const context = await browser.newContext(contextOptionsBlockingServiceWorkers);
      const page = await context.newPage();
      await page.goto(`${site.origin}/`);
      const state = await page.evaluate(async () => {
        try {
          await navigator.serviceWorker.register("/sw.js");
        } catch {
          // a refusal to register is blocked too
        }
        await new Promise((resolve) => setTimeout(resolve, 1000));
        const registration = await navigator.serviceWorker.getRegistration();
        return {
          workerExists: Boolean(
            registration?.active || registration?.installing || registration?.waiting,
          ),
          controlling: navigator.serviceWorker.controller !== null,
        };
      });
      expect(context.serviceWorkers()).toEqual([]);
      expect(state.workerExists).toBe(false);
      expect(state.controlling).toBe(false);
    } finally {
      await browser.close();
      await site.close();
    }
  });

  it("make createRequestFilter refuse a context where one is already running", {
    timeout: TEST_TIMEOUT,
  }, async () => {
    const site = await startSite((req, res) => {
      const path = new URL(req.url ?? "/", "http://127.0.0.1").pathname;
      if (path === "/sw.js") {
        return send(
          res,
          200,
          { "content-type": "text/javascript" },
          "self.addEventListener('fetch', () => {});",
        );
      }
      return html(res, "<p>الصفحة الرئيسية</p>");
    });
    const browser = await chromium.launch();
    try {
      const context = await browser.newContext();
      const page = await context.newPage();
      await page.goto(`${site.origin}/`);
      await page.evaluate(() => navigator.serviceWorker.register("/sw.js"));
      await page.evaluate(() => navigator.serviceWorker.ready);
      const scope: SiteScope = createSiteScope(site.origin);
      const phases = new PhaseController();
      await expect(
        createRequestFilter(context, { scope, page, phases: () => phases.current }),
      ).rejects.toThrow(RunError);
    } finally {
      await browser.close();
      await site.close();
    }
  });
});

describe("request filter at the payment step with atPayment keep", () => {
  async function keptRig(
    site: Handler,
    options: {
      atPayment?: "close" | "keep";
      guard?: RequestGuard;
      signals?: FilterSignals;
      personMayLeave?: () => boolean;
    } = {},
  ) {
    const holder: { server?: Site } = {};
    const server = await startSite((req, res, body) => site(req, res, body, holder.server as Site));
    holder.server = server;
    const browser = await chromium.launch();
    const context = await browser.newContext(contextOptionsBlockingServiceWorkers);
    const page = await context.newPage();
    const phases = new PhaseController();
    return {
      server,
      page,
      phases,
      context,
      browser,
      create: () =>
        createRequestFilter(context, {
          scope: createSiteScope(server.origin),
          page,
          phases: () => phases.current,
          ...options,
        }),
      close: async () => {
        await browser.close();
        await server.close();
      },
    };
  }

  it("refuses a guard at creation, before any request is seen", {
    timeout: TEST_TIMEOUT,
  }, async () => {
    const rig0 = await keptRig((_req, res) => html(res, "<p>home</p>"), {
      atPayment: "keep",
      guard: { check: async () => null },
    });
    try {
      const failure = await rig0.create().then(
        () => undefined,
        (error: unknown) => error,
      );
      expect(failure).toBeInstanceOf(RunError);
      expect((failure as RunError).code).toBe("invalid_options");
    } finally {
      await rig0.close();
    }
  });

  it("refuses a kept network whose signals send tracking, at creation", {
    timeout: TEST_TIMEOUT,
  }, async () => {
    const rig0 = await keptRig((_req, res) => html(res, "<p>home</p>"), {
      atPayment: "keep",
      signals: {
        send: true,
        matchTracking: () => null,
        recordTracking: () => undefined,
        recordLeaving: () => undefined,
        refused: () => undefined,
      },
    });
    try {
      const failure = await rig0.create().then(
        () => undefined,
        (error: unknown) => error,
      );
      expect(failure).toBeInstanceOf(RunError);
      expect((failure as RunError).code).toBe("invalid_options");
    } finally {
      await rig0.close();
    }
  });

  it("leaves a store POST and a same-site GET open after the latch, and latch() closes nothing", {
    timeout: TEST_TIMEOUT,
  }, async () => {
    const rig0 = await keptRig(
      (req, res) => {
        const path = new URL(req.url ?? "/", "http://127.0.0.1").pathname;
        if (path === "/") return html(res, "<p>home</p>");
        return send(res, 200, { "content-type": "text/plain" }, "reached");
      },
      { atPayment: "keep" },
    );
    try {
      const filter = await rig0.create();
      await rig0.page.goto(`${rig0.server.origin}/`);
      rig0.phases.advanceTo("payment-latched");
      await filter.latch();
      expect(filter.networkClosed).toBe(false);
      const posted = await rig0.page.evaluate(() =>
        fetch("/order", { method: "POST", body: "x" }).then(
          (r) => r.text(),
          () => "refused",
        ),
      );
      const read = await rig0.page.evaluate(() =>
        fetch("/totals").then(
          (r) => r.text(),
          () => "refused",
        ),
      );
      expect(posted).toBe("reached");
      expect(read).toBe("reached");
      expect(rig0.server.hits.map((h) => `${h.method} ${h.path}`)).toEqual(
        expect.arrayContaining(["POST /order", "GET /totals"]),
      );
      expect(filter.blocked.filter((b) => b.kind.startsWith("latched"))).toEqual([]);
    } finally {
      await rig0.close();
    }
  });

  it("after the handover a refused pop-up is still counted, but its entry keeps no address", {
    timeout: TEST_TIMEOUT,
  }, async () => {
    // Spec 010, T097b item 4: before the handover the entry keeps the address; after it, none is kept.
    let handed = false;
    const rig0 = await keptRig(
      (req, res) => {
        const path = new URL(req.url ?? "/", "http://127.0.0.1").pathname;
        if (path === "/") {
          return html(res, `<button id="pop" onclick="window.open('/popup-page')">افتح</button>`);
        }
        return send(res, 200, { "content-type": "text/html" }, "popup page");
      },
      { atPayment: "keep", personMayLeave: () => handed },
    );
    try {
      const filter = await rig0.create();
      await rig0.page.goto(`${rig0.server.origin}/`);
      rig0.phases.advanceTo("payment-latched");
      await rig0.page.click("#pop").catch(() => undefined);
      await sleep(SETTLE_MS);
      handed = true;
      await rig0.page.click("#pop").catch(() => undefined);
      await sleep(SETTLE_MS);
      const popups = filter.blocked.filter((entry) => entry.kind === "second-page");
      expect(popups.length).toBe(2);
      expect(popups[0]?.url).toContain("/popup-page");
      expect(popups[1]?.url).toBe("");
    } finally {
      await rig0.close();
    }
  });

  it("still refuses a second page under keep", { timeout: TEST_TIMEOUT }, async () => {
    const rig0 = await keptRig(
      (req, res) => {
        const path = new URL(req.url ?? "/", "http://127.0.0.1").pathname;
        if (path === "/") {
          return html(res, `<button id="pop" onclick="window.open('/popup-page')">افتح</button>`);
        }
        return send(res, 200, { "content-type": "text/html" }, "popup page");
      },
      { atPayment: "keep" },
    );
    try {
      const filter = await rig0.create();
      await rig0.page.goto(`${rig0.server.origin}/`);
      rig0.phases.advanceTo("payment-latched");
      await rig0.page.click("#pop").catch(() => undefined);
      await sleep(SETTLE_MS);
      expect(rig0.server.hits.some((h) => h.path === "/popup-page")).toBe(false);
      expect(filter.blocked.some((b) => b.kind === "second-page")).toBe(true);
    } finally {
      await rig0.close();
    }
  });
});
