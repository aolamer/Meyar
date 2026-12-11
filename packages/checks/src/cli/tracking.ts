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
import type { TrackingCheckArgs } from "./args.js";
import type { Io } from "./io.js";
import { resolveProject } from "./resolve.js";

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
  const plan = loadTrackingPlan(planFile);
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
