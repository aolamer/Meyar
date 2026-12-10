import fs from "node:fs";
import { describe, expect, it } from "vitest";
import {
  ADVISORY_END,
  ADVISORY_START,
  advisoryNotUsedBlock,
  replaceAdvisoryBlock,
} from "../src/report/advisory.js";
import { renderHtml } from "../src/report/html.js";
import type { RunReport } from "../src/run/types.js";

const GOLDEN = new URL("../../../tests/e2e/golden/clean.json", import.meta.url);
const report = JSON.parse(fs.readFileSync(GOLDEN, "utf8")) as RunReport;
const html = renderHtml(report, { evidence: new Map(), diff: null });

const EN_SENTENCE = "The AI layer was not used for this report. No picture was sent to any model.";
const AR_SENTENCE = "لم تُستخدم طبقة الذكاء الاصطناعي في هذا التقرير. لم تُرسل أي صورة إلى أي نموذج.";
const INNER = '<section id="advisory"><p>Model: local. Pictures read: 2.</p></section>';

function count(text: string, needle: string): number {
  return text.split(needle).length - 1;
}

describe("the advisory block in report.html", () => {
  it("is present exactly once, with one start and one end marker", () => {
    expect(count(html, ADVISORY_START)).toBe(1);
    expect(count(html, ADVISORY_END)).toBe(1);
    expect(html.indexOf(ADVISORY_START)).toBeLessThan(html.indexOf(ADVISORY_END));
  });

  it("sits after the results and before the closing body tag", () => {
    const start = html.indexOf(ADVISORY_START);
    expect(start).toBeGreaterThan(html.indexOf('<section class="group"'));
    expect(start).toBeLessThan(html.indexOf("</body>"));
  });

  it("carries the not-used sentence in both languages", () => {
    expect(html).toContain(EN_SENTENCE);
    expect(html).toContain(AR_SENTENCE);
    expect(advisoryNotUsedBlock()).toContain(EN_SENTENCE);
    expect(advisoryNotUsedBlock()).toContain(AR_SENTENCE);
  });

  it("is the whole block with its markers, and the section has the advisory id", () => {
    const block = advisoryNotUsedBlock();
    expect(block.startsWith(`${ADVISORY_START}\n`)).toBe(true);
    expect(block.endsWith(`\n${ADVISORY_END}`)).toBe(true);
    expect(block).toContain('<section id="advisory">');
  });
});

describe("replaceAdvisoryBlock", () => {
  it("leaves every byte before the start marker and after the end marker identical", () => {
    const replaced = replaceAdvisoryBlock(html, INNER);
    expect(replaced).not.toBeNull();
    if (replaced === null) return;
    const before = html.slice(0, html.indexOf(ADVISORY_START));
    const after = html.slice(html.indexOf(ADVISORY_END) + ADVISORY_END.length);
    expect(replaced.startsWith(before)).toBe(true);
    expect(replaced.endsWith(after)).toBe(true);
  });

  it("puts the new inner text between the markers, with one newline on each side", () => {
    const replaced = replaceAdvisoryBlock(html, INNER);
    expect(replaced).toContain(`${ADVISORY_START}\n${INNER}\n${ADVISORY_END}`);
    expect(replaced).not.toContain(EN_SENTENCE);
  });

  it("gives the same result when replacing twice as when replacing once", () => {
    const once = replaceAdvisoryBlock(html, INNER);
    expect(once).not.toBeNull();
    if (once === null) return;
    expect(replaceAdvisoryBlock(once, INNER)).toBe(once);
  });

  it("returns null when there are no markers", () => {
    expect(replaceAdvisoryBlock("<html><body></body></html>", INNER)).toBeNull();
  });

  it("returns null when there are two start markers", () => {
    const doubled = html.replace(
      ADVISORY_END,
      `${ADVISORY_START}\n${ADVISORY_END}\n${ADVISORY_END}`,
    );
    expect(count(doubled, ADVISORY_START)).toBe(2);
    expect(replaceAdvisoryBlock(doubled, INNER)).toBeNull();
  });

  it("returns null when the end marker comes before the start marker", () => {
    const reversed = `${ADVISORY_END}\n${ADVISORY_START}\n`;
    expect(replaceAdvisoryBlock(reversed, INNER)).toBeNull();
  });
});
