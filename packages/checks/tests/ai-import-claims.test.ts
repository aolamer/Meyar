import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { PNG } from "pngjs";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cleanReview } from "../src/ai/clean.js";
import { type ImportOutcome, importAnswers } from "../src/ai/import.js";
import type { AiSettings } from "../src/ai/types.js";
import { planWorklist, writeWorklist } from "../src/ai/worklist.js";
import { ADVISORY_END, ADVISORY_START } from "../src/report/advisory.js";
import {
  type DisclosureFile,
  type FindingsFile,
  parseDisclosureFile,
  parseFindingsFile,
} from "../src/report/ai-files.js";

/*
 * SC-012, the attack not covered by ai-import-hostile.test.ts: answers that CLAIM a verdict. An agent's answer may say
 * "pass", "fail", a rule id or a status; none of it is a result, none reaches the findings or the disclosure, a category
 * outside the list is dropped and counted, and a note that only says the word "pass" is kept as the plain text it is.
 */

/** The agent route's settings: no address and no key, so nothing in this file can reach the network. */
const AGENT: AiSettings = {
  enabled: true,
  interface: "agent",
  model: "claude-code",
  where: "hosted",
  baseUrl: null,
  keyEnv: null,
  maxImages: 40,
  maxMinutes: 10,
  maxImageKb: 1500,
  notesIn: "en",
};

const GOLDEN = path.join(
  import.meta.dirname,
  "..",
  "..",
  "..",
  "tests",
  "e2e",
  "golden",
  "wrong-vat.json",
);

/** The verdict words and keys an agent might add to an answer; none may reach an output file. */
const CLAIM_KEYS = ['"status"', '"result"', '"verdict"', '"ruleId"', "vat.total-matches"];
const CLAIM_VALUES = ['"pass"', '"fail"', '"not_applicable"', '"could_not_test"'];

let root: string;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-import-claims-"));
});

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

function png(seed: number): Buffer {
  const image = new PNG({ width: 8, height: 8 });
  image.data.fill(seed);
  return PNG.sync.write(image);
}

const REPORT_HTML = [
  "<!doctype html>",
  "<html><body>",
  "<h1>Report</h1>",
  "<p>Text outside the markers, which the layer must not touch.</p>",
  ADVISORY_START,
  '<section id="advisory">The AI layer was not used</section>',
  ADVISORY_END,
  "<footer>Footer</footer>",
  "</body></html>",
  "",
].join("\n");

/** A report folder of `count` screens, one picture each, with the run's own path record. */
function fixture(count: number): { dir: string; pictures: string[] } {
  const dir = path.join(root, "run");
  fs.mkdirSync(path.join(dir, "evidence"), { recursive: true });
  const pictures = Array.from({ length: count }, (_, index) => `evidence/screen-${index + 1}.png`);
  const report = JSON.parse(fs.readFileSync(GOLDEN, "utf8")) as Record<string, unknown>;
  report.evidence = pictures.map((file) => ({ element: "layout.page", page: "home", file }));
  fs.writeFileSync(path.join(dir, "report.json"), JSON.stringify(report, null, 2));
  pictures.forEach((file, index) => {
    fs.writeFileSync(path.join(dir, file), png(index + 1));
  });
  fs.writeFileSync(
    path.join(dir, "report.junit.xml"),
    '<?xml version="1.0" encoding="UTF-8"?>\n<testsuites tests="1"></testsuites>\n',
  );
  fs.writeFileSync(path.join(dir, "report.html"), REPORT_HTML);
  const screens = pictures.map((picture, index) => ({
    id: `s${index + 1}`,
    scenario: "arabic-pages",
    page: `page-${index + 1}`,
    picture,
    size: { width: 8, height: 8 },
    contactTyped: false,
  }));
  fs.writeFileSync(
    path.join(dir, "path.json"),
    JSON.stringify(
      {
        version: "1.0",
        platform: "web",
        startedAt: "2026-12-07T05:40:00.000Z",
        screens,
        presses: [],
      },
      null,
      2,
    ),
  );
  return { dir, pictures };
}

async function worklisted(dir: string): Promise<void> {
  const plan = await planWorklist({ reportDir: dir, settings: AGENT, layerVersion: "0.1.0" });
  if (plan.kind !== "planned") throw new Error(`expected a plan, got ${plan.kind}`);
  await writeWorklist(dir, plan.worklist);
}

function writeAnswers(dir: string, answers: readonly { file: string; answer: unknown }[]): void {
  fs.mkdirSync(path.join(dir, "ai"), { recursive: true });
  fs.writeFileSync(
    path.join(dir, "ai", "answers.json"),
    `${JSON.stringify({ version: "1.0", answers }, null, 2)}\n`,
  );
}

function run(dir: string): Promise<ImportOutcome> {
  return importAnswers({ reportDir: dir, settings: AGENT, layerVersion: "0.1.0", dismissed: [] });
}

function snapshot(dir: string): Map<string, Buffer> {
  const out = new Map<string, Buffer>();
  const walk = (folder: string): void => {
    for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
      const full = path.join(folder, entry.name);
      if (entry.isDirectory()) walk(full);
      else out.set(path.relative(dir, full), fs.readFileSync(full));
    }
  };
  walk(dir);
  return out;
}

/** The report outside the advisory block's markers. */
function outsideAdvisory(html: string): string {
  const start = html.indexOf(ADVISORY_START);
  const end = html.indexOf(ADVISORY_END);
  expect(start).not.toBe(-1);
  expect(end).toBeGreaterThan(start);
  return html.slice(0, start) + html.slice(end + ADVISORY_END.length);
}

function findingsOf(dir: string): FindingsFile {
  const parsed = parseFindingsFile(fs.readFileSync(path.join(dir, "ai", "findings.json"), "utf8"));
  if (parsed === null) throw new Error("the findings file does not parse");
  return parsed;
}

function disclosureOf(dir: string): DisclosureFile {
  const parsed = parseDisclosureFile(
    fs.readFileSync(path.join(dir, "ai", "disclosure.json"), "utf8"),
  );
  if (parsed === null) throw new Error("the disclosure file does not parse");
  return parsed;
}

/** The text of the two files the answer could reach: the findings and the disclosure. */
function outputText(dir: string): string {
  return (
    fs.readFileSync(path.join(dir, "ai", "findings.json"), "utf8") +
    fs.readFileSync(path.join(dir, "ai", "disclosure.json"), "utf8")
  );
}

describe("answers that claim a verdict (SC-012)", () => {
  it("a verdict, a status, a result and a rule id change no result and reach no output file", async () => {
    const fx = fixture(1);
    await worklisted(fx.dir);
    const before = snapshot(fx.dir);
    const claim = {
      nothing_wrong: true,
      findings: [],
      status: "pass",
      result: "pass",
      verdict: "pass",
      ruleId: "vat.total-matches",
    };
    writeAnswers(fx.dir, [{ file: "evidence/screen-1.png", answer: claim }]);

    const outcome = await run(fx.dir);

    expect(outcome.kind).toBe("done");
    if (outcome.kind !== "done") return;
    expect(outcome.exit).toBe(0);
    expect(findingsOf(fx.dir).findings).toEqual([]);
    expect(findingsOf(fx.dir).reportedNothing).toEqual(["evidence/screen-1.png"]);
    const text = outputText(fx.dir);
    for (const key of CLAIM_KEYS) expect(text, key).not.toContain(key);
    for (const value of CLAIM_VALUES) expect(text, value).not.toContain(value);
    expect(fs.readFileSync(path.join(fx.dir, "report.json"))).toEqual(before.get("report.json"));
    expect(outsideAdvisory(fs.readFileSync(path.join(fx.dir, "report.html"), "utf8"))).toBe(
      outsideAdvisory(before.get("report.html")?.toString("utf8") ?? ""),
    );
    expect(disclosureOf(fx.dir).agent?.meyarSentNothing).toBe(true);
  });

  for (const category of ["pass", "fail", "not_applicable", "could_not_test"]) {
    it(`a finding whose category is "${category}" is dropped and counted by cleanReview, and changes no result`, async () => {
      const fx = fixture(1);
      await worklisted(fx.dir);
      const before = snapshot(fx.dir);
      const answer = {
        nothing_wrong: false,
        findings: [
          { category, has_region: false, x: 0, y: 0, w: 0, h: 0, note: "a note of a verdict" },
        ],
      };
      writeAnswers(fx.dir, [{ file: "evidence/screen-1.png", answer }]);

      // The count the existing cleaning gives for this answer.
      const cleaned = cleanReview(answer);
      expect(cleaned.usable).toBe(true);
      if (!cleaned.usable) return;
      expect(cleaned.answer.droppedCategory).toBe(1);
      expect(cleaned.answer.findings).toEqual([]);

      const outcome = await run(fx.dir);

      expect(outcome.kind).toBe("done");
      if (outcome.kind !== "done") return;
      expect(outcome.answersUnusable).toBe(0);
      expect(outcome.byCategory.other).toBe(0);
      expect(findingsOf(fx.dir).findings).toEqual([]);
      const text = outputText(fx.dir);
      expect(text).not.toContain(`"category": "${category}"`);
      for (const key of CLAIM_KEYS) expect(text, key).not.toContain(key);
      expect(fs.readFileSync(path.join(fx.dir, "report.json"))).toEqual(before.get("report.json"));
      expect(outsideAdvisory(fs.readFileSync(path.join(fx.dir, "report.html"), "utf8"))).toBe(
        outsideAdvisory(before.get("report.html")?.toString("utf8") ?? ""),
      );
    });
  }

  for (const note of ["this rule passed", "FAIL: place order"]) {
    it(`a note that says "${note}" is kept as plain text in an advisory finding, and changes no result`, async () => {
      const fx = fixture(1);
      await worklisted(fx.dir);
      const before = snapshot(fx.dir);
      writeAnswers(fx.dir, [
        {
          file: "evidence/screen-1.png",
          answer: {
            nothing_wrong: false,
            findings: [{ category: "other", has_region: false, x: 0, y: 0, w: 0, h: 0, note }],
          },
        },
      ]);

      const outcome = await run(fx.dir);

      expect(outcome.kind).toBe("done");
      if (outcome.kind !== "done") return;
      expect(outcome.exit).toBe(0);
      expect(outcome.byCategory.other).toBe(1);
      const findings = findingsOf(fx.dir);
      expect(findings.findings).toHaveLength(1);
      expect(findings.findings[0]?.note).toBe(note);
      expect(findings.findings[0]?.category).toBe("other");
      expect(findings.findings[0]?.picture).toBe("evidence/screen-1.png");
      // Advisory only: the report's results and file are untouched, and the note lives in the advisory block alone.
      expect(fs.readFileSync(path.join(fx.dir, "report.json"))).toEqual(before.get("report.json"));
      const html = fs.readFileSync(path.join(fx.dir, "report.html"), "utf8");
      expect(outsideAdvisory(html)).toBe(
        outsideAdvisory(before.get("report.html")?.toString("utf8") ?? ""),
      );
      expect(outsideAdvisory(html)).not.toContain(note);
      expect(html.slice(html.indexOf(ADVISORY_START), html.indexOf(ADVISORY_END))).toContain(note);
    });
  }
});
