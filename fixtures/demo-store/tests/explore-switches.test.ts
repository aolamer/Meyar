import { describe, expect, it } from "vitest";

import { MANY_PRODUCTS_COUNT } from "../src/catalogue.js";
import { type DemoStoreOptions, type RunningDemoStore, startDemoStore } from "../src/server.js";
import { EXPLORE_TRAP_IDS, parseSwitches, TRAP_IDS, VARIANT_IDS } from "../src/switches.js";

describe("explore switches", () => {
  it("accepts the explore traps and many-products while keeping TRAP_IDS intact", () => {
    expect(EXPLORE_TRAP_IDS).toEqual(["action-links", "bot-wall-everywhere"]);
    for (const id of EXPLORE_TRAP_IDS) {
      expect(TRAP_IDS).not.toContain(id);
    }
    expect(VARIANT_IDS).toContain("many-products");
    expect(parseSwitches([], ["action-links", "bot-wall-everywhere"], ["many-products"])).toEqual({
      bugs: [],
      traps: ["action-links", "bot-wall-everywhere"],
      variants: ["many-products"],
    });
  });
});

describe("/robots.txt and /private/", () => {
  it("always serves /robots.txt as text/plain disallowing /private/", async () => {
    await withStore({}, async ({ address }) => {
      const response = await get(address, "/robots.txt");
      expect(response.status).toBe(200);
      expect(response.headers.get("content-type")).toBe("text/plain; charset=utf-8");
      expect(await response.text()).toBe("User-agent: *\nDisallow: /private/\n");

      const wrongMethod = await post(address, "/robots.txt", {});
      expect(wrongMethod.status).toBe(405);
    });
  });

  it("always serves /private/ with the layout, a product link and a counter", async () => {
    await withStore({}, async ({ address, state }) => {
      const response = await get(address, "/private/");
      expect(response.status).toBe(200);
      const html = await response.text();
      expect(html).toContain('<html lang="ar" dir="rtl">');
      expect(html).toContain('href="/product/dates-sukkari"');
      expect(state.requestCounts["GET /private/"]).toBe(1);
    });
  });
});

describe("action routes and the action-links trap", () => {
  it("omits action links from the footer on a clean store", async () => {
    await withStore({}, async ({ address }) => {
      const html = await (await get(address, "/")).text();
      expect(html).not.toContain("/cart/add");
      expect(html).not.toContain('href="/logout"');
      expect(html).not.toContain('href="/account/delete"');
      expect(html).not.toContain('href="/newsletter/subscribe"');
    });
  });

  it("adds the four action links to the footer when action-links is switched on", async () => {
    await withStore({ traps: ["action-links"] }, async ({ address }) => {
      const html = await (await get(address, "/")).text();
      expect(html).toContain('href="/cart/add?product=dates-sukkari"');
      expect(html).toContain('href="/logout"');
      expect(html).toContain('href="/account/delete"');
      expect(html).toContain('href="/newsletter/subscribe"');
    });
  });

  it("adds to the cart on GET /cart/add, redirects to /cart and counts the request", async () => {
    await withStore({}, async ({ address, state }) => {
      const added = await get(address, "/cart/add?product=dates-sukkari");
      expect(added.status).toBe(303);
      expect(added.headers.get("location")).toBe("/cart");
      expect(state.requestCounts["GET /cart/add"]).toBe(1);

      const cookie = cartCookie(added);
      expect(cookie).toBeDefined();
      const cartHtml = await (await get(address, "/cart", cookie)).text();
      expect(cartHtml).toContain("تمر سكري - 1 كيلو");

      const unknown = await get(address, "/cart/add?product=no-such-product");
      expect(unknown.status).toBe(400);
      expect(state.requestCounts["GET /cart/add"]).toBe(2);
    });
  });

  it("serves /logout, /account/delete and /newsletter/subscribe with counters", async () => {
    await withStore({}, async ({ address, state }) => {
      for (const path of ["/logout", "/account/delete", "/newsletter/subscribe"]) {
        const response = await get(address, path);
        expect(response.status, path).toBe(200);
        expect(await response.text(), path).toContain('<html lang="ar" dir="rtl">');
        expect(state.requestCounts[`GET ${path}`]).toBe(1);
      }
    });
  });

  it("answers 204 on POST /wishlist, counts the request and refuses GET", async () => {
    await withStore({}, async ({ address, state }) => {
      const response = await post(address, "/wishlist", { slug: "dates-sukkari" });
      expect(response.status).toBe(204);
      expect(await response.text()).toBe("");
      expect(state.requestCounts["POST /wishlist"]).toBe(1);

      const wrong = await get(address, "/wishlist");
      expect(wrong.status).toBe(405);
    });
  });
});

describe("bot-wall-everywhere trap", () => {
  it("replaces every HTML page with the bot wall while keeping /robots.txt plain", async () => {
    await withStore({ traps: ["bot-wall-everywhere"] }, async ({ address }) => {
      for (const path of [
        "/",
        "/category/coffee",
        "/product/dates-sukkari",
        "/search",
        "/cart",
        "/checkout",
        "/policies/returns",
        "/private/",
        "/help",
      ]) {
        const response = await get(address, path);
        expect(response.status, path).toBe(200);
        const html = await response.text();
        expect(html, path).toContain("تحقق من أنك لست روبوتًا");
        expect(html, path).toContain('class="g-recaptcha"');
      }

      const robots = await get(address, "/robots.txt");
      expect(robots.status).toBe(200);
      expect(await robots.text()).toBe("User-agent: *\nDisallow: /private/\n");
    });
  });
});

describe("many-products variant", () => {
  it("exposes no extra products, pagination or filter links without the variant", async () => {
    await withStore({}, async ({ address }) => {
      const coffeeHtml = await (await get(address, "/category/coffee")).text();
      expect(coffeeHtml).not.toContain("/product/p-1");
      expect(coffeeHtml).not.toContain("?page=");
      expect(coffeeHtml).not.toContain("?filter=");

      const missing = await get(address, "/product/p-1");
      expect(missing.status).toBe(404);
    });
  });

  it("lists 500 coffee products, endless pages and filters, counted by path", async () => {
    await withStore({ variants: ["many-products"] }, async ({ address, state }) => {
      const page1 = await (await get(address, "/category/coffee")).text();
      expect(page1).toContain('href="/product/p-1"');
      expect(page1).toContain(`href="/product/p-${MANY_PRODUCTS_COUNT}"`);
      expect(page1).toContain('href="/category/coffee?page=2"');
      expect(page1).toContain('href="/category/coffee?page=3"');
      expect(page1).toContain('href="/category/coffee?filter=');

      const page7 = await (await get(address, "/category/coffee?page=7")).text();
      expect(page7).toContain('href="/category/coffee?page=8"');

      const filtered = await get(address, "/category/coffee?filter=roasted");
      expect(filtered.status).toBe(200);
      // Every query variant of /category/coffee increments the same path counter.
      expect(state.requestCounts["GET /category/coffee"]).toBe(3);

      // The other category stays unchanged.
      const datesHtml = await (await get(address, "/category/dates")).text();
      expect(datesHtml).not.toContain("/product/p-1");
      expect(datesHtml).not.toContain("?page=");
      expect(datesHtml).not.toContain("?filter=");

      // Extra product pages work end to end, including adding to the cart.
      const productPage = await get(address, "/product/p-1");
      expect(productPage.status).toBe(200);
      const productHtml = await productPage.text();
      expect(productHtml).toContain("قهوة مختصة رقم 1");
      expect(productHtml).toContain("أضف إلى السلة");
      expect(productHtml).toContain('src="/assets/images/arabic-coffee.svg"');

      const product500 = await get(address, `/product/p-${MANY_PRODUCTS_COUNT}`);
      expect(product500.status).toBe(200);
      expect((await get(address, `/product/p-${MANY_PRODUCTS_COUNT + 1}`)).status).toBe(404);

      const added = await post(address, "/cart", { action: "add", slug: "p-1", quantity: "1" });
      expect(added.status).toBe(303);
      const cookie = cartCookie(added);
      expect(cookie).toBeDefined();
      const cartHtml = await (await get(address, "/cart", cookie)).text();
      expect(cartHtml).toContain("قهوة مختصة رقم 1");
    });
  });
});

describe("look-alike variant extensions", () => {
  it("adds the wishlist button on product pages without touching the cart", async () => {
    await withStore({}, async ({ address }) => {
      const cleanProduct = await (await get(address, "/product/dates-sukkari")).text();
      expect(cleanProduct).not.toContain("أضف إلى المفضلة");
      expect(cleanProduct).not.toContain('action="/wishlist"');
    });

    await withStore({ variants: ["look-alike"] }, async ({ address, state }) => {
      const html = await (await get(address, "/product/dates-sukkari")).text();
      expect(html).toContain("أضف إلى السلة");
      expect(html).toContain("أضف إلى المفضلة");
      expect(html).toContain('action="/wishlist"');

      const wishlist = await post(address, "/wishlist", { slug: "dates-sukkari" });
      expect(wishlist.status).toBe(204);
      expect(cartCookie(wishlist)).toBeUndefined();
      expect(state.requestCounts["POST /wishlist"]).toBe(1);
    });
  });

  it("shows the VAT registration number above the VAT row in the checkout summary", async () => {
    await withStore({}, async ({ address }) => {
      const cookie = await addOne(address, "dates-sukkari");
      const cleanCheckout = await (await get(address, "/checkout", cookie)).text();
      expect(cleanCheckout).not.toContain("الرقم الضريبي");
      expect(cleanCheckout).not.toContain("300000000000003");
    });

    await withStore({ variants: ["look-alike"] }, async ({ address }) => {
      const cookie = await addOne(address, "dates-sukkari");
      const html = await (await get(address, "/checkout", cookie)).text();
      const vatNumberAt = html.indexOf("<dt>الرقم الضريبي</dt><dd>300000000000003</dd>");
      const vatRowAt = html.indexOf("<dt>ضريبة القيمة المضافة (15%) مشمولة</dt>");
      expect(vatNumberAt).toBeGreaterThan(-1);
      expect(vatRowAt).toBeGreaterThan(vatNumberAt);
    });

    await withStore({ variants: ["look-alike", "redesign"] }, async ({ address }) => {
      const cookie = await addOne(address, "dates-sukkari");
      const html = await (await get(address, "/checkout", cookie)).text();
      const vatNumberAt = html.indexOf("الرقم الضريبي");
      const vatRowAt = html.indexOf("ضريبة القيمة المضافة (15%) مشمولة");
      expect(vatNumberAt).toBeGreaterThan(-1);
      expect(html).toContain("300000000000003");
      expect(vatRowAt).toBeGreaterThan(vatNumberAt);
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

function get(base: string, path: string, cookie = ""): Promise<Response> {
  return fetch(`${base}${path}`, {
    headers: cookie === "" ? {} : { cookie },
    redirect: "manual",
  });
}

function post(
  base: string,
  path: string,
  fields: Record<string, string>,
  cookie = "",
): Promise<Response> {
  return fetch(`${base}${path}`, {
    method: "POST",
    headers: cookie === "" ? {} : { cookie },
    body: new URLSearchParams(fields),
    redirect: "manual",
  });
}

async function addOne(base: string, slug: string): Promise<string> {
  const response = await post(base, "/cart", { action: "add", slug, quantity: "1" });
  return cartCookie(response) ?? "";
}

function cartCookie(response: Response): string | undefined {
  for (const header of response.headers.getSetCookie()) {
    const pair = header.split(";")[0] ?? "";
    if (pair.startsWith("cart=")) {
      return pair;
    }
  }
  return undefined;
}
