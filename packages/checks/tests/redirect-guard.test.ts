import type { IncomingMessage, ServerResponse } from "node:http";
import { type BrowserContext, chromium, type Page } from "playwright";
import { describe, expect, it } from "vitest";
import { installRedirectGuard, type RedirectGuard } from "../src/safety/redirect-guard.js";
import { createSiteScope } from "../src/safety/scope.js";
import { html, redirect, type Site, send, startSite } from "./test-servers.js";

const TEST_TIMEOUT = 30_000;
const SETTLE_MS = 700;

type Handler = (req: IncomingMessage, res: ServerResponse, body: string, other: Site) => void;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function run(
  handlers: { site: Handler; other?: Handler },
  fn: (tools: { site: Site; other: Site; page: Page; guard: RedirectGuard }) => Promise<void>,
): Promise<void> {
  const holder: { other?: Site } = {};
  const site = await startSite((req, res, body) =>
    handlers.site(req, res, body, holder.other as Site),
  );
  const fallbackHandler: Handler = (_req, res) => html(res, "<p>other site home</p>");
  const chosen = handlers.other ?? fallbackHandler;
  holder.other = await startSite((req, res, body) => chosen(req, res, body, holder.other as Site));
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext();
    const page = await context.newPage();
    const guard = await installRedirectGuard(context, page, createSiteScope(site.origin));
    await fn({ site, other: holder.other, page, guard });
  } finally {
    await browser.close();
    await site.close();
    await holder.other?.close();
  }
}

type Listener = (event: unknown) => void;

/** A stand-in for the browser's debugging session, to send events a real page rarely produces. */
function fakeSession() {
  const listeners = new Map<string, Listener>();
  const sent: { method: string; params: unknown }[] = [];
  const session = {
    on: (name: string, listener: Listener) => listeners.set(name, listener),
    send: async (method: string, params?: unknown) => {
      sent.push({ method, params });
      if (method === "Page.getFrameTree") {
        return { frameTree: { frame: { id: "main" }, childFrames: [{ frame: { id: "child" } }] } };
      }
      return {};
    },
    detach: async () => undefined,
  };
  const context = { newCDPSession: async () => session } as unknown as BrowserContext;
  const redirectOf = (requestId: string, frameId: string) =>
    listeners.get("Fetch.requestPaused")?.({
      requestId,
      frameId,
      request: { url: "https://store.example/pay" },
      responseStatusCode: 302,
      responseHeaders: [{ name: "Location", value: "https://elsewhere.example/" }],
    });
  const verdicts = () =>
    sent
      .filter((call) => /Fetch\.(continue|fail)Request/.test(call.method))
      .map((call) => `${call.method} ${(call.params as { requestId: string }).requestId}`);
  return { context, listeners, redirectOf, verdicts };
}

describe("redirect guard, frames it does not know", () => {
  it("lets only frames it saw attached below the main one redirect off site", async () => {
    const fake = fakeSession();
    await installRedirectGuard(fake.context, {} as Page, createSiteScope("https://store.example"));
    fake.listeners.get("Page.frameAttached")?.({ frameId: "later", parentFrameId: "main" });
    fake.redirectOf("a", "child");
    fake.redirectOf("b", "later");
    fake.redirectOf("c", "main");
    fake.redirectOf("d", "never-seen");
    await sleep(10);
    expect(fake.verdicts().sort()).toEqual([
      "Fetch.continueRequest a",
      "Fetch.continueRequest b",
      "Fetch.failRequest c",
      "Fetch.failRequest d",
    ]);
  });
});

describe("redirect guard", () => {
  it("fails a single off-site redirect so the other site receives nothing", {
    timeout: TEST_TIMEOUT,
  }, async () => {
    await run(
      {
        site: (req, res, _body, other) => {
          const path = new URL(req.url ?? "/", "http://127.0.0.1").pathname;
          if (path === "/redirect") return redirect(res, `${other.origin}/hit`);
          return send(res, 404, {}, "not found");
        },
      },
      async ({ site, other, page, guard }) => {
        const error = await page.goto(`${site.origin}/redirect`).then(
          () => undefined,
          (e: unknown) => e,
        );
        await sleep(SETTLE_MS);
        expect(other.hits).toEqual([]);
        expect(site.hits.map((h) => h.path)).toEqual(["/redirect"]);
        expect(error).toBeTruthy();
        expect(guard.blocked).toEqual([
          { url: `${other.origin}/hit`, from: `${site.origin}/redirect`, status: 302 },
        ]);
      },
    );
  });

  it("fails only the off-site hop of a redirect chain, continuing the in-site hops", {
    timeout: TEST_TIMEOUT,
  }, async () => {
    await run(
      {
        site: (req, res, _body, other) => {
          const path = new URL(req.url ?? "/", "http://127.0.0.1").pathname;
          if (path === "/hop1") return redirect(res, `http://${req.headers.host}/hop2`);
          if (path === "/hop2") return redirect(res, `${other.origin}/hit`);
          return send(res, 404, {}, "not found");
        },
      },
      async ({ site, other, page, guard }) => {
        const error = await page.goto(`${site.origin}/hop1`).then(
          () => undefined,
          (e: unknown) => e,
        );
        await sleep(SETTLE_MS);
        expect(other.hits).toEqual([]);
        expect(site.hits.map((h) => h.path)).toEqual(["/hop1", "/hop2"]);
        expect(error).toBeTruthy();
        expect(guard.blocked).toEqual([
          { url: `${other.origin}/hit`, from: `${site.origin}/hop2`, status: 302 },
        ]);
      },
    );
  });

  it("fails an off-site 307 answering a form POST and preserves the body on the in-site leg", {
    timeout: TEST_TIMEOUT,
  }, async () => {
    await run(
      {
        site: (req, res, body, other) => {
          const path = new URL(req.url ?? "/", "http://127.0.0.1").pathname;
          if (path === "/form") {
            return html(
              res,
              `<form method="post" action="/post307"><input name="item" value="cart-item"><button type="submit">إرسال</button></form>`,
            );
          }
          if (path === "/post307") {
            expect(body).toContain("cart-item");
            return send(res, 307, { location: `${other.origin}/hit` }, "");
          }
          return send(res, 404, {}, "not found");
        },
      },
      async ({ site, other, page, guard }) => {
        await page.goto(`${site.origin}/form`);
        await page.click("button[type=submit]").catch(() => undefined);
        await sleep(SETTLE_MS);
        expect(other.hits).toEqual([]);
        expect(
          site.hits.some(
            (h) => h.method === "POST" && h.path === "/post307" && h.body.includes("cart-item"),
          ),
        ).toBe(true);
        expect(guard.blocked).toEqual([
          { url: `${other.origin}/hit`, from: `${site.origin}/post307`, status: 307 },
        ]);
      },
    );
  });

  it("keeps in-site redirects unchanged, preserving the URL and cookies", {
    timeout: TEST_TIMEOUT,
  }, async () => {
    await run(
      {
        site: (req, res) => {
          const path = new URL(req.url ?? "/", "http://127.0.0.1").pathname;
          if (path === "/start") {
            return send(res, 302, { location: "/final", "set-cookie": "shop=1; Path=/" }, "");
          }
          if (path === "/final") return html(res, "<p>final page</p>");
          return send(res, 404, {}, "not found");
        },
      },
      async ({ site, page, guard }) => {
        await page.goto(`${site.origin}/start`);
        expect(page.url()).toBe(`${site.origin}/final`);
        expect(await page.getByText("final page").isVisible()).toBe(true);
        const finalHit = site.hits.find((h) => h.path === "/final");
        expect(finalHit?.cookie).toContain("shop=1");
        expect(await page.evaluate(() => document.cookie)).toContain("shop=1");
        expect(guard.blocked).toEqual([]);
      },
    );
  });

  it("keeps an in-site 307 unchanged so the POST method and body survive", {
    timeout: TEST_TIMEOUT,
  }, async () => {
    await run(
      {
        site: (req, res) => {
          const path = new URL(req.url ?? "/", "http://127.0.0.1").pathname;
          if (path === "/form") {
            return html(
              res,
              `<form method="post" action="/submit307"><input name="item" value="cart-item"><button type="submit">إرسال</button></form>`,
            );
          }
          if (path === "/submit307") return send(res, 307, { location: "/resubmit" }, "");
          if (path === "/resubmit") return html(res, "<p>resubmit page</p>");
          return send(res, 404, {}, "not found");
        },
      },
      async ({ site, page, guard }) => {
        await page.goto(`${site.origin}/form`);
        await page.click("button[type=submit]");
        await page.waitForURL(`${site.origin}/resubmit`);
        expect(await page.getByText("resubmit page").isVisible()).toBe(true);
        expect(
          site.hits.some(
            (h) => h.method === "POST" && h.path === "/resubmit" && h.body.includes("cart-item"),
          ),
        ).toBe(true);
        expect(guard.blocked).toEqual([]);
      },
    );
  });

  it("does not touch documents of subframes, so a gateway frame may follow its own redirects", {
    timeout: TEST_TIMEOUT,
  }, async () => {
    await run(
      {
        site: (req, res, _body, other) => {
          const path = new URL(req.url ?? "/", "http://127.0.0.1").pathname;
          if (path === "/") {
            return html(res, `<iframe src="/frame-redirect" title="بوابة الدفع"></iframe>`);
          }
          if (path === "/frame-redirect") return redirect(res, `${other.origin}/hit`);
          return send(res, 404, {}, "not found");
        },
      },
      async ({ site, other, page, guard }) => {
        await page.goto(`${site.origin}/`);
        await sleep(SETTLE_MS * 2);
        expect(other.hits.map((h) => h.path)).toEqual(["/hit"]);
        expect(guard.blocked).toEqual([]);
      },
    );
  });

  it("resolves relative and protocol-relative locations before asking the scope", {
    timeout: TEST_TIMEOUT,
  }, async () => {
    let next: "relative" | "protocol-relative" = "relative";
    await run(
      {
        site: (req, res, _body, other) => {
          const path = new URL(req.url ?? "/", "http://127.0.0.1").pathname;
          if (path === "/") {
            return html(res, `<a id="go" href="/redirect">اذهب</a>`);
          }
          if (path === "/redirect") {
            if (next === "relative") return redirect(res, "/final");
            return redirect(res, `//127.0.0.1:${new URL(other.origin).port}/hit`);
          }
          if (path === "/final") return html(res, "<p>final page</p>");
          return send(res, 404, {}, "not found");
        },
      },
      async ({ site, other, page, guard }) => {
        await page.goto(`${site.origin}/`);
        await page.click("#go");
        await page.waitForURL(`${site.origin}/final`);
        expect(guard.blocked).toEqual([]);

        next = "protocol-relative";
        await page.goto(`${site.origin}/redirect`).catch(() => undefined);
        await sleep(SETTLE_MS);
        expect(other.hits).toEqual([]);
        expect(guard.blocked).toEqual([
          {
            url: `http://127.0.0.1:${new URL(other.origin).port}/hit`,
            from: `${site.origin}/redirect`,
            status: 302,
          },
        ]);
      },
    );
  });

  it("stops watching after close, letting an off-site redirect through again", {
    timeout: TEST_TIMEOUT,
  }, async () => {
    await run(
      {
        site: (req, res, _body, other) => {
          const path = new URL(req.url ?? "/", "http://127.0.0.1").pathname;
          if (path === "/redirect") return redirect(res, `${other.origin}/hit`);
          return send(res, 404, {}, "not found");
        },
      },
      async ({ site, other, page, guard }) => {
        await page.goto(`${site.origin}/redirect`).catch(() => undefined);
        await sleep(SETTLE_MS);
        expect(other.hits).toEqual([]);
        await guard.close();
        const error = await page.goto(`${site.origin}/redirect`).then(
          () => undefined,
          (e: unknown) => e,
        );
        expect(error).toBeUndefined();
        expect(page.url()).toBe(`${other.origin}/hit`);
        expect(other.hits.map((h) => h.path)).toEqual(["/hit"]);
      },
    );
  });
});
