import { describe, expect, it } from "vitest";
import type { CheckResult } from "../src/report/model.js";
import { deriveVerdict } from "../src/scan/verdict.js";

function result(overrides: Partial<CheckResult>): CheckResult {
  return {
    ruleId: "checkout.vat",
    group: "checkout",
    severity: "blocker",
    status: "pass",
    decidedBy: "code",
    title: { ar: "عنوان", en: "Title" },
    summary: { ar: "ملخص", en: "Summary" },
    fix: { ar: "إصلاح", en: "Fix" },
    evidence: [
      {
        type: "value",
        pageUrl: "http://127.0.0.1:8080/",
        label: { ar: "قيمة", en: "Value" },
        value: "1",
      },
    ],
    ...overrides,
  };
}

describe("deriveVerdict", () => {
  it("is ready when there are no results", () => {
    expect(deriveVerdict([])).toBe("ready");
  });

  it("is ready with only passes and advice fails", () => {
    expect(
      deriveVerdict([
        result({ ruleId: "checkout.vat", status: "pass" }),
        result({
          ruleId: "arabic.icons",
          group: "arabic",
          severity: "advice",
          status: "fail",
        }),
        result({ ruleId: "checkout.totals", status: "pass" }),
      ]),
    ).toBe("ready");
  });

  it("is not ready when any blocker fails", () => {
    expect(
      deriveVerdict([
        result({ ruleId: "trust.contact", group: "trust", status: "pass" }),
        result({ ruleId: "checkout.vat", status: "fail" }),
      ]),
    ).toBe("not_ready");
  });

  it("is incomplete when a blocker could not be tested and none fails", () => {
    expect(
      deriveVerdict([
        result({
          ruleId: "payments.mada",
          group: "payments",
          status: "could_not_test",
          reason: "login_required",
          decidedBy: undefined,
          evidence: [],
        }),
      ]),
    ).toBe("incomplete");
  });

  it("prefers not ready over incomplete", () => {
    expect(
      deriveVerdict([
        result({
          ruleId: "payments.mada",
          group: "payments",
          status: "could_not_test",
          reason: "off_site",
          decidedBy: undefined,
          evidence: [],
        }),
        result({ ruleId: "checkout.vat", status: "fail" }),
      ]),
    ).toBe("not_ready");
  });

  it("ignores advice results that could not be tested", () => {
    expect(
      deriveVerdict([
        result({
          ruleId: "testmode.payment",
          group: "testmode",
          severity: "advice",
          status: "could_not_test",
          reason: "not_observable",
          decidedBy: undefined,
          evidence: [],
        }),
      ]),
    ).toBe("ready");
  });
});
