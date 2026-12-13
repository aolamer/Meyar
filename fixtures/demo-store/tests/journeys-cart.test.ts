import { createHash } from "node:crypto";

import { describe, expect, it } from "vitest";

import { formatSar } from "../src/money.js";
import { type DemoStoreOptions, type RunningDemoStore, startDemoStore } from "../src/server.js";

// Spec 010 (T065): the coupon, the quantity buttons and the English side of the `lists` variant. With the variant
// off, every page and every Set-Cookie stays as it was before the first edit of T065: the hashes below were taken
// from that store (the status, then the SHA-256 of the body, then the Set-Cookie header).

const BEFORE_T065: Record<string, string> = {
  "GET /product/dates-khalas [empty]":
    "200 db82915c962ab608d539c28d8a9e12489b03941e4ccba497f5799402de95d7ec setcookie=-",
  "GET /product/coffee-pot [empty]":
    "200 e8eaf79801d60dbcbc50e4a1311a3145e82c1cfa02f26b56fcb684b43f8eb65d setcookie=-",
  "GET /search?q=zzz [empty]":
    "200 ef626c34d738bb868adace392d327fc4462fce047ddc4a0395c2fd4645ac6294 setcookie=-",
  "GET /search?q=%D9%82%D9%87%D9%88%D8%A9 [empty]":
    "200 d0fab7bd73af3c72d5a3309975b35af8e8cb45fa9119bc9a205c4afe9e3b8d4d setcookie=-",
  "GET /category/dates?sort=price-asc [empty]":
    "200 fe4d56f2bad9c23eecbd09c017706f2202ce049411a7145ba95da9e528193253 setcookie=-",
  "GET /cart [cart]":
    "200 c01926e0d511f721ac892a3c373927e9db0e15f05a82c8cf8a71e6b1bf3b5280 setcookie=-",
  "GET /checkout [cart]":
    "200 cdf8f23a79604d8f6f7a855d0812e34a1466d044be8d28d006603c06de1709e9 setcookie=-",
  "GET / [cart]":
    "200 342a58282b30025aeec96ac18c7327a0512d19c3d17fc14d054490948fdffb7a setcookie=-",
  "GET /category/dates [cart]":
    "200 7cdd80d62405efac02ba4bcf03697b465c76b44b254d8d47c7b2a04ea51d7976 setcookie=-",
  "GET /product/arabic-coffee [cart]":
    "200 5cd00897dedbd13fe098125cc15365ea53ace4d956e08221d41c15e1abe6765e setcookie=-",
  "GET /policies/returns [empty]":
    "200 b78b7d129d7d9835311fc7f7bc74fe89a1d5e27cb8b68c6d14c2738804b08f7a setcookie=-",
  "GET /lang?to=en&back=%2Fcart [empty]":
    "404 b3393022563f3c35fbef954b932c8ba666157da0d9aace7c550dbc570211507d setcookie=-",
  "POST /coupon [empty]":
    "404 b3393022563f3c35fbef954b932c8ba666157da0d9aace7c550dbc570211507d setcookie=-",
};

const SIZED_CART = cartCookie([
  { slug: "dates-sukkari", quantity: 2 },
  { slug: "dates-khalas", quantity: 1, size: "كبيرة" },
]);

describe("without the lists variant (T065)", () => {
  it("serves the pages the coupon and the language touch as they were before T065", async () => {
    await withStore({}, async ({ address }) => {
      for (const [key, expected] of Object.entries(BEFORE_T065)) {
        const [method, path, state] = key.split(" ", 3);
        const cookie = state === "[cart]" ? SIZED_CART : "";
        const response =
          method === "POST"
            ? await post(address, "/coupon", { code: "MEYAR10" })
            : await get(address, decodeURI(path ?? "/"), cookie);
        const body = await response.text();
        const actual = `${response.status} ${sha(body)} setcookie=${response.headers.get("set-cookie") ?? "-"}`;
        expect(actual, key).toBe(expected);
      }
    });
  });

  it("refuses a coupon and the language switch with a 404, and keeps the cart's totals", async () => {
    await withStore({}, async ({ address }) => {
      const coupon = await post(address, "/coupon", { code: "MEYAR10" }, SIZED_CART);
      expect(coupon.status).toBe(404);
      expect(coupon.headers.get("set-cookie")).toBeNull();
      const lang = await get(address, "/lang?to=en&back=%2Fcart");
      expect(lang.status).toBe(404);
      const cart = await (await get(address, "/cart", SIZED_CART)).text();
      expect(cart).not.toContain('action="/coupon"');
      expect(cart).not.toContain("quantity-buttons");
      expect(cart).not.toContain("الخصم");
      expect(summaryRows(cart).get("الإجمالي")).toBe(formatSar(22600));
    });
  });
});

describe("with the lists variant (T065)", () => {
  it("gives the first line plus and minus buttons, a form with no field to type in", async () => {
    await withLists(async ({ address }) => {
      const cart = await (await get(address, "/cart", SIZED_CART)).text();
      const buttons = sectionWithForm(cart, "quantity-buttons");
      expect(buttons).toContain('name="quantity" value="3"');
      expect(buttons).toContain('name="quantity" value="1"');
      expect(buttons).not.toContain('type="text"');
      expect(buttons).toContain('name="action" value="update"');
      expect(buttons).toContain('name="slug" value="dates-sukkari"');
    });
  });

  it("changes the quantity from the plus button, and removes a sized line", async () => {
    await withLists(async ({ address }) => {
      const cart = cookieOf(
        await post(address, "/cart", { action: "add", slug: "dates-sukkari", quantity: "1" }),
      );
      const plus = await post(
        address,
        "/cart",
        { action: "update", slug: "dates-sukkari", quantity: "2" },
        cart,
      );
      expect(linesOf(cookieOf(plus))).toEqual([{ slug: "dates-sukkari", quantity: 2 }]);
      const sized = cookieOf(
        await post(address, "/cart", {
          action: "add",
          slug: "dates-khalas",
          quantity: "1",
          size: "كبيرة",
        }),
      );
      const removed = await post(
        address,
        "/cart",
        { action: "remove", slug: "dates-khalas", size: "كبيرة" },
        sized,
      );
      expect(linesOf(cookieOf(removed))).toEqual([]);
      const page = await (await get(address, "/cart", SIZED_CART)).text();
      expect(page).toContain('name="action" value="remove"');
    });
  });

  it("shows a coupon form with one text field, and takes MEYAR10 off the items in the cart", async () => {
    await withLists(async ({ address }) => {
      const cart = await (await get(address, "/cart", addSukkari2Cookie())).text();
      expect(cart).toContain('<form method="post" action="/coupon" class="coupon-form">');
      expect(sectionWithForm(cart, "coupon-form")).toContain("كود الخصم");
      expect(sectionWithForm(cart, "coupon-form").match(/type="text"/g)?.length).toBe(1);
      expect(cart).toContain("تطبيق");

      const applied = await post(address, "/coupon", { code: "MEYAR10" }, addSukkari2Cookie());
      expect(applied.status).toBe(303);
      expect(applied.headers.get("location")).toBe("/cart");
      expect(applied.headers.get("set-cookie")).toContain("coupon=MEYAR10");
      const priced = await (
        await get(address, "/cart", jar(addSukkari2Cookie(), cookieOf(applied)))
      ).text();
      const rows = summaryRows(priced);
      expect(rows.get("الخصم")).toBe(`-${formatSar(1160)}`);
      expect(rows.get("الإجمالي")).toBe(formatSar(12940));
      expect(rows.get("ضريبة القيمة المضافة (15%) مشمولة")).toBe(formatSar(1688));
    });
  });

  it("takes the discount off the total of two products, and the VAT of the new total", async () => {
    await withLists(async ({ address }) => {
      const cookie = cookieOf(
        await post(address, "/cart", { action: "add", slug: "dates-sukkari", quantity: "2" }),
      );
      const both = cookieOf(
        await post(
          address,
          "/cart",
          { action: "add", slug: "dates-khalas", quantity: "1", size: "كبيرة" },
          cookie,
        ),
      );
      const applied = await post(address, "/coupon", { code: "MEYAR10" }, both);
      const rows = summaryRows(
        await (await get(address, "/cart", jar(both, cookieOf(applied)))).text(),
      );
      expect(rows.get("الخصم")).toBe(`-${formatSar(2260)}`);
      expect(rows.get("الشحن")).toBe(formatSar(0));
      expect(rows.get("الإجمالي")).toBe(formatSar(20340));
      expect(rows.get("ضريبة القيمة المضافة (15%) مشمولة")).toBe(formatSar(2653));
    });
  });

  it("takes the shipping off with FREESHIP, and shows it as the discount", async () => {
    await withLists(async ({ address }) => {
      const applied = await post(address, "/coupon", { code: "FREESHIP" }, addSukkari2Cookie());
      const rows = summaryRows(
        await (await get(address, "/checkout", jar(addSukkari2Cookie(), cookieOf(applied)))).text(),
      );
      expect(rows.get("الشحن")).toBe(formatSar(2500));
      expect(rows.get("الخصم")).toBe(`-${formatSar(2500)}`);
      expect(rows.get("الإجمالي")).toBe(formatSar(11600));
      expect(rows.get("ضريبة القيمة المضافة (15%) مشمولة")).toBe(formatSar(1513));
    });
  });

  it("applies the coupon at the checkout too, with the total and VAT of the cart", async () => {
    await withLists(async ({ address }) => {
      const applied = await post(address, "/coupon", { code: "MEYAR10" }, SIZED_CART);
      const rows = summaryRows(
        await (await get(address, "/checkout", jar(SIZED_CART, cookieOf(applied)))).text(),
      );
      expect(rows.get("الخصم")).toBe(`-${formatSar(2260)}`);
      expect(rows.get("الإجمالي")).toBe(formatSar(20340));
    });
  });

  it("refuses an unknown code with a message, and changes nothing", async () => {
    await withLists(async ({ address }) => {
      const response = await post(address, "/coupon", { code: "NOPE" }, SIZED_CART);
      expect(response.status).toBe(422);
      expect(response.headers.get("set-cookie")).toBeNull();
      const html = await response.text();
      expect(html).toContain("الكود غير صالح");
      const rows = summaryRows(html);
      expect(rows.has("الخصم")).toBe(false);
      expect(rows.get("الإجمالي")).toBe(formatSar(22600));
    });
  });

  it("switches to English and back, keeps the cart and the coupon, and sends back only to the store", async () => {
    await withLists(async ({ address }) => {
      const cart = await (await get(address, "/cart", SIZED_CART)).text();
      expect(cart).toContain('<a href="/lang?to=en&back=%2Fcart">English</a>');
      const switched = await get(address, "/lang?to=en&back=%2Fcart");
      expect(switched.status).toBe(303);
      expect(switched.headers.get("location")).toBe("/cart");
      expect(switched.headers.get("set-cookie")).toContain("lang=en");
      const english = await (
        await get(address, "/cart", jar(SIZED_CART, cookieOf(switched)))
      ).text();
      expect(english).toContain('<html lang="en" dir="ltr">');
      expect(english).toContain("<h1>Cart</h1>");
      expect(english).toContain("Size: Large");
      expect(english).toContain("Sukkari dates - 1 kg");
      expect(english).toContain("Discount code");
      expect(english).toContain('<a href="/lang?to=ar&back=%2Fcart">العربية</a>');
      expect(english).toContain(formatSar(22600).replace("ر.س", "SAR"));
    });
  });

  it("goes home when the back path leaves the store", async () => {
    await withLists(async ({ address }) => {
      for (const back of [
        "https://example.org/",
        "//example.org/",
        "/\\example.org",
        "/..//example.org/",
        "/.//example.org/",
        "relative",
      ]) {
        const response = await get(address, `/lang?to=en&back=${encodeURIComponent(back)}`);
        expect(response.headers.get("location"), back).toBe("/");
      }
    });
  });

  it("shows the product and category names in English on those pages", async () => {
    await withLists(async ({ address }) => {
      const english = `lang=en`;
      const category = await (await get(address, "/category/dates", english)).text();
      expect(category).toContain("<h1>Dates</h1>");
      expect(category).toContain("Khalas dates - 2 kg");
      expect(category).toContain("Add to cart");
      const product = await (await get(address, "/product/coffee-pot", english)).text();
      expect(product).toContain("<h1>Copper coffee pot</h1>");
      expect(product).toContain("Size");
      const search = await (
        await get(address, `/search?q=${encodeURIComponent("تمر")}`, english)
      ).text();
      expect(search).toContain("Sukkari dates - 1 kg");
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

function cartCookie(lines: unknown): string {
  return `cart=${encodeURIComponent(JSON.stringify(lines))}`;
}

function addSukkari2Cookie(): string {
  return cartCookie([{ slug: "dates-sukkari", quantity: 2 }]);
}

/** The cart cookie as a request sends it back: `name=value`, without the attributes. */
/** Several cookies as one request sends them: `name=value; name=value`. */
function jar(...cookies: readonly string[]): string {
  return cookies.filter((cookie) => cookie !== "").join("; ");
}

function cookieOf(response: Response): string {
  const header = response.headers.get("set-cookie") ?? "";
  return header.split(";")[0] ?? "";
}

function linesOf(cookie: string): unknown {
  return JSON.parse(decodeURIComponent(cookie.slice("cart=".length)));
}

function sectionWithForm(html: string, className: string): string {
  const start = html.indexOf(`class="${className}"`);
  const open = html.lastIndexOf("<form", start);
  const close = html.indexOf("</form>", start);
  return start < 0 || close < 0 ? "" : html.slice(open, close + "</form>".length);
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
