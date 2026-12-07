import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ScreenshotSaver } from "../src/browser/screenshot.js";
import { type BrowserSessionOptions, createBrowserSession } from "../src/browser/session.js";
import { createSiteScope } from "../src/safety/scope.js";
import { WebSurface } from "../src/surface/web.js";
import { type Handler, html, startSite } from "./test-servers.js";

const TIMEOUT = 30_000;
const SETTLE_MS = 500;
const VIEWPORT_WIDTH = 1000;
const VIEWPORT_HEIGHT = 844;

let outDir: string;

function sessionOptions(startUrl: string): BrowserSessionOptions {
  return {
    scope: createSiteScope(new URL(startUrl).origin),
    startUrl,
    productName: "sell-ready-test",
    productVersion: "1.2.3",
    sandbox: false,
    settleMs: SETTLE_MS,
  };
}

/** A button placed at absolute coordinates inside a container of the given height. */
function absoluteButton(id: string, top: number, left = 200): string {
  return `<button id="${id}" style="position:absolute;left:${left}px;top:${top}px;width:100px;height:40px">Go</button>`;
}

/** The body of a page whose absolutely placed children sit inside a container of the given height. */
function page(body: string, containerHeight: number): string {
  return `<style>body{margin:0}</style><div style="position:relative;height:${containerHeight}px">${body}</div>`;
}

async function openPage(render: Handler, viewportWidth = VIEWPORT_WIDTH) {
  const site = await startSite(render);
  const session = await createBrowserSession(sessionOptions(site.origin));
  await session.page.setViewportSize({ width: viewportWidth, height: VIEWPORT_HEIGHT });
  await session.goto(site.origin);
  return { site, session, surface: new WebSurface(session) };
}

beforeEach(async () => {
  outDir = await mkdtemp(path.join(tmpdir(), "press-point-"));
});

afterEach(async () => {
  await rm(outDir, { recursive: true, force: true });
});

describe("web pressPoint and screenPicture", () => {
  it("gives the centre of a button as a fraction of the whole-page picture", {
    timeout: TIMEOUT,
  }, async () => {
    const { site, session, surface } = await openPage((_req, res) =>
      html(res, page(absoluteButton("go", 100), 600)),
    );
    try {
      await surface.screenPicture(new ScreenshotSaver(outDir));
      const handle = session.page.locator("#go");
      const point = await surface.pressPoint(handle);
      const size = await session.page.evaluate(() => ({
        width: Math.max(document.documentElement.scrollWidth, window.innerWidth),
        height: document.documentElement.scrollHeight,
      }));
      expect(point).not.toBeNull();
      expect(point?.x).toBeCloseTo(Number(((200 + 50) / size.width).toFixed(3)), 3);
      expect(point?.y).toBeCloseTo(Number(((100 + 20) / size.height).toFixed(3)), 3);
    } finally {
      await session.close();
      await site.close();
    }
  });

  it("measures a button below the fold on the whole page and does not scroll", {
    timeout: TIMEOUT,
  }, async () => {
    const { site, session, surface } = await openPage((_req, res) =>
      html(res, page(absoluteButton("far", 2500), 3000)),
    );
    try {
      await surface.screenPicture(new ScreenshotSaver(outDir));
      const point = await surface.pressPoint(session.page.locator("#far"));
      expect(point).not.toBeNull();
      expect(point?.y).toBeCloseTo(0.84, 2);
      expect(point?.y).toBeGreaterThan(0);
      expect(point?.y).toBeLessThan(1);
      expect(await session.page.evaluate(() => window.scrollY)).toBe(0);
    } finally {
      await session.close();
      await site.close();
    }
  });

  it("photographs only the viewport for a very tall page", { timeout: TIMEOUT }, async () => {
    const { site, session, surface } = await openPage((_req, res) =>
      html(res, page(`${absoluteButton("first", 100)}${absoluteButton("deep", 8500)}`, 9000)),
    );
    try {
      const name = await surface.screenPicture(new ScreenshotSaver(outDir));
      expect(name).not.toBeNull();
      const view = await session.page.evaluate(() => ({
        width: window.innerWidth,
        height: window.innerHeight,
      }));
      expect(await surface.pressPoint(session.page.locator("#deep"))).toBeNull();
      const first = await surface.pressPoint(session.page.locator("#first"));
      expect(first).not.toBeNull();
      expect(first?.x).toBeCloseTo(Number(((200 + 50) / view.width).toFixed(3)), 3);
      expect(first?.y).toBeCloseTo(Number(((100 + 20) / view.height).toFixed(3)), 3);
    } finally {
      await session.close();
      await site.close();
    }
  });

  it("gives null for a hidden element and for a zero-size element", {
    timeout: TIMEOUT,
  }, async () => {
    const { site, session, surface } = await openPage((_req, res) =>
      html(
        res,
        page(
          `<button id="hidden" style="display:none">x</button><div id="zero" style="position:absolute;left:10px;top:10px;width:0;height:0"></div>`,
          200,
        ),
      ),
    );
    try {
      await surface.screenPicture(new ScreenshotSaver(outDir));
      expect(await surface.pressPoint(session.page.locator("#hidden"))).toBeNull();
      expect(await surface.pressPoint(session.page.locator("#zero"))).toBeNull();
    } finally {
      await session.close();
      await site.close();
    }
  });

  it("never presses: a click listener sees no click", { timeout: TIMEOUT }, async () => {
    const { site, session, surface } = await openPage((_req, res) =>
      html(
        res,
        page(
          `${absoluteButton("go", 100)}<script>window.clicks = 0; document.getElementById("go").addEventListener("click", () => { window.clicks += 1; });</script>`,
          400,
        ),
      ),
    );
    try {
      await surface.screenPicture(new ScreenshotSaver(outDir));
      const point = await surface.pressPoint(session.page.locator("#go"));
      expect(point).not.toBeNull();
      expect(
        await session.page.evaluate(() => (window as unknown as { clicks: number }).clicks),
      ).toBe(0);
    } finally {
      await session.close();
      await site.close();
    }
  });

  it("saves the picture as an evidence jpg that exists", { timeout: TIMEOUT }, async () => {
    const { site, session, surface } = await openPage((_req, res) =>
      html(res, page(absoluteButton("go", 100), 400)),
    );
    try {
      const name = await surface.screenPicture(new ScreenshotSaver(outDir));
      expect(name).toMatch(/^evidence\/screenshot-\d+\.jpg$/u);
      expect(existsSync(path.join(outDir, name ?? ""))).toBe(true);
    } finally {
      await session.close();
      await site.close();
    }
  });

  it("gives null without throwing for an element that was removed", {
    timeout: TIMEOUT,
  }, async () => {
    const { site, session, surface } = await openPage((_req, res) =>
      html(res, page(absoluteButton("gone", 100), 400)),
    );
    try {
      await surface.screenPicture(new ScreenshotSaver(outDir));
      const handle = session.page.locator("#gone");
      await session.page.evaluate(() => document.getElementById("gone")?.remove());
      await expect(surface.pressPoint(handle)).resolves.toBeNull();
    } finally {
      await session.close();
      await site.close();
    }
  });
});
