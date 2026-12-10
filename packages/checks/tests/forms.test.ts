import { describe, expect, it } from "vitest";
import { ContactSchema } from "../src/config/schema.js";
import { saudiMobileForms, spellingVariant } from "../src/run/forms.js";
import {
  journeyText,
  type RawStep,
  StepSchema,
  scenarioHash,
  stepToFile,
  toStep,
} from "../src/run/scenario.js";
import { intentAllows } from "../src/safety/intent.js";

describe("the written forms of a Saudi mobile", () => {
  it("are four, whichever one the project wrote down", () => {
    const forms = ["0512345678", "+966512345678", "00966512345678", "966512345678"];
    for (const written of [...forms, " 05 1234-5678", "512345678"]) {
      expect(saudiMobileForms(written)).toEqual(forms);
    }
  });

  it("are not made up for a number that is not a Saudi mobile", () => {
    for (const other of ["", "0112345678", "+441234567890", "05123456", "051234567890", "abc"]) {
      expect(saudiMobileForms(other)).toBeNull();
    }
  });
});

describe("another spelling of the same Arabic words", () => {
  it("folds taa marbuta, hamza on alef, alef maqsura and diacritics", () => {
    expect(spellingVariant("قهوة")).toBe("قهوه");
    expect(spellingVariant("أَجْوِبَة")).toBe("اجوبه");
    expect(spellingVariant("إسراء")).toBe("اسراء");
    expect(spellingVariant("مستشفى")).toBe("مستشفي");
  });

  it("is null when the words would not change, because searching them twice proves nothing", () => {
    expect(spellingVariant("تمر")).toBeNull();
    expect(spellingVariant("  تمر ")).toBeNull();
  });
});

describe("the steps a scenario can say", () => {
  const parse = (value: unknown): RawStep => toStep(StepSchema.parse(value));

  it("read a search, a sort and a fill, and round-trip to the file", () => {
    const search = parse({ search: "قهوة", variant: "spelling", page: "results_variant" });
    expect(search).toEqual({
      verb: "search",
      target: "قهوة",
      page: "results_variant",
      variant: "spelling",
    });
    expect(stepToFile(search)).toEqual({
      search: "قهوة",
      variant: "spelling",
      page: "results_variant",
    });
    const sort = parse({ sort: "price_asc", page: "sorted" });
    expect(stepToFile(sort)).toEqual({ sort: "price_asc", page: "sorted" });
    const fill = parse({ fill_contact: "phone", page: "checkout_phone" });
    expect(stepToFile(fill)).toEqual({ fill_contact: "phone", page: "checkout_phone" });
  });

  it("refuse an order that is not on the list, a part of a form that is not on it and a variant of nothing", () => {
    expect(StepSchema.safeParse({ sort: "random", page: "sorted" }).success).toBe(false);
    expect(StepSchema.safeParse({ fill_contact: "card", page: "x" }).success).toBe(false);
    expect(StepSchema.safeParse({ fill_contact: "password", page: "x" }).success).toBe(false);
    expect(StepSchema.safeParse({ search: "a", variant: "leetspeak", page: "x" }).success).toBe(
      false,
    );
    expect(StepSchema.safeParse({ search: "", page: "x" }).success).toBe(false);
  });

  it("are part of the fingerprint, and a step without a variant hashes as it always did", () => {
    const plain = parse({ search: "قهوة", page: "results" });
    const variant = parse({ search: "قهوة", variant: "spelling", page: "results" });
    expect(scenarioHash("s", [plain])).not.toBe(scenarioHash("s", [variant]));
    const checkout: RawStep = { verb: "checkout", target: null, page: null, variant: null };
    // Fixed in step 7: the hash of the demo's approved scenario must not move.
    expect(scenarioHash("product-to-checkout", [checkout])).toMatch(/^sha256:[0-9a-f]{64}$/u);
    expect(scenarioHash("a", [checkout])).toBe(
      scenarioHash("a", [{ verb: "checkout", target: null, page: null, variant: null }]),
    );
  });

  it("read as a short journey", () => {
    expect(
      journeyText([
        parse({ open: "/search", page: "search" }),
        parse({ search: "قهوة", variant: "spelling", page: "results" }),
        parse({ sort: "price_asc", page: "sorted" }),
        parse({ fill_contact: "address", page: "checkout_address" }),
      ]),
    ).toBe('open /search → search "قهوة" (spelling) → sort price asc → fill contact address');
  });
});

describe("the contact a project supplies", () => {
  it("takes a phone and the parts of a national address, and nothing else", () => {
    expect(
      ContactSchema.safeParse({
        phone: "0512345678",
        address: { building_number: "1234", postal_code: "12345" },
      }).success,
    ).toBe(true);
    expect(ContactSchema.safeParse({ phone: "call me" }).success).toBe(false);
    expect(ContactSchema.safeParse({ card_number: "4111" }).success).toBe(false);
    expect(ContactSchema.safeParse({ address: { password: "x" } }).success).toBe(false);
  });
});

describe("a sort control", () => {
  const facts = (
    name: string,
    role = "link",
    target: string | null = "/category/coffee?sort=x",
  ) => ({
    role,
    name,
    visibleText: name,
    value: "",
    tag: "a",
    inputType: null,
    submits: false,
    formMethod: null,
    formAction: null,
    formFields: [],
    fieldKind: null,
    linkTarget: target === null ? null : `http://127.0.0.1${target}`,
  });

  it("is a link or a button worded as a sort", () => {
    expect(intentAllows("sort", facts("السعر: من الأقل إلى الأعلى"))).toBe(true);
    expect(intentAllows("sort", facts("Sort by price: low to high", "button"))).toBe(true);
  });

  it("is never something that buys, pays or orders, whatever it says about price", () => {
    expect(intentAllows("sort", facts("اشترِ الآن بأقل سعر"))).toBe(false);
    expect(intentAllows("sort", facts("Buy now at the lowest price"))).toBe(false);
    expect(intentAllows("sort", facts("السعر", "link", "/order/place"))).toBe(false);
    expect(intentAllows("sort", facts("السعر", "textbox"))).toBe(false);
    expect(intentAllows("sort", facts("تفاصيل المنتج"))).toBe(false);
  });
});
