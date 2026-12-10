import path from "node:path";
import { describe, expect, it } from "vitest";
import type { MeyarMap } from "../src/map/schema.js";
import { loadPack } from "../src/pack/load.js";
import { normalizeProfile } from "../src/profile.js";
import { type EvaluationContext, evaluateRule } from "../src/run/evaluate.js";

const REAL_PACK = path.resolve(import.meta.dirname, "../../../packs/sa-commerce");

/** The rules the first Android release enables: the eleven of contracts/rules-and-templates.md section 2. */
const ANDROID_RULES = [
  "checkout.vat",
  "checkout.vat-shown",
  "checkout.prices-include-vat",
  "checkout.totals",
  "payments.mada",
  "checkout.phone",
  "checkout.building-number",
  "checkout.postal-code",
  "checkout.additional-number",
  "catalogue.sort",
  "arabic.direction",
];

/** The four journey templates the first Android release enables. */
const ANDROID_TEMPLATES = [
  "arabic-pages",
  "checkout-contact-forms",
  "product-to-checkout",
  "sort-by-price",
];

describe("the pack enables the first Android rules and journeys, YAML only", () => {
  const pack = loadPack(REAL_PACK);

  it("exactly the eleven rules include android, and every other rule is web only", () => {
    const androidRules = pack.rules
      .filter((rule) => rule.appliesTo.platforms.includes("android"))
      .map((rule) => rule.id);
    expect(androidRules.sort()).toEqual([...ANDROID_RULES].sort());
    for (const rule of pack.rules.filter((entry) => !ANDROID_RULES.includes(entry.id))) {
      expect(rule.appliesTo.platforms, rule.id).toEqual(["web"]);
    }
  });

  it("exactly the four journey templates include android, and every other one is web only", () => {
    const androidTemplates = pack.templates
      .filter((template) => template.appliesTo.platforms.includes("android"))
      .map((template) => template.id);
    expect(androidTemplates.sort()).toEqual([...ANDROID_TEMPLATES].sort());
    for (const template of pack.templates.filter(
      (entry) => !ANDROID_TEMPLATES.includes(entry.id),
    )) {
      expect(template.appliesTo.platforms, template.id).toEqual(["web"]);
    }
  });

  it("a web-only rule on an Android run is not applicable, for not_on_platform", () => {
    const rule = pack.rules.find((entry) => entry.id === "arabic.clipped");
    expect(rule).toBeDefined();
    const context: EvaluationContext = {
      map: { elements: {} } as unknown as MeyarMap,
      constants: pack.constants,
      profile: normalizeProfile({ countries: ["SA"], languages: ["ar"], platform: "android" }),
      observations: new Map(),
      blocking: null,
    };
    const result = evaluateRule(rule as NonNullable<typeof rule>, context);
    expect(result.status).toBe("not_applicable");
    expect(result.reason).toBe("not_on_platform");
  });
});
