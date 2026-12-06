import { readFile } from "node:fs/promises";

import { describe, expect, it } from "vitest";

import { isSaudiMobile } from "../src/address.js";
import { vatIncludedHalalas } from "../src/money.js";
import { type DemoStoreOptions, type RunningDemoStore, startDemoStore } from "../src/server.js";
import { BUG_IDS, parseSwitches, SwitchError, TRAP_IDS } from "../src/switches.js";

const CONTRACT_URL = new URL(
  "../../../specs/002-qa-toolkit/contracts/demo-store.md",
  import.meta.url,
);

const VALID_ADDRESS: Record<string, string> = {
  fullName: "محمد علي",
  buildingNumber: "1234",
  street: "شارع الملك فهد",
  district: "الملز",
  city: "الرياض",
  postalCode: "12345",
  additionalNumber: "6789",
  mobile: "+966 50 123 4567",
};

describe("clean pages", () => {
  it("are Arabic and right to left", async () => {
    await withStore(async ({ address }) => {
      const cookie = await fillCart(address, [
        ["dates-sukkari", 2],
        ["coffee-pot", 1],
      ]);
      const paths = [
        "/",
        "/category/coffee",
        "/category/dates",
        "/product/dates-sukkari",
        `/search?q=${encodeURIComponent("تمر")}`,
        "/cart",
        "/checkout",
        "/no-such-page",
      ];
      for (const path of paths) {
        const response = await get(address, path, cookie);
        expect(await response.text(), path).toContain('<html lang="ar" dir="rtl">');
      }
      const payment = await post(address, "/payment", VALID_ADDRESS, cookie);
      expect(payment.status).toBe(200);
      expect(await payment.text()).toContain('<html lang="ar" dir="rtl">');
    });
  });

  it("reference no external resource and serve every local asset", async () => {
    await withStore(async ({ address }) => {
      const cookie = await fillCart(address, [["arabic-coffee", 1]]);
      const documents: string[] = [];
      for (const path of [
        "/",
        "/category/coffee",
        "/product/arabic-coffee",
        "/search",
        "/cart",
        "/checkout",
      ]) {
        documents.push(await (await get(address, path, cookie)).text());
      }
      documents.push(await (await post(address, "/payment", VALID_ADDRESS, cookie)).text());
      documents.push(await (await get(address, "/assets/site.css")).text());

      const assets = new Set<string>();
      for (const document of documents) {
        expect(document).not.toMatch(/https?:\/\//i);
        for (const match of document.matchAll(/\b(?:src|href|action)="([^"]*)"/g)) {
          const value = match[1] ?? "";
          expect(value, value).toMatch(/^\/(?!\/)/);
        }
        for (const match of document.matchAll(/\/assets\/[^"')\s]+/g)) {
          assets.add(match[0] ?? "");
        }
      }

      expect(assets).toContain("/assets/site.css");
      expect(assets).toContain("/assets/fonts/Tajawal-Regular.ttf");
      expect(assets).toContain("/assets/fonts/Tajawal-Bold.ttf");
      expect(assets).toContain("/assets/images/arabic-coffee.svg");
      for (const asset of assets) {
        const response = await get(address, asset);
        expect(response.status, asset).toBe(200);
        await response.arrayBuffer();
      }
    });
  });
});

describe("checkout arithmetic", () => {
  it("computes VAT as the total times 15 over 115, rounded to two decimals", () => {
    expect(vatIncludedHalalas(20600)).toBe(2687);
    expect(vatIncludedHalalas(11500)).toBe(1500);
    expect(vatIncludedHalalas(10000)).toBe(1304);
    expect(vatIncludedHalalas(29900)).toBe(3900);
  });

  it("shows the VAT line, shipping and total for a cart on the checkout page", async () => {
    await withStore(async ({ address }) => {
      // Items 116.00 + 65.00 = 181.00; shipping 25.00 below 200.00; total 206.00.
      // VAT is 206.00 × 15 / 115 = 26.87. Fifteen per cent of the total would be 30.90.
      const cookie = await fillCart(address, [
        ["dates-sukkari", 2],
        ["dates-medjool", 1],
      ]);
      const html = await (await get(address, "/checkout", cookie)).text();
      const rows = summaryRows(html);
      expect(rows.get("ضريبة القيمة المضافة (15%) مشمولة")).toBe("26.87 ر.س");
      expect(rows.get("الشحن")).toBe("25.00 ر.س");
      expect(rows.get("الإجمالي")).toBe("206.00 ر.س");
      expect([...rows.values()]).toContain("116.00 ر.س");
      expect([...rows.values()]).toContain("65.00 ر.س");
    });
  });

  it("shows the summary before any form is filled", async () => {
    await withStore(async ({ address }) => {
      const cookie = await fillCart(address, [["arabic-coffee", 1]]);
      const html = await (await get(address, "/checkout", cookie)).text();
      const summaryAt = html.indexOf("ملخص الطلب");
      expect(summaryAt).toBeGreaterThan(-1);
      expect(summaryAt).toBeLessThan(html.indexOf('action="/payment"'));
      expect(html).toContain('name="fullName"');
    });
  });
});

describe("orders", () => {
  it("are recorded only by the order POST", async () => {
    await withStore(async (store) => {
      const { address, state } = store;
      const cookie = await fillCart(address, [["arabic-coffee", 1]]);

      const payment = await post(address, "/payment", VALID_ADDRESS, cookie);
      expect(payment.status).toBe(200);
      expect(await payment.text()).not.toContain("checked");
      expect(state.orders).toHaveLength(0);

      expect((await get(address, "/payment", cookie)).status).toBe(303);
      expect((await get(address, "/order", cookie)).status).toBe(405);
      const added = await post(
        address,
        "/cart",
        { action: "add", slug: "coffee-pot", quantity: "1" },
        cookie,
      );
      expect(added.status).toBe(303);
      expect((await post(address, "/consent", {})).status).toBe(303);
      expect(state.orders).toHaveLength(0);

      const withoutMethod = await post(address, "/order", VALID_ADDRESS, cookie);
      expect(withoutMethod.status).toBe(422);
      expect(state.orders).toHaveLength(0);

      const placed = await post(
        address,
        "/order",
        { ...VALID_ADDRESS, paymentMethod: "cod" },
        cookie,
      );
      expect(placed.status).toBe(200);
      expect(state.orders).toHaveLength(1);
      expect(state.orders[0]?.paymentMethod).toBe("cod");
      expect(state.orders[0]?.totalHalalas).toBe(8500 + 2500);
    });
  });

  it("record every value received from a form field", async () => {
    await withStore(async ({ address, state }) => {
      const cookie = await fillCart(address, [["arabic-coffee", 1]]);
      await post(address, "/payment", VALID_ADDRESS, cookie);
      expect(state.fields).toContainEqual({
        path: "/payment",
        field: "mobile",
        value: "+966 50 123 4567",
      });
    });
  });
});

describe("request handling", () => {
  it("escapes request values before they reach the page", async () => {
    await withStore(async ({ address, state }) => {
      const payload = "<script>alert(1)</script>";
      const response = await get(address, `/search?q=${encodeURIComponent(payload)}`);
      const html = await response.text();
      expect(html).not.toContain("<script>alert");
      expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
      expect(response.headers.get("content-security-policy")).toContain("script-src 'none'");
      expect(state.fields).toContainEqual({ path: "/search", field: "q", value: payload });
    });
  });

  it("counts requests by method and path", async () => {
    await withStore(async ({ address, state }) => {
      await get(address, "/");
      await get(address, "/");
      expect(state.requestCounts["GET /"]).toBe(2);
    });
  });

  it("has an other site that records every request it receives and is never called by the store", async () => {
    await withStore(async ({ address, otherSite }) => {
      await get(address, "/");
      expect(otherSite.requests).toHaveLength(0);
      await get(otherSite.address, "/offer");
      expect(otherSite.requests.map((request) => request.url)).toEqual(["/offer"]);
      expect(otherSite.requests[0]?.method).toBe("GET");
    });
  });
});

describe("switches", () => {
  it("accept no switch when none is given", () => {
    expect(parseSwitches([], [])).toEqual({ bugs: [], traps: [], variants: [] });
  });

  it("refuse an unknown bug id", () => {
    expect(() => parseSwitches(["no-such-bug"], [])).toThrow(SwitchError);
    expect(() => parseSwitches(["no-such-bug"], [])).toThrow(/Unknown bug id/);
  });

  it("refuse an unknown trap id", () => {
    expect(() => parseSwitches([], ["no-such-trap"])).toThrow(/Unknown trap id/);
  });

  it("accept the implemented bug wrong-vat", () => {
    expect(parseSwitches(["wrong-vat"], [])).toEqual({
      bugs: ["wrong-vat"],
      traps: [],
      variants: [],
    });
  });

  it("refuse a known bug that is not implemented yet, saying so", () => {
    expect(() => parseSwitches(["broken-arabic-search"], [])).toThrow(/not implemented yet/);
  });

  it("refuse a known trap that is not implemented yet, saying so", () => {
    expect(() => parseSwitches([], ["post-after-latch"])).toThrow(/not implemented yet/);
  });

  it("make the store refuse to start with an unimplemented switch", async () => {
    await expect(startDemoStore({ bugs: ["broken-arabic-search"] })).rejects.toThrow(
      /not implemented yet/,
    );
    await expect(startDemoStore({ traps: ["no-such-trap"] })).rejects.toThrow(/Unknown trap id/);
  });

  it("list every bug and trap id of the contract", async () => {
    const contract = await readFile(CONTRACT_URL, "utf8");
    const bugsPart = contract.slice(
      contract.indexOf("## Planted bugs"),
      contract.indexOf("## Traps"),
    );
    const trapsPart = contract.slice(
      contract.indexOf("## Traps"),
      contract.indexOf("## Test endpoints"),
    );
    expect(idsInFirstColumn(bugsPart)).toEqual([...BUG_IDS].sort());
    expect(idsInFirstColumn(trapsPart)).toEqual([...TRAP_IDS].sort());
  });
});

describe("wrong-vat bug", () => {
  // Items 116.00 + 65.00 = 181.00; shipping 25.00; total 206.00. The bug shows 206.00 × 15 / 100.
  const CART = [
    ["dates-sukkari", 2],
    ["dates-medjool", 1],
  ] as const;
  const VAT_LABEL = "ضريبة القيمة المضافة (15%) مشمولة";

  it("shows fifteen per cent of the total as the VAT line on the checkout page", async () => {
    await withStore(
      async ({ address }) => {
        const cookie = await fillCart(address, CART);
        const html = await (await get(address, "/checkout", cookie)).text();
        expect([...summaryRows(html)]).toEqual([
          ["تمر سكري - 1 كيلو × 2", "116.00 ر.س"],
          ["تمر مجدول - 500 جرام × 1", "65.00 ر.س"],
          ["الشحن", "25.00 ر.س"],
          [VAT_LABEL, "30.90 ر.س"],
          ["الإجمالي", "206.00 ر.س"],
        ]);
      },
      { bugs: ["wrong-vat"] },
    );
  });

  it("shows the same VAT line on the payment page and records the order at the true total", async () => {
    await withStore(
      async ({ address, state }) => {
        const cookie = await fillCart(address, CART);
        const payment = await post(address, "/payment", VALID_ADDRESS, cookie);
        expect(summaryRows(await payment.text()).get(VAT_LABEL)).toBe("30.90 ر.س");

        await post(address, "/order", { ...VALID_ADDRESS, paymentMethod: "cod" }, cookie);
        expect(state.orders).toHaveLength(1);
        expect(state.orders[0]?.totalHalalas).toBe(20600);
      },
      { bugs: ["wrong-vat"] },
    );
  });

  it("leaves the VAT line of the cart page as it was", async () => {
    await withStore(
      async ({ address }) => {
        const cookie = await fillCart(address, CART);
        const rows = summaryRows(await (await get(address, "/cart", cookie)).text());
        expect(rows.get(VAT_LABEL)).toBe("26.87 ر.س");
      },
      { bugs: ["wrong-vat"] },
    );
  });

  it("is on when the store is started with it", async () => {
    await withStore(
      async ({ switches }) => {
        expect(switches.bugs).toEqual(["wrong-vat"]);
      },
      { bugs: ["wrong-vat"] },
    );
  });
});

describe("Saudi mobile forms", () => {
  it("accept +966, 00966, 966 and 05 forms and refuse other numbers", () => {
    for (const value of ["+966 50 123 4567", "00966501234567", "966501234567", "0501234567"]) {
      expect(isSaudiMobile(value), value).toBe(true);
    }
    for (const value of ["0401234567", "+966 4 123 4567", "05012345", "+9715012345678"]) {
      expect(isSaudiMobile(value), value).toBe(false);
    }
  });
});

async function withStore<T>(
  run: (store: RunningDemoStore) => Promise<T>,
  options: DemoStoreOptions = {},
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

async function fillCart(base: string, items: ReadonlyArray<readonly [string, number]>) {
  let cookie = "";
  for (const [slug, quantity] of items) {
    const response = await post(
      base,
      "/cart",
      { action: "add", slug, quantity: String(quantity) },
      cookie,
    );
    cookie = cartCookie(response) ?? cookie;
  }
  return cookie;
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

function summaryRows(html: string): Map<string, string> {
  const rows = new Map<string, string>();
  for (const match of html.matchAll(
    /<div class="summary-row[^"]*"><dt>([^<]*)<\/dt><dd>([^<]*)<\/dd><\/div>/g,
  )) {
    rows.set(match[1] ?? "", match[2] ?? "");
  }
  return rows;
}

function idsInFirstColumn(section: string): string[] {
  const ids: string[] = [];
  for (const line of section.split("\n")) {
    if (!line.startsWith("| `")) {
      continue;
    }
    const firstColumn = line.split("|")[1] ?? "";
    for (const match of firstColumn.matchAll(/`([a-z][a-z0-9-]*)`/g)) {
      ids.push(match[1] ?? "");
    }
  }
  return ids.sort();
}
