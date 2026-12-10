import { type Browser, chromium, type Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readRepeatedValues } from "../src/browser/repeated.js";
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

const GRID = `
  <p class="featured">99.00 ر.س</p>
  <ul class="grid">
    <li class="card"><a href="/product/a">أ</a><p class="price">10.00 ر.س</p></li>
    <li class="card"><a href="/product/b">ب</a><p class="price">20.00 ر.س</p></li>
    <li class="card"><a href="/product/c">ج</a><p class="price"><span>30.00</span> <small>ر.س</small></p></li>
  </ul>
  <p class="hidden-price" style="display:none">40.00 ر.س</p>
  <p>نص طويل جدا فيه رقم 5 لكنه أطول من أن يكون سعرا يظهر وحده في سطر قصير</p>`;

describe("readRepeatedValues", () => {
  it("reads the prices under their one container, a price made of parts as one text, and skips the hidden and the long", {
    timeout: TIMEOUT,
  }, async () => {
    await withPage(GRID, async (page) => {
      const { values } = await readRepeatedValues(page);
      const inGrid = values.filter((value) => value.css === "ul.grid p.price");
      expect(inGrid.map((value) => value.text)).toEqual(["10.00 ر.س", "20.00 ر.س", "30.00 ر.س"]);
      expect(inGrid.every((value) => value.matches === 3)).toBe(true);
      expect(values.some((value) => value.text.includes("40.00"))).toBe(false);
      expect(values.some((value) => value.text.includes("أطول"))).toBe(false);
      expect(values.filter((value) => value.text === "30.00")).toEqual([]);
    });
  });

  it("reads each card that holds a link once per link, with the card's selector and the link's address", {
    timeout: TIMEOUT,
  }, async () => {
    await withPage(GRID, async (page) => {
      const { cards } = await readRepeatedValues(page);
      expect(cards.map((card) => card.css)).toEqual([
        "ul.grid li.card",
        "ul.grid li.card",
        "ul.grid li.card",
      ]);
      expect(cards.map((card) => new URL(card.address).pathname)).toEqual([
        "/product/a",
        "/product/b",
        "/product/c",
      ]);
      expect(cards[0]?.matches).toBe(3);
    });
  });

  it("finds no card for a link that is not in a repeated block", { timeout: TIMEOUT }, async () => {
    await withPage(
      `<nav><a href="/">الرئيسية</a></nav><main><a href="/about">من نحن</a></main>`,
      async (page) => {
        const { cards } = await readRepeatedValues(page);
        expect(cards).toEqual([]);
      },
    );
  });
});
