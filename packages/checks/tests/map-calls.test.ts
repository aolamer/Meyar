import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { formatMapCheck } from "../src/cli/format.js";
import { FileError } from "../src/files.js";
import { acceptProposal } from "../src/map/accept.js";
import { callChecks } from "../src/map/check.js";
import { loadMap } from "../src/map/load.js";
import { MapFileSchema, type MeyarMap } from "../src/map/schema.js";
import { loadPack } from "../src/pack/load.js";

const PACK = loadPack(path.resolve(import.meta.dirname, "../../../packs/sa-commerce"));

const created: string[] = [];
afterEach(() => {
  for (const dir of created.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

/** Writes a map (and any other files) into a fresh project folder; returns the map's path. */
function project(files: Record<string, unknown>): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-map-calls-"));
  created.push(dir);
  for (const [name, body] of Object.entries(files)) {
    const file = path.join(dir, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, typeof body === "string" ? body : JSON.stringify(body, null, 2));
  }
  return path.join(dir, "meyar.map.json");
}

const DELIVERY = {
  page: "product",
  method: "GET",
  path: "/api/delivery-estimate",
  shape: "shapes/delivery-estimate.json",
};
const CART = { page: "cart", method: "GET", path: "/api/cart*" };

const WEB_WITH_CALLS = {
  version: 1,
  elements: { "product.add_to_cart": { page: "product", find: { css: "button.add" } } },
  calls: { "call.delivery_estimate": DELIVERY, "call.cart_summary": CART },
};

describe("the calls part of the web map", () => {
  it("accepts named calls, with or without a shape, and an optional final * on the path", () => {
    const map = MapFileSchema.parse(WEB_WITH_CALLS);
    expect(map.calls?.["call.delivery_estimate"]?.shape).toBe("shapes/delivery-estimate.json");
    expect(map.calls?.["call.cart_summary"]?.path).toBe("/api/cart*");
  });

  it.each([
    ["a key without the call. prefix", { "delivery.estimate": DELIVERY }],
    ["a key in upper case", { "call.DeliveryEstimate": DELIVERY }],
    ["a key with a dot in its name", { "call.delivery.estimate": DELIVERY }],
    ["a method in lower case", { "call.x": { ...DELIVERY, method: "get" } }],
    ["a method that is not one of the five", { "call.x": { ...DELIVERY, method: "HEAD" } }],
    ["a path without a leading slash", { "call.x": { ...DELIVERY, path: "api/x" } }],
    ["a path with a query part", { "call.x": { ...DELIVERY, path: "/api/x?id=1" } }],
    ["a star that is not the last character", { "call.x": { ...DELIVERY, path: "/api/*/x" } }],
    [
      "a path longer than 300 characters",
      { "call.x": { ...DELIVERY, path: `/${"a".repeat(300)}` } },
    ],
    ["a page name that is not one word", { "call.x": { ...DELIVERY, page: "Product Page" } }],
    ["a field the schema does not know", { "call.x": { ...DELIVERY, timeout: 5 } }],
  ])("refuses %s", (_, calls) => {
    expect(MapFileSchema.safeParse({ version: 1, elements: {}, calls }).success).toBe(false);
  });

  it("refuses calls inside an app part, with a message that says where they belong", () => {
    const result = MapFileSchema.safeParse({
      version: 1,
      android: { elements: {}, calls: { "call.x": DELIVERY } },
    });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.message).toContain("belong to the web part");
  });
});

describe("loading a shape path", () => {
  it("accepts a shape file inside the project folder", () => {
    const file = project({ "meyar.map.json": WEB_WITH_CALLS });
    expect(loadMap(file).calls?.["call.delivery_estimate"]?.shape).toBe(
      "shapes/delivery-estimate.json",
    );
  });

  it.each([
    ["a path that goes up out of the folder", "../shapes/x.json"],
    ["a path that goes up and back in by a longer way", "shapes/../../x.json"],
    ["an absolute path", path.resolve("/", "etc", "shape.json")],
  ])("refuses %s, naming the line of the shape", (_, shape) => {
    const map = { ...WEB_WITH_CALLS, calls: { "call.delivery_estimate": { ...DELIVERY, shape } } };
    const file = project({ "meyar.map.json": map });
    const text = fs.readFileSync(file, "utf8");
    const shapeLine = text.split("\n").findIndex((line) => line.includes('"shape"')) + 1;
    let thrown: unknown;
    try {
      loadMap(file);
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(FileError);
    expect((thrown as FileError).line).toBe(shapeLine);
    expect((thrown as FileError).message).toContain(`${file}:${shapeLine}`);
  });
});

describe("what a mapped element reads (T132)", () => {
  it("writes an amount with the currency and a count as a plain number", () => {
    const read = (element: string, value: number) =>
      formatMapCheck(
        [{ element, page: "p", status: "ok", why: null, value, screenshot: null }],
        PACK,
      );
    expect(read("checkout.vat", 14.35)).toContain("reads 14.35 SAR");
    expect(read("search.results", 3)).toMatch(/reads 3$/mu);
  });
});

describe("map check lists named calls", () => {
  const map: MeyarMap = MapFileSchema.parse(WEB_WITH_CALLS);

  it("gives one line per call, saying it is checked when a run reaches the page, and no photo", () => {
    const text = formatMapCheck(callChecks(map), PACK);
    const lines = text.split("\n").filter((line) => line.includes("call."));
    expect(lines).toHaveLength(2);
    for (const line of lines) {
      expect(line).toContain("checked when a run reaches the page");
    }
    expect(text).toContain("call.delivery_estimate");
    expect(text).toContain("page product");
    expect(text).not.toContain("ok ");
    expect(text).toContain("No mapped element is stale");
  });

  it("puts the calls in the JSON output as entries with their page and status", () => {
    const json = JSON.parse(JSON.stringify(callChecks(map))) as Array<Record<string, unknown>>;
    expect(json).toEqual([
      {
        element: "call.delivery_estimate",
        page: "product",
        status: "when_reached",
        why: null,
        value: null,
        screenshot: null,
      },
      {
        element: "call.cart_summary",
        page: "cart",
        status: "when_reached",
        why: null,
        value: null,
        screenshot: null,
      },
    ]);
  });

  it("lists nothing for a map without calls", () => {
    expect(callChecks(MapFileSchema.parse({ version: 1, elements: {} }))).toEqual([]);
  });
});

describe("accepting a proposal keeps the map's calls", () => {
  const proposal = MapFileSchema.parse({
    version: 1,
    elements: { "cart.checkout": { page: "cart", find: { css: "main a" } } },
  });

  it("keeps an existing calls part untouched when elements are added", () => {
    const map = MapFileSchema.parse(WEB_WITH_CALLS);
    const result = acceptProposal(map, proposal, { ids: [], all: true, slots: false });
    expect(result.map.calls).toEqual(map.calls);
    expect(result.map.elements["cart.checkout"]).toBeDefined();
  });

  it("never writes calls from a proposal that carries them", () => {
    const withCalls = MapFileSchema.parse({ ...proposal, calls: { "call.cart_summary": CART } });
    const map = MapFileSchema.parse({ version: 1, elements: {} });
    const result = acceptProposal(map, withCalls, { ids: [], all: true, slots: false });
    expect(result.map.calls).toBeUndefined();
    expect(result.map.elements["cart.checkout"]).toBeDefined();
  });
});
