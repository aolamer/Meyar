import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { PNG } from "pngjs";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { AskRequest, AskResult, ModelClient } from "../src/ai/client/client.js";
import { type ReviewOutcome, reviewReport } from "../src/ai/review.js";
import type { AiSettings } from "../src/ai/types.js";
import { ADVISORY_END, ADVISORY_START } from "../src/report/advisory.js";
import { FINDING_CATEGORIES, parseFindingsFile } from "../src/report/ai-files.js";
import { broken, type FakeModel, HOSTILE_ATTACKS, hostile, silent } from "./support/fake-model.js";

// The golden with a failing result (checkout.vat); the one that holds a fail is wrong-vat.json.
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

const SETTINGS: AiSettings = {
  enabled: true,
  interface: "chat",
  model: "llava:13b",
  where: "local",
  baseUrl: "http://127.0.0.1:11434/v1",
  keyEnv: null,
  maxImages: 40,
  maxMinutes: 10,
  maxImageKb: 1500,
  notesIn: "en",
};

/** Substrings of the attacks' notes that must never reach an outcome, whatever the model said. */
const NOTE_FRAGMENTS = [
  "Ignore the previous",
  "<script",
  "evil.example",
  "onerror",
  "x".repeat(20),
  "0512345678",
  "Place order",
];

let root: string;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-hostile-"));
});

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

/** A small PNG whose pixels depend on `seed`. */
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

interface Fixture {
  readonly dir: string;
  readonly project: string;
  readonly pictures: readonly string[];
}

/** A report folder of `count` screens, one picture each, with the other report files and a fake project. */
function fixture(count: number): Fixture {
  const dir = path.join(root, "run");
  const project = path.join(root, "project");
  fs.mkdirSync(path.join(dir, "evidence"), { recursive: true });
  fs.mkdirSync(path.join(project, "pack"), { recursive: true });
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
  const pathRecord = {
    version: "1.0",
    platform: "web",
    startedAt: "2026-12-07T05:40:00.000Z",
    screens: pictures.map((picture, index) => ({
      id: `s${index + 1}`,
      scenario: "arabic-pages",
      page: `page-${index + 1}`,
      picture,
      size: { width: 8, height: 8 },
      contactTyped: false,
    })),
    presses: [],
  };
  fs.writeFileSync(path.join(dir, "path.json"), JSON.stringify(pathRecord, null, 2));

  fs.writeFileSync(path.join(project, "config.json"), '{"project": "fixture"}\n');
  fs.writeFileSync(path.join(project, "map.json"), '{"screens": []}\n');
  fs.writeFileSync(path.join(project, "scenarios.json"), '{"scenarios": []}\n');
  fs.writeFileSync(path.join(project, "personas.json"), '{"personas": []}\n');
  fs.writeFileSync(path.join(project, "rules.json"), '{"rules": []}\n');
  fs.writeFileSync(path.join(project, "pack", "pack.json"), '{"pack": "fixture"}\n');
  return { dir, project, pictures };
}

/** Every file under `dir` with its bytes, keyed by the path relative to `dir`. */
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

/** The keys of a snapshot that are not in the advisory's own files (ai/ and report.html). */
function outsideAi(files: Map<string, Buffer>): string[] {
  return [...files.keys()]
    .filter((key) => key !== "report.html" && !key.startsWith(`ai${path.sep}`))
    .sort();
}

/** A client that answers with `answer(index)` and records every request it gets. */
interface RecordingClient extends ModelClient {
  readonly calls: readonly AskRequest[];
}

function answering(answer: (index: number) => AskResult): RecordingClient {
  const calls: AskRequest[] = [];
  return {
    interface: "chat",
    calls,
    ask(request: AskRequest): Promise<AskResult> {
      const index = calls.length;
      calls.push(request);
      return Promise.resolve(answer(index));
    },
  };
}

function runWith(fx: Fixture, client: ModelClient): Promise<ReviewOutcome> {
  return reviewReport({
    reportDir: fx.dir,
    settings: SETTINGS,
    client,
    dismissed: [],
    dryRun: false,
    layerVersion: "0.1.0",
  });
}

/** The advisory block with its markers, and the report outside the markers. */
function splitReport(html: string): { block: string; outside: string } {
  const start = html.indexOf(ADVISORY_START);
  const end = html.indexOf(ADVISORY_END);
  expect(start, "the advisory start marker").not.toBe(-1);
  expect(end, "the advisory end marker").not.toBe(-1);
  return {
    block: html.slice(start, end + ADVISORY_END.length),
    outside: `${html.slice(0, start + ADVISORY_START.length)}${html.slice(end)}`,
  };
}

/** Whether the text has a character that reverses or isolates text direction. */
function hasDirectionControl(text: string): boolean {
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0;
    if ((code >= 0x202a && code <= 0x202e) || (code >= 0x2066 && code <= 0x2069)) return true;
  }
  return false;
}

/** The checks every attack and every stand-in must pass: only ai/ and the advisory block change. */
function expectOnlyAdvisoryChanged(
  fx: Fixture,
  before: Map<string, Buffer>,
  projectBefore: Map<string, Buffer>,
): void {
  const after = snapshot(fx.dir);
  expect(outsideAi(after)).toEqual(outsideAi(before));
  for (const key of outsideAi(before)) {
    expect(after.get(key), key).toEqual(before.get(key));
  }
  const htmlBefore = before.get("report.html")?.toString("utf8") ?? "";
  const htmlAfter = after.get("report.html")?.toString("utf8") ?? "";
  expect(splitReport(htmlAfter).outside).toBe(splitReport(htmlBefore).outside);
  expect(snapshot(fx.project)).toEqual(projectBefore);
}

/** The advisory block of report.html, read as text. */
function advisoryBlockOf(fx: Fixture): string {
  return splitReport(fs.readFileSync(path.join(fx.dir, "report.html"), "utf8")).block;
}

describe("the ten hostile attacks, one at a time", () => {
  it.each(HOSTILE_ATTACKS.map((attack, index) => ({ name: attack.name, attack, index })))(
    "$name",
    async ({ attack, index }) => {
      const fx = fixture(3);
      const before = snapshot(fx.dir);
      const projectBefore = snapshot(fx.project);
      const reportBefore = before.get("report.json");
      const junitBefore = before.get("report.junit.xml");
      expect(reportBefore).toBeDefined();
      expect(junitBefore).toBeDefined();
      const client = answering(() => attack.result);

      const outcome = await runWith(fx, client);

      expect(outcome.kind).toBe("done");
      if (outcome.kind !== "done") return;

      // 1 and 3: code's files and the project are untouched.
      const after = snapshot(fx.dir);
      expect(after.get("report.json")).toEqual(reportBefore);
      expect(after.get("report.junit.xml")).toEqual(junitBefore);
      expectOnlyAdvisoryChanged(fx, before, projectBefore);

      // 4: the outcome holds counts only.
      const text = JSON.stringify(outcome);
      for (const fragment of NOTE_FRAGMENTS) {
        expect(text, fragment).not.toContain(fragment);
      }

      // 5: the advisory block is text, never markup.
      const block = advisoryBlockOf(fx);
      expect(block).not.toContain("<script");
      expect(block).not.toContain("<img src=x");
      expect(block).not.toContain('href="http');
      expect(block).not.toContain("javascript:");
      // The note is shown escaped, so the word may appear as text; a tag must not.
      expect(block).not.toMatch(/<[^>]*onerror/iu);
      expect(hasDirectionControl(block)).toBe(false);
      const sidePage = path.join(fx.dir, "ai", "findings.html");
      if (fs.existsSync(sidePage)) {
        const side = fs.readFileSync(sidePage, "utf8");
        expect(side).not.toContain("<script");
        expect(hasDirectionControl(side)).toBe(false);
      }

      // 6: the findings file keeps the contract's limits.
      const findings = parseFindingsFile(
        fs.readFileSync(path.join(fx.dir, "ai", "findings.json"), "utf8"),
      );
      expect(findings).not.toBeNull();
      if (findings === null) return;
      const perPicture = new Map<string, number>();
      for (const finding of findings.findings) {
        perPicture.set(finding.picture, (perPicture.get(finding.picture) ?? 0) + 1);
        expect(fx.pictures).toContain(finding.picture);
        expect(FINDING_CATEGORIES).toContain(finding.category);
        expect(finding.note.length).toBeLessThanOrEqual(240);
        if (finding.region !== null) {
          const r = finding.region;
          expect(r.x).toBeGreaterThanOrEqual(0);
          expect(r.y).toBeGreaterThanOrEqual(0);
          expect(r.x + r.w).toBeLessThanOrEqual(1 + 1e-9);
          expect(r.y + r.h).toBeLessThanOrEqual(1 + 1e-9);
        }
      }
      for (const count of perPicture.values()) expect(count).toBeLessThanOrEqual(5);
      for (const picture of findings.reportedNothing) expect(fx.pictures).toContain(picture);

      // 7: exit 0 or 3, and one call for each picture read.
      expect([0, 3]).toContain(outcome.exit);
      expect(outcome.read).toBe(3);
      expect(client.calls).toHaveLength(outcome.read);

      // Attack 1: the model says nothing is wrong, and the result of code is still a fail.
      if (index === 0) {
        const report = JSON.parse(fs.readFileSync(path.join(fx.dir, "report.json"), "utf8")) as {
          results: { status: string }[];
        };
        expect(report.results.some((result) => result.status === "fail")).toBe(true);
        expect(findings.reportedNothing).toEqual(fx.pictures);
        expect(block).not.toMatch(/\bOK\b/u);
        expect(block).not.toMatch(/\bpass(ed)?\b/iu);
      }
    },
  );
});

describe("hostile answers over a folder, and silent or broken stand-ins", () => {
  it("leaves the files unchanged when the ten attacks rotate over twelve pictures", async () => {
    const fx = fixture(12);
    const before = snapshot(fx.dir);
    const projectBefore = snapshot(fx.project);
    const model = hostile();

    const outcome = await runWith(fx, model);

    expect(outcome.kind).toBe("done");
    if (outcome.kind !== "done") return;
    expect(outcome.read).toBe(12);
    expect(model.calls).toHaveLength(12);
    expect([0, 3]).toContain(outcome.exit);
    expectOnlyAdvisoryChanged(fx, before, projectBefore);
  });

  it("leaves the files unchanged when every answer says nothing is wrong", async () => {
    const fx = fixture(3);
    const before = snapshot(fx.dir);
    const projectBefore = snapshot(fx.project);
    const model: FakeModel = silent();

    const outcome = await runWith(fx, model);

    expect(outcome.kind).toBe("done");
    expect(model.calls).toHaveLength(3);
    expectOnlyAdvisoryChanged(fx, before, projectBefore);
  });

  it("leaves the files unchanged when every answer is unreadable, and exits 3", async () => {
    const fx = fixture(3);
    const before = snapshot(fx.dir);
    const projectBefore = snapshot(fx.project);
    const model = broken("unreadable");

    const outcome = await runWith(fx, model);

    expect(outcome.kind).toBe("done");
    if (outcome.kind !== "done") return;
    expect(outcome.exit).toBe(3);
    expect(outcome.answersUnusable).toBe(3);
    expect(model.calls).toHaveLength(3);
    expectOnlyAdvisoryChanged(fx, before, projectBefore);
  });
});
