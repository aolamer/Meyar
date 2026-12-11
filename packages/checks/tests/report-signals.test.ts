import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { formatReport } from "../src/cli/format.js";
import { normalizeProfile } from "../src/profile.js";
import { renderHtml } from "../src/report/html.js";
import { promptFor } from "../src/report/prompt.js";
import { SIGNALS_NOTICE, type SignalsFile } from "../src/report/signals-file.js";
import { writeReports } from "../src/report/write.js";
import {
  countResults,
  REPORT_VERSION,
  type RuleResult,
  type RunReport,
  type StepRecord,
  scoreOf,
} from "../src/run/types.js";
import type { StepSignals } from "../src/signals/recorder.js";

/**
 * Trap T-S6 for calls (spec 008, contracts/report.md): the store's own text is in signals.json and
 * report.html, escaped, and never in report.json, the terminal summary or the prompts.
 */
const MARKER = "MEYAR-STORE-TEXT-call-path";
const HOSTILE = "<script>alert(1)</script>";

const SIGNALS_STEP: StepSignals = {
  calls: { total: 2, failed: 2, slowestMs: 84 },
  consoleErrors: 1,
  tracking: { events: 0, unreadable: 0, delivered: 0 },
  dropped: { calls: 0, tracking: 0 },
  consent: "not_asked",
};

const STEP: StepRecord = {
  scenario: "product-to-checkout",
  index: 1,
  verb: "checkout",
  outcome: "done",
  element: "cart.checkout",
  reason: null,
  signals: SIGNALS_STEP,
};

const FAIL: RuleResult = {
  ruleId: "checkout.vat",
  title: { ar: "ضريبة القيمة المضافة", en: "VAT is 15% of the total" },
  status: "fail",
  severity: "blocker",
  reason: null,
  measured: { element: "checkout.vat", value: 12.45, as: "value" },
  expected: { comparison: "equals", value: 10.83, tolerance: 0.05 },
  elements: ["checkout.vat"],
  scenario: "product-to-checkout",
  legal: false,
  source: null,
};

/** Two store calls: one with the planted marker in its path, one with the hostile text in its pattern. */
const SIGNALS: SignalsFile = {
  notice: SIGNALS_NOTICE,
  steps: [
    {
      scenario: "product-to-checkout",
      step: 1,
      calls: [
        {
          method: "GET",
          pattern: `/api/${MARKER}`,
          status: 500,
          outcome: "answered",
          answer_ms: 84,
        },
        {
          method: "GET",
          pattern: `/api/search/${HOSTILE}`,
          status: null,
          outcome: "failed",
          answer_ms: null,
        },
      ],
      tracking: [],
      unreadable: [],
    },
  ],
  results: [],
};

function reportWith(extra: Partial<RunReport> = {}): RunReport {
  const results = [FAIL];
  return {
    reportVersion: REPORT_VERSION,
    generatedAt: "2026-12-11T10:30:00.000Z",
    tool: { name: "meyar", version: "0.1.0" },
    pack: { id: "sa-commerce", version: "0.1.0", currency: "SAR" },
    store: "http://127.0.0.1:3000",
    profile: normalizeProfile({
      countries: ["SA"],
      mode: "builder",
      stage: "pre_launch",
      languages: ["ar", "en"],
    }),
    results,
    steps: [STEP],
    blockedNavigations: [],
    counts: countResults(results),
    score: scoreOf(results),
    timedOut: false,
    evidence: [],
    ...extra,
  };
}

describe("report-signals: the store's text stays in signals.json and report.html", () => {
  let dir: string;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-signals-"));
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("puts the marker in signals.json and report.html only (T-S6)", async () => {
    const report = reportWith();
    await writeReports(dir, report, null, SIGNALS);

    const json = fs.readFileSync(path.join(dir, "report.json"), "utf8");
    const signals = fs.readFileSync(path.join(dir, "signals.json"), "utf8");
    const html = fs.readFileSync(path.join(dir, "report.html"), "utf8");

    expect(signals).toContain(MARKER);
    expect(JSON.parse(signals).notice).toBe(SIGNALS_NOTICE);
    expect(html).toContain(MARKER);

    // The hostile string is escaped in the page, and never raw there.
    expect(html).not.toContain(HOSTILE);
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");

    expect(json).not.toContain(MARKER);
    expect(json).not.toContain("alert(1)");
    expect(json).not.toContain("<script");
    // Counts only, for an agent.
    expect(JSON.parse(json).steps[0].signals).toEqual(SIGNALS_STEP);
  });

  it("keeps the marker out of the terminal summary and the prompts", () => {
    const report = reportWith();
    const text = formatReport(report);
    expect(text).not.toContain(MARKER);
    expect(text).not.toContain("alert(1)");
    expect(text).toContain("Store calls: 2 made, 2 failed; console errors: 1.");

    for (const result of report.results) {
      const prompt = promptFor(result, report) ?? "";
      expect(prompt).not.toContain(MARKER);
      expect(prompt).not.toContain("alert(1)");
    }
  });

  it("shows the frame, labelled in both languages, with the calls inside it", () => {
    const html = renderHtml(reportWith(), { evidence: new Map(), diff: null, signals: SIGNALS });
    expect(html).toContain("Taken from the store (untrusted)");
    expect(html).toContain("مأخوذ من المتجر (بيانات غير موثوقة)");
    expect(html).toContain("Calls to the store");
    // The calls sit inside the frame, after its label.
    expect(html.indexOf("Taken from the store")).toBeLessThan(html.indexOf(MARKER));
  });

  it("shows no frame when there is no signals content", () => {
    const report = reportWith();
    const absent = renderHtml(report, { evidence: new Map(), diff: null });
    const none = renderHtml(report, { evidence: new Map(), diff: null, signals: null });
    for (const html of [absent, none]) {
      expect(html).not.toContain("Taken from the store");
      expect(html).not.toContain('<section class="store-text">');
    }
  });

  it("shows no summary line when no step recorded signals", () => {
    const report = reportWith({ steps: [{ ...STEP, signals: undefined }] });
    expect(formatReport(report)).not.toContain("Store calls:");
  });
});
