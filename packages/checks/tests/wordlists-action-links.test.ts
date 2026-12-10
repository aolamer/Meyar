import { describe, expect, it } from "vitest";
import { ACTION_LINK_WORDS, isActionLink, normalizeLabel } from "../src/safety/wordlists.js";

interface LinkParts {
  pathSegments: string[];
  paramNames: string[];
  name: string;
}

function fromHref(href: string, name = ""): LinkParts {
  const url = new URL(href, "https://store.example");
  const pathSegments = url.pathname
    .split("/")
    .filter((segment) => segment !== "")
    .map((segment) => decodeURIComponent(segment));
  const paramNames = [...url.searchParams.keys()];
  return { pathSegments, paramNames, name };
}

describe("ACTION_LINK_WORDS", () => {
  it("stores every entry folded with normalizeLabel and cannot be mutated", () => {
    expect(ACTION_LINK_WORDS.length).toBeGreaterThan(0);
    for (const word of ACTION_LINK_WORDS) {
      expect(word).toBe(normalizeLabel(word));
    }
    expect(Object.isFrozen(ACTION_LINK_WORDS)).toBe(true);
  });

  it("includes the required English and Arabic action words", () => {
    for (const expected of [
      "add to cart",
      "add-to-cart",
      "add_to_cart",
      "addtocart",
      "cart/add",
      "buy",
      "order",
      "checkout",
      "pay",
      "payment",
      "remove",
      "delete",
      "logout",
      "log out",
      "log-out",
      "signout",
      "sign out",
      "sign-out",
      "subscribe",
      "unsubscribe",
      "wishlist",
      "compare",
      "account",
      "login",
      "log in",
      "sign in",
      "signin",
      "sign-in",
      "register",
      "orders",
      "basket",
      "cart",
      "تسجيل الخروج",
      "خروج",
      "حذف",
      "إزالة",
      "اشتراك",
      "المفضلة",
      "السلة",
      "الدفع",
      "إتمام الشراء",
      "تسجيل الدخول",
      "حسابي",
      "طلباتي",
    ]) {
      expect(ACTION_LINK_WORDS, expected).toContain(normalizeLabel(expected));
    }
  });
});

describe("isActionLink", () => {
  it("refuses action paths and parameters", () => {
    for (const href of [
      "/?add-to-cart=12",
      "/?add_to_cart=12",
      "/?addtocart=12",
      "/cart",
      "/cart/add?product=x",
      "/logout",
      "/log-out",
      "/sign-out",
      "/sign-in",
      "/account/delete",
      "/newsletter/subscribe",
      "/newsletter/unsubscribe",
      "/checkout",
      "/wishlist",
      "/compare",
      "/orders",
      "/basket",
      "/register",
      "/ar/السلة",
      "/ar/تسجيل-الخروج",
    ]) {
      expect(isActionLink(fromHref(href), []), href).toBe(true);
    }
  });

  it("refuses links whose name carries action, add-to-cart or refused wording", () => {
    for (const name of [
      "تسجيل الخروج",
      "أضف إلى السلة",
      "أضف للعربة",
      "إتمام الشراء",
      "المفضلة",
      "حسابي",
      "طلباتي",
      "حذف من السلة",
      "إزالة",
      "اشتراك في النشرة",
      "تسجيل الدخول",
      "Add to bag",
      "Log out",
      "Place Order",
      "ادفع الآن",
      "Apple Pay",
      "Tabby",
    ]) {
      expect(isActionLink(fromHref("/ar/products/coffee", name), []), name).toBe(true);
    }
  });

  it("allows product and category links without whole-token action matches", () => {
    for (const href of [
      "/ar/products/sudoheal-plus-cream-225-g",
      "/products/cartier-watch",
      "/category/coffee",
      "/search?q=coffee",
      "/ar/pages/returns-policy",
    ]) {
      expect(isActionLink(fromHref(href, "ساعة كارتير"), []), href).toBe(false);
    }
    expect(isActionLink(fromHref("/products/cartier-watch", "Cartier Watch"), [])).toBe(false);
  });

  it("lets a pack add action words without removing any engine word", () => {
    const customHref = fromHref("/vip-join/offer", "عرض خاص");
    expect(isActionLink(customHref, [])).toBe(false);
    expect(isActionLink(customHref, ["vip-join"])).toBe(true);
    expect(isActionLink(fromHref("/products/coffee", "حجز سريع"), ["حجز"])).toBe(true);

    // Pack words can only add; empty or negated pack lists never remove engine words.
    expect(isActionLink(fromHref("/logout"), [])).toBe(true);
    expect(isActionLink(fromHref("/logout"), ["!logout", "-logout"])).toBe(true);
    expect(isActionLink(fromHref("/?add-to-cart=12"), ["custom"])).toBe(true);
    expect(isActionLink(fromHref("/cart/add?product=x"), ["!cart", "!cart/add"])).toBe(true);
  });
});
