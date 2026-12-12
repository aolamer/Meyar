import { describe, expect, it } from "vitest";
import { type BrowserSessionOptions, createBrowserSession } from "../src/browser/session.js";
import type { RequestGuard } from "../src/safety/request-filter.js";
import { createSiteScope } from "../src/safety/scope.js";
import { html, startSite } from "./test-servers.js";

const TIMEOUT = 30_000;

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
    ...overrides,
  };
}

async function settle(ms = 1000): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

describe("the session's research options (spec 009)", () => {
  it("userAgentSuffix replaces the product tail of the browser's own user agent", {
    timeout: TIMEOUT,
  }, async () => {
    const site = await startSite((_req, res) => html(res, "<p>home</p>"));
    const session = await createBrowserSession(
      sessionOptions(site.origin, { userAgentSuffix: "Meyar/0.2.0" }),
    );
    try {
      await session.goto(site.origin);
      const agent = await session.page.evaluate(() => navigator.userAgent);
      expect(agent.endsWith(" Meyar/0.2.0")).toBe(true);
      // The suffix replaces the product tail; it is not appended after it.
      expect(agent.includes("sell-ready-test")).toBe(false);
    } finally {
      await session.close();
      await site.close();
    }
  });

  it("a guard that refuses POST keeps the page's fetch from the server, and lets GET through", {
    timeout: TIMEOUT,
  }, async () => {
    // The rule a research visit installs: reads only. Here it stands alone, on a plain session.
    const readsOnly: RequestGuard = {
      check: async (request) =>
        request.method === "GET" || request.method === "HEAD" ? null : "not_get",
      refuseSockets: true,
    };
    const site = await startSite((_req, res) =>
      html(
        res,
        `<script>
          fetch("/posted", { method: "POST", body: "x" }).catch(() => undefined);
          fetch("/read").catch(() => undefined);
        </script><p>home</p>`,
      ),
    );
    const session = await createBrowserSession(sessionOptions(site.origin, { guard: readsOnly }));
    try {
      await session.goto(site.origin);
      await settle();
      expect(site.hits.some((hit) => hit.method === "POST" && hit.path === "/posted")).toBe(false);
      expect(site.hits.some((hit) => hit.method === "GET" && hit.path === "/read")).toBe(true);
    } finally {
      await session.close();
      await site.close();
    }
  });

  it("launchArgs reach chromium.launch, so a fixture host name can reach the loopback site", {
    timeout: TIMEOUT,
  }, async () => {
    const site = await startSite((_req, res) => html(res, "<p>fixture home</p>"));
    const session = await createBrowserSession(
      sessionOptions(`http://fixture.test:${new URL(site.origin).port}/`, {
        launchArgs: [
          `--host-resolver-rules=MAP fixture.test 127.0.0.1:${new URL(site.origin).port}`,
        ],
      }),
    );
    try {
      await session.goto(`http://fixture.test:${new URL(site.origin).port}/`);
      const text = await session.page.evaluate(() => document.body.textContent ?? "");
      expect(text).toContain("fixture home");
      // The page really came from the local test server under the fixture name.
      expect(site.hits.some((hit) => hit.path === "/")).toBe(true);
    } finally {
      await session.close();
      await site.close();
    }
  });
});
