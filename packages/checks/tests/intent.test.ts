import { describe, expect, it } from "vitest";
import type { ElementFacts } from "../src/safety/gate.js";
import { intentAllows } from "../src/safety/intent.js";

function facts(overrides: Partial<ElementFacts>): ElementFacts {
  return {
    role: "button",
    name: "",
    visibleText: "",
    value: "",
    tag: "button",
    inputType: null,
    submits: true,
    formMethod: "post",
    formAction: null,
    formFields: [],
    fieldKind: null,
    linkTarget: null,
    ...overrides,
  };
}

describe("what a verb is allowed to click", () => {
  it("add to cart takes add-to-cart wording in Arabic and English", () => {
    for (const label of ["أضف إلى السلة", "إضافة للسلة", "Add to cart", "ADD TO BAG"]) {
      expect(intentAllows("add_to_cart", facts({ name: label, visibleText: label })), label).toBe(
        true,
      );
    }
  });

  it("add to cart refuses buying wording, express wallets and plain continue", () => {
    for (const label of [
      "اطلب الآن",
      "اشتر الآن",
      "Buy now",
      "Apple Pay",
      "متابعة",
      "Place order",
      "Add to cart and buy now",
    ]) {
      expect(intentAllows("add_to_cart", facts({ name: label, visibleText: label })), label).toBe(
        false,
      );
    }
  });

  it("go to checkout takes proceed-to-checkout wording on a link or a button", () => {
    for (const label of ["إتمام الشراء", "Checkout", "Proceed to checkout"]) {
      expect(
        intentAllows(
          "go_to_checkout",
          facts({
            role: "link",
            name: label,
            linkTarget: "https://shop.test/checkout",
            submits: false,
          }),
        ),
        label,
      ).toBe(true);
      expect(
        intentAllows(
          "go_to_checkout",
          facts({ name: label, formAction: "https://shop.test/cart" }),
        ),
        label,
      ).toBe(true);
    }
  });

  it("go to checkout refuses a bare continue, a wallet and anything that pays", () => {
    for (const label of [
      "متابعة",
      "Continue",
      "Apple Pay",
      "تأكيد الطلب",
      "Pay now",
      "الدفع عند الاستلام",
    ]) {
      expect(
        intentAllows("go_to_checkout", facts({ name: label, visibleText: label })),
        label,
      ).toBe(false);
    }
  });

  it("refuses a right-looking label that goes to an address about ordering", () => {
    for (const target of [
      "https://shop.test/instant-order",
      "https://shop.test/orders",
      "https://shop.test/place_order",
      "https://shop.test/buy/now",
      "https://shop.test/express",
    ]) {
      const link = facts({
        role: "link",
        name: "إتمام الشراء",
        linkTarget: target,
        submits: false,
      });
      const form = facts({ name: "إتمام الشراء", formAction: target });
      expect(intentAllows("go_to_checkout", link), target).toBe(false);
      expect(intentAllows("go_to_checkout", form), target).toBe(false);
    }
    expect(
      intentAllows(
        "add_to_cart",
        facts({ name: "أضف إلى السلة", formAction: "https://shop.test/orders/add" }),
      ),
    ).toBe(false);
  });

  it("refuses an element that is not a button or a link, and one with no label", () => {
    expect(intentAllows("add_to_cart", facts({ role: "textbox", name: "Add to cart" }))).toBe(
      false,
    );
    expect(intentAllows("add_to_cart", facts({}))).toBe(false);
  });

  it("consent takes a banner's button, and refuses any label with an action word", () => {
    for (const label of ["قبول الكل", "Accept all", "Allow all", "موافق", "I agree"]) {
      expect(intentAllows("consent", facts({ name: label, visibleText: label })), label).toBe(true);
    }
    for (const label of [
      "Accept and pay",
      "Accept and buy",
      "Accept and subscribe",
      "Accept and sign in",
      "Accept and delete",
      "قبول وادفع",
      "Place order",
      "Buy now",
      "Apple Pay",
    ]) {
      expect(intentAllows("consent", facts({ name: label, visibleText: label })), label).toBe(
        false,
      );
    }
  });
});
