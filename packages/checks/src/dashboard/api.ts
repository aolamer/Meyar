import type { Platform } from "../profile.js";
import type { DisclosureFile, FindingsFile } from "../report/ai-files.js";
import type { ReportFolder } from "../report/read.js";
import type { Bilingual } from "../report/text.js";
import type { EvidenceRecord, ResultStatus, RuleResult } from "../run/types.js";

/** The `path.json` record, taken from the reader so this file imports nothing from run/ but types. */
export type PathRecord = NonNullable<ReportFolder["path"]>;

/** How many rules gave each of the five results in one run. Kept apart: never a single number. */
export interface RunCounts {
  pass: number;
  fail: number;
  notApplicable: number;
  couldNotTest: number;
  mapStale: number;
}

/** The persona a run was made for, from an optional field of report.json. */
export interface PersonaHeader {
  id: string;
  text: string;
}

/** One line of the runs bar: a run's id is its index in the list the server built. */
export interface RunSummary {
  id: number;
  /** The folder's base name only, never a path. */
  folder: string;
  generatedAt: string;
  platform: Platform;
  persona: PersonaHeader | null;
  counts: RunCounts;
  /** "partial: …" when the run checked part of the pack, else null (partialText, in both languages). */
  partial: Bilingual | null;
}

/** The fixed words above a run's not-chosen list, from report/text.ts so the page never types them. */
export interface NotChosenWords {
  heading: Bilingual;
  sentence: Bilingual;
}

/** A row of a run's results: the same fields and values as the report's own entry. */
export type RunResultRow = RuleResult;

export interface RunHeader {
  generatedAt: string;
  store: string;
  platform: Platform;
  persona: PersonaHeader | null;
  toolVersion: string;
  packId: string;
  packVersion: string;
  score: number | null;
  timedOut: boolean;
  /** The level of a run against a production backend, from report.json; null on a test run. */
  production: "read_only" | "full" | null;
  /** The same words as RunSummary.partial; null when the run checked everything. */
  partial: Bilingual | null;
}

/** One run in full. Optional files are null when absent, and `missing` names them. */
export interface RunDetail {
  id: number;
  folder: string;
  header: RunHeader;
  results: RunResultRow[];
  path: PathRecord | null;
  findings: FindingsFile | null;
  disclosure: DisclosureFile | null;
  /** Evidence file names such as "evidence/screen-1.jpg", sorted. */
  evidence: string[];
  /** The report's own record of each kept photo: the element read, the page it was on and the file. It is how a result is tied to a screen. */
  evidenceRecords: EvidenceRecord[];
  /** The optional files the folder lacks, from the reader's fixed list. */
  missing: string[];
  /** Rules that apply to the profile and were not chosen, at most 500 ids of at most 200 characters; else empty. */
  notChosen: string[];
  /** The heading and sentence over notChosen; null when the list is empty. */
  notChosenWords: NotChosenWords | null;
}

export interface DiffRow {
  ruleId: string;
  scenario: string | null;
  a: ResultStatus | null;
  b: ResultStatus | null;
  /** False for a rule only one run has when either run checked part of the pack: it is not compared. */
  differs: boolean;
}

/** The result of each rule in two runs, one row per rule and scenario found in either. */
export interface Diff {
  a: number;
  b: number;
  rows: DiffRow[];
  /** The "Not compared: N" words when either run is a part and a rule only one run has is counted; else null. */
  notCompared: Bilingual | null;
}
