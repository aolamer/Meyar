import { type Browser, chromium, type Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { pageSnapshot, SNAPSHOT_SIZE_CAP } from "../src/browser/snapshot.js";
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

function links(from: number, to: number): string {
  const parts: string[] = [];
  for (let index = from; index < to; index += 1) {
    parts.push(`<li><a href="/p${index}">عنصر رقم ${index}</a></li>`);
  }
  return `<ul>${parts.join("")}</ul>`;
}

describe("page snapshot", () => {
  it("returns the AI snapshot with refs", { timeout: TIMEOUT }, async () => {
    await withPage(
      `<!doctype html><html dir="rtl"><body><main><h1>عنوان المتجر</h1><a href="/buy">رابط</a></main></body></html>`,
      async (page) => {
        const result = await pageSnapshot(page);
        expect(result.part).toBe(0);
        expect(result.hasMore).toBe(false);
        expect(result.text).toContain("عنوان المتجر");
        expect(result.text).toMatch(/\[ref=e\d+\]/);
      },
    );
  });

  it("applies the redaction hook to all text before it is returned", {
    timeout: TIMEOUT,
  }, async () => {
    await withPage(
      `<!doctype html><html dir="rtl"><body><main><h1>اتصل على 0551234567</h1><p>كلمة سرية secret هنا</p></main></body></html>`,
      async (page) => {
        const redact = (text: string): string =>
          text.replaceAll("secret", "[محذوف]").replaceAll("0551234567", "[رقم]");
        const small = await pageSnapshot(page, { redact });
        expect(small.text).not.toContain("secret");
        expect(small.text).not.toContain("0551234567");
        expect(small.text).toContain("[محذوف]");
        expect(small.text).toContain("[رقم]");
        const many = `${links(0, 900)}<main><p>secret في الرئيسة</p></main>`;
        const site = await startSite((_req, res) =>
          send(res, 200, { "content-type": "text/html; charset=utf-8" }, many),
        );
        await page.goto(site.origin);
        const over = await pageSnapshot(page, { redact, maxChars: 600 });
        expect(over.text).toMatch(/truncated/i);
        expect(over.text).not.toContain("secret");
        expect(over.text).toContain("[محذوف]");
        const next = await pageSnapshot(page, { redact, maxChars: 600, part: 1 });
        expect(next.text).not.toContain("secret");
        await site.close();
      },
    );
  });

  it("cuts to the main region over the cap and continues in the next part", {
    timeout: TIMEOUT,
  }, async () => {
    await withPage(
      `<!doctype html><html dir="rtl"><body>${links(0, 300)}<main><h1>الرئيسة هنا</h1>${links(300, 302)}</main></body></html>`,
      async (page) => {
        const full = await page.ariaSnapshot({ mode: "ai" });
        expect(full.length).toBeGreaterThan(1500);
        const maxChars = 600;
        const first = await pageSnapshot(page, { maxChars });
        expect(first.text).toMatch(/truncated/i);
        expect(first.text).toContain("الرئيسة هنا");
        expect(first.text).toContain("[ref=");
        expect(first.text).not.toContain("عنصر رقم 10");
        expect(first.hasMore).toBe(true);
        const second = await pageSnapshot(page, { maxChars, part: 1 });
        expect(second.text).toBe(full.slice(maxChars, maxChars * 2));
        expect(second.part).toBe(1);
        const last = await pageSnapshot(page, {
          maxChars,
          part: Math.ceil(full.length / maxChars),
        });
        expect(last.hasMore).toBe(false);
        const after = await pageSnapshot(page, {
          maxChars,
          part: Math.ceil(full.length / maxChars) + 1,
        });
        expect(after.text).toBe("");
        expect(after.hasMore).toBe(false);
      },
    );
  });

  it("falls back to the first chunk when there is no main region", {
    timeout: TIMEOUT,
  }, async () => {
    await withPage(
      `<!doctype html><html dir="rtl"><body>${links(0, 300)}</body></html>`,
      async (page) => {
        const full = await page.ariaSnapshot({ mode: "ai" });
        const maxChars = 600;
        const first = await pageSnapshot(page, { maxChars });
        expect(first.text).toMatch(/truncated/i);
        expect(first.text).toContain(full.slice(0, 50).trim().slice(0, 20));
        expect(first.text.length).toBeLessThanOrEqual(maxChars + 200);
        expect(first.hasMore).toBe(true);
      },
    );
  });

  it("caps at the default size constant when no cap is given", { timeout: TIMEOUT }, async () => {
    expect(SNAPSHOT_SIZE_CAP).toBe(12000);
    await withPage(
      `<!doctype html><html dir="rtl"><body>${links(0, 600)}</body></html>`,
      async (page) => {
        const full = await page.ariaSnapshot({ mode: "ai" });
        expect(full.length).toBeGreaterThan(SNAPSHOT_SIZE_CAP);
        const result = await pageSnapshot(page);
        expect(result.text).toMatch(/truncated/i);
        expect(result.hasMore).toBe(true);
        expect(result.text.length).toBeLessThanOrEqual(SNAPSHOT_SIZE_CAP + 200);
      },
    );
  });

  it("changes nothing by default", { timeout: TIMEOUT }, async () => {
    await withPage(
      `<!doctype html><html dir="rtl"><body><main><p>نص عادي 123</p></main></body></html>`,
      async (page) => {
        const result = await pageSnapshot(page);
        expect(result.text).toBe(await page.ariaSnapshot({ mode: "ai" }));
      },
    );
  });
});
