import { prefixesOfScope } from "../pack/areas.js";
import type { LoadedPack } from "../pack/load.js";
import { groupOf, type Profile } from "../profile.js";
import type { ExplorePreferences } from "../report/explore-file.js";
import { RunError } from "../scan/errors.js";

/** The defaults of research 14. */
export const DEFAULT_PAGES = 30;
export const DEFAULT_PER_KIND = 3;
export const DEFAULT_MAX_MINUTES = 10;

/** What the command line gave for one exploration; null or empty when an option was not given. */
export interface PreferenceOptions {
  readonly interests: readonly string[];
  readonly languages: readonly string[];
  readonly cart: "yes" | "no" | null;
  readonly pages: number | null;
  readonly maxMinutes: number | null;
  readonly first: readonly string[];
  readonly never: readonly string[];
}

/** The answers kept in the config's `explore:` block; every field may be absent. */
export interface KeptPreferences {
  readonly interests?: readonly string[];
  readonly languages?: readonly string[];
  readonly cart?: "yes" | "no";
  readonly pages?: number;
  readonly per_kind?: number;
  readonly max_minutes?: number;
  readonly first?: readonly string[];
  readonly never?: readonly string[];
}

/** The pack's rule groups, in the pack's order: the part of each rule id before the first dot (research 11). */
export function packGroups(pack: LoadedPack): string[] {
  return [...new Set(pack.rules.map((rule) => groupOf(rule.id)))];
}

type Sourced<T> = { value: T; source: "kept" | "option" | "default" };

function pick<T>(option: T | null, kept: T | undefined, fallback: T): Sourced<T> {
  if (option !== null) return { value: option, source: "option" };
  if (kept !== undefined) return { value: kept, source: "kept" };
  return { value: fallback, source: "default" };
}

function pickList(
  option: readonly string[],
  kept: readonly string[] | undefined,
  fallback: readonly string[],
): Sourced<string[]> {
  return pick(option.length > 0 ? [...option] : null, kept === undefined ? undefined : [...kept], [
    ...fallback,
  ]);
}

/**
 * The preferences one exploration uses, with where each came from: an option beats a kept answer, and a kept answer
 * beats the default. Interests default to the rule groups of the profile's scope, else every group of the pack; a group the pack does
 * not have is refused. The cart defaults to no on a live store or in audit mode.
 */
export function resolvePreferences(
  kept: KeptPreferences | null,
  profile: Profile,
  options: PreferenceOptions,
  pack: LoadedPack,
): ExplorePreferences {
  const groups = packGroups(pack);
  const scoped =
    profile.scope === null
      ? groups
      : prefixesOfScope(profile.scope, pack).filter(
          // The tracking area reads the plan's events and holds no rule to look for.
          (group) => group !== "tracking" || groups.includes(group),
        );
  const interests = pickList(
    options.interests,
    kept?.interests,
    scoped.length > 0 ? scoped : groups,
  );
  const unknown = interests.value.find((group) => !groups.includes(group));
  if (unknown !== undefined) {
    throw new RunError(
      "invalid_options",
      `The pack has no rule group by that name. Its groups: ${groups.join(", ")}.`,
    );
  }
  const cartDefault = profile.stage === "live" || profile.mode === "audit" ? "no" : "yes";
  return {
    interests,
    languages: pickList(options.languages, kept?.languages, profile.languages),
    cart: pick(options.cart, kept?.cart, cartDefault),
    pages: pick(options.pages, kept?.pages, DEFAULT_PAGES),
    per_kind: pick(null, kept?.per_kind, DEFAULT_PER_KIND),
    max_minutes: pick(options.maxMinutes, kept?.max_minutes, DEFAULT_MAX_MINUTES),
    first: pickList(options.first, kept?.first, []),
    never: pickList(options.never, kept?.never, []),
  };
}
