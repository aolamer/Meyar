import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { formatReport } from "../src/cli/format.js";
import { normalizeProfile } from "../src/profile.js";
import { diffReports, parsePreviousReport } from "../src/report/diff.js";
import { renderHtml } from "../src/report/html.js";
import { renderJunit } from "../src/report/junit.js";
import { NOT_CHOSEN_TEXT, NOT_COMPARED_TEXT, partialText } from "../src/report/text.js";
import { writeReports } from "../src/report/write.js";
import type { Choice } from "../src/run/choice.js";
import {
  countResults,
  REPORT_VERSION,
  type RuleResult,
  type RunReport,
  scoreOf,
} from "../src/run/types.js";

const HOSTILE = '<img src=x onerror="alert(1)">';

function result(fields: Partial<RuleResult> & Pick<RuleResult, "ruleId" | "status">): RuleResult {
  return {
    title: { ar: "عنوان القاعدة", en: "A rule title" },
    severity: "blocker",
    reason: null,
    measured: null,
    expected: null,
    elements: [],
    scenario: null,
    legal: false,
    source: null,
    ...fields,
  };
}

const VAT_FAIL = result({
  ruleId: "checkout.vat",
  status: "fail",
  title: { ar: "ضريبة القيمة المضافة تساوي ١٥٪", en: "VAT is 15% of the total" },
});
const TOTALS_PASS = result({ ruleId: "checkout.totals", status: "pass" });
const RETURNS_PASS = result({ ruleId: "trust.returns", status: "pass" });

const PART: Choice = {
  kind: "part",
  areas: ["checkout"],
  scenarios: [],
  rules: ["trust.returns"],
  source: "option",
};
const ALL: Choice = { kind: "all", areas: [], scenarios: [], rules: [], source: "option" };
const PARTIAL_EN = "partial: checkout, trust.returns";
const PARTIAL_AR = "جزئي: checkout، trust.returns";

function report(results: RuleResult[], extra: Partial<RunReport> = {}): RunReport {
  return {
    reportVersion: REPORT_VERSION,
    generatedAt: "2026-12-13T10:30:00.000Z",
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
    steps: [],
    blockedNavigations: [],
    counts: countResults(results),
    score: scoreOf(results),
    timedOut: false,
    evidence: [],
    ...extra,
  };
}

const NO_PHOTOS = new Map<string, Uint8Array>();
const htmlOf = (run: RunReport): string =>
  renderHtml(run, { evidence: NO_PHOTOS, diff: null, signals: null });

describe("a part report says partial beside its result (FR-015)", () => {
  const part = report([VAT_FAIL, TOTALS_PASS, RETURNS_PASS], { choice: PART });

  it("puts partial and the names in the HTML title and beside the score", () => {
    const html = htmlOf(part);
    expect(html).toContain(`<title>Meyar · معيار · ${PARTIAL_EN} · ${PARTIAL_AR}</title>`);
    expect(html).toContain('<p class="warn">');
    expect(html).toContain(PARTIAL_EN);
  });

  it("puts partial and the names in the JUnit suite name", () => {
    expect(renderJunit(part)).toContain(`<testsuites name="meyar ${PARTIAL_EN}"`);
  });

  it("writes the choice in the JUnit property beside the score", () => {
    expect(renderJunit(part)).toContain(`<property name="choice" value="${PARTIAL_EN}"/>`);
  });

  it("changes nothing for a run that checked everything, not one byte", () => {
    const everything = report([VAT_FAIL, TOTALS_PASS, RETURNS_PASS], { choice: ALL });
    const plain = report([VAT_FAIL, TOTALS_PASS, RETURNS_PASS]);
    expect(htmlOf(everything)).toBe(htmlOf(plain));
    expect(renderJunit(everything)).toBe(renderJunit(plain));
  });

  it("names the first five choices and says how many more there are", () => {
    const many: Choice = {
      kind: "part",
      areas: ["a1", "a2", "a3", "a4", "a5", "a6", "a7"],
      scenarios: [],
      rules: [],
      source: "option",
    };
    expect(partialText(many)).toEqual({
      en: "partial: a1, a2, a3, a4, a5 and 2 more",
      ar: "جزئي: a1، a2، a3، a4، a5 و2 أخرى",
    });
    expect(partialText(ALL)).toBeNull();
    expect(partialText(undefined)).toBeNull();
  });
});

describe("notChosen is listed apart and outside every result (FR-015)", () => {
  const run = report([VAT_FAIL, TOTALS_PASS], {
    choice: { ...PART, rules: [] },
    notChosen: ["trust.returns", "tracking.ga4-add-to-cart"],
  });

  it("lists the checks not chosen in a closed part of the HTML, with the sentence", () => {
    const html = htmlOf(run);
    expect(html).toContain('<details class="not-chosen">');
    expect(html).not.toContain('<details class="not-chosen" open');
    expect(html).toContain('<code dir="ltr">trust.returns</code>');
    expect(html).toContain('<code dir="ltr">tracking.ga4-add-to-cart</code>');
    expect(html).toContain(NOT_CHOSEN_TEXT.sentence.en);
    expect(html).toContain(NOT_CHOSEN_TEXT.sentence.ar);
  });

  it("is not a result: no JUnit test and no score change", () => {
    expect(renderJunit(run)).not.toContain("trust.returns");
    expect(run.score).toBe(scoreOf([VAT_FAIL, TOTALS_PASS]));
    expect(run.counts).toEqual(countResults([VAT_FAIL, TOTALS_PASS]));
  });

  it("gives the terminal one line with the count", () => {
    expect(NOT_CHOSEN_TEXT.line(2).en).toContain("2");
    expect(NOT_CHOSEN_TEXT.line(2).en).toContain("not checked in this run");
  });

  it("writes notChosen and choice into report.json as they are", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-choice-"));
    try {
      await writeReports(dir, run, null);
      const written = JSON.parse(fs.readFileSync(path.join(dir, "report.json"), "utf8")) as {
        choice: Choice;
        notChosen: string[];
      };
      expect(written.choice.kind).toBe("part");
      expect(written.notChosen).toEqual(["trust.returns", "tracking.ga4-add-to-cart"]);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("comparison covers only rules decided in both runs (FR-015)", () => {
  const earlier = report([VAT_FAIL, TOTALS_PASS, RETURNS_PASS]);
  const earlierText = JSON.stringify(earlier);
  const partNow = report([VAT_FAIL, TOTALS_PASS], { choice: { ...PART, rules: [] } });

  it("a rule missing from a part run is not compared, never fixed, new or gone", () => {
    const diff = diffReports(parsePreviousReport("r.json", earlierText), partNow);
    expect(diff.entries).toEqual([]);
    expect(diff.notComparedCount).toBe(1);
    expect(diff.scoreChange).toBeNull();
  });

  it("a rule missing from an earlier part run is not compared either", () => {
    const partBefore = JSON.stringify(partNow);
    const diff = diffReports(parsePreviousReport("p.json", partBefore), earlier);
    expect(diff.entries).toEqual([]);
    expect(diff.notComparedCount).toBe(1);
  });

  it("still names new and gone rules between two full runs", () => {
    const diff = diffReports(parsePreviousReport("r.json", earlierText), report([VAT_FAIL]));
    expect(diff.notComparedCount).toBe(0);
    expect(diff.entries.map((entry) => entry.change).sort()).toEqual(["removed", "removed"]);
  });

  it("says the count once in the HTML comparison", () => {
    const diff = diffReports(parsePreviousReport("r.json", earlierText), partNow);
    const html = renderHtml(partNow, { evidence: NO_PHOTOS, diff, signals: null });
    expect(html.split(NOT_COMPARED_TEXT(1).en).length - 1).toBe(1);
    expect(html).toContain(NOT_COMPARED_TEXT(1).ar);
  });
});

describe("names from a project file are escaped (FR-015, trap)", () => {
  const hostile: Choice = {
    kind: "part",
    areas: [HOSTILE],
    scenarios: [],
    rules: [],
    source: "option",
  };
  const run = report([VAT_FAIL], { choice: hostile, notChosen: [HOSTILE] });

  it("escapes the choice and the not-chosen ids in HTML and JUnit", () => {
    const html = htmlOf(run);
    const junit = renderJunit(run);
    expect(html).not.toContain("<img src=x");
    expect(junit).not.toContain("<img src=x");
    expect(junit).toContain("&lt;img src=x");
  });
});

describe("the terminal summary of a part (FR-015)", () => {
  const part = report([VAT_FAIL, TOTALS_PASS], { choice: PART, notChosen: ["trust.returns"] });

  it("says partial beside the score and counts what was not chosen", () => {
    const text = formatReport(part, null);
    const line = text.split("\n").find((item) => item.includes("· score"));
    expect(line).toContain(PARTIAL_EN);
    expect(text).toContain(NOT_CHOSEN_TEXT.line(1).en);
  });

  it("compares no score with a full run, and counts what was not compared", () => {
    const full = JSON.stringify(report([VAT_FAIL, TOTALS_PASS, RETURNS_PASS]));
    const text = formatReport(part, diffReports(parsePreviousReport("r.json", full), part));
    expect(text).toContain("Since the run of");
    expect(text).not.toMatch(/score \d+ → \d+/u);
    expect(text).toContain(NOT_COMPARED_TEXT(1).en);
  });

  it("is the same text as before for a run that checked everything", () => {
    const results = [VAT_FAIL, TOTALS_PASS];
    expect(formatReport(report(results, { choice: ALL, notChosen: [] }), null)).toBe(
      formatReport(report(results), null),
    );
  });
});
