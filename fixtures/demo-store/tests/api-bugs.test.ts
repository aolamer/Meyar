import { describe, expect, it } from "vitest";

import { vatIncludedHalalas } from "../src/money.js";
import { type DemoStoreOptions, type RunningDemoStore, startDemoStore } from "../src/server.js";

// The same cart as the web store's wrong-vat tests: items 181.00, shipping 25.00, total 206.00.
const CART: ReadonlyArray<readonly [string, number]> = [
  ["dates-sukkari", 2],
  ["dates-medjool", 1],
];

type Json = Record<string, unknown>;

describe("API bug no-vat-line", () => {
  it("removes only the VAT figure of the checkout", async () => {
    const clean = await checkoutWith({});
    const bugged = await checkoutWith({ bugs: ["no-vat-line"] });
    expect(bugged.vatHalalas).toBeNull();
    expect(withoutKey(bugged, "vatHalalas")).toEqual(withoutKey(clean, "vatHalalas"));
  });
});

describe("API bug vat-on-top", () => {
  it("adds fifteen per cent to the total, with the VAT line to match", async () => {
    const clean = await checkoutWith({});
    const bugged = await checkoutWith({ bugs: ["vat-on-top"] });
    const total = Math.round(((clean.totalHalalas as number) * 115) / 100);
    expect(total).toBe(23690);
    expect(bugged.totalHalalas).toBe(total);
    expect(bugged.vatHalalas).toBe(vatIncludedHalalas(total));
    expect(bugged.vatHalalas).toBe(3090);
    expect(withoutKey(bugged, "totalHalalas", "vatHalalas")).toEqual(
      withoutKey(clean, "totalHalalas", "vatHalalas"),
    );
  });
});

describe("API bug wrong-totals", () => {
  it("adds five riyals to the total and the VAT follows it", async () => {
    const clean = await checkoutWith({});
    const bugged = await checkoutWith({ bugs: ["wrong-totals"] });
    expect(bugged.totalHalalas).toBe((clean.totalHalalas as number) + 500);
    expect(bugged.totalHalalas).toBe(21100);
    expect(bugged.vatHalalas).toBe(vatIncludedHalalas(21100));
    expect(withoutKey(bugged, "totalHalalas", "vatHalalas")).toEqual(
      withoutKey(clean, "totalHalalas", "vatHalalas"),
    );
  });
});

describe("API bug wrong-vat", () => {
  it("changes only the VAT figure", async () => {
    const clean = await checkoutWith({});
    const bugged = await checkoutWith({ bugs: ["wrong-vat"] });
    expect(bugged.vatHalalas).toBe(3090);
    expect(withoutKey(bugged, "vatHalalas")).toEqual(withoutKey(clean, "vatHalalas"));
  });
});

describe("API bug no-mada", () => {
  it("removes mada from the accepted payments and nothing else", async () => {
    const clean = await checkoutWith({});
    const bugged = await checkoutWith({ bugs: ["no-mada"] });
    const cleanMethods = clean.acceptedPayments as { id: string }[];
    expect(cleanMethods.map((method) => method.id)).toContain("mada");
    expect(bugged.acceptedPayments).toEqual(cleanMethods.filter((method) => method.id !== "mada"));
    expect(withoutKey(bugged, "acceptedPayments")).toEqual(withoutKey(clean, "acceptedPayments"));
  });
});

describe("API bug rejects-966", () => {
  it("refuses the +966, 00966 and 966 forms and keeps the local form", async () => {
    const clean = await store({});
    const bugged = await store({ bugs: ["rejects-966"] });
    try {
      for (const value of ["+966501234567", "+966 50 123 4567", "00966501234567", "966501234567"]) {
        expect((await validate(clean.address, "mobile", value)).valid, value).toBe(true);
        const answer = await validate(bugged.address, "mobile", value);
        expect(answer.valid, value).toBe(false);
        expect(answer.message).toBe("أدخل رقم جوال سعودي صحيحًا، مثل 05XXXXXXXX أو +9665XXXXXXXX.");
      }
      for (const value of ["0501234567", "050 123 4567"]) {
        expect((await validate(bugged.address, "mobile", value)).valid, value).toBe(true);
      }
      expect(await validate(bugged.address, "mobile", "0401234567")).toEqual({
        valid: false,
        message: "أدخل رقم جوال سعودي صحيحًا، مثل 05XXXXXXXX أو +9665XXXXXXXX.",
      });
    } finally {
      await clean.close();
      await bugged.close();
    }
  });
});

describe("API bug rejects-address", () => {
  it("refuses 4, 5 and 4 digits and accepts 5, 6 and 3 digits in the three fields", async () => {
    const clean = await store({});
    const bugged = await store({ bugs: ["rejects-address"] });
    try {
      const cases: ReadonlyArray<readonly [string, string, string]> = [
        ["buildingNumber", "1234", "12345"],
        ["postalCode", "12345", "123456"],
        ["additionalNumber", "6789", "678"],
      ];
      for (const [field, valid, invalid] of cases) {
        expect((await validate(clean.address, field, valid)).valid, field).toBe(true);
        expect((await validate(clean.address, field, invalid)).valid, field).toBe(false);
        expect((await validate(bugged.address, field, valid)).valid, field).toBe(false);
        expect((await validate(bugged.address, field, invalid)).valid, field).toBe(true);
      }
      expect(await validate(bugged.address, "buildingNumber", "12a4")).toMatchObject({
        valid: false,
        message: "رقم المبنى يتكون من 4 أرقام.",
      });
    } finally {
      await clean.close();
      await bugged.close();
    }
  });
});

describe("API bug broken-sort", () => {
  it("lists the dearest product first for the cheapest sort and leaves the dearest sort unchanged", async () => {
    const clean = await store({});
    const bugged = await store({ bugs: ["broken-sort"] });
    try {
      const names = async (base: string, sort: string) =>
        (
          (await (await fetch(`${base}/api/products?sort=${sort}`)).json()) as {
            products: { slug: string; priceHalalas: number }[];
          }
        ).products;

      const cleanAsc = await names(clean.address, "price-asc");
      const cleanDesc = await names(clean.address, "price-desc");
      const buggedAsc = await names(bugged.address, "price-asc");
      const buggedDesc = await names(bugged.address, "price-desc");

      expect(cleanAsc[0]?.slug).toBe("cardamom-coffee");
      expect(buggedAsc[0]?.slug).toBe("coffee-pot");
      expect(buggedAsc).toEqual(cleanDesc);
      expect(buggedDesc).toEqual(cleanDesc);
      expect(new Set(buggedAsc.map((product) => product.slug))).toEqual(
        new Set(cleanAsc.map((product) => product.slug)),
      );
    } finally {
      await clean.close();
      await bugged.close();
    }
  });
});

describe("the delivery estimate call of the product page (spec 008)", () => {
  const ESTIMATE = "/api/delivery-estimate?product=dates-sukkari";

  it("answers the days and the city with no bug on", async () => {
    const clean = await store({});
    try {
      const response = await fetch(`${clean.address}${ESTIMATE}`);
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ days: 3, city: "الرياض" });
    } finally {
      await clean.close();
    }
  });

  it("answers 500 under call-500", async () => {
    const bugged = await store({ bugs: ["call-500"] });
    try {
      const response = await fetch(`${bugged.address}${ESTIMATE}`);
      expect(response.status).toBe(500);
      expect(await response.json()).toEqual({ error: "server_error" });
    } finally {
      await bugged.close();
    }
  });

  it("answers 200 without days under call-bad-shape, and the city it always gives", async () => {
    const bugged = await store({ bugs: ["call-bad-shape"] });
    try {
      const response = await fetch(`${bugged.address}${ESTIMATE}`);
      expect(response.status).toBe(200);
      const answer = (await response.json()) as Record<string, unknown>;
      expect(answer).not.toHaveProperty("days");
      expect(answer.city).toBe("الرياض");
    } finally {
      await bugged.close();
    }
  });

  it("has the page script that asks for the estimate, with no console error on the clean page", async () => {
    const clean = await store({});
    try {
      const html = await (await fetch(`${clean.address}/product/dates-sukkari`)).text();
      expect(html).toContain('src="/assets/delivery-estimate.js"');
      expect(html).toContain('id="delivery-estimate" data-product="dates-sukkari"');
      expect(html).not.toContain("data-console-error");
      // The store's policy blocks inline scripts, so the script is a served file (T032).
      const script = await (await fetch(`${clean.address}/assets/delivery-estimate.js`)).text();
      expect(script).toContain("/api/delivery-estimate?product=");
    } finally {
      await clean.close();
    }
  });

  it("writes one console error from the page under console-error", async () => {
    const bugged = await store({ bugs: ["console-error"] });
    try {
      const html = await (await fetch(`${bugged.address}/product/dates-sukkari`)).text();
      expect(html).toContain('data-console-error="true"');
      const script = await (await fetch(`${bugged.address}/assets/delivery-estimate.js`)).text();
      expect(script.match(/console\.error\(/gu)?.length).toBe(1);
    } finally {
      await bugged.close();
    }
  });
});

async function store(options: DemoStoreOptions): Promise<RunningDemoStore> {
  return startDemoStore(options);
}

async function checkoutWith(options: DemoStoreOptions): Promise<Json> {
  const running = await startDemoStore(options);
  try {
    for (const [slug, quantity] of CART) {
      await fetch(`${running.address}/api/cart`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ slug, quantity }),
      });
    }
    return (await (await fetch(`${running.address}/api/checkout`)).json()) as Json;
  } finally {
    await running.close();
  }
}

async function validate(
  base: string,
  field: string,
  value: string,
): Promise<{ valid: boolean; message: string | null }> {
  const path = field === "mobile" ? "/api/validate/mobile" : "/api/validate/address";
  const body = field === "mobile" ? { value } : { field, value };
  const response = await fetch(`${base}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return (await response.json()) as { valid: boolean; message: string | null };
}

function withoutKey(source: Json, ...keys: string[]): Json {
  const copy: Json = { ...source };
  for (const key of keys) {
    delete copy[key];
  }
  return copy;
}
