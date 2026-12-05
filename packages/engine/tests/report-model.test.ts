import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Ajv2020 } from "ajv/dist/2020.js";
import { describe, expect, it } from "vitest";
import { ZodError } from "zod";
import {
  type CheckResult,
  REASON_CODES,
  type ScanReport,
  ScanReportSchema,
} from "../src/report/model.js";

const schemaPath = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../../specs/001-sell-ready-cli/contracts/report.schema.json",
);

function makeValidator() {
  const ajv = new Ajv2020({ allErrors: true });
  ajv.addFormat(
    "date-time",
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/,
  );
  return ajv.compile(JSON.parse(fs.readFileSync(schemaPath, "utf8")) as object);
}

function result(overrides: Partial<CheckResult> = {}): CheckResult {
  return {
    ruleId: "checkout.vat",
    group: "checkout",
    severity: "blocker",
    status: "pass",
    decidedBy: "code",
    title: { ar: "ضريبة القيمة المضافة", en: "Value added tax" },
    summary: { ar: "الضريبة صحيحة.", en: "The VAT is correct." },
    fix: { ar: "لا شيء.", en: "Nothing to do." },
    evidence: [
      {
        type: "value",
        pageUrl: "http://127.0.0.1:8080/checkout",
        label: { ar: "الإجمالي", en: "Total" },
        value: "115.00 SAR",
      },
    ],
    ...overrides,
  };
}

function report(overrides: Partial<ScanReport> = {}): ScanReport {
  return {
    formatVersion: "1.0",
    complete: true,
    product: { name: "sell-ready", version: "0.1.0" },
    store: { url: "http://127.0.0.1:8080", blockedNavigations: [] },
    pack: { id: "sa", version: "0.1.0" },
    startedAt: "2026-12-05T10:00:00Z",
    durationSeconds: 12.5,
    verdict: "ready",
    usage: {
      model: "claude-opus-5-5",
      requests: 12,
      inputTokens: 5000,
      cacheWriteTokens: 20000,
      cacheReadTokens: 100000,
      outputTokens: 4500,
      estimatedCostUsd: 1.25,
      limitReached: null,
    },
    results: [
      result(),
      result({
        ruleId: "catalogue.sort",
        group: "catalogue",
        severity: "advice",
        status: "fail",
        facts: { expected: "asc", seen: ["3", "1", "2"] },
      }),
      result({
        ruleId: "trust.registration",
        group: "trust",
        status: "could_not_test",
        reason: "not_found",
        decidedBy: undefined,
        evidence: [],
      }),
    ],
    paymentAttempt: {
      recordedAt: "2026-12-05T10:05:00Z",
      submittedAt: "2026-12-05T10:05:10Z",
      outcome: "succeeded",
      orderReference: "ord-1",
      pageUrl: "http://127.0.0.1:8080/pay",
    },
    notLegalAdvice: {
      ar: "هذا التقرير ليس استشارة قانونية.",
      en: "This report is not legal advice.",
    },
    ...overrides,
  };
}

describe("report model against report.schema.json", () => {
  it("has exactly the 16 reason codes of the data model", () => {
    expect([...REASON_CODES].sort()).toEqual(
      [
        "blocked_by_store",
        "login_required",
        "otp_required",
        "needs_contact_details",
        "off_site",
        "not_found",
        "no_products",
        "not_observable",
        "unsafe_to_continue",
        "limit_reached",
        "ai_unavailable",
        "ai_declined",
        "payment_declined",
        "verification_required",
        "outcome_unclear",
        "interrupted",
      ].sort(),
    );
  });

  it("accepts a full report with pass, fail and could_not_test results", () => {
    const sample = report();
    expect(ScanReportSchema.parse(sample)).toEqual(sample);
    const validate = makeValidator();
    expect(validate(sample)).toBe(true);
  });

  it("accepts a report without a payment attempt and with time-zone offsets", () => {
    const sample = report({
      paymentAttempt: undefined,
      startedAt: "2026-12-05T13:00:00+03:00",
      usage: {
        model: "claude-opus-5-5",
        requests: 0,
        inputTokens: 0,
        cacheWriteTokens: 0,
        cacheReadTokens: 0,
        outputTokens: 0,
        estimatedCostUsd: 0,
        limitReached: "cost",
      },
    });
    expect(ScanReportSchema.parse(sample)).toEqual(sample);
    expect(makeValidator()(sample)).toBe(true);
  });

  it("rejects a could_not_test result without a reason or with decidedBy", () => {
    const validate = makeValidator();
    const noReason = report({
      results: [result({ status: "could_not_test", decidedBy: undefined, evidence: [] })],
    });
    expect(() => ScanReportSchema.parse(noReason)).toThrow(ZodError);
    expect(validate(noReason)).toBe(false);

    const decided = report({
      results: [
        result({
          status: "could_not_test",
          reason: "not_found",
          decidedBy: "code",
          evidence: [],
        }),
      ],
    });
    expect(() => ScanReportSchema.parse(decided)).toThrow(ZodError);
    expect(validate(decided)).toBe(false);
  });

  it("rejects a pass or fail without decidedBy or evidence, and with a reason", () => {
    const validate = makeValidator();
    for (const overrides of [
      { decidedBy: undefined },
      { evidence: [] },
      { reason: "not_found" as const },
    ]) {
      const bad = report({ results: [result(overrides)] });
      expect(() => ScanReportSchema.parse(bad)).toThrow(ZodError);
      expect(validate(bad)).toBe(false);
    }
  });

  it("rejects evidence without a label language, file or value", () => {
    const validate = makeValidator();
    const missingArabic = report({
      results: [
        result({
          evidence: [
            {
              type: "value",
              pageUrl: "http://127.0.0.1:8080/",
              label: { ar: "قيمة", en: "" },
              value: "1",
            },
          ],
        }),
      ],
    });
    expect(() => ScanReportSchema.parse(missingArabic)).toThrow(ZodError);
    expect(validate(missingArabic)).toBe(false);

    const noPayload = report({
      results: [
        result({
          evidence: [
            {
              type: "screenshot",
              pageUrl: "http://127.0.0.1:8080/",
              label: { ar: "لقطة", en: "shot" },
            },
          ],
        }),
      ],
    });
    expect(() => ScanReportSchema.parse(noPayload)).toThrow(ZodError);
  });

  it("rejects unknown verdicts, outcomes, types and extra fields", () => {
    const validate = makeValidator();
    const wrongVerdict = { ...report(), verdict: "maybe" };
    expect(() => ScanReportSchema.parse(wrongVerdict)).toThrow(ZodError);
    const wrongOutcome = {
      ...report(),
      paymentAttempt: {
        recordedAt: "2026-12-05T10:05:00Z",
        outcome: "maybe",
        pageUrl: "http://127.0.0.1:8080/pay",
      },
    };
    expect(() => ScanReportSchema.parse(wrongOutcome)).toThrow(ZodError);
    const wrongEvidence = {
      ...report(),
      results: [
        result({
          evidence: [
            {
              type: "audio",
              pageUrl: "http://127.0.0.1:8080/",
              label: { ar: "صوت", en: "sound" },
              value: "x",
            } as unknown as CheckResult["evidence"][number],
          ],
        }),
      ],
    };
    expect(() => ScanReportSchema.parse(wrongEvidence)).toThrow(ZodError);
    expect(() => ScanReportSchema.parse({ ...report(), extra: true })).toThrow(ZodError);
    expect(validate(wrongVerdict)).toBe(false);
    expect(validate({ ...report(), startedAt: "2026-12-05 10:00" })).toBe(false);
  });
});
