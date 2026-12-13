import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { formatReport } from "../src/cli/format.js";
import { normalizeProfile } from "../src/profile.js";
import { groupDiffEntries } from "../src/report/diff.js";
import { renderHtml } from "../src/report/html.js";
import { renderJunit } from "../src/report/junit.js";
import { promptFor } from "../src/report/prompt.js";
import { SIGNALS_NOTICE, type SignalsFile } from "../src/report/signals-file.js";
import { describeResult } from "../src/report/text.js";
import { writeReports } from "../src/report/write.js";
import {
  type ChainLine,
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

// Spec 010, T036 (FR-041): how many accounts received the deciding occurrence's event, in both languages.
describe("report-tracking: the number of accounts (T036, FR-041)", () => {
  function withAccounts(accounts: number): RuleResult {
    return {
      ...TRACKING_PASS,
      tracking: {
        platform: "ga4",
        name: "add_to_cart",
        verdict: "pass",
        param: null,
        occurrences: { judged: 1, passed: 1 },
        decidedBy: { scenario: "product-to-checkout", step: 1 },
        accounts,
      },
    };
  }

  it("says in English how many accounts, each counted on its own", () => {
    expect(describeResult(withAccounts(2), "SAR", "en")).toContain(
      "Sent to 2 accounts; each is counted on its own",
    );
  });

  it("says it in Arabic with the right plural for 2, for 3 to 10, and for 11 and more", () => {
    expect(describeResult(withAccounts(2), "SAR", "ar")).toContain(
      "أُرسل إلى حسابين؛ يُحسب كل حساب وحده",
    );
    expect(describeResult(withAccounts(3), "SAR", "ar")).toContain(
      "أُرسل إلى 3 حسابات؛ يُحسب كل حساب وحده",
    );
    expect(describeResult(withAccounts(10), "SAR", "ar")).toContain(
      "أُرسل إلى 10 حسابات؛ يُحسب كل حساب وحده",
    );
    expect(describeResult(withAccounts(11), "SAR", "ar")).toContain(
      "أُرسل إلى 11 حسابًا؛ يُحسب كل حساب وحده",
    );
  });

  it("says an event was sent, or not, and never that it is on the page", () => {
    const of = (value: number): RuleResult => ({
      ...TRACKING_PASS,
      measured: { element: "tracking.ga4", as: "present", value },
      expected: { comparison: "equals", value: 1, tolerance: 0 },
    });
    expect(describeResult(of(1), "SAR", "en")).toEqual(["sent, as planned"]);
    expect(describeResult(of(0), "SAR", "en")).toEqual(["what was planned was not sent"]);
    expect(describeResult(of(1), "SAR", "ar").join()).not.toContain("الصفحة");
  });

  it("says nothing about accounts for one account, or none", () => {
    const one = describeResult(TRACKING_PASS, "SAR", "en");
    expect(one.join("\n")).not.toContain("accounts");
    expect(describeResult(withAccounts(2), "SAR", "en")).toHaveLength(one.length + 1);
  });

  it("puts the same sentence in the report's HTML, beside the event's other facts", () => {
    const html = renderHtml(reportWith({ results: [withAccounts(2), TRACKING_FAIL] }), {
      evidence: new Map(),
      diff: null,
      signals: null,
    });
    expect(html).toContain("Sent to 2 accounts; each is counted on its own");
    expect(html).toContain("أُرسل إلى حسابين؛ يُحسب كل حساب وحده");
  });
});

// Spec 010, T080 (US7, FR-054, FR-056): a chain's links in the report, the terminal, JUnit and the prompts.
const CHAIN_ID = "bought-from-search";
const CHAIN_SCENARIO = "product-to-checkout";

const LINK_PASS: RuleResult = {
  ruleId: `tracking.${CHAIN_ID}.add_to_cart`,
  title: { ar: "الإضافة إلى السلة بعد البحث", en: "add_to_cart after a search" },
  status: "pass",
  severity: "advice",
  reason: null,
  measured: null,
  expected: null,
  elements: [],
  scenario: CHAIN_SCENARIO,
  legal: false,
  source: null,
  tracking: {
    platform: "ga4",
    name: "add_to_cart",
    verdict: "pass",
    param: null,
    occurrences: { judged: 1, passed: 1 },
    decidedBy: { scenario: CHAIN_SCENARIO, step: 1 },
    chain: CHAIN_ID,
  },
};

const LINK_FAIL: RuleResult = {
  ruleId: `tracking.${CHAIN_ID}.begin_checkout`,
  title: { ar: "بدء الدفع بعد البحث", en: "begin_checkout after a search" },
  status: "fail",
  severity: "blocker",
  reason: null,
  measured: null,
  expected: null,
  elements: [],
  scenario: CHAIN_SCENARIO,
  legal: false,
  source: null,
  tracking: {
    platform: "ga4",
    name: "begin_checkout",
    verdict: "chain_missing",
    param: "items.item_list_id",
    occurrences: { judged: 1, passed: 0 },
    decidedBy: { scenario: CHAIN_SCENARIO, step: 2 },
    chain: CHAIN_ID,
  },
};

const LINK_NOT_STARTED: RuleResult = {
  ruleId: `tracking.${CHAIN_ID}.purchase`,
  title: { ar: "الشراء بعد البحث", en: "purchase after a search" },
  status: "could_not_test",
  severity: "blocker",
  reason: "chain_not_started",
  measured: null,
  expected: null,
  elements: [],
  scenario: CHAIN_SCENARIO,
  legal: false,
  source: null,
  tracking: {
    platform: "ga4",
    name: "purchase",
    verdict: null,
    param: null,
    occurrences: { judged: 0, passed: 0 },
    decidedBy: null,
    chain: CHAIN_ID,
  },
};

const LINK_ORDER: RuleResult = { ...LINK_NOT_STARTED, reason: "not_reachable_order" };

const CHAIN_LINES: readonly ChainLine[] = [
  { id: CHAIN_ID, first: "select_item", links: ["add_to_cart", "begin_checkout", "purchase"] },
];

function chainReport(results: RuleResult[]): RunReport {
  return reportWith({
    tracking: { ...TRACKING, chains: CHAIN_LINES },
    results,
    counts: countResults(results),
    score: scoreOf(results),
  });
}

describe("report-tracking: a chain as one line of links (T080)", () => {
  const report = chainReport([LINK_PASS, LINK_FAIL, LINK_NOT_STARTED]);
  const LINE =
    "select_item → add_to_cart pass → begin_checkout fail (items.item_list_id): the detail is missing from this event → purchase could not test";

  it("shows the links in the HTML, in the plan's order, in both languages", () => {
    const html = renderHtml(report, { evidence: new Map(), diff: null, signals: null });
    expect(html).toContain(LINE);
    expect(html).toContain("المعلومة غائبة من هذا الحدث");
    expect(html).toContain("فشل");
  });

  it("writes the same chain as one plain line in the terminal", () => {
    const text = formatReport(report);
    expect(text).toContain(`${CHAIN_ID}: ${LINE}`);
  });

  it("keeps each failed link as a JUnit test case with its sentence and the detail's name", () => {
    const junit = renderJunit(report);
    expect(junit).toContain(`name="tracking.${CHAIN_ID}.begin_checkout `);
    expect(junit).toContain("the detail is missing from this event (items.item_list_id)");
    expect(junit).not.toContain("null");
  });

  it("prints no null in any writer for a failed link that has no measured value", () => {
    expect(formatReport(report)).not.toContain("null");
    expect(renderJunit(report)).not.toContain("null");
    expect(promptFor(LINK_FAIL, report) ?? "").not.toContain("null");
  });

  it("names the event that lost the detail, the first event, and the payment step, with no generic line", () => {
    const prompt = promptFor(LINK_FAIL, report) ?? "";
    expect(prompt).toContain("begin_checkout");
    expect(prompt).toContain("items.item_list_id");
    expect(prompt).toContain("select_item");
    expect(prompt).toContain("payment page");
    expect(prompt).not.toContain("Find where this project computes or shows that value");
  });

  it("says a chain that did not start says nothing about the later events", () => {
    const prompt = promptFor(LINK_NOT_STARTED, report) ?? "";
    expect(prompt).toContain("says nothing about the later events");
    expect(prompt).toContain("select_item");
  });

  it("says a run never reaches the order page, and names no command that does not exist yet", () => {
    const orderReport = chainReport([LINK_ORDER]);
    const html = renderHtml(orderReport, { evidence: new Map(), diff: null, signals: null });
    expect(html).toContain("A run never reaches the order page");
    expect(promptFor(LINK_ORDER, orderReport) ?? "").toContain("never reaches the order page");
    expect(promptFor(LINK_ORDER, orderReport) ?? "").not.toContain("meyar watch");
    expect(html).not.toContain("meyar watch");
  });

  it("compares a link with an earlier report like any tracking event", () => {
    const grouped = groupDiffEntries([
      {
        ruleId: LINK_FAIL.ruleId,
        title: LINK_FAIL.title,
        change: "regressed",
        from: "pass",
        to: "fail",
      },
    ]);
    expect(grouped.tracking).toHaveLength(1);
    expect(grouped.rules).toHaveLength(0);
  });
});
