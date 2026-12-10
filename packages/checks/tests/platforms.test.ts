import { describe, expect, it } from "vitest";
import { parseExpression } from "../src/expr/expr.js";
import type { MeyarMap } from "../src/map/schema.js";
import type { LoadedRule } from "../src/pack/load.js";
import { AppliesToSchema, toAppliesTo } from "../src/pack/schema.js";
import {
  ALWAYS,
  type AppliesTo,
  appliesTo,
  appliesToPlatform,
  normalizeProfile,
  PLATFORMS,
} from "../src/profile.js";
import { type EvaluationContext, evaluateRule } from "../src/run/evaluate.js";

const web = normalizeProfile({ countries: ["SA"] });
const android = normalizeProfile({ countries: ["SA"], platform: "android" });
const ios = normalizeProfile({ countries: ["SA"], platform: "ios" });

/** A rule with no needs: evaluateRule decides it from its applicability alone. */
function ruleWith(appliesToRule: AppliesTo): LoadedRule {
  return {
    id: "checkout.vat",
    file: "rules/checkout.vat.yaml",
    title: { ar: "ضريبة", en: "VAT" },
    needs: [],
    measure: { element: "checkout.vat", as: "value" },
    expect: { kind: "at_least", expr: parseExpression("0") },
    severity: "blocker",
    severityByStage: {},
    appliesTo: appliesToRule,
    legal: false,
    source: null,
    origin: "pack",
    regression: null,
  };
}

function contextFor(profile: ReturnType<typeof normalizeProfile>): EvaluationContext {
  return {
    map: { elements: {} } as unknown as MeyarMap,
    constants: new Map(),
    profile,
    observations: new Map(),
    blocking: null,
  };
}

describe("a rule without platforms applies to the web only", () => {
  it("a file that lists no platform is web only", () => {
    expect(toAppliesTo(undefined).platforms).toEqual(["web"]);
    expect(toAppliesTo(AppliesToSchema.parse({ countries: ["SA"] })).platforms).toEqual(["web"]);
  });

  it("a rule with no condition applies to the web and not to Android", () => {
    expect(appliesToPlatform(ALWAYS, web)).toBe(true);
    expect(appliesToPlatform(ALWAYS, android)).toBe(false);
    expect(appliesTo(ALWAYS, web)).toBe(true);
    expect(appliesTo(ALWAYS, android)).toBe(false);
  });
});

describe("a rule for one platform", () => {
  it("an Android-only rule is not applicable on the web, and the reverse", () => {
    const androidOnly: AppliesTo = { ...ALWAYS, platforms: ["android"] };
    const webOnly: AppliesTo = { ...ALWAYS, platforms: ["web"] };
    expect(appliesTo(androidOnly, web)).toBe(false);
    expect(appliesTo(androidOnly, android)).toBe(true);
    expect(appliesTo(webOnly, web)).toBe(true);
    expect(appliesTo(webOnly, android)).toBe(false);
  });

  it("a rule for both platforms applies to each", () => {
    const both: AppliesTo = { ...ALWAYS, platforms: ["web", "android"] };
    expect(appliesTo(both, web)).toBe(true);
    expect(appliesTo(both, android)).toBe(true);
  });

  it("the platform is checked first and gives not_on_platform, not not_in_profile", () => {
    const rule = ruleWith({ ...ALWAYS, platforms: ["android"], countries: ["AE"] });
    const result = evaluateRule(rule, contextFor(web));
    expect(result.status).toBe("not_applicable");
    expect(result.reason).toBe("not_on_platform");
  });

  it("after the platform, the other conditions still decide with not_in_profile", () => {
    const rule = ruleWith({ ...ALWAYS, platforms: ["android"], countries: ["AE"] });
    const result = evaluateRule(rule, contextFor(android));
    expect(result.status).toBe("not_applicable");
    expect(result.reason).toBe("not_in_profile");
  });

  it("a rule for the run's platform is not excluded by the platform check", () => {
    const rule = ruleWith({ ...ALWAYS, platforms: ["android"] });
    expect(evaluateRule(rule, contextFor(android)).reason).not.toBe("not_on_platform");
  });

  it("a rule for the web is reported as not on platform for an Android run", () => {
    const rule = ruleWith(ALWAYS);
    const result = evaluateRule(rule, contextFor(android));
    expect(result.status).toBe("not_applicable");
    expect(result.reason).toBe("not_on_platform");
  });

  it("a rule for the web is reported as not on platform for an iOS run", () => {
    const rule = ruleWith(ALWAYS);
    const result = evaluateRule(rule, contextFor(ios));
    expect(result.status).toBe("not_applicable");
    expect(result.reason).toBe("not_on_platform");
  });

  it("a rule for web and Android is not_on_platform on an iOS run, and is still a result", () => {
    const rule = ruleWith({ ...ALWAYS, platforms: ["web", "android"] });
    const result = evaluateRule(rule, contextFor(ios));
    expect(result.ruleId).toBe("checkout.vat");
    expect(result.status).toBe("not_applicable");
    expect(result.reason).toBe("not_on_platform");
  });

  it("an iOS-only rule applies on an iOS run and not on the web or Android", () => {
    const iosOnly: AppliesTo = { ...ALWAYS, platforms: ["ios"] };
    expect(appliesTo(iosOnly, ios)).toBe(true);
    expect(appliesTo(iosOnly, web)).toBe(false);
    expect(appliesTo(iosOnly, android)).toBe(false);
    expect(evaluateRule(ruleWith(iosOnly), contextFor(ios)).reason).not.toBe("not_on_platform");
  });
});

describe("iOS as a platform", () => {
  it("ios is one of the platforms, after web and android", () => {
    expect(PLATFORMS).toEqual(["web", "android", "ios"]);
  });

  it("a rule for all three platforms applies to each", () => {
    const all: AppliesTo = { ...ALWAYS, platforms: ["web", "android", "ios"] };
    expect(appliesTo(all, web)).toBe(true);
    expect(appliesTo(all, android)).toBe(true);
    expect(appliesTo(all, ios)).toBe(true);
  });
});

describe("the platform of a profile", () => {
  it("the web profile has no platform key, so a web report is written as before", () => {
    expect("platform" in web).toBe(false);
    expect(JSON.stringify(web)).not.toMatch(/"platform"/u);
    expect("platform" in normalizeProfile({ countries: ["SA"], platform: "web" })).toBe(false);
    expect("platform" in normalizeProfile({ countries: ["SA"], platform: null })).toBe(false);
  });

  it("an Android profile says so", () => {
    expect(android.platform).toBe("android");
  });

  it("an iOS profile says so", () => {
    expect(ios.platform).toBe("ios");
    expect("platform" in normalizeProfile({ countries: ["SA"], platform: "web" })).toBe(false);
  });
});

describe("the platforms a pack file may list", () => {
  it("a list of one or both platforms is accepted", () => {
    expect(AppliesToSchema.parse({ platforms: ["android"] }).platforms).toEqual(["android"]);
    expect(AppliesToSchema.parse({ platforms: ["android", "web"] }).platforms).toEqual([
      "android",
      "web",
    ]);
  });

  it("a list of all three platforms, iOS included, is accepted", () => {
    expect(AppliesToSchema.parse({ platforms: ["web", "android", "ios"] }).platforms).toEqual([
      "web",
      "android",
      "ios",
    ]);
    expect(AppliesToSchema.safeParse({ platforms: ["ios"] }).success).toBe(true);
  });

  it("an empty list, a repeat and an unknown platform are refused", () => {
    expect(AppliesToSchema.safeParse({ platforms: [] }).success).toBe(false);
    expect(AppliesToSchema.safeParse({ platforms: ["web", "web"] }).success).toBe(false);
    expect(AppliesToSchema.safeParse({ platforms: ["windows"] }).success).toBe(false);
  });

  it("a repeated platform is refused with the message that names all three", () => {
    const result = AppliesToSchema.safeParse({ platforms: ["web", "android", "ios", "ios"] });
    expect(result.success).toBe(false);
    expect(result.error?.issues.map((issue) => issue.message)).toContain(
      "each platform once: web, android, ios",
    );
  });

  it("applies_to may give only platforms", () => {
    expect(AppliesToSchema.safeParse({ platforms: ["android"] }).success).toBe(true);
  });
});
