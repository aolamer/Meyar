import { z } from "zod";

/** Where the project is in its life. Rules may change their severity by stage. */
export const STAGES = ["prototype", "pre_launch", "live"] as const;
export type Stage = (typeof STAGES)[number];

export const MODES = ["builder", "audit", "research", "monitor"] as const;
export type Mode = (typeof MODES)[number];
/** Research and monitor are recorded in the profile and shown as coming soon. */
export const AVAILABLE_MODES: readonly Mode[] = ["builder", "audit"];

export const BUSINESS_TYPES = ["store", "marketplace", "other"] as const;
export type BusinessType = (typeof BUSINESS_TYPES)[number];

export const CUSTOMER_TYPES = ["b2c", "b2b", "both"] as const;
export type CustomerType = (typeof CUSTOMER_TYPES)[number];

export const ENVIRONMENTS = ["local", "preview", "production"] as const;
export type Environment = (typeof ENVIRONMENTS)[number];

/** The platform a run tests. A rule, a journey or a run without one is for the web. */
export const PLATFORMS = ["web", "android", "ios"] as const;
export type Platform = (typeof PLATFORMS)[number];

export const FLAG_NAME = /^[a-z][a-z0-9_]*$/u;
export const LANGUAGE_CODE = /^[a-z]{2}$/u;
export const PAYMENT_METHOD_ID = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/u;

export const SeveritySchema = z.enum(["blocker", "advice"]);
export type Severity = z.infer<typeof SeveritySchema>;

/**
 * What a run knows about the project it tests. Everything a developer did not say is null or
 * empty, and a rule limited by something the profile does not say still applies (a legal check is
 * never skipped because a question was left open). `flags` are facts the developer declared, such
 * as `vat_registered`, and a rule that needs one applies only when it is declared: a rule never
 * guesses a flag from a store.
 */
export interface Profile {
  readonly countries: readonly string[];
  readonly stage: Stage | null;
  readonly flags: readonly string[];
  readonly mode: Mode | null;
  readonly businessType: BusinessType | null;
  readonly customerType: CustomerType | null;
  readonly languages: readonly string[];
  readonly paymentMethods: readonly string[];
  readonly environment: Environment | null;
  /** The rule groups to run (the first part of a rule id); null runs every rule. */
  readonly scope: readonly string[] | null;
  /** The platform of the run. Omitted for the web, so a web profile is written exactly as before. */
  readonly platform?: Platform;
}

/** What a caller of the library may give: only the countries are required. */
export interface ProfileInput {
  readonly countries: readonly string[];
  readonly stage?: Stage | null;
  readonly flags?: readonly string[];
  readonly mode?: Mode | null;
  readonly businessType?: BusinessType | null;
  readonly customerType?: CustomerType | null;
  readonly languages?: readonly string[];
  readonly paymentMethods?: readonly string[];
  readonly environment?: Environment | null;
  readonly scope?: readonly string[] | null;
  readonly platform?: Platform | null;
}

export function normalizeProfile(input: ProfileInput): Profile {
  return {
    countries: input.countries,
    stage: input.stage ?? null,
    flags: [...new Set(input.flags ?? [])],
    mode: input.mode ?? null,
    businessType: input.businessType ?? null,
    customerType: input.customerType ?? null,
    languages: [...new Set(input.languages ?? [])],
    paymentMethods: [...new Set(input.paymentMethods ?? [])],
    environment: input.environment ?? null,
    scope: input.scope === undefined || input.scope === null ? null : [...new Set(input.scope)],
    ...(input.platform === undefined || input.platform === null || input.platform === "web"
      ? {}
      : { platform: input.platform }),
  };
}

/** The conditions under which a rule applies. Every key that is given must match. */
export interface AppliesTo {
  readonly countries: readonly string[] | null;
  readonly stages: readonly Stage[] | null;
  readonly flags: readonly string[] | null;
  readonly businessTypes: readonly BusinessType[] | null;
  readonly customerTypes: readonly CustomerType[] | null;
  readonly languages: readonly string[] | null;
  readonly paymentMethods: readonly string[] | null;
  /** The platforms the rule applies to; a rule that lists none applies to the web only. */
  readonly platforms: readonly Platform[];
}

export const ALWAYS: AppliesTo = {
  countries: null,
  stages: null,
  flags: null,
  businessTypes: null,
  customerTypes: null,
  languages: null,
  paymentMethods: null,
  platforms: ["web"],
};

function anyOf<T>(wanted: readonly T[] | null, have: readonly T[]): boolean {
  return wanted === null || have.length === 0 || wanted.some((item) => have.includes(item));
}

function oneOf<T>(wanted: readonly T[] | null, have: T | null): boolean {
  return wanted === null || have === null || wanted.includes(have);
}

/** The platform of a run: the web unless the profile says otherwise. */
export function platformOf(profile: Profile): Platform {
  return profile.platform ?? "web";
}

/** Whether a rule or a journey is for the platform the run tests; checked before the other conditions. */
export function appliesToPlatform(applies: AppliesTo, profile: Profile): boolean {
  return applies.platforms.includes(platformOf(profile));
}

/**
 * Whether a rule applies to a project. The platform comes first. A country the project did not
 * list never matches; a stage, business type, customer type, language or payment method the
 * project did not state does.
 */
export function appliesTo(applies: AppliesTo, profile: Profile): boolean {
  if (!appliesToPlatform(applies, profile)) return false;
  if (
    applies.countries !== null &&
    !applies.countries.some((country) => profile.countries.includes(country))
  ) {
    return false;
  }
  if (!oneOf(applies.stages, profile.stage)) return false;
  if (!oneOf(applies.businessTypes, profile.businessType)) return false;
  if (!oneOf(applies.customerTypes, profile.customerType)) return false;
  if (!anyOf(applies.languages, profile.languages)) return false;
  if (!anyOf(applies.paymentMethods, profile.paymentMethods)) return false;
  if (applies.flags !== null && !applies.flags.every((flag) => profile.flags.includes(flag))) {
    return false;
  }
  return true;
}

/** The group of a rule: the part of its id before the first dot. */
export function groupOf(ruleId: string): string {
  return ruleId.split(".")[0] ?? ruleId;
}

export function inScope(ruleId: string, profile: Profile): boolean {
  return profile.scope === null || profile.scope.includes(groupOf(ruleId));
}

/** The severity of a rule for this project: its own, unless its stage table says otherwise. */
export function severityFor(
  base: Severity,
  byStage: Readonly<Partial<Record<Stage, Severity>>>,
  profile: Profile,
): Severity {
  return (profile.stage === null ? undefined : byStage[profile.stage]) ?? base;
}
