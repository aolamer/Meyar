import { describe, expect, it } from "vitest";
import {
  addressShape,
  classifyPage,
  isLanguageRoot,
  looksLikeKind,
  type PageFacts,
} from "../src/explore/classify.js";
import type { ExploreHints } from "../src/explore/hints.js";
import { resolvePackReference } from "../src/pack/bundled.js";
import { loadPack } from "../src/pack/load.js";

const loadedHints = loadPack(resolvePackReference("sa-commerce")).exploreHints;
if (!loadedHints) throw new Error("sa-commerce pack has no explore hints");
const SA_HINTS: ExploreHints = loadedHints;

const DEMO = "http://127.0.0.1:4123";
const MATGRK = "https://matgrk.goibrand.com";

function makeFacts(overrides: Partial<PageFacts> = {}): PageFacts {
  return {
    address: `${DEMO}/`,
    startAddress: `${DEMO}/`,
    language: "ar",
    found: new Set<string>(),
    prices: 0,
    passwordField: false,
    declares: new Set<string>(),
    ...overrides,
  };
}

function classify(overrides: Partial<PageFacts> = {}, hints: ExploreHints = SA_HINTS) {
  return classifyPage(makeFacts(overrides), hints);
}

describe("addressShape", () => {
  it("gives an id address its id shape, and a deeper address its parent path", () => {
    expect(addressShape(`${MATGRK}/ar/lens-me-contact-lenses-drama/p842274539`)).toBe("3 lang p#");
    expect(addressShape(`${MATGRK}/ar/beauty-skin-care-ar/c20256172?page=2`)).toBe("3 lang c#");
    expect(addressShape(`${DEMO}/item/12345`)).toBe("2 - #");
    // The same page in another language has the same shape.
    expect(addressShape(`${MATGRK}/en/lens-me-contact-lenses-latte/p981012669`)).toBe("3 lang p#");
    expect(addressShape(`${MATGRK}/en/brands/pampers`)).toBe("/{lang}/brands/*");
    expect(addressShape(`${DEMO}/shop/brands/x`)).toBe("/shop/brands/*");
    expect(addressShape(`${MATGRK}/ar/brands/Pampers-AR`)).toBe("/{lang}/brands/*");
    expect(addressShape(`${MATGRK}/ar/blog/p12`)).toBe("/{lang}/blog/*");
    // A page right under the root or under a language root has no shape: it would stand for every such page.
    expect(addressShape(`${MATGRK}/ar/offers`)).toBeNull();
    expect(addressShape(`${DEMO}/about`)).toBeNull();
    expect(addressShape(`${MATGRK}/`)).toBeNull();
    expect(addressShape("not an address")).toBeNull();
  });
});

describe("isLanguageRoot", () => {
  it("recognises two-letter language roots on the same origin", () => {
    expect(isLanguageRoot(`${MATGRK}/ar`, `${MATGRK}/`)).toBe("ar");
    expect(isLanguageRoot(`${MATGRK}/ar/`, `${MATGRK}/ar`)).toBe("ar");
    expect(isLanguageRoot(`${MATGRK}/en`, `${MATGRK}/ar`)).toBe("en");
    expect(isLanguageRoot(`${MATGRK}/AR?ref=nav#top`, `${MATGRK}/`)).toBe("ar");
  });

  it("rejects non-language paths, deeper paths, other origins and invalid addresses", () => {
    const productUrl = `${MATGRK}/ar/products/sudoheal-plus-cream-225-g`;
    expect(isLanguageRoot(`${MATGRK}/`, `${MATGRK}/`)).toBeNull();
    expect(isLanguageRoot(productUrl, `${MATGRK}/ar`)).toBeNull();
    expect(isLanguageRoot("https://other.example/ar", `${MATGRK}/ar`)).toBeNull();
    expect(isLanguageRoot("http://matgrk.goibrand.com/ar", `${MATGRK}/ar`)).toBeNull();
    expect(isLanguageRoot(`${MATGRK}/p`, `${MATGRK}/`)).toBeNull();
    expect(isLanguageRoot(`${MATGRK}/cart`, `${MATGRK}/`)).toBeNull();
    expect(isLanguageRoot("not-a-url", `${MATGRK}/`)).toBeNull();
  });
});

describe("looksLikeKind", () => {
  it("matches addresses by path segments alone and ignores query and fragment", () => {
    const matgrkProduct = `${MATGRK}/ar/products/sudoheal-plus-cream-225-g?utm_source=x#top`;
    expect(looksLikeKind(`${DEMO}/product/dates-sukkari`, "product", SA_HINTS)).toBe(true);
    expect(looksLikeKind(matgrkProduct, "product", SA_HINTS)).toBe(true);
    expect(looksLikeKind(`${MATGRK}/ar/categories/42`, "category", SA_HINTS)).toBe(true);
    expect(looksLikeKind(`${MATGRK}/ar/search?q=cream`, "search", SA_HINTS)).toBe(true);
    expect(looksLikeKind(`${DEMO}/checkout`, "checkout", SA_HINTS)).toBe(true);
    expect(looksLikeKind(`${DEMO}/cart`, "cart", SA_HINTS)).toBe(true);
    expect(looksLikeKind(`${DEMO}/login`, "sign_in", SA_HINTS)).toBe(true);
  });

  it("does not match partial segment names, other, or kinds with no path hints", () => {
    expect(looksLikeKind(`${DEMO}/productivity`, "product", SA_HINTS)).toBe(false);
    expect(looksLikeKind(`${DEMO}/categories-guide`, "category", SA_HINTS)).toBe(false);
    expect(looksLikeKind(`${DEMO}/about`, "other", SA_HINTS)).toBe(false);
    expect(looksLikeKind(`${DEMO}/`, "home", SA_HINTS)).toBe(false);
    expect(looksLikeKind("not-a-url", "product", SA_HINTS)).toBe(false);
  });

  it("supports multi-segment contiguous path hints", () => {
    const customHints: ExploreHints = {
      pages: {
        product: { paths: ["/shop/item/"], has: [], minPrices: null, words: [], byContent: null },
      },
      elements: new Map(),
      variantParams: [],
      neverFollow: [],
      stopWords: [],
    };
    expect(looksLikeKind(`${DEMO}/ar/shop/item/12`, "product", customHints)).toBe(true);
    expect(looksLikeKind(`${DEMO}/shop/other/item/12`, "product", customHints)).toBe(false);
  });
});

describe("classifyPage", () => {
  it("classifies the demo store addresses and reports matched hints", () => {
    expect(classify()).toEqual({ kind: "home", hints: ["start address"] });

    expect(classify({ address: `${DEMO}/category/coffee`, prices: 3 })).toEqual({
      kind: "category",
      hints: ["path /category/", "2+ prices"],
    });

    expect(
      classify({
        address: `${DEMO}/product/dates-sukkari`,
        found: new Set(["product.add_to_cart"]),
        prices: 1,
      }),
    ).toEqual({
      kind: "product",
      hints: ["path /product/", "has product.add_to_cart"],
    });

    expect(classify({ address: `${DEMO}/search`, found: new Set(["search.input"]) })).toEqual({
      kind: "search",
      hints: ["path /search", "has search.input"],
    });

    expect(classify({ address: `${DEMO}/cart` })).toEqual({ kind: "cart", hints: ["path /cart"] });
    expect(classify({ address: `${DEMO}/checkout` })).toEqual({
      kind: "checkout",
      hints: ["path /checkout"],
    });
    expect(classify({ address: `${DEMO}/login` })).toEqual({
      kind: "sign_in",
      hints: ["path /login"],
    });
  });

  it("classifies the first real store's address patterns with no network", () => {
    const startAddress = `${MATGRK}/ar`;

    expect(classify({ address: `${MATGRK}/ar`, startAddress, language: "ar" })).toEqual({
      kind: "home",
      hints: ["start address", "language root /ar"],
    });

    expect(classify({ address: `${MATGRK}/en`, startAddress, language: "en" })).toEqual({
      kind: "home",
      hints: ["language root /en"],
    });

    expect(
      classify({
        address: `${MATGRK}/ar/products/sudoheal-plus-cream-225-g`,
        startAddress,
        found: new Set(["product.add_to_cart"]),
        prices: 1,
      }),
    ).toEqual({
      kind: "product",
      hints: ["path /products/", "has product.add_to_cart"],
    });

    expect(classify({ address: `${MATGRK}/ar/categories/42`, startAddress, prices: 8 })).toEqual({
      kind: "category",
      hints: ["path /categories/", "2+ prices"],
    });
  });

  it("applies fixed priority order between kinds and lets a password field force sign_in", () => {
    expect(classify({ address: `${DEMO}/checkout`, passwordField: true })).toEqual({
      kind: "sign_in",
      hints: ["password field"],
    });

    expect(classify({ address: `${DEMO}/account/checkout` })).toEqual({
      kind: "sign_in",
      hints: ["path /account"],
    });

    expect(classify({ address: `${DEMO}/cart/checkout` })).toEqual({
      kind: "checkout",
      hints: ["path /checkout"],
    });

    expect(
      classify({
        address: `${DEMO}/cart/product/coffee`,
        found: new Set(["product.add_to_cart"]),
      }),
    ).toEqual({
      kind: "cart",
      hints: ["path /cart"],
    });

    expect(
      classify({
        address: `${DEMO}/category/coffee/product/arabica`,
        found: new Set(["product.add_to_cart"]),
        prices: 4,
      }),
    ).toEqual({
      kind: "product",
      hints: ["path /product/", "has product.add_to_cart"],
    });

    expect(
      classify({
        address: `${DEMO}/search/category/coffee`,
        found: new Set(["search.input"]),
        prices: 3,
      }),
    ).toEqual({
      kind: "category",
      hints: ["path /category/", "2+ prices"],
    });

    expect(
      classify({
        address: `${DEMO}/search`,
        startAddress: `${DEMO}/search`,
        found: new Set(["search.input"]),
      }),
    ).toEqual({
      kind: "search",
      hints: ["path /search", "has search.input"],
    });
  });

  it("falls back to other when hints do not all hold or a kind has no active hints", () => {
    expect(classify({ address: `${DEMO}/about` })).toEqual({ kind: "other", hints: [] });
    expect(classify({ address: `${DEMO}/product/out-of-stock` })).toEqual({
      kind: "other",
      hints: [],
    });
    expect(classify({ address: `${DEMO}/category/empty`, prices: 1 })).toEqual({
      kind: "other",
      hints: [],
    });
    expect(
      classify({
        address: `${DEMO}/productivity`,
        found: new Set(["product.add_to_cart"]),
      }),
    ).toEqual({
      kind: "other",
      hints: [],
    });

    // A kind with only words (no paths, no has, no min_prices) never holds in pass 1.
    const wordsOnlyHints: ExploreHints = {
      pages: {
        product: {
          paths: [],
          has: [],
          minPrices: null,
          words: ["Add to cart"],
          byContent: null,
        },
      },
      elements: new Map(),
      variantParams: [],
      neverFollow: [],
      stopWords: [],
    };
    expect(classify({ address: `${DEMO}/anything` }, wordsOnlyHints)).toEqual({
      kind: "other",
      hints: [],
    });
  });

  it("reads a product and a category by their content when the address matches no path of the pack (W1)", () => {
    // The store of walk W1 names its pages /ar/<name>/p<digits> and /ar/<name>/c<digits>, which no path of the pack matches.
    const startAddress = `${MATGRK}/`;
    const product = `${MATGRK}/ar/lens-me-contact-lenses-drama/p842274539`;
    const category = `${MATGRK}/ar/beauty-beauty-skin-care-ar/c20256172`;

    // Measured on the store: a product page declares Product (JSON-LD and og:type) and holds 21 add-to-cart buttons
    // and 42 prices, its related products among them.
    expect(
      classify({
        address: product,
        startAddress,
        found: new Set(["product.add_to_cart"]),
        prices: 42,
        declares: new Set(["product", "breadcrumblist"]),
      }),
    ).toEqual({
      kind: "product",
      hints: ["by content", "declares product", "has product.add_to_cart"],
    });

    // A category page declares only its breadcrumbs, and holds add-to-cart buttons and prices too: a category, not a
    // product, because it does not declare itself a product.
    expect(
      classify({
        address: category,
        startAddress,
        found: new Set(["product.add_to_cart"]),
        prices: 49,
        declares: new Set(["breadcrumblist"]),
      }),
    ).toEqual({ kind: "category", hints: ["by content", "2+ prices"] });

    // A page that declares a product but shows no add-to-cart button is neither a product nor, though its related
    // products list prices, a category (the store's English product page, W1).
    expect(
      classify({ address: product, startAddress, prices: 12, declares: new Set(["product"]) }),
    ).toEqual({ kind: "other", hints: [] });
  });

  it("tries content only after every kind's own hints, so an address match and the home page still come first", () => {
    // The home page lists hundreds of prices and add-to-cart buttons, and stays home.
    expect(
      classify({
        address: `${MATGRK}/ar`,
        startAddress: `${MATGRK}/`,
        found: new Set(["product.add_to_cart", "search.input"]),
        prices: 203,
      }),
    ).toEqual({ kind: "home", hints: ["language root /ar"] });

    // An address the pack knows is matched by its path, not by content.
    expect(
      classify({
        address: `${DEMO}/product/coffee`,
        found: new Set(["product.add_to_cart"]),
        prices: 3,
        declares: new Set(["product"]),
      }),
    ).toEqual({ kind: "product", hints: ["path /product/", "has product.add_to_cart"] });

    // Search, cart, checkout and sign-in have no content hints: a search box on an unknown address is not a search page.
    expect(
      classify({ address: `${MATGRK}/ar/blog`, found: new Set(["search.input"]), prices: 0 }),
    ).toEqual({ kind: "other", hints: [] });
  });
});
