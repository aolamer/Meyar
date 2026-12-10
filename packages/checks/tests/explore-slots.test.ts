import { describe, expect, it } from "vitest";
import { type PageForSlots, proposeSlots, searchWord } from "../src/explore/slots.js";

const SA_STOP_WORDS = ["من", "في", "على", "مع", "إلى", "الى", "عن"];

function makePage(overrides: Partial<PageForSlots> = {}): PageForSlots {
  return {
    n: 1,
    address: "http://127.0.0.1:4123/",
    kind: "other",
    language: "ar",
    found: new Set<string>(),
    prices: 0,
    addToCartEnabled: false,
    needsChoice: false,
    searchInHeader: false,
    productName: null,
    ...overrides,
  };
}

describe("searchWord", () => {
  it("picks the most frequent Arabic word with a second spelling", () => {
    const names = [
      "قهوة عربية محمصة - 500 جرام",
      "قهوة مطحونة بالهيل - 250 جرام",
      "دلة قهوة نحاس",
      "تمر سكري - 1 كيلو",
    ];
    expect(searchWord(names, SA_STOP_WORDS)).toBe("قهوة");
  });

  it("breaks frequency ties in favour of the first seen word", () => {
    const names = ["دلة نحاس", "قهوة عربية", "شوكولاتة داكنة"];
    // Each of دلة, قهوة, عربية, شوكولاتة, داكنة appears once; دلة is seen first.
    expect(searchWord(names, SA_STOP_WORDS)).toBe("دلة");

    // When a later word appears more often, frequency beats first seen.
    const namesWithRepeat = ["شوكولاتة داكنة", "قهوة عربية", "قهوة تركية"];
    expect(searchWord(namesWithRepeat, SA_STOP_WORDS)).toBe("قهوة");
  });

  it("counts folded equivalents together and returns the first unfolded occurrence", () => {
    const names = ["قَهْوَة فاخرة", "قهوة سادة", "شوكولاتة بالحليب"];
    // Both قَهْوَة and قهوة fold to قهوه (count 2); returns the first unfolded writing.
    expect(searchWord(names, SA_STOP_WORDS)).toBe("قَهْوَة");
  });

  it("ignores stop words, short words, non-Arabic tokens and single-spelling words", () => {
    expect(
      searchWord(
        ["تمر سكري - 1 كيلو", "على إلى عن مع في من", "أب 500g Coffee", "عسل سدر طبيعي"],
        SA_STOP_WORDS,
      ),
    ).toBeNull();
  });

  it("splits on punctuation and symbols", () => {
    expect(searchWord(["(قهوة)/هيل+سكر، عربية!"], SA_STOP_WORDS)).toBe("قهوة");
  });
});

describe("proposeSlots", () => {
  it("proposes all slots on demo-store-like pages with paths only (no origin)", () => {
    const pages: PageForSlots[] = [
      makePage({
        n: 1,
        address: "http://127.0.0.1:4123/",
        kind: "home",
        language: "ar",
        searchInHeader: true,
      }),
      makePage({
        n: 2,
        address: "http://127.0.0.1:4123/category/coffee",
        kind: "category",
        found: new Set(["catalogue.sort_price_asc", "catalogue.sort_price_desc"]),
        prices: 3,
      }),
      makePage({
        n: 3,
        address: "http://127.0.0.1:4123/product/dates-sukkari",
        kind: "product",
        found: new Set(["product.add_to_cart"]),
        prices: 1,
        addToCartEnabled: true,
        productName: "قهوة عربية محمصة - 500 جرام",
      }),
      makePage({
        n: 4,
        address: "http://127.0.0.1:4123/product/dates-medjool?pack=1#details",
        kind: "product",
        found: new Set(["product.add_to_cart"]),
        prices: 1,
        addToCartEnabled: true,
        productName: "قهوة مطحونة بالهيل - 250 جرام",
      }),
      makePage({
        n: 5,
        address: "http://127.0.0.1:4123/search",
        kind: "search",
        found: new Set(["search.input"]),
      }),
    ];

    const result = proposeSlots(pages, {
      journeysLanguage: "ar",
      stopWords: SA_STOP_WORDS,
    });

    expect(result.slots).toEqual({
      arabic_home: "/",
      category: "/category/coffee",
      product: "/product/dates-sukkari",
      second_product: "/product/dates-medjool?pack=1",
      search_page: "/search",
      search_term: "قهوة",
    });
    expect(result.findings).toEqual([]);
    expect(result.notes).toEqual([]);
  });

  it("uses the arabic home page as search_page when search is only in the header", () => {
    const pages: PageForSlots[] = [
      makePage({
        n: 1,
        address: "https://matgrk.goibrand.com/en",
        kind: "home",
        language: "en",
        searchInHeader: true,
      }),
      makePage({
        n: 2,
        address: "https://matgrk.goibrand.com/ar",
        kind: "home",
        language: "ar-SA",
        searchInHeader: true,
      }),
    ];

    const result = proposeSlots(pages, {
      journeysLanguage: "ar",
      stopWords: SA_STOP_WORDS,
    });

    expect(result.slots.arabic_home).toBe("/ar");
    expect(result.slots.search_page).toBe("/ar");
  });

  it("skips products needing a choice or disabled and emits needs_a_choice findings", () => {
    const pages: PageForSlots[] = [
      makePage({
        n: 2,
        address: "https://store.example/product/t-shirt",
        kind: "product",
        found: new Set(["product.add_to_cart"]),
        addToCartEnabled: true,
        needsChoice: true,
        productName: "قميص قطني",
      }),
      makePage({
        n: 3,
        address: "https://store.example/product/sold-out",
        kind: "product",
        found: new Set(["product.add_to_cart"]),
        addToCartEnabled: false,
        needsChoice: false,
        productName: "قهوة سادة",
      }),
      makePage({
        n: 4,
        address: "https://store.example/product/mug",
        kind: "product",
        found: new Set(["product.add_to_cart"]),
        addToCartEnabled: true,
        needsChoice: false,
        productName: "كوب قهوة",
      }),
      makePage({
        n: 5,
        address: "https://store.example/product/shoes",
        kind: "product",
        found: new Set(["product.add_to_cart"]),
        addToCartEnabled: false,
        needsChoice: true,
        productName: "حذاء رياضي",
      }),
      makePage({
        n: 6,
        address: "https://store.example/product/kettle",
        kind: "product",
        found: new Set(["product.add_to_cart"]),
        addToCartEnabled: true,
        needsChoice: false,
        productName: "غلاية كهربائية",
      }),
    ];

    const result = proposeSlots(pages, {
      journeysLanguage: "ar",
      stopWords: SA_STOP_WORDS,
    });

    expect(result.slots.product).toBe("/product/mug");
    expect(result.slots.second_product).toBe("/product/kettle");
    expect(result.findings).toEqual([
      { kind: "needs_a_choice", page: 2 },
      { kind: "needs_a_choice", page: 5 },
    ]);
  });

  it("requires both sort controls and at least 2 prices for the category slot", () => {
    const pages: PageForSlots[] = [
      makePage({
        n: 1,
        address: "https://store.example/category/only-asc",
        kind: "category",
        found: new Set(["catalogue.sort_price_asc"]),
        prices: 5,
      }),
      makePage({
        n: 2,
        address: "https://store.example/category/one-price",
        kind: "category",
        found: new Set(["catalogue.sort_price_asc", "catalogue.sort_price_desc"]),
        prices: 1,
      }),
      makePage({
        n: 3,
        address: "https://store.example/category/valid",
        kind: "category",
        found: new Set(["catalogue.sort_price_asc", "catalogue.sort_price_desc"]),
        prices: 2,
      }),
    ];

    const result = proposeSlots(pages, {
      journeysLanguage: "ar",
      stopWords: SA_STOP_WORDS,
    });

    expect(result.slots.category).toBe("/category/valid");
  });

  it("omits search_term with a note when no product name has a second spelling", () => {
    const pages: PageForSlots[] = [
      makePage({
        n: 1,
        address: "https://store.example/product/dates",
        kind: "product",
        found: new Set(["product.add_to_cart"]),
        addToCartEnabled: true,
        productName: "تمر سكري - 1 كيلو",
      }),
    ];

    const result = proposeSlots(pages, {
      journeysLanguage: "ar",
      stopWords: SA_STOP_WORDS,
    });

    expect(result.slots.search_term).toBeUndefined();
    expect(result.notes).toContain(
      "No search word: no product name has a word with a second spelling.",
    );
  });
});
