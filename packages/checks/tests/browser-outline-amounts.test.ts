import { type Browser, chromium, type Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { outlinePage, outlinePicked } from "../src/browser/outline.js";
import { formatOutline, type OutlineItem } from "../src/map/inspect.js";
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

/** The amounts of an outline: the items with role text that the selector does not list. */
function amountsOf(items: readonly OutlineItem[]): OutlineItem[] {
  return items.filter((item) => item.role === "text");
}

describe("the outline lists amounts the selector does not match", () => {
  it("gives the smallest element that holds the whole amount, not the span inside it", {
    timeout: TIMEOUT,
  }, async () => {
    await withPage(
      `<main><h1>Dates</h1><p class="price">99.00 <span>SAR</span></p></main>`,
      async (page) => {
        const amounts = amountsOf(await outlinePage(page, true));
        expect(amounts.map((item) => [item.tag, item.text, item.css])).toEqual([
          ["p", "99.00 SAR", "main p.price"],
        ]);
      },
    );
  });

  it("reads Western, Arabic-Indic and Persian digits, and each currency marker", {
    timeout: TIMEOUT,
  }, async () => {
    const body = `<main>
      <p class="a">1,234.50 SAR</p>
      <p class="b">٩٩٫٠٠ ر.س</p>
      <p class="c">۴۵ ريال</p>
      <p class="d">12 SR</p>
      <p class="e">7 ﷼</p>
      <p class="f">8 ⃁</p>
    </main>`;
    await withPage(body, async (page) => {
      const texts = amountsOf(await outlinePage(page, true)).map((item) => item.text);
      expect(texts).toEqual(["1,234.50 SAR", "٩٩٫٠٠ ر.س", "۴۵ ريال", "12 SR", "7 ﷼", "8 ⃁"]);
    });
  });

  it("does not list a paragraph that only mentions a price, or a number without a currency", {
    timeout: TIMEOUT,
  }, async () => {
    const long = `The delivery cost is 15 SAR for every order that goes to the whole kingdom and more`;
    await withPage(`<main><p>${long}</p><p>5 items in the box</p></main>`, async (page) => {
      expect(amountsOf(await outlinePage(page, true))).toEqual([]);
    });
  });

  it("marks an amount drawn with a line through it, and no other", {
    timeout: TIMEOUT,
  }, async () => {
    const body = `<main>
      <p class="old"><s>120.00 SAR</s></p>
      <p class="now" style="text-decoration: line-through">110.00 SAR</p>
      <p class="price">100.00 SAR</p>
    </main>`;
    await withPage(body, async (page) => {
      const amounts = amountsOf(await outlinePage(page, true));
      expect(amounts.map((item) => [item.text, item.struckThrough === true])).toEqual([
        ["120.00 SAR", true],
        ["110.00 SAR", true],
        ["100.00 SAR", false],
      ]);
      const text = formatOutline(amounts, "/product");
      expect(text).toContain("css: main s  (struck through)");
      expect(text.split("\n").filter((line) => line.includes("100.00 SAR"))[0]).not.toContain(
        "struck through",
      );
    });
  });

  it("comes after the listed items, in document order, with its own limit of 40", {
    timeout: TIMEOUT,
  }, async () => {
    const links = Array.from(
      { length: 45 },
      (_, index) => `<a href="/p${index}">Link ${index}</a>`,
    );
    const prices = Array.from({ length: 45 }, (_, index) => `<p class="x">${index + 1}.00 SAR</p>`);
    const body = `<main>${prices[0]}${links.join("")}${prices.slice(1).join("")}</main>`;
    await withPage(body, async (page) => {
      const items = await outlinePage(page, true);
      const listed = items.filter((item) => item.role !== "text");
      const amounts = amountsOf(items);
      expect(listed).toHaveLength(45);
      expect(amounts).toHaveLength(40);
      expect(items.slice(0, listed.length).every((item) => item.role !== "text")).toBe(true);
      expect(amounts[0]?.text).toBe("1.00 SAR");
      expect(amounts[39]?.text).toBe("40.00 SAR");
    });
  });

  it("keeps the text cleaned, even with a line break and a direction mark in the amount", {
    timeout: TIMEOUT,
  }, async () => {
    const body = `<main><p class="price">99.00&#10;&#x200F;&#x202E;SAR</p>
      <p class="line">Total:&#13;&#10;250.00 &#x2066;SAR&#x2069;</p></main>`;
    await withPage(body, async (page) => {
      const amounts = amountsOf(await outlinePage(page, true));
      expect(amounts.map((item) => item.text)).toEqual(["99.00 SAR", "Total: 250.00 SAR"]);
      const text = formatOutline(amounts, "/");
      const lines = text.split("\n");
      expect(lines.filter((line) => line.startsWith("[")).length).toBe(2);
      expect(text).not.toMatch(/[‪-‮⁦-⁩‏]/u);
    });
  });

  it("is listed only when it is asked for: the explorer reads the outline without the amounts", {
    timeout: TIMEOUT,
  }, async () => {
    const body = `<main><a href="/a">Shop</a><p class="price">5.00 SAR</p></main>`;
    await withPage(body, async (page) => {
      expect((await outlinePage(page)).map((item) => item.text)).toEqual(["Shop"]);
    });
  });

  it("is not listed inside a cover's outline, and the picked positions do not change", {
    timeout: TIMEOUT,
  }, async () => {
    await withPage(
      `<main><a href="/a">Shop</a><p class="price">5.00 SAR</p></main>`,
      async (page) => {
        const picked = await outlinePicked(page, [0]);
        expect(picked.map((item) => item.text)).toEqual(["Shop"]);
      },
    );
  });

  it("keeps the count of matches for an amount's selector", {
    timeout: TIMEOUT,
  }, async () => {
    const body = `<main><div class="row"><p class="price">10.00 SAR</p></div>
      <div class="row"><p class="price">12.00 SAR</p></div></main>`;
    await withPage(body, async (page) => {
      const amounts = amountsOf(await outlinePage(page, true));
      expect(amounts.map((item) => [item.css, item.matches])).toEqual([
        ["main p.price", 2],
        ["main p.price", 2],
      ]);
      expect(formatOutline(amounts, "/")).toContain("(selector matches 2)");
    });
  });
});
