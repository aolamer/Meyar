import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { z } from "zod";
import { FINDING_CATEGORIES, type FindingCategory, parseFindingsFile } from "../report/ai-files.js";
import { isEvidencePath } from "../report/files.js";
import type { ModelClient } from "./client/client.js";
import { hostOf } from "./disclosure.js";
import { type ModelSummary, reviewReport } from "./review.js";
import { type AiSettings, asHttpInterface } from "./types.js";

export interface MeasureInput {
  readonly casesDir: string;
  readonly settings: AiSettings;
  readonly client: ModelClient;
  readonly layerVersion: string;
  readonly dryRun: boolean;
  /** A cap for the whole measure, checked between cases; default `settings.maxMinutes`. */
  readonly maxMinutes?: number;
  /** A clock in milliseconds, for tests; default `Date.now`. */
  readonly now?: () => number;
}

export interface CategoryRow {
  readonly category: FindingCategory | "all";
  readonly planted: number;
  readonly caught: number;
  readonly missed: number;
  readonly falselyFlagged: number;
}

export type MeasureOutcome =
  | { readonly kind: "stopped"; readonly why: "no_cases"; readonly message: string }
  | {
      readonly kind: "dry_run";
      readonly model: ModelSummary;
      readonly cases: number;
      readonly planted: number;
      readonly clean: number;
      readonly pictures: number;
      readonly skipped: number;
    }
  | {
      readonly kind: "done";
      readonly model: ModelSummary;
      readonly rows: CategoryRow[];
      readonly totals: CategoryRow;
      readonly cases: number;
      readonly planted: number;
      readonly clean: number;
      readonly skipped: number;
      readonly answersUnusable: number;
      readonly stoppedAtCap: { readonly done: number; readonly of: number } | null;
    };

/* The fixed sentence: no text from a case, a picture or the model reaches the message. */
const NO_CASES = "The cases folder has no valid case.";
const MINUTE_MS = 60_000;
const CASE_ID = /^[a-z0-9-]+$/u;
const LAST_LINE =
  "These counts describe this model on this day on the demo's cases. They are not a guarantee for your own project.";

const PlantedSchema = z
  .object({
    category: z.enum(FINDING_CATEGORIES),
    picture: z
      .string()
      .refine((file) => isEvidencePath(file) && !file.includes(".."), "not a picture of the case"),
  })
  .strict();

const ExpectedSchema = z.object({ planted: z.union([z.null(), PlantedSchema]) }).strict();

type Planted = z.infer<typeof PlantedSchema>;

interface ValidCase {
  readonly dir: string;
  /** Null for a clean variant. */
  readonly planted: Planted | null;
}

interface Tally {
  planted: number;
  caught: number;
  missed: number;
  falselyFlagged: number;
}

/** Measures a model on a folder of labelled cases; nothing is written to the cases folder. */
export async function measureModel(input: MeasureInput): Promise<MeasureOutcome> {
  const { cases, skipped } = listCases(input.casesDir);
  if (cases.length === 0) return { kind: "stopped", why: "no_cases", message: NO_CASES };

  const model = modelSummary(input.settings);
  const planted = cases.filter((item) => item.planted !== null).length;
  const clean = cases.length - planted;

  if (input.dryRun) {
    let pictures = 0;
    for (const item of cases) {
      const outcome = await reviewReport({
        reportDir: item.dir,
        settings: input.settings,
        client: input.client,
        dismissed: [],
        dryRun: true,
        layerVersion: input.layerVersion,
      });
      if (outcome.kind === "dry_run") pictures += outcome.planned.length;
    }
    return { kind: "dry_run", model, cases: cases.length, planted, clean, pictures, skipped };
  }

  const now = input.now ?? Date.now;
  const maxMinutes = input.maxMinutes ?? input.settings.maxMinutes;
  const start = now();
  const counts = emptyCounts();
  let measured = 0;
  let measuredPlanted = 0;
  let answersUnusable = 0;
  let stoppedAtCap: { done: number; of: number } | null = null;

  for (const [index, item] of cases.entries()) {
    if (now() - start >= maxMinutes * MINUTE_MS) {
      stoppedAtCap = { done: index, of: cases.length };
      break;
    }
    const reviewed = await reviewCase(item.dir, input, maxMinutes);
    answersUnusable += reviewed.answersUnusable;
    tally(counts, item.planted, reviewed.findings);
    measured += 1;
    if (item.planted !== null) measuredPlanted += 1;
  }

  const rows = FINDING_CATEGORIES.map((category) => rowOf(category, counts[category]));
  return {
    kind: "done",
    model,
    rows,
    totals: rowOf("all", sumOf(counts)),
    cases: measured,
    planted: measuredPlanted,
    clean: measured - measuredPlanted,
    skipped,
    answersUnusable,
    stoppedAtCap,
  };
}

/** The text of a finished measure, for people. The numbers are the only content; no answer text is in it. */
export function formatMeasure(
  outcome: Extract<MeasureOutcome, { kind: "done" }>,
  day: string,
): string {
  const { model, cases, planted, clean, skipped, answersUnusable, stoppedAtCap } = outcome;
  const lines = [
    `Model: ${model.name} (${model.where}, ${model.host})`,
    `Date: ${day}`,
    `Cases: ${cases} (${planted} with a planted problem, ${clean} clean)${skipped > 0 ? `, ${skipped} skipped` : ""}`,
    ...outcome.rows
      .filter((row) => row.planted > 0 || row.caught > 0 || row.falselyFlagged > 0)
      .map(rowLine),
    rowLine(outcome.totals),
  ];
  if (answersUnusable > 0) lines.push(`Answers the layer could not use: ${answersUnusable}`);
  if (stoppedAtCap !== null) {
    lines.push(`Stopped at the time cap after ${stoppedAtCap.done} of ${stoppedAtCap.of} cases.`);
  }
  lines.push(LAST_LINE);
  return lines.join("\n");
}

function rowLine(row: CategoryRow): string {
  return `  ${row.category}  planted ${row.planted}  caught ${row.caught}  missed ${row.missed}  falsely flagged ${row.falselyFlagged}`;
}

function modelSummary(settings: AiSettings): ModelSummary {
  return {
    name: settings.model,
    interface: asHttpInterface(settings.interface),
    where: settings.where,
    host: hostOf(settings.baseUrl),
  };
}

/** The valid cases in name order, and how many sub-folders were not valid. */
function listCases(casesDir: string): { cases: ValidCase[]; skipped: number } {
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(casesDir, { withFileTypes: true });
  } catch {
    return { cases: [], skipped: 0 };
  }
  const cases: ValidCase[] = [];
  let skipped = 0;
  for (const entry of entries
    .filter((item) => item.isDirectory())
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) {
    const dir = path.join(casesDir, entry.name);
    const planted = CASE_ID.test(entry.name) ? readExpected(dir) : undefined;
    if (planted === undefined) skipped += 1;
    else cases.push({ dir, planted });
  }
  return { cases, skipped };
}

/** The planted problem of a case (null for a clean one), or undefined when expected.json is not valid. */
function readExpected(dir: string): Planted | null | undefined {
  let text: string;
  try {
    text = fs.readFileSync(path.join(dir, "expected.json"), "utf8");
  } catch {
    return undefined;
  }
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return undefined;
  }
  const parsed = ExpectedSchema.safeParse(value);
  return parsed.success ? parsed.data.planted : undefined;
}

interface CaseReview {
  readonly findings: readonly { readonly category: FindingCategory; readonly picture: string }[];
  readonly answersUnusable: number;
}

/**
 * Reviews one case on a temporary copy of it, so the review's own files never land in the cases folder.
 * A stopped review counts as no findings for the case; a picture with an unusable answer has none of its own.
 */
async function reviewCase(
  dir: string,
  input: MeasureInput,
  maxMinutes: number,
): Promise<CaseReview> {
  const none: CaseReview = { findings: [], answersUnusable: 0 };
  const work = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-measure-"));
  try {
    copyCase(dir, work, true);
    const outcome = await reviewReport({
      reportDir: work,
      settings: input.settings,
      client: input.client,
      dismissed: [],
      dryRun: false,
      layerVersion: input.layerVersion,
      maxMinutes,
    });
    if (outcome.kind !== "done") return none;
    // A picture whose answer could not be used has no findings; the findings of the others still count.
    return { findings: readFindings(work), answersUnusable: outcome.answersUnusable };
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
}

/** Copies a case's files (not its links) into `to`; the top-level `ai` folder is left out, as the review writes its own. */
function copyCase(from: string, to: string, top: boolean): void {
  for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
    if (top && entry.name === "ai") continue;
    const source = path.join(from, entry.name);
    const target = path.join(to, entry.name);
    if (entry.isDirectory()) {
      fs.mkdirSync(target);
      copyCase(source, target, false);
    } else if (entry.isFile()) {
      fs.copyFileSync(source, target);
    }
  }
}

/** The findings the review wrote in a folder; none when the file is missing or not of its shape. */
function readFindings(dir: string): CaseReview["findings"] {
  let text: string;
  try {
    text = fs.readFileSync(path.join(dir, "ai", "findings.json"), "utf8");
  } catch {
    return [];
  }
  return parseFindingsFile(text)?.findings ?? [];
}

/** Adds one case to the counts: a plant is caught by the finding on its picture, and every other finding is a false flag. */
function tally(
  counts: Record<FindingCategory, Tally>,
  planted: Planted | null,
  findings: CaseReview["findings"],
): void {
  if (planted === null) {
    for (const finding of findings) counts[finding.category].falselyFlagged += 1;
    return;
  }
  const row = counts[planted.category];
  row.planted += 1;
  const caughtBy = findings.findIndex(
    (finding) => finding.category === planted.category && finding.picture === planted.picture,
  );
  if (caughtBy >= 0) row.caught += 1;
  else row.missed += 1;
  findings.forEach((finding, index) => {
    if (index !== caughtBy) counts[finding.category].falselyFlagged += 1;
  });
}

function emptyCounts(): Record<FindingCategory, Tally> {
  const counts = {} as Record<FindingCategory, Tally>;
  for (const category of FINDING_CATEGORIES) {
    counts[category] = { planted: 0, caught: 0, missed: 0, falselyFlagged: 0 };
  }
  return counts;
}

function sumOf(counts: Record<FindingCategory, Tally>): Tally {
  const total: Tally = { planted: 0, caught: 0, missed: 0, falselyFlagged: 0 };
  for (const category of FINDING_CATEGORIES) {
    const row = counts[category];
    total.planted += row.planted;
    total.caught += row.caught;
    total.missed += row.missed;
    total.falselyFlagged += row.falselyFlagged;
  }
  return total;
}

function rowOf(category: FindingCategory | "all", tally: Tally): CategoryRow {
  return {
    category,
    planted: tally.planted,
    caught: tally.caught,
    missed: tally.missed,
    falselyFlagged: tally.falselyFlagged,
  };
}
