import type { MissionOutcome } from "../../checks/types.js";
import type { ReasonCode } from "../../report/model.js";
import type { MissionId } from "../events.js";
import { checkout } from "./checkout.js";
import { product } from "./product.js";
import { recon } from "./recon.js";

export interface MissionDefinition {
  readonly id: MissionId;
  /** Written in English for the navigator; never taken from a page. */
  readonly goal: string;
  /** The most model turns the mission may take. */
  readonly turnCap: number;
  /** The earlier mission this one works on, or null. */
  readonly needs: MissionId | null;
}

export type MissionOutcomes = Partial<Record<MissionId, MissionOutcome>>;

/** The shopping missions in the order they run. Checkout is last. */
export const MISSIONS_IN_ORDER: readonly MissionDefinition[] = [recon, product, checkout];

/**
 * The reason a mission must be skipped, given the outcomes so far, or null when it may run. An
 * earlier mission that ended blocked blocks the missions that need it with the same reason, and an
 * exhausted one with not_observable. A mission the earlier one skipped passes its reason on.
 */
export function skipReason(mission: MissionId, outcomes: MissionOutcomes): ReasonCode | null {
  const needed = neededBy(mission);
  if (needed === null) return null;
  const outcome = outcomes[needed];
  if (outcome === undefined) return skipReason(needed, outcomes);
  if (outcome.state === "done") return null;
  if (outcome.state === "exhausted") return "not_observable";
  return outcome.reason;
}

function neededBy(mission: MissionId): MissionId | null {
  return MISSIONS_IN_ORDER.find((definition) => definition.id === mission)?.needs ?? null;
}
