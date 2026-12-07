import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { parsePathRecord } from "../../src/run/path.js";
import { type FakeModel, recordedByHash } from "./fake-model.js";

/** The recorded cases of the AI layer (T039, T049): a report folder of the demo, `expected.json` and `answers.json`. */
export const CASES_DIR = path.resolve(
  import.meta.dirname,
  "..",
  "..",
  "..",
  "..",
  "fixtures",
  "ai",
  "cases",
);

export interface Planted {
  readonly category: string;
  readonly picture: string;
}

/** An answer a person wrote after looking at one picture (`authored: true`), pinned to that picture's bytes. */
export interface Authored {
  readonly authored: boolean;
  readonly looked_at: string;
  readonly sha256: string;
  readonly answer: unknown;
}

export interface CaseFolder {
  readonly id: string;
  readonly dir: string;
  readonly planted: Planted | null;
  /** Null for a clean case. */
  readonly authored: Authored | null;
}

export const sha256 = (bytes: Uint8Array): string =>
  createHash("sha256").update(bytes).digest("hex");

function readJson(file: string): unknown {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

/** Every case folder, in name order. */
export function readCases(root: string = CASES_DIR): CaseFolder[] {
  return fs
    .readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort()
    .map((id) => {
      const dir = path.join(root, id);
      const expected = readJson(path.join(dir, "expected.json")) as { planted: Planted | null };
      const answers = path.join(dir, "answers.json");
      return {
        id,
        dir,
        planted: expected.planted,
        authored: fs.existsSync(answers) ? (readJson(answers) as Authored) : null,
      };
    });
}

/** The pictures `ai review` reads, in order: the screens of path.json, then the evidence photos not already listed. */
export function pictureOrder(dir: string): string[] {
  const record = parsePathRecord(fs.readFileSync(path.join(dir, "path.json"), "utf8"));
  const files: string[] = [];
  for (const screen of record?.screens ?? []) {
    if (screen.picture !== null && !files.includes(screen.picture)) files.push(screen.picture);
  }
  const report = readJson(path.join(dir, "report.json")) as {
    evidence: ReadonlyArray<{ file: string }>;
  };
  for (const item of report.evidence) if (!files.includes(item.file)) files.push(item.file);
  return files;
}

/** A stand-in that gives each case's authored answer for the picture it names and "nothing wrong" for every other picture. */
export function authoredModel(cases: readonly CaseFolder[]): FakeModel {
  const answers: Record<string, unknown> = {};
  for (const item of cases) {
    for (const picture of pictureOrder(item.dir)) {
      answers[sha256(fs.readFileSync(path.join(item.dir, picture)))] = {
        nothing_wrong: true,
        findings: [],
      };
    }
  }
  for (const item of cases) {
    if (item.authored !== null) answers[item.authored.sha256] = item.authored.answer;
  }
  return recordedByHash(answers);
}
