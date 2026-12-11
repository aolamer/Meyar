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
  type ReportTracking,
  type RuleResult,
  type RunReport,
  type StepRecord,
  scoreOf,
} from "../src/run/types.js";
import type { StepSignals } from "../src/signals/recorder.js";

/**
 * Trap T-S6 for tracking (spec 008, contracts/report.md): the text values the store sent are in
 * signals.json and report.html, escaped, and never in report.json, the terminal summary or the
 * prompts. The marker is planted in an event's parameter and in a result's `sent` value.
 */
const MARKER = "MEYAR-STORE-TEXT-param";
const HOSTILE = '<img src=x onerror="alert(1)">';

const SIGNALS_STEP: StepSignals = {
  calls: { total: 0, failed: 0, slowestMs: 0 },
  consoleErrors: 0,
  tracking: { events: 2, unreadable: 0, delivered: 0 },
  dropped: { calls: 0, tracking: 0 },
  consent: "given",
};

const STEP: StepRecord = {
  scenario: "product-to-checkout",
  index: 1,
  verb: "add to cart",
  outcome: "done",
  element: "product.add",
  reason: null,
  signals: SIGNALS_STEP,
};

const TRACKING_PASS: RuleResult = {
  ruleId: "tracking.ga4-add-to-cart",
  title: { ar: "حدث الإضافة إلى السلة", en: "add_to_cart is sent" },
  status: "pass",
  severity: "blocker",
  reason: null,
  measured: { element: "tracking.ga4-add-to-cart", value: 1, as: "matches" },
  expected: { comparison: "equals", value: 1, tolerance: 0 },
  elements: ["tracking.ga4-add-to-cart"],
  scenario: "product-to-checkout",
  legal: false,
  source: null,
  tracking: {
    platform: "ga4",
    name: "add_to_cart",
    verdict: "pass",
    param: null,
    occurrences: { judged: 1, passed: 1 },
    decidedBy: { scenario: "product-to-checkout", step: 1 },
  },
};

const TRACKING_FAIL: RuleResult = {
  ruleId: "tracking.ga4-currency",
  title: { ar: "عملة حدث الإضافة", en: "add_to_cart carries SAR" },
  status: "fail",
  severity: "blocker",
  reason: null,
  measured: { element: "tracking.ga4-currency", value: 0, as: "matches" },
  expected: { comparison: "equals", value: 1, tolerance: 0 },
  elements: ["tracking.ga4-currency"],
  scenario: "product-to-checkout",
  legal: false,
  source: null,
  tracking: {
    platform: "ga4",
    name: "add_to_cart",
    verdict: "fail_param",
    param: "currency",
    occurrences: { judged: 1, passed: 0 },
    decidedBy: { scenario: "product-to-checkout", step: 1 },
  },
};

const TRACKING: ReportTracking = {
  plan: "meyar.tracking.yaml",
  delivery: "blocked",
  recorded: 2,
  blocked: 2,
  outOfReach: [],
};

/** Two events on the step: a GA4 one with the marker and a hostile string in its parameters. */
const SIGNALS: SignalsFile = {
  notice: SIGNALS_NOTICE,
  steps: [
    {
      scenario: "product-to-checkout",
      step: 1,
      calls: [],
      tracking: [
        {
          platform: "ga4",
          endpoint: "ga4",
          name: "add_to_cart",
          params: { currency: "USD", value: 57.5, item_name: MARKER, note: HOSTILE },
          identifying: ["uid"],
          otherNames: ["sid"],
          consent: "granted",
          delivered: false,
        },
        {
          platform: "meta",
          endpoint: "meta",
          name: "AddToCart",
          params: { currency: "SAR" },
          identifying: ["em"],
          otherNames: [],
          consent: null,
          delivered: false,
        },
      ],
      unreadable: [],
    },
  ],
  results: [
    { ruleId: "tracking.ga4-currency", param: { name: "currency", sent: MARKER, expected: "SAR" } },
  ],
};

function reportWith(extra: Partial<RunReport> = {}): RunReport {
  const results = [TRACKING_PASS, TRACKING_FAIL];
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
    tracking: TRACKING,
    ...extra,
  };
}

describe("report-tracking: the store's text stays in signals.json and report.html", () => {
  let dir: string;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-tracking-"));
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("puts the marker in signals.json and report.html, and nowhere an agent reads (T-S6)", async () => {
    const report = reportWith();
    await writeReports(dir, report, null, SIGNALS);

    const json = fs.readFileSync(path.join(dir, "report.json"), "utf8");
    const signals = fs.readFileSync(path.join(dir, "signals.json"), "utf8");
    const html = fs.readFileSync(path.join(dir, "report.html"), "utf8");

    expect(signals).toContain(MARKER);
    expect(html).toContain(MARKER);

    // The hostile string is escaped in the page and never raw there.
    expect(html).not.toContain(HOSTILE);
    expect(html).toContain("&lt;img src=x onerror=&quot;alert(1)&quot;&gt;");

    expect(json).not.toContain(MARKER);
    expect(json).not.toContain("onerror");
    expect(json).not.toContain("<img");
    // The counts are in report.json; the plan's names are too.
    expect(JSON.parse(json).steps[0].signals.tracking).toEqual(SIGNALS_STEP.tracking);
    expect(JSON.parse(json).tracking).toEqual(TRACKING);
  });

  it("keeps the marker out of the terminal summary and every prompt", () => {
    const report = reportWith();
    const text = formatReport(report);
    expect(text).not.toContain(MARKER);
    expect(text).not.toContain("onerror");

    for (const result of report.results) {
      const prompt = promptFor(result, report) ?? "";
      expect(prompt).not.toContain(MARKER);
      expect(prompt).not.toContain("onerror");
    }
  });

  it("shows the events, the sent value and the deciding occurrence inside the frame", () => {
    const html = renderHtml(reportWith(), { evidence: new Map(), diff: null, signals: SIGNALS });
    expect(html).toContain("Tracking events");
    expect(html).toContain("Values the store sent");
    expect(html).toContain(
      '<bdi dir="ltr">item_name</bdi> = <bdi dir="ltr">MEYAR-STORE-TEXT-param</bdi>',
    );
    // The events and the sent values sit inside the frame, after its label.
    expect(html.indexOf("Taken from the store")).toBeLessThan(html.indexOf("Tracking events"));
    expect(html.indexOf("Values the store sent")).toBeGreaterThan(html.indexOf("Tracking events"));
  });

  it("shows an identifying name as present, never its value", () => {
    const html = renderHtml(reportWith(), { evidence: new Map(), diff: null, signals: SIGNALS });
    expect(html).toContain("uid</bdi>");
    expect(html).toContain("present</span>");
    expect(html).toContain("em</bdi> ");
    // The other names are names only.
    expect(html).toContain("sid</bdi>");
  });

  it("shows the deciding occurrence and the failed parameter's name outside the frame, without the value", () => {
    const html = renderHtml(reportWith(), { evidence: new Map(), diff: null, signals: null });
    expect(html).toContain("Decided by");
    expect(html).toContain("product-to-checkout");
    expect(html).toContain("Parameter");
    expect(html).toContain('<bdi dir="ltr">currency</bdi>');
    expect(html).not.toContain(MARKER);
  });

  it("states the summary line's numbers and the blocked sentence", () => {
    const text = formatReport(reportWith());
    expect(text).toContain(
      "Tracking: 2 events planned, 1 pass, 1 fail, 0 could not test; 2 events recorded, their requests blocked.",
    );
    expect(text).toContain("The requests were blocked, and none reached the platforms.");
  });

  it("states that the requests were sent when the delivery is sent", () => {
    const text = formatReport(reportWith({ tracking: { ...TRACKING, delivery: "sent" } }));
    expect(text).toContain("2 events recorded, their requests sent.");
    expect(text).toContain("The requests were sent to the platforms.");
    expect(text).not.toContain("none reached the platforms");
  });

  it("counts a could-not-test result in the summary", () => {
    const notTested: RuleResult = {
      ...TRACKING_PASS,
      ruleId: "tracking.ga4-purchase",
      status: "could_not_test",
      reason: "not_reachable_order",
    };
    const results = [TRACKING_PASS, notTested];
    const text = formatReport(
      reportWith({ results, counts: countResults(results), score: scoreOf(results) }),
    );
    expect(text).toContain("Tracking: 2 events planned, 1 pass, 0 fail, 1 could not test;");
  });

  it("shows no tracking line when the report has no tracking block", () => {
    const report = reportWith({ tracking: undefined, results: [], counts: countResults([]) });
    expect(formatReport(report)).not.toContain("Tracking:");
  });
});
