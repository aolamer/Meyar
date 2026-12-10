/*
 * What the AI layer is allowed to know about a project when it suggests (contracts/model-interface.md section 5). `src/cli` builds
 * one from the project's own files (profile, map, pack, scenarios, personas) and hands it over; nothing in `src/ai` reads those files
 * itself, so what a call can send is exactly what this shape holds, and a test can say so.
 */

import type { Platform } from "../profile.js";

/** A step as the layer sees it: the verb, what it acts on (a slot name for `open`, words for `search`) and the page it ends on. */
export interface ViewStep {
  readonly verb: string;
  readonly target: string | null;
  readonly page: string | null;
}

export interface ProjectView {
  readonly platform: Platform;
  /** The profile without anything to contact a person by and without addresses. */
  readonly profile: {
    readonly countries: readonly string[];
    readonly stage: string | null;
    readonly flags: readonly string[];
    readonly businessType: string | null;
    readonly customerType: string | null;
    readonly languages: readonly string[];
    readonly paymentMethods: readonly string[];
    readonly environment: string | null;
  };
  /** Rule ids and their English titles. */
  readonly rules: readonly { readonly id: string; readonly title: string }[];
  /** The page names of the map. */
  readonly pages: readonly string[];
  /** Element ids with their page and a type (the role the map finds them by, else "element"); never the label it finds them by. */
  readonly elements: readonly {
    readonly id: string;
    readonly page: string;
    readonly type: string;
  }[];
  /** Slot name to store path, for the slots that are paths. Used by code to fill an `open` step; NEVER sent to a model. */
  readonly slots: Readonly<Record<string, string>>;
  /** The approved journeys with their steps. An `open` step shows the name of the slot whose path it opens, else "(path)". */
  readonly journeys: readonly { readonly id: string; readonly steps: readonly ViewStep[] }[];
  /** The ids of every journey in the scenarios file, approved or not: none of them is proposed again. */
  readonly journeyIds: readonly string[];
  /** The ids of the personas in the personas file. */
  readonly personas: readonly { readonly id: string }[];
  /** The verbs a journey on this platform may use. */
  readonly verbs: readonly string[];
}
