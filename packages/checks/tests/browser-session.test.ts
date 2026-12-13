import { chromium } from "playwright";
import { describe, expect, it } from "vitest";
import {
  type BrowserSession,
  type BrowserSessionOptions,
  createBrowserSession,
} from "../src/browser/session.js";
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
