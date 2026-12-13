import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { formatReport } from "../src/cli/format.js";
import { normalizeProfile } from "../src/profile.js";
import { renderHtml } from "../src/report/html.js";
import { promptFor } from "../src/report/prompt.js";
import {
  buildSignalsFile,
  SIGNALS_NOTICE,
  type SignalsFile,
  writeSignalsFile,
} from "../src/report/signals-file.js";
import { writeReports } from "../src/report/write.js";
import {
  countResults,
  REPORT_VERSION,
  type RuleResult,
  type RunReport,
  type StepRecord,
  scoreOf,
} from "../src/run/types.js";
import { NOT_KEPT } from "../src/signals/identifying.js";
import type { StepSignals, VisitRecord } from "../src/signals/recorder.js";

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

// Spec 010, T076 (B): signals.json keeps the value of an ordinary product field only; every other is NOT_KEPT.
describe("products in signals.json (T076)", () => {
  const visit: VisitRecord = {
    scenario: "buy",
    step: 1,
    page: "cart",
    openedAtMs: 0,
    consent: "not_asked",
    recordable: true,
    calls: [],
    consoleErrors: 0,
    tracking: [
      {
        platform: "ga4",
        endpoint: "ga4",
        name: "add_to_cart",
        atMs: 1,
        consentSignal: null,
        delivered: false,
        params: {
          currency: "SAR",
          items: [
            {
              item_id: "SKU-1",
              item_name: "Tea",
              price: 9.5,
              item_list_id: "search_results",
              search_term: "coffee",
              coupon: "SAVE10",
              user_id: NOT_KEPT,
            },
          ],
        },
        identifying: [],
        otherNames: [],
      },
    ],
    unreadable: {},
    dropped: { calls: 0, tracking: 0 },
  };

  it("keeps the ordinary product fields, and writes every other with its name and NOT_KEPT", () => {
    const file = buildSignalsFile([visit], []);
    expect(file.steps[0]?.tracking[0]?.params).toEqual({
      currency: "SAR",
      items: [
        {
          item_id: "SKU-1",
          item_name: "Tea",
          price: 9.5,
          item_list_id: "search_results",
          search_term: NOT_KEPT,
          coupon: NOT_KEPT,
          user_id: NOT_KEPT,
        },
      ],
    });
  });

  it("never writes a search word or a coupon into the text of signals.json", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "signals-products-"));
    try {
      const file = buildSignalsFile([visit], []);
      const target = fs.readFileSync(await writeSignalsFile(dir, file), "utf8");
      expect(target).not.toContain("coffee");
      expect(target).not.toContain("SAVE10");
      expect(target).toContain("search_term");
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("writes the Meta products of contents with the same rule", () => {
    const meta = {
      ...visit,
      tracking: [
        {
          ...visit.tracking[0],
          platform: "meta",
          endpoint: "meta",
          name: "AddToCart",
          params: {
            contents: [{ id: "P1", quantity: 1, content_name: "Shirt", search_string: "shirt" }],
          },
        },
      ],
    } as VisitRecord;
    const [event] = buildSignalsFile([meta], []).steps[0]?.tracking ?? [];
    expect(event?.params).toEqual({
      contents: [{ id: "P1", quantity: 1, content_name: "Shirt", search_string: NOT_KEPT }],
    });
  });

  // A plan may ask that the checkout's event holds a coupon. The report says it was there, never which one (FR-073).
  it("writes no coupon and no search word of an event, even when the plan names it, in the list or in a failed value", () => {
    const planned = {
      ...visit,
      tracking: [
        {
          ...visit.tracking[0],
          params: { coupon: "SAVE10", search_term: "coffee", search_string: "", currency: "SAR" },
        },
      ],
    } as VisitRecord;
    const file = buildSignalsFile(
      [planned],
      [
        { ruleId: "tracking.a", param: { name: "coupon", sent: "SAVE10", expected: "SAVE20" } },
        {
          ruleId: "tracking.b",
          param: { name: "items.search_term", sent: "coffee", expected: null },
        },
        { ruleId: "tracking.c", param: { name: "currency", sent: "USD", expected: "SAR" } },
      ],
    );
    expect(file.steps[0]?.tracking[0]?.params).toEqual({
      coupon: NOT_KEPT,
      search_term: NOT_KEPT,
      search_string: "",
      currency: "SAR",
    });
    expect(file.results.map((result) => result.param)).toEqual([
      { name: "coupon", sent: NOT_KEPT, expected: NOT_KEPT },
      { name: "items.search_term", sent: NOT_KEPT, expected: null },
      { name: "currency", sent: "USD", expected: "SAR" },
    ]);
    expect(JSON.stringify(file)).not.toMatch(/SAVE|coffee/u);
  });
});
