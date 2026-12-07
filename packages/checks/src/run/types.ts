import type { PersonaRecord } from "../browser/persona.js";
import type { Measure } from "../measure.js";
import type { Profile, Severity } from "../profile.js";

export const RESULT_STATUSES = [
  "pass",
  "fail",
  "not_applicable",
  "could_not_test",
  "map_stale",
] as const;
export type ResultStatus = (typeof RESULT_STATUSES)[number];

export type { Severity };

/** Fixed codes only: a reason never carries text from a store, a map or a model. */
export type Reason =
  | "not_in_profile"
  | "not_on_platform"
  | "out_of_scope"
  | "not_mapped"
  | "page_not_reached"
  | "blocked_by_safety"
  | "blocked_by_wall"
  | "time_cap"
  | "element_not_found"
  | "element_ambiguous"
  | "guard_failed"
  | "unreadable_value"
  | "confirmed_absent"
  | "zero_value"
  | "not_supplied"
  | "not_found_unconfirmed"
  | "empty_shell"
  | "evaluation_error"
  | "step_failed"
  | "not_settled"
  | "partial_list";

export type StaleWhy =
  | "element_not_found"
  | "element_ambiguous"
  | "guard_failed"
  | "unreadable_value";

/** What the code saw at a mapped element when its page was reached. */
export type Observation =
  | {
      readonly state: "found";
      /** The element's own number: an amount, a count or the values a field rejected. */
      readonly value: number | null;
      /** The other readings taken of it, by name. */
      readonly readings: Readonly<Partial<Record<Measure, number>>>;
    }
  | { readonly state: "stale"; readonly why: StaleWhy }
  /** Android only: the screen never settled, or the list holds more lines than the screen shows. */
  | { readonly state: "blocked"; readonly reason: "not_settled" | "partial_list" }
  /**
   * The static layer read the page and could not settle the element: nothing matching was on it, or
   * the page could not be read. Only the developer's confirmation, in the map, turns "nothing
   * matching" into a failure.
   */
  | { readonly state: "missing"; readonly reason: StaticMissing };

export type StaticMissing =
  | "not_found_unconfirmed"
  | "empty_shell"
  | "page_not_reached"
  | "blocked_by_safety";

/** Where the static layer files what it read: it belongs to no page of the map. */
export const STATIC_PAGE = "(static)";

export interface RuleResult {
  readonly ruleId: string;
  readonly title: { readonly ar: string; readonly en: string };
  readonly severity: Severity;
  readonly status: ResultStatus;
  readonly reason: Reason | null;
  /** The element whose value was measured and the number read from it, never the store's own text. */
  readonly measured: {
    readonly element: string;
    readonly value: number | null;
    /** `present` means the value is 1 when the element is on the page and 0 when it is not. */
    readonly as: Measure;
  } | null;
  readonly expected: {
    readonly comparison: "equals" | "not_equals" | "at_least" | "at_most";
    readonly value: number;
    readonly tolerance: number;
  } | null;
  /** The mapped elements the result rests on; the stale one when the map is stale. */
  readonly elements: readonly string[];
  /** The scenario whose visit supplied the reading; null when no page was read for this rule. */
  readonly scenario: string | null;
  readonly legal: boolean;
  readonly source: string | null;
  /** Set only on a result whose rule carries the developer's regression note; absent on every other result. */
  readonly regression?: {
    readonly from: string;
    readonly bugPresent: boolean;
    readonly on: string;
    /** True when the bug is marked present and the check passed: the check does not catch the bug. */
    readonly doesNotCatch: boolean;
  };
}

export interface StepRecord {
  readonly scenario: string;
  readonly index: number;
  readonly verb: string;
  readonly outcome: "done" | "stale" | "refused" | "failed" | "wall" | "time_cap" | "skipped";
  readonly element: string | null;
  readonly reason: Reason | null;
  /** Android only: fixed words and element ids, never app text, for what a step left undone on purpose. */
  readonly note?: string;
}

export interface BlockedNavigationRecord {
  readonly url: string;
  readonly via: "request-filter" | "redirect-guard";
}

/** A photo of a mapped element with an outline round it, kept beside the report. */
export interface EvidenceRecord {
  readonly element: string;
  readonly page: string;
  /** Relative to the report folder, always `evidence/<name>`. */
  readonly file: string;
}

/** The version of the report format; it changes when a field is removed or changes meaning. */
export const REPORT_VERSION = "1.0";

export interface RunReport {
  readonly reportVersion: string;
  /** When the run began, as an ISO date and time. */
  readonly generatedAt: string;
  readonly tool: { readonly name: string; readonly version: string };
  readonly pack: { readonly id: string; readonly version: string; readonly currency: string };
  readonly store: string;
  readonly profile: Profile;
  readonly results: readonly RuleResult[];
  readonly steps: readonly StepRecord[];
  readonly blockedNavigations: readonly BlockedNavigationRecord[];
  readonly counts: Readonly<Record<ResultStatus, number>>;
  /** Passed weight over passed plus failed weight (blocker 3, advice 1), 0 to 100; null with no pass or fail. */
  readonly score: number | null;
  readonly timedOut: boolean;
  /** Photos of the elements the rules read, when the run was asked to keep them. */
  readonly evidence: readonly EvidenceRecord[];
  /** The persona the run was asked to set, with what was read back; absent on every report that had none. */
  readonly persona?: PersonaRecord;
  /** Android only: absent on every web report. */
  readonly platform?: "android";
  /** Android only: the app under test. */
  readonly app?: AndroidApp;
  /** Android only: the emulator the run used; a value that could not be read is "unknown". */
  readonly environment?: AndroidEnvironment;
  /** Android only: the test backend the developer declared. */
  readonly backend?: AndroidBackend;
  /** Android only: each time the shopper's journey left the app, in order. */
  readonly leftApp?: readonly LeftAppRecord[];
}

export interface AndroidApp {
  readonly id: string;
  readonly versionName: string;
}

export interface AndroidEnvironment {
  readonly serial: string;
  readonly androidRelease: string;
  readonly sdk: number | "unknown";
  readonly screen: { readonly width: number; readonly height: number } | "unknown";
  readonly locale: string;
  readonly fontScale: number | "unknown";
  /** The emulator's dark theme as it said, read-only; absent in reports made before it was read. */
  readonly nightMode?: "yes" | "no" | "auto" | "unknown";
  readonly animations:
    | { readonly window: number; readonly transition: number; readonly animator: number }
    | "unknown";
}

export interface AndroidBackend {
  readonly url: string;
  readonly confirmedNotProduction: string;
  readonly signedIn: boolean;
}

/** A departure from the app: the package the shopper was found in, and the step that was refused. */
export interface LeftAppRecord {
  readonly scenario: string;
  readonly step: number;
  readonly package: string;
}

/** True for a report written by an Android run. A web report, which has no `platform`, is not. */
export function isAndroidReport(report: RunReport): boolean {
  return report.platform === "android";
}

const WEIGHT: Record<Severity, number> = { blocker: 3, advice: 1 };

export function countResults(results: readonly RuleResult[]): Record<ResultStatus, number> {
  const counts: Record<ResultStatus, number> = {
    pass: 0,
    fail: 0,
    not_applicable: 0,
    could_not_test: 0,
    map_stale: 0,
  };
  for (const result of results) counts[result.status] += 1;
  return counts;
}

export function scoreOf(results: readonly RuleResult[]): number | null {
  let passed = 0;
  let failed = 0;
  for (const result of results) {
    if (result.status === "pass") passed += WEIGHT[result.severity];
    if (result.status === "fail") failed += WEIGHT[result.severity];
  }
  return passed + failed === 0 ? null : Math.round((100 * passed) / (passed + failed));
}
