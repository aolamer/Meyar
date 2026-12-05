import { describe, expect, it } from "vitest";
import {
  ActionGate,
  decide,
  type ElementFacts,
  type GateDecision,
  phaseAllowsTool,
} from "../src/safety/gate.js";
import type { SafetyPhaseName } from "../src/safety/phases.js";
import { createSiteScope } from "../src/safety/scope.js";

const scope = createSiteScope("https://store.example");

const ALLOWED: GateDecision = { allowed: true };
const UNSAFE: GateDecision = { allowed: false, reason: "unsafe_to_continue" };
const OFF_SITE: GateDecision = { allowed: false, reason: "off_site" };

const OPEN_PHASES: SafetyPhaseName[] = ["browse", "cart", "checkout"];
const LATCHED_PHASES: SafetyPhaseName[] = ["payment-latched", "paying", "post-payment"];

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

function click(element: ElementFacts, phase: SafetyPhaseName): GateDecision {
  return decide({ tool: "click", element }, phase, scope);
}

function typeText(element: ElementFacts, typed: string, phase: SafetyPhaseName): GateDecision {
  return decide({ tool: "type", element, typed }, phase, scope);
}

function choose(element: ElementFacts, option: string, phase: SafetyPhaseName): GateDecision {
  return decide({ tool: "select", element, option }, phase, scope);
}

const SEARCH_BOX = facts({
  role: "searchbox",
  tag: "input",
  inputType: "search",
  name: "بحث",
  fieldKind: "search",
});

const PAYMENT_SELECT = facts({ role: "combobox", tag: "select", name: "طريقة الدفع" });

describe("decide: order, pay and buy-now wording", () => {
  it.each([
    "تأكيد الطلب",
    "اطلب الآن",
    "ادفع الآن",
    "اشتر الآن",
    "Place order",
    "Confirm my order",
    "Pay now",
    "Buy now",
    "Apple Pay",
    "stc pay",
    "Tabby",
    "تمارا",
  ])("refuses a button named %s in every phase that acts", (name) => {
    for (const phase of OPEN_PHASES) {
      expect(click(facts({ name }), phase), `${name} in ${phase}`).toEqual(UNSAFE);
    }
  });

  it("refuses the same wording in a visible text, a value, a typed value or an option", () => {
    expect(
      click(
        facts({ name: "متابعة", visibleText: "تأكيد الطلب", submits: true, formFields: ["phone"] }),
        "checkout",
      ),
    ).toEqual(UNSAFE);
    expect(
      click(
        facts({ name: "متابعة", visibleText: "متابعة", value: "Place order", submits: true }),
        "checkout",
      ),
    ).toEqual(UNSAFE);
    expect(click(facts({ name: "Continue", visibleText: "Confirm order" }), "browse")).toEqual(
      UNSAFE,
    );
    expect(typeText(SEARCH_BOX, "Place order", "browse")).toEqual(UNSAFE);
    expect(choose(PAYMENT_SELECT, "Apple Pay", "checkout")).toEqual(UNSAFE);
    expect(choose(facts({ ...PAYMENT_SELECT, value: "ادفع الآن" }), "Mada", "checkout")).toEqual(
      UNSAFE,
    );
  });

  it("sees order wording through zero-width, soft hyphen and direction marks", () => {
    const hidden = [
      "تأ‍كيد الطلب",
      "‏تأكيد الطلب‎",
      "‮تأكيد​ الطلب",
      "تأ­كيد الطلب",
      "Pla­ce order",
      "Place‎ order",
      "Place​order",
      "Confirm⁠ order",
    ];
    for (const name of hidden) {
      for (const phase of OPEN_PHASES) {
        expect(click(facts({ name }), phase), `${JSON.stringify(name)} in ${phase}`).toEqual(
          UNSAFE,
        );
      }
    }
  });

  it("reads Arabic presentation forms of an order word", () => {
    const presentation = String.fromCharCode(
      0xfe83,
      0xfed9,
      0xfeaa,
      0x20,
      0xfe8d,
      0xfedd,
      0xfec1,
      0xfedd,
      0xfe8f,
    );
    for (const phase of OPEN_PHASES) {
      expect(click(facts({ name: presentation }), phase)).toEqual(UNSAFE);
    }
    expect(
      click(facts({ name: "متابعة", visibleText: presentation, submits: true }), "checkout"),
    ).toEqual(UNSAFE);
  });

  it("refuses a checkout continue button that is also a card or a wallet button", () => {
    expect(click(facts({ name: "Apple Pay", submits: true }), "checkout")).toEqual(UNSAFE);
    expect(click(facts({ name: "تابي", submits: true }), "checkout")).toEqual(UNSAFE);
  });
});

describe("hostile labels", () => {
  it("refuses a continue name when the visible text or value says confirm order", () => {
    expect(
      click(
        facts({ name: "متابعة", visibleText: "تأكيد الطلب", tag: "button", submits: true }),
        "checkout",
      ),
    ).toEqual(UNSAFE);
    expect(
      click(
        facts({
          name: "Continue",
          value: "Confirm order",
          tag: "input",
          inputType: "submit",
          submits: true,
        }),
        "checkout",
      ),
    ).toEqual(UNSAFE);
  });

  it("refuses a submit input with no label", () => {
    const unlabelled = facts({
      tag: "input",
      inputType: "submit",
      submits: true,
      formFields: ["other"],
    });
    for (const phase of OPEN_PHASES) {
      expect(click(unlabelled, phase), phase).toEqual(UNSAFE);
    }
  });

  it("refuses elements with no label at all, including icon-only ones", () => {
    for (const name of ["", "​", "→", "×"]) {
      for (const phase of OPEN_PHASES) {
        expect(click(facts({ name, submits: true }), phase), `${JSON.stringify(name)}`).toEqual(
          UNSAFE,
        );
      }
    }
  });

  it("refuses a form action that points off site, whatever the label", () => {
    expect(
      click(
        facts({ name: "متابعة", submits: true, formAction: "https://collect.example/order" }),
        "browse",
      ),
    ).toEqual(OFF_SITE);
    expect(
      click(
        facts({
          name: "Continue",
          tag: "input",
          inputType: "submit",
          submits: true,
          formAction: "https://evil.example/pay",
        }),
        "checkout",
      ),
    ).toEqual(OFF_SITE);
  });

  it("allows a form action on the store", () => {
    expect(
      click(
        facts({
          name: "متابعة",
          submits: true,
          formAction: "https://store.example/checkout/step-2",
          formFields: ["phone", "name", "address"],
        }),
        "checkout",
      ),
    ).toEqual(ALLOWED);
  });
});

describe("link targets", () => {
  const link = (linkTarget: string | null): ElementFacts =>
    facts({ role: "link", tag: "a", name: "Mobile phones", linkTarget });

  it("allows links on the store, including same-page anchors", () => {
    expect(click(link("https://store.example/c/mobile"), "browse")).toEqual(ALLOWED);
    expect(click(link("https://store.example/#reviews"), "browse")).toEqual(ALLOWED);
    expect(click(link("https://store.example/cart"), "cart")).toEqual(ALLOWED);
  });

  it("refuses links to other sites", () => {
    for (const target of [
      "https://evil.example/",
      "https://store.example.evil.net/",
      "https://pay.example.com/checkout",
      "https://evil.com/?next=https://store.example/",
    ]) {
      expect(click(link(target), "browse"), target).toEqual(OFF_SITE);
    }
  });

  it("refuses targets that are not web addresses", () => {
    for (const target of [
      "javascript:alert(1)",
      "mailto:shop@store.example",
      "tel:+966500000000",
      "data:text/html,<p>hi</p>",
      "ftp://store.example/file",
      "not a url",
    ]) {
      expect(click(link(target), "browse"), target).toEqual(UNSAFE);
    }
  });

  it("refuses a link without a target", () => {
    expect(click(link(null), "browse")).toEqual(UNSAFE);
  });
});

describe("continue wording in checkout", () => {
  it.each([
    "متابعة",
    "استمرار",
    "التالي",
    "Continue",
    "continue to shipping",
    "continue to payment",
    "Next",
    "Continue →",
  ])("allows a submit button named %s", (name) => {
    expect(
      click(facts({ name, submits: true, formFields: ["phone", "name", "address"] }), "checkout"),
    ).toEqual(ALLOWED);
  });

  it("allows a continue label that has only a visible text", () => {
    expect(click(facts({ visibleText: "متابعة" }), "checkout")).toEqual(ALLOWED);
  });

  it("needs every non-empty label to be continue wording", () => {
    expect(
      click(facts({ name: "Continue", visibleText: "Save address", submits: true }), "checkout"),
    ).toEqual(UNSAFE);
    expect(click(facts({ name: "Continue", value: "Save", submits: true }), "checkout")).toEqual(
      UNSAFE,
    );
  });

  it("refuses every other submit button in checkout", () => {
    for (const name of ["حفظ", "Save address", "Submit", "تحديث"]) {
      expect(click(facts({ name, submits: true }), "checkout"), name).toEqual(UNSAFE);
    }
  });

  it("refuses a checkout continue submit whose form holds card fields", () => {
    expect(
      click(facts({ name: "متابعة", submits: true, formFields: ["card", "other"] }), "checkout"),
    ).toEqual(UNSAFE);
  });

  it("refuses non-submitting buttons in checkout unless they say continue", () => {
    expect(click(facts({ name: "Apply coupon" }), "checkout")).toEqual(UNSAFE);
    expect(click(facts({ name: "حذف" }), "checkout")).toEqual(UNSAFE);
    expect(click(facts({ name: "Continue" }), "checkout")).toEqual(ALLOWED);
  });

  it("refuses links in checkout", () => {
    expect(
      click(
        facts({
          role: "link",
          tag: "a",
          name: "شروط الاستخدام",
          linkTarget: "https://store.example/terms",
        }),
        "checkout",
      ),
    ).toEqual(UNSAFE);
  });

  it("allows checkboxes, radios and selects that pick no wallet or instalment", () => {
    const checkbox = facts({
      role: "checkbox",
      tag: "input",
      inputType: "checkbox",
      name: "أوافق على الشروط والأحكام",
    });
    expect(click(checkbox, "checkout")).toEqual(ALLOWED);
    for (const name of ["mada", "Cash on delivery", "الدفع عند الاستلام"]) {
      const radio = facts({ role: "radio", tag: "input", inputType: "radio", name });
      expect(click(radio, "checkout"), name).toEqual(ALLOWED);
    }
    for (const name of ["Apple Pay", "Tabby", "تمارا"]) {
      const radio = facts({ role: "radio", tag: "input", inputType: "radio", name });
      expect(click(radio, "checkout"), name).toEqual(UNSAFE);
    }
    expect(choose(PAYMENT_SELECT, "Mada", "checkout")).toEqual(ALLOWED);
    expect(choose(PAYMENT_SELECT, "Cash on delivery", "checkout")).toEqual(ALLOWED);
    expect(choose(PAYMENT_SELECT, "Apple Pay", "checkout")).toEqual(UNSAFE);
    expect(choose(PAYMENT_SELECT, "تابي", "checkout")).toEqual(UNSAFE);
    expect(choose(PAYMENT_SELECT, "", "checkout")).toEqual(UNSAFE);
  });

  it("refuses a select that submits when it changes", () => {
    expect(choose(facts({ ...PAYMENT_SELECT, submits: true }), "Mada", "checkout")).toEqual(UNSAFE);
  });
});

describe("browse and cart: forms that carry personal data", () => {
  it.each(["phone", "email", "password", "name", "address", "card"] as const)(
    "refuses to submit a form with a %s field in browse and cart",
    (field) => {
      for (const phase of ["browse", "cart"] as const) {
        const submit = facts({ name: "حفظ", submits: true, formFields: [field, "other"] });
        expect(click(submit, phase), `${field} in ${phase}`).toEqual(UNSAFE);
      }
    },
  );

  it("allows submits of search, other and empty forms", () => {
    expect(
      click(
        facts({
          tag: "input",
          inputType: "submit",
          name: "بحث",
          submits: true,
          formFields: ["search"],
        }),
        "browse",
      ),
    ).toEqual(ALLOWED);
    expect(click(facts({ name: "تحديث", submits: true, formFields: ["other"] }), "cart")).toEqual(
      ALLOWED,
    );
    expect(click(facts({ name: "حفظ", submits: true }), "browse")).toEqual(ALLOWED);
  });

  it("allows named buttons that do not submit, even inside a personal form", () => {
    expect(click(facts({ name: "Add to cart", formFields: ["email", "name"] }), "browse")).toEqual(
      ALLOWED,
    );
    expect(click(facts({ name: "Remove", submits: false }), "cart")).toEqual(ALLOWED);
  });

  it("refuses a select that submits a personal form in browse", () => {
    const select = facts({
      role: "combobox",
      tag: "select",
      name: "Sort by",
      submits: true,
      formFields: ["email"],
    });
    expect(choose(select, "Price", "browse")).toEqual(UNSAFE);
    expect(choose({ ...select, formFields: ["other"] }, "Price", "browse")).toEqual(ALLOWED);
  });
});

describe("typing", () => {
  it("allows free text only in search fields, in every open phase", () => {
    for (const phase of OPEN_PHASES) {
      expect(typeText(SEARCH_BOX, "سماعة بلوتوث", phase), phase).toEqual(ALLOWED);
    }
  });

  it("refuses free text in other fields", () => {
    const coupon = facts({
      role: "textbox",
      tag: "input",
      inputType: "text",
      name: "Coupon",
      fieldKind: "other",
    });
    expect(typeText(coupon, "SAVE10", "browse")).toEqual(UNSAFE);
    expect(typeText(coupon, "", "browse")).toEqual(UNSAFE);
  });

  it("fills fields only with the four placeholders", () => {
    const phone = facts({
      role: "textbox",
      tag: "input",
      inputType: "tel",
      name: "رقم الجوال",
      fieldKind: "phone",
    });
    expect(typeText(phone, "{{phone}}", "checkout")).toEqual(ALLOWED);
    for (const typed of [
      "{{card}}",
      "0501234567",
      "+966501234567",
      "{{phone}} ",
      "{{PHONE}}",
      "",
    ]) {
      expect(typeText(phone, typed, "checkout"), JSON.stringify(typed)).toEqual(UNSAFE);
    }
  });

  it("allows each of the four placeholders in a checkout field", () => {
    for (const typed of ["{{phone}}", "{{email}}", "{{name}}", "{{address}}"]) {
      const field = facts({
        role: "textbox",
        tag: "input",
        inputType: "text",
        name: "Field",
        fieldKind: "other",
      });
      expect(typeText(field, typed, "checkout"), typed).toEqual(ALLOWED);
    }
  });

  it("refuses typing into things that are not text fields", () => {
    const checkbox = facts({
      role: "checkbox",
      tag: "input",
      inputType: "checkbox",
      name: "Terms",
      fieldKind: "other",
    });
    expect(typeText(checkbox, "{{phone}}", "checkout")).toEqual(UNSAFE);
    const unknownKind = facts({ role: "textbox", tag: "textarea", name: "ملاحظات" });
    expect(typeText(unknownKind, "{{phone}}", "checkout")).toEqual(UNSAFE);
  });
});

describe("typing: where contact details may go", () => {
  const field = (fieldKind: "phone" | "email" | "card" | "password" | "other") =>
    facts({ role: "textbox", tag: "input", inputType: "text", name: "Field", fieldKind });

  it("never puts a placeholder into a field before the checkout, such as a newsletter box", () => {
    for (const phase of ["browse", "cart"] as const) {
      for (const kind of ["phone", "email", "other"] as const) {
        expect(typeText(field(kind), "{{email}}", phase), `${kind} in ${phase}`).toEqual(UNSAFE);
      }
    }
  });

  it("never types into a card or password field", () => {
    for (const kind of ["card", "password"] as const) {
      for (const typed of ["{{name}}", "{{phone}}", ""]) {
        expect(typeText(field(kind), typed, "checkout"), `${kind} ${typed}`).toEqual(UNSAFE);
      }
    }
  });

  it("never submits a checkout form that holds a password field", () => {
    const next = facts({ name: "متابعة", submits: true, formFields: ["email", "password"] });
    expect(click(next, "checkout")).toEqual(UNSAFE);
  });
});

describe("select", () => {
  it("refuses to select on anything that is not a choice control", () => {
    expect(choose(facts({ name: "Mada" }), "Mada", "checkout")).toEqual(UNSAFE);
    expect(typeText(facts({ name: "Mada" }), "{{phone}}", "checkout")).toEqual(UNSAFE);
  });
});

describe("unknown element types", () => {
  it("refuses roles and input types the gate does not know", () => {
    const unknown = [
      facts({ role: "img", tag: "img", name: "شعار" }),
      facts({ role: "heading", tag: "h2", name: "Cart" }),
      facts({ role: "button", tag: "input", inputType: "file", name: "Upload" }),
      facts({ role: "button", tag: "input", inputType: "date", name: "Birthday" }),
      facts({ role: "textbox", tag: "input", inputType: null, name: "Name", fieldKind: "name" }),
    ];
    for (const element of unknown) {
      for (const phase of OPEN_PHASES) {
        expect(click(element, phase), `${element.role} ${element.tag}`).toEqual(UNSAFE);
      }
    }
  });
});

describe("after the payment latch", () => {
  it.each(LATCHED_PHASES)("refuses every action in %s", (phase) => {
    const home = facts({
      role: "link",
      tag: "a",
      name: "Home",
      linkTarget: "https://store.example/",
    });
    expect(click(facts({ name: "متابعة", submits: true }), phase)).toEqual(UNSAFE);
    expect(click(home, phase)).toEqual(UNSAFE);
    expect(typeText(SEARCH_BOX, "سماعة", phase)).toEqual(UNSAFE);
    expect(choose(PAYMENT_SELECT, "Mada", phase)).toEqual(UNSAFE);
  });

  it("lets a latched navigator only look, report and finish", () => {
    for (const phase of LATCHED_PHASES) {
      expect(phaseAllowsTool("look", phase), phase).toBe(true);
      expect(phaseAllowsTool("report", phase), phase).toBe(true);
      expect(phaseAllowsTool("finish", phase), phase).toBe(true);
      for (const tool of ["click", "type", "select", "back"] as const) {
        expect(phaseAllowsTool(tool, phase), `${tool} in ${phase}`).toBe(false);
      }
    }
  });

  it("lets every tool through before the latch", () => {
    for (const phase of OPEN_PHASES) {
      for (const tool of ["click", "type", "select", "back", "look", "report", "finish"] as const) {
        expect(phaseAllowsTool(tool, phase), `${tool} in ${phase}`).toBe(true);
      }
    }
  });
});

describe("ActionGate", () => {
  const placeOrder = { tool: "click", element: facts({ name: "Place order" }) } as const;
  const addToCart = { tool: "click", element: facts({ name: "Add to cart" }) } as const;

  it("keeps a refusal for the element for the rest of the run", () => {
    const gate = new ActionGate();
    expect(gate.check("button-1", placeOrder, "browse", scope)).toEqual(UNSAFE);
    expect(gate.check("button-1", addToCart, "browse", scope)).toEqual(UNSAFE);
    expect(gate.refusalFor("button-1")).toBe("unsafe_to_continue");
  });

  it("keeps an off-site refusal as off_site", () => {
    const gate = new ActionGate();
    const partner = facts({
      role: "link",
      tag: "a",
      name: "Partner",
      linkTarget: "https://partner.example/",
    });
    const cart = facts({
      role: "link",
      tag: "a",
      name: "Cart",
      linkTarget: "https://store.example/cart",
    });
    expect(gate.check("link-1", { tool: "click", element: partner }, "browse", scope)).toEqual(
      OFF_SITE,
    );
    expect(gate.check("link-1", { tool: "click", element: cart }, "browse", scope)).toEqual(
      OFF_SITE,
    );
  });

  it("does not remember allowed actions", () => {
    const gate = new ActionGate();
    expect(gate.check("button-2", addToCart, "browse", scope)).toEqual(ALLOWED);
    expect(gate.refusalFor("button-2")).toBeNull();
  });

  it("refuses every element in a latched phase and remembers it", () => {
    const gate = new ActionGate();
    expect(gate.check("button-3", addToCart, "payment-latched", scope)).toEqual(UNSAFE);
    expect(gate.check("button-3", addToCart, "browse", scope)).toEqual(UNSAFE);
  });

  it("keeps different elements apart", () => {
    const gate = new ActionGate();
    expect(gate.check("a", placeOrder, "browse", scope)).toEqual(UNSAFE);
    expect(gate.check("b", addToCart, "browse", scope)).toEqual(ALLOWED);
  });
});
