import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { FileError } from "../src/files.js";
import { loadMap } from "../src/map/load.js";

const created: string[] = [];
afterEach(() => {
  for (const dir of created.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

function write(name: string, body: unknown): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-map-ios-"));
  created.push(dir);
  const file = path.join(dir, name);
  fs.writeFileSync(file, typeof body === "string" ? body : JSON.stringify(body, null, 2));
  return file;
}

const WEB = {
  version: 1,
  elements: {
    "checkout.vat": { page: "checkout", find: { css: "#vat" } },
  },
};

const ANDROID_PART = {
  slots: {
    home: "meyardemo://home",
  },
  elements: {
    "product.add_to_cart": { screen: "product", find: { id: "add_to_cart" } },
  },
};

const IOS_PART = {
  slots: {
    product: "meyardemo://product/dates-sukkari",
    home: "meyardemo://home",
  },
  elements: {
    "product.add_to_cart": { screen: "product", find: { id: "add_to_cart" } },
    "cart.checkout": { screen: "cart", find: { role: "button", name: "إتمام الشراء" } },
    "checkout.vat": { screen: "checkout", find: { id: "summary_vat_value" } },
    "payments.mada": { screen: "checkout", find: { text: "مدى" } },
    "checkout.total": { screen: "checkout", find: { role: "generic", after: "الإجمالي" } },
    "checkout.mobile": {
      screen: "checkout_phone",
      find: { id: "field_mobile" },
      error: { id: "field_mobile_error" },
    },
    "checkout.fees": { screen: "checkout", state: "absent", confirmed: "2026-12-07" },
  },
};

describe("meyar.map.json: the ios part", () => {
  it("loads an ios part beside the web part, unchanged", () => {
    const map = loadMap(write("meyar.map.json", { ...WEB, ios: IOS_PART }));
    expect(map.elements["checkout.vat"]).toEqual(WEB.elements["checkout.vat"]);
    expect(map.ios?.slots?.product).toBe("meyardemo://product/dates-sukkari");
    expect(map.ios?.elements["checkout.mobile"]).toMatchObject({
      screen: "checkout_phone",
      error: { id: "field_mobile_error" },
    });
  });

  it("accepts each find form: id, text, and role with name or after", () => {
    const map = loadMap(write("meyar.map.json", { version: 1, ios: IOS_PART }));
    expect(map.ios?.elements["product.add_to_cart"]).toEqual(
      IOS_PART.elements["product.add_to_cart"],
    );
    expect(map.ios?.elements["payments.mada"]).toEqual(IOS_PART.elements["payments.mada"]);
    expect(map.ios?.elements["cart.checkout"]).toEqual(IOS_PART.elements["cart.checkout"]);
    expect(map.ios?.elements["checkout.total"]).toEqual(IOS_PART.elements["checkout.total"]);
  });

  it("accepts the confirmed-absent form only with its date and no find", () => {
    const map = loadMap(write("meyar.map.json", { version: 1, ios: IOS_PART }));
    expect(map.ios?.elements["checkout.fees"]).toEqual(IOS_PART.elements["checkout.fees"]);
    const withFind = {
      version: 1,
      ios: {
        elements: {
          "checkout.fees": {
            screen: "checkout",
            state: "absent",
            confirmed: "2026-12-07",
            find: { id: "fees" },
          },
        },
      },
    };
    expect(() => loadMap(write("meyar.map.json", withFind))).toThrow(FileError);
    const noDate = {
      version: 1,
      ios: {
        elements: { "checkout.fees": { screen: "checkout", state: "absent" } },
      },
    };
    expect(() => loadMap(write("meyar.map.json", noDate))).toThrow(FileError);
  });

  it("refuses find strings of 0 or 201 characters, and accepts 1 and 200", () => {
    const empty = {
      version: 1,
      ios: { elements: { "product.add_to_cart": { screen: "product", find: { id: "" } } } },
    };
    expect(() => loadMap(write("meyar.map.json", empty))).toThrow(FileError);
    const tooLong = {
      version: 1,
      ios: {
        elements: {
          "product.add_to_cart": { screen: "product", find: { id: "a".repeat(201) } },
        },
      },
    };
    expect(() => loadMap(write("meyar.map.json", tooLong))).toThrow(FileError);
    const longest = {
      version: 1,
      ios: {
        elements: {
          "product.add_to_cart": { screen: "product", find: { id: "a".repeat(200) } },
        },
      },
    };
    expect(() => loadMap(write("meyar.map.json", longest))).not.toThrow();
    const shortest = {
      version: 1,
      ios: { elements: { "product.add_to_cart": { screen: "product", find: { id: "a" } } } },
    };
    expect(() => loadMap(write("meyar.map.json", shortest))).not.toThrow();
  });

  it("refuses an element id the shape does not allow", () => {
    const map = {
      version: 1,
      ios: { elements: { add: { screen: "product", find: { id: "a" } } } },
    };
    expect(() => loadMap(write("meyar.map.json", map))).toThrow(/Invalid key in record/u);
  });

  it("refuses an empty find, two ways at once, and an index", () => {
    const bad = [{}, { id: "a", text: "b" }, { id: "a", role: "button" }, { index: 2 }];
    for (const find of bad) {
      const map = {
        version: 1,
        ios: { elements: { "product.add_to_cart": { screen: "product", find } } },
      };
      expect(() => loadMap(write("meyar.map.json", map))).toThrow(FileError);
    }
  });

  it("refuses name without role, and a role that is not one lower-case word", () => {
    const nameOnly = {
      version: 1,
      ios: {
        elements: { "cart.checkout": { screen: "cart", find: { text: "x", name: "y" } } },
      },
    };
    expect(() => loadMap(write("meyar.map.json", nameOnly))).toThrow(/name goes with role/u);
    const role = {
      version: 1,
      ios: {
        elements: { "cart.checkout": { screen: "cart", find: { role: "Push Button" } } },
      },
    };
    expect(() => loadMap(write("meyar.map.json", role))).toThrow(FileError);
  });

  it("refuses an unknown key on an entry, a bad screen name, and an error that is not a find", () => {
    const extra = {
      version: 1,
      ios: {
        elements: {
          "product.add_to_cart": { screen: "product", find: { id: "a" }, note: "x" },
        },
      },
    };
    expect(() => loadMap(write("meyar.map.json", extra))).toThrow(FileError);
    const screen = {
      version: 1,
      ios: { elements: { "product.add_to_cart": { screen: "Product", find: { id: "a" } } } },
    };
    expect(() => loadMap(write("meyar.map.json", screen))).toThrow(/lower-case word/u);
    const error = {
      version: 1,
      ios: {
        elements: {
          "checkout.mobile": {
            screen: "checkout_phone",
            find: { id: "field_mobile" },
            error: { id: "a", text: "b" },
          },
        },
      },
    };
    expect(() => loadMap(write("meyar.map.json", error))).toThrow(FileError);
  });

  it("refuses an ios slot with a control character, and accepts a plain one", () => {
    const bad = {
      version: 1,
      ios: {
        slots: { product: "meyardemo://product\u0007" },
        elements: {},
      },
    };
    expect(() => loadMap(write("meyar.map.json", bad))).toThrow(/control characters/u);
    const good = {
      version: 1,
      ios: { slots: { product: "meyardemo://product/a" }, elements: {} },
    };
    expect(() => loadMap(write("meyar.map.json", good))).not.toThrow();
  });

  it("loads a map with only an ios part, and the web elements are empty", () => {
    const map = loadMap(write("meyar.map.json", { version: 1, ios: IOS_PART }));
    expect(map.elements).toEqual({});
    expect(map.ios?.elements["cart.checkout"]).toEqual(IOS_PART.elements["cart.checkout"]);
    expect(map.android).toBeUndefined();
  });

  it("loads a map with web, android and ios parts together", () => {
    const map = loadMap(write("meyar.map.json", { ...WEB, android: ANDROID_PART, ios: IOS_PART }));
    expect(map.elements["checkout.vat"]).toEqual(WEB.elements["checkout.vat"]);
    expect(map.android?.elements["product.add_to_cart"]).toEqual(
      ANDROID_PART.elements["product.add_to_cart"],
    );
    expect(map.ios?.elements["checkout.vat"]).toEqual(IOS_PART.elements["checkout.vat"]);
  });

  it("keeps a web-only map loading, with no ios part", () => {
    const map = loadMap(write("meyar.map.json", WEB));
    expect(map.elements).toEqual(WEB.elements);
    expect(map.ios).toBeUndefined();
  });

  it("keeps an android-only map loading and behaving exactly as before", () => {
    const map = loadMap(write("meyar.map.json", { version: 1, android: ANDROID_PART }));
    expect(map.elements).toEqual({});
    expect(map.ios).toBeUndefined();
    expect(map.android?.elements["product.add_to_cart"]).toEqual(
      ANDROID_PART.elements["product.add_to_cart"],
    );
  });

  it("refuses a map with none of the web, android or ios parts", () => {
    expect(() => loadMap(write("meyar.map.json", { version: 1 }))).toThrow(
      /needs elements \(the web part\), an android part, an ios part, or any of them/u,
    );
  });

  it("refuses an unknown top-level key, naming the line", () => {
    const file = write(
      "meyar.map.json",
      '{\n  "version": 1,\n  "webview": {},\n  "elements": {}\n}\n',
    );
    try {
      loadMap(file);
      throw new Error("loaded");
    } catch (error) {
      expect(error).toBeInstanceOf(FileError);
      expect((error as FileError).message).toMatch(/webview/u);
      expect((error as FileError).line).toBeGreaterThan(0);
    }
  });
});
