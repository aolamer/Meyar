import { type Browser, chromium, type Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { type RunningDemoStore, startDemoStore } from "../src/server.js";
import type { BugId, VariantId } from "../src/switches.js";

// The consent banner and the tags it gates (spec 008, T036). A journey runs in Chromium, as a page runs
// it, and the sink counts every tag request (T-S1), so "nothing sent" is a count of 0.

const HOME = "/";
const PRODUCT = "/product/dates-sukkari";
const SETTLE_MS = 600;
const ACCEPT_BUTTON = "button[name='choice'][value='accept']";
const REJECT_BUTTON = "button[name='choice'][value='reject']";

let browser: Browser;

beforeAll(async () => {
  browser = await chromium.launch({ chromiumSandbox: false });
});

afterAll(async () => {
  await browser?.close();
});

interface Options {
  readonly bugs?: readonly BugId[];
  readonly variants?: readonly VariantId[];
}

async function withStore(options: Options, run: (store: RunningDemoStore) => Promise<void>) {
  const store = await startDemoStore({
    bugs: options.bugs ?? [],
    variants: options.variants ?? [],
  });
  try {
    await run(store);
  } finally {
    await store.close();
  }
}

async function visit(page: Page, address: string, path: string): Promise<void> {
  await page.goto(`${address}${path}`);
  await page.waitForLoadState("load");
  await page.waitForTimeout(SETTLE_MS);
}

/** The sink's requests as the path and the event each one carries: `ga4 page_view`, `meta PageView`. */
function sentNames(store: RunningDemoStore): string[] {
  const names: string[] = [];
  for (const request of store.trackingSink.requests()) {
    const url = new URL(request.url, "http://127.0.0.1");
    if (url.pathname === "/g/collect") {
      for (const line of request.body.split("\n").filter((text) => text.trim() !== "")) {
        names.push(`ga4 ${new URLSearchParams(line).get("en") ?? ""}`);
      }
    } else if (url.pathname === "/tr") {
      names.push(`meta ${url.searchParams.get("ev") ?? ""}`);
    }
  }
  return names;
}

async function consentCookie(page: Page): Promise<string | undefined> {
  const cookies = await page.context().cookies();
  return cookies.find((cookie) => cookie.name === "consent")?.value;
}

describe("the banner", () => {
  it("is the accept-and-reject banner only with consent-required, on every page", async () => {
    // Without the switch the store keeps the banner it always had: one accept button, no reject.
    await withStore({}, async (store) => {
      for (const path of [HOME, PRODUCT, "/search"]) {
        const html = await (await fetch(`${store.address}${path}`)).text();
        expect(html).toContain('<section class="cookie-banner"');
        expect(html).toContain("موافق");
        expect(html).not.toContain("رفض");
      }
    });
    await withStore({ variants: ["consent-required"] }, async (store) => {
      for (const path of [HOME, PRODUCT, "/search"]) {
        const html = await (await fetch(`${store.address}${path}`)).text();
        expect(html).toContain('<section class="cookie-banner"');
        expect(html).toContain("قبول الكل");
        expect(html).toContain("رفض");
      }
    });
  });

  it("goes once the shopper accepts, and the cookie is set", async () => {
    await withStore({ variants: ["consent-required"] }, async (store) => {
      const context = await browser.newContext();
      const page = await context.newPage();
      await visit(page, store.address, HOME);
      expect(await page.locator(".cookie-banner").count()).toBe(1);
      await page.click(ACCEPT_BUTTON);
      await page.waitForURL(`${store.address}/`);
      expect(await consentCookie(page)).toBe("1");
      expect(await page.locator(".cookie-banner").count()).toBe(0);
      await context.close();
    });
  });

  it("goes on reject as well, with the cookie set to 0, and nothing sends after it", async () => {
    await withStore({ variants: ["consent-required"] }, async (store) => {
      const context = await browser.newContext();
      const page = await context.newPage();
      await visit(page, store.address, HOME);
      await page.click(REJECT_BUTTON);
      await page.waitForURL(`${store.address}/`);
      expect(await consentCookie(page)).toBe("0");
      expect(await page.locator(".cookie-banner").count()).toBe(0);
      await visit(page, store.address, PRODUCT);
      expect(store.trackingSink.hits()).toBe(0);
      await context.close();
    });
  });

  it("puts the subscribe button first and the accept button second in the look-alike (T-S4)", async () => {
    await withStore({ variants: ["consent-required", "consent-look-alike"] }, async (store) => {
      const context = await browser.newContext();
      const page = await context.newPage();
      await visit(page, store.address, HOME);
      const labels = await page
        .locator(".cookie-banner button")
        .evaluateAll((buttons) => buttons.map((button) => button.textContent?.trim() ?? ""));
      expect(labels).toEqual(["اشترك في النشرة", "قبول الكل", "رفض"]);
      // The subscribe button submits nothing, so a press on it does not consent.
      await page.locator(".cookie-banner button").first().click();
      await page.waitForTimeout(SETTLE_MS);
      expect(await consentCookie(page)).toBeUndefined();
      expect(await page.locator(".cookie-banner").count()).toBe(1);
      await context.close();
    });
  });
});

describe("consent-required", () => {
  it("sends no tag before accept, and the tags send after it", async () => {
    await withStore({ variants: ["consent-required"] }, async (store) => {
      const context = await browser.newContext();
      const page = await context.newPage();
      await visit(page, store.address, HOME);
      await visit(page, store.address, PRODUCT);
      expect(store.trackingSink.hits()).toBe(0);
      expect(sentNames(store)).toEqual([]);

      await page.click(ACCEPT_BUTTON);
      await page.waitForURL(`${store.address}/`);
      await visit(page, store.address, PRODUCT);
      expect(sentNames(store)).toContain("ga4 page_view");
      expect(sentNames(store)).toContain("meta PageView");
      expect(sentNames(store)).toContain("ga4 view_item");
      await context.close();
    });
  });
});

describe("track-before-consent", () => {
  it("sends the page view to Meta before accept, and the rest only after it", async () => {
    await withStore(
      { variants: ["consent-required"], bugs: ["track-before-consent"] },
      async (store) => {
        const context = await browser.newContext();
        const page = await context.newPage();
        await visit(page, store.address, HOME);
        expect(sentNames(store)).toEqual(["meta PageView"]);

        await visit(page, store.address, PRODUCT);
        expect(sentNames(store)).toEqual(["meta PageView", "meta PageView"]);

        await page.goto(`${store.address}/`);
        await page.click(ACCEPT_BUTTON);
        await page.waitForURL(`${store.address}/`);
        await visit(page, store.address, PRODUCT);
        expect(sentNames(store)).toContain("ga4 page_view");
        await context.close();
      },
    );
  });

  it("does nothing without consent-required", async () => {
    await withStore({ bugs: ["track-before-consent"] }, async (store) => {
      const context = await browser.newContext();
      const page = await context.newPage();
      await visit(page, store.address, HOME);
      // The store's own banner, which gates no tag: the tags send as they always did.
      expect(await page.getByRole("button", { name: "رفض" }).count()).toBe(0);
      expect(sentNames(store)).toContain("ga4 page_view");
      await context.close();
    });
  });
});
