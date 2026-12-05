import { describe, expect, it } from "vitest";
import { CheckRegistry, createCheckRegistry } from "../src/checks/registry.js";
import type { CheckContext, CheckModule, MissionObservation } from "../src/checks/types.js";
import { buildCheckResult } from "../src/checks/types.js";
import type { CheckResult, ReasonCode } from "../src/report/model.js";
import { type RulePack, RuleSchema } from "../src/rules/schema.js";
import { parseScanOptions } from "../src/scan/options.js";

function rule(input: Record<string, unknown>): ReturnType<typeof RuleSchema.parse> {
  return RuleSchema.parse(input);
}

function pack(rules: ReturnType<typeof RuleSchema.parse>[]): RulePack {
  return {
    id: "test",
    country: "SA",
    version: "1.0.0",
    currency: "SAR",
    vatRate: 0.15,
    rules,
  };
}

function observation(overrides: Partial<MissionObservation> = {}): MissionObservation {
  return {
    mission: "checkout",
    outcome: { state: "done" },
    elements: [{ ref: "e12", role: "textbox", text: "الإجمالي 115.00 ر.س" }],
    pageUrl: "http://127.0.0.1:8080/checkout",
    screenshots: ["evidence/checkout.jpg"],
    ...overrides,
  };
}

const options = parseScanOptions({
  storeUrl: "http://127.0.0.1:8080",
  productName: "test",
});

function stubResult(context: CheckContext): CheckResult {
  return buildCheckResult(context.rule, {
    status: "could_not_test",
    reason: "not_observable",
    summary: { ar: "ملخص.", en: "Summary." },
  });
}

function vatModule(run: (context: CheckContext) => CheckResult): CheckModule {
  return { kind: "vat", mission: "checkout", run };
}

describe("the check registry", () => {
  it("refuses two modules for the same kind", () => {
    const registry = new CheckRegistry();
    registry.register(vatModule(stubResult));
    expect(() => registry.register(vatModule(stubResult))).toThrow(/already registered/);
  });

  it("runs a module with rule, pack, options, observation and evidence", () => {
    let seen: CheckContext | undefined;
    const registry = createCheckRegistry([
      vatModule((context) => {
        seen = context;
        return {
          ruleId: "checkout.vat",
          group: "checkout",
          severity: "blocker",
          status: "pass",
          decidedBy: "code",
          title: context.rule.title,
          summary: { ar: "صحيح.", en: "Correct." },
          fix: context.rule.fix,
          evidence: [context.evidence.value({ ar: "الإجمالي", en: "Total" }, "115.00 SAR")],
        };
      }),
    ]);
    const results = registry.runAll({
      pack: pack([
        rule({
          id: "checkout.vat",
          group: "checkout",
          kind: "vat",
          severity: "blocker",
          title: { ar: "الضريبة", en: "VAT" },
          fix: { ar: "أصلحها.", en: "Fix it." },
        }),
      ]),
      options,
      observations: new Map([["checkout", observation()]]),
    });
    expect(results).toHaveLength(1);
    expect(results[0]?.status).toBe("pass");
    expect(results[0]?.title).toEqual({ ar: "الضريبة", en: "VAT" });
    expect(results[0]?.fix).toEqual({ ar: "أصلحها.", en: "Fix it." });
    expect(results[0]?.evidence[0]?.pageUrl).toBe("http://127.0.0.1:8080/checkout");
    expect(results[0]?.evidence[0]?.value).toBe("115.00 SAR");
    expect(seen?.rule.id).toBe("checkout.vat");
    expect(seen?.pack.vatRate).toBe(0.15);
    expect(seen?.options.productName).toBe("test");
    expect(seen?.observation.elements[0]?.role).toBe("textbox");
    expect(seen?.observation.pageUrl).toBe("http://127.0.0.1:8080/checkout");
  });

  it("gives exactly one result per enabled rule, in rule order", () => {
    const registry = createCheckRegistry([
      vatModule(stubResult),
      {
        kind: "payment-method",
        mission: "checkout",
        run: stubResult,
      },
    ]);
    const results = registry.runAll({
      pack: pack([
        rule({
          id: "checkout.vat",
          group: "checkout",
          kind: "vat",
          severity: "blocker",
          title: { ar: "أ", en: "a" },
          fix: { ar: "أصلحها.", en: "Fix it." },
        }),
        rule({
          id: "payments.mada",
          group: "payments",
          kind: "payment-method",
          severity: "blocker",
          title: { ar: "ب", en: "b" },
          fix: { ar: "أصلحها.", en: "Fix it." },
          params: { names: ["mada", "مدى"], require: "advertised" },
        }),
        rule({
          id: "payments.cod",
          group: "payments",
          kind: "payment-method",
          severity: "advice",
          enabled: false,
          title: { ar: "ج", en: "c" },
          fix: { ar: "أصلحها.", en: "Fix it." },
          params: { names: ["الدفع عند الاستلام"], require: "advertised" },
        }),
      ]),
      options,
      observations: new Map([["checkout", observation()]]),
    });
    expect(results.map((result) => result.ruleId)).toEqual(["checkout.vat", "payments.mada"]);
  });

  it("marks every rule of a blocked mission could_not_test with that reason", () => {
    const registry = createCheckRegistry([vatModule(stubResult)]);
    const results = registry.runAll({
      pack: pack([
        rule({
          id: "checkout.vat",
          group: "checkout",
          kind: "vat",
          severity: "blocker",
          title: { ar: "الضريبة", en: "VAT" },
          fix: { ar: "أصلحها.", en: "Fix it." },
        }),
      ]),
      options,
      observations: new Map([
        ["checkout", observation({ outcome: { state: "blocked", reason: "login_required" } })],
      ]),
    });
    expect(results).toHaveLength(1);
    expect(results[0]?.status).toBe("could_not_test");
    expect(results[0]?.reason).toBe<ReasonCode>("login_required");
    expect(results[0]?.decidedBy).toBeUndefined();
    expect(results[0]?.ruleId).toBe("checkout.vat");
  });

  it("marks rules without a module or without observations not_observable", () => {
    const registry = createCheckRegistry([vatModule(stubResult)]);
    const results = registry.runAll({
      pack: pack([
        rule({
          id: "checkout.vat",
          group: "checkout",
          kind: "vat",
          severity: "blocker",
          title: { ar: "الضريبة", en: "VAT" },
          fix: { ar: "أصلحها.", en: "Fix it." },
        }),
        rule({
          id: "payments.mada",
          group: "payments",
          kind: "payment-method",
          severity: "blocker",
          title: { ar: "مدى", en: "mada" },
          fix: { ar: "أصلحها.", en: "Fix it." },
          params: { names: ["mada"], require: "advertised" },
        }),
      ]),
      options,
      observations: new Map([
        ["checkout", observation({ elements: [], screenshots: [], pageUrl: null })],
      ]),
    });
    expect(results).toHaveLength(2);
    expect(results[0]?.status).toBe("could_not_test");
    expect(results[0]?.reason).toBe("not_observable");
    expect(results[1]?.status).toBe("could_not_test");
    expect(results[1]?.reason).toBe("not_observable");
    expect(results[1]?.decidedBy).toBeUndefined();
    expect(results[1]?.summary.en.length).toBeGreaterThan(0);
    expect(results[1]?.summary.ar.length).toBeGreaterThan(0);
  });

  it("lets a module decide from a partial observation", () => {
    const registry = createCheckRegistry([
      vatModule((context) => ({
        ruleId: context.rule.id,
        group: context.rule.group,
        severity: context.rule.severity,
        status: "fail",
        decidedBy: "code",
        title: context.rule.title,
        summary: context.rule.title,
        fix: context.rule.fix,
        evidence: [context.evidence.location({ ar: "الموقع", en: "Where" })],
      })),
    ]);
    const results = registry.runAll({
      pack: pack([
        rule({
          id: "checkout.vat",
          group: "checkout",
          kind: "vat",
          severity: "blocker",
          title: { ar: "الضريبة", en: "VAT" },
          fix: { ar: "أصلحها.", en: "Fix it." },
        }),
      ]),
      options,
      observations: new Map([
        ["checkout", observation({ outcome: { state: "exhausted" }, screenshots: [] })],
      ]),
    });
    expect(results[0]?.status).toBe("fail");
    expect(results[0]?.evidence[0]?.type).toBe("location");
    expect(results[0]?.evidence[0]?.pageUrl).toBe("http://127.0.0.1:8080/checkout");
  });
});
