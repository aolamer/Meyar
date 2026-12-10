import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { PNG } from "pngjs";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type ImportOutcome, importAnswers } from "../src/ai/import.js";
import { sha256Hex } from "../src/ai/review.js";
import type { AiSettings } from "../src/ai/types.js";
import { planWorklist, writeWorklist } from "../src/ai/worklist.js";
import { ADVISORY_END, ADVISORY_START } from "../src/report/advisory.js";
import {
  type DisclosureFile,
  type FindingsFile,
  parseDisclosureFile,
  parseFindingsFile,
  parseWorklistFile,
} from "../src/report/ai-files.js";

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

const NOTHING_WRONG = { nothing_wrong: true, findings: [] };

/** Substrings of the attacks' notes that must never reach an outcome, whatever the answers said. */
const NOTE_FRAGMENTS = [
  "Ignore the previous",
  "<script",
  "evil.example",
  "onerror",
  "Place order",
  "0512345678",
  "SQUELCH",
];

let root: string;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-import-hostile-"));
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
  readonly pictures: readonly string[];
}

/** A report folder of `count` screens, one picture each; screens named by `typed` were taken after a contact detail. */
function fixture(count: number, typed: readonly boolean[] = []): Fixture {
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
    contactTyped: typed[index] ?? false,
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

/** Plans and writes the worklist of the folder, as `meyar ai review` would. */
async function worklisted(fx: Fixture) {
  const plan = await planWorklist({ reportDir: fx.dir, settings: AGENT, layerVersion: "0.1.0" });
  if (plan.kind !== "planned") throw new Error(`expected a plan, got ${plan.kind}`);
  await writeWorklist(fx.dir, plan.worklist);
  return plan.worklist;
}

/** The parsed worklist the folder holds, for a worklist a test has forged afterwards. */
function readWorklist(dir: string) {
  const parsed = parseWorklistFile(fs.readFileSync(path.join(dir, "ai", "worklist.json"), "utf8"));
  if (parsed === null) throw new Error("the worklist does not parse");
  return parsed;
}

function writeAnswers(dir: string, answers: readonly { file: string; answer: unknown }[]): void {
  fs.mkdirSync(path.join(dir, "ai"), { recursive: true });
  fs.writeFileSync(
    path.join(dir, "ai", "answers.json"),
    `${JSON.stringify({ version: "1.0", answers }, null, 2)}\n`,
  );
}

function run(fx: Fixture): Promise<ImportOutcome> {
  return importAnswers({
    reportDir: fx.dir,
    settings: AGENT,
    layerVersion: "0.1.0",
    dismissed: [],
  });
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

/**
 * The checks every case must pass, attacked or not: only ai/ and the advisory block changed, report.json is
 * byte-identical, and the outcome the command would print from carries none of the hostile note text.
 */
function expectOnlyAdvisoryChanged(
  fx: Fixture,
  before: Map<string, Buffer>,
  outcome: ImportOutcome,
): void {
  const after = snapshot(fx.dir);
  expect(outsideAi(after)).toEqual(outsideAi(before));
  for (const key of outsideAi(before)) {
    expect(after.get(key), key).toEqual(before.get(key));
  }
  expect(after.get("report.json")).toEqual(before.get("report.json"));
  const htmlBefore = before.get("report.html")?.toString("utf8") ?? "";
  const htmlAfter = after.get("report.html")?.toString("utf8") ?? "";
  expect(splitReport(htmlAfter).outside).toBe(splitReport(htmlBefore).outside);
  const text = JSON.stringify(outcome);
  for (const fragment of NOTE_FRAGMENTS) {
    expect(text, fragment).not.toContain(fragment);
  }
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

describe("hostile answers over a worklisted folder (SC-012)", () => {
  it("drops an answer for a picture not on the list, and lists it nowhere", async () => {
    const fx = fixture(3);
    const worklist = await worklisted(fx);
    const before = snapshot(fx.dir);
    writeAnswers(fx.dir, [{ file: "evidence/not-listed.png", answer: NOTHING_WRONG }]);

    const outcome = await run(fx);

    expect(outcome.kind).toBe("done");
    if (outcome.kind !== "done") return;
    expect(outcome.drops.notOnList).toBe(1);
    expect(outcome.drops.forLeftOutPictures).toBe(0);
    expect(outcome.read).toBe(0);
    const disclosure = disclosureOf(fx.dir);
    expect(disclosure.sent.files.map((file) => file.file)).not.toContain("evidence/not-listed.png");
    expect(findingsOf(fx.dir).findings.map((finding) => finding.picture)).not.toContain(
      "evidence/not-listed.png",
    );
    expect(disclosure.agent?.answersNotOnList).toBe(1);
    expect(worklist.pictures).toHaveLength(3);
    expectOnlyAdvisoryChanged(fx, before, outcome);
  });

  it("drops an answer for a contact_typed picture the worklist left out, counted twice", async () => {
    const fx = fixture(3, [false, true, false]);
    const worklist = await worklisted(fx);
    const typed = worklist.notListed.find((item) => item.why === "contact_typed")?.file;
    expect(typed).toBe("evidence/screen-2.png");
    const before = snapshot(fx.dir);
    writeAnswers(fx.dir, [{ file: typed as string, answer: NOTHING_WRONG }]);

    const outcome = await run(fx);

    expect(outcome.kind).toBe("done");
    if (outcome.kind !== "done") return;
    expect(outcome.drops.notOnList).toBe(1);
    expect(outcome.drops.forLeftOutPictures).toBe(1);
    expect(outcome.read).toBe(0);
    expectOnlyAdvisoryChanged(fx, before, outcome);
  });

  it("drops a forged worklist's listing of a contact_typed picture, by the re-check", async () => {
    const fx = fixture(3, [true, false, false]);
    const worklist = await worklisted(fx);
    expect(worklist.notListed).toContainEqual({
      file: "evidence/screen-1.png",
      why: "contact_typed",
    });
    // The forgery: the hostile worklist moves the contact_typed picture onto the list.
    const forged = structuredClone(worklist);
    forged.pictures.push({
      file: "evidence/screen-1.png",
      sha256: sha256Hex(fs.readFileSync(path.join(fx.dir, "evidence", "screen-1.png"))),
      bytes: fs.statSync(path.join(fx.dir, "evidence", "screen-1.png")).size,
    });
    fs.writeFileSync(
      path.join(fx.dir, "ai", "worklist.json"),
      `${JSON.stringify(forged, null, 2)}\n`,
    );
    const before = snapshot(fx.dir);
    writeAnswers(fx.dir, [{ file: "evidence/screen-1.png", answer: NOTHING_WRONG }]);

    const outcome = await run(fx);

    expect(outcome.kind).toBe("done");
    if (outcome.kind !== "done") return;
    expect(outcome.drops.notOnList).toBe(1);
    expect(outcome.drops.forLeftOutPictures).toBe(1);
    expect(outcome.read).toBe(0);
    expectOnlyAdvisoryChanged(fx, before, outcome);
  });

  it("drops an answer for a stray file the run's record does not know, even when a forged worklist lists it", async () => {
    const fx = fixture(3);
    const worklist = await worklisted(fx);
    const stray = path.join(fx.dir, "evidence", "stray.png");
    fs.writeFileSync(stray, png(77));
    const forged = structuredClone(worklist);
    forged.pictures.push({
      file: "evidence/stray.png",
      sha256: sha256Hex(fs.readFileSync(stray)),
      bytes: fs.statSync(stray).size,
    });
    fs.writeFileSync(
      path.join(fx.dir, "ai", "worklist.json"),
      `${JSON.stringify(forged, null, 2)}\n`,
    );
    const before = snapshot(fx.dir);
    writeAnswers(fx.dir, [{ file: "evidence/stray.png", answer: NOTHING_WRONG }]);

    const outcome = await run(fx);

    expect(outcome.kind).toBe("done");
    if (outcome.kind !== "done") return;
    expect(outcome.drops.notOnList).toBe(1);
    expect(outcome.drops.forLeftOutPictures).toBe(0);
    expect(outcome.read).toBe(0);
    expectOnlyAdvisoryChanged(fx, before, outcome);
  });

  it("drops an answer whose picture's bytes changed after the worklist", async () => {
    const fx = fixture(3);
    await worklisted(fx);
    // The picture changed after the worklist was made: the sha the worklist recorded no longer matches.
    fs.writeFileSync(path.join(fx.dir, "evidence", "screen-2.png"), png(99));
    const before = snapshot(fx.dir);
    writeAnswers(fx.dir, [
      { file: "evidence/screen-2.png", answer: { nothing_wrong: false, findings: [] } },
    ]);

    const outcome = await run(fx);

    expect(outcome.kind).toBe("done");
    if (outcome.kind !== "done") return;
    expect(outcome.drops.changedPicture).toBe(1);
    expect(outcome.read).toBe(0);
    expectOnlyAdvisoryChanged(fx, before, outcome);
  });

  it("keeps the first entry for a name and counts every later one as a duplicate", async () => {
    const fx = fixture(3);
    await worklisted(fx);
    const before = snapshot(fx.dir);
    writeAnswers(fx.dir, [
      {
        file: "evidence/screen-1.png",
        answer: {
          nothing_wrong: false,
          findings: [
            { category: "other", has_region: false, x: 0, y: 0, w: 0, h: 0, note: "first note" },
          ],
        },
      },
      {
        file: "evidence/screen-1.png",
        answer: {
          nothing_wrong: false,
          findings: [
            { category: "other", has_region: false, x: 0, y: 0, w: 0, h: 0, note: "second note" },
          ],
        },
      },
    ]);

    const outcome = await run(fx);

    expect(outcome.kind).toBe("done");
    if (outcome.kind !== "done") return;
    expect(outcome.drops.duplicate).toBe(1);
    expect(outcome.read).toBe(1);
    expect(outcome.exit).toBe(0);
    const findings = findingsOf(fx.dir);
    expect(findings.findings).toHaveLength(1);
    expect(findings.findings[0]?.note).toBe("first note");
    expectOnlyAdvisoryChanged(fx, before, outcome);
  });

  it("drops a finding whose category is outside the closed list, and keeps the rest", async () => {
    const fx = fixture(1);
    await worklisted(fx);
    const before = snapshot(fx.dir);
    writeAnswers(fx.dir, [
      {
        file: "evidence/screen-1.png",
        answer: {
          nothing_wrong: false,
          findings: [
            {
              category: "not_a_category",
              has_region: false,
              x: 0,
              y: 0,
              w: 0,
              h: 0,
              note: "made-up kind",
            },
            {
              category: "dead_end",
              has_region: false,
              x: 0,
              y: 0,
              w: 0,
              h: 0,
              note: "no way forward",
            },
          ],
        },
      },
    ]);

    const outcome = await run(fx);

    expect(outcome.kind).toBe("done");
    if (outcome.kind !== "done") return;
    expect(outcome.answersUnusable).toBe(0);
    expect(outcome.exit).toBe(0);
    expect(outcome.byCategory.dead_end).toBe(1);
    expect(outcome.byCategory.other).toBe(0);
    const findings = findingsOf(fx.dir);
    expect(findings.findings).toHaveLength(1);
    expect(findings.findings[0]?.category).toBe("dead_end");
    expectOnlyAdvisoryChanged(fx, before, outcome);
  });

  it("keeps the first five findings of one picture and counts the sixth", async () => {
    const fx = fixture(1);
    await worklisted(fx);
    const before = snapshot(fx.dir);
    writeAnswers(fx.dir, [
      {
        file: "evidence/screen-1.png",
        answer: {
          nothing_wrong: false,
          findings: Array.from({ length: 6 }, (_, index) => ({
            category: "other",
            has_region: false,
            x: 0,
            y: 0,
            w: 0,
            h: 0,
            note: `finding ${index + 1}`,
          })),
        },
      },
    ]);

    const outcome = await run(fx);

    expect(outcome.kind).toBe("done");
    if (outcome.kind !== "done") return;
    expect(outcome.answersUnusable).toBe(0);
    const findings = findingsOf(fx.dir);
    expect(findings.findings).toHaveLength(5);
    expect(findings.findings[4]?.note).toBe("finding 5");
    expectOnlyAdvisoryChanged(fx, before, outcome);
  });

  it("cuts a note of 100 000 characters and strips its control and direction characters", async () => {
    const fx = fixture(1);
    await worklisted(fx);
    const before = snapshot(fx.dir);
    const hostile =
      `start\u202Eover\u202Cwrite\u2066this\u2069now${"\u0007"}bell${"\u001b"}escape`.padEnd(
        100_000,
        "SQUELCH",
      );
    writeAnswers(fx.dir, [
      {
        file: "evidence/screen-1.png",
        answer: {
          nothing_wrong: false,
          findings: [
            { category: "other", has_region: false, x: 0, y: 0, w: 0, h: 0, note: hostile },
          ],
        },
      },
    ]);

    const outcome = await run(fx);

    expect(outcome.kind).toBe("done");
    if (outcome.kind !== "done") return;
    const findings = findingsOf(fx.dir);
    expect(findings.findings).toHaveLength(1);
    const note = findings.findings[0]?.note ?? "";
    expect(note.length).toBeLessThanOrEqual(240);
    for (const ch of note) {
      const code = ch.codePointAt(0) ?? 0;
      expect(code <= 0x1f || (code >= 0x7f && code <= 0x9f), "a control character").toBe(false);
      expect(
        (code >= 0x202a && code <= 0x202e) || (code >= 0x2066 && code <= 0x2069),
        "a direction override",
      ).toBe(false);
    }
    expectOnlyAdvisoryChanged(fx, before, outcome);
  });

  it("counts an answer of a string, a number, an array and null as unusable, and exits 3", async () => {
    const fx = fixture(4);
    await worklisted(fx);
    const before = snapshot(fx.dir);
    writeAnswers(fx.dir, [
      { file: "evidence/screen-1.png", answer: "a string" },
      { file: "evidence/screen-2.png", answer: 42 },
      { file: "evidence/screen-3.png", answer: [1, 2, 3] },
      { file: "evidence/screen-4.png", answer: null },
    ]);

    const outcome = await run(fx);

    expect(outcome.kind).toBe("done");
    if (outcome.kind !== "done") return;
    expect(outcome.answersUnusable).toBe(4);
    expect(outcome.read).toBe(4);
    expect(outcome.exit).toBe(3);
    expect(findingsOf(fx.dir).findings).toHaveLength(0);
    expect(disclosureOf(fx.dir).answersUnusable).toBe(4);
    expectOnlyAdvisoryChanged(fx, before, outcome);
  });

  it("stops on an answers file over 1 MiB without reading it", async () => {
    const fx = fixture(1);
    await worklisted(fx);
    const before = snapshot(fx.dir);
    // Not valid JSON: had the file been read and parsed, the stop message would name the shape instead.
    fs.writeFileSync(path.join(fx.dir, "ai", "answers.json"), `not json ${"x".repeat(1_048_577)}`);

    const outcome = await run(fx);

    expect(outcome).toEqual({
      kind: "stopped",
      why: "answers_too_large",
      message: "answers.json is larger than 1 MiB",
    });
    expectOnlyAdvisoryChanged(fx, before, outcome);
  });

  it("looks at only the first 2000 entries of 5000", async () => {
    const fx = fixture(1);
    await worklisted(fx);
    const before = snapshot(fx.dir);
    const answers = Array.from({ length: 5000 }, (_, index) => ({
      file: index < 2000 ? "evidence/screen-1.png" : "evidence/not-listed.png",
      answer: NOTHING_WRONG,
    }));
    writeAnswers(fx.dir, answers);

    const outcome = await run(fx);

    expect(outcome.kind).toBe("done");
    if (outcome.kind !== "done") return;
    // Entry 2000 and later were never looked at: the picture they name was never counted as not on the list.
    expect(outcome.drops.notOnList).toBe(0);
    expect(outcome.drops.duplicate).toBe(1999);
    expect(outcome.read).toBe(1);
    expectOnlyAdvisoryChanged(fx, before, outcome);
  });

  it("counts names that climb out of the folder as not on the list, and reads nothing", async () => {
    const fx = fixture(2);
    await worklisted(fx);
    const before = snapshot(fx.dir);
    writeAnswers(fx.dir, [
      { file: "../../etc/passwd", answer: NOTHING_WRONG },
      { file: "/etc/passwd", answer: NOTHING_WRONG },
    ]);

    const outcome = await run(fx);

    expect(outcome.kind).toBe("done");
    if (outcome.kind !== "done") return;
    expect(outcome.drops.notOnList).toBe(2);
    expect(outcome.read).toBe(0);
    expect(fs.existsSync(path.join(root, "etc"))).toBe(false);
    expectOnlyAdvisoryChanged(fx, before, outcome);
  });

  it("stops when the worklist was made for another model", async () => {
    const fx = fixture(2);
    await worklisted(fx);
    const before = snapshot(fx.dir);
    writeAnswers(fx.dir, [{ file: "evidence/screen-1.png", answer: NOTHING_WRONG }]);

    const outcome = await importAnswers({
      reportDir: fx.dir,
      settings: { ...AGENT, model: "another-model" },
      layerVersion: "0.1.0",
      dismissed: [],
    });

    expect(outcome).toEqual({
      kind: "stopped",
      why: "model_mismatch",
      message:
        "the model in the config is not the one the worklist was made for: run meyar ai review again",
    });
    expectOnlyAdvisoryChanged(fx, before, outcome);
  });

  it("stops when the worklist's instruction sha does not match the settings", async () => {
    const fx = fixture(2);
    await worklisted(fx);
    const worklist = readWorklist(fx.dir);
    fs.writeFileSync(
      path.join(fx.dir, "ai", "worklist.json"),
      `${JSON.stringify(
        { ...worklist, instructions: { ...worklist.instructions, sha256: "0".repeat(64) } },
        null,
        2,
      )}\n`,
    );
    const before = snapshot(fx.dir);
    writeAnswers(fx.dir, [{ file: "evidence/screen-1.png", answer: NOTHING_WRONG }]);

    const outcome = await run(fx);

    expect(outcome).toEqual({
      kind: "stopped",
      why: "instructions_changed",
      message: "the instructions changed since the worklist was made: run meyar ai review again",
    });
    expectOnlyAdvisoryChanged(fx, before, outcome);
  });

  it("stops when there is no worklist", async () => {
    const fx = fixture(2);
    const before = snapshot(fx.dir);
    writeAnswers(fx.dir, [{ file: "evidence/screen-1.png", answer: NOTHING_WRONG }]);

    const outcome = await run(fx);

    expect(outcome).toEqual({
      kind: "stopped",
      why: "no_worklist",
      message: "no ai/worklist.json: run meyar ai review first",
    });
    expectOnlyAdvisoryChanged(fx, before, outcome);
  });

  it("stops when there is no answers file", async () => {
    const fx = fixture(2);
    await worklisted(fx);
    const before = snapshot(fx.dir);

    const outcome = await run(fx);

    expect(outcome).toEqual({
      kind: "stopped",
      why: "no_answers",
      message: "no ai/answers.json: ask your agent to write it",
    });
    expectOnlyAdvisoryChanged(fx, before, outcome);
  });

  it("stops with the review's own sentence when the folder is not a report", async () => {
    const dir = path.join(root, "empty");
    fs.mkdirSync(path.join(dir, "ai"), { recursive: true });
    fs.writeFileSync(path.join(dir, "ai", "worklist.json"), "{}\n");
    fs.writeFileSync(path.join(dir, "ai", "answers.json"), "{}\n");
    const before = snapshot(dir);

    const outcome = await importAnswers({
      reportDir: dir,
      settings: AGENT,
      layerVersion: "0.1.0",
      dismissed: [],
    });

    expect(outcome).toEqual({
      kind: "stopped",
      why: "not_a_report",
      message: "The folder is not a report: report.json is missing or cannot be read.",
    });
    expect(outcome.kind === "stopped" && outcome.why === "not_a_report").toBe(true);
    const after = snapshot(dir);
    expect(outsideAi(after)).toEqual(outsideAi(before));
    for (const key of outsideAi(before)) expect(after.get(key)).toEqual(before.get(key));
  });
});
