import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { PNG } from "pngjs";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  DashboardArgError,
  diffRuns,
  discoverRunFolders,
  evidenceFile,
  loadRuns,
  type Run,
  runDetail,
  runSummaries,
} from "../src/dashboard/runs.js";
import { NOT_CHOSEN_TEXT } from "../src/report/text.js";

const GOLDEN_DIR = path.resolve(import.meta.dirname, "..", "..", "..", "tests", "e2e", "golden");
const CLEAN = path.join(GOLDEN_DIR, "clean.json");
const WRONG_VAT = path.join(GOLDEN_DIR, "wrong-vat.json");

type Json = Record<string, unknown>;

const PATH_RECORD: Json = {
  version: "1.0",
  platform: "web",
  startedAt: "2026-12-07T05:40:00.000Z",
  screens: [
    {
      id: "s1",
      scenario: "arabic-pages",
      page: "home",
      picture: "evidence/screen-1.png",
      size: { width: 2, height: 2 },
      contactTyped: false,
    },
  ],
  presses: [
    {
      screen: "s1",
      step: 0,
      verb: "add_to_cart",
      element: "cart.add",
      x: 0.81,
      y: 0.64,
      outcome: "done",
    },
  ],
};

const FINDING: Json = {
  id: "f1",
  picture: "evidence/screen-1.png",
  pictureSha256: "abc",
  category: "cut_off_or_overlap",
  region: { x: 0.1, y: 0.6, w: 0.7, h: 0.06 },
  note: "The delivery fee line looks cut off.",
  relatesTo: null,
};

const FINDINGS: Json = {
  version: "1.0",
  model: { interface: "chat", name: "llava:13b", where: "local" },
  label: { ar: "رأي من الذكاء الاصطناعي", en: "Advisory AI opinion" },
  findings: [FINDING],
  reportedNothing: ["evidence/screen-2.png"],
  dismissedLeftOut: 0,
};

const DISCLOSURE: Json = {
  version: "1.0",
  layerVersion: "0.1.0",
  askedAt: "2026-12-07T06:02:11.000Z",
  model: { interface: "chat", name: "llava:13b", where: "local", host: "127.0.0.1:11434" },
  sent: { count: 1, bytes: 10, files: [{ file: "evidence/screen-1.png", sha256: "abc" }] },
  notSent: [{ file: "evidence/screen-2.png", why: "too_large" }],
  capReached: null,
  answersUnusable: 0,
  instructionsSha256: "abc",
};

let root: string;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "dashboard-content-"));
});

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

function readJson(file: string): Json {
  return JSON.parse(fs.readFileSync(file, "utf8")) as Json;
}

function writeJson(file: string, value: unknown): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
}

/** A tiny PNG whose pixels depend on `seed`. */
function png(seed: number): Buffer {
  const image = new PNG({ width: 2, height: 2 });
  image.data.fill(seed);
  return PNG.sync.write(image);
}

interface FolderOptions {
  /** A golden report to copy; the default is clean.json. */
  readonly golden?: string;
  /** Replaces the copied report entirely. */
  readonly report?: Json;
  /** path.json; undefined leaves the file out. */
  readonly path?: unknown;
  readonly findings?: unknown;
  readonly disclosure?: unknown;
  /** Evidence file names such as "evidence/screen-1.png", each written as a PNG. */
  readonly evidence?: readonly string[];
}

/** Writes a report folder named `name` under `parent` and returns its path. */
function makeFolder(parent: string, name: string, options: FolderOptions = {}): string {
  const dir = path.join(parent, name);
  fs.mkdirSync(path.join(dir, "evidence"), { recursive: true });
  writeJson(path.join(dir, "report.json"), options.report ?? readJson(options.golden ?? CLEAN));
  if (options.path !== undefined) writeJson(path.join(dir, "path.json"), options.path);
  if (options.findings !== undefined) {
    writeJson(path.join(dir, "ai", "findings.json"), options.findings);
  }
  if (options.disclosure !== undefined) {
    writeJson(path.join(dir, "ai", "disclosure.json"), options.disclosure);
  }
  const evidence = options.evidence ?? ["evidence/screen-1.png"];
  evidence.forEach((file, index) => {
    fs.writeFileSync(path.join(dir, ...file.split("/")), png(index + 1));
  });
  return dir;
}

/** A complete folder: report, path, findings, disclosure and one picture. */
function fullFolder(parent: string, name: string, golden: string = CLEAN): string {
  return makeFolder(parent, name, {
    golden,
    path: PATH_RECORD,
    findings: FINDINGS,
    disclosure: DISCLOSURE,
  });
}

function resultsOf(report: Json): Json[] {
  const results = report.results;
  if (!Array.isArray(results)) throw new Error("the golden report has no results");
  return results as Json[];
}

async function rejection(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error("expected a rejection");
}

/** Every file under `dir` with its bytes and modification time, to prove nothing was written. */
function snapshot(dir: string): Map<string, string> {
  const files = new Map<string, string>();
  const walk = (current: string): void => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else {
        const bytes = fs.readFileSync(full).toString("base64");
        files.set(path.relative(dir, full), `${bytes}@${fs.statSync(full).mtimeMs}`);
      }
    }
  };
  walk(dir);
  return files;
}

describe("the dashboard's run content: the results", () => {
  it("returns every result equal to report.json's, field for field and in order", async () => {
    const folder = fullFolder(root, "clean");
    const [run] = await loadRuns([folder]);
    if (run === undefined) throw new Error("no run loaded");
    const detail = runDetail(run);
    const parsed = readJson(CLEAN);
    expect(detail.results).toEqual(parsed.results);
    expect(JSON.parse(JSON.stringify(detail.results))).toEqual(parsed.results);
  });

  it("keeps two runs apart: two summaries, two details, and their own counts", async () => {
    const a = makeFolder(root, "clean", { golden: CLEAN });
    const b = makeFolder(root, "wrong-vat", { golden: WRONG_VAT });
    const runs = await loadRuns([a, b]);
    const summaries = runSummaries(runs);
    expect(summaries.map((summary) => summary.id)).toEqual([0, 1]);
    expect(summaries.map((summary) => summary.folder)).toEqual(["clean", "wrong-vat"]);
    expect(summaries.map((summary) => summary.counts.fail)).toEqual([0, 1]);
    expect(summaries.map((summary) => summary.counts.notApplicable)).toEqual([1, 1]);
    const details = runs.map((run) => runDetail(run));
    expect(details.map((detail) => detail.id)).toEqual([0, 1]);
    expect(details[0]?.results).not.toEqual(details[1]?.results);
  });

  it("diffs a run with itself and finds no difference on any row", async () => {
    const [run] = await loadRuns([makeFolder(root, "clean", { golden: CLEAN })]);
    if (run === undefined) throw new Error("no run loaded");
    const diff = diffRuns(run, run);
    expect(diff.rows.length).toBeGreaterThan(0);
    expect(diff.rows.every((row) => row.differs === false)).toBe(true);
  });

  it("lists only the rule that really differs between clean and wrong-vat", async () => {
    const runs = await loadRuns([
      makeFolder(root, "clean", { golden: CLEAN }),
      makeFolder(root, "wrong-vat", { golden: WRONG_VAT }),
    ]);
    const [a, b] = runs;
    if (a === undefined || b === undefined) throw new Error("two runs expected");
    const diff = diffRuns(a, b);
    expect(diff.a).toBe(0);
    expect(diff.b).toBe(1);
    expect(diff.rows.filter((row) => row.differs)).toEqual([
      {
        ruleId: "checkout.vat",
        scenario: "checkout-contact-forms",
        a: "pass",
        b: "fail",
        differs: true,
      },
    ]);
  });

  it("marks a rule missing in one run as null there, and as a difference", async () => {
    const report = readJson(CLEAN);
    const withoutReturns = {
      ...report,
      results: resultsOf(report).filter((result) => result.ruleId !== "trust.returns"),
    };
    const runs = await loadRuns([
      makeFolder(root, "clean", { golden: CLEAN }),
      makeFolder(root, "short", { report: withoutReturns }),
    ]);
    const [a, b] = runs;
    if (a === undefined || b === undefined) throw new Error("two runs expected");
    expect(diffRuns(a, b).rows.filter((row) => row.differs)).toEqual([
      { ruleId: "trust.returns", scenario: null, a: "pass", b: null, differs: true },
    ]);
  });

  it("opens an older report with no path.json: path is null and missing names it", async () => {
    const [run] = await loadRuns([makeFolder(root, "older", { golden: CLEAN })]);
    if (run === undefined) throw new Error("no run loaded");
    const detail = runDetail(run);
    expect(detail.path).toBeNull();
    expect(detail.findings).toBeNull();
    expect(detail.disclosure).toBeNull();
    expect(detail.missing).toContain("path.json");
    expect(detail.results).toEqual(readJson(CLEAN).results);
  });

  it("returns findings and a disclosure, and missing is empty when all files exist", async () => {
    const [run] = await loadRuns([fullFolder(root, "full")]);
    if (run === undefined) throw new Error("no run loaded");
    const detail = runDetail(run);
    expect(detail.findings).toEqual(FINDINGS);
    expect(detail.disclosure).toEqual(DISCLOSURE);
    expect(detail.path).toEqual(PATH_RECORD);
    expect(detail.missing).toEqual([]);
    expect(detail.evidence).toEqual(["evidence/screen-1.png"]);
  });

  it("returns the report's own record of each kept photo, which ties a result to the page it was read on", async () => {
    const [run] = await loadRuns([fullFolder(root, "records")]);
    if (run === undefined) throw new Error("no run loaded");
    const detail = runDetail(run);
    expect(detail.evidenceRecords).toEqual(run.folder.report.evidence);
    // A copy, so a caller cannot change the run it was read from.
    detail.evidenceRecords.push({ element: "x", page: "y", file: "evidence/z.png" });
    expect(runDetail(run).evidenceRecords).toEqual(run.folder.report.evidence);
  });

  it("returns text with markup in a note, a model name and a rule title as the same string", async () => {
    const markup = '<script>alert("x")</script>';
    const report = readJson(CLEAN);
    const [first] = resultsOf(report);
    if (first === undefined) throw new Error("no result");
    first.title = { ar: markup, en: markup };
    const findings = {
      ...FINDINGS,
      model: { interface: "chat", name: markup, where: "local" },
      findings: [{ ...FINDING, note: markup }],
    };
    const [run] = await loadRuns([
      makeFolder(root, "markup", { report, path: PATH_RECORD, findings }),
    ]);
    if (run === undefined) throw new Error("no run loaded");
    const detail = runDetail(run);
    expect(detail.results[0]).toMatchObject({ title: { en: markup } });
    expect(detail.findings?.model.name).toBe(markup);
    expect(detail.findings?.findings[0]?.note).toBe(markup);
    const summaries = runSummaries([run]);
    expect(JSON.parse(JSON.stringify(detail))).toEqual(detail);
    expect(JSON.parse(JSON.stringify(summaries))).toEqual(summaries);
    expect(JSON.stringify(detail)).toContain("<script>");
  });
});

describe("the dashboard's run content: the persona header", () => {
  it("returns a report's persona with an id and a text", async () => {
    const persona = {
      id: "p1",
      screen: { width: 360, height: 640, scale: 2 },
      language: "en",
      textSize: "normal",
      textSizePixels: null,
      darkMode: false,
      applied: [],
      verified: [],
    };
    const report = { ...readJson(CLEAN), persona };
    const [run] = await loadRuns([makeFolder(root, "persona", { report })]);
    if (run === undefined) throw new Error("no run loaded");
    const text = "p1: screen 360x640 at 2x, English, text size normal";
    expect(runSummaries([run])[0]?.persona).toEqual({ id: "p1", text });
    expect(runDetail(run).header.persona).toEqual({ id: "p1", text });
  });

  it("gives null when the persona text is a number or an object", async () => {
    const numeric = { ...readJson(CLEAN), persona: { id: "p1", text: 42 } };
    const objectText = { ...readJson(CLEAN), persona: { id: "p1", text: { a: 1 } } };
    const runs = await loadRuns([
      makeFolder(root, "numeric", { report: numeric }),
      makeFolder(root, "object", { report: objectText }),
    ]);
    expect(runSummaries(runs).map((summary) => summary.persona)).toEqual([null, null]);
  });

  it("gives null when the report has no persona", async () => {
    const [run] = await loadRuns([makeFolder(root, "plain", { golden: CLEAN })]);
    if (run === undefined) throw new Error("no run loaded");
    expect(runSummaries([run])[0]?.persona).toBeNull();
  });

  it("cuts a persona text to 240 characters, and shows a real sentence whole", async () => {
    const persona = {
      id: "x".repeat(300),
      screen: { width: 360, height: 640, scale: 2 },
      language: "en",
      textSize: "normal",
      textSizePixels: null,
      darkMode: false,
      applied: [],
      verified: [],
    };
    const report = { ...readJson(CLEAN), persona };
    const [run] = await loadRuns([makeFolder(root, "long", { report })]);
    if (run === undefined) throw new Error("no run loaded");
    expect(runSummaries([run])[0]?.persona?.text).toBe("x".repeat(240));
  });

  it("shows the longest real sentence whole: the id, the fixed-pixel statement and dark mode", async () => {
    const persona = {
      id: "x".repeat(60),
      screen: { width: 2560, height: 2560, scale: 3.5 },
      language: "en",
      textSize: "largest",
      textSizePixels: 21,
      darkMode: true,
      applied: [],
      verified: [],
    };
    const report = { ...readJson(CLEAN), persona };
    const [run] = await loadRuns([makeFolder(root, "whole", { report })]);
    if (run === undefined) throw new Error("no run loaded");
    const text = runSummaries([run])[0]?.persona?.text ?? "";
    expect(text).toContain("text with a fixed pixel size does not follow it");
    expect(text.endsWith(", dark mode")).toBe(true);
  });
});

describe("the dashboard's run content: a run that checked a part", () => {
  const PART: Json = {
    kind: "part",
    areas: ["checkout"],
    scenarios: [],
    rules: ["trust.returns"],
    source: "option",
  };
  const PART_WORDS = {
    en: "partial: checkout, trust.returns",
    ar: "جزئي: checkout، trust.returns",
  };

  it("says partial, with the choice, on the summary and on the header, in both languages", async () => {
    const report = { ...readJson(CLEAN), choice: PART };
    const [run] = await loadRuns([makeFolder(root, "part", { report })]);
    if (run === undefined) throw new Error("no run loaded");
    expect(runSummaries([run])[0]?.partial).toEqual(PART_WORDS);
    expect(runDetail(run).header.partial).toEqual(PART_WORDS);
  });

  it("gives null for a run that checked everything, and for an older report with no choice", async () => {
    const all = { ...readJson(CLEAN), choice: { ...PART, kind: "all" } };
    const runs = await loadRuns([
      makeFolder(root, "all", { report: all }),
      makeFolder(root, "older", { golden: CLEAN }),
    ]);
    expect(runSummaries(runs).map((summary) => summary.partial)).toEqual([null, null]);
    expect(runs.map((run) => runDetail(run).header.partial)).toEqual([null, null]);
    expect(runs.map((run) => runDetail(run).notChosen)).toEqual([[], []]);
  });

  it("gives null, and never throws, for a hand-edited choice of the wrong shape", async () => {
    const shapes: unknown[] = [
      "part",
      null,
      { ...PART, areas: "checkout" },
      { ...PART, rules: [1] },
      { ...PART, scenarios: undefined },
    ];
    const runs = await loadRuns(
      shapes.map((choice, index) =>
        makeFolder(root, `shape-${index}`, { report: { ...readJson(CLEAN), choice } }),
      ),
    );
    expect(runSummaries(runs).map((summary) => summary.partial)).toEqual(shapes.map(() => null));
    expect(runs.map((run) => runDetail(run).header.partial)).toEqual(shapes.map(() => null));
  });

  it("keeps a hostile area name as the text it is, with no markup taken from it", async () => {
    const hostile = "<img src=x onerror=alert(1)>";
    const report = { ...readJson(CLEAN), choice: { ...PART, areas: [hostile] } };
    const [run] = await loadRuns([makeFolder(root, "hostile", { report })]);
    if (run === undefined) throw new Error("no run loaded");
    expect(runDetail(run).header.partial).toEqual({
      en: `partial: ${hostile}, trust.returns`,
      ar: `جزئي: ${hostile}، trust.returns`,
    });
  });

  it("lists the ids not chosen, with the heading and the sentence the page shows", async () => {
    const report = {
      ...readJson(CLEAN),
      choice: PART,
      notChosen: ["checkout.vat", "trust.returns"],
    };
    const [run] = await loadRuns([makeFolder(root, "not-chosen", { report })]);
    if (run === undefined) throw new Error("no run loaded");
    const detail = runDetail(run);
    expect(detail.notChosen).toEqual(["checkout.vat", "trust.returns"]);
    expect(detail.notChosenWords).toEqual({
      heading: NOT_CHOSEN_TEXT.heading(2),
      sentence: NOT_CHOSEN_TEXT.sentence,
    });
  });

  it("leaves the list out when it is not strings, holds more than 500, or has an id over 200 characters", async () => {
    const tooMany = Array.from({ length: 501 }, (_, index) => `rule.${index}`);
    const cases: unknown[] = ["checkout.vat", [1], tooMany, ["x".repeat(201)]];
    const runs = await loadRuns(
      cases.map((notChosen, index) =>
        makeFolder(root, `left-${index}`, {
          report: { ...readJson(CLEAN), choice: PART, notChosen },
        }),
      ),
    );
    for (const run of runs) {
      expect(runDetail(run).notChosen).toEqual([]);
      expect(runDetail(run).notChosenWords).toBeNull();
    }
  });

  it("shows a rule only the part run has as not compared, in both languages, not as new or gone", async () => {
    const report = readJson(CLEAN);
    const part = {
      ...report,
      choice: PART,
      results: resultsOf(report).filter((result) => result.ruleId !== "trust.returns"),
    };
    const runs = await loadRuns([
      makeFolder(root, "all", { golden: CLEAN }),
      makeFolder(root, "part", { report: part }),
    ]);
    const [a, b] = runs;
    if (a === undefined || b === undefined) throw new Error("two runs expected");
    const diff = diffRuns(a, b);
    expect(diff.rows.filter((row) => row.differs)).toEqual([]);
    expect(diff.notCompared).toEqual({
      en: "Not compared: 1. A check decided in one of the two runs only is not compared.",
      ar: "لم تُقارن: 1. لا يُقارن فحص حُسم في أحد التشغيلين فقط.",
    });
  });
});

describe("the dashboard's run folders: discovery", () => {
  it("accepts one run folder", async () => {
    const folder = makeFolder(root, "one");
    expect(await discoverRunFolders([folder])).toEqual([folder]);
  });

  it("keeps the order of several folders given", async () => {
    const a = makeFolder(root, "b-run");
    const b = makeFolder(root, "a-run");
    expect(await discoverRunFolders([a, b])).toEqual([a, b]);
  });

  it("lists the report folders under one parent, sorted by name", async () => {
    const parent = path.join(root, "parent");
    const zeta = makeFolder(parent, "zeta");
    const alpha = makeFolder(parent, "alpha");
    expect(await discoverRunFolders([parent])).toEqual([alpha, zeta]);
  });

  it("ignores a child of the parent that holds no report", async () => {
    const parent = path.join(root, "parent");
    const run = makeFolder(parent, "run");
    fs.mkdirSync(path.join(parent, "notes"));
    fs.writeFileSync(path.join(parent, "notes", "readme.txt"), "not a run");
    expect(await discoverRunFolders([parent])).toEqual([run]);
  });

  it("refuses a file argument with the fixed message", async () => {
    const file = path.join(root, "notes.txt");
    fs.writeFileSync(file, "x");
    const error = await rejection(discoverRunFolders([file]));
    expect(error).toBeInstanceOf(DashboardArgError);
    expect((error as Error).message).toBe(
      `${file} is not a report folder and holds no report folders.`,
    );
  });

  it("refuses a missing folder with the fixed message", async () => {
    const missing = path.join(root, "missing");
    const error = await rejection(discoverRunFolders([missing]));
    expect(error).toBeInstanceOf(DashboardArgError);
    expect((error as Error).message).toBe(
      `${missing} is not a report folder and holds no report folders.`,
    );
  });

  it("refuses a folder with no report in it or in its direct children", async () => {
    const empty = path.join(root, "empty");
    fs.mkdirSync(path.join(empty, "sub", "deeper"), { recursive: true });
    makeFolder(path.join(empty, "sub"), "deep-run");
    const error = await rejection(discoverRunFolders([empty]));
    expect(error).toBeInstanceOf(DashboardArgError);
    expect((error as Error).message).toBe(
      `${empty} is not a report folder and holds no report folders.`,
    );
  });

  it("removes duplicates, keeping the first place", async () => {
    const parent = path.join(root, "parent");
    const a = makeFolder(parent, "a");
    const b = makeFolder(parent, "b");
    expect(await discoverRunFolders([parent, a])).toEqual([a, b]);
    expect(await discoverRunFolders([a, a])).toEqual([a]);
  });

  it("refuses no arguments with the fixed message", async () => {
    const error = await rejection(discoverRunFolders([]));
    expect(error).toBeInstanceOf(DashboardArgError);
    expect((error as Error).message).toBe("Give one or more report folders.");
  });

  it("refuses a folder whose report.json is unreadable, naming the folder", async () => {
    const broken = makeFolder(root, "broken");
    fs.writeFileSync(path.join(broken, "report.json"), "{ not json");
    const error = await rejection(loadRuns([broken]));
    expect(error).toBeInstanceOf(DashboardArgError);
    expect((error as Error).message).toBe("broken is not a readable report.");
  });

  it("numbers the runs by their place in the list", async () => {
    const runs: Run[] = await loadRuns([makeFolder(root, "first"), makeFolder(root, "second")]);
    expect(runs.map((run) => [run.id, run.name])).toEqual([
      [0, "first"],
      [1, "second"],
    ]);
  });
});

describe("the dashboard's evidence files", () => {
  it("returns the absolute path of a listed evidence file", async () => {
    const folder = makeFolder(root, "pictures", {
      evidence: ["evidence/screen-1.png", "evidence/screen-2.png"],
    });
    const [run] = await loadRuns([folder]);
    if (run === undefined) throw new Error("no run loaded");
    expect(evidenceFile(run, "evidence/screen-1.png")).toBe(
      path.join(folder, "evidence", "screen-1.png"),
    );
  });

  it("refuses every name that is not a plain listed evidence file", async () => {
    const folder = makeFolder(root, "pictures");
    const [run] = await loadRuns([folder]);
    if (run === undefined) throw new Error("no run loaded");
    const refused = [
      "evidence/../report.json",
      "..\\x",
      path.join(folder, "evidence", "screen-1.png"),
      "evidence%2f..%2freport.json",
      "evidence/not-there.png",
      "report.json",
      "ai/findings.json",
    ];
    for (const name of refused) {
      expect(evidenceFile(run, name), name).toBeNull();
    }
  });
});

describe("the dashboard's shapes: what they hold and what they leave alone", () => {
  it("holds no absolute path of this machine and no home folder", async () => {
    const runs = await loadRuns([
      fullFolder(root, "clean-run"),
      makeFolder(root, "wrong-run", { golden: WRONG_VAT }),
    ]);
    const summaries = runSummaries(runs);
    const details = runs.map((run) => runDetail(run));
    const diff = diffRuns(runs[0] as Run, runs[1] as Run);
    const text = JSON.stringify({ summaries, details, diff });
    expect(text).not.toContain(root);
    expect(text).not.toContain(os.homedir());
    expect(summaries.map((summary) => summary.folder)).toEqual(["clean-run", "wrong-run"]);
  });

  it("writes nothing: the folder's bytes and times are the same after the reads", async () => {
    const folder = fullFolder(root, "untouched");
    const before = snapshot(folder);
    const runs = await loadRuns([folder]);
    runSummaries(runs);
    runs.map((run) => runDetail(run));
    diffRuns(runs[0] as Run, runs[0] as Run);
    evidenceFile(runs[0] as Run, "evidence/screen-1.png");
    expect(snapshot(folder)).toEqual(before);
  });
});
