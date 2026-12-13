import fs from "node:fs";
import path from "node:path";
import type { Platform } from "../profile.js";
import { isEvidencePath } from "../report/files.js";
import { type ReportFolder, readReportFolder, reportFilePath } from "../report/read.js";
import {
  SIGNALS_JSON_FILE,
  type SignalsFile,
  type SignalsFileCall,
  type SignalsFileEvent,
} from "../report/signals-file.js";
import {
  type Bilingual,
  NOT_CHOSEN_TEXT,
  NOT_COMPARED_TEXT,
  type PersonaFacts,
  partialText,
  personaText,
  SIGNALS_TEXT,
  TRACKING_TEXT,
} from "../report/text.js";
import type { ResultStatus, RunReport } from "../run/types.js";
import { identifyingNames, isIdentifying } from "../signals/identifying.js";
import type {
  Diff,
  DiffRow,
  NotChosenWords,
  PersonaHeader,
  RunCounts,
  RunDetail,
  RunSummary,
} from "./api.js";

/** The longest persona text the dashboard shows (a real sentence is about 210 at most, its whole fixed-pixel statement included); a longer one is cut, never rejected. */
const PERSONA_TEXT_LIMIT = 240;
/** The longest not-chosen list the dashboard takes from a report, and the longest id in it. */
const NOT_CHOSEN_LIMIT = 500;
const NOT_CHOSEN_ID_LIMIT = 200;
const REPORT_FILE = "report.json";

/** A request the dashboard refuses, with a message that is safe to print. */
export class DashboardArgError extends Error {}

/** A report folder the dashboard has read. `id` is its index in the list; `name` its base name. `signals` is null when the folder has no signals.json. */
export interface Run {
  readonly id: number;
  readonly name: string;
  readonly folder: ReportFolder;
  readonly signals: StoreSignals | null;
}

/**
 * One step of signals.json as the page shows it: its calls, its tracking events and its unreadable
 * requests, with the console error count the report kept for the same step (a count, not store text).
 */
export interface StoreStep {
  readonly scenario: string;
  readonly step: number;
  readonly consoleErrors: number | null;
  readonly calls: readonly SignalsFileCall[];
  readonly tracking: readonly SignalsFileEvent[];
  readonly unreadable: readonly { readonly endpoint: string; readonly count: number }[];
}

/** The fixed words the page shows around store text, taken from report/text.ts so the two never drift. */
export interface StoreLabels {
  readonly frame: typeof SIGNALS_TEXT.frame;
  readonly frameNote: typeof SIGNALS_TEXT.frameNote;
  readonly step: typeof SIGNALS_TEXT.step;
  readonly callsTitle: typeof SIGNALS_TEXT.callsTitle;
  readonly noCalls: typeof SIGNALS_TEXT.noCalls;
  readonly status: typeof SIGNALS_TEXT.status;
  readonly answerTime: typeof SIGNALS_TEXT.answerTime;
  readonly shapeFailed: typeof SIGNALS_TEXT.shapeFailed;
  readonly outcome: typeof SIGNALS_TEXT.outcome;
  readonly block: typeof TRACKING_TEXT.block;
  readonly present: typeof TRACKING_TEXT.present;
  readonly identifying: typeof TRACKING_TEXT.identifying;
  readonly otherNames: typeof TRACKING_TEXT.otherNames;
  readonly params: typeof TRACKING_TEXT.params;
  readonly none: typeof TRACKING_TEXT.none;
  readonly consent: typeof TRACKING_TEXT.consent;
  readonly consentValue: typeof TRACKING_TEXT.consentValue;
  readonly delivered: typeof TRACKING_TEXT.delivered;
  readonly blocked: typeof TRACKING_TEXT.blocked;
}

/** A run's signals.json, shaped for the page: its steps, and the labels the page shows around them. */
export interface StoreSignals {
  readonly steps: readonly StoreStep[];
  readonly labels: StoreLabels;
}

/** One run in full, with its store signals (null when the folder has no signals.json). */
export interface RunDetailView extends RunDetail {
  readonly signals: StoreSignals | null;
}

const STORE_LABELS: StoreLabels = {
  frame: SIGNALS_TEXT.frame,
  frameNote: SIGNALS_TEXT.frameNote,
  step: SIGNALS_TEXT.step,
  callsTitle: SIGNALS_TEXT.callsTitle,
  noCalls: SIGNALS_TEXT.noCalls,
  status: SIGNALS_TEXT.status,
  answerTime: SIGNALS_TEXT.answerTime,
  shapeFailed: SIGNALS_TEXT.shapeFailed,
  outcome: SIGNALS_TEXT.outcome,
  block: TRACKING_TEXT.block,
  present: TRACKING_TEXT.present,
  identifying: TRACKING_TEXT.identifying,
  otherNames: TRACKING_TEXT.otherNames,
  params: TRACKING_TEXT.params,
  none: TRACKING_TEXT.none,
  consent: TRACKING_TEXT.consent,
  consentValue: TRACKING_TEXT.consentValue,
  delivered: TRACKING_TEXT.delivered,
  blocked: TRACKING_TEXT.blocked,
};

/** The absolute report folders named by the arguments, in order, without duplicates. */
export async function discoverRunFolders(args: readonly string[]): Promise<string[]> {
  if (args.length === 0) throw new DashboardArgError("Give one or more report folders.");
  const found: string[] = [];
  for (const arg of args) {
    const folders = await reportFoldersIn(arg);
    if (folders === null) {
      throw new DashboardArgError(`${arg} is not a report folder and holds no report folders.`);
    }
    found.push(...folders);
  }
  return [...new Set(found)];
}

/** Reads each report folder; a folder that cannot be read is an error, never skipped. */
export async function loadRuns(folders: readonly string[]): Promise<Run[]> {
  const runs: Run[] = [];
  for (const [id, folder] of folders.entries()) {
    const name = path.basename(folder);
    try {
      const read = await readReportFolder(folder);
      runs.push({ id, name, folder: read, signals: await readSignals(folder, read.report) });
    } catch {
      throw new DashboardArgError(`${name} is not a readable report.`);
    }
  }
  return runs;
}

/** The runs bar: one summary per run, with the five counts kept apart. */
export function runSummaries(runs: readonly Run[]): RunSummary[] {
  return runs.map((run) => ({
    id: run.id,
    folder: run.name,
    generatedAt: run.folder.report.generatedAt,
    platform: platformOf(run.folder.report),
    persona: personaOf(run.folder.report),
    counts: countsOf(run.folder.report),
    partial: partialOf(run.folder.report),
  }));
}

/**
 * The platform a report states, read from the report itself. This mirrors platformOf in run/types.ts
 * because src/dashboard may import only types from run/ (ai-boundary test).
 */
function platformOf(report: RunReport): Platform {
  return report.platform ?? "web";
}

/**
 * The level of a run against a production backend, read from report.json's backend record. This
 * mirrors the shape in run/types.ts because src/dashboard may import only types from run/. Null
 * unless the record names kind "production" with a scope of the two levels, so an old report and a
 * hand-edited one that is not a production record both read as a test run.
 */
function productionOf(report: RunReport): "read_only" | "full" | null {
  const value: unknown = "backend" in report ? report.backend : undefined;
  if (typeof value !== "object" || value === null) return null;
  const record = value as Record<string, unknown>;
  if (record.kind !== "production") return null;
  return record.scope === "read_only" || record.scope === "full" ? record.scope : null;
}

/** One run in full: its header, its results as written, and the optional files it has or lacks. */
export function runDetail(run: Run): RunDetailView {
  const report = run.folder.report;
  const notChosen = notChosenOf(report);
  return {
    id: run.id,
    folder: run.name,
    header: {
      generatedAt: report.generatedAt,
      store: report.store,
      platform: platformOf(report),
      persona: personaOf(report),
      toolVersion: report.tool.version,
      packId: report.pack.id,
      packVersion: report.pack.version,
      score: report.score,
      timedOut: report.timedOut,
      production: productionOf(report),
      partial: partialOf(report),
    },
    results: [...report.results],
    path: run.folder.path,
    findings: run.folder.findings,
    disclosure: run.folder.disclosure,
    evidence: [...run.folder.evidence],
    evidenceRecords: Array.isArray(report.evidence)
      ? report.evidence.map((item) => ({ ...item }))
      : [],
    missing: [...run.folder.missing],
    signals: run.signals,
    notChosen,
    notChosenWords: notChosenWordsOf(notChosen),
  };
}

/**
 * The words that say a run checked part of the pack, in both languages; null for a run that checked
 * everything, an older report, or a hand-edited choice that is not a part with three lists of strings
 * (the same check productionOf makes). Never throws: a report is read from disk.
 */
function partialOf(report: RunReport): Bilingual | null {
  const value: unknown = "choice" in report ? report.choice : undefined;
  if (!isRecord(value) || value.kind !== "part") return null;
  for (const list of [value.areas, value.scenarios, value.rules]) {
    if (!Array.isArray(list) || !list.every((item) => typeof item === "string")) return null;
  }
  return partialText(value as unknown as NonNullable<Parameters<typeof partialText>[0]>);
}

/**
 * The ids of rules that apply to the profile and were not chosen. A list that is not an array of
 * strings, holds more than 500 ids, or has an id over 200 characters is left out whole, as empty.
 */
function notChosenOf(report: RunReport): string[] {
  const value: unknown = "notChosen" in report ? report.notChosen : undefined;
  if (!Array.isArray(value) || value.length > NOT_CHOSEN_LIMIT) return [];
  return value.every(isShortId) ? [...value] : [];
}

function isShortId(value: unknown): value is string {
  return typeof value === "string" && Array.from(value).length <= NOT_CHOSEN_ID_LIMIT;
}

/** The heading and sentence the page shows over the list, from the report text; null for an empty list. */
function notChosenWordsOf(ids: readonly string[]): NotChosenWords | null {
  if (ids.length === 0) return null;
  return { heading: NOT_CHOSEN_TEXT.heading(ids.length), sentence: NOT_CHOSEN_TEXT.sentence };
}

/**
 * The run folder's signals.json as the page shows it, or null when the folder has none (an older run or
 * an app run). A file that is there but cannot be read, or is not the shape the engine writes, is an
 * error, as an unreadable report is. The console error count of each step comes from report.json.
 */
async function readSignals(dir: string, report: RunReport): Promise<StoreSignals | null> {
  const target = path.join(dir, SIGNALS_JSON_FILE);
  if (!(await isFile(target))) return null;
  const file = parseSignalsFile(await fs.promises.readFile(target, "utf8"));
  const consoleErrors = new Map<string, number>();
  for (const step of Array.isArray(report.steps) ? report.steps : []) {
    const count = step.signals?.consoleErrors;
    if (typeof count === "number") consoleErrors.set(`${step.scenario}\u0000${step.index}`, count);
  }
  const identifying = identifyingNames();
  return {
    labels: STORE_LABELS,
    steps: file.steps.map((step) => ({
      scenario: step.scenario,
      step: step.step,
      consoleErrors: consoleErrors.get(`${step.scenario}\u0000${step.step}`) ?? null,
      calls: [...step.calls],
      // Identifying names are never shown with a value, even if a hand-edited file held one.
      tracking: step.tracking.map((event) => ({
        ...event,
        params: Object.fromEntries(
          Object.entries(event.params).filter(([name]) => !isIdentifying(name, identifying)),
        ),
      })),
      unreadable: [...step.unreadable],
    })),
  };
}

/** Parses signals.json; a file of another shape is refused with the same message as an unreadable report. */
function parseSignalsFile(text: string): SignalsFile {
  const value: unknown = JSON.parse(text);
  if (!isRecord(value) || !Array.isArray(value.steps) || !Array.isArray(value.results)) {
    throw new Error("signals.json has another shape");
  }
  for (const step of value.steps) {
    if (
      !isRecord(step) ||
      typeof step.scenario !== "string" ||
      typeof step.step !== "number" ||
      !Array.isArray(step.calls) ||
      !Array.isArray(step.tracking) ||
      !Array.isArray(step.unreadable) ||
      !step.calls.every(isRecord) ||
      !step.tracking.every(isTrackingEvent) ||
      !step.unreadable.every(isRecord)
    ) {
      throw new Error("a signals.json step has another shape");
    }
  }
  return value as unknown as SignalsFile;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isTrackingEvent(value: unknown): boolean {
  return (
    isRecord(value) &&
    typeof value.platform === "string" &&
    typeof value.endpoint === "string" &&
    typeof value.name === "string" &&
    isRecord(value.params) &&
    Array.isArray(value.identifying) &&
    Array.isArray(value.otherNames) &&
    typeof value.delivered === "boolean"
  );
}

/** The result of each rule in run a and in run b: one row per rule and scenario found in either. */
export function diffRuns(a: Run, b: Run): Diff {
  const statusA = statusesOf(a);
  const statusB = statusesOf(b);
  // When either run checked part of the pack, a rule only one run has is not compared (FR-015).
  const partial = partialOf(a.folder.report) !== null || partialOf(b.folder.report) !== null;
  const keys = new Set([...statusA.keys(), ...statusB.keys()]);
  const rows: DiffRow[] = [];
  let notCompared = 0;
  for (const key of keys) {
    const [ruleId, scenario] = JSON.parse(key) as [string, string | null];
    const inA = statusA.get(key) ?? null;
    const inB = statusB.get(key) ?? null;
    const onlyOne = inA === null || inB === null;
    if (partial && onlyOne) notCompared += 1;
    rows.push({ ruleId, scenario, a: inA, b: inB, differs: inA !== inB && !(partial && onlyOne) });
  }
  return {
    a: a.id,
    b: b.id,
    rows,
    notCompared: notCompared === 0 ? null : NOT_COMPARED_TEXT(notCompared),
  };
}

/**
 * The absolute path of an evidence picture of a run, or null. Only a plain `evidence/<file>` name that the
 * folder lists is accepted; a path, a traversal or any other file is refused.
 */
export function evidenceFile(run: Run, name: string): string | null {
  if (!isEvidencePath(name)) return null;
  if (!run.folder.evidence.includes(name)) return null;
  return reportFilePath(run.folder.dir, name);
}

/** The report folders a single argument names: itself when it holds a report, else its direct children that do. */
async function reportFoldersIn(arg: string): Promise<string[] | null> {
  const dir = path.resolve(arg);
  if (!(await isDirectory(dir))) return null;
  if (await isFile(path.join(dir, REPORT_FILE))) return [dir];
  const children = (await fs.promises.readdir(dir, { withFileTypes: true }))
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
  const reports: string[] = [];
  for (const name of children) {
    const child = path.join(dir, name);
    if (await isFile(path.join(child, REPORT_FILE))) reports.push(child);
  }
  return reports.length === 0 ? null : reports;
}

async function isDirectory(target: string): Promise<boolean> {
  try {
    return (await fs.promises.stat(target)).isDirectory();
  } catch {
    return false;
  }
}

async function isFile(target: string): Promise<boolean> {
  try {
    return (await fs.promises.stat(target)).isFile();
  } catch {
    return false;
  }
}

/** The persona from report.json, stated as its sentence; null unless every field the sentence uses has its type. */
function personaOf(report: RunReport): PersonaHeader | null {
  const value: unknown = "persona" in report ? report.persona : undefined;
  const facts = personaFactsOf(value);
  if (facts === null) return null;
  const text = personaText(facts).en;
  return { id: facts.id, text: Array.from(text).slice(0, PERSONA_TEXT_LIMIT).join("") };
}

/** A persona record read from a file that may be hand-edited; null when a field the sentence uses is the wrong type. */
function personaFactsOf(value: unknown): PersonaFacts | null {
  if (typeof value !== "object" || value === null) return null;
  const record = value as Record<string, unknown>;
  const { id, screen, language, textSize, textSizePixels, darkMode } = record;
  if (typeof id !== "string" || typeof textSize !== "string") return null;
  if (language !== "ar" && language !== "en") return null;
  if (typeof darkMode !== "boolean") return null;
  if (textSizePixels !== null && typeof textSizePixels !== "number") return null;
  if (typeof screen !== "object" || screen === null) return null;
  const { width, height, scale } = screen as Record<string, unknown>;
  if (typeof width !== "number" || typeof height !== "number" || typeof scale !== "number") {
    return null;
  }
  return {
    id,
    screen: { width, height, scale },
    language,
    textSize: textSize as PersonaFacts["textSize"],
    textSizePixels,
    darkMode,
  };
}

/** The five counts as the report wrote them; a missing count reads as zero. */
function countsOf(report: RunReport): RunCounts {
  const count = (status: ResultStatus): number => {
    const value: unknown = report.counts[status];
    return typeof value === "number" ? value : 0;
  };
  return {
    pass: count("pass"),
    fail: count("fail"),
    notApplicable: count("not_applicable"),
    couldNotTest: count("could_not_test"),
    mapStale: count("map_stale"),
  };
}

/** The first status of each rule and scenario in a run, keyed by the pair. */
function statusesOf(run: Run): Map<string, ResultStatus> {
  const statuses = new Map<string, ResultStatus>();
  for (const result of run.folder.report.results) {
    const key = JSON.stringify([result.ruleId, result.scenario]);
    if (!statuses.has(key)) statuses.set(key, result.status);
  }
  return statuses;
}
