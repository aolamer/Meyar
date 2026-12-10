import { createHash } from "node:crypto";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { type LoadedRule, loadPack } from "../src/pack/load.js";
import { normalizeProfile } from "../src/profile.js";
import { esc, renderHtml } from "../src/report/html.js";
import { REGRESSION_TEXT } from "../src/report/text.js";
import { withRegression } from "../src/run/run.js";
import {
  countResults,
  REPORT_VERSION,
  type ResultStatus,
  type RuleResult,
  type RunReport,
  scoreOf,
} from "../src/run/types.js";

const REAL_PACK = path.resolve(import.meta.dirname, "../../../packs/sa-commerce");
const PACK = loadPack(REAL_PACK);

function firstRule(): LoadedRule {
  const rule = PACK.rules[0];
  if (rule === undefined) throw new Error("the pack ships no rule");
  return rule;
}
const PLAIN_RULE = firstRule();

const HOSTILE = `<script>alert(1)</script>"><img src=x onerror=alert(2)>&amp;‮⁧`;
const LONG = "x".repeat(200);

function ruleWithRegression(bugPresent: boolean, from: string = "Dec 2026 checkout"): LoadedRule {
  return {
    ...PLAIN_RULE,
    regression: { from, bugPresent, on: "2026-12-01" },
  };
}

function result(status: ResultStatus, ruleId = "checkout.vat"): RuleResult {
  return {
    ruleId,
    title: { ar: "ضريبة القيمة المضافة تساوي ١٥٪", en: "VAT is 15% of the total" },
    severity: "blocker",
    status,
    reason: null,
    measured: { element: "checkout.total", value: 83, as: "value" },
    expected: { comparison: "equals", value: 83, tolerance: 0.05 },
    elements: ["checkout.total"],
    scenario: "product-to-checkout",
    legal: false,
    source: null,
  };
}

function report(results: RuleResult[]): RunReport {
  return {
    reportVersion: REPORT_VERSION,
    generatedAt: "2026-12-07T10:00:00.000Z",
    tool: { name: "meyar", version: "0.0.0" },
    pack: { id: "sa-commerce", version: "1", currency: "SAR" },
    store: "https://store.example",
    profile: normalizeProfile({ countries: ["SA"] }),
    results,
    steps: [],
    blockedNavigations: [],
    counts: countResults(results),
    score: scoreOf(results),
    timedOut: false,
    evidence: [],
  };
}

function sha256(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

describe("withRegression on a result", () => {
  it("leaves the key out of the result of a rule without a regression note", () => {
    const attached = withRegression(PLAIN_RULE, result("fail"));
    expect("regression" in attached).toBe(false);
    expect(JSON.stringify(attached)).not.toContain("regression");
    expect(JSON.stringify(attached)).toBe(JSON.stringify(result("fail")));
  });

  it("sets doesNotCatch only when the bug is present and the check passed", () => {
    const cases: Array<[boolean, ResultStatus, boolean]> = [
      [true, "pass", true],
      [true, "fail", false],
      [false, "pass", false],
      [false, "fail", false],
    ];
    for (const [bugPresent, status, doesNotCatch] of cases) {
      const attached = withRegression(ruleWithRegression(bugPresent), result(status));
      expect(attached.regression).toEqual({
        from: "Dec 2026 checkout",
        bugPresent,
        on: "2026-12-01",
        doesNotCatch,
      });
    }
  });

  it("never changes the status", () => {
    for (const status of ["pass", "fail", "could_not_test"] as const) {
      const attached = withRegression(ruleWithRegression(true), result(status));
      expect(attached.status).toBe(status);
    }
  });

  it("keeps the result's other fields as they were", () => {
    const base = result("pass");
    const attached = withRegression(ruleWithRegression(true), base);
    const { regression: _ignored, ...rest } = attached;
    expect(rest).toEqual(base);
  });
});

describe("regression note in the HTML card", () => {
  it("shows the origin line on a card that has the note", () => {
    const html = renderHtml(report([withRegression(ruleWithRegression(false), result("fail"))]), {
      evidence: new Map(),
      diff: null,
    });
    expect(html).toContain("Written for a bug found in:");
    expect(html).toContain(esc("Dec 2026 checkout"));
    expect(html).toContain('<p class="meta">');
  });

  it("shows the warning only when the check passed while the bug is marked present", () => {
    const warned = renderHtml(report([withRegression(ruleWithRegression(true), result("pass"))]), {
      evidence: new Map(),
      diff: null,
    });
    expect(warned).toContain(
      "This check passed while the bug is marked as still present: it does not catch the bug it was written for.",
    );
    expect(warned).toContain('<p class="warn">');

    for (const [bugPresent, status] of [
      [true, "fail"],
      [false, "pass"],
    ] as const) {
      const html = renderHtml(
        report([withRegression(ruleWithRegression(bugPresent), result(status))]),
        { evidence: new Map(), diff: null },
      );
      expect(html).toContain("Written for a bug found in:");
      expect(html).not.toContain("does not catch the bug");
    }
  });

  it("escapes a hostile origin line", () => {
    for (const from of [HOSTILE, LONG]) {
      const html = renderHtml(
        report([withRegression(ruleWithRegression(true, from), result("pass"))]),
        { evidence: new Map(), diff: null },
      );
      expect(html).toContain(esc(from));
      expect(html).not.toContain("<script>alert(1)</script>");
      expect(html).not.toContain("<img src=x onerror=alert(2)>");
    }
  });

  it("gives the Arabic lines for the same card", () => {
    const html = renderHtml(report([withRegression(ruleWithRegression(true), result("pass"))]), {
      evidence: new Map(),
      diff: null,
    });
    expect(html).toContain(REGRESSION_TEXT.from.ar);
    expect(html).toContain(REGRESSION_TEXT.doesNotCatch.ar);
  });

  it("renders a card without the note exactly as before this change", () => {
    const html = renderHtml(report([result("fail")]), { evidence: new Map(), diff: null });
    expect(html).not.toContain("Written for a bug found in");
    expect(html).not.toContain("does not catch the bug");
    // The SHA-256 of the page as it was rendered before the regression note existed.
    expect(sha256(html)).toBe("4b4dafade7a1bab02543850acef47f296b7dd7421031219cdad4286eb0702288");
  });
});
