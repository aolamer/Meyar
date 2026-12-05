import { describe, expect, it } from "vitest";
import {
  DECIDED_BY_MEANINGS,
  DECIDED_BY_WORDS,
  formatCost,
  formatDuration,
  LIMIT_WORDS,
  NOT_LEGAL_ADVICE,
  PAYMENT_OUTCOME_WORDS,
  REASON_WORDS,
  SEVERITY_WORDS,
  STATUS_WORDS,
  UI_LABELS,
  VERDICT_MEANINGS,
  VERDICT_WORDS,
} from "../src/report/messages.js";
import { type BilingualText, PAYMENT_OUTCOMES, REASON_CODES } from "../src/report/model.js";

function expectBilingual(text: BilingualText): void {
  expect(text.ar.trim().length).toBeGreaterThan(0);
  expect(text.en.trim().length).toBeGreaterThan(0);
}

describe("report wording", () => {
  it("says what each reason code means and what the developer can do, in both languages", () => {
    for (const code of REASON_CODES) {
      const words = REASON_WORDS[code];
      expectBilingual(words.meaning);
      expectBilingual(words.action);
    }
  });

  it("words every status, severity, verdict and payment outcome", () => {
    for (const text of [
      ...Object.values(STATUS_WORDS),
      ...Object.values(SEVERITY_WORDS),
      ...Object.values(VERDICT_WORDS),
      ...Object.values(VERDICT_MEANINGS),
      ...Object.values(LIMIT_WORDS),
      ...PAYMENT_OUTCOMES.map((outcome) => PAYMENT_OUTCOME_WORDS[outcome]),
    ]) {
      expectBilingual(text);
    }
  });

  it("says decided by code and judged by AI in plain words", () => {
    expect(DECIDED_BY_WORDS.code.en).toBe("Decided by code");
    expect(DECIDED_BY_WORDS.model.en).toBe("Judged by AI");
    expect(DECIDED_BY_MEANINGS.code.en).toContain("same every run");
    expect(DECIDED_BY_MEANINGS.model.en).toContain("can be wrong");
    expectBilingual(DECIDED_BY_MEANINGS.code);
    expectBilingual(DECIDED_BY_MEANINGS.model);
  });

  it("states that the report is not legal advice in both languages", () => {
    expect(NOT_LEGAL_ADVICE.en).toContain("not legal advice");
    expect(NOT_LEGAL_ADVICE.ar).toContain("ليس استشارة قانونية");
  });

  it("has a non-empty label for every interface word", () => {
    for (const label of Object.values(UI_LABELS)) {
      expectBilingual(label);
    }
  });
});

describe("formatDuration and formatCost", () => {
  it("writes the duration in minutes and seconds", () => {
    expect(formatDuration(125.4)).toEqual({ ar: "2 دقيقة و5 ثانية", en: "2 min 5 s" });
    expect(formatDuration(0)).toEqual({ ar: "0 دقيقة و0 ثانية", en: "0 min 0 s" });
  });

  it("labels cost as an estimate that is not a bill", () => {
    expect(formatCost(1.25).en).toBe("US$1.25 (estimate, not a bill)");
    expect(formatCost(0.004).en).toBe("under US$0.01 (estimate, not a bill)");
    expect(formatCost(0).en).toBe("US$0.00 (estimate, not a bill)");
    expect(formatCost(1.25).ar).toContain("تقدير");
  });
});
