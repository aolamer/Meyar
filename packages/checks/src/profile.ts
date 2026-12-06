import { z } from "zod";

/** Where the project is in its life. Rules may change their severity by stage. */
export const STAGES = ["prototype", "pre_launch", "live"] as const;
export type Stage = (typeof STAGES)[number];

export const FLAG_NAME = /^[a-z][a-z0-9_]*$/u;

export const SeveritySchema = z.enum(["blocker", "advice"]);
export type Severity = z.infer<typeof SeveritySchema>;

/**
 * What a run knows about the project it tests. `flags` are facts the developer declared, such as
 * `vat_registered`, that a rule may depend on; a rule never guesses them from a store.
 */
export interface Profile {
  readonly countries: readonly string[];
  readonly stage: Stage | null;
  readonly flags: readonly string[];
}

/** What a caller of the library may give: the stage and the flags are optional. */
export interface ProfileInput {
  readonly countries: readonly string[];
  readonly stage?: Stage | null;
  readonly flags?: readonly string[];
}

export function normalizeProfile(input: ProfileInput): Profile {
  return {
    countries: input.countries,
    stage: input.stage ?? null,
    flags: [...new Set(input.flags ?? [])],
  };
}

/** The conditions under which a rule applies. Every key that is given must match. */
export interface AppliesTo {
  readonly countries: readonly string[] | null;
  readonly stages: readonly Stage[] | null;
  readonly flags: readonly string[] | null;
}

export const ALWAYS: AppliesTo = { countries: null, stages: null, flags: null };

export function appliesTo(applies: AppliesTo, profile: Profile): boolean {
  if (
    applies.countries !== null &&
    !applies.countries.some((country) => profile.countries.includes(country))
  ) {
    return false;
  }
  // A project that did not say its stage matches no rule that is limited to a stage.
  if (
    applies.stages !== null &&
    (profile.stage === null || !applies.stages.includes(profile.stage))
  ) {
    return false;
  }
  if (applies.flags !== null && !applies.flags.every((flag) => profile.flags.includes(flag))) {
    return false;
  }
  return true;
}

/** The severity of a rule for this project: its own, unless its stage table says otherwise. */
export function severityFor(
  base: Severity,
  byStage: Readonly<Partial<Record<Stage, Severity>>>,
  profile: Profile,
): Severity {
  return (profile.stage === null ? undefined : byStage[profile.stage]) ?? base;
}
