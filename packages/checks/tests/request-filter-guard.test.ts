import type { IncomingMessage, ServerResponse } from "node:http";
import { chromium, type Page } from "playwright";
import { describe, expect, it } from "vitest";
import { PhaseController } from "../src/safety/phases.js";
import {
  contextOptionsBlockingServiceWorkers,
  createRequestFilter,
  type GuardedRequest,
  type RequestFilter,
  type RequestFilterOptions,
  type RequestGuard,
} from "../src/safety/request-filter.js";
import { createSiteScope } from "../src/safety/scope.js";
import { html, type Site, send, startSite, startWsSite } from "./test-servers.js";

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

async function rig(
  handlers: { site: Handler; other?: Handler },
  guard?: RequestGuard,
): Promise<Rig> {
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
  const filterOptions: RequestFilterOptions = {
    scope: createSiteScope(site.origin),
    page,
    phases: () => phases.current,
    ...(guard === undefined ? {} : { guard }),
  };
  const filter = await createRequestFilter(context, filterOptions);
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

async function run(
  handlers: { site: Handler; other?: Handler },
  fn: (rig: Rig) => Promise<void>,
  guard?: RequestGuard,
): Promise<void> {
  const setup = await rig(handlers, guard);
  try {
    await fn(setup);
  } finally {
    await setup.close();
  }
}

describe("request filter with a guard", () => {
  it("without a guard a plain page loads and a cross-origin image loads", {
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
          return send(res, 404, {}, "not found");
        },
      },
      async ({ site, other, page, filter }) => {
        await page.goto(`${site.origin}/`);
        await page.waitForFunction(() => document.readyState === "complete");
        await sleep(SETTLE_MS);
        expect(other.hits.map((h) => h.path)).toEqual(["/logo.png"]);
        expect(site.hits.map((h) => h.path)).toEqual(["/"]);
        expect(filter.blocked).toEqual([]);
      },
    );
  });

  it("a guard that refuses by host refuses the page's sub-request to the other site", {
    timeout: TEST_TIMEOUT,
  }, async () => {
    const refusedHosts = new Set<string>();
    const guard: RequestGuard = {
      check: async (request: GuardedRequest) =>
        refusedHosts.has(new URL(request.url).host) ? "off_site" : null,
    };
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
          return send(res, 404, {}, "not found");
        },
      },
      async ({ site, other, page, filter }) => {
        refusedHosts.add(new URL(other.origin).host);
        await page.goto(`${site.origin}/`);
        await page.waitForFunction(() => document.readyState === "complete");
        await sleep(SETTLE_MS);
        expect(other.hits).toEqual([]);
        expect(site.hits.map((h) => h.path)).toEqual(["/"]);
        const refused = filter.blocked.filter((b) => b.kind === "guard-refused");
        expect(refused).toHaveLength(1);
        expect(refused[0]?.reason).toBe("off_site");
        expect(refused[0]?.method).toBe("GET");
        expect(refused[0]?.url).toBe(`${other.origin}/logo.png`);
      },
      guard,
    );
  });

  it("a guard refusing non-GET refuses the page's POST and lets a GET pass", {
    timeout: TEST_TIMEOUT,
  }, async () => {
    const guard: RequestGuard = {
      check: async (request) =>
        request.method === "GET" || request.method === "HEAD" ? null : "not_get",
    };
    await run(
      {
        site: (req, res) => {
          const path = new URL(req.url ?? "/", "http://127.0.0.1").pathname;
          if (path === "/") {
            return html(
              res,
              `<script>
                     fetch('/posted', {method: 'POST', body: 'x'}).catch(() => { window.postRefused = true; });
                     fetch('/fetched').then((r) => r.text()).then(() => { window.getDone = true; }).catch(() => { window.getFailed = true; });
                   </script><p>الصفحة</p>`,
            );
          }
          if (path === "/posted") return send(res, 200, {}, "posted");
          if (path === "/fetched")
            return send(res, 200, { "content-type": "text/plain" }, "fetched");
          return send(res, 404, {}, "not found");
        },
      },
      async ({ site, page, filter }) => {
        await page.goto(`${site.origin}/`);
        await page.waitForFunction(
          () => (window as { getDone?: boolean }).getDone === true,
          undefined,
          { timeout: 10_000 },
        );
        await sleep(SETTLE_MS);
        expect(site.hits.some((h) => h.path === "/posted")).toBe(false);
        expect(site.hits.some((h) => h.method === "GET" && h.path === "/fetched")).toBe(true);
        const refused = filter.blocked.filter((b) => b.kind === "guard-refused");
        expect(refused).toHaveLength(1);
        expect(refused[0]?.reason).toBe("not_get");
        expect(refused[0]?.url).toBe(`${site.origin}/posted`);
      },
      guard,
    );
  });

  it("a guard that rejects refuses with guard_error", { timeout: TEST_TIMEOUT }, async () => {
    const guard: RequestGuard = {
      check: async (request) => {
        if (request.resourceType === "image") throw new Error("guard exploded");
        return null;
      },
    };
    await run(
      {
        site: (req, res) => {
          const path = new URL(req.url ?? "/", "http://127.0.0.1").pathname;
          if (path === "/") return html(res, `<p>الصفحة</p><img src="/pic.png" alt="صورة">`);
          return send(res, 404, {}, "not found");
        },
      },
      async ({ site, page, filter }) => {
        await page.goto(`${site.origin}/`);
        await page.waitForFunction(() => document.readyState === "complete");
        await sleep(SETTLE_MS);
        expect(site.hits.map((h) => h.path)).toEqual(["/"]);
        const refused = filter.blocked.filter((b) => b.kind === "guard-refused");
        expect(refused).toHaveLength(1);
        expect(refused[0]?.reason).toBe("guard_error");
        expect(refused[0]?.url).toBe(`${site.origin}/pic.png`);
      },
      guard,
    );
  });

  it("refuseSockets closes a WebSocket before the server sees it", {
    timeout: TEST_TIMEOUT,
  }, async () => {
    const guard: RequestGuard = { check: async () => null, refuseSockets: true };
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
      guard,
    });
    try {
      await page.goto(`${site.origin}/`);
      await page.waitForFunction(
        () => (window as { wsClosed?: boolean }).wsClosed === true,
        undefined,
        { timeout: 10_000 },
      );
      expect(other.upgrades).toBe(0);
      expect(other.messages).toEqual([]);
      expect(filter.blocked.some((b) => b.kind === "guard-refused" && b.reason === "socket")).toBe(
        true,
      );
      expect(filter.blocked.some((b) => b.kind === "off-site-socket")).toBe(false);
    } finally {
      await browser.close();
      await site.close();
      await other.close();
    }
  });

  it("a top-level navigation the scope allows still goes through the guard", {
    timeout: TEST_TIMEOUT,
  }, async () => {
    const guard: RequestGuard = {
      check: async (request) =>
        new URL(request.url).pathname === "/elsewhere" ? "guard_says_no" : null,
    };
    await run(
      {
        site: (req, res) => {
          const path = new URL(req.url ?? "/", "http://127.0.0.1").pathname;
          if (path === "/") return html(res, `<a href="/elsewhere">تابع</a>`);
          return send(res, 200, { "content-type": "text/html" }, "elsewhere");
        },
      },
      async ({ site, page, filter }) => {
        await page.goto(`${site.origin}/`);
        const navigated = page.waitForURL(`${site.origin}/elsewhere`).then(
          () => true,
          () => false,
        );
        await page.click("a").catch(() => undefined);
        await sleep(SETTLE_MS);
        expect(await navigated).toBe(false);
        expect(site.hits.some((h) => h.path === "/elsewhere")).toBe(false);
        const refused = filter.blocked.filter((b) => b.kind === "guard-refused");
        expect(refused).toHaveLength(1);
        expect(refused[0]?.reason).toBe("guard_says_no");
        expect(refused[0]?.url).toBe(`${site.origin}/elsewhere`);
      },
      guard,
    );
  });
});
