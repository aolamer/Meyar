import { chromium } from "playwright";
import { describe, expect, it } from "vitest";
import { type BrowserSessionOptions, createBrowserSession } from "../src/browser/session.js";
import { createSiteScope } from "../src/safety/scope.js";
import { RunError } from "../src/scan/errors.js";
import { html, redirect, startSite } from "./test-servers.js";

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
});
