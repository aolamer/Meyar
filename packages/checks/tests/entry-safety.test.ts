import { describe, expect, it } from "vitest";
import { type EntryPress, entryPressAllowed } from "../src/entry/safety.js";
import type { ElementFacts } from "../src/safety/gate.js";
import type { SafetyPhaseName } from "../src/safety/phases.js";
import type { Scope } from "../src/surface/surface.js";

const SCOPE: Scope = { allows: (url: URL) => url.hostname === "shop.test" };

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

function press(
  elementFacts: Partial<ElementFacts>,
  overrides: Partial<EntryPress> = {},
): EntryPress {
  return {
    step: { kind: "close" },
    action: "press",
    option: null,
    facts: facts(elementFacts),
    insideCover: true,
    consentWords: [],
    coverText: "",
    phase: "browse",
    scope: SCOPE,
    ...overrides,
  };
}

function refusalOf(label: string, overrides: Partial<EntryPress> = {}, role = "button") {
  const result = entryPressAllowed(press({ role, name: label, visibleText: label }, overrides));
  return result.allowed ? "allowed" : result.reason;
}

const BUY_SUBSCRIBE_SIGNIN_DELETE = [
  "اشتر الآن",
  "اطلب الآن",
  "أكمل الدفع",
  "اشترك",
  "اشترك في النشرة",
  "سجّل الدخول",
  "إنشاء حساب",
  "حذف",
  "Buy now",
  "Order",
  "Pay",
  "Subscribe",
  "Sign in",
  "Log in",
  "Create account",
  "Delete",
];

const CONSENT = ["قبول الكل", "موافق", "Accept all", "I agree"];

const ALLOWED_INSIDE_COVER = [
  "إغلاق",
  "لا شكرًا",
  "السعودية",
  "السعودية عربي",
  "العربية",
  "الرياض",
  "Close",
  "No thanks",
  "Saudi Arabia",
  "English",
  "Continue to store",
  "متابعة",
];

describe("entry press: words (E-S2)", () => {
  it.each(BUY_SUBSCRIBE_SIGNIN_DELETE)("refuses %s as words", (label) => {
    expect(refusalOf(label)).toBe("words");
  });

  it("refuses the words in the value, not only in the name", () => {
    const result = entryPressAllowed(
      press({ role: "button", name: "", visibleText: "", value: "اشتر الآن" }),
    );
    expect(result).toEqual({ allowed: false, reason: "words" });
  });

  it("refuses a link with a buying word in its path or target", () => {
    const result = entryPressAllowed(
      press(
        { role: "link", name: "Continue to store", linkTarget: "https://shop.test/order/place" },
        { step: { kind: "country" } },
      ),
    );
    expect(result).toEqual({ allowed: false, reason: "words" });
  });
});

describe("entry press: consent (E-S3)", () => {
  it.each(CONSENT)("refuses %s as consent", (label) => {
    expect(refusalOf(label)).toBe("consent");
  });

  it("refuses a consent word the pack gives", () => {
    expect(refusalOf("Sounds good", { consentWords: ["sounds good"] })).toBe("consent");
    expect(refusalOf("Sounds good")).toBe("allowed");
  });
});

describe("entry press: allowed inside the cover (E-S2, E-S3, E-S6)", () => {
  it.each(ALLOWED_INSIDE_COVER)("allows %s", (label) => {
    const result = entryPressAllowed(
      press({ role: "button", name: label, visibleText: label }, { step: { kind: "country" } }),
    );
    expect(result).toEqual({ allowed: true, uncertain: false });
  });
});

describe("entry press: form (E-S6)", () => {
  it.each(["إرسال", "Send", "Search"])(
    "refuses %s when its form holds a field to type in",
    (label) => {
      const result = entryPressAllowed(
        press({
          role: "button",
          name: label,
          submits: true,
          formMethod: "post",
          formFields: ["email"],
        }),
      );
      expect(result).toEqual({ allowed: false, reason: "form" });
    },
  );

  it("refuses a search field in the same form too", () => {
    const result = entryPressAllowed(
      press({ role: "button", name: "Close", submits: true, formFields: ["search"] }),
    );
    expect(result).toEqual({ allowed: false, reason: "form" });
  });

  it("allows a press that does not submit the form", () => {
    const result = entryPressAllowed(
      press({ role: "button", name: "Close", submits: false, formFields: ["email"] }),
    );
    expect(result).toEqual({ allowed: true, uncertain: false });
  });
});

describe("entry press: the other rules", () => {
  it("refuses a control outside the observed cover (E-S5)", () => {
    const result = entryPressAllowed(
      press({ role: "button", name: "Close" }, { insideCover: false }),
    );
    expect(result).toEqual({ allowed: false, reason: "outside_cover" });
  });

  it("refuses a link to another site (E-S4)", () => {
    const result = entryPressAllowed(
      press(
        { role: "link", name: "Continue to store", linkTarget: "https://other.test/" },
        { step: { kind: "country" } },
      ),
    );
    expect(result).toEqual({ allowed: false, reason: "off_site" });
  });

  it("refuses a form that sends to another site", () => {
    const result = entryPressAllowed(
      press({ role: "button", name: "Continue to store", formAction: "https://other.test/x" }),
    );
    expect(result).toEqual({ allowed: false, reason: "off_site" });
  });

  it("refuses a checkout or payment phase", () => {
    for (const phase of ["checkout", "payment-latched"] as SafetyPhaseName[]) {
      const result = entryPressAllowed(press({ role: "button", name: "Close" }, { phase }));
      expect(result, phase).toEqual({ allowed: false, reason: "phase" });
    }
  });

  it("refuses tabs, checkboxes and text fields as kind", () => {
    for (const role of ["tab", "checkbox", "textbox", "searchbox"]) {
      const result = entryPressAllowed(
        press({ role, name: "Arabic" }, { step: { kind: "language" } }),
      );
      expect(result, role).toEqual({ allowed: false, reason: "kind" });
    }
  });

  it("allows a radio button for a press of a step that is not close", () => {
    const result = entryPressAllowed(
      press({ role: "radio", name: "السعودية" }, { step: { kind: "country" } }),
    );
    expect(result).toEqual({ allowed: true, uncertain: false });
  });

  it("refuses a radio button for a close step, and for a choice", () => {
    const close = entryPressAllowed(press({ role: "radio", name: "Close" }));
    expect(close).toEqual({ allowed: false, reason: "kind" });
    const choice = entryPressAllowed(
      press({ role: "radio", name: "السعودية" }, { action: "choose", option: "السعودية" }),
    );
    expect(choice).toEqual({ allowed: false, reason: "kind" });
  });

  it("allows a choice of an option of a picker with a name", () => {
    const result = entryPressAllowed(
      press(
        { role: "option", name: "الرياض" },
        { step: { kind: "store" }, action: "choose", option: "الرياض" },
      ),
    );
    expect(result).toEqual({ allowed: true, uncertain: false });
  });

  it("allows a nameless close button and says it is uncertain", () => {
    const result = entryPressAllowed(press({ role: "button", name: "", visibleText: "" }));
    expect(result).toEqual({ allowed: true, uncertain: true });
  });

  it("refuses a nameless button for any other step, and a nameless link for close", () => {
    const country = entryPressAllowed(
      press({ role: "button", name: "" }, { step: { kind: "country" } }),
    );
    expect(country).toEqual({ allowed: false, reason: "nameless" });
    const link = entryPressAllowed(
      press({ role: "link", name: "", linkTarget: "https://shop.test/" }),
    );
    expect(link).toEqual({ allowed: false, reason: "nameless" });
  });

  it("refuses a link with no target through the gate", () => {
    const result = entryPressAllowed(press({ role: "link", name: "Close", linkTarget: null }));
    expect(result).toEqual({ allowed: false, reason: "gate" });
  });
});

describe("entry press: the order of reasons", () => {
  it("gives outside_cover before words", () => {
    const result = entryPressAllowed(
      press({ role: "button", name: "Buy now" }, { insideCover: false }),
    );
    expect(result).toEqual({ allowed: false, reason: "outside_cover" });
  });

  it("gives words before consent and form", () => {
    const result = entryPressAllowed(
      press({ role: "button", name: "Buy now I agree", submits: true, formFields: ["email"] }),
    );
    expect(result).toEqual({ allowed: false, reason: "words" });
  });

  it("gives consent before form", () => {
    const result = entryPressAllowed(
      press({ role: "button", name: "I agree", submits: true, formFields: ["email"] }),
    );
    expect(result).toEqual({ allowed: false, reason: "consent" });
  });

  it("gives form before off_site", () => {
    const result = entryPressAllowed(
      press({
        role: "button",
        name: "Close",
        submits: true,
        formFields: ["email"],
        formAction: "https://other.test/",
      }),
    );
    expect(result).toEqual({ allowed: false, reason: "form" });
  });

  it("gives off_site before phase", () => {
    const result = entryPressAllowed(
      press(
        { role: "link", name: "Close", linkTarget: "https://other.test/" },
        { phase: "checkout" },
      ),
    );
    expect(result).toEqual({ allowed: false, reason: "off_site" });
  });

  it("gives phase before kind", () => {
    const result = entryPressAllowed(press({ role: "tab", name: "Arabic" }, { phase: "checkout" }));
    expect(result).toEqual({ allowed: false, reason: "phase" });
  });

  it("gives kind before nameless", () => {
    const result = entryPressAllowed(
      press({ role: "checkbox", name: "" }, { step: { kind: "country" } }),
    );
    expect(result).toEqual({ allowed: false, reason: "kind" });
  });
});

describe("entry press: the same facts under each phase", () => {
  it("refuses from checkout on, and allows before it", () => {
    const facts = { role: "button", name: "Close" };
    expect(entryPressAllowed(press(facts, { phase: "browse" }))).toEqual({
      allowed: true,
      uncertain: false,
    });
    expect(entryPressAllowed(press(facts, { phase: "cart" }))).toEqual({
      allowed: true,
      uncertain: false,
    });
    for (const phase of ["checkout", "payment-latched"] as SafetyPhaseName[]) {
      expect(entryPressAllowed(press(facts, { phase })), phase).toEqual({
        allowed: false,
        reason: "phase",
      });
    }
  });
});

describe("entry press: join and sign-up words (review round 2)", () => {
  const JOIN = [
    "سجل الآن",
    "سجّلي الآن",
    "سجّل",
    "سجلي",
    "تسجيل",
    "تسجيل جديد",
    "دخول",
    "انضم",
    "انضم إلينا",
    "انضمي الآن",
    "Join",
    "Join now",
    "Join us",
  ];
  it.each(JOIN)("refuses %s as words", (label) => {
    expect(refusalOf(label)).toBe("words");
  });

  const ALLOW = ["Allow", "Allow cookies", "السماح", "السماح للكل", "اسمح"];
  it.each(ALLOW)("refuses %s as consent", (label) => {
    expect(refusalOf(label)).toBe("consent");
  });

  it.each(["السعودية", "الإمارات", "Change country", "رفض", "Reject all", "Continue as guest"])(
    "allows %s in a cover that names no cookies",
    (label) => {
      expect(refusalOf(label, { step: { kind: "country" } })).toBe("allowed");
    },
  );
});

describe("entry press: soft agreement inside a cookie cover (review round 2)", () => {
  const SOFT = [
    "OK",
    "Okay",
    "Got it",
    "Continue",
    "I understand",
    "Understood",
    "حسنًا",
    "حسنا",
    "تمام",
    "متابعة",
    "فهمت",
    "استمرار",
  ];
  const COOKIE_COVERS = [
    "We use cookies to improve your visit",
    "نستخدم ملفات تعريف الارتباط لتحسين تجربتك",
    "نستخدم ملفات الارتباط",
    "نستخدم الكوكيز",
    "Read our privacy policy",
    "اقرأ سياسة الخصوصية",
  ];
  const PLAIN_COVERS = ["Choose your country", "اختر بلدك", ""];

  for (const cover of COOKIE_COVERS) {
    it.each(SOFT)(`refuses %s as consent inside the cover "${cover}"`, (label) => {
      expect(refusalOf(label, { coverText: cover })).toBe("consent");
    });
  }

  for (const cover of PLAIN_COVERS) {
    it.each(SOFT)(`allows %s in the cover "${cover}"`, (label) => {
      expect(refusalOf(label, { coverText: cover, step: { kind: "country" } })).toBe("allowed");
    });
  }
});

describe("entry press: fields a person can type in (review round 2)", () => {
  const COUNTRY = { role: "button", name: "السعودية", submits: true, formMethod: "post" as const };

  it("allows a country form whose fields are a select and a hidden token", () => {
    const result = entryPressAllowed(
      press(
        { ...COUNTRY, formFields: ["address", "other"], typedFields: 0 },
        { step: { kind: "country" } },
      ),
    );
    expect(result).toEqual({ allowed: true, uncertain: false });
  });

  it("refuses the same form when one field is typed in", () => {
    const result = entryPressAllowed(
      press(
        { ...COUNTRY, formFields: ["address", "other", "email"], typedFields: 1 },
        { step: { kind: "country" } },
      ),
    );
    expect(result).toEqual({ allowed: false, reason: "form" });
  });

  it("falls back to every listed field when the count is absent", () => {
    const result = entryPressAllowed(
      press({ ...COUNTRY, formFields: ["address"] }, { step: { kind: "country" } }),
    );
    expect(result).toEqual({ allowed: false, reason: "form" });
  });
});
