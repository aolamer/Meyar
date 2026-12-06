import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { type Browser, chromium, type Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ScreenshotSaver } from "../src/browser/screenshot.js";
import { send, startSite } from "./test-servers.js";

const TIMEOUT = 30_000;

let browser: Browser;

beforeAll(async () => {
  browser = await chromium.launch({ chromiumSandbox: false });
});

afterAll(async () => {
  await browser.close();
});

async function withPage(
  body: string,
  run: (page: Page, origin: string) => Promise<void>,
): Promise<void> {
  const site = await startSite((_req, res) =>
    send(res, 200, { "content-type": "text/html; charset=utf-8" }, body),
  );
  const context = await browser.newContext();
  const page = await context.newPage();
  try {
    await page.goto(site.origin);
    await run(page, site.origin);
  } finally {
    await context.close();
    await site.close();
  }
}

/** Reads the dimensions a JPEG header declares, walking the marker segments. */
async function jpegSize(file: string): Promise<{ width: number; height: number }> {
  const bytes = await readFile(file);
  expect(bytes[0]).toBe(0xff);
  expect(bytes[1]).toBe(0xd8);
  let offset = 2;
  while (offset + 9 < bytes.length) {
    if (bytes[offset] !== 0xff) {
      offset += 1;
      continue;
    }
    const marker = bytes[offset + 1] ?? 0;
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      const height = ((bytes[offset + 5] ?? 0) << 8) | (bytes[offset + 6] ?? 0);
      const width = ((bytes[offset + 7] ?? 0) << 8) | (bytes[offset + 8] ?? 0);
      return { width, height };
    }
    const length = ((bytes[offset + 2] ?? 0) << 8) | (bytes[offset + 3] ?? 0);
    offset += 2 + length;
  }
  throw new Error("no JPEG start-of-frame marker found");
}

describe("screenshots", () => {
  it("saves viewport JPEGs under evidence with names built from a counter only", {
    timeout: TIMEOUT,
  }, async () => {
    await withPage(
      `<!doctype html><html dir="rtl"><body><h1>صفحة/تجريبية: بطاقة ائتمان</h1><p>نص طويل جدا "لا يصل" لأسماء الملفات</p></body></html>`,
      async (page) => {
        const outDir = await mkdtemp(path.join(tmpdir(), "sell-ready-shot-"));
        const saver = new ScreenshotSaver(outDir);
        const first = await saver.take(page);
        expect(first).toBe(path.join("evidence", "screenshot-1.jpg").replace(/\\/gu, "/"));
        const saved = await readFile(path.join(outDir, "evidence", "screenshot-1.jpg"));
        expect(saved[0]).toBe(0xff);
        expect(saved[1]).toBe(0xd8);
        const viewport = page.viewportSize() ?? { width: 0, height: 0 };
        const size = await jpegSize(path.join(outDir, "evidence", "screenshot-1.jpg"));
        expect(size.height).toBe(viewport.height);
        const second = await saver.take(page);
        expect(second).toBe(path.join("evidence", "screenshot-2.jpg").replace(/\\/gu, "/"));
      },
    );
  });

  it("masks the given locators", { timeout: TIMEOUT }, async () => {
    await withPage(
      `<!doctype html><html dir="rtl"><body><p id="secret">0551234567</p><p>نص ظاهر</p></body></html>`,
      async (page) => {
        const outDir = await mkdtemp(path.join(tmpdir(), "sell-ready-mask-"));
        const saver = new ScreenshotSaver(outDir);
        const plain = await saver.take(page);
        const masked = await saver.take(page, { masks: [page.locator("#secret")] });
        expect(masked).toBe(path.join("evidence", "screenshot-2.jpg").replace(/\\/gu, "/"));
        const plainBytes = await readFile(path.join(outDir, "evidence", "screenshot-1.jpg"));
        const maskedBytes = await readFile(path.join(outDir, "evidence", "screenshot-2.jpg"));
        expect(Buffer.compare(plainBytes, maskedBytes)).not.toBe(0);
        void plain;
      },
    );
  });

  it("covers the whole document only when asked", { timeout: TIMEOUT }, async () => {
    await withPage(
      `<!doctype html><html dir="rtl"><body><div style="height: 3000px;">صفحة طويلة</div></body></html>`,
      async (page) => {
        const outDir = await mkdtemp(path.join(tmpdir(), "sell-ready-full-"));
        const saver = new ScreenshotSaver(outDir);
        await saver.take(page);
        const viewport = page.viewportSize() ?? { width: 0, height: 0 };
        const viewportShot = await jpegSize(path.join(outDir, "evidence", "screenshot-1.jpg"));
        expect(viewportShot.height).toBe(viewport.height);
        await saver.take(page, { fullPage: true });
        const fullShot = await jpegSize(path.join(outDir, "evidence", "screenshot-2.jpg"));
        expect(fullShot.height).toBeGreaterThan(viewport.height);
      },
    );
  });
});
