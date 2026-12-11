import fs from "node:fs";
import path from "node:path";
import { FileError } from "../files.js";
import type { RunReport } from "../run/types.js";
import { seenFromSignals } from "../signals/propose.js";
import { diffReports, type PreviousReport, parsePreviousReport, type ReportDiff } from "./diff.js";
import { readEvidence, writeFileAtomic } from "./files.js";
import { renderHtml } from "./html.js";
import { renderJunit } from "./junit.js";
import { type SignalsFile, writeSignalsFile } from "./signals-file.js";

export const REPORT_JSON_FILE = "report.json";
export const REPORT_HTML_FILE = "report.html";
export const REPORT_JUNIT_FILE = "report.junit.xml";
/** The recorded tracking events as names, beside signals.json, for `tracking propose` (spec 008, T038). */
export const TRACKING_SEEN_FILE = "tracking-seen.json";

/**
 * The report of the previous run: the file named, or report.json in the report folder if there is
 * one. A file named but unreadable stops the command; one found by itself and unreadable is ignored,
 * because a run must not fail on an old file.
 */
export function readPrevious(dir: string, explicit: string | null): PreviousReport | null {
  const file = explicit === null ? path.join(dir, REPORT_JSON_FILE) : path.resolve(explicit);
  let text: string;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch {
    if (explicit !== null)
      throw new FileError({ file, line: 0, message: "The earlier report cannot be read" });
    return null;
  }
  try {
    return parsePreviousReport(file, text);
  } catch (error) {
    if (explicit !== null) throw error;
    return null;
  }
}

export interface WrittenReports {
  readonly json: string;
  readonly html: string;
  readonly junit: string;
  readonly diff: ReportDiff | null;
}

/** Writes report.json, report.html and report.junit.xml into the folder, beside its evidence folder. */
export async function writeReports(
  dir: string,
  report: RunReport,
  previous: PreviousReport | null,
  signals: SignalsFile | null = null,
): Promise<WrittenReports> {
  const diff = previous === null ? null : diffReports(previous, report);
  const evidence = new Map<string, Uint8Array>();
  for (const item of report.evidence) {
    const bytes = await readEvidence(dir, item.file);
    if (bytes !== null) evidence.set(item.file, bytes);
  }
  const json = path.join(dir, REPORT_JSON_FILE);
  const html = path.join(dir, REPORT_HTML_FILE);
  const junit = path.join(dir, REPORT_JUNIT_FILE);
  await writeFileAtomic(json, `${JSON.stringify(report, null, 2)}\n`);
  await writeFileAtomic(html, renderHtml(report, { evidence, diff, signals }));
  await writeFileAtomic(junit, renderJunit(report));
  // The store's own text, kept out of report.json (contracts/report.md, C1). Beside it, the same
  // events as names only (seenFromSignals reads the names and drops every value), so
  // `meyar tracking propose` can read a report folder too.
  if (signals !== null) {
    await writeSignalsFile(dir, signals);
    await writeFileAtomic(
      path.join(dir, TRACKING_SEEN_FILE),
      `${JSON.stringify(seenFromSignals(signals, report), null, 2)}\n`,
    );
  }
  return { json, html, junit, diff };
}
