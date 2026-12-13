import type { EntryStep } from "./load.js";

/**
 * The entry steps a visit may use (spec 010): a run, `map check`, `inspect` and the explorer each build one actor per
 * journey or visit from it. Absent in research mode, which never acts and never reads the entry file (FR-037).
 */
export interface EntryPlan {
  /** Every step of meyar.entry.yaml; the actor itself lets only the approved ones act. */
  readonly steps: readonly EntryStep[];
  /** The visit's language when the journey names none: the profile's first one, or null. */
  readonly language: string | null;
  /** Takes the picture of a cover and gives its path in the report folder; null when none was taken. */
  readonly photo?: () => Promise<string | null>;
}
