import { describe, expect, it } from "vitest";
import {
  BUILT_IN_IDENTIFYING,
  identifyingNames,
  isIdentifying,
  MAX_VALUE_LENGTH,
  NOT_KEPT,
  splitParams,
} from "../src/signals/identifying.js";

const IDS = identifyingNames();

describe("isIdentifying", () => {
  it("matches names as written and by a trailing *", () => {
    expect(isIdentifying("uid", IDS)).toBe(true);
    expect(isIdentifying("ud[em]", IDS)).toBe(true);
    expect(isIdentifying("ud[ph]", IDS)).toBe(true);
    expect(isIdentifying("address.city", IDS)).toBe(true);
    expect(isIdentifying("context.user.sha256_email", IDS)).toBe(true);
    expect(isIdentifying("value", IDS)).toBe(false);
    expect(isIdentifying("uidx", IDS)).toBe(false);
  });
});

describe("identifyingNames", () => {
  it("adds a pack's names and never drops a built-in one", () => {
    const merged = identifyingNames(["loyalty_id"]);
    expect(merged).toContain("loyalty_id");
    for (const name of BUILT_IN_IDENTIFYING) expect(merged).toContain(name);
    expect(identifyingNames([])).toHaveLength(BUILT_IN_IDENTIFYING.length);
  });
});

describe("splitParams", () => {
  const raw = {
    value: 57.5,
    currency: "SAR",
    search_term: "x".repeat(500),
    uid: "PLANTED-UID-123",
    "ud[em]": "PLANTED-HASH-EMAIL",
    page_location: "https://store.example/secret?token=PLANTED-TOKEN",
    items: [{ item_id: "SKU1", item_name: "y".repeat(300), price: 50 }],
  };

  it("keeps planned values, names identifying ones, and drops other values", () => {
    const split = splitParams(raw, ["value", "currency", "search_term", "items"], IDS);
    expect(split.params.value).toBe(57.5);
    expect(split.params.currency).toBe("SAR");
    expect((split.params.search_term as string).length).toBe(MAX_VALUE_LENGTH);
    const items = split.params.items as readonly Record<string, string | number>[];
    expect(String(items[0]?.item_name ?? "").length).toBe(MAX_VALUE_LENGTH);
    expect(split.identifying).toEqual(["ud[em]", "uid"]);
    expect(split.otherNames).toEqual(["page_location"]);
  });

  it("returns a planned identifying name as present only, never with its value", () => {
    const split = splitParams(raw, ["uid", "ud[em]"], IDS);
    expect(split.params).toEqual({});
    expect(split.identifying).toEqual(["ud[em]", "uid"]);
  });

  it("never returns a value that was not planned", () => {
    const text = JSON.stringify(splitParams(raw, ["value"], IDS));
    for (const planted of ["PLANTED-UID-123", "PLANTED-HASH-EMAIL", "PLANTED-TOKEN", "SKU1"]) {
      expect(text).not.toContain(planted);
    }
  });
});

// Spec 010, T076 (A): a product field whose name identifies a person keeps its name, and its value is NOT_KEPT.
describe("splitParams and the products of an event (T076)", () => {
  it("replaces an identifying product field's value with NOT_KEPT, and keeps the other fields", () => {
    expect(NOT_KEPT).toBe("(not kept)");
    const split = splitParams(
      { items: [{ item_id: "A", user_id: "u-42", search_term: "coffee" }] },
      ["items"],
      IDS,
    );
    expect(split.params.items).toEqual([
      { item_id: "A", user_id: NOT_KEPT, search_term: "coffee" },
    ]);
    expect(split.identifying).toEqual([]);
  });

  it("keeps an empty identifying product field empty, so present can fail on it", () => {
    const split = splitParams({ items: [{ item_id: "A", user_id: "" }] }, ["items"], IDS);
    expect(split.params.items).toEqual([{ item_id: "A", user_id: "" }]);
  });
});
