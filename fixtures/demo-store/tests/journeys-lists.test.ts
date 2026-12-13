import { createHash } from "node:crypto";

import { describe, expect, it } from "vitest";

import { formatSar } from "../src/money.js";
import { type DemoStoreOptions, type RunningDemoStore, startDemoStore } from "../src/server.js";

// Spec 010 (T064): the `lists` variant of the demo store. Recommendations, banners, filters, sizes and favourites
// exist only with the variant on. With it off, every page is byte for byte what it was before T064, which the
// hashes below were taken for before the first change (the page's status, then the SHA-256 of its body).

const BEFORE_T064: Record<string, string> = {
  "/ [empty]": "200 bf2926ec95a15e654451c53e494c535630942a0c8c8c7eaaad87eba8d9d0b685",
  "/category/coffee [empty]":
    "200 527ce119828ee56701e022cb66981dade2f76541d4200cc8abf31e8e4ddd2e71",
  "/category/dates [empty]": "200 fe4d56f2bad9c23eecbd09c017706f2202ce049411a7145ba95da9e528193253",
  "/product/arabic-coffee [empty]":
    "200 6673986e1af8e2bd3735b6af64a1f49bdb0e816001a63054c33a45bec0d27b90",
  "/product/dates-sukkari [empty]":
    "200 da29fbcec4d43c43df2279eb40af25e6d6b54f725970ef98ef692dde739d8eac",
  "/search?q=%D8%AA%D9%85%D8%B1 [empty]":
    "200 d8d08dd81d3f47b112a0d03e81c0fe89cfc19f7a5f0fb3c3e6d131fd7d99aa3c",
  "/cart [empty]": "200 29b6dad22f59e3ab89e208826f484727ef0b7961ee6c0a11ee318be5ef3384f5",
  "/cart [cart]": "200 2409d6deb1f8266447fbf93fc676f5216bb093a2b9d00cf98ec69398742bd5f7",
  "/checkout [empty]": "200 6dd69abb4cf5dfcf5677ec1cc79eb822da9f614fef4c8f28e5e2b7aed7f782e3",
  "/checkout [cart]": "200 59eef582efdf82debee34c8c850d391be51a3237bc195d232f2c0c2255513cef",
};

const SET_COOKIE_BEFORE_T064 = "678232e0dc97a150afc9167eb1fc0a9d3101fc341d6fbb5e18925f0051e6a8a4";
const SEARCH_PATH = `/search?q=${encodeURIComponent("تمر")}`;

describe("without the lists variant", () => {
  it("serves every page as it was before T064", async () => {
    await withStore({}, async ({ address }) => {
      const add = await post(address, "/cart", {
        action: "add",
        slug: "dates-sukkari",
        quantity: "2",
      });
      const setCookie = add.headers.get("set-cookie") ?? "";
      expect(sha(setCookie)).toBe(SET_COOKIE_BEFORE_T064);
      const cookie = setCookie.split(";")[0] ?? "";
      const pages: [string, string][] = [
        ["/", ""],
        ["/category/coffee", ""],
        ["/category/dates", ""],
        ["/product/arabic-coffee", ""],
        ["/product/dates-sukkari", ""],
        [SEARCH_PATH, ""],
        ["/cart", ""],
        ["/cart", cookie],
        ["/checkout", ""],
        ["/checkout", cookie],
      ];
      for (const [path, pageCookie] of pages) {
        const response = await get(address, path, pageCookie);
        const key = `${path}${pageCookie === "" ? " [empty]" : " [cart]"}`;
        expect(`${response.status} ${sha(await response.text())}`, key).toBe(BEFORE_T064[key]);
      }
    });
  });

  it("show none of the lists, sizes or favourites, and refuse the favourites page", async () => {
    await withStore({}, async ({ address }) => {
      const home = await (await get(address, "/")).text();
      expect(home).not.toContain("data-promotion-id");
      const product = await (await get(address, "/product/arabic-coffee")).text();
      expect(product).not.toContain("قد يعجبك أيضًا");
      expect(product).not.toContain("احفظ للاحقًا");
      const sized = await (await get(address, "/product/dates-khalas")).text();
      expect(sized).not.toContain('name="size"');
      const category = await (await get(address, "/category/coffee?price=under-50")).text();
      expect(category).not.toContain("list-filters");
      expect((await get(address, "/favourites")).status).toBe(404);
      const saved = await post(address, "/favourites", { slug: "arabic-coffee" });
      expect(saved.status).toBe(404);
      expect(saved.headers.get("set-cookie")).toBeNull();
    });
  });

  it("ignore a size in the cart, so the line is the plain product", async () => {
    await withStore({}, async ({ address }) => {
      const response = await post(address, "/cart", {
        action: "add",
        slug: "dates-khalas",
        quantity: "1",
        size: "كبيرة",
      });
      expect(linesOf(cookieOf(response))).toEqual([{ slug: "dates-khalas", quantity: 1 }]);
    });
  });
});

describe("with the lists variant", () => {
  it("shows three other products, each a link with its name and price, on the product page", async () => {
    await withLists(async ({ address }) => {
      const html = await (await get(address, "/product/arabic-coffee")).text();
      const section = sectionWith(html, "related-products");
      expect(section).toContain('aria-label="قد يعجبك أيضًا"');
      const links = [
        ...section.matchAll(
          /<li class="card"><a href="\/product\/([^"]+)">([^<]+)<\/a><p class="price">([^<]+)<\/p><\/li>/g,
        ),
      ];
      expect(links.map((match) => match[1])).toEqual([
        "cardamom-coffee",
        "coffee-pot",
        "dates-sukkari",
      ]);
      expect(links.map((match) => match[3])).toEqual([
        formatSar(4250),
        formatSar(14900),
        formatSar(5800),
      ]);
    });
  });

  it("shows two banners on the home page, each a link with its promotion id, and each link works", async () => {
    await withLists(async ({ address }) => {
      const html = await (await get(address, "/")).text();
      const section = sectionWith(html, "banners");
      const banners = [
        ...section.matchAll(/<a class="banner" href="([^"]+)" data-promotion-id="([^"]+)">/g),
      ];
      expect(banners.map((match) => [match[1], match[2]])).toEqual([
        ["/category/dates", "ramadan-dates"],
        ["/product/arabic-coffee", "coffee-week"],
      ]);
      for (const match of banners) {
        expect((await get(address, match[1] ?? "/")).status, match[1]).toBe(200);
      }
    });
  });

  it("filters a category by price from the address, with a select and no field to type in", async () => {
    await withLists(async ({ address }) => {
      const html = await (await get(address, "/category/coffee?price=under-50")).text();
      const filters = sectionWith(html, "list-filters");
      expect(filters).toContain(
        '<form method="get" action="/category/coffee" class="price-filter">',
      );
      expect(filters).toContain('<select id="price-filter" name="price">');
      expect(filters).not.toContain('type="text"');
      expect(html).toContain('href="/product/cardamom-coffee"');
      expect(html).not.toContain('href="/product/arabic-coffee"');
      expect(html).not.toContain('href="/product/coffee-pot"');
    });
  });

  it("filters a category by variety with buttons that say whether they are pressed", async () => {
    await withLists(async ({ address }) => {
      const all = await (await get(address, "/category/dates")).text();
      expect(all).toContain('name="variety" value="all" aria-pressed="true"');
      expect(all).toContain('name="variety" value="sized" aria-pressed="false"');
      const sized = await (await get(address, "/category/dates?variety=sized")).text();
      expect(sized).toContain('name="variety" value="sized" aria-pressed="true"');
      expect(sized).toContain('href="/product/dates-khalas"');
      expect(sized).not.toContain('href="/product/dates-sukkari"');
      expect(sized).not.toContain('href="/product/dates-medjool"');
    });
  });

  it("offers the sizes of a product as a select, and of another as radio buttons", async () => {
    await withLists(async ({ address }) => {
      const select = await (await get(address, "/product/dates-khalas")).text();
      expect(select).toContain('<select id="product-size-dates-khalas" name="size">');
      expect(select).toContain('<option value="صغيرة" selected>صغيرة</option>');
      const radio = await (await get(address, "/product/coffee-pot")).text();
      expect(radio).toContain(
        'type="radio" id="size-coffee-pot-0" name="size" value="صغيرة" checked',
      );
      expect(radio).toContain('type="radio" id="size-coffee-pot-1" name="size" value="كبيرة">');
      const plain = await (await get(address, "/product/dates-sukkari")).text();
      expect(plain).not.toContain('name="size"');
    });
  });

  it("keeps the chosen size in the cart and shows it there", async () => {
    await withLists(async ({ address }) => {
      const response = await post(address, "/cart", {
        action: "add",
        slug: "dates-khalas",
        quantity: "1",
        size: "متوسطة",
      });
      const cookie = cookieOf(response);
      expect(linesOf(cookie)).toEqual([{ slug: "dates-khalas", quantity: 1, size: "متوسطة" }]);
      const cart = await (await get(address, "/cart", cookie)).text();
      expect(cart).toContain('<p class="line-size">الحجم: متوسطة</p>');
    });
  });

  it("ignores a size the catalogue does not list, or a size on a product with none", async () => {
    await withLists(async ({ address }) => {
      const unknown = await post(address, "/cart", {
        action: "add",
        slug: "dates-khalas",
        quantity: "1",
        size: "عملاقة",
      });
      expect(linesOf(cookieOf(unknown))).toEqual([{ slug: "dates-khalas", quantity: 1 }]);
      const plain = await post(address, "/cart", {
        action: "add",
        slug: "dates-sukkari",
        quantity: "1",
        size: "كبيرة",
      });
      expect(linesOf(cookieOf(plain))).toEqual([{ slug: "dates-sukkari", quantity: 1 }]);
      const handWritten = `cart=${encodeURIComponent(JSON.stringify([{ slug: "dates-khalas", quantity: 1, size: "عملاقة" }]))}`;
      const cart = await (await get(address, "/cart", handWritten)).text();
      expect(cart).not.toContain("الحجم");
    });
  });

  it("keeps the same product in two sizes as two lines, and the total right", async () => {
    await withLists(async ({ address }) => {
      const first = await post(address, "/cart", {
        action: "add",
        slug: "dates-khalas",
        quantity: "1",
        size: "صغيرة",
      });
      const second = await post(
        address,
        "/cart",
        { action: "add", slug: "dates-khalas", quantity: "2", size: "كبيرة" },
        cookieOf(first),
      );
      const cookie = cookieOf(second);
      expect(linesOf(cookie)).toEqual([
        { slug: "dates-khalas", quantity: 1, size: "صغيرة" },
        { slug: "dates-khalas", quantity: 2, size: "كبيرة" },
      ]);
      const cart = await (await get(address, "/cart", cookie)).text();
      expect(cart.match(/class="cart-line"/g)?.length).toBe(2);
      const rows = summaryRows(cart);
      expect(rows.get("تمر خلاص - 2 كيلو × 1")).toBe(formatSar(11000));
      expect(rows.get("تمر خلاص - 2 كيلو × 2")).toBe(formatSar(22000));
      expect([...rows.values()]).toContain(formatSar(33000));
    });
  });

  it("changes and removes one size's line without touching the other", async () => {
    await withLists(async ({ address }) => {
      const cookie = cookieOf(
        await post(address, "/cart", {
          action: "add",
          slug: "dates-khalas",
          quantity: "1",
          size: "صغيرة",
        }),
      );
      const both = cookieOf(
        await post(
          address,
          "/cart",
          { action: "add", slug: "dates-khalas", quantity: "1", size: "كبيرة" },
          cookie,
        ),
      );
      const updated = cookieOf(
        await post(
          address,
          "/cart",
          { action: "update", slug: "dates-khalas", size: "كبيرة", quantity: "3" },
          both,
        ),
      );
      expect(linesOf(updated)).toEqual([
        { slug: "dates-khalas", quantity: 1, size: "صغيرة" },
        { slug: "dates-khalas", quantity: 3, size: "كبيرة" },
      ]);
      const removed = cookieOf(
        await post(
          address,
          "/cart",
          { action: "remove", slug: "dates-khalas", size: "صغيرة" },
          updated,
        ),
      );
      expect(linesOf(removed)).toEqual([{ slug: "dates-khalas", quantity: 3, size: "كبيرة" }]);
    });
  });

  it("reads a cookie written before T064 as it always was, and writes it back the same", async () => {
    const oldCookie = "cart=%5B%7B%22slug%22%3A%22dates-sukkari%22%2C%22quantity%22%3A2%7D%5D";
    const plainCart = await withStore({}, async ({ address }) => {
      return (await get(address, "/cart", oldCookie)).text();
    });
    await withLists(async ({ address }) => {
      const cart = await (await get(address, "/cart", oldCookie)).text();
      // Under `lists` the footer leaves the checkout out (T068), so a journey may press a control of the page.
      expect(cart.slice(cart.indexOf('<footer class="site-footer">'))).not.toContain('"/checkout"');
      expect(normalise(withoutCartControls(cart))).toBe(
        normalise(withoutFooterCheckout(plainCart)),
      );
      const added = await post(
        address,
        "/cart",
        { action: "add", slug: "dates-sukkari", quantity: "2" },
        "",
      );
      expect(sha(added.headers.get("set-cookie") ?? "")).toBe(SET_COOKIE_BEFORE_T064);
    });
  });

  it("saves a favourite without sign-in, into its own cookie, and lists it on the favourites page", async () => {
    await withLists(async ({ address }) => {
      const saved = await post(address, "/favourites", { slug: "arabic-coffee" });
      expect(saved.status).toBe(303);
      expect(saved.headers.get("location")).toBe("/product/arabic-coffee");
      const header = saved.headers.get("set-cookie") ?? "";
      expect(header.startsWith("favourites=")).toBe(true);
      expect(header).toContain("; Path=/; SameSite=Lax; HttpOnly");
      expect(header).not.toContain("cart=");
      const cookie = header.split(";")[0] ?? "";
      const page = await (await get(address, "/favourites", cookie)).text();
      expect(sectionWith(page, "favourites-list")).toContain('aria-label="المفضلة"');
      expect(page).toContain('<a href="/product/arabic-coffee">');
    });
  });

  it("ignores a favourite of a slug the catalogue does not know, and keeps each once", async () => {
    await withLists(async ({ address }) => {
      const unknown = await post(address, "/favourites", { slug: "no-such-product" });
      expect(unknown.headers.get("location")).toBe("/favourites");
      expect(unknown.headers.get("set-cookie")).toContain("favourites=%5B%5D");
      const once = cookieOf(await post(address, "/favourites", { slug: "arabic-coffee" }));
      const twice = await post(address, "/favourites", { slug: "arabic-coffee" }, once);
      const page = await (await get(address, "/favourites", cookieOf(twice))).text();
      expect(page.match(/<li class="card">/g)?.length).toBe(1);
    });
  });

  it("drops an unknown slug from a cookie, and caps the favourites", async () => {
    await withStore({ variants: ["lists", "many-products"] }, async ({ address }) => {
      const slugs = [
        "no-such-product",
        ...Array.from({ length: 25 }, (_, index) => `p-${index + 1}`),
      ];
      const cookie = `favourites=${encodeURIComponent(JSON.stringify(slugs))}`;
      const page = await (await get(address, "/favourites", cookie)).text();
      expect(page.match(/<li class="card">/g)?.length).toBe(20);
      expect(page).not.toContain("no-such-product");
    });
  });

  it("still refuses an order that has no address, with a sized product in the cart", async () => {
    await withLists(async ({ address }) => {
      const cookie = cookieOf(
        await post(address, "/cart", {
          action: "add",
          slug: "dates-khalas",
          quantity: "1",
          size: "كبيرة",
        }),
      );
      const order = await post(address, "/order", { paymentMethod: "cod" }, cookie);
      expect(order.status).toBe(422);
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

function withLists<T>(run: (store: RunningDemoStore) => Promise<T>): Promise<T> {
  return withStore({ variants: ["lists"] }, run);
}

function sha(text: string): string {
  return createHash("sha256").update(text).digest("hex");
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

/** The cart cookie as a request sends it back: `name=value`, without the attributes. */
function cookieOf(response: Response): string {
  const header = response.headers.get("set-cookie") ?? "";
  return header.split(";")[0] ?? "";
}

function linesOf(cookie: string): unknown {
  return JSON.parse(decodeURIComponent(cookie.slice("cart=".length)));
}

/**
 * The cart page without what T065 and T066 added to it under `lists`: the plus and minus buttons, the coupon and the
 * language, and the journey plan (the `journey` key of the tag plan) with the journey script's tag (spec 010, T066).
 * Each of the T066 parts must be there exactly once, so this removes nothing else.
 */
function withoutCartControls(html: string): string {
  const withoutControls = html
    .replace(/<form [^>]*class="quantity-buttons">.*?<\/form>/gs, "")
    .replace(/<form [^>]*class="coupon-form">.*?<\/form>/gs, "")
    .replace(/<a href="\/lang\?[^"]*">[^<]*<\/a>/g, "");
  const journeyTag = '<script src="/assets/journey.js" defer></script>';
  expect(withoutControls.split(journeyTag).length - 1).toBe(1);
  const island = /<script type="application\/json" id="meyar-tags">([\s\S]*?)<\/script>/.exec(
    withoutControls,
  );
  expect(island).not.toBeNull();
  const plan = JSON.parse(island?.[1] ?? "null") as Record<string, unknown>;
  expect(Object.keys(plan).filter((key) => key === "journey")).toHaveLength(1);
  delete plan.journey;
  // The plan is written as the store writes it: `<`, `>`, `&` and the line separators escaped.
  const escaped = JSON.stringify(plan).replace(
    /[<>&\u2028\u2029]/gu,
    (character) => `\\u${character.charCodeAt(0).toString(16).padStart(4, "0")}`,
  );
  const plainIsland = `<script type="application/json" id="meyar-tags">${escaped}</script>`;
  return withoutControls
    .replace(island?.[0] ?? "", () => plainIsland)
    .replace(journeyTag, () => "");
}

/** The page without its footer's checkout link, which must be there exactly once (T068). */
function withoutFooterCheckout(html: string): string {
  const at = html.indexOf('<footer class="site-footer">');
  expect(at).toBeGreaterThan(-1);
  const links = html.slice(at).match(/<a href="\/checkout">[^<]*<\/a>/gu) ?? [];
  expect(links).toHaveLength(1);
  return html.slice(0, at) + html.slice(at).replace(links[0] ?? "", "");
}

/** A store's port differs between runs, so the comparison leaves it out. */
function normalise(html: string): string {
  return html.replace(/127\.0\.0\.1:\d+/g, "HOST");
}

function sectionWith(html: string, className: string): string {
  const start = html.indexOf(`class="${className}"`);
  const open = html.lastIndexOf("<section", start);
  const close = html.indexOf("</section>", start);
  return start < 0 || close < 0 ? "" : html.slice(open, close + "</section>".length);
}

function summaryRows(html: string): Map<string, string> {
  const rows = new Map<string, string>();
  for (const match of html.matchAll(
    /<div class="summary-row[^"]*"><dt>([^<]*)<\/dt><dd>([^<]*)<\/dd><\/div>/g,
  )) {
    rows.set(match[1] ?? "", match[2] ?? "");
  }
  return rows;
}
