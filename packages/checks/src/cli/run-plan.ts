import path from "node:path";
import { FileError } from "../files.js";
import type { MeyarMap } from "../map/schema.js";
import type { LoadedPack } from "../pack/load.js";
import type { RunTracking } from "../run/run.js";
import type { Scenario } from "../run/scenario.js";
import { loadTrackingPlan, mapPagesOf, validatePlan } from "../signals/plan.js";
import type { TrackingSettings } from "./resolve.js";

/**
 * The run's tracking plan, read and checked against the pack, the map and the approved journeys, before any page is
 * opened. An invalid plan stops the run (exit 2). Which events the run judges is the choice's (see announceOutOfReach).
 */
export function planForRun(
  settings: TrackingSettings,
  pack: LoadedPack,
  map: MeyarMap,
  journeys: readonly Scenario[],
): RunTracking {
  if (settings.plan === null) {
    return { plan: null, planFile: null, send: settings.send, waitSeconds: settings.waitSeconds };
  }
  const plan = loadTrackingPlan(settings.plan, pack.tracking?.endpoints ?? []);
  const problem = validatePlan(plan, pack, mapPagesOf(map), journeys)[0];
  if (problem !== undefined) {
    throw new FileError({ file: settings.plan, line: problem.line, message: problem.message });
  }
  const shown = path.relative(process.cwd(), settings.plan);
  return {
    plan,
    planFile: shown.startsWith("..") ? settings.plan : shown,
    send: settings.send,
    waitSeconds: settings.waitSeconds,
  };
}
