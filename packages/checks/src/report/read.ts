import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { ENTRY_KINDS } from "../entry/schema.js";
import { type PathRecord, parsePathRecord } from "../run/path.js";
import type { RunReport } from "../run/types.js";
import {
  type DisclosureFile,
  type FindingsFile,
  parseDisclosureFile,
  parseFindingsFile,
} from "./ai-files.js";
import { EVIDENCE_FOLDER, isEvidencePath } from "./files.js";
import { ENTRY_OUTCOME_TEXT, ENTRY_REFUSAL_TEXT } from "./text.js";

export interface ReportFolder {
  readonly dir: string;
  readonly report: RunReport;
  readonly path: PathRecord | null;
  readonly findings: FindingsFile | null;
  readonly disclosure: DisclosureFile | null;
  /** Evidence names such as "evidence/screen-1.jpg", sorted; files only. */
  readonly evidence: readonly string[];
  /** The optional files that are absent or invalid, from the fixed list. */
  readonly missing: readonly string[];
}

/** A report folder that cannot be opened. The message never carries file contents. */
export class ReportReadError extends Error {}

const OPTIONAL_FILES = ["path.json", "ai/findings.json", "ai/disclosure.json"] as const;

/** Reads a report folder. Only report.json is required; the other files are optional and only read. */
export async function readReportFolder(dir: string): Promise<ReportFolder> {
  const report = await readReport(dir);
  const pathRecord = parsePathRecord((await readOptional(dir, "path.json")) ?? "");
  const findings = parseFindingsFile((await readOptional(dir, "ai/findings.json")) ?? "");
  const disclosure = parseDisclosureFile((await readOptional(dir, "ai/disclosure.json")) ?? "");
  const loaded = [pathRecord !== null, findings !== null, disclosure !== null];
  const missing = OPTIONAL_FILES.filter((_name, index) => !loaded[index]);
  return {
    dir,
    report,
    path: pathRecord,
    findings,
    disclosure,
    evidence: await listEvidence(dir),
    missing,
  };
}

/**
 * The absolute path of a file inside the report folder, or null when the name is not one of the files a
 * report folder holds, or when it would leave the folder.
 */
export function reportFilePath(dir: string, relative: string): string | null {
  if (
    path.isAbsolute(relative) ||
    relative.includes("..") ||
    relative.includes("\\") ||
    relative.includes("\0")
  ) {
    return null;
  }
  const allowed =
    relative === "ai/findings.json" ||
    relative === "ai/disclosure.json" ||
    relative === "path.json" ||
    relative === "report.json" ||
    isEvidencePath(relative);
  if (!allowed) return null;
  const root = path.resolve(dir);
  const target = path.resolve(root, relative);
  return target.startsWith(`${root}${path.sep}`) ? target : null;
}

/** Far above what a run can write: ten entry steps and their covers for each of forty journeys. */
const MAX_RECORDS = 2000;
const ShortText = z.string().max(200);
const Step = z.number().int().min(0).max(1000).nullable();
const PagePart = z.string().min(1).max(60).nullable();
/** Named words the entry steps and covers use; a value from another Meyar is refused, not shown. */
const OutcomeWord = z
  .string()
  .refine((word) => Object.hasOwn(ENTRY_OUTCOME_TEXT, word), "an entry outcome");
const RefusalWord = z
  .string()
  .refine((word) => Object.hasOwn(ENTRY_REFUSAL_TEXT, word), "an entry refusal");
const Count = z.number().int().min(0);

/**
 * The fields spec 010 added to report.json. Each is checked strictly when it is present, so a report this Meyar
 * does not understand is refused; an older report has none of them and is read as before.
 */
const EntryFieldsSchema = z
  .object({
    entry: z
      .array(
        z
          .object({
            scenario: PagePart,
            step: Step,
            page: PagePart,
            id: z.string().min(1).max(60),
            kind: z.enum(ENTRY_KINDS),
            value: ShortText.nullable(),
            outcome: OutcomeWord,
            reason: RefusalWord.optional(),
            control: z.string().max(80).optional(),
            uncertain: z.literal(true).optional(),
          })
          .strict(),
      )
      .max(MAX_RECORDS)
      .optional(),
    covers: z
      .array(
        z
          .object({
            scenario: PagePart,
            step: Step,
            page: PagePart,
            extent: z.enum(["page", "element"]),
            element: z.string().max(200).nullable(),
            inFrame: z.boolean(),
            photo: z.string().max(200).nullable(),
            handledBy: z.string().max(60).nullable(),
            returned: z.boolean(),
          })
          .strict(),
      )
      .max(MAX_RECORDS)
      .optional(),
    prompts: z
      .object({
        dialogs: z
          .object({
            alert: Count,
            confirm: Count,
            prompt: Count,
            beforeunload: Count,
          })
          .strict(),
        permissions: z.object({ geolocation: Count, notifications: Count }).strict(),
      })
      .strict()
      .optional(),
    approvals: z
      .object({
        map: z.enum(["accepted", "changed"]).nullable(),
        mapHow: z.enum(["chat", "terminal"]).nullable(),
        mapOn: z.string().max(40).nullable(),
        entry: z.object({ chat: Count, terminal: Count }).strict(),
      })
      .strict()
      .optional(),
  })
  .passthrough();

async function readReport(dir: string): Promise<RunReport> {
  let text: string;
  try {
    text = await fs.promises.readFile(path.join(dir, "report.json"), "utf8");
  } catch {
    throw new ReportReadError("report.json is missing or cannot be read");
  }
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new ReportReadError("report.json is not valid JSON");
  }
  if (!isReportShape(value)) throw new ReportReadError("report.json does not look like a report");
  if (!EntryFieldsSchema.safeParse(value).success) {
    throw new ReportReadError(
      "report.json holds an entry, cover, prompt or approval record " +
        "this Meyar version does not read",
    );
  }
  return value;
}

/** Checks only what the dashboard needs, so older reports still open. */
function isReportShape(value: unknown): value is RunReport {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.reportVersion === "string" &&
    Array.isArray(candidate.results) &&
    typeof candidate.counts === "object" &&
    candidate.counts !== null
  );
}

async function readOptional(dir: string, relative: string): Promise<string | null> {
  try {
    return await fs.promises.readFile(path.join(dir, ...relative.split("/")), "utf8");
  } catch {
    return null;
  }
}

async function listEvidence(dir: string): Promise<string[]> {
  let entries: fs.Dirent[];
  try {
    entries = await fs.promises.readdir(path.join(dir, EVIDENCE_FOLDER), { withFileTypes: true });
  } catch {
    return [];
  }
  return entries
    .filter((entry) => entry.isFile() && isEvidencePath(`${EVIDENCE_FOLDER}/${entry.name}`))
    .map((entry) => `${EVIDENCE_FOLDER}/${entry.name}`)
    .sort();
}
