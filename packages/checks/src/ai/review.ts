import crypto from "node:crypto";
import type { FindingCategory } from "../report/ai-files.js";
import { isEvidencePath, readEvidence } from "../report/files.js";
import { type ReportFolder, ReportReadError, readReportFolder } from "../report/read.js";
import { cleanReview } from "./clean.js";
import type { AskResult, ModelClient, PictureMime } from "./client/client.js";
import { buildDisclosure, hostOf, writeDisclosure } from "./disclosure.js";
import {
  buildFindingsFile,
  type Dismissal,
  type PictureReading,
  publishAdvisory,
  writeFindings,
} from "./findings.js";
import { instructionsSha256, reviewInstructions } from "./instructions.js";
import { REVIEW_SCHEMA } from "./schema.js";
import {
  type AiSettings,
  asHttpInterface,
  type CleanedAnswer,
  type HttpInterface,
} from "./types.js";

export interface ReviewInput {
  readonly reportDir: string;
  readonly settings: AiSettings;
  readonly client: ModelClient;
  readonly dismissed: readonly Dismissal[];
  readonly dryRun: boolean;
  readonly layerVersion: string;
  /** Flags may set these; when absent the settings' values are the caps. Already range-checked by the caller. */
  readonly maxImages?: number;
  readonly maxMinutes?: number;
  /** A clock in milliseconds, for tests; default `Date.now`. */
  readonly now?: () => number;
}

export interface PlannedPicture {
  readonly file: string;
  readonly bytes: number;
  readonly sha256: string;
}

export interface ModelSummary {
  readonly name: string;
  readonly interface: HttpInterface;
  readonly where: "local" | "hosted";
  readonly host: string;
}

type NotSentReason = "contact_typed" | "too_large" | "cap" | "unreadable";

export type ReviewOutcome =
  | {
      readonly kind: "stopped";
      readonly why: "not_a_report" | "no_pictures";
      readonly message: string;
    }
  | {
      readonly kind: "dry_run";
      readonly model: ModelSummary;
      readonly planned: readonly PlannedPicture[];
      readonly notSent: readonly { file: string; why: NotSentReason }[];
    }
  | {
      readonly kind: "done";
      readonly exit: 0 | 3;
      readonly model: ModelSummary;
      readonly read: number;
      readonly left: number;
      readonly byCategory: Readonly<Record<FindingCategory, number>>;
      readonly answersUnusable: number;
      readonly dismissedLeftOut: number;
      readonly capReached: string | null;
      readonly written: readonly string[];
    };

/* The fixed sentences: none carries a path, a picture name or any text from the report or the model. */
const NOT_A_REPORT = "The folder is not a report: report.json is missing or cannot be read.";
const NO_PICTURES = "The report has no picture the layer can read.";
const ASK_TEXT = "Report what is wrong in this picture, in the listed categories only.";
const MAX_OUTPUT_TOKENS = 1500;
const ASK_TIMEOUT_MS = 60_000;
const MINUTE_MS = 60_000;
const BYTES_PER_KB = 1024;
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** Pictures the layer may read in a finished run; never writes to a report's own files. */
export async function reviewReport(input: ReviewInput): Promise<ReviewOutcome> {
  const now = input.now ?? Date.now;
  const start = now();
  const { settings, client, dryRun } = input;

  let folder: ReportFolder;
  try {
    folder = await readReportFolder(input.reportDir);
  } catch (error) {
    if (error instanceof ReportReadError) {
      return { kind: "stopped", why: "not_a_report", message: NOT_A_REPORT };
    }
    throw error;
  }

  const model: ModelSummary = {
    name: settings.model,
    interface: asHttpInterface(settings.interface),
    where: settings.where,
    host: hostOf(settings.baseUrl),
  };
  const candidates = candidatesOf(folder);
  if (candidates.length === 0) return { kind: "stopped", why: "no_pictures", message: NO_PICTURES };

  const maxImages = input.maxImages ?? settings.maxImages;
  const maxMinutes = input.maxMinutes ?? settings.maxMinutes;
  const maxBytes = settings.maxImageKb * BYTES_PER_KB;

  // One picture is read at a time, so a folder of hundreds of screens never sits in memory whole.
  const notSent: { file: string; why: NotSentReason }[] = [];
  const planned: PlannedPicture[] = [];
  const sent: { file: string; sha256: string; bytes: number }[] = [];
  const readings: PictureReading[] = [];
  let taken = 0;
  let answersUnusable = 0;
  let capReached: string | null = null;

  for (const candidate of candidates) {
    if (candidate.contactTyped) {
      notSent.push({ file: candidate.file, why: "contact_typed" });
      continue;
    }
    const picture = await loadPicture(input.reportDir, candidate.file);
    if (picture === null) {
      notSent.push({ file: candidate.file, why: "unreadable" });
      continue;
    }
    if (picture.bytes.length > maxBytes) {
      notSent.push({ file: candidate.file, why: "too_large" });
      continue;
    }
    if (capReached === null && taken >= maxImages) capReached = "images";
    if (capReached === null && now() - start >= maxMinutes * MINUTE_MS) capReached = "minutes";
    if (capReached !== null) {
      notSent.push({ file: candidate.file, why: "cap" });
      continue;
    }
    taken += 1;
    const sha256 = sha256Hex(picture.bytes);
    if (dryRun) {
      planned.push({ file: candidate.file, bytes: picture.bytes.length, sha256 });
      continue;
    }
    const reply = await askOne(client, settings, picture);
    sent.push({ file: candidate.file, sha256, bytes: picture.bytes.length });
    readings.push({
      file: candidate.file,
      sha256,
      answer: reply.answer,
      relatesTo: candidate.relatesTo,
    });
    if (reply.answer === null) answersUnusable += 1;
    if (reply.stop !== null) capReached = reply.stop;
  }

  if (dryRun) return { kind: "dry_run", model, planned, notSent };

  const left = notSent.filter((item) => item.why === "cap").length;
  if (sent.length === 0) {
    return {
      kind: "done",
      exit: 0,
      model,
      read: 0,
      left,
      byCategory: countsOf([]),
      answersUnusable: 0,
      dismissedLeftOut: 0,
      capReached,
      written: [],
    };
  }

  const disclosure = buildDisclosure({
    settings,
    layerVersion: input.layerVersion,
    askedAt: new Date(start).toISOString(),
    sent,
    notSent,
    capReached,
    answersUnusable,
    instructionsSha256: instructionsSha256(settings.notesIn),
  });
  const findings = buildFindingsFile({ settings, readings, dismissed: input.dismissed });
  await writeDisclosure(input.reportDir, disclosure);
  await writeFindings(input.reportDir, findings);
  const advisory = await publishAdvisory(input.reportDir, findings, disclosure);

  // Exit 3 only when the layer tried and not one answer could be used; a cap or a guard is not a failure.
  const exit = answersUnusable === sent.length ? 3 : 0;
  return {
    kind: "done",
    exit,
    model,
    read: sent.length,
    left,
    byCategory: countsOf(findings.findings),
    answersUnusable,
    dismissedLeftOut: findings.dismissedLeftOut,
    capReached,
    written: [
      "ai/disclosure.json",
      "ai/findings.json",
      advisory.where === "report.html" ? "report.html" : "ai/findings.html",
    ],
  };
}

interface Candidate {
  readonly file: string;
  readonly contactTyped: boolean;
  /** The rule id of a failed result of the same scenario, or null. A link for people, never a merge. */
  readonly relatesTo: string | null;
}

/** The pictures to consider: each screen's picture in path order, then the evidence photos not already listed. */
function candidatesOf(folder: ReportFolder): Candidate[] {
  const out: Candidate[] = [];
  const listed = new Set<string>();
  for (const screen of folder.path?.screens ?? []) {
    if (screen.picture === null || listed.has(screen.picture)) continue;
    listed.add(screen.picture);
    out.push({
      file: screen.picture,
      contactTyped: screen.contactTyped,
      relatesTo: failedRuleFor(folder, screen.scenario),
    });
  }
  const evidence = Array.isArray(folder.report.evidence) ? folder.report.evidence : [];
  for (const record of evidence) {
    if (listed.has(record.file)) continue;
    listed.add(record.file);
    out.push({ file: record.file, contactTyped: false, relatesTo: null });
  }
  return out;
}

function failedRuleFor(folder: ReportFolder, scenario: string): string | null {
  const hit = folder.report.results.find(
    (result) => result.status === "fail" && result.scenario === scenario,
  );
  return hit?.ruleId ?? null;
}

interface LoadedPicture {
  readonly bytes: Uint8Array;
  readonly mime: PictureMime;
}

/** The bytes of an evidence file and its type, or null when it is missing or not a PNG or JPEG. */
async function loadPicture(dir: string, file: string): Promise<LoadedPicture | null> {
  if (!isEvidencePath(file)) return null;
  let bytes: Uint8Array | null;
  try {
    bytes = await readEvidence(dir, file);
  } catch {
    return null;
  }
  if (bytes === null) return null;
  const mime = mimeOf(bytes);
  return mime === null ? null : { bytes, mime };
}

function mimeOf(bytes: Uint8Array): PictureMime | null {
  if (PNG_SIGNATURE.every((byte, index) => bytes[index] === byte)) return "image/png";
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return "image/jpeg";
  return null;
}

function sha256Hex(bytes: Uint8Array): string {
  return crypto.createHash("sha256").update(bytes).digest("hex");
}

interface Reply {
  /** Null when the answer could not be used. */
  readonly answer: CleanedAnswer | null;
  /** Set when the answer says to stop asking at once: a key that is refused, or a quota that is spent. */
  readonly stop: "auth" | "quota" | null;
}

/** One call for one picture. A call that throws counts as an unusable answer, so the rest of the run is still reported. */
async function askOne(
  client: ModelClient,
  settings: AiSettings,
  picture: LoadedPicture,
): Promise<Reply> {
  let result: AskResult;
  try {
    result = await client.ask({
      system: reviewInstructions(settings.notesIn),
      text: ASK_TEXT,
      picture: { bytes: picture.bytes, mime: picture.mime },
      schema: REVIEW_SCHEMA,
      maxOutputTokens: MAX_OUTPUT_TOKENS,
      timeoutMs: ASK_TIMEOUT_MS,
    });
  } catch {
    return { answer: null, stop: null };
  }
  if (!result.ok) {
    const stop = result.why === "auth" || result.why === "quota" ? result.why : null;
    return { answer: null, stop };
  }
  if (result.stop === "refusal" || result.stop === "length") return { answer: null, stop: null };
  const cleaned = cleanReview(result.json);
  return { answer: cleaned.usable ? cleaned.answer : null, stop: null };
}

function countsOf(
  findings: readonly { readonly category: FindingCategory }[],
): Record<FindingCategory, number> {
  const counts: Record<FindingCategory, number> = {
    cut_off_or_overlap: 0,
    not_translated: 0,
    layout_breaks: 0,
    confusing_wording: 0,
    dead_end: 0,
    other: 0,
  };
  for (const finding of findings) counts[finding.category] += 1;
  return counts;
}
