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
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-map-android-"));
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
    "checkout.fees": { screen: "checkout", state: "absent", confirmed: "2026-12-06" },
  },
};

describe("meyar.map.json: the android part", () => {
  it("loads an android part beside the web part, unchanged", () => {
    const map = loadMap(write("meyar.map.json", { ...WEB, android: ANDROID_PART }));
    expect(map.elements["checkout.vat"]).toEqual(WEB.elements["checkout.vat"]);
    expect(map.android?.slots?.product).toBe("meyardemo://product/dates-sukkari");
    expect(map.android?.elements["checkout.mobile"]).toMatchObject({
      screen: "checkout_phone",
      error: { id: "field_mobile_error" },
    });
  });

  it("keeps existing web maps loading, with the same elements and no android part", () => {
    const map = loadMap(write("meyar.map.json", WEB));
    expect(map.elements).toEqual(WEB.elements);
    expect(map.android).toBeUndefined();
  });

  it("lets the web part be omitted when an android part is present", () => {
    const map = loadMap(write("meyar.map.json", { version: 1, android: ANDROID_PART }));
    expect(map.elements).toEqual({});
    expect(map.android?.elements["cart.checkout"]).toEqual(ANDROID_PART.elements["cart.checkout"]);
  });

  it("refuses a map with neither a web part nor an android part", () => {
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

  it("accepts each find form: id, text, and role with name", () => {
    const map = loadMap(write("meyar.map.json", { version: 1, android: ANDROID_PART }));
    expect(map.android?.elements["product.add_to_cart"]).toEqual(
      ANDROID_PART.elements["product.add_to_cart"],
    );
    expect(map.android?.elements["payments.mada"]).toEqual(ANDROID_PART.elements["payments.mada"]);
    expect(map.android?.elements["cart.checkout"]).toEqual(ANDROID_PART.elements["cart.checkout"]);
  });

  it("accepts after with role", () => {
    const map = loadMap(write("meyar.map.json", { version: 1, android: ANDROID_PART }));
    expect(map.android?.elements["checkout.total"]).toEqual(
      ANDROID_PART.elements["checkout.total"],
    );
  });

  it("refuses an empty find, two ways at once, and an index, a path or a coordinate", () => {
    const bad = [
      { id: "" },
      {},
      { id: "a", text: "b" },
      { id: "a", role: "button" },
      { role: "button", name: "x", id: "a" },
      { index: 2 },
      { xpath: "//node" },
      { x: 10, y: 20 },
    ];
    for (const find of bad) {
      const map = {
        version: 1,
        android: { elements: { "product.add_to_cart": { screen: "product", find } } },
      };
      expect(() => loadMap(write("meyar.map.json", map))).toThrow(FileError);
    }
  });

  it("refuses name without role", () => {
    const map = {
      version: 1,
      android: {
        elements: { "cart.checkout": { screen: "cart", find: { text: "x", name: "y" } } },
      },
    };
    expect(() => loadMap(write("meyar.map.json", map))).toThrow(/name goes with role/u);
  });

  it("refuses a role that is not one lower-case word", () => {
    const map = {
      version: 1,
      android: {
        elements: { "cart.checkout": { screen: "cart", find: { role: "Push Button" } } },
      },
    };
    expect(() => loadMap(write("meyar.map.json", map))).toThrow(FileError);
  });

  it("refuses an unknown key on an entry, and a bad screen name", () => {
    const extra = {
      version: 1,
      android: {
        elements: {
          "product.add_to_cart": { screen: "product", find: { id: "a" }, note: "x" },
        },
      },
    };
    expect(() => loadMap(write("meyar.map.json", extra))).toThrow(FileError);
    const screen = {
      version: 1,
      android: { elements: { "product.add_to_cart": { screen: "Product", find: { id: "a" } } } },
    };
    expect(() => loadMap(write("meyar.map.json", screen))).toThrow(/lower-case word/u);
  });

  it("refuses an element id the shape does not allow", () => {
    const map = {
      version: 1,
      android: { elements: { add: { screen: "product", find: { id: "a" } } } },
    };
    expect(() => loadMap(write("meyar.map.json", map))).toThrow(/Invalid key in record/u);
  });

  it("accepts an error find on a found entry, and refuses an error that is not a find", () => {
    const ok = {
      version: 1,
      android: {
        elements: {
          "checkout.mobile": {
            screen: "checkout_phone",
            find: { id: "field_mobile" },
            error: { text: "رقم غير صحيح" },
          },
        },
      },
    };
    expect(() => loadMap(write("meyar.map.json", ok))).not.toThrow();
    const bad = {
      version: 1,
      android: {
        elements: {
          "checkout.mobile": {
            screen: "checkout_phone",
            find: { id: "field_mobile" },
            error: { id: "a", text: "b" },
          },
        },
      },
    };
    expect(() => loadMap(write("meyar.map.json", bad))).toThrow(FileError);
  });

  it("accepts the confirmed-absent form only with its date and no find", () => {
    const withFind = {
      version: 1,
      android: {
        elements: {
          "checkout.fees": {
            screen: "checkout",
            state: "absent",
            confirmed: "2026-12-06",
            find: { id: "fees" },
          },
        },
      },
    };
    expect(() => loadMap(write("meyar.map.json", withFind))).toThrow(FileError);
    const noDate = {
      version: 1,
      android: {
        elements: { "checkout.fees": { screen: "checkout", state: "absent" } },
      },
    };
    expect(() => loadMap(write("meyar.map.json", noDate))).toThrow(FileError);
  });

  it("refuses an android slot with a control character, and accepts a plain one", () => {
    const bad = {
      version: 1,
      android: {
        slots: { product: "meyardemo://product\u0007" },
        elements: {},
      },
    };
    expect(() => loadMap(write("meyar.map.json", bad))).toThrow(/control characters/u);
    const good = {
      version: 1,
      android: { slots: { product: "meyardemo://product/a" }, elements: {} },
    };
    expect(() => loadMap(write("meyar.map.json", good))).not.toThrow();
  });
});
