import fs from "node:fs";
import path from "node:path";
import { loadMap } from "../map/load.js";
import { PLATFORMS, type Platform } from "../profile.js";
import { loadScenarios, type Scenario } from "../run/scenario.js";
import {
  loadTrackingPlan,
  mapPagesOf,
  type OutOfReachReason,
  type PlanProblem,
  type Reachability,
  reachability,
  validatePlan,
} from "../signals/plan.js";
import {
  proposalYaml,
  proposePlan,
  seenFromSignals,
  type TrackingSeenFile,
  TrackingSeenFileSchema,
} from "../signals/propose.js";
import type { TrackingCheckArgs, TrackingProposeArgs } from "./args.js";
import type { Io } from "./io.js";
import { resolveProject } from "./resolve.js";

/** The plan the developer approves. `propose` never writes over it. */
const PLAN_FILE = "meyar.tracking.yaml";
/** The files `propose` reads from a folder: a report's signals and its report, or an exploration's seen events. */
const SIGNALS_FILE = "signals.json";
const REPORT_FILE = "report.json";
const SEEN_FILE = "tracking-seen.json";

/**
 * `meyar tracking check` (spec 008, contracts/cli.md): the plan against the pack, the map and the approved journeys.
 * It opens nothing and sends nothing. An event out of reach is listed, not an error: only a problem in the plan
 * makes it invalid (exit 2).
 */

/** One event on one surface. `error` is a problem in the plan, named in the problems list instead. */
export interface EventResult {
  /** The result id, `tracking.<id>`. */
  readonly id: string;
  readonly state: "ok" | "out_of_reach" | "error";
  readonly reason: OutOfReachReason | null;
  /** `consent: after` with no approved consent step after a first page: judged on its parameters only. */
  readonly consentWarning: boolean;
}

export interface SurfaceResult {
  readonly platform: Platform;
  readonly events: readonly EventResult[];
}

export interface TrackingCheckResult {
  readonly valid: boolean;
  /** The plan's file, as the command shows it. */
  readonly file: string;
  readonly problems: readonly PlanProblem[];
  /** Web always; android and ios when the config names their app. */
  readonly surfaces: readonly SurfaceResult[];
  readonly eventCount: number;
}

/** The approved journeys of every platform. A journey that is not approved is filtered out by the plan checks. */
function journeysOf(file: string): Scenario[] {
  if (!fs.existsSync(file)) return [];
  return PLATFORMS.flatMap((platform) => loadScenarios(file, platform));
}

/** The pages of the map; an absent map names none, so a page must then be one an approved journey opens. */
function mapPagesAt(file: string): Set<string> {
  return fs.existsSync(file) ? mapPagesOf(loadMap(file)) : new Set();
}

function eventResult(item: Reachability, errored: ReadonlySet<string>): EventResult {
  if (errored.has(item.id))
    return { id: `tracking.${item.id}`, state: "error", reason: null, consentWarning: false };
  if (item.state === "out_of_reach") {
    return {
      id: `tracking.${item.id}`,
      state: "out_of_reach",
      reason: item.reason,
      consentWarning: false,
    };
  }
  return {
    id: `tracking.${item.id}`,
    state: "ok",
    reason: null,
    consentWarning: item.consentCheck === false,
  };
}

/**
 * Checks the plan the run would use (or the one --tracking names). Throws the loader's FileError when the plan cannot
 * be read or does not fit its format, which the command reports with the file and line as exit 2.
 */
export function checkTracking(
  args: TrackingCheckArgs,
  cwd: string = process.cwd(),
): TrackingCheckResult | null {
  const project = resolveProject(
    {
      config: null,
      pack: args.pack,
      countries: null,
      stage: null,
      flags: [],
      tracking: args.tracking,
      noTracking: false,
    },
    cwd,
  );
  const planFile = project.tracking.plan;
  if (planFile === null) return null;
  const plan = loadTrackingPlan(planFile, project.pack.tracking?.endpoints ?? []);
  const scenarios = journeysOf(path.resolve(cwd, args.scenarios));
  const problems = validatePlan(
    plan,
    project.pack,
    mapPagesAt(path.resolve(cwd, "meyar.map.json")),
    scenarios,
  );
  const errored = new Set(
    problems.flatMap((problem) => (problem.eventId === null ? [] : [problem.eventId])),
  );

  const platforms: Platform[] = ["web"];
  if ((project.config?.android?.app ?? "").trim() !== "") platforms.push("android");
  if ((project.config?.ios?.app ?? "").trim() !== "") platforms.push("ios");
  const surfaces = platforms.map((platform) => ({
    platform,
    events: reachability(plan, project.pack, scenarios, platform).map((item) =>
      eventResult(item, errored),
    ),
  }));
  const shown = path.relative(cwd, planFile);
  return {
    valid: problems.length === 0,
    file: shown.startsWith("..") ? planFile : shown,
    problems,
    surfaces,
    eventCount: plan.events.length,
  };
}

function stateText(event: EventResult): string {
  if (event.state === "error") return "error (see the problems above)";
  if (event.state === "out_of_reach") return `out of reach: ${event.reason}`;
  return event.consentWarning
    ? "ok, judged on its parameters only: no approved journey has a consent step after its first page"
    : "ok";
}

function jsonOf(result: TrackingCheckResult): Record<string, unknown> {
  const eventJson = (event: EventResult) => ({
    id: event.id,
    state: event.state,
    reason: event.reason,
    ...(event.consentWarning ? { warning: "no_consent_step" } : {}),
  });
  const body: Record<string, unknown> = { valid: result.valid };
  for (const surface of result.surfaces) {
    body[surface.platform === "web" ? "events" : surface.platform] = surface.events.map(eventJson);
  }
  if (!result.valid) {
    body.problems = result.problems.map((problem) => ({
      line: problem.line,
      event: problem.eventId === null ? null : `tracking.${problem.eventId}`,
      message: problem.message,
    }));
  }
  return body;
}

function textOf(result: TrackingCheckResult): string {
  const lines: string[] = [];
  for (const problem of result.problems) {
    const where = problem.eventId === null ? "" : `tracking.${problem.eventId}: `;
    lines.push(`${result.file}:${problem.line}: ${where}${problem.message}`);
  }
  const count = result.problems.length;
  lines.push(
    result.valid
      ? `Tracking plan ${result.file} is valid: ${result.eventCount} events.`
      : `Tracking plan ${result.file} is not valid: ${count} problem${count === 1 ? "" : "s"}.`,
  );
  for (const surface of result.surfaces) {
    lines.push(surface.platform);
    for (const event of surface.events) lines.push(`  ${event.id}  ${stateText(event)}`);
  }
  return `${lines.join("\n")}\n`;
}

/** Prints the check and returns its exit code: 0 valid, 2 not valid or no plan to check. */
export function trackingCheck(args: TrackingCheckArgs, io: Io): number {
  const result = checkTracking(args);
  if (result === null) {
    io.err("There is no tracking plan. Give --tracking <file>, or write meyar.tracking.yaml.\n");
    return 2;
  }
  io.out(args.json ? `${JSON.stringify(jsonOf(result), null, 2)}\n` : textOf(result));
  return result.valid ? 0 : 2;
}

/** A folder or file the proposal cannot be built from; the message names it, and no value from the store. */
class ProposeInputError extends Error {}

function readJson(file: string, shown: string): unknown {
  let text: string;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch {
    throw new ProposeInputError(`${shown} cannot be read.`);
  }
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new ProposeInputError(`${shown} is not JSON.`);
  }
}

/**
 * The seen steps of a folder: a report folder's signals.json (placed by its report.json), an
 * exploration folder's tracking-seen.json, or both when both are there.
 */
function readSeenFolder(folder: string, shown: string): TrackingSeenFile {
  const signals = path.join(folder, SIGNALS_FILE);
  const seen = path.join(folder, SEEN_FILE);
  const hasSignals = fs.existsSync(signals);
  const hasSeen = fs.existsSync(seen);
  if (!hasSignals && !hasSeen) {
    throw new ProposeInputError(
      `${shown} holds neither ${SIGNALS_FILE} nor ${SEEN_FILE}; give a report folder or an exploration folder.`,
    );
  }
  const steps: TrackingSeenFile["steps"][number][] = [];
  if (hasSignals) {
    const report = path.join(folder, REPORT_FILE);
    const shownSignals = path.join(shown, SIGNALS_FILE);
    const shownReport = path.join(shown, REPORT_FILE);
    if (!fs.existsSync(report)) {
      throw new ProposeInputError(
        `${shownReport} is missing, so the steps of ${shownSignals} cannot be named.`,
      );
    }
    const signalsData = readJson(signals, shownSignals);
    const reportData = readJson(report, shownReport);
    try {
      steps.push(...seenFromSignals(signalsData, reportData).steps);
    } catch {
      throw new ProposeInputError(`${shownSignals} does not match the signals file format.`);
    }
  }
  if (hasSeen) {
    const shownSeen = path.join(shown, SEEN_FILE);
    const parsed = TrackingSeenFileSchema.safeParse(readJson(seen, shownSeen));
    if (!parsed.success) {
      throw new ProposeInputError(`${shownSeen} does not match the tracking file format.`);
    }
    steps.push(...parsed.data.steps);
  }
  return { steps };
}

/**
 * `meyar tracking propose <folder> [--out <file>]` (spec 008, contracts/cli.md): writes the proposal
 * from the events a run or an exploration recorded. It never writes meyar.tracking.yaml and never
 * overwrites a file. Exit 0 when written, 2 when refused, with the reason on stderr.
 */
export function trackingPropose(
  args: TrackingProposeArgs,
  io: Io,
  cwd: string = process.cwd(),
): number {
  const out = path.resolve(cwd, args.out);
  if (path.basename(out).toLowerCase() === PLAN_FILE) {
    io.err(
      `${args.out} is the plan you approve, and the proposal is never written over it. Give --out another file name.\n`,
    );
    return 2;
  }
  if (fs.existsSync(out)) {
    io.err(
      `${args.out} already exists. Give --out another file name, or move that file away first.\n`,
    );
    return 2;
  }
  let seen: TrackingSeenFile;
  try {
    seen = readSeenFolder(path.resolve(cwd, args.folder), args.folder);
  } catch (error) {
    if (error instanceof ProposeInputError) {
      io.err(`${error.message}\n`);
      return 2;
    }
    throw error;
  }
  const recorded = seen.steps.reduce((count, step) => count + step.events.length, 0);
  if (recorded === 0) {
    io.err(`${args.folder} holds no tracking events, so there is nothing to propose.\n`);
    return 2;
  }
  const plan = proposePlan(seen);
  if (plan.events.length === 0) {
    io.err(
      `None of the events in ${args.folder} is on a page or at a step the plan can name, so there is nothing to propose.\n`,
    );
    return 2;
  }
  try {
    fs.writeFileSync(out, proposalYaml(plan), { flag: "wx" });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST") {
      io.err(
        `${args.out} already exists. Give --out another file name, or move that file away first.\n`,
      );
      return 2;
    }
    throw error;
  }
  const count = plan.events.length;
  io.out(
    `Wrote ${args.out}: ${count} proposed event${count === 1 ? "" : "s"}. Edit it, then save the approved plan as ${PLAN_FILE}.\n`,
  );
  return 0;
}
