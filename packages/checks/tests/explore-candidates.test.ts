import { describe, expect, it } from "vitest";
import { candidatesFor } from "../src/explore/candidates.js";
import type { OutlineItem } from "../src/map/inspect.js";
import type { ElementDefinition } from "../src/pack/schema.js";

/** An outline item: a button unless the test says otherwise; the fields the test does not read take defaults. */
function item(text: string, partial: Partial<OutlineItem> = {}): OutlineItem {
  return { tag: "button", role: "button", text, label: "", css: "button", matches: 1, ...partial };
}

const CART_BUTTON: ElementDefinition = {
  type: "action",
  roles: ["button", "link"],
  label_any: ["أضف إلى السلة", "add to cart"],
  label_none: ["المفضلة", "wishlist"],
};

const SORT_ASC: ElementDefinition = { type: "action", roles: ["link", "button"] };
const SORT_ASC_WORDS = { words: ["من الأقل", "الأقل سعرا", "low to high", "lowest"] };

// The consent words of research 9a, as the pack's consent.accept element carries them.
const CONSENT_ACCEPT: ElementDefinition = {
  type: "action",
  roles: ["button", "link"],
  label_any: [
    "قبول",
    "قبول الكل",
    "موافق",
    "أوافق",
    "السماح بالكل",
    "Accept",
    "Accept all",
    "Allow all",
    "Agree",
    "I agree",
    "OK",
  ],
  label_none: [
    "رفض",
    "رفض الكل",
    "إعدادات",
    "تخصيص",
    "إدارة",
    "Reject",
    "Decline",
    "Settings",
    "Manage",
    "Customize",
  ],
};

const CHECKOUT_TOTAL: ElementDefinition = {
  type: "money",
  label_any: ["الإجمالي", "total"],
  label_none: ["ضريبة", "VAT", "tax", "subtotal"],
};

const CHECKOUT_VAT: ElementDefinition = {
  type: "money",
  label_any: ["ضريبة", "VAT", "tax"],
  label_none: ["الشحن", "shipping", "delivery", "الرقم الضريبي", "tax number"],
};

const PRICES: ElementDefinition = { type: "money", many: true, label_none: ["الشحن", "shipping"] };

const COUNT: ElementDefinition = { type: "count" };

const PAYMENTS_MADA: ElementDefinition = { type: "text", label_any: ["مدى", "mada"] };

const SEARCH_INPUT: ElementDefinition = { type: "field", label_any: ["بحث", "search"] };

const MOBILE: ElementDefinition = { type: "field", label_any: ["جوال", "mobile"] };

describe("candidates for an action", () => {
  it("gives role and name for a button whose text matches the words", () => {
    const outline = [item("أضف إلى السلة", { css: "#add" }), item("Menu", { css: "#menu" })];
    expect(candidatesFor("product.add_to_cart", outline, CART_BUTTON, undefined)).toEqual([
      {
        find: { role: "button", name: "أضف إلى السلة" },
        order: "role",
        text: "أضف إلى السلة",
        index: 0,
        lookAlike: false,
      },
    ]);
  });

  it("adds the item's css when its name appears twice and its css matches one element", () => {
    const outline = [
      item("أضف إلى السلة", { css: "#first", matches: 1 }),
      item("أضف إلى السلة", { css: "main button", matches: 2 }),
    ];
    const drafts = candidatesFor("product.add_to_cart", outline, CART_BUTTON, undefined);
    expect(drafts).toEqual([
      {
        find: { role: "button", name: "أضف إلى السلة" },
        order: "role",
        text: "أضف إلى السلة",
        index: 0,
        lookAlike: false,
      },
      { find: { css: "#first" }, order: "css", text: "أضف إلى السلة", index: 0, lookAlike: false },
    ]);
  });

  it.each(["السلة (0)", "Cart 2", "سلة (٣)", "(1) Cart", "Cart (99+)"])(
    "finds %s by its place, because the count in its name changes",
    (name) => {
      const cart: ElementDefinition = { type: "action", label_any: ["سلة", "cart"] };
      const css = "header a[href='/cart']";
      const unique = item(name, { tag: "a", role: "link", css, matches: 1 });
      const drafts = candidatesFor("cart.open", [unique], cart, undefined);
      expect(drafts.map((draft) => draft.find)).toEqual([{ css }]);
      const several = item(name, { tag: "a", role: "link", css, matches: 2 });
      const kept = candidatesFor("cart.open", [several], cart, undefined);
      expect(kept.map((draft) => draft.find)).toEqual([{ role: "link", name }]);
      const placed = candidatesFor("cart.open", [{ ...several, place: css }], cart, undefined);
      expect(placed.map((draft) => draft.find)).toEqual([{ css }]);
    },
  );

  it("reads button and link when roles is absent, and skips items of other roles", () => {
    const link = { tag: "a", role: "link", css: "main a.checkout" };
    const outline = [item("Checkout", link), item("Checkout", { tag: "span", role: "generic" })];
    const definition: ElementDefinition = { type: "action", label_any: ["checkout"] };
    const drafts = candidatesFor("cart.checkout", outline, definition, undefined);
    expect(drafts.map((draft) => draft.find)).toEqual([{ role: "link", name: "Checkout" }]);
  });

  it("keeps a sort control only when its text is a sort control and has a direction word", () => {
    const outline = [
      item("السعر: من الأعلى إلى الأقل", { tag: "a", role: "link" }),
      item("السعر: من الأقل إلى الأعلى", { tag: "a", role: "link" }),
    ];
    const drafts = candidatesFor("catalogue.sort_price_asc", outline, SORT_ASC, SORT_ASC_WORDS);
    expect(drafts).toEqual([
      {
        find: { role: "link", name: "السعر: من الأقل إلى الأعلى" },
        order: "role",
        text: "السعر: من الأقل إلى الأعلى",
        index: 1,
        lookAlike: false,
      },
    ]);
  });
});

describe("candidates for the consent banner", () => {
  it("proposes only the accept button, never the reject or settings button beside it", () => {
    const outline = [
      item("يستخدم هذا المتجر ملفات تعريف الارتباط.", {
        tag: "p",
        role: "generic",
        css: ".cookie-banner p",
      }),
      item("موافق", { css: "#consent-accept" }),
      item("رفض الكل", { css: "#consent-reject" }),
      item("إدارة التفضيلات", { css: "#consent-settings" }),
    ];
    expect(candidatesFor("consent.accept", outline, CONSENT_ACCEPT, undefined)).toEqual([
      {
        find: { role: "button", name: "موافق" },
        order: "role",
        text: "موافق",
        index: 1,
        lookAlike: false,
      },
    ]);
  });

  it("gives no candidate on a page with no banner", () => {
    const outline = [
      item("الرئيسية", { tag: "a", role: "link", css: "nav a.brand" }),
      item("أضف إلى السلة", { css: "#add" }),
    ];
    expect(candidatesFor("consent.accept", outline, CONSENT_ACCEPT, undefined)).toEqual([]);
  });
});

describe("candidates for money", () => {
  it("gives role and after for a label that matches the words, beside a value that reads as money", () => {
    const outline = [
      item("الإجمالي", { tag: "dt", role: "term" }),
      item("150.00 SAR", {
        tag: "dd",
        role: "definition",
        label: "الإجمالي",
        css: ".summary-row.total dd",
      }),
    ];
    expect(candidatesFor("checkout.total", outline, CHECKOUT_TOTAL, undefined)).toEqual([
      {
        find: { role: "definition", after: "الإجمالي" },
        order: "after",
        text: "150.00 SAR",
        index: 1,
        lookAlike: false,
      },
    ]);
  });

  it("gives css and after when the value has no role", () => {
    const outline = [
      item("150.00 SAR", {
        tag: "span",
        role: "generic",
        label: "الإجمالي",
        css: "div.total span",
      }),
    ];
    expect(candidatesFor("checkout.total", outline, CHECKOUT_TOTAL, undefined)).toEqual([
      {
        find: { css: "div.total span", after: "الإجمالي" },
        order: "after",
        text: "150.00 SAR",
        index: 0,
        lookAlike: false,
      },
    ]);
  });

  it("keeps the shipping-tax row as a look-alike and the real VAT row as not one", () => {
    const outline = [
      item("15.00 SAR", {
        tag: "dd",
        role: "definition",
        label: "ضريبة الشحن",
        css: ".summary-row.shipping dd",
      }),
      item("15.00 SAR", {
        tag: "dd",
        role: "definition",
        label: "ضريبة القيمة المضافة",
        css: ".summary-row.vat dd",
      }),
    ];
    const drafts = candidatesFor("checkout.vat", outline, CHECKOUT_VAT, undefined);
    expect(drafts.map((draft) => [draft.index, draft.lookAlike])).toEqual([
      [0, true],
      [1, false],
    ]);
  });

  it("marks the VAT registration line as a look-alike when the hint words reach it", () => {
    // The pack's own words for checkout.vat do not reach this line; the hint word stands in for them,
    // so the test checks the look-alike mark and nothing else.
    const outline = [
      item("300123456", {
        tag: "dd",
        role: "definition",
        label: "الرقم الضريبي",
        css: ".summary-row.tax-number dd",
      }),
    ];
    const drafts = candidatesFor("checkout.vat", outline, CHECKOUT_VAT, {
      words: ["الرقم الضريبي"],
    });
    expect(drafts).toHaveLength(1);
    expect(drafts[0]?.lookAlike).toBe(true);
  });

  it("gives one css for the repeated values, and does not give one for a value matched once", () => {
    const outline = [
      item("50.00 SAR", { tag: "span", role: "generic", css: ".product-grid .price", matches: 2 }),
      item("75.00 SAR", { tag: "span", role: "generic", css: ".product-grid .price", matches: 2 }),
      item("Free shipping", { tag: "span", role: "generic", css: ".shipping-note", matches: 2 }),
      item("20.00 SAR", { tag: "span", role: "generic", css: ".one-off", matches: 1 }),
    ];
    expect(candidatesFor("catalogue.prices", outline, PRICES, undefined)).toEqual([
      {
        find: { css: ".product-grid .price" },
        order: "css",
        text: "50.00 SAR",
        index: 0,
        lookAlike: false,
      },
    ]);
  });

  it("marks a repeated css as a look-alike when one of its lines has a look-alike label", () => {
    const outline = [
      item("20.00 SAR", {
        tag: "dd",
        role: "definition",
        label: "الشحن",
        css: ".line dd",
        matches: 2,
      }),
      item("30.00 SAR", {
        tag: "dd",
        role: "definition",
        label: "المنتج",
        css: ".line dd",
        matches: 2,
      }),
    ];
    expect(candidatesFor("checkout.items", outline, PRICES, undefined)).toEqual([
      { find: { css: ".line dd" }, order: "css", text: "20.00 SAR", index: 0, lookAlike: true },
    ]);
  });
});

describe("candidates for a count", () => {
  it("gives the css of repeated cards, and leaves out other repeated items when cards exist", () => {
    const outline = [
      item("Dates Sukkari 500g", {
        tag: "article",
        role: "generic",
        css: "article.product-card",
        matches: 12,
      }),
      item("Dates Medjool", {
        tag: "article",
        role: "generic",
        css: "article.product-card",
        matches: 12,
      }),
      item("Home", { tag: "a", role: "link", css: "nav a", matches: 3 }),
    ];
    expect(candidatesFor("search.results", outline, COUNT, undefined)).toEqual([
      {
        find: { css: "article.product-card" },
        order: "css",
        text: "Dates Sukkari 500g",
        index: 0,
        lookAlike: false,
      },
    ]);
  });

  it("falls back to repeated items with text when no card looks like one", () => {
    const outline = [
      item("A", { tag: "div", role: "generic", css: "div.tile", matches: 4 }),
      item("", { tag: "div", role: "generic", css: "div.empty", matches: 4 }),
    ];
    expect(candidatesFor("search.results", outline, COUNT, undefined)).toEqual([
      { find: { css: "div.tile" }, order: "css", text: "A", index: 0, lookAlike: false },
    ]);
  });
});

describe("candidates for text", () => {
  it("adds the matched word to the css when the selector matches several items", () => {
    const outline = [
      item("مدى", { tag: "li", role: "listitem", css: ".accepted-payments li", matches: 3 }),
      item("Visa", { tag: "li", role: "listitem", css: ".accepted-payments li", matches: 3 }),
      item("Mada logo", { tag: "span", role: "generic", css: "#mada", matches: 1 }),
    ];
    expect(candidatesFor("payments.mada", outline, PAYMENTS_MADA, undefined)).toEqual([
      {
        find: { css: '.accepted-payments li:has-text("مدى")' },
        order: "css",
        text: "مدى",
        index: 0,
        lookAlike: false,
      },
      { find: { css: "#mada" }, order: "css", text: "Mada logo", index: 2, lookAlike: false },
    ]);
  });

  it("never takes a form field for text, though its name holds the words once folded (W1)", () => {
    // «المدينة» folds to hold «مدي», as «مدى» does: the city field is not the accepted payment.
    const outline = [
      item("المدينة", { tag: "input", role: "textbox", css: "input[name='city']" }),
      item("مدى", { tag: "li", role: "listitem", css: ".accepted-payments li", matches: 1 }),
    ];
    expect(
      candidatesFor("payments.mada", outline, PAYMENTS_MADA, undefined).map((draft) => draft.find),
    ).toEqual([{ css: ".accepted-payments li" }]);
  });
});

describe("candidates for a field", () => {
  it("gives role and name for a search box whose text matches the words", () => {
    const outline = [
      item("بحث في المتجر", { tag: "input", role: "searchbox", css: "main input[type=search]" }),
    ];
    expect(candidatesFor("search.input", outline, SEARCH_INPUT, undefined)).toEqual([
      {
        find: { role: "searchbox", name: "بحث في المتجر" },
        order: "role",
        text: "بحث في المتجر",
        index: 0,
        lookAlike: false,
      },
    ]);
  });

  it("gives the input's css when the css names it, and the label as the name when only the label matches", () => {
    const outline = [
      item("", { tag: "input", role: "textbox", label: "جوال", css: "input[name='mobile']" }),
      item("", { tag: "input", role: "textbox", label: "البحث", css: "main input" }),
    ];
    expect(candidatesFor("checkout.mobile", outline, MOBILE, undefined)).toEqual([
      {
        find: { css: "input[name='mobile']" },
        order: "css",
        text: "",
        index: 0,
        lookAlike: false,
      },
    ]);
    expect(candidatesFor("search.input", outline, SEARCH_INPUT, undefined)).toEqual([
      {
        find: { role: "textbox", name: "البحث" },
        order: "role",
        text: "",
        index: 1,
        lookAlike: false,
      },
    ]);
  });
});

describe("candidates for a layout and a link", () => {
  it("gives html for the layout whatever the outline holds", () => {
    const layout: ElementDefinition = { type: "layout" };
    const expected = [
      { find: { css: "html" }, order: "css", text: "", index: 0, lookAlike: false },
    ];
    expect(candidatesFor("layout.page", [], layout, undefined)).toEqual(expected);
    expect(candidatesFor("layout.page", [item("x")], layout, undefined)).toEqual(expected);
  });

  it("gives no candidate for a link, which is read from the served page", () => {
    const link: ElementDefinition = { type: "link", label_any: ["returns"] };
    const outline = [item("Returns", { tag: "a", role: "link", css: "a[href='/returns']" })];
    expect(candidatesFor("trust.returns", outline, link, undefined)).toEqual([]);
  });
});

describe("label_none and the order of the candidates", () => {
  it("does not reach a wishlist button by the pack's words, and marks it when the hint words do", () => {
    const outline = [
      item("أضف إلى السلة", { css: "#cart" }),
      item("أضف إلى المفضلة", { css: "#wish" }),
    ];
    expect(
      candidatesFor("product.add_to_cart", outline, CART_BUTTON, undefined).map((d) => d.text),
    ).toEqual(["أضف إلى السلة"]);
    const withHint = candidatesFor("product.add_to_cart", outline, CART_BUTTON, {
      words: ["أضف إلى"],
    });
    expect(withHint.map((d) => [d.text, d.lookAlike])).toEqual([
      ["أضف إلى السلة", false],
      ["أضف إلى المفضلة", true],
    ]);
  });

  it("orders role before css, and page order within each order", () => {
    const outline = [
      item("أضف إلى السلة", { css: "#first", matches: 1 }),
      item("أضف إلى السلة", { css: "main button", matches: 2 }),
      item("أضف إلى السلة", { tag: "a", role: "link", css: "main a.add", matches: 1 }),
    ];
    const drafts = candidatesFor("product.add_to_cart", outline, CART_BUTTON, undefined);
    expect(drafts.map((draft) => [draft.order, draft.index, draft.find])).toEqual([
      ["role", 0, { role: "button", name: "أضف إلى السلة" }],
      ["role", 2, { role: "link", name: "أضف إلى السلة" }],
      ["css", 0, { css: "#first" }],
    ]);
  });
});

describe("the limit", () => {
  it("gives at most ten drafts for one element, the first ten in page order", () => {
    const definition: ElementDefinition = { type: "text", label_any: ["منتج"] };
    const outline = Array.from({ length: 12 }, (_, n) =>
      item(`منتج ${n + 1}`, { tag: "span", role: "generic", css: `#p${n + 1}` }),
    );
    const drafts = candidatesFor("catalogue.products", outline, definition, undefined);
    expect(drafts).toHaveLength(10);
    expect(drafts.map((draft) => draft.index)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  });
});
