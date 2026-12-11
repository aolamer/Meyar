import { createHash } from "node:crypto";

import { describe, expect, it } from "vitest";
import { type DemoStoreOptions, type RunningDemoStore, startDemoStore } from "../src/server.js";
import { BUG_IDS, parseSwitches, SwitchError, VISUAL_BUG_IDS } from "../src/switches.js";

// The bodies of every existing route, with no switch on, as the code served them before the visual
// switches were added. Taken from the unchanged tree with the same requests as `cleanAnswers` below.
const BASELINE: Record<string, { status: number; sha256: string; length: number }> = {
  "GET /": {
    status: 200,
    sha256: "bf2926ec95a15e654451c53e494c535630942a0c8c8c7eaaad87eba8d9d0b685",
    length: 2375,
  },
  "GET /category/coffee": {
    status: 200,
    sha256: "527ce119828ee56701e022cb66981dade2f76541d4200cc8abf31e8e4ddd2e71",
    length: 6291,
  },
  "GET /category/dates": {
    status: 200,
    sha256: "fe4d56f2bad9c23eecbd09c017706f2202ce049411a7145ba95da9e528193253",
    length: 6157,
  },
  "GET /category/dates?sort=price-asc": {
    status: 200,
    sha256: "fe4d56f2bad9c23eecbd09c017706f2202ce049411a7145ba95da9e528193253",
    length: 6157,
  },
  // Re-taken when spec 008 added the delivery estimate call and its script to the clean product page.
  "GET /product/dates-sukkari": {
    status: 200,
    sha256: "da29fbcec4d43c43df2279eb40af25e6d6b54f725970ef98ef692dde739d8eac",
    length: 4448,
  },
  "GET /product/no-such-product": {
    status: 404,
    sha256: "b3393022563f3c35fbef954b932c8ba666157da0d9aace7c550dbc570211507d",
    length: 2075,
  },
  "GET /search?q=%D8%AA%D9%85%D8%B1": {
    status: 200,
    sha256: "d8d08dd81d3f47b112a0d03e81c0fe89cfc19f7a5f0fb3c3e6d131fd7d99aa3c",
    length: 6161,
  },
  "GET /search (empty)": {
    status: 200,
    sha256: "92ea2dfa6aacb462a850e905a97529f600708de44cf5bd71c5fdc843d8b8cbab",
    length: 2519,
  },
  "GET /cart (empty)": {
    status: 200,
    sha256: "29b6dad22f59e3ab89e208826f484727ef0b7961ee6c0a11ee318be5ef3384f5",
    length: 2008,
  },
  "GET /cart (filled)": {
    status: 200,
    sha256: "f2ff44bb225583102f76645973f14fcc19aab7bec95451321f9c26e9a692f3bb",
    length: 5264,
  },
  "GET /checkout (empty)": {
    status: 200,
    sha256: "6dd69abb4cf5dfcf5677ec1cc79eb822da9f614fef4c8f28e5e2b7aed7f782e3",
    length: 2420,
  },
  "GET /checkout (filled)": {
    status: 200,
    sha256: "494253842a3500a527a4895e27bceff934dd7a5863abc735397d508928efa002",
    length: 6015,
  },
  "POST /payment valid": {
    status: 200,
    sha256: "e4448c773cad9dc47c8fdf0ea5407251952f3fbd25ec712eeb22396f034879cb",
    length: 4118,
  },
  "POST /payment invalid": {
    status: 422,
    sha256: "e18cbcb1974f9cce8ced7684a8dc6b65867d941a7dff4974cc55f2c579c36a70",
    length: 4585,
  },
  "POST /payment empty cart": {
    status: 200,
    sha256: "07b4e58cdca28e3bc1ac00a8c6aee4c94bae278f8a29e153758d4505e5165a10",
    length: 2086,
  },
  "GET /payment": {
    status: 303,
    sha256: "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
    length: 0,
  },
  "POST /order invalid": {
    status: 422,
    sha256: "e18cbcb1974f9cce8ced7684a8dc6b65867d941a7dff4974cc55f2c579c36a70",
    length: 4585,
  },
  "POST /order no method": {
    status: 422,
    sha256: "97c41066f14f45b6e5afb1cda34b768c08d40781371027edeb15d711f180c99a",
    length: 4211,
  },
  "POST /cart bad action": {
    status: 400,
    sha256: "7cd88af1b08d188c9941f9aa437a6aea206dd835124459f53fb22bb50a516ab7",
    length: 2051,
  },
  "GET /policies/returns": {
    status: 200,
    sha256: "b78b7d129d7d9835311fc7f7bc74fe89a1d5e27cb8b68c6d14c2738804b08f7a",
    length: 2267,
  },
  "GET /assets/site.css": {
    status: 200,
    sha256: "0e6338d0f471a1e24493941d788c54e7dcac9c90afffbe900a68136674056a5c",
    length: 5810,
  },
  "GET /no-such-page": {
    status: 404,
    sha256: "b3393022563f3c35fbef954b932c8ba666157da0d9aace7c550dbc570211507d",
    length: 2075,
  },
  "GET /api/switches": {
    status: 200,
    sha256: "be51534ba4553dc38a876f1cad1647f8d7ac2c30e49c47a8937a3002c993fbff",
    length: 36,
  },
  "GET /api/products": {
    status: 200,
    sha256: "6a67b750cd6a5110305e21846c7fadb1520b45acc365dd4c83ccafeb54ab2f83",
    length: 667,
  },
  "GET /api/cart": {
    status: 200,
    sha256: "bf35c5c6fd74a15b7d20e254a24f13fa833c48bced97f3a3c8df4e88ff769bbd",
    length: 29,
  },
  "GET /api/checkout": {
    status: 200,
    sha256: "b32e9aa7e625a22556ebbfa6dbf790a90f6cb62300c6092cc7c243d87ba7cf2f",
    length: 318,
  },
  "GET /api/stats": {
    status: 200,
    sha256: "649dc1c3125db2f409e0a5adcaaa81a9d1fae61677868efd8627b372e22811c6",
    length: 32,
  },
};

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
const BAD_MOBILE_ADDRESS: Record<string, string> = { ...VALID_ADDRESS, mobile: "12" };
const CART: ReadonlyArray<readonly [string, number]> = [
  ["dates-sukkari", 2],
  ["coffee-pot", 1],
];
const MOBILE_ERROR = "أدخل رقم جوال سعودي صحيحًا، مثل 05XXXXXXXX أو +9665XXXXXXXX.";

describe("visual switches are accepted like the other bugs, outside the 002 list", () => {
  it("keeps the six ids out of BUG_IDS and parses them", () => {
    expect(VISUAL_BUG_IDS).toEqual([
      "overlap",
      "untranslated-label",
      "narrow-break",
      "vague-error",
      "dead-end",
      "clipped-label",
    ]);
    for (const id of VISUAL_BUG_IDS) {
      expect(BUG_IDS).not.toContain(id);
    }
    expect(parseSwitches([...VISUAL_BUG_IDS], []).bugs).toEqual([...VISUAL_BUG_IDS]);
  });

  it("still refuse an unknown id, listing the visual ids among the known ones", () => {
    expect(() => parseSwitches(["no-such-bug"], [])).toThrow(SwitchError);
    expect(() => parseSwitches(["no-such-bug"], [])).toThrow(/overlap/);
  });
});

describe("with every visual switch off", () => {
  it("serves every existing route byte for byte as before", async () => {
    await withStore({}, async (store) => {
      const answers = await cleanAnswers(store.address);
      expect(answers).toEqual(BASELINE);
      expect(store.state.orders).toEqual([]);
    });
  });

  it("serves the same bytes with the switches listed but not on", async () => {
    await withStore({ bugs: [] }, async (store) => {
      expect(await cleanAnswers(store.address)).toEqual(BASELINE);
    });
  });
});

describe("the stylesheet", () => {
  // The demo store's content policy lets a page carry no style of its own, so the rules of the planted cart bugs live in
  // the stylesheet, keyed on classes that only a page with the switch on carries (as promo-strip and tagline already are).
  const ORIGINAL_SITE_CSS_SHA256 =
    "fd27f6771110056ae5bd4f204b643484552af8d3301b25b5e8f3c2719bc67071";

  it("differs from the original only by the block of rules keyed on the cart-bug classes", async () => {
    await withStore({}, async (store) => {
      const css = await (await fetch(`${store.address}/assets/site.css`)).text();
      const block =
        /\n\/\* Planted bugs of the cart[\s\S]*?\.cart-bug-narrow-break \.cart-line > \* \{[^}]*\}\n\}\n/u;
      expect(css).toMatch(block);
      const withoutBlock = css.replace(block, "");
      expect(createHash("sha256").update(withoutBlock).digest("hex")).toBe(
        ORIGINAL_SITE_CSS_SHA256,
      );
      // Every selector in the block is under a cart-bug class, so no clean page can match it.
      const added = css.match(block)?.[0] ?? "";
      for (const selector of added.match(/^[.@][^{]*(?=\{)/gmu) ?? []) {
        expect(selector.trim().startsWith(".cart-bug-") || selector.startsWith("@media")).toBe(
          true,
        );
      }
    });
  });
});

describe("overlap", () => {
  it("draws the price of a cart line over its product name", async () => {
    await withCart(["overlap"], async (on, clean, store) => {
      expect(on).toContain('<ul class="cart-lines cart-bug-overlap">');
      expect(on.replace(" cart-bug-overlap", "")).toBe(clean);
      expect(clean).not.toContain("cart-bug-");
      expect(store.state.orders).toEqual([]);
    });
  });
});

describe("untranslated-label", () => {
  it("leaves the shipping label in English on the cart and checkout pages", async () => {
    await withStore({ bugs: ["untranslated-label"] }, async (bugged) => {
      await withStore({}, async (clean) => {
        const cookie = await fillCart(bugged.address, CART);
        const cleanCookie = await fillCart(clean.address, CART);
        for (const path of ["/cart", "/checkout"]) {
          const on = await pageText(bugged.address, path, cookie);
          const off = await pageText(clean.address, path, cleanCookie);
          expect(on, path).toContain("<dt>Delivery fee</dt>");
          expect(off, path).toContain("<dt>الشحن</dt>");
          expect(off, path).not.toContain("Delivery fee");
          expect(on.replace("<dt>Delivery fee</dt>", "<dt>الشحن</dt>"), path).toBe(off);
        }
      });
    });
  });
});

describe("narrow-break", () => {
  it("stacks every cart column on one cell below 600 pixels", async () => {
    await withCart(["narrow-break"], async (on, clean) => {
      expect(on).toContain('<ul class="cart-lines cart-bug-narrow-break">');
      expect(on.replace(" cart-bug-narrow-break", "")).toBe(clean);
      expect(clean).not.toContain("cart-bug-");
    });
  });
});

describe("vague-error", () => {
  it("shows only 'Error 17' for the phone field on the checkout page, and the clear message when clean", async () => {
    await withStore({ bugs: ["vague-error"] }, async (bugged) => {
      await withStore({}, async (clean) => {
        const cookie = await fillCart(bugged.address, CART);
        const cleanCookie = await fillCart(clean.address, CART);
        const on = await postPage(bugged.address, "/payment", BAD_MOBILE_ADDRESS, cookie);
        const off = await postPage(clean.address, "/payment", BAD_MOBILE_ADDRESS, cleanCookie);
        expect(on).toContain("<li>Error 17</li>");
        expect(on).not.toContain(MOBILE_ERROR);
        expect(off).toContain(`<li>${MOBILE_ERROR}</li>`);
        expect(off).not.toContain("Error 17");
        expect(on.replace("<li>Error 17</li>", `<li>${MOBILE_ERROR}</li>`)).toBe(off);
        const onOrder = await postPage(bugged.address, "/order", BAD_MOBILE_ADDRESS, cookie);
        expect(onOrder).toContain("<li>Error 17</li>");
        expect(bugged.state.orders).toEqual([]);
      });
    });
  });
});

describe("vague-error, as the Android app reads it", () => {
  it("answers the phone check with 'Error 17' only under the switch, and no other field's message changes", async () => {
    await withStore({ bugs: ["vague-error"] }, async (bugged) => {
      await withStore({}, async (clean) => {
        expect(await checkMobile(bugged.address, "123")).toEqual({
          valid: false,
          message: "Error 17",
        });
        expect(await checkMobile(clean.address, "123")).toEqual({
          valid: false,
          message: MOBILE_ERROR,
        });
        expect(await checkMobile(bugged.address, "0501234567")).toEqual({
          valid: true,
          message: null,
        });
        const field = await checkAddress(bugged.address, "postalCode", "1");
        expect(field).toEqual(await checkAddress(clean.address, "postalCode", "1"));
        expect(field.message).not.toBe("Error 17");
        expect(bugged.state.orders).toEqual([]);
      });
    });
  });
});

describe("clipped-label", () => {
  it("is an Android switch: the web store serves every page of the clean store byte for byte under it", async () => {
    await withStore({ bugs: ["clipped-label"] }, async (store) => {
      // Every route but the one that lists the switches, which names this one.
      const { "GET /api/switches": listed, ...pages } = await cleanAnswers(store.address);
      const { "GET /api/switches": _clean, ...baseline } = BASELINE;
      expect(pages).toEqual(baseline);
      expect(listed?.status).toBe(200);
      const switches = (await (await get(store.address, "/api/switches")).json()) as {
        bugs: string[];
      };
      expect(switches.bugs).toEqual(["clipped-label"]);
    });
  });
});

describe("dead-end", () => {
  it("serves /help with no link, button or form in its body", async () => {
    await withStore({ bugs: ["dead-end"] }, async (store) => {
      const html = await pageText(store.address, "/help");
      const body = bodyOf(html);
      expect(body).not.toContain("<a");
      expect(body).not.toContain("<button");
      expect(body).not.toContain("<form");
      expect(html).toContain('<html lang="ar" dir="rtl">');
      expect(html).toContain('<link rel="stylesheet" href="/assets/site.css">');
      expect(store.state.orders).toEqual([]);
    });
  });

  it("serves the same /help with a link back to the cart and to the home page when clean", async () => {
    await withStore({ bugs: ["dead-end"] }, async (bugged) => {
      await withStore({}, async (clean) => {
        const off = await pageText(clean.address, "/help");
        const on = await pageText(bugged.address, "/help");
        expect(off).toContain('href="/cart"');
        expect(off).toContain('href="/"');
        expect(off).toContain('<html lang="ar" dir="rtl">');
        expect(bodyOf(off)).not.toContain("<header");
        expect(bodyOf(off)).not.toContain("cookie-banner");
        expect(on).not.toBe(off);
        expect(linksParagraph(off)).not.toBe("");
        expect(off.replace(linksParagraph(off), "")).toBe(on);
      });
    });
  });
});

// ---- helpers ----

async function cleanAnswers(
  base: string,
): Promise<Record<string, { status: number; sha256: string; length: number }>> {
  const cookie = await fillCart(base, CART);
  const answers: Record<string, { status: number; sha256: string; length: number }> = {};
  const record = async (label: string, response: Response): Promise<void> => {
    const body = Buffer.from(await response.arrayBuffer());
    answers[label] = {
      status: response.status,
      sha256: createHash("sha256").update(body).digest("hex"),
      length: body.length,
    };
  };
  await record("GET /", await get(base, "/"));
  await record("GET /category/coffee", await get(base, "/category/coffee"));
  await record("GET /category/dates", await get(base, "/category/dates"));
  await record(
    "GET /category/dates?sort=price-asc",
    await get(base, "/category/dates?sort=price-asc"),
  );
  await record("GET /product/dates-sukkari", await get(base, "/product/dates-sukkari"));
  await record("GET /product/no-such-product", await get(base, "/product/no-such-product"));
  await record("GET /search?q=%D8%AA%D9%85%D8%B1", await get(base, "/search?q=%D8%AA%D9%85%D8%B1"));
  await record("GET /search (empty)", await get(base, "/search"));
  await record("GET /cart (empty)", await get(base, "/cart"));
  await record("GET /cart (filled)", await get(base, "/cart", cookie));
  await record("GET /checkout (empty)", await get(base, "/checkout"));
  await record("GET /checkout (filled)", await get(base, "/checkout", cookie));
  await record("POST /payment valid", await post(base, "/payment", VALID_ADDRESS, cookie));
  await record("POST /payment invalid", await post(base, "/payment", BAD_MOBILE_ADDRESS, cookie));
  await record("POST /payment empty cart", await post(base, "/payment", VALID_ADDRESS));
  await record("GET /payment", await get(base, "/payment"));
  await record("POST /order invalid", await post(base, "/order", BAD_MOBILE_ADDRESS, cookie));
  await record("POST /order no method", await post(base, "/order", VALID_ADDRESS, cookie));
  await record("POST /cart bad action", await post(base, "/cart", { action: "nope", slug: "x" }));
  await record("GET /policies/returns", await get(base, "/policies/returns"));
  await record("GET /assets/site.css", await get(base, "/assets/site.css"));
  await record("GET /no-such-page", await get(base, "/no-such-page"));
  await record("GET /api/switches", await get(base, "/api/switches"));
  await record("GET /api/products", await get(base, "/api/products"));
  await record("GET /api/cart", await get(base, "/api/cart", cookie));
  await record("GET /api/checkout", await get(base, "/api/checkout", cookie));
  await record("GET /api/stats", await get(base, "/api/stats"));
  return answers;
}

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

/** The cart page (or checkout) with the switch on, the clean one, and the store of each. */
async function withCart(
  bugs: readonly string[],
  run: (on: string, clean: string, store: RunningDemoStore) => Promise<void>,
): Promise<void> {
  await withStore({ bugs: [...bugs] }, async (bugged) => {
    await withStore({}, async (clean) => {
      const cookie = await fillCart(bugged.address, CART);
      const cleanCookie = await fillCart(clean.address, CART);
      const on = await pageText(bugged.address, "/cart", cookie);
      const off = await pageText(clean.address, "/cart", cleanCookie);
      await run(on, off, bugged);
    });
  });
}

async function checkJson(
  base: string,
  path: string,
  body: object,
): Promise<{ valid: boolean; message: string | null }> {
  const response = await fetch(`${base}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return (await response.json()) as { valid: boolean; message: string | null };
}

function checkMobile(base: string, value: string) {
  return checkJson(base, "/api/validate/mobile", { value });
}

function checkAddress(base: string, field: string, value: string) {
  return checkJson(base, "/api/validate/address", { field, value });
}

function bodyOf(html: string): string {
  const start = html.indexOf("<body>");
  const end = html.indexOf("</body>");
  return start === -1 || end === -1 ? "" : html.slice(start, end);
}

/** The paragraph of links on /help, empty when the page has none. */
function linksParagraph(html: string): string {
  const match = /<p class="help-links">[\s\S]*?<\/p>/.exec(html);
  return match === null ? "" : match[0];
}

async function pageText(base: string, path: string, cookie = ""): Promise<string> {
  const response = await get(base, path, cookie);
  return response.text();
}

async function postPage(
  base: string,
  path: string,
  fields: Record<string, string>,
  cookie = "",
): Promise<string> {
  const response = await post(base, path, fields, cookie);
  return response.text();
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

async function fillCart(
  base: string,
  items: ReadonlyArray<readonly [string, number]>,
): Promise<string> {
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
