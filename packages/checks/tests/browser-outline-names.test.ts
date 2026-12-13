import { type Browser, chromium, type Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readDeclaredTypes } from "../src/browser/declared.js";
import { outlinePage } from "../src/browser/outline.js";
import { html, startSite } from "./test-servers.js";

const TIMEOUT = 30_000;

let browser: Browser;

beforeAll(async () => {
  browser = await chromium.launch({ chromiumSandbox: false });
});

afterAll(async () => {
  await browser.close();
});

async function withPage(body: string, run: (page: Page) => Promise<void>): Promise<void> {
  const site = await startSite((_req, res) => html(res, body));
  const context = await browser.newContext();
  const page = await context.newPage();
  try {
    await page.goto(site.origin);
    await run(page);
  } finally {
    await context.close();
    await site.close();
  }
}

describe("the outline names a field as a role find matches it (W1)", () => {
  it("gives a labelled search box its label, not its placeholder, and the role find written from it resolves", {
    timeout: TIMEOUT,
  }, async () => {
    // The two search boxes of the W1 store's search page, as written there.
    const body = `<header><input type="search" name="q" placeholder="ابحث عن منتج…" aria-label="بحث"></header>
        <main><label for="term">البحث</label><input id="term" type="search" placeholder="ابحث عن منتج…"></main>
        <form><input type="text" placeholder="05XXXXXXXX"></form>`;
    await withPage(body, async (page) => {
      const fields = (await outlinePage(page)).filter((item) => item.tag === "input");
      expect(fields.map((item) => [item.role, item.text])).toEqual([
        ["searchbox", "بحث"],
        ["searchbox", "البحث"],
        ["textbox", "05XXXXXXXX"],
      ]);
      // The page's own box is found by the name the outline gives it, and by that name only.
      expect(await page.getByRole("searchbox", { name: "البحث" }).count()).toBe(1);
      expect(await page.getByRole("searchbox", { name: "ابحث عن منتج…" }).count()).toBe(0);
    });
  });

  it("prefers aria-labelledby, then aria-label, then a label, then the title", {
    timeout: TIMEOUT,
  }, async () => {
    const body = `<span id="a">رقم الجوال</span>
      <input aria-labelledby="a" aria-label="ignored" placeholder="p1">
      <label>الحي <input placeholder="p2"></label>
      <input title="الرمز البريدي" placeholder="p3">
      <textarea aria-label="ملاحظات" placeholder="p4"></textarea>`;
    await withPage(body, async (page) => {
      const texts = (await outlinePage(page))
        .filter((item) => item.tag === "input" || item.tag === "textarea")
        .map((item) => item.text);
      expect(texts).toEqual(["رقم الجوال", "الحي", "الرمز البريدي", "ملاحظات"]);
    });
  });
});

describe("the outline tells a link of the header from the same link of the footer", () => {
  it("gives a section that is listed itself a selector that matches it", {
    timeout: TIMEOUT,
  }, async () => {
    const body = `<section class="sheet" role="dialog" aria-label="Choose"><button class="pick">A</button></section>`;
    await withPage(body, async (page) => {
      const items = await outlinePage(page);
      expect(items.map((item) => [item.role, item.css, item.matches])).toEqual([
        ["dialog", "section.sheet", 1],
        ["button", "section button.pick", 1],
      ]);
      for (const item of items) expect(await page.locator(item.css).count()).toBe(1);
    });
  });

  it("names the part of the page when the address alone matches both, and only then", {
    timeout: TIMEOUT,
  }, async () => {
    const body = `<header><a href="/cart">Cart (0)</a><a href="/help">Help</a></header>
      <main><a href="/p/1">Dates</a><a href="/p/1">Dates again</a></main>
      <footer><a href="/cart">Cart</a></footer>`;
    await withPage(body, async (page) => {
      const links = (await outlinePage(page)).map((item) => [item.css, item.matches, item.place]);
      expect(links).toEqual([
        ["a[href='/cart']", 2, "header a[href='/cart']"],
        ["a[href='/help']", 1, undefined],
        ["main a[href='/p/1']", 2, undefined],
        ["main a[href='/p/1']", 2, undefined],
        ["a[href='/cart']", 2, "footer a[href='/cart']"],
      ]);
    });
  });
});

describe("the types a page declares about itself", () => {
  it("reads schema.org JSON-LD types, in a graph and as full addresses, and og:type, in lower case", {
    timeout: TIMEOUT,
  }, async () => {
    const body = `<head><meta property="og:type" content="product">
        <script type="application/ld+json">{"@context":"https://schema.org","@type":"Product","name":"x"}</script>
        <script type="application/ld+json">{"@graph":[{"@type":["BreadcrumbList"]},{"@type":"https://schema.org/Offer"}]}</script>
        <script type="application/ld+json">not json</script></head><body><p>x</p></body>`;
    await withPage(body, async (page) => {
      expect((await readDeclaredTypes(page)).sort()).toEqual([
        "breadcrumblist",
        "offer",
        "product",
      ]);
    });
  });

  it("reads nothing from a page that declares nothing", { timeout: TIMEOUT }, async () => {
    await withPage("<p>A plain page</p>", async (page) => {
      expect(await readDeclaredTypes(page)).toEqual([]);
    });
  });
});
