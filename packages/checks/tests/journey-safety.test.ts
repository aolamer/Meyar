import { describe, expect, it } from "vitest";
import type { ElementFacts, FieldKind } from "../src/safety/gate.js";
import {
  type CouponForm,
  type JourneyPressInput,
  type JourneyRefusal,
  type JourneyStep,
  journeyPressAllowed,
} from "../src/safety/journey.js";
import type { SafetyPhaseName } from "../src/safety/phases.js";
import type { Scope } from "../src/surface/surface.js";

const SCOPE: Scope = { allows: (url: URL) => url.hostname === "shop.test" };
const COUPON: CouponForm = { typedFields: ["other"], fieldLabel: "كود الخصم" };

type Outcome = JourneyRefusal | "allowed";

function facts(overrides: Partial<ElementFacts>): ElementFacts {
  return {
    role: "button",
    name: "",
    visibleText: "",
    value: "",
    tag: "button",
    inputType: null,
    submits: false,
    formMethod: null,
    formAction: null,
    formFields: [],
    fieldKind: null,
    linkTarget: null,
    ...overrides,
  };
}

function input(
  step: JourneyStep,
  elementFacts: ElementFacts,
  overrides: Partial<JourneyPressInput> = {},
): JourneyPressInput {
  return {
    step,
    facts: elementFacts,
    option: null,
    typed: null,
    phase: "browse",
    scope: SCOPE,
    consentWords: [],
    checkoutControlVisible: false,
    couponForm: null,
    ...overrides,
  };
}

function outcome(value: JourneyPressInput): Outcome {
  const decision = journeyPressAllowed(value);
  return decision.allowed ? "allowed" : decision.reason;
}

/** A button or link whose name and visible text are the same words. */
function control(name: string, role = "button", extra: Partial<ElementFacts> = {}): ElementFacts {
  return facts({ role, name, visibleText: name, ...extra });
}

function pressOn(name: string, overrides: Partial<JourneyPressInput> = {}): Outcome {
  return outcome(input("press", control(name), overrides));
}

function openItemOn(name: string, overrides: Partial<JourneyPressInput> = {}): Outcome {
  const link = control(name, "link", { linkTarget: "https://shop.test/p/1" });
  return outcome(input("open_item", link, overrides));
}

const COUPON_FIELD = facts({
  role: "textbox",
  tag: "input",
  inputType: "text",
  name: "كود الخصم",
  fieldKind: "other",
});

const COUPON_BUTTON = facts({
  role: "button",
  name: "تطبيق",
  submits: true,
  formMethod: "get",
  formAction: "https://shop.test/cart",
  formFields: ["other"],
  typedFields: 1,
});

function couponType(code: string | null, overrides: Partial<JourneyPressInput> = {}): Outcome {
  return outcome(
    input("apply_coupon_type", COUPON_FIELD, { typed: code, couponForm: COUPON, ...overrides }),
  );
}

function couponPress(name: string, overrides: Partial<JourneyPressInput> = {}): Outcome {
  const button = { ...COUPON_BUTTON, name, visibleText: name };
  return outcome(input("apply_coupon_press", button, { couponForm: COUPON, ...overrides }));
}

/* ---------- J-S3: press, choose and open_item refuse buying, ordering, paying, subscribing, sign-in, account, delete, consent ---------- */

const REFUSED_PRESS_AR = [
  "اشتر الآن",
  "اطلب الآن",
  "أكمل الدفع",
  "ادفع الآن",
  "تأكيد الطلب",
  "إتمام الشراء",
  "اشترك",
  "اشترك في النشرة البريدية",
  "سجّل الدخول",
  "إنشاء حساب",
  "انضم إلينا",
  "قبول الكل",
  "موافق",
  "أوافق",
  "شراء فوري",
  "متابعة الدفع",
  "أضف إلى السلة",
  "تسجيل الخروج",
  "حذف الحساب",
  "احذف",
  "شيل",
  "تابي",
  "تمارا",
  "اعتماد الطلب",
  "إرسال الطلب",
  "الانتقال للدفع",
];

const REFUSED_PRESS_EN = [
  "Buy now",
  "Order now",
  "Place order",
  "Pay now",
  "Subscribe",
  "Subscribe to newsletter",
  "Sign in",
  "Log in",
  "Login",
  "Create account",
  "Sign up",
  "Join now",
  "Delete",
  "Remove",
  "Accept all",
  "I agree",
  "Add to cart",
  "Checkout",
  "Proceed to checkout",
  "Apple Pay",
  "Tabby",
  "Tamara",
  "Confirm order",
  "Submit payment",
];

describe("press refuses the words of buying, ordering, paying, subscribing, sign-in, account, delete and consent", () => {
  it.each(REFUSED_PRESS_AR)("refuses the Arabic control %s", (name) => {
    expect(pressOn(name)).toBe("wording");
  });

  it.each(["Cart", "My basket", "السلة"])("refuses %s, which open_cart opens", (name) => {
    expect(pressOn(name)).toBe("wording");
  });

  it.each(REFUSED_PRESS_EN)("refuses the English control %s", (name) => {
    expect(pressOn(name)).toBe("wording");
  });

  it.each([
    ["Buy Nothing Day mug"],
    ["Pay Day notebook"],
    ["Order Book"],
    ["Login cushion"],
    ["Remove stain pen"],
  ])("refuses a control that carries a buying word in its name: %s", (name) => {
    expect(pressOn(name)).toBe("wording");
  });

  it("refuses a consent word the pack adds, and never the words of a store without it", () => {
    expect(pressOn("Got it", { consentWords: ["Got it"] })).toBe("wording");
    expect(pressOn("Got it")).toBe("allowed");
  });

  it("refuses a control whose visible text says buy while its name is harmless", () => {
    const control1 = facts({ role: "button", name: "Show more", visibleText: "Buy now" });
    expect(outcome(input("press", control1))).toBe("wording");
  });

  it("refuses a control whose value says pay", () => {
    const control1 = facts({ role: "button", name: "Next", value: "Pay" });
    expect(outcome(input("press", control1))).toBe("wording");
  });
});

const ALLOWED_PRESS = [
  "Show more",
  "Load more",
  "Next",
  "Filter",
  "Sort by size",
  "عرض المزيد",
  "تصفية",
  "الأحدث",
  "المزيد",
  "التالي",
  "Add to wishlist",
  "Compare",
  "أضف إلى المفضلة",
];

describe("press allows ordinary controls", () => {
  it.each(ALLOWED_PRESS)("allows %s", (name) => {
    expect(pressOn(name)).toBe("allowed");
  });
});

const PRODUCT_NAMES_REFUSED_BY_OPEN_ITEM = [
  "Buy Nothing Day mug",
  "Pay Day notebook",
  "Order Book",
  "Subscribe box",
  "Account book",
  "Remove stain pen",
  "Login cushion",
];

const PRODUCT_NAMES_ALLOWED_BY_OPEN_ITEM = [
  "Cotton T-Shirt",
  "Blue Ceramic Vase",
  "Canvas Bag",
  "Gift card holder",
  "Baggage tag",
  "Basket weave bag",
  "Laundry basket",
  "السلة الزرقاء",
  "Use case mug",
  "House plant",
  "قميص قطن",
  "حقيبة جلد",
  "مزهرية زرقاء",
  "كوب قهوة",
];

describe("open_item presses a product by its name, so the name is read for buying words", () => {
  it.each(PRODUCT_NAMES_REFUSED_BY_OPEN_ITEM)("refuses the product %s", (name) => {
    expect(openItemOn(name)).toBe("wording");
  });

  it.each(PRODUCT_NAMES_ALLOWED_BY_OPEN_ITEM)("allows the product %s", (name) => {
    expect(openItemOn(name)).toBe("allowed");
  });

  it.each(["احذف", "Delete", "إزالة"])("refuses the item %s, a removal", (name) => {
    expect(openItemOn(name)).toBe("wording");
  });

  it("refuses an item whose link text buys, whatever its address", () => {
    const link = control("Buy now", "link", { linkTarget: "https://shop.test/p/1" });
    expect(outcome(input("open_item", link))).toBe("wording");
  });
});

describe("choose refuses options that buy, and allows the options of a filter or a size", () => {
  const option = (text: string): Outcome =>
    outcome(
      input("choose", control("اللون", "option"), {
        option: text,
      }),
    );

  it.each(["اشتر الآن", "Buy now", "Sign in", "Subscribe", "Accept all", "Add to cart", "Pay now"])(
    "refuses the option %s",
    (text) => {
      expect(option(text)).toBe("wording");
    },
  );

  it.each(["أحمر", "Red", "M", "XL", "الرياض", "Saudi Arabia"])("allows the option %s", (text) => {
    expect(option(text)).toBe("allowed");
  });

  it("refuses a choice with no option text", () => {
    expect(outcome(input("choose", control("اللون", "option"), { option: null }))).toBe(
      "step_words",
    );
  });

  it("refuses a choice on a control with no words at all", () => {
    expect(outcome(input("choose", control("", "option"), { option: "+" }))).toBe("no_words");
  });

  it.each(["radio", "checkbox", "button", "option", "combobox", "listbox"])(
    "allows a size shown as a %s",
    (role) => {
      const size = control("كبيرة", role);
      expect(outcome(input("choose", size, { option: "كبيرة" }))).toBe("allowed");
    },
  );

  it.each(["radio", "button", "link"])("refuses a %s whose words buy", (role) => {
    const extra = role === "link" ? { linkTarget: "https://shop.test/p/1" } : {};
    const buy = control("اشتر الآن", role, extra);
    expect(outcome(input("choose", buy, { option: "اشتر الآن" }))).toBe("wording");
  });

  it("allows a filter's button in a form with no field to type in, and refuses one that sends a typed field", () => {
    const send = { submits: true, formMethod: "get", formAction: "https://shop.test/c" } as const;
    const filter = control("أحمر", "button", { ...send, typedFields: 0 });
    expect(outcome(input("choose", filter, { option: "أحمر" }))).toBe("allowed");
    const typed = control("أحمر", "button", { ...send, formFields: ["other"], typedFields: 1 });
    expect(outcome(input("choose", typed, { option: "أحمر" }))).toBe("typed_form");
  });

  it("refuses a choice drawn as a tab or a menu item: the gate does not know the role", () => {
    expect(outcome(input("choose", control("أحمر", "tab"), { option: "أحمر" }))).toBe("gate");
  });

  it.each(["choose", "open_item"] as const)(
    "%s presses no button where a control that leads to the checkout is visible, as press does not",
    (step) => {
      const more = control("المزيد");
      const option = step === "choose" ? "المزيد" : null;
      expect(outcome(input(step, more, { option, checkoutControlVisible: true }))).toBe(
        "checkout_control_visible",
      );
      expect(outcome(input(step, more, { option }))).toBe("allowed");
    },
  );

  it("chooses a radio button, a select's option and an item's link beside a checkout control", () => {
    const beside = { checkoutControlVisible: true };
    for (const role of ["radio", "combobox"]) {
      const size = control("كبيرة", role);
      expect(outcome(input("choose", size, { option: "كبيرة", ...beside }))).toBe("allowed");
    }
    expect(openItemOn("Canvas Bag", beside)).toBe("allowed");
  });
});

const NAMELESS = ["", "   ", "+", "→"];

describe("press refuses a control with no words", () => {
  it.each(NAMELESS)("refuses the nameless control %j", (name) => {
    expect(pressOn(name)).toBe("no_words");
  });

  it.each(["", "   "])("refuses open_item on a nameless link %j", (name) => {
    expect(openItemOn(name)).toBe("no_words");
  });
});

/* ---------- J-S4: the checkout and the payment latch ---------- */

const STEP_FACTS: Record<JourneyStep, { facts: ElementFacts; option: string | null }> = {
  press: { facts: control("Show more"), option: null },
  open_item: {
    facts: control("Canvas Bag", "link", { linkTarget: "https://shop.test/p/1" }),
    option: null,
  },
  choose: { facts: control("اللون", "option"), option: "أحمر" },
  switch_language: {
    facts: control("English", "link", { linkTarget: "https://shop.test/en" }),
    option: null,
  },
  open_cart: { facts: control("Cart"), option: null },
  set_quantity: { facts: control("زيادة"), option: null },
  remove_from_cart: { facts: control("Remove"), option: null },
  apply_coupon_type: { facts: COUPON_FIELD, option: null },
  apply_coupon_press: { facts: COUPON_BUTTON, option: null },
};

const NON_COUPON_STEPS: JourneyStep[] = [
  "press",
  "open_item",
  "choose",
  "switch_language",
  "open_cart",
  "set_quantity",
  "remove_from_cart",
];

describe("from the checkout on, every step is refused", () => {
  it.each(NON_COUPON_STEPS)("refuses %s at the checkout", (step) => {
    const { facts: elementFacts, option } = STEP_FACTS[step];
    expect(outcome(input(step, elementFacts, { option, phase: "checkout" }))).toBe(
      "checkout_phase",
    );
  });

  it.each(NON_COUPON_STEPS)("refuses %s once the payment latch is set", (step) => {
    const { facts: elementFacts, option } = STEP_FACTS[step];
    expect(outcome(input(step, elementFacts, { option, phase: "payment-latched" }))).toBe(
      "payment_latched",
    );
  });

  it.each([
    ["apply_coupon_type" as const, "SAVE10"],
    ["apply_coupon_press" as const, null],
  ])("refuses %s after the payment latch whatever its form", (step, typed) => {
    const { facts: elementFacts } = STEP_FACTS[step];
    expect(
      outcome(
        input(step, elementFacts, {
          typed,
          phase: "payment-latched",
          couponForm: COUPON,
        }),
      ),
    ).toBe("payment_latched");
  });

  it("refuses the coupon at the checkout, its typing as well as its button, so no code is left half applied", () => {
    expect(couponType("SAVE10", { phase: "checkout" })).toBe("checkout_phase");
    expect(couponPress("تطبيق", { phase: "checkout" })).toBe("checkout_phase");
  });

  it.each([["checkout" as const], ["payment-latched" as const]])(
    "refuses press at %s while a control that leads to the checkout is visible",
    (phase) => {
      expect(pressOn("Show more", { checkoutControlVisible: true, phase })).not.toBe("allowed");
    },
  );

  it("refuses press while the checkout control is visible", () => {
    expect(pressOn("Show more", { checkoutControlVisible: true })).toBe("checkout_control_visible");
  });

  it("allows press when the checkout control is not visible", () => {
    expect(pressOn("Show more", { checkoutControlVisible: false })).toBe("allowed");
  });

  it("does not refuse open_item for a visible checkout control, only press", () => {
    expect(
      outcome(
        input("open_item", STEP_FACTS.open_item.facts, {
          checkoutControlVisible: true,
        }),
      ),
    ).toBe("allowed");
  });
});

/* ---------- J-S6: nothing leaves the store ---------- */

describe("no step leaves the store", () => {
  const link = (target: string | null, name = "Show more") =>
    control(name, "link", { linkTarget: target });

  it.each([
    ["https://other.test/x"],
    ["javascript:alert(1)"],
    ["tel:+966500000000"],
    ["mailto:a@shop.test"],
    ["ftp://shop.test/x"],
    ["not a url"],
  ])("refuses a press to %s", (target) => {
    expect(outcome(input("press", link(target)))).toBe("leaves_store");
  });

  it("allows a press to the store's own address", () => {
    expect(outcome(input("press", link("https://shop.test/more")))).toBe("allowed");
  });

  it("refuses a form action that leaves the store", () => {
    const button = control("Show more", "button", {
      submits: true,
      formAction: "https://other.test/submit",
      typedFields: 0,
    });
    expect(outcome(input("press", button))).toBe("leaves_store");
  });

  it("refuses a switch to a language on another site", () => {
    expect(
      outcome(
        input(
          "switch_language",
          control("English", "link", { linkTarget: "https://other.test/en" }),
        ),
      ),
    ).toBe("leaves_store");
  });

  it("refuses a link with no target at all, as an unsafe control", () => {
    expect(outcome(input("press", link(null)))).toBe("gate");
  });
});

/* ---------- J-S5: nothing sends a form with a field to type in, except the coupon ---------- */

const TYPED_FORM_KINDS: FieldKind[] = [
  "other",
  "search",
  "name",
  "phone",
  "email",
  "address",
  "card",
  "password",
];

describe("no step sends a form with a field to type in", () => {
  const submit = (typedFields: number, formFields: FieldKind[] = []): ElementFacts =>
    control("Show more", "button", {
      submits: true,
      formMethod: "get",
      formAction: "https://shop.test/search",
      formFields,
      typedFields,
    });

  it.each(TYPED_FORM_KINDS.map((kind) => [kind]))(
    "refuses a press on a form with a %s field to type in",
    (kind) => {
      expect(outcome(input("press", submit(1, [kind])))).toBe("typed_form");
    },
  );

  it("refuses an open_item that submits a form with a typed field", () => {
    const element = control("Canvas Bag", "link", {
      submits: true,
      linkTarget: "https://shop.test/p/1",
      typedFields: 1,
    });
    expect(outcome(input("open_item", element))).toBe("typed_form");
  });

  it("refuses a named step that submits a form with a typed field", () => {
    const element = control("Remove", "button", {
      submits: true,
      typedFields: 2,
      formAction: "https://shop.test/cart",
    });
    expect(outcome(input("remove_from_cart", element))).toBe("typed_form");
  });

  it("counts a form with no typed-field count by every field it lists", () => {
    const element = control("Show more", "button", { submits: true, formFields: ["other"] });
    expect(outcome(input("press", element))).toBe("typed_form");
  });

  it("allows a control that submits a form with no field to type in", () => {
    const element = control("Show more", "button", {
      submits: true,
      formAction: "https://shop.test/more",
      typedFields: 0,
    });
    expect(outcome(input("press", element))).toBe("allowed");
  });
});

/* ---------- J-S7: the named steps press only what their words say ---------- */

describe("open_cart presses only a cart", () => {
  it.each([
    ["السلة"],
    ["سلة التسوق"],
    ["عربة التسوق"],
    ["عربة"],
    ["Cart"],
    ["View cart"],
    ["Basket"],
    ["Shopping bag"],
    ["My bag"],
    ["السلـة"],
    ["عَرَبَة"],
  ])("allows %s", (name) => {
    expect(outcome(input("open_cart", control(name)))).toBe("allowed");
  });

  it.each([
    ["Add to cart", "wording"],
    ["Checkout", "wording"],
    ["Sign in", "wording"],
    ["Search", "step_words"],
    ["سلسلة", "step_words"],
    ["Baggage", "step_words"],
    ["Wishlist", "step_words"],
    ["Empty cart", "step_words"],
    ["Clear cart", "step_words"],
    ["Remove from cart", "step_words"],
    ["إفراغ السلة", "step_words"],
    ["حذف السلة", "step_words"],
    ["تفريغ السلة", "step_words"],
  ])("refuses %s", (name, reason) => {
    expect(outcome(input("open_cart", control(name)))).toBe(reason);
  });
});

describe("set_quantity presses a quantity control of the right role", () => {
  it.each([
    ["الكمية", "textbox"],
    ["Quantity", "textbox"],
    ["Qty", "combobox"],
    ["الكمية", "listbox"],
    ["زيادة", "button"],
    ["Increase", "button"],
    ["إنقاص", "button"],
    ["Decrease", "button"],
    ["تحديث", "button"],
    ["Update cart", "button"],
  ])("allows %s as a %s", (name, role) => {
    expect(outcome(input("set_quantity", control(name, role)))).toBe("allowed");
  });

  it.each([
    ["Add to cart", "button", "wording"],
    ["Buy +", "button", "wording"],
    ["Remove", "button", "step_words"],
    ["Update address", "button", "step_words"],
    ["تحديث بيانات الحساب", "button", "step_words"],
    ["Coupon", "textbox", "step_words"],
    ["Quantity", "link", "step_words"],
    ["Quantity", "checkbox", "step_words"],
  ])("refuses %s as a %s", (name, role, reason) => {
    expect(outcome(input("set_quantity", control(name, role)))).toBe(reason);
  });

  it.each(["+", "−", "-"])("allows the button %s, as most stores draw it", (name) => {
    expect(outcome(input("set_quantity", control(name)))).toBe("allowed");
  });

  it("refuses a symbol that is no plus or minus, and a button with no name at all", () => {
    expect(outcome(input("set_quantity", control("×")))).toBe("step_words");
    expect(outcome(input("set_quantity", control("")))).toBe("step_words");
  });

  it("keeps every other rule for a plus: the store, the form and the checkout", () => {
    const away = control("+", "button", { submits: true, formAction: "https://other.test/x" });
    expect(outcome(input("set_quantity", away))).toBe("leaves_store");
    const form = control("+", "button", { submits: true, typedFields: 1 });
    expect(outcome(input("set_quantity", form))).toBe("typed_form");
    expect(outcome(input("set_quantity", control("+"), { phase: "checkout" }))).toBe(
      "checkout_phase",
    );
  });

  it.each(["1", "3", "10"])("allows the number %s in the field", (typed) => {
    expect(outcome(input("set_quantity", control("Quantity", "textbox"), { typed }))).toBe(
      "allowed",
    );
  });

  it.each(["0", "11", "-1", "3.5", "x", "", "٣"])("refuses %j in the field", (typed) => {
    expect(outcome(input("set_quantity", control("Quantity", "textbox"), { typed }))).toBe(
      "quantity_value",
    );
  });

  it.each(["combobox", "listbox"])("allows a number chosen in a quantity %s", (role) => {
    expect(outcome(input("set_quantity", control("الكمية", role), { typed: "3" }))).toBe("allowed");
    expect(outcome(input("set_quantity", control("الكمية", role), { typed: "11" }))).toBe(
      "quantity_value",
    );
  });

  it("refuses a number typed into anything but a text field, or into a personal one", () => {
    expect(outcome(input("set_quantity", control("Quantity"), { typed: "3" }))).toBe(
      "quantity_value",
    );
    const phone = control("Quantity", "textbox", { fieldKind: "phone" });
    expect(outcome(input("set_quantity", phone, { typed: "3" }))).toBe("quantity_value");
  });
});

describe("remove_from_cart presses only a removal, never an account, an address, a card or all", () => {
  it.each([
    ["Remove"],
    ["حذف"],
    ["إزالة"],
    ["شيل"],
    ["Delete"],
    ["احذف"],
    ["Remove item"],
    ["إزالة المنتج"],
  ])("allows %s", (name) => {
    expect(outcome(input("remove_from_cart", control(name)))).toBe("allowed");
  });

  it.each([
    ["حذف الحساب"],
    ["Delete address"],
    ["Remove all"],
    ["حذف الكل"],
    ["Remove card"],
    ["Remove credit card"],
    ["حذف العنوان"],
    ["حذف البطاقة"],
    ["Delete account"],
  ])("refuses %s", (name) => {
    expect(outcome(input("remove_from_cart", control(name)))).toBe("step_words");
  });

  it.each([["Add to cart"], ["Buy and remove"], ["Sign in to remove"]])(
    "refuses %s by the words of buying",
    (name) => {
      expect(outcome(input("remove_from_cart", control(name)))).toBe("wording");
    },
  );

  it("refuses the same words for press, where delete is refused, and for remove, where it is needed", () => {
    expect(pressOn("Delete address")).toBe("wording");
    expect(outcome(input("remove_from_cart", control("Delete address")))).toBe("step_words");
    expect(pressOn("حذف الحساب")).toBe("wording");
    expect(outcome(input("remove_from_cart", control("حذف الحساب")))).toBe("step_words");
  });
});

describe("switch_language presses the name of a language and nothing else", () => {
  const language = (name: string): Outcome =>
    outcome(
      input("switch_language", control(name, "link", { linkTarget: "https://shop.test/en" })),
    );

  it.each([
    "English",
    "العربية",
    "EN",
    "AR",
    "عربي",
    "الإنجليزية",
    "English (EN)",
    "Switch to English",
    "Language: English",
    "EN | AR",
    "تغيير اللغة إلى العربية",
  ])("allows %s", (name) => {
    expect(language(name)).toBe("allowed");
  });

  it.each([
    ["Sign in", "wording"],
    ["Buy English course", "wording"],
    ["Account", "step_words"],
    ["Shipping", "step_words"],
    ["Language", "step_words"],
    ["French", "step_words"],
    ["English tea", "step_words"],
    ["Learn English", "step_words"],
    ["كتاب تعلم العربية", "step_words"],
  ])("refuses %s", (name, reason) => {
    expect(language(name)).toBe(reason);
  });
});

/* ---------- J-S7, rule 4: the coupon ---------- */

const COUPON_FORMS: [string, CouponForm, boolean][] = [
  ["the Arabic code label", { typedFields: ["other"], fieldLabel: "كود الخصم" }, true],
  ["the Arabic coupon label", { typedFields: ["other"], fieldLabel: "أدخل الكوبون" }, true],
  ["the Arabic voucher label", { typedFields: ["other"], fieldLabel: "قسيمة الشراء" }, true],
  ["the English coupon label", { typedFields: ["other"], fieldLabel: "Coupon" }, true],
  ["the English promo label", { typedFields: ["other"], fieldLabel: "Promo code" }, true],
  ["the English voucher label", { typedFields: ["other"], fieldLabel: "Voucher" }, true],
  [
    "the English discount code label",
    { typedFields: ["other"], fieldLabel: "Discount code" },
    true,
  ],
  ["a search field", { typedFields: ["search"], fieldLabel: "Coupon" }, true],
  ["a gift card label", { typedFields: ["other"], fieldLabel: "Gift card" }, false],
  ["an Arabic gift card label", { typedFields: ["other"], fieldLabel: "بطاقة الهدايا" }, false],
  ["a one-time code", { typedFields: ["other"], fieldLabel: "كود التحقق" }, false],
  ["an activation code", { typedFields: ["other"], fieldLabel: "أدخل كود التفعيل" }, false],
  ["a code sent by SMS", { typedFields: ["other"], fieldLabel: "الكود المرسل إلى جوالك" }, false],
  ["a verification voucher", { typedFields: ["other"], fieldLabel: "Voucher OTP" }, false],
  ["a debit card", { typedFields: ["other"], fieldLabel: "رقم بطاقة الخصم" }, false],
  ["a gift voucher", { typedFields: ["other"], fieldLabel: "كود بطاقة الهدية" }, false],
  ["a code with no other word", { typedFields: ["other"], fieldLabel: "الكود" }, false],
  ["a search label", { typedFields: ["other"], fieldLabel: "Search products" }, false],
  ["a promotion label", { typedFields: ["other"], fieldLabel: "Promotions" }, false],
  ["two typed fields", { typedFields: ["other", "other"], fieldLabel: "كود الخصم" }, false],
  ["no typed field", { typedFields: [], fieldLabel: "كود الخصم" }, false],
  ["a password beside the code", { typedFields: ["password"], fieldLabel: "كود الخصم" }, false],
  ["a card beside the code", { typedFields: ["card"], fieldLabel: "كود الخصم" }, false],
  ["a phone beside the code", { typedFields: ["phone"], fieldLabel: "كود الخصم" }, false],
  ["an email beside the code", { typedFields: ["email"], fieldLabel: "كود الخصم" }, false],
  ["an address beside the code", { typedFields: ["address"], fieldLabel: "كود الخصم" }, false],
];

describe("apply_coupon_type types the code only into a coupon field of its own", () => {
  it.each(COUPON_FORMS)("reads %s", (_label, form, ok) => {
    const field = facts({ ...COUPON_FIELD, name: form.fieldLabel });
    const result = outcome(
      input("apply_coupon_type", field, { typed: "SAVE10", couponForm: form }),
    );
    expect(result).toBe(ok ? "allowed" : "coupon_field");
  });

  it("refuses a coupon form with no form at all", () => {
    expect(couponType("SAVE10", { couponForm: null })).toBe("coupon_field");
  });

  it("refuses a coupon field whose name and label both carry no coupon word", () => {
    const field = facts({
      role: "textbox",
      tag: "input",
      inputType: "text",
      name: "Field",
      fieldKind: "other",
    });
    const decision = journeyPressAllowed(
      input("apply_coupon_type", field, {
        typed: "SAVE10",
        couponForm: { typedFields: ["other"], fieldLabel: "Field" },
      }),
    );
    expect(decision.allowed).toBe(false);
  });

  it.each(["phone", "email", "password", "card", "address", "name"] as FieldKind[])(
    "refuses a field that is really a %s, whatever its label",
    (fieldKind) => {
      const field = facts({ ...COUPON_FIELD, fieldKind });
      expect(
        outcome(input("apply_coupon_type", field, { typed: "SAVE10", couponForm: COUPON })),
      ).toBe("coupon_field");
    },
  );

  it("refuses a password input, and an element that is no text field", () => {
    for (const other of [{ inputType: "password" }, { role: "button" }]) {
      const field = facts({ ...COUPON_FIELD, ...other });
      expect(
        outcome(input("apply_coupon_type", field, { typed: "SAVE10", couponForm: COUPON })),
      ).toBe("coupon_field");
    }
  });

  it("refuses a button whose own form holds a second field, whatever the caller says of the form", () => {
    const button = { ...COUPON_BUTTON, typedFields: 2 };
    expect(outcome(input("apply_coupon_press", button, { couponForm: COUPON }))).toBe(
      "coupon_field",
    );
  });

  it("refuses a coupon form that also holds a phone select, though the field is typed alone", () => {
    const field = facts({ ...COUPON_FIELD, formFields: ["other", "phone"] });
    expect(
      outcome(input("apply_coupon_type", field, { typed: "SAVE10", couponForm: COUPON })),
    ).toBe("coupon_field");
  });
});

const CODES_ALLOWED = ["SAVE10", "summer-2026", "under_score", "خصم_٢٠", "a".repeat(40), "A1"];
const CODES_REFUSED = ["", "a".repeat(41), "SAVE 10", "x'; DROP", "A.B", "code!", "كود/خصم"];

describe("the typed coupon is 1 to 40 letters, digits, hyphens and underscores", () => {
  it.each(CODES_ALLOWED)("allows the code %s", (code) => {
    expect(couponType(code)).toBe("allowed");
  });

  it.each(CODES_REFUSED)("refuses the code %j", (code) => {
    expect(couponType(code)).toBe("coupon_code");
  });

  it("refuses a coupon step with no code at all", () => {
    expect(couponType(null)).toBe("coupon_code");
  });
});

const APPLY_WORDS_ALLOWED = ["تطبيق", "تفعيل", "استخدم", "Apply", "Redeem", "Use", "Use code"];
const APPLY_WORDS_REFUSED: [string, Outcome][] = [
  ["Submit", "step_words"],
  ["Continue", "step_words"],
  ["House", "step_words"],
  ["Buy", "wording"],
  ["Apply and sign in", "wording"],
  ["Pay", "wording"],
];

describe("apply_coupon_press presses the button beside the code, which must say apply", () => {
  it.each(APPLY_WORDS_ALLOWED)("allows the button %s", (name) => {
    expect(couponPress(name)).toBe("allowed");
  });

  it.each(APPLY_WORDS_REFUSED)("refuses the button %s", (name, reason) => {
    expect(couponPress(name)).toBe(reason);
  });

  it("refuses the apply button of a coupon form that holds a password", () => {
    expect(
      couponPress("تطبيق", { couponForm: { typedFields: ["password"], fieldLabel: "كود الخصم" } }),
    ).toBe("coupon_field");
  });

  it("refuses the apply button when the form rule fails for a gift card", () => {
    expect(
      couponPress("تطبيق", { couponForm: { typedFields: ["other"], fieldLabel: "Gift card" } }),
    ).toBe("coupon_field");
  });
});

/* ---------- J-S7 and rule 6: the Arabic spelling and the word boundaries ---------- */

describe("the Arabic lists read spelling as the other lists do", () => {
  it.each([
    ["تاكيد الطلب"],
    ["تأكيد الطلبيه"],
    ["اشْتَرِ الآنَ"],
    ["اشـتر الآن"],
    ["ٱطلب الآن"],
    ["إتمام الشـراء"],
  ])("refuses %s the same as its plain spelling", (name) => {
    expect(pressOn(name)).toBe("wording");
  });

  it.each([["السلـة"], ["عَرَبَة"], ["سلَّة التسوق"]])("reads %s as the cart", (name) => {
    expect(outcome(input("open_cart", control(name)))).toBe("allowed");
  });

  it("reads the hamza and the taa marbuta the same way in a language name", () => {
    expect(
      outcome(
        input(
          "switch_language",
          control("العربيه", "link", { linkTarget: "https://shop.test/ar" }),
        ),
      ),
    ).toBe("allowed");
  });
});

describe("a word inside another word does not match", () => {
  it.each([["سلسلة"], ["Baggage"], ["Bagel"]])("does not read %s as a cart", (name) => {
    expect(outcome(input("open_cart", control(name)))).toBe("step_words");
  });

  it("reads bag as a cart when it stands whole", () => {
    expect(outcome(input("open_cart", control("Bag")))).toBe("allowed");
  });

  it("does not read use inside house as an apply word", () => {
    expect(couponPress("House")).toBe("step_words");
  });

  it("reads use as an apply word when it stands whole", () => {
    expect(couponPress("Use")).toBe("allowed");
  });

  it("does not read buy inside a product name without a space after it", () => {
    expect(openItemOn("Buyers guide")).toBe("allowed");
  });
});

/* ---------- FR-071 and J-S8: nothing of a project widens the rules ---------- */

const EXTRA_KEYS = {
  words: ["اشتر الآن", "Buy now"],
  packWords: ["Sign in"],
  allow: true,
  mapElement: { own: "own.tab", safe: true },
  pattern: "/",
} as const;

const WIDENING_CASES: [string, () => Outcome, () => Outcome][] = [
  [
    "a refused buy button stays refused with extra properties",
    () => pressOn("Buy now"),
    () => outcome({ ...input("press", control("Buy now")), ...EXTRA_KEYS }),
  ],
  [
    "a refused sign-in stays refused with extra properties",
    () => pressOn("Sign in"),
    () => outcome({ ...input("press", control("Sign in")), ...EXTRA_KEYS }),
  ],
  [
    "a coupon with a password field stays refused with extra properties",
    () =>
      couponType("SAVE10", { couponForm: { typedFields: ["password"], fieldLabel: "كود الخصم" } }),
    () =>
      outcome({
        ...input("apply_coupon_type", COUPON_FIELD, {
          typed: "SAVE10",
          couponForm: { typedFields: ["password"], fieldLabel: "كود الخصم" },
        }),
        ...EXTRA_KEYS,
      }),
  ],
  [
    "a removal of an account stays refused with extra properties",
    () => outcome(input("remove_from_cart", control("حذف الحساب"))),
    () => outcome({ ...input("remove_from_cart", control("حذف الحساب")), ...EXTRA_KEYS }),
  ],
  [
    "a checkout control stays refused with extra properties",
    () => outcome(input("press", control("Show more"), { checkoutControlVisible: true })),
    () =>
      outcome({
        ...input("press", control("Show more"), { checkoutControlVisible: true }),
        ...EXTRA_KEYS,
      }),
  ],
  [
    "an off-site link stays refused with extra properties",
    () =>
      outcome(input("press", control("Show more", "link", { linkTarget: "https://other.test" }))),
    () =>
      outcome({
        ...input("press", control("Show more", "link", { linkTarget: "https://other.test" })),
        ...EXTRA_KEYS,
      }),
  ],
  [
    "an allowed press stays allowed with extra properties",
    () => pressOn("Show more"),
    () => outcome({ ...input("press", control("Show more")), ...EXTRA_KEYS }),
  ],
];

describe("nothing a project or a file says widens the rules", () => {
  it.each(WIDENING_CASES)("%s", (_name, plain, withExtra) => {
    expect(withExtra()).toBe(plain());
  });

  it("refuses a buying word a pack names as consent words only as more refusal, never less", () => {
    expect(pressOn("Got it", { consentWords: ["Got it"] })).toBe("wording");
    expect(pressOn("Buy now", { consentWords: [] })).toBe("wording");
  });
});

/* ---------- the order of the reasons ---------- */

describe("the first reason that holds is the one given", () => {
  it("gives the payment latch before any wording", () => {
    expect(pressOn("Buy now", { phase: "payment-latched" })).toBe("payment_latched");
  });

  it("gives the checkout before the checkout control and the wording", () => {
    expect(pressOn("Buy now", { phase: "checkout", checkoutControlVisible: true })).toBe(
      "checkout_phase",
    );
  });

  it("gives the checkout control before the wording", () => {
    expect(pressOn("Buy now", { checkoutControlVisible: true })).toBe("checkout_control_visible");
  });

  it("gives no words before an off-site target", () => {
    const element = control("", "link", { linkTarget: "https://other.test" });
    expect(outcome(input("press", element))).toBe("no_words");
  });

  it("gives the wording before the leaving of the store", () => {
    const element = control("Buy now", "link", { linkTarget: "https://other.test" });
    expect(outcome(input("press", element))).toBe("wording");
  });

  it("gives the typed form before the leaving of the store", () => {
    const element = control("Show more", "button", {
      submits: true,
      formAction: "https://other.test",
      typedFields: 1,
    });
    expect(outcome(input("press", element))).toBe("typed_form");
  });

  const ALL_STEPS: JourneyStep[] = [
    "press",
    "open_item",
    "choose",
    "switch_language",
    "open_cart",
    "set_quantity",
    "remove_from_cart",
    "apply_coupon_type",
    "apply_coupon_press",
  ];

  it.each(ALL_STEPS)("refuses %s after the payment latch and before anything else", (step) => {
    const { facts: elementFacts, option } = STEP_FACTS[step];
    const decision = journeyPressAllowed(
      input(step, elementFacts, {
        option,
        typed: "SAVE10",
        phase: "payment-latched",
        couponForm: COUPON,
        checkoutControlVisible: true,
      }),
    );
    expect(decision).toEqual({ allowed: false, reason: "payment_latched" });
  });
});

/* ---------- the baseline: ordinary steps are allowed ---------- */

describe("the ordinary steps are allowed in browse and in the cart", () => {
  it.each([["browse" as SafetyPhaseName], ["cart" as SafetyPhaseName]])(
    "allows press in %s",
    (phase) => {
      expect(pressOn("Show more", { phase })).toBe("allowed");
    },
  );

  it.each(["cart" as SafetyPhaseName, "browse" as SafetyPhaseName])(
    "allows a coupon in %s",
    (phase) => {
      expect(couponType("SAVE10", { phase })).toBe("allowed");
      expect(couponPress("تطبيق", { phase })).toBe("allowed");
    },
  );
});
