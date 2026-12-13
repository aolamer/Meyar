import path from "node:path";
import type { MeyarMap } from "../map/schema.js";
import { diffReports } from "../report/diff.js";
import type { SignalsFile } from "../report/signals-file.js";
import { readPrevious, type WrittenReports, writeReports } from "../report/write.js";
import type { MapApproval, RunReport } from "../run/types.js";
import { mapAcceptance } from "../setup/accept.js";
import { formatReport } from "./format.js";
import type { Io } from "./io.js";

/*
 * The helpers that a run's command and `meyar orders run` share: the report folder, the earlier report, the summary and
 * the map's approval. They sit here, not in main.ts, because orders.ts is imported by main.ts (no import cycle).
 */

/**
 * How the map was approved, as the report states it (FR-027). The state is read from the stamp as the map is now.
 * It is handed to the run as an option: the run does not import the setup code.
 */
export function mapApprovalOf(map: MeyarMap): MapApproval {
  const state = mapAcceptance(map);
  if (state === "none" || map.accepted === undefined) return { state: null, how: null, on: null };
  return { state, how: map.accepted.how, on: map.accepted.on };
}

/** Writes the report folder and prints the summary of a run; returns its exit code. Shared by the web and Android runs. */
export async function finishRun(
  args: { readonly json: boolean },
  io: Io,
  report: RunReport,
  reportDir: string | null,
  previous: ReturnType<typeof readPrevious>,
  signals: SignalsFile | null = null,
): Promise<number> {
  let diff = previous === null ? null : diffReports(previous, report);
  let written: WrittenReports | null = null;
  if (reportDir !== null) {
    written = await writeReports(reportDir, report, previous, signals);
    diff = written.diff;
  }
  io.out(
    args.json
      ? `${JSON.stringify(report, null, 2)}\n`
      : `${formatReport(report, diff)}${written === null ? "" : `Report: ${written.html}\n`}`,
  );
  return report.counts.fail > 0 ? 1 : 0;
}

/** The report folder of a run, or null when nothing is written. */
export function reportDirOf(args: { readonly reportDir: string | null }): string | null {
  return args.reportDir === null ? null : path.resolve(args.reportDir);
}

/** The earlier report, read before this run replaces anything in the folder. */
export function previousOf(
  args: { readonly previous: string | null },
  reportDir: string | null,
): ReturnType<typeof readPrevious> {
  if (args.previous !== null) return readPrevious(".", args.previous);
  return reportDir === null ? null : readPrevious(reportDir, null);
}
