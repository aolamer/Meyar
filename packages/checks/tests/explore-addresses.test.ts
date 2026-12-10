import { describe, expect, it } from "vitest";
import {
  type FollowContext,
  type FollowSkipReason,
  followDecision,
  normalise,
  variantKey,
} from "../src/explore/addresses.js";
import { createSiteScope } from "../src/safety/scope.js";

const DEFAULT_VARIANT_PARAMS = [
  "sort",
  "order",
  "orderby",
  "page",
  "p",
  "filter",
  "price_min",
  "price_max",
  "in_stock",
  "on_sale",
];

function makeCtx(overrides: Partial<FollowContext> = {}): FollowContext {
  return {
    scope: createSiteScope("https://store.example"),
    variantParams: DEFAULT_VARIANT_PARAMS,
    never: [],
    packActionWords: [],
    seenVariantKeys: new Set<string>(),
    robotsAllows: () => true,
    ...overrides,
  };
}

function refused(reason: FollowSkipReason): { follow: false; reason: FollowSkipReason } {
  return { follow: false, reason };
}

describe("normalise", () => {
  it("drops fragments and tracking parameters, lower-cases host and sorts remaining params", () => {
    const raw =
      "https://STORE.Example/p?utm_source=ig&z=2&fbclid=a&a=1&gclid=9&msclkid=8&ref=h#top";
    expect(normalise(raw)).toBe("https://store.example/p?a=1&z=2");
    expect(normalise("https://store.example/p?UTM_CAMPAIGN=fall&b=1")).toBe(
      "https://store.example/p?b=1",
    );
  });

  it("drops empty query strings when only tracking parameters were present", () => {
    expect(normalise("https://store.example/category/coffee?utm_medium=email&ref=nav#top")).toBe(
      "https://store.example/category/coffee",
    );
  });

  it("produces identical output regardless of parameter order", () => {
    const first = normalise("https://STORE.example/search?b=2&a=1&a=0&utm_id=1#x");
    const second = normalise("https://store.example/search?a=0&b=2&a=1&fbclid=9#y");
    expect(first).toBe("https://store.example/search?a=0&a=1&b=2");
    expect(first).toBe(second);
  });
});

describe("variantKey", () => {
  it("removes variant parameters case-insensitively while keeping meaningful parameters", () => {
    const category = variantKey(
      "https://STORE.example/category/coffee?Page=2&sort=price&utm_source=x#list",
      DEFAULT_VARIANT_PARAMS,
    );
    expect(category).toBe("https://store.example/category/coffee");

    const coffeeSearch = variantKey(
      "https://store.example/search?q=coffee&page=3&filter=dark",
      DEFAULT_VARIANT_PARAMS,
    );
    expect(coffeeSearch).toBe("https://store.example/search?q=coffee");

    const teaSearch = variantKey(
      "https://store.example/search?q=tea&page=3",
      DEFAULT_VARIANT_PARAMS,
    );
    expect(teaSearch).toBe("https://store.example/search?q=tea");
  });
});

describe("followDecision", () => {
  it("follows clean in-scope store pages", () => {
    const ctx = makeCtx();
    for (const url of [
      "https://store.example/",
      "https://store.example/category/coffee",
      "https://store.example/products/cartier-watch",
      "https://store.example/ar/products/sudoheal-plus-cream-225-g",
      "https://store.example/pages/about.html",
    ]) {
      expect(followDecision(url, ctx), url).toEqual({ follow: true });
    }
  });

  it("refuses off-site, non-http and malformed addresses as off_site", () => {
    const ctx = makeCtx();
    for (const url of [
      "https://other.example/products/coffee",
      "mailto:help@store.example",
      "javascript:void(0)",
      "not a url",
    ]) {
      expect(followDecision(url, ctx), url).toEqual(refused("off_site"));
    }
  });

  it("refuses download extensions as file", () => {
    const ctx = makeCtx();
    for (const url of [
      "https://store.example/files/brochure.pdf",
      "https://store.example/files/archive.tar.gz",
      "https://store.example/images/hero.WEBP?w=800",
      "https://store.example/images/logo.SVG",
      "https://store.example/media/clip.mp4",
      "https://store.example/export/prices.xlsx",
      "https://store.example/app/store.apk",
      "https://store.example/app/installer.exe",
    ]) {
      expect(followDecision(url, ctx), url).toEqual(refused("file"));
    }
  });

  it("refuses action links by path, parameter, pack word or link name as action", () => {
    const ctx = makeCtx({ packActionWords: ["vip-join"] });
    expect(followDecision("https://store.example/?add-to-cart=12", ctx)).toEqual(refused("action"));
    expect(followDecision("https://store.example/cart/add?product=x", ctx)).toEqual(
      refused("action"),
    );
    expect(followDecision("https://store.example/logout", ctx)).toEqual(refused("action"));
    expect(followDecision("https://store.example/vip-join/offer", ctx)).toEqual(refused("action"));
    const named = followDecision("https://store.example/ar/products/coffee", ctx, "تسجيل الخروج");
    expect(named).toEqual(refused("action"));
  });

  it("never opens the cart, checkout, payment, account, order or sign-in pages while looking around (FR-008)", () => {
    const ctx = makeCtx();
    for (const page of [
      "https://store.example/cart",
      "https://store.example/checkout",
      "https://store.example/payment",
      "https://store.example/account",
      "https://store.example/orders",
      "https://store.example/login",
      "https://store.example/signin",
    ]) {
      expect(followDecision(page, ctx), page).toEqual(refused("action"));
    }
    // The link's own name counts too: a neutral address named as the account or the orders is not opened.
    expect(followDecision("https://store.example/u/7", ctx, "حسابي")).toEqual(refused("action"));
    expect(followDecision("https://store.example/u/7/list", ctx, "طلباتي")).toEqual(
      refused("action"),
    );
  });

  it("refuses path prefixes on the never list as never", () => {
    const ctx = makeCtx({ never: ["/blog", "/promo/"] });
    expect(followDecision("https://store.example/blog", ctx)).toEqual(refused("never"));
    expect(followDecision("https://store.example/blog/post-1", ctx)).toEqual(refused("never"));
    expect(followDecision("https://store.example/promo/spring", ctx)).toEqual(refused("never"));
    expect(followDecision("https://store.example/blogger", ctx)).toEqual({ follow: true });
  });

  it("refuses already-seen variant keys as variant", () => {
    const seen = new Set([
      variantKey("https://store.example/category/coffee", DEFAULT_VARIANT_PARAMS),
    ]);
    const ctx = makeCtx({ seenVariantKeys: seen });
    expect(followDecision("https://store.example/category/coffee?page=2", ctx)).toEqual(
      refused("variant"),
    );
    expect(followDecision("https://store.example/category/coffee?filter=dark", ctx)).toEqual(
      refused("variant"),
    );
    expect(followDecision("https://store.example/category/tea?page=2", ctx)).toEqual({
      follow: true,
    });
  });

  it("refuses links disallowed by robotsAllows as robots", () => {
    const checkedPaths: string[] = [];
    const ctx = makeCtx({
      robotsAllows: (path) => {
        checkedPaths.push(path);
        return !path.startsWith("/private");
      },
    });
    expect(followDecision("https://store.example/private/?utm_source=x#top", ctx)).toEqual(
      refused("robots"),
    );
    expect(checkedPaths).toEqual(["/private/"]);
  });

  it("checks reasons in order: off_site, file, action, never, variant, robots", () => {
    const seen = new Set([
      variantKey("https://store.example/category/coffee", DEFAULT_VARIANT_PARAMS),
      variantKey("https://store.example/account/delete", DEFAULT_VARIANT_PARAMS),
      variantKey("https://store.example/cart/receipt.pdf", DEFAULT_VARIANT_PARAMS),
    ]);
    const allBlock = makeCtx({
      never: ["/account", "/cart", "/category"],
      seenVariantKeys: seen,
      robotsAllows: () => false,
    });
    const noNever = makeCtx({
      seenVariantKeys: seen,
      robotsAllows: () => false,
    });

    const orderedCases: [string, FollowContext, FollowSkipReason][] = [
      ["https://other.example/cart/receipt.pdf", allBlock, "off_site"],
      ["https://store.example/cart/receipt.pdf", allBlock, "file"],
      ["https://store.example/account/delete", allBlock, "action"],
      ["https://store.example/category/coffee?page=2", allBlock, "never"],
      ["https://store.example/category/coffee?page=2", noNever, "variant"],
      ["https://store.example/private/", noNever, "robots"],
    ];

    for (const [url, ctx, expected] of orderedCases) {
      expect(followDecision(url, ctx), `${url} -> ${expected}`).toEqual(refused(expected));
    }
  });

  it("gives stable output for the same input without mutating context", () => {
    const seen = new Set([
      variantKey("https://store.example/category/coffee", DEFAULT_VARIANT_PARAMS),
    ]);
    const ctx = makeCtx({
      never: ["/private-admin"],
      seenVariantKeys: seen,
      robotsAllows: (path) => !path.startsWith("/hidden"),
    });
    const urls = [
      "https://store.example/products/coffee?b=2&a=1&utm_source=x#top",
      "https://store.example/category/coffee?page=2",
      "https://store.example/hidden/page",
      "https://other.example/page",
    ];
    const firstPass = urls.map((url) => followDecision(url, ctx));
    const secondPass = urls.map((url) => followDecision(url, ctx));
    expect(firstPass).toEqual(secondPass);
    expect(seen.size).toBe(1);
  });
});
