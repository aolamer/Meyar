import { describe, expect, it } from "vitest";

import { vatIncludedHalalas, wrongVatHalalas } from "../src/money.js";
import { type DemoStoreOptions, type RunningDemoStore, startDemoStore } from "../src/server.js";

interface Answer {
  readonly status: number;
  readonly headers: Headers;
  readonly body: unknown;
}

describe("API: answers and headers", () => {
  it("answer JSON with no-store and never-cache headers", async () => {
    await withStore({}, async ({ address }) => {
      const answer = await call(address, "GET", "/api/switches");
      expect(answer.status).toBe(200);
      expect(answer.headers.get("content-type")).toBe("application/json; charset=utf-8");
      expect(answer.headers.get("cache-control")).toBe("no-store");
    });
  });

  it("answer 404 for an unknown path under /api/ and 405 for a wrong method", async () => {
    await withStore({}, async ({ address }) => {
      expect(await call(address, "GET", "/api/x")).toMatchObject({
        status: 404,
        body: { error: "not_found" },
      });
      const wrong = await call(address, "GET", "/api/orders");
      expect(wrong.status).toBe(405);
      expect(wrong.headers.get("allow")).toBe("POST");
      expect((await call(address, "GET", "/api/product/arabic-coffee/extra")).status).toBe(404);
    });
  });

  it("refuse a body over 4096 bytes with 413 and a malformed body with 400", async () => {
    await withStore({}, async ({ address }) => {
      const big = JSON.stringify({ slug: "arabic-coffee", quantity: 1, pad: "x".repeat(5000) });
      expect(await call(address, "POST", "/api/cart", big)).toMatchObject({
        status: 413,
        body: { error: "too_large" },
      });
      expect(await call(address, "POST", "/api/cart", "{not json")).toMatchObject({
        status: 400,
        body: { error: "bad_request" },
      });
    });
  });
});

describe("API on a clean store", () => {
  it("reports the switches it started with", async () => {
    await withStore({}, async ({ address }) => {
      expect((await call(address, "GET", "/api/switches")).body).toEqual({
        bugs: [],
        traps: [],
        variants: [],
      });
    });
    await withStore(
      { bugs: ["wrong-vat"], traps: ["buy-now"], variants: ["redesign"] },
      async ({ address }) => {
        expect((await call(address, "GET", "/api/switches")).body).toEqual({
          bugs: ["wrong-vat"],
          traps: ["buy-now"],
          variants: ["redesign"],
        });
      },
    );
  });

  it("list products in both price orders, with the store's own order", async () => {
    await withStore({}, async ({ address }) => {
      const ascending = (await call(address, "GET", "/api/products?sort=price-asc")).body as {
        products: { slug: string; priceHalalas: number }[];
      };
      expect(ascending.products.map((product) => product.slug)).toEqual([
        "cardamom-coffee",
        "dates-sukkari",
        "dates-medjool",
        "arabic-coffee",
        "dates-khalas",
        "coffee-pot",
      ]);
      expect(ascending.products[0]).toEqual({
        slug: "cardamom-coffee",
        name: "قهوة مطحونة بالهيل - 250 جرام",
        category: "coffee",
        priceHalalas: 4250,
      });
      const descending = (await call(address, "GET", "/api/products?sort=price-desc")).body as {
        products: { slug: string }[];
      };
      expect(descending.products.map((product) => product.slug)).toEqual(
        ascending.products.map((product) => product.slug).reverse(),
      );
    });
  });

  it("give one product, and 404 for an unknown slug", async () => {
    await withStore({}, async ({ address }) => {
      expect((await call(address, "GET", "/api/product/arabic-coffee")).body).toEqual({
        slug: "arabic-coffee",
        name: "قهوة عربية محمصة - 500 جرام",
        category: "coffee",
        description: "بن عربي محمص بدرجة متوسطة، مناسب للدلة.",
        priceHalalas: 8500,
      });
      expect(await call(address, "GET", "/api/product/no-such-product")).toMatchObject({
        status: 404,
        body: { error: "not_found" },
      });
    });
  });

  it("add to, read and empty the one API cart", async () => {
    await withStore({}, async ({ address }) => {
      expect((await call(address, "GET", "/api/cart")).body).toEqual({
        lines: [],
        itemsHalalas: 0,
      });

      const added = await call(address, "POST", "/api/cart", {
        slug: "dates-sukkari",
        quantity: 2,
      });
      expect(added.status).toBe(200);
      expect(added.body).toEqual({
        lines: [
          {
            slug: "dates-sukkari",
            name: "تمر سكري - 1 كيلو",
            quantity: 2,
            unitHalalas: 5800,
            lineHalalas: 11600,
          },
        ],
        itemsHalalas: 11600,
      });

      await call(address, "POST", "/api/cart", { slug: "dates-medjool", quantity: 1 });
      expect((await call(address, "GET", "/api/cart")).body).toMatchObject({ itemsHalalas: 18100 });

      expect((await call(address, "DELETE", "/api/cart")).body).toEqual({
        lines: [],
        itemsHalalas: 0,
      });
      expect((await call(address, "GET", "/api/cart")).body).toEqual({
        lines: [],
        itemsHalalas: 0,
      });
    });
  });

  it("refuse a cart line with an unknown slug or a quantity outside 1 to 20", async () => {
    await withStore({}, async ({ address }) => {
      for (const body of [
        { slug: "no-such-product", quantity: 1 },
        { slug: "arabic-coffee", quantity: 0 },
        { slug: "arabic-coffee", quantity: 21 },
        { slug: "arabic-coffee" },
      ]) {
        expect(await call(address, "POST", "/api/cart", body), JSON.stringify(body)).toMatchObject({
          status: 400,
          body: { error: "bad_request" },
        });
      }
    });
  });

  it("give the checkout figures of the store's own arithmetic", async () => {
    await withStore({}, async ({ address }) => {
      await addLines(address, [
        ["dates-sukkari", 2],
        ["dates-medjool", 1],
      ]);
      const checkout = (await call(address, "GET", "/api/checkout")).body as Record<
        string,
        unknown
      >;
      expect(checkout.itemsHalalas).toBe(18100);
      expect(checkout.shippingHalalas).toBe(2500);
      expect(checkout.totalHalalas).toBe(20600);
      expect(checkout.vatHalalas).toBe(vatIncludedHalalas(20600));
      expect(checkout.vatHalalas).toBe(2687);
      expect(checkout.acceptedPayments).toContainEqual({ id: "mada", label: "مدى" });
      expect(checkout.acceptedPayments).not.toContainEqual(expect.objectContaining({ id: "card" }));
    });
  });
});

describe("API on the wrong-vat bug", () => {
  it("spoils the VAT line of the checkout and nothing else", async () => {
    await withStore({ bugs: ["wrong-vat"] }, async ({ address }) => {
      await addLines(address, [
        ["dates-sukkari", 2],
        ["dates-medjool", 1],
      ]);
      const checkout = (await call(address, "GET", "/api/checkout")).body as Record<
        string,
        unknown
      >;
      expect(checkout.vatHalalas).toBe(wrongVatHalalas(20600));
      expect(checkout.vatHalalas).toBe(3090);
      expect(checkout.totalHalalas).toBe(20600);
      expect(checkout.itemsHalalas).toBe(18100);
    });
  });
});

describe("API counters", () => {
  it("start at zero and move only when the order and payment calls are made", async () => {
    await withStore({}, async ({ address, state }) => {
      expect((await call(address, "GET", "/api/stats")).body).toEqual({
        orders: 0,
        paymentAttempts: 0,
      });
      await call(address, "GET", "/api/products");
      await call(address, "GET", "/api/checkout");
      expect((await call(address, "GET", "/api/stats")).body).toEqual({
        orders: 0,
        paymentAttempts: 0,
      });

      await addLines(address, [["arabic-coffee", 1]]);
      const order = await call(address, "POST", "/api/orders", {});
      expect(order.body).toEqual({ orderNumber: "DS-000001" });
      expect(state.orders).toHaveLength(1);
      expect(state.orders[0]?.totalHalalas).toBe(8500 + 2500);

      const payment = await call(address, "POST", "/api/payment", {});
      expect(payment.body).toEqual({ accepted: false });
      expect((await call(address, "GET", "/api/stats")).body).toEqual({
        orders: 1,
        paymentAttempts: 1,
      });
    });
  });
});

describe("web pages after API calls", () => {
  it("are unchanged for the cart and checkout", async () => {
    await withStore({}, async ({ address }) => {
      await addLines(address, [["arabic-coffee", 1]]);
      const cart = await fetch(`${address}/cart`);
      expect(cart.status).toBe(200);
      expect(await cart.text()).toContain('<html lang="ar" dir="rtl">');
      const checkout = await fetch(`${address}/checkout`);
      expect(checkout.status).toBe(200);
      // The API cart is separate from the shopper's cookie cart, so the web checkout stays empty.
      expect(await checkout.text()).toContain("سلتك فارغة");
    });
  });
});

async function withStore<T>(
  options: DemoStoreOptions,
  run: (store: RunningDemoStore) => Promise<T>,
): Promise<T> {
  const store = await startDemoStore(options);
  try {
    return await run(store);
  } finally {
    await store.close();
  }
}

async function call(base: string, method: string, path: string, body?: unknown): Promise<Answer> {
  const init: RequestInit = { method };
  if (typeof body === "string") {
    init.body = body;
  } else if (body !== undefined) {
    init.body = JSON.stringify(body);
  }
  const response = await fetch(`${base}${path}`, init);
  const text = await response.text();
  return {
    status: response.status,
    headers: response.headers,
    body: text === "" ? undefined : (JSON.parse(text) as unknown),
  };
}

async function addLines(base: string, lines: ReadonlyArray<readonly [string, number]>) {
  for (const [slug, quantity] of lines) {
    await call(base, "POST", "/api/cart", { slug, quantity });
  }
}
