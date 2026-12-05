import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Ajv2020 } from "ajv/dist/2020.js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { writeReportJson } from "../src/report/json.js";
import { type CheckResult, type ScanReport, ScanReportSchema } from "../src/report/model.js";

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

function vatResult(): CheckResult {
  return {
    ruleId: "checkout.vat",
    group: "checkout",
    severity: "blocker",
    status: "fail",
    decidedBy: "code",
    title: { ar: "ضريبة القيمة المضافة", en: "VAT" },
    summary: { ar: "الضريبة خاطئة.", en: "The VAT is wrong." },
    fix: { ar: "أصلحها.", en: "Fix it." },
    evidence: [
      {
        type: "screenshot",
        pageUrl: "http://127.0.0.1:8080/checkout",
        label: { ar: "لقطة", en: "Screenshot" },
        file: "evidence/checkout-vat.jpg",
      },
    ],
  };
}

function sampleReport(overrides: Partial<ScanReport> = {}): ScanReport {
  return {
    formatVersion: "1.0",
    complete: true,
    product: { name: "sell-ready", version: "0.1.0" },
    store: { url: "http://127.0.0.1:8080", blockedNavigations: ["https://other.example/"] },
    pack: { id: "sa", version: "0.1.0" },
    startedAt: "2026-12-05T10:00:00Z",
    durationSeconds: 12.5,
    verdict: "not_ready",
    usage: {
      model: "claude-opus-5-5",
      requests: 3,
      inputTokens: 5000,
      cacheWriteTokens: 0,
      cacheReadTokens: 0,
      outputTokens: 500,
      estimatedCostUsd: 0.12,
      limitReached: null,
    },
    results: [vatResult()],
    notLegalAdvice: { ar: "ليس استشارة قانونية.", en: "This is not legal advice." },
    ...overrides,
  };
}

describe("writeReportJson", () => {
  let folder: string;

  beforeEach(() => {
    folder = fs.mkdtempSync(path.join(os.tmpdir(), "sell-ready-json-"));
  });

  afterEach(() => {
    fs.rmSync(folder, { recursive: true, force: true });
  });

  it("writes report.json that validates against report.schema.json and reads back equal", async () => {
    const report = sampleReport();
    const written = await writeReportJson(folder, report);

    expect(written).toBe(path.join(folder, "report.json"));
    const parsed: unknown = JSON.parse(fs.readFileSync(written, "utf8"));
    expect(parsed).toEqual(report);
    expect(makeValidator()(parsed)).toBe(true);
    expect(ScanReportSchema.parse(parsed)).toEqual(report);
  });

  it("replaces an earlier report.json and leaves no temporary file behind", async () => {
    await writeReportJson(folder, sampleReport({ verdict: "ready" }));
    await writeReportJson(folder, sampleReport({ verdict: "incomplete", complete: false }));

    expect(fs.readdirSync(folder)).toEqual(["report.json"]);
    const parsed = JSON.parse(fs.readFileSync(path.join(folder, "report.json"), "utf8")) as {
      verdict: string;
      complete: boolean;
    };
    expect(parsed.verdict).toBe("incomplete");
    expect(parsed.complete).toBe(false);
  });

  it("refuses a report that breaks the schema and writes nothing", async () => {
    const broken = sampleReport({
      results: [{ ...vatResult(), decidedBy: undefined }],
    });
    await expect(writeReportJson(folder, broken)).rejects.toThrow();
    expect(fs.readdirSync(folder)).toEqual([]);
  });

  it("creates the report folder when it does not exist", async () => {
    const nested = path.join(folder, "reports", "run-1");
    await writeReportJson(nested, sampleReport());
    expect(fs.existsSync(path.join(nested, "report.json"))).toBe(true);
  });
});
