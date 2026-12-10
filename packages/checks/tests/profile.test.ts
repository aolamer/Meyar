import { describe, expect, it } from "vitest";
import {
  ALWAYS,
  appliesTo,
  groupOf,
  inScope,
  normalizeProfile,
  type ProfileInput,
} from "../src/profile.js";

const profile = (input: Partial<ProfileInput> = {}) =>
  normalizeProfile({ countries: ["SA"], ...input });

describe("which rules apply to a project", () => {
  it("a rule with no condition applies to every project", () => {
    expect(appliesTo(ALWAYS, profile())).toBe(true);
  });

  it("a country the project did not list never matches", () => {
    expect(appliesTo({ ...ALWAYS, countries: ["AE"] }, profile())).toBe(false);
    expect(appliesTo({ ...ALWAYS, countries: ["AE", "SA"] }, profile())).toBe(true);
  });

  it("a customer type applies unless the project states another", () => {
    const rule = { ...ALWAYS, customerTypes: ["b2c", "both"] as const };
    expect(appliesTo(rule, profile())).toBe(true);
    expect(appliesTo(rule, profile({ customerType: "b2c" }))).toBe(true);
    expect(appliesTo(rule, profile({ customerType: "b2b" }))).toBe(false);
  });

  it("a language or a payment method applies when the project lists it, or lists none", () => {
    const language = { ...ALWAYS, languages: ["ar"] };
    expect(appliesTo(language, profile())).toBe(true);
    expect(appliesTo(language, profile({ languages: ["ar", "en"] }))).toBe(true);
    expect(appliesTo(language, profile({ languages: ["en"] }))).toBe(false);
    const payment = { ...ALWAYS, paymentMethods: ["apple-pay"] };
    expect(appliesTo(payment, profile({ paymentMethods: ["mada"] }))).toBe(false);
    expect(appliesTo(payment, profile({ paymentMethods: ["mada", "apple-pay"] }))).toBe(true);
  });

  it("a flag is never guessed: the rule applies only when it is declared", () => {
    const rule = { ...ALWAYS, flags: ["vat_registered"] };
    expect(appliesTo(rule, profile())).toBe(false);
    expect(appliesTo(rule, profile({ flags: ["vat_registered"] }))).toBe(true);
  });

  it("every given condition must hold", () => {
    const rule = { ...ALWAYS, countries: ["SA"], businessTypes: ["store"] as const };
    expect(appliesTo(rule, profile({ businessType: "marketplace" }))).toBe(false);
  });
});

describe("the scope a project chose", () => {
  it("runs every group when no scope is set", () => {
    expect(inScope("checkout.vat", profile())).toBe(true);
  });

  it("limits the run to the chosen groups", () => {
    const scoped = profile({ scope: ["checkout"] });
    expect(groupOf("checkout.vat")).toBe("checkout");
    expect(inScope("checkout.vat", scoped)).toBe(true);
    expect(inScope("payments.apple-pay", scoped)).toBe(false);
  });
});

describe("the platform of a run", () => {
  it("is web when none is given, and the web profile carries no platform key", () => {
    expect(profile()).not.toHaveProperty("platform");
    expect(profile({ platform: "web" })).not.toHaveProperty("platform");
    expect(JSON.stringify(profile())).not.toMatch(/platform/u);
  });

  it("is kept for an Android run", () => {
    expect(profile({ platform: "android" }).platform).toBe("android");
  });

  it("a rule for the web does not apply on Android, and the first check is the platform", () => {
    expect(appliesTo(ALWAYS, profile({ platform: "android" }))).toBe(false);
    expect(appliesTo({ ...ALWAYS, platforms: ["android"] }, profile({ platform: "android" }))).toBe(
      true,
    );
  });

  it("is kept for an iOS run", () => {
    expect(profile({ platform: "ios" }).platform).toBe("ios");
  });

  it("a rule for the web or Android does not apply on iOS, and an iOS rule does", () => {
    expect(appliesTo(ALWAYS, profile({ platform: "ios" }))).toBe(false);
    expect(
      appliesTo({ ...ALWAYS, platforms: ["web", "android"] }, profile({ platform: "ios" })),
    ).toBe(false);
    expect(appliesTo({ ...ALWAYS, platforms: ["ios"] }, profile({ platform: "ios" }))).toBe(true);
  });
});
