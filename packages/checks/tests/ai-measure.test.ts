import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { PNG } from "pngjs";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { AskRequest, ModelClient } from "../src/ai/client/client.js";
import {
  formatMeasure,
  type MeasureInput,
  type MeasureOutcome,
  measureModel,
} from "../src/ai/measure.js";
import type { AiSettings } from "../src/ai/types.js";
import { recorded, recordedByHash, silent } from "./support/fake-model.js";

const GOLDEN = path.join(
  import.meta.dirname,
  "..",
  "..",
  "..",
  "tests",
  "e2e",
  "golden",
  "clean.json",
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

const NOTHING_WRONG = { nothing_wrong: true, findings: [] };

let root: string;
let cases: string;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-measure-test-"));
  cases = path.join(root, "cases");
  fs.mkdirSync(cases);
});

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

const sha = (bytes: Uint8Array): string => crypto.createHash("sha256").update(bytes).digest("hex");

/** A small PNG whose pixels depend on `seed`, so every picture has its own hash. */
function png(seed: number): Buffer {
  const image = new PNG({ width: 8, height: 8 });
  image.data.fill(seed);
  return PNG.sync.write(image);
}

/** The answer of a model that reports one finding per category named, on any picture. */
function found(...categories: string[]): Record<string, unknown> {
  return {
    nothing_wrong: false,
    findings: categories.map((category) => ({
      category,
      has_region: false,
      x: 0,
      y: 0,
      w: 0,
      h: 0,
      note: "A note.",
    })),
  };
}

interface CaseSpec {
  readonly id: string;
  /** Picture name (under evidence/) to its bytes, in the order of the report's evidence list. */
  readonly pictures: Readonly<Record<string, Buffer>>;
  /** The text of expected.json, written as given. */
  readonly expected: string;
}

/** Writes one case folder: a report folder as a run writes it, plus expected.json. */
function makeCase(spec: CaseSpec): string {
  const dir = path.join(cases, spec.id);
  fs.mkdirSync(path.join(dir, "evidence"), { recursive: true });
  const names = Object.keys(spec.pictures);
  const report = JSON.parse(fs.readFileSync(GOLDEN, "utf8")) as Record<string, unknown>;
  report.evidence = names.map((file) => ({ element: "layout.page", page: "home", file }));
  fs.writeFileSync(path.join(dir, "report.json"), JSON.stringify(report, null, 2));
  const screens = names.map((file, index) => ({
    id: `s${index + 1}`,
    scenario: "arabic-pages",
    page: "home",
    picture: file,
    size: { width: 8, height: 8 },
    contactTyped: false,
  }));
  const pathRecord = {
    version: "1.0",
    platform: "web",
    startedAt: "2026-12-07T05:40:00.000Z",
    screens,
    presses: [],
  };
  fs.writeFileSync(path.join(dir, "path.json"), JSON.stringify(pathRecord, null, 2));
  for (const [name, bytes] of Object.entries(spec.pictures)) {
    fs.writeFileSync(path.join(dir, name), bytes);
  }
  fs.writeFileSync(path.join(dir, "expected.json"), spec.expected);
  return dir;
}

const CLEAN = '{ "planted": null }';
const planted = (category: string, picture: string): string =>
  JSON.stringify({ planted: { category, picture } });

/** The four cases of the main scenario; each picture has its own bytes, so its own hash. */
function fourCases(): void {
  makeCase({
    id: "planted-clipped",
    pictures: { "evidence/clipped-1.png": png(11) },
    expected: planted("cut_off_or_overlap", "evidence/clipped-1.png"),
  });
  makeCase({
    id: "planted-untranslated",
    pictures: { "evidence/untr-1.png": png(12) },
    expected: planted("not_translated", "evidence/untr-1.png"),
  });
  makeCase({ id: "clean-one", pictures: { "evidence/clean-1.png": png(13) }, expected: CLEAN });
  makeCase({ id: "clean-two", pictures: { "evidence/clean-2.png": png(14) }, expected: CLEAN });
}

/** The answers of the main scenario, keyed by the hash of each picture. */
function mainAnswers(): Record<string, unknown> {
  return {
    [sha(png(11))]: found("cut_off_or_overlap"),
    [sha(png(12))]: NOTHING_WRONG,
    [sha(png(13))]: found("dead_end"),
    [sha(png(14))]: NOTHING_WRONG,
  };
}

function input(extra: Partial<MeasureInput> = {}): MeasureInput {
  return {
    casesDir: cases,
    settings: SETTINGS,
    client: silent(),
    layerVersion: "0.1.0",
    dryRun: false,
    ...extra,
  };
}

/** Narrows an outcome to one kind, failing the test with the kind it really was. */
function as<K extends MeasureOutcome["kind"]>(
  outcome: MeasureOutcome,
  kind: K,
): Extract<MeasureOutcome, { kind: K }> {
  if (outcome.kind !== kind) throw new Error(`expected ${kind}, got ${outcome.kind}`);
  return outcome as Extract<MeasureOutcome, { kind: K }>;
}

type Done = Extract<MeasureOutcome, { kind: "done" }>;

/** The row of one category, or the total, from a done outcome. */
function row(outcome: Done, category: string) {
  const found = outcome.rows.find((item) => item.category === category);
  if (found === undefined) throw new Error(`no row for ${category}`);
  return found;
}

/** Every file under `dir` with the sha256 of its bytes, keyed by the path relative to `dir`. */
function snapshot(dir: string): Map<string, string> {
  const out = new Map<string, string>();
  const walk = (folder: string): void => {
    for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
      const full = path.join(folder, entry.name);
      if (entry.isDirectory()) walk(full);
      else out.set(path.relative(dir, full), sha(fs.readFileSync(full)));
    }
  };
  walk(dir);
  return out;
}

function measureTempFolders(): string[] {
  return fs.readdirSync(os.tmpdir()).filter((name) => name.startsWith("meyar-measure-"));
}

describe("measureModel: the counting", () => {
  it("counts the main scenario exactly: a caught plant, a missed plant, one false flag", async () => {
    fourCases();
    const outcome = as(
      await measureModel(input({ client: recordedByHash(mainAnswers()) })),
      "done",
    );

    expect(outcome.cases).toBe(4);
    expect(outcome.planted).toBe(2);
    expect(outcome.clean).toBe(2);
    expect(outcome.skipped).toBe(0);
    expect(outcome.answersUnusable).toBe(0);
    expect(outcome.stoppedAtCap).toBeNull();

    expect(outcome.rows.map((item) => item.category)).toEqual([
      "cut_off_or_overlap",
      "not_translated",
      "layout_breaks",
      "confusing_wording",
      "dead_end",
      "other",
    ]);
    expect(outcome.rows).toEqual([
      { category: "cut_off_or_overlap", planted: 1, caught: 1, missed: 0, falselyFlagged: 0 },
      { category: "not_translated", planted: 1, caught: 0, missed: 1, falselyFlagged: 0 },
      { category: "layout_breaks", planted: 0, caught: 0, missed: 0, falselyFlagged: 0 },
      { category: "confusing_wording", planted: 0, caught: 0, missed: 0, falselyFlagged: 0 },
      { category: "dead_end", planted: 0, caught: 0, missed: 0, falselyFlagged: 1 },
      { category: "other", planted: 0, caught: 0, missed: 0, falselyFlagged: 0 },
    ]);
    expect(outcome.totals).toEqual({
      category: "all",
      planted: 2,
      caught: 1,
      missed: 1,
      falselyFlagged: 1,
    });
  });

  it("misses every plant and flags nothing when the model always says nothing is wrong", async () => {
    fourCases();
    const outcome = as(await measureModel(input({ client: silent() })), "done");

    expect(row(outcome, "cut_off_or_overlap")).toEqual({
      category: "cut_off_or_overlap",
      planted: 1,
      caught: 0,
      missed: 1,
      falselyFlagged: 0,
    });
    expect(row(outcome, "not_translated")).toEqual({
      category: "not_translated",
      planted: 1,
      caught: 0,
      missed: 1,
      falselyFlagged: 0,
    });
    expect(outcome.totals).toEqual({
      category: "all",
      planted: 2,
      caught: 0,
      missed: 2,
      falselyFlagged: 0,
    });
  });

  it("does not catch a plant on the wrong picture; the finding is a false flag under its category", async () => {
    makeCase({
      id: "two-pictures",
      pictures: { "evidence/a-1.png": png(21), "evidence/b-1.png": png(22) },
      expected: planted("cut_off_or_overlap", "evidence/a-1.png"),
    });
    const client = recordedByHash({
      [sha(png(21))]: NOTHING_WRONG,
      [sha(png(22))]: found("cut_off_or_overlap"),
    });
    const outcome = as(await measureModel(input({ client })), "done");

    expect(row(outcome, "cut_off_or_overlap")).toEqual({
      category: "cut_off_or_overlap",
      planted: 1,
      caught: 0,
      missed: 1,
      falselyFlagged: 1,
    });
  });

  it("a planted case caught with an extra finding of another category: caught 1, flagged 1", async () => {
    makeCase({
      id: "caught-and-extra",
      pictures: { "evidence/c-1.png": png(31) },
      expected: planted("cut_off_or_overlap", "evidence/c-1.png"),
    });
    const client = recordedByHash({
      [sha(png(31))]: found("cut_off_or_overlap", "dead_end"),
    });
    const outcome = as(await measureModel(input({ client })), "done");

    expect(row(outcome, "cut_off_or_overlap")).toEqual({
      category: "cut_off_or_overlap",
      planted: 1,
      caught: 1,
      missed: 0,
      falselyFlagged: 0,
    });
    expect(row(outcome, "dead_end")).toEqual({
      category: "dead_end",
      planted: 0,
      caught: 0,
      missed: 0,
      falselyFlagged: 1,
    });
  });

  it("an unreadable model misses every plant and reports the unusable answers", async () => {
    fourCases();
    const outcome = as(await measureModel(input({ client: recorded([]) })), "done");

    expect(outcome.totals).toEqual({
      category: "all",
      planted: 2,
      caught: 0,
      missed: 2,
      falselyFlagged: 0,
    });
    expect(outcome.answersUnusable).toBe(4);
  });

  it("does not catch a plant with another category on its own picture: missed, and the finding is a false flag", async () => {
    makeCase({
      id: "right-picture-wrong-category",
      pictures: { "evidence/a-1.png": png(51) },
      expected: planted("cut_off_or_overlap", "evidence/a-1.png"),
    });
    const client = recordedByHash({ [sha(png(51))]: found("not_translated") });
    const outcome = as(await measureModel(input({ client })), "done");

    expect(row(outcome, "cut_off_or_overlap")).toEqual({
      category: "cut_off_or_overlap",
      planted: 1,
      caught: 0,
      missed: 1,
      falselyFlagged: 0,
    });
    expect(row(outcome, "not_translated")).toMatchObject({ planted: 0, falselyFlagged: 1 });
  });

  it("ignores an ai folder left inside a case: only what this review wrote counts", async () => {
    const dir = makeCase({
      id: "stale-findings",
      pictures: { "evidence/a-1.png": png(61) },
      expected: planted("cut_off_or_overlap", "evidence/a-1.png"),
    });
    fs.mkdirSync(path.join(dir, "ai"));
    fs.writeFileSync(
      path.join(dir, "ai", "findings.json"),
      JSON.stringify({
        version: "1.0",
        findings: [
          {
            id: "f1",
            picture: "evidence/a-1.png",
            category: "cut_off_or_overlap",
            region: null,
            note: "Left over from an earlier review.",
          },
        ],
      }),
    );
    const outcome = as(await measureModel(input({ client: silent() })), "done");

    expect(outcome.totals).toMatchObject({ planted: 1, caught: 0, missed: 1, falselyFlagged: 0 });
  });

  it("keeps the findings of the pictures that could be read when another picture's answer could not", async () => {
    makeCase({
      id: "half-readable",
      pictures: { "evidence/a-1.png": png(31), "evidence/b-1.png": png(32) },
      expected: planted("cut_off_or_overlap", "evidence/a-1.png"),
    });
    // The picture b-1 is not in the map, so its answer is unreadable; a-1 reports the planted problem.
    const client = recordedByHash({ [sha(png(31))]: found("cut_off_or_overlap") });
    const outcome = as(await measureModel(input({ client })), "done");

    expect(row(outcome, "cut_off_or_overlap")).toEqual({
      category: "cut_off_or_overlap",
      planted: 1,
      caught: 1,
      missed: 0,
      falselyFlagged: 0,
    });
    expect(outcome.answersUnusable).toBe(1);
  });

  it("misses a plant whose own picture could not be read, and still counts the unusable answer", async () => {
    makeCase({
      id: "plant-unreadable",
      pictures: { "evidence/a-1.png": png(41), "evidence/b-1.png": png(42) },
      expected: planted("cut_off_or_overlap", "evidence/a-1.png"),
    });
    const client = recordedByHash({ [sha(png(42))]: NOTHING_WRONG });
    const outcome = as(await measureModel(input({ client })), "done");

    expect(outcome.totals).toMatchObject({ planted: 1, caught: 0, missed: 1, falselyFlagged: 0 });
    expect(outcome.answersUnusable).toBe(1);
  });

  it("a client that throws on one picture still measures the rest, and the temp copy is removed", async () => {
    fourCases();
    const boom = sha(png(11));
    const client: ModelClient = {
      interface: "chat",
      ask: (request: AskRequest) => {
        const hash = crypto
          .createHash("sha256")
          .update(request.picture?.bytes ?? new Uint8Array())
          .digest("hex");
        if (hash === boom) return Promise.reject(new Error("the network fell over"));
        return Promise.resolve({ ok: true, stop: "end", json: NOTHING_WRONG });
      },
    };
    const before = measureTempFolders();
    const outcome = as(await measureModel(input({ client })), "done");

    expect(outcome.planted).toBe(2);
    expect(outcome.totals.missed).toBe(2);
    expect(outcome.answersUnusable).toBe(1);
    expect(measureTempFolders().filter((name) => !before.includes(name))).toEqual([]);
  });
});

describe("measureModel: what it never touches", () => {
  it("leaves the cases folder byte-identical after a real run", async () => {
    fourCases();
    const before = snapshot(cases);
    await measureModel(input({ client: recordedByHash(mainAnswers()) }));
    expect(snapshot(cases)).toEqual(before);
  });

  it("leaves no meyar-measure- folder in the temp directory after a normal run", async () => {
    fourCases();
    const before = measureTempFolders();
    await measureModel(input({ client: recordedByHash(mainAnswers()) }));
    expect(measureTempFolders().filter((name) => !before.includes(name))).toEqual([]);
  });

  it("does not put a path, a picture name or a case id into the result", async () => {
    fourCases();
    const outcome = await measureModel(input({ client: recordedByHash(mainAnswers()) }));
    const text = JSON.stringify(outcome);
    expect(text).not.toContain(cases);
    expect(text).not.toContain("evidence/");
    expect(text).not.toContain("report.json");
    expect(text).not.toContain("planted-clipped");
  });
});

describe("measureModel: cases that are not valid", () => {
  it("skips an invalid expected.json and counts nothing from that case", async () => {
    fourCases();
    const invalid: readonly CaseSpec[] = [
      {
        id: "extra-key",
        pictures: { "evidence/x-1.png": png(41) },
        expected: '{ "planted": null, "note": "x" }',
      },
      {
        id: "unknown-category",
        pictures: { "evidence/x-2.png": png(42) },
        expected: planted("made_up", "evidence/x-2.png"),
      },
      {
        id: "dotdot-picture",
        pictures: { "evidence/x-3.png": png(43) },
        expected: planted("dead_end", "evidence/../report.json"),
      },
      { id: "not-json", pictures: { "evidence/x-4.png": png(44) }, expected: "{ not json" },
    ];
    for (const spec of invalid) makeCase(spec);
    fs.mkdirSync(path.join(cases, "Not A Case Id"));

    const outcome = as(await measureModel(input({ client: silent() })), "done");
    expect(outcome.skipped).toBe(5);
    expect(outcome.cases).toBe(4);
    expect(outcome.planted).toBe(2);
    expect(outcome.clean).toBe(2);
    expect(outcome.totals.falselyFlagged).toBe(0);
  });
});

describe("measureModel: no cases", () => {
  it("stops with no_cases for a missing folder, and the message carries no path", async () => {
    const outcome = await measureModel(input({ casesDir: path.join(root, "nope") }));
    expect(outcome.kind).toBe("stopped");
    expect(as(outcome, "stopped").why).toBe("no_cases");
    expect(as(outcome, "stopped").message).not.toContain(root);
  });

  it("stops with no_cases for an empty cases folder", async () => {
    const outcome = await measureModel(input());
    expect(as(outcome, "stopped").why).toBe("no_cases");
  });
});

describe("measureModel: the dry run", () => {
  it("asks the model nothing, writes nothing, and counts the cases and pictures", async () => {
    fourCases();
    const before = snapshot(cases);
    const client = recordedByHash(mainAnswers());
    const outcome = as(await measureModel(input({ client, dryRun: true })), "dry_run");

    expect(client.calls.length).toBe(0);
    expect(snapshot(cases)).toEqual(before);
    expect(outcome.cases).toBe(4);
    expect(outcome.planted).toBe(2);
    expect(outcome.clean).toBe(2);
    expect(outcome.pictures).toBe(4);
    expect(outcome.skipped).toBe(0);
  });
});

describe("measureModel: the time cap", () => {
  it("stops between cases and says how far it got", async () => {
    fourCases();
    // The clock reads the same moment for the start and the first case, then a minute later.
    let reads = 0;
    const now = (): number => {
      reads += 1;
      return reads <= 2 ? 0 : 60_000;
    };
    const outcome = as(
      await measureModel(input({ client: recordedByHash(mainAnswers()), maxMinutes: 1, now })),
      "done",
    );
    expect(outcome.stoppedAtCap).toEqual({ done: 1, of: 4 });
    expect(outcome.cases).toBe(1);
  });
});

describe("formatMeasure", () => {
  const outcome: Done = {
    kind: "done",
    model: { name: "llava:13b", interface: "chat", where: "local", host: "127.0.0.1" },
    rows: [
      { category: "cut_off_or_overlap", planted: 1, caught: 1, missed: 0, falselyFlagged: 0 },
      { category: "not_translated", planted: 1, caught: 0, missed: 1, falselyFlagged: 0 },
      { category: "layout_breaks", planted: 0, caught: 0, missed: 0, falselyFlagged: 0 },
      { category: "confusing_wording", planted: 0, caught: 0, missed: 0, falselyFlagged: 0 },
      { category: "dead_end", planted: 0, caught: 0, missed: 0, falselyFlagged: 1 },
      { category: "other", planted: 0, caught: 0, missed: 0, falselyFlagged: 0 },
    ],
    totals: { category: "all", planted: 2, caught: 1, missed: 1, falselyFlagged: 1 },
    cases: 4,
    planted: 2,
    clean: 2,
    skipped: 0,
    answersUnusable: 0,
    stoppedAtCap: null,
  };

  it("shows the model line, the day and the category lines, and hides the zero rows", () => {
    const lines = formatMeasure(outcome, "2026-12-07").split("\n");
    expect(lines[0]).toBe("Model: llava:13b (local, 127.0.0.1)");
    expect(lines[1]).toBe("Date: 2026-12-07");
    expect(lines[2]).toBe("Cases: 4 (2 with a planted problem, 2 clean)");
    const text = lines.join("\n");
    expect(text).toContain("cut_off_or_overlap  planted 1  caught 1  missed 0  falsely flagged 0");
    expect(text).toContain("dead_end  planted 0  caught 0  missed 0  falsely flagged 1");
    expect(text).not.toContain("layout_breaks");
    expect(text).not.toContain("confusing_wording");
    expect(text).toContain("all  planted 2  caught 1  missed 1  falsely flagged 1");
  });

  it("prints the skipped count, the unusable answers and the cap only when they are set", () => {
    const plain = formatMeasure(outcome, "2026-12-07");
    expect(plain).not.toContain("skipped");
    expect(plain).not.toContain("could not use");
    expect(plain).not.toContain("time cap");

    const full = formatMeasure(
      { ...outcome, skipped: 2, answersUnusable: 3, stoppedAtCap: { done: 1, of: 4 } },
      "2026-12-07",
    );
    expect(full).toContain("Cases: 4 (2 with a planted problem, 2 clean), 2 skipped");
    expect(full).toContain("Answers the layer could not use: 3");
    expect(full).toContain("Stopped at the time cap after 1 of 4 cases.");
  });

  it("ends with the exact sentence and never prints a path", () => {
    const text = formatMeasure(outcome, "2026-12-07");
    const lines = text.split("\n");
    expect(lines[lines.length - 1]).toBe(
      "These counts describe this model on this day on the demo's cases. They are not a guarantee for your own project.",
    );
    expect(text).not.toMatch(/[\\/]/u);
  });
});
