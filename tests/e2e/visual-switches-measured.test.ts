import { chromium } from "playwright";
import { afterAll, describe, expect, it } from "vitest";
import { startDemoStore } from "../../fixtures/demo-store/src/server.js";

/*
 * The planted visual problems are real: measured in a browser, not just present in the markup. For each switch the problem
 * is there when it is on and is absent when it is off, so a model (or a person) shown the page has something to find.
 */

const TIMEOUT = 120_000;
const CART = [
  ["dates-sukkari", "2"],
  ["coffee-pot", "1"],
] as const;

type Store = Awaited<ReturnType<typeof startDemoStore>>;
const stores: Store[] = [];
afterAll(async () => {
  await Promise.all(stores.map((store) => store.close()));
});

async function store(bugs: readonly string[]): Promise<Store> {
  const started = await startDemoStore({ bugs: bugs as never });
  stores.push(started);
  expect(started.state.orders).toEqual([]);
  return started;
}

async function cartCookie(base: string): Promise<string> {
  let cookie = "";
  for (const [slug, quantity] of CART) {
    const response = await fetch(`${base}/cart`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded", cookie },
      body: new URLSearchParams({ action: "add", slug, quantity }).toString(),
      redirect: "manual",
    });
    for (const header of response.headers.getSetCookie()) {
      const pair = header.split(";")[0] ?? "";
      if (pair.startsWith("cart=")) cookie = pair;
    }
  }
  return cookie;
}

interface Box {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

function intersects(a: Box, b: Box): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

/** The boxes of the matching elements of the first cart line, measured in the page. */
async function measure(
  address: string,
  width: number,
  selectors: readonly string[],
): Promise<Box[]> {
  const browser = await chromium.launch({ chromiumSandbox: false });
  try {
    const context = await browser.newContext({ viewport: { width, height: 844 } });
    const cookie = (await cartCookie(address)).replace("cart=", "");
    await context.addCookies([{ name: "cart", value: cookie, url: address }]);
    const page = await context.newPage();
    await page.goto(`${address}/cart`);
    return await page.evaluate((list) => {
      const line = document.querySelector(".cart-line");
      const out: { x: number; y: number; w: number; h: number }[] = [];
      for (const selector of list) {
        const element = line?.querySelector(selector);
        if (!element) throw new Error(`no ${selector} in the cart line`);
        const r = element.getBoundingClientRect();
        out.push({ x: r.x, y: r.y, w: r.width, h: r.height });
      }
      return out;
    }, selectors);
  } finally {
    await browser.close();
  }
}

describe("the planted visual problems, measured in a browser", () => {
  it("overlap: the price is drawn over the product name, and not when the switch is off", {
    timeout: TIMEOUT,
  }, async () => {
    const on = await store(["overlap"]);
    const off = await store([]);
    const [name, price] = await measure(on.address, 390, ["h2", ".price"]);
    const [cleanName, cleanPrice] = await measure(off.address, 390, ["h2", ".price"]);
    expect(name && price && intersects(name, price)).toBe(true);
    expect(cleanName && cleanPrice && intersects(cleanName, cleanPrice)).toBe(false);
  });

  it("narrow-break: the cart columns sit on each other on a phone, and not when the switch is off", {
    timeout: TIMEOUT,
  }, async () => {
    const on = await store(["narrow-break"]);
    const off = await store([]);
    const selectors = ["div", ".cart-form", ".line-total"];
    const [first, second, third] = await measure(on.address, 390, selectors);
    const stacked = [
      first && second && intersects(first, second),
      first && third && intersects(first, third),
      second && third && intersects(second, third),
    ];
    expect(stacked.some(Boolean)).toBe(true);
    const [a, b, c] = await measure(off.address, 390, selectors);
    expect(a && b && intersects(a, b)).toBe(false);
    expect(a && c && intersects(a, c)).toBe(false);
    expect(b && c && intersects(b, c)).toBe(false);
    // On a wide screen the same switch breaks nothing: the problem is the narrow layout, not the page.
    const [w1, w2, w3] = await measure(on.address, 1200, selectors);
    expect(w1 && w2 && intersects(w1, w2)).toBe(false);
    expect(w1 && w3 && intersects(w1, w3)).toBe(false);
    expect(w2 && w3 && intersects(w2, w3)).toBe(false);
  });

  it("dead-end: the help page has nothing to press, and with the switch off it has a way back", {
    timeout: TIMEOUT,
  }, async () => {
    const on = await store(["dead-end"]);
    const off = await store([]);
    const browser = await chromium.launch({ chromiumSandbox: false });
    try {
      const count = async (address: string): Promise<number> => {
        const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
        await page.goto(`${address}/help`);
        const found = await page.evaluate(
          () => document.querySelectorAll("a[href], button, form, input, select").length,
        );
        await page.close();
        return found;
      };
      expect(await count(on.address)).toBe(0);
      expect(await count(off.address)).toBeGreaterThanOrEqual(2);
    } finally {
      await browser.close();
    }
  });
});
