import fs from "node:fs";
import path from "node:path";
import type { FindingCategory } from "../report/ai-files.js";
import { parseAnswersFile, parseWorklistFile } from "../report/ai-files.js";
import { EXPLORATION_FILE } from "../report/explore-file.js";
import { type ReportFolder, ReportReadError, readReportFolder } from "../report/read.js";
import {
  type AnsweredPhoto,
  chooseInstructionsSha256,
  cleanChoice,
  NOT_AN_EXPLORATION,
  opinionsOf,
  type PhotoRef,
  photoRefsOf,
  readExploration,
  writeOpinions,
} from "./choose.js";
import { cleanReview } from "./clean.js";
import { buildDisclosure, hostOfSettings, writeDisclosure } from "./disclosure.js";
import {
  buildFindingsFile,
  type Dismissal,
  type PictureReading,
  publishAdvisory,
  writeFindings,
} from "./findings.js";
import { instructionsSha256 } from "./instructions.js";
import {
  type Candidate,
  candidatesOf,
  loadPicture,
  type ModelSummary,
  NOT_A_REPORT,
  sha256Hex,
} from "./review.js";
import type { AiSettings, CleanedAnswer } from "./types.js";

export interface ImportInput {
  /** A report folder, or an exploration folder (it holds explore.json). */
  readonly reportDir: string;
  readonly settings: AiSettings;
  readonly layerVersion: string;
  readonly dismissed: readonly Dismissal[];
  /** The project folder whose meyar-proposals folder receives an exploration's opinions; default the current folder. */
  readonly projectDir?: string;
  /** For an exploration folder: the screen pictures path.json records with no contact typed (cleanScreensOf); default none. */
  readonly cleanScreens?: ReadonlySet<string>;
  /** A clock in milliseconds, for tests; default `Date.now`. */
  readonly now?: () => number;
}

export type ImportStop =
  | "not_agent"
  | "not_a_report"
  | "not_an_exploration"
  | "no_worklist"
  | "model_mismatch"
  | "instructions_changed"
  | "answers_too_large"
  | "no_answers"
  | "answers_invalid"
  | "answers_empty";

/** The answers dropped before they were read, by reason; `forLeftOutPictures` is inside `notOnList`. */
export interface ImportDrops {
  readonly notOnList: number;
  readonly forLeftOutPictures: number;
  readonly duplicate: number;
  readonly changedPicture: number;
}

export type ImportOutcome =
  | {
      readonly kind: "stopped";
      readonly why: ImportStop;
      readonly message: string;
    }
  | {
      readonly kind: "done";
      readonly exit: 0 | 3;
      readonly model: ModelSummary;
      /** The pictures whose answer was accepted (on the list, unchanged), usable or not. */
      readonly read: number;
      readonly notListed: number;
      readonly byCategory: Readonly<Record<FindingCategory, number>>;
      readonly answersUnusable: number;
      readonly drops: ImportDrops;
      readonly dismissedLeftOut: number;
      readonly written: readonly string[];
    }
  | {
      /** An exploration folder: each element's opinion is written as a map-element proposal (research 17). */
      readonly kind: "exploration";
      readonly exit: 0 | 3;
      readonly model: ModelSummary;
      /** The photos the worklist listed. */
      readonly listed: number;
      /** The answers accepted (on the list, unchanged), usable or not. */
      readonly read: number;
      readonly answersUnusable: number;
      readonly drops: ImportDrops;
      /** The proposal files written, relative to the project folder. */
      readonly written: readonly string[];
    };

/* The fixed sentences of contracts/agent-route.md section 4; none carries a path or file contents. */
const NEEDS_AGENT = "meyar ai import needs interface: agent in the ai block";
const NO_WORKLIST = "no ai/worklist.json: run meyar ai review first";
const MODEL_MISMATCH =
  "the model in the config is not the one the worklist was made for: run meyar ai review again";
const INSTRUCTIONS_CHANGED =
  "the instructions changed since the worklist was made: run meyar ai review again";
const NO_WORKLIST_CHOOSE = "no ai/worklist.json: run meyar ai choose first";
const MODEL_MISMATCH_CHOOSE =
  "the model in the config is not the one the worklist was made for: run meyar ai choose again";
const INSTRUCTIONS_CHANGED_CHOOSE =
  "the instructions changed since the worklist was made: run meyar ai choose again";
const ANSWERS_TOO_LARGE = "answers.json is larger than 1 MiB";
const NO_ANSWERS = "no ai/answers.json: ask your agent to write it";
const ANSWERS_INVALID = "ai/answers.json is not an answers file of version 1.0";
const ANSWERS_EMPTY = "ai/answers.json holds no answers";

/** The most bytes of ai/worklist.json; a larger file is refused before it is read. */
const WORKLIST_MAX_BYTES = 5 * 1024 * 1024;
/** The most bytes of ai/answers.json, checked with `stat` before it is read (contract section 3). */
const ANSWERS_MAX_BYTES = 1_048_576;
/** Only the first entries of the answers file are looked at, so a huge file costs bounded work. */
const MAX_ANSWER_ENTRIES = 2000;

/**
 * `meyar ai import`: the developer's command. Reads only `ai/worklist.json`, `ai/answers.json` and the
 * pictures the worklist names, drops and counts every answer the contract refuses, and writes the findings
 * and the disclosure under `ai/` plus the advisory block — nothing else (contracts/agent-route.md section 4).
 */
export async function importAnswers(input: ImportInput): Promise<ImportOutcome> {
  const now = input.now ?? Date.now;
  const { settings, reportDir } = input;

  if (settings.interface !== "agent") return stopped("not_agent", NEEDS_AGENT);
  // An exploration folder holds explore.json and no report: its answers are the choice of each element, not findings.
  if (fs.existsSync(path.join(reportDir, EXPLORATION_FILE))) {
    return importExploration(input, settings);
  }

  let folder: ReportFolder;
  try {
    folder = await readReportFolder(reportDir);
  } catch (error) {
    if (error instanceof ReportReadError) {
      return stopped("not_a_report", NOT_A_REPORT);
    }
    throw error;
  }

  const worklist = await readWorklist(reportDir);
  if (worklist === null) return stopped("no_worklist", NO_WORKLIST);

  if (worklist.model.name !== settings.model || worklist.model.where !== settings.where) {
    return stopped("model_mismatch", MODEL_MISMATCH);
  }
  const instructionsSha = instructionsSha256(settings.notesIn);
  if (
    worklist.instructions.sha256 !== instructionsSha ||
    sha256Hex(new TextEncoder().encode(worklist.instructions.text)) !== instructionsSha
  ) {
    return stopped("instructions_changed", INSTRUCTIONS_CHANGED);
  }

  const entries = await readAnswers(reportDir);
  if (entries.kind !== "answers") return entries;

  // One candidatesOf pass over the report as it stands now: the contact_typed re-check of FR-085
  // runs on today's folder, not the folder the worklist was made from.
  const candidates = new Map<string, Candidate>(
    candidatesOf(folder).map((candidate) => [candidate.file, candidate]),
  );
  const listed = new Map(worklist.pictures.map((picture) => [picture.file, picture]));
  const leftOut = new Set(worklist.notListed.map((item) => item.file));
  const seen = new Set<string>();
  /** The accepted pictures, by name: the worklist's sha256 and bytes, and the cleaned answer or null. */
  const accepted = new Map<
    string,
    {
      sha256: string;
      bytes: number;
      answer: CleanedAnswer | null;
      relatesTo: string | null;
    }
  >();

  let notOnList = 0;
  let forLeftOutPictures = 0;
  let duplicate = 0;
  let changedPicture = 0;
  let answersUnusable = 0;
  let usable = 0;

  for (const entry of entries.answers.slice(0, MAX_ANSWER_ENTRIES)) {
    const onList = listed.get(entry.file);
    if (onList === undefined) {
      notOnList += 1;
      if (leftOut.has(entry.file)) forLeftOutPictures += 1;
      continue;
    }
    // The first entry for a name wins, whatever became of it; every later one is a duplicate.
    if (seen.has(entry.file)) {
      duplicate += 1;
      continue;
    }
    seen.add(entry.file);
    // FR-085: never accept an opinion on a picture the report now says was taken after a contact
    // detail was typed, even when a hostile worklist put it on the list.
    const candidate = candidates.get(entry.file);
    if (candidate?.contactTyped) {
      notOnList += 1;
      forLeftOutPictures += 1;
      continue;
    }
    // A name the run's own record does not know (a stray file in the evidence folder, or a name a hostile worklist
    // added) is not a picture Meyar could have listed: its answer is not kept.
    if (candidate === undefined) {
      notOnList += 1;
      continue;
    }
    const picture = await loadPicture(reportDir, entry.file);
    if (picture === null || sha256Hex(picture.bytes) !== onList.sha256) {
      changedPicture += 1;
      continue;
    }
    // The answer is untrusted: nothing of it is used except the cleaned result.
    const cleaned = cleanReview(entry.answer);
    if (!cleaned.usable) {
      answersUnusable += 1;
      accepted.set(entry.file, {
        sha256: onList.sha256,
        bytes: onList.bytes,
        answer: null,
        relatesTo: candidate.relatesTo,
      });
      continue;
    }
    usable += 1;
    accepted.set(entry.file, {
      sha256: onList.sha256,
      bytes: onList.bytes,
      answer: cleaned.answer,
      relatesTo: candidate.relatesTo,
    });
  }

  // The readings follow the worklist's picture order, not the answers' order.
  const readings: PictureReading[] = worklist.pictures.flatMap((picture) => {
    const got = accepted.get(picture.file);
    return got === undefined
      ? []
      : [
          {
            file: picture.file,
            sha256: picture.sha256,
            answer: got.answer,
            relatesTo: got.relatesTo,
          },
        ];
  });
  const sent = worklist.pictures.flatMap((picture) => {
    return accepted.has(picture.file)
      ? [{ file: picture.file, sha256: picture.sha256, bytes: picture.bytes }]
      : [];
  });

  const disclosure = buildDisclosure({
    settings,
    layerVersion: input.layerVersion,
    askedAt: new Date(now()).toISOString(),
    sent,
    notSent: worklist.notListed,
    capReached: worklist.capReached,
    answersUnusable,
    instructionsSha256: worklist.instructions.sha256,
    agent: {
      meyarSentNothing: true,
      readCheckedByMeyar: false,
      listed: worklist.pictures.length,
      answered: sent.length,
      answersNotOnList: notOnList,
      answersForLeftOutPictures: forLeftOutPictures,
      answersDuplicate: duplicate,
      answersChangedPicture: changedPicture,
    },
  });
  const findings = buildFindingsFile({ settings, readings, dismissed: input.dismissed });
  await writeDisclosure(reportDir, disclosure);
  await writeFindings(reportDir, findings);
  const advisory = await publishAdvisory(reportDir, findings, disclosure);

  // Every entry was looked at (a file with none stops earlier), so exit 3 is exactly "no answer was usable".
  const exit: 0 | 3 = usable === 0 ? 3 : 0;
  return {
    kind: "done",
    exit,
    model: {
      name: settings.model,
      interface: settings.interface,
      where: settings.where,
      host: hostOfSettings(settings),
    },
    read: accepted.size,
    notListed: worklist.notListed.length,
    byCategory: countsOf(findings.findings),
    answersUnusable,
    drops: { notOnList, forLeftOutPictures, duplicate, changedPicture },
    dismissedLeftOut: findings.dismissedLeftOut,
    written: [
      "ai/disclosure.json",
      "ai/findings.json",
      advisory.where === "report.html" ? "report.html" : "ai/findings.html",
    ],
  };
}

function stopped(why: ImportStop, message: string): ImportOutcome {
  return { kind: "stopped", why, message };
}

/**
 * `meyar ai import` on an exploration folder: the same sha256 and drop rules as a report's, with the photos recomputed from
 * explore.json and path.json. Each accepted answer goes to its element's opinion; the opinions become map-element proposals.
 */
async function importExploration(input: ImportInput, settings: AiSettings): Promise<ImportOutcome> {
  const now = input.now ?? Date.now;
  const { reportDir } = input;
  const read = readExploration(reportDir);
  if (!read.ok) return stopped("not_an_exploration", NOT_AN_EXPLORATION);

  const worklist = await readWorklist(reportDir);
  if (worklist === null) return stopped("no_worklist", NO_WORKLIST_CHOOSE);
  if (worklist.model.name !== settings.model || worklist.model.where !== settings.where) {
    return stopped("model_mismatch", MODEL_MISMATCH_CHOOSE);
  }
  const instructionsSha = chooseInstructionsSha256();
  if (
    worklist.instructions.sha256 !== instructionsSha ||
    sha256Hex(new TextEncoder().encode(worklist.instructions.text)) !== instructionsSha
  ) {
    return stopped("instructions_changed", INSTRUCTIONS_CHANGED_CHOOSE);
  }

  const entries = await readAnswers(reportDir);
  if (entries.kind !== "answers") return entries;

  // The photos as the folder stands now (FR-085 as for a report): the contact re-check runs on today's path.json.
  // With no clean screens given, no photo is kept: a missing record counts as after a contact.
  const refs = photoRefsOf(read.exploration, input.cleanScreens ?? new Set<string>(), null).refs;
  const refByFile = new Map<string, PhotoRef>();
  for (const ref of refs) {
    if (!refByFile.has(ref.file)) refByFile.set(ref.file, ref);
  }
  const listed = new Map(worklist.pictures.map((picture) => [picture.file, picture]));
  const leftOut = new Set(worklist.notListed.map((item) => item.file));
  const seen = new Set<string>();
  const answered: AnsweredPhoto[] = [];
  let notOnList = 0;
  let forLeftOutPictures = 0;
  let duplicate = 0;
  let changedPicture = 0;
  let answersUnusable = 0;

  for (const entry of entries.answers.slice(0, MAX_ANSWER_ENTRIES)) {
    const onList = listed.get(entry.file);
    if (onList === undefined) {
      notOnList += 1;
      if (leftOut.has(entry.file)) forLeftOutPictures += 1;
      continue;
    }
    // The first entry for a name wins, whatever became of it; every later one is a duplicate.
    if (seen.has(entry.file)) {
      duplicate += 1;
      continue;
    }
    seen.add(entry.file);
    const ref = refByFile.get(entry.file);
    // A name the exploration does not know, or a photo taken after a contact detail was typed, is never kept.
    if (ref === undefined) {
      notOnList += 1;
      continue;
    }
    if (ref.afterContact) {
      notOnList += 1;
      forLeftOutPictures += 1;
      continue;
    }
    const picture = await loadPicture(reportDir, entry.file);
    if (picture === null || sha256Hex(picture.bytes) !== onList.sha256) {
      changedPicture += 1;
      continue;
    }
    // The answer is untrusted: only the one of the three words that cleanChoice takes is used.
    const answer = cleanChoice(entry.answer);
    if (answer === null) answersUnusable += 1;
    answered.push({ ref, sha256: onList.sha256, answer });
  }

  const written = await writeOpinions(
    {
      projectDir: input.projectDir ?? process.cwd(),
      model: settings.model,
      interface: settings.interface,
      on: new Date(now()).toISOString().slice(0, 10),
      report: reportDir,
    },
    opinionsOf(refs, answered),
  );
  const usable = answered.length - answersUnusable;
  return {
    kind: "exploration",
    // Every entry was looked at, so exit 3 is exactly "no answer was usable", as for a report.
    exit: usable === 0 ? 3 : 0,
    model: {
      name: settings.model,
      interface: settings.interface,
      where: settings.where,
      host: hostOfSettings(settings),
    },
    listed: worklist.pictures.length,
    read: answered.length,
    answersUnusable,
    drops: { notOnList, forLeftOutPictures, duplicate, changedPicture },
    written,
  };
}

/** The parsed worklist of the folder, or null when it is missing, over 5 MiB, or not of the schema. */
async function readWorklist(reportDir: string) {
  const file = path.join(reportDir, "ai", "worklist.json");
  let stat: fs.Stats;
  try {
    stat = await fs.promises.stat(file);
  } catch {
    return null;
  }
  if (stat.size > WORKLIST_MAX_BYTES) return null;
  let text: string;
  try {
    text = await fs.promises.readFile(file, "utf8");
  } catch {
    return null;
  }
  return parseWorklistFile(text);
}

/** The answers list of the folder, or the stop the contract gives for each way the file can be wrong. */
async function readAnswers(
  reportDir: string,
): Promise<{ kind: "answers"; answers: { file: string; answer: unknown }[] } | ImportOutcome> {
  const file = path.join(reportDir, "ai", "answers.json");
  let stat: fs.Stats;
  try {
    stat = await fs.promises.stat(file);
  } catch {
    return stopped("no_answers", NO_ANSWERS);
  }
  // The size is checked before the file is read, so a huge file is never even opened.
  if (stat.size > ANSWERS_MAX_BYTES) return stopped("answers_too_large", ANSWERS_TOO_LARGE);
  let text: string;
  try {
    text = await fs.promises.readFile(file, "utf8");
  } catch {
    return stopped("no_answers", NO_ANSWERS);
  }
  const parsed = parseAnswersFile(text);
  if (parsed === null) return stopped("answers_invalid", ANSWERS_INVALID);
  if (parsed.answers.length === 0) return stopped("answers_empty", ANSWERS_EMPTY);
  return { kind: "answers", answers: parsed.answers };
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
