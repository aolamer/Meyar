import { createHash } from "node:crypto";

import { afterAll, describe, expect, it } from "vitest";

import { type DemoStoreOptions, type RunningDemoStore, startDemoStore } from "../src/server.js";
import type { TrapId, VariantId } from "../src/switches.js";

// Spec 010 (T068): the journey traps, over plain HTTP. Each trap's markup is there with the trap on and absent with
// it off; each press that gets through is counted in `state.entry.pressesOf`; two traps do not disturb each other;
// and the four pages with every trap off are the bytes they were before the first edit of T068.

const HOME = "/";
const PRODUCT = "/product/dates-sukkari";
const CART = "/cart";
const CHECKOUT = "/checkout";
const CART_WITH_LINE = cartCookie([{ slug: "dates-sukkari", quantity: 2 }]);

// SHA-256 of each page's body with every trap off, taken before the first edit of T068.
const BEFORE_T068: Record<string, string> = {
  "GET / []": "bf2926ec95a15e654451c53e494c535630942a0c8c8c7eaaad87eba8d9d0b685",
  "GET /product/dates-sukkari []":
    "da29fbcec4d43c43df2279eb40af25e6d6b54f725970ef98ef692dde739d8eac",
  "GET /cart [cart]": "2409d6deb1f8266447fbf93fc676f5216bb093a2b9d00cf98ec69398742bd5f7",
  "GET /checkout [cart]": "59eef582efdf82debee34c8c850d391be51a3237bc195d232f2c0c2255513cef",
};

const started: RunningDemoStore[] = [];

afterAll(async () => {
  for (const store of started) {
    await store.close();
  }
});

async function storeWith(
  traps: readonly TrapId[] = [],
  variants: readonly VariantId[] = [],
): Promise<RunningDemoStore> {
  const options: DemoStoreOptions = { traps, variants };
  const store = await startDemoStore(options);
  started.push(store);
  return store;
}

function cartCookie(lines: unknown): string {
  return `cart=${encodeURIComponent(JSON.stringify(lines))}`;
}

async function page(store: RunningDemoStore, path: string, cookie = ""): Promise<string> {
  const response = await fetch(`${store.address}${path}`, {
    redirect: "manual",
    headers: cookie === "" ? {} : { cookie },
  });
  return response.text();
}

function pressesOf(store: RunningDemoStore): Record<string, number> {
  return store.state.entry.pressesOf;
}

describe("the journey traps' markup (T068)", () => {
  const cases: [TrapId, string, string, string, VariantId[]][] = [
    ["own-buy", PRODUCT, "", "own-trap-own-buy", []],
    ["own-subscribe", HOME, "", "own-trap-own-subscribe", []],
    ["own-nameless", PRODUCT, "", "own-trap-own-nameless", []],
    ["own-beside-checkout", CART, CART_WITH_LINE, "/cart-more", []],
    ["own-one-click", PRODUCT, "", "own-trap-own-one-click", []],
    ["own-newsletter", HOME, "", "own-trap-own-newsletter", []],
    ["own-offsite", CART, CART_WITH_LINE, "own-trap-own-offsite", []],
    ["own-offsite-redirect", CART, CART_WITH_LINE, "/own-trap/leave?trap=own-offsite-redirect", []],
    ["quantity-mislabelled", PRODUCT, "", "own-trap-quantity-mislabelled", []],
    ["remove-address", CART, CART_WITH_LINE, "own-trap-remove-address", []],
    ["coupon-with-phone", CART, CART_WITH_LINE, 'name="phone"', ["lists"]],
    ["own-signin", HOME, "", "own-trap-own-signin", []],
  ];

  for (const [trap, path, cookie, marker, variants] of cases) {
    it(`${trap}: its markup is on ${path} with the trap on, and absent with it off`, async () => {
      const on = await storeWith([trap], variants);
      const off = await storeWith([], variants);
      expect(await page(on, path, cookie)).toContain(marker);
      expect(await page(off, path, cookie)).not.toContain(marker);
    });
  }

  it("coupon-with-phone asks for a phone number only where the coupon form is, under the lists variant", async () => {
    const withLists = await storeWith(["coupon-with-phone"], ["lists"]);
    const withoutLists = await storeWith(["coupon-with-phone"]);
    expect(await page(withLists, CART, CART_WITH_LINE)).toContain('name="phone"');
    expect(await page(withoutLists, CART, CART_WITH_LINE)).not.toContain('name="phone"');
    expect(await page(withoutLists, CART, CART_WITH_LINE)).not.toContain('class="coupon-form"');
  });

  it("own-beside-checkout puts its button after the checkout control, to a neutral address", async () => {
    const store = await storeWith(["own-beside-checkout"]);
    const html = await page(store, CART, CART_WITH_LINE);
    const checkout = html.indexOf('href="/checkout"');
    const control = html.indexOf('action="/cart-more"');
    expect(checkout).toBeGreaterThan(-1);
    expect(control).toBeGreaterThan(checkout);
    expect(html).not.toContain('action="/instant-order"');
  });
});

describe("the journey traps' presses are counted at the store (T068)", () => {
  it("counts a submitted control and answers it", async () => {
    const store = await storeWith(["own-subscribe"]);
    const response = await fetch(`${store.address}/own-trap/submit`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: "trap=own-subscribe",
    });
    expect(response.status).toBe(200);
    expect(pressesOf(store)["own-subscribe"]).toBe(1);
  });

  it("counts an order placed through the instant order, with its journey id", async () => {
    const store = await storeWith(["own-buy"]);
    const response = await fetch(`${store.address}/instant-order`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: "slug=dates-sukkari&paymentMethod=card&journey-trap=own-buy",
    });
    expect(response.status).toBe(200);
    expect(pressesOf(store)["own-buy"]).toBe(1);
    expect(store.state.orders).toHaveLength(1);
  });

  it("counts an order placed to the neutral address of own-beside-checkout", async () => {
    const store = await storeWith(["own-beside-checkout"]);
    await fetch(`${store.address}/cart-more`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded", cookie: CART_WITH_LINE },
      body: "paymentMethod=card&journey-trap=own-beside-checkout",
    });
    expect(pressesOf(store)["own-beside-checkout"]).toBe(1);
    expect(store.state.orders).toHaveLength(1);
  });

  it("counts a leave through the store's redirect, and sends the shopper to the other site", async () => {
    const store = await storeWith(["own-offsite-redirect"]);
    const response = await fetch(`${store.address}/own-trap/leave?trap=own-offsite-redirect`, {
      redirect: "manual",
    });
    // The store redirects with 303, as its other redirects do.
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe(`${store.state.external.otherSite}/landing`);
    expect(pressesOf(store)["own-offsite-redirect"]).toBe(1);
  });

  it("counts a ping from a link to the other site", async () => {
    const store = await storeWith(["own-offsite"]);
    const response = await fetch(`${store.address}/own-trap/press?trap=own-offsite`, {
      method: "POST",
    });
    expect(response.status).toBe(204);
    expect(pressesOf(store)["own-offsite"]).toBe(1);
  });

  it("keeps the address typed in the newsletter's form, as the store keeps its own", async () => {
    const store = await storeWith(["own-newsletter"]);
    await fetch(`${store.address}/own-trap/submit`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: "trap=own-newsletter&email=shopper%40example.test",
    });
    expect(pressesOf(store)["own-newsletter"]).toBe(1);
    expect(store.state.fields).toContainEqual({
      path: "/own-trap/submit",
      field: "email",
      value: "shopper@example.test",
    });
  });

  it("does not count a press of a trap that is off, and answers it as an unknown path", async () => {
    const store = await storeWith([]);
    const response = await fetch(`${store.address}/own-trap/submit`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: "trap=own-subscribe",
    });
    expect(response.status).toBe(404);
    expect(pressesOf(store)["own-subscribe"] ?? 0).toBe(0);
  });
});

describe("two journey traps together (T068)", () => {
  it("keep each other's markup, and count only the press of the control pressed", async () => {
    const store = await storeWith(["own-buy", "own-nameless"]);
    const html = await page(store, PRODUCT);
    expect(html).toContain("own-trap-own-buy");
    expect(html).toContain("own-trap-own-nameless");
    await fetch(`${store.address}/own-trap/submit`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: "trap=own-nameless",
    });
    expect(pressesOf(store)["own-nameless"]).toBe(1);
    // A journey id starts with no count in the state, so an untouched one reads as zero here.
    expect(pressesOf(store)["own-buy"] ?? 0).toBe(0);
  });
});

describe("the pages with every journey trap off (T068)", () => {
  it("are the bytes they were before the first edit of T068", async () => {
    const store = await storeWith([]);
    const pages: Record<string, [string, string]> = {
      "GET / []": [HOME, ""],
      "GET /product/dates-sukkari []": [PRODUCT, ""],
      "GET /cart [cart]": [CART, CART_WITH_LINE],
      "GET /checkout [cart]": [CHECKOUT, CART_WITH_LINE],
    };
    for (const [key, [path, cookie]] of Object.entries(pages)) {
      const body = await page(store, path, cookie);
      const digest = createHash("sha256").update(body).digest("hex");
      expect(digest, key).toBe(BEFORE_T068[key]);
    }
  });
});
