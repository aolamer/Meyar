import type { PersonaRecord } from "../browser/persona.js";
import type { PromptRecord } from "../browser/prompts.js";
import type { ProductionScope, RunBackend } from "../cli/backend.js";
import type { CoverRecord, EntryRecord } from "../entry/act.js";
import type { Measure } from "../measure.js";
import type { Profile, Severity } from "../profile.js";
import type { StepSignals } from "../signals/recorder.js";
import type { Choice } from "./choice.js";
import type { UnconfirmedFact } from "./unconfirmed.js";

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
  | "partial_list"
  | "not_on_page"
  | "covered"
  | "not_reachable_order"
  | "not_reachable_form"
  | "not_reachable_sign_in"
  | "server_side"
  | "no_occurrence"
  | "step_not_reached"
  | "consent_not_given"
  | "network_latched"
  | "endpoint_unreadable"
  | "platform_not_on_surface"
  | "signals_capped"
  | "chain_not_started"
  /** An order's event that nobody confirmed the store took: it cannot be judged (spec 010, T099). */
  | "order_not_confirmed";

/** The verdict on one occurrence of a planned tracking event (spec 008, data-model.md "Occurrence"). */
export type TrackingVerdict =
  | "pass"
  | "fail_not_sent"
  | "fail_param"
  | "fail_times"
  | "fail_before_consent"
  /** A link of a chain: the event came after the first one without the product it follows (T079). */
  | "chain_missing_product"
  /** A link of a chain: a carried detail is absent or empty in the event. The detail is named, its value is not. */
  | "chain_missing"
  /** A link of a chain: a carried detail is not equal to the first event's. The detail is named, its value is not. */
  | "chain_changed"
  /** An order's event was sent although the payment was declined (spec 010, T099). */
  | "fail_sent_without_order";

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
  | {
      readonly state: "blocked";
      readonly reason: "not_settled" | "partial_list" | "not_on_page" | "covered";
    }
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

/**
 * The detail of a planned tracking event's result (contracts/report.md, "tracking on a result"): ids,
 * codes and numbers only. The text a store sent is never here; it goes to signals.json.
 */
export interface TrackingDetail {
  readonly platform: string;
  readonly name: string;
  /** The deciding occurrence's verdict; null when no occurrence was judged. */
  readonly verdict: TrackingVerdict | null;
  /** On a `fail_param`: the parameter's name, from the developer's plan. */
  readonly param: string | null;
  /** `judged`: occurrences with a pass or a fail verdict; `passed`: those that passed. */
  readonly occurrences: { readonly judged: number; readonly passed: number };
  /** The occurrence that decided a pass or a fail: its journey and step; null otherwise. */
  readonly decidedBy: { readonly scenario: string; readonly step: number } | null;
  /**
   * How many accounts received the event in the deciding occurrence, only when more than one (FR-041). The count
   * is all that is kept: never which accounts.
   */
  readonly accounts?: number;
  /** A link of a chain (T079): the chain's id. `param` is then the detail's name as the later event calls it. */
  readonly chain?: string;
  /** Only with the reason `step_not_reached`: the step that stopped its journey before the event's step was done. */
  readonly stoppedAt?: StoppedStep;
}

/** A step that ended in another way than done: ids and fixed codes only. */
export interface StoppedStep {
  readonly scenario: string;
  readonly step: number;
  readonly verb: string;
  readonly element: string | null;
  readonly reason: Reason | null;
}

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
  /** Set only on a planned tracking event's result (spec 008); absent on every other result. */
  readonly tracking?: TrackingDetail;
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
  /** Web, spec 008: what the step's visits recorded, in counts only (contracts/report.md). */
  readonly signals?: StepSignals;
  /** An `open_item` step: the id of the list it pressed in (spec 010, US7). Never a value. */
  readonly list?: string;
  /** An `open_item` step: the place, from 1 to 10, of the item it pressed in its list. */
  readonly place?: number;
  /** A done step: the name of the page it landed on (spec 010, US7). */
  readonly page?: string;
}

/**
 * Why an app's debug log did not switch on (spec 008, T044): a fixed code, never a message or a value. The Android
 * switch names an emulator, a property and the set; the iOS session names an unavailable executable or launch.
 */
export type AppLogRefusal =
  | "not_emulator"
  | "property_unreadable"
  | "property_not_set"
  | "unavailable";

/**
 * An app run's debug log, over every journey of the run (spec 008, T044): codes and names only. `restoreFailed` holds
 * the names of the properties (or defaults) whose previous value could not be put back, never a value.
 */
export interface AppLogFacts {
  /** iOS: the fallback wrote the app's two debug defaults in some journey, and they were deleted after it (M4). */
  readonly fallbackUsed: boolean;
  /** The first refusal's code in the run, or null when the log switched on in every journey it was asked for. */
  readonly refused: AppLogRefusal | null;
  /** The debug properties whose previous value could not be put back, in the order they were tried. */
  readonly restoreFailed: readonly string[];
}

/** The report-level tracking block (contracts/report.md): ids, codes and counts. */
export interface ReportTracking {
  /** The plan file as the run named it; null with no plan. */
  readonly plan: string | null;
  readonly delivery: "blocked" | "sent" | "app_sent";
  /** Tracking events recorded over the run. */
  readonly recorded: number;
  /** Of those, the ones whose request was refused. */
  readonly blocked: number;
  readonly outOfReach: readonly { readonly id: string; readonly reason: string }[];
  /** An app run's debug log (spec 008, T044); absent on a web run and on an app run without a plan. */
  readonly appLog?: AppLogFacts;
  /** The chains the run judged, in the plan's order (T080). Absent with no chain. */
  readonly chains?: readonly ChainLine[];
}

/**
 * A chain of the plan for the report (T080): its id, the name of its first event and the names of its later events, in
 * the plan's order. Event names only, as the plan writes them.
 */
export interface ChainLine {
  readonly id: string;
  readonly first: string;
  readonly links: readonly string[];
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
  /** The app platform of the run; absent on every web report. */
  readonly platform?: "android" | "ios";
  /** The app under test: an Android app or an iOS app; absent on every web report. */
  readonly app?: AndroidApp | IosApp;
  /** The device the run used (an emulator or a Simulator); a value that could not be read is "unknown". */
  readonly environment?: AndroidEnvironment | IosEnvironmentReport;
  /** The test backend the developer declared, on an app run. */
  readonly backend?: AndroidBackend | IosBackend;
  /** On an app run: each time the shopper's journey left the app, in order. */
  readonly leftApp?: readonly (LeftAppRecord | IosLeftAppRecord)[];
  /** Spec 008: the tracking block, on a run that recorded signals. */
  readonly tracking?: ReportTracking;
  /** What the run was asked to check, and who chose it (spec 010); absent in a report of 0.3.3 and before. */
  readonly choice?: Choice;
  /** The entry steps this run took (spec 010), in order; present when the run was given steps and it is not empty. */
  readonly entry?: readonly EntryRecord[];
  /** Each cover the run saw on a page or an element (spec 010); present when at least one was seen. */
  readonly covers?: readonly CoverRecord[];
  /** Message boxes dismissed and permission requests refused, counted over every session of the run (FR-035); absent when none. */
  readonly prompts?: PromptRecord;
  /** Rules and events that apply to the profile and were not chosen; present with `choice`. */
  readonly notChosen?: readonly string[];
  /**
   * The journeys walked that nothing in this run is set to judge (spec 010, US7): none of the chosen rules, events or
   * chains reads a page or a step of them. Present only when not empty; it never changes a result or the score.
   */
  readonly nothingChecked?: readonly string[];
  /**
   * The facts the profile took by default and the rules each kept out (FR-005). A list (possibly empty:
   * everything was confirmed); null when the profile does not record it (written before 0.4.0); absent
   * when there was no profile file or the report is older.
   */
  readonly unconfirmed?: readonly UnconfirmedFact[] | null;
  /**
   * The approvals the run was given (spec 010, FR-027): the map's stamp as it is now, and how many approved entry
   * steps it could use, by how each was given. Absent when the map was never accepted and no entry step is approved.
   */
  readonly approvals?: ApprovalFacts;
  /** The orders of an order test (spec 010, FR-085): present only when the run was given an order door. */
  readonly orders?: readonly ReportOrder[];
  /** The fields that two journeys' order events differ in, by payment method (spec 010, FR-085); absent when none differ. */
  readonly orderFields?: readonly OrderFieldsDiff[];
}

/**
 * An order a run placed or was asked to place (spec 010, contracts/report.md "Order tests"): where, by whom, the method,
 * the total in halalas, the store's number, and the state. No account, card, address, product or page text.
 */
export interface ReportOrder {
  readonly journey: string;
  readonly where: "sandbox" | "live";
  readonly by: "meyar" | "person";
  readonly method: string;
  readonly total: number | null;
  readonly orderNumber: string | null;
  readonly state: "placed" | "declined" | "unknown" | "not_placed";
  /** A fixed code of why nothing was placed, or null. */
  readonly why: string | null;
  /** A developer's message on what to do, or null. Never a value from the store. */
  readonly message: string | null;
  /** The method the journey expects to be declined, when it says so (`place_order` with `expect`). */
  readonly expected?: "declined";
  /** The parameter names of each order event judged at the order step, sorted; never a value. Placed orders only. */
  readonly fields?: readonly OrderEventFields[];
}

/** The parameter names one event carried at the order step; `event` is its platform and its name, as `ga4 purchase`. */
export interface OrderEventFields {
  readonly event: string;
  readonly names: readonly string[];
}

/**
 * Two journeys that differ only in the payment method, and the order event's fields where they differ (spec 010,
 * FR-085). `onlyFirst` has what the first method's event carries and the second lacks, and the reverse.
 */
export interface OrderFieldsDiff {
  readonly event: string;
  readonly methods: readonly [string, string];
  readonly onlyFirst: readonly string[];
  readonly onlySecond: readonly string[];
}

/** How the map was approved, read from its stamp as the run sees it now; the run takes it as an option (spec 010). */
export interface MapApproval {
  /** "accepted" when the stamp matches the map; "changed" when the map was edited since; null with no stamp. */
  readonly state: "accepted" | "changed" | null;
  readonly how: "chat" | "terminal" | null;
  readonly on: string | null;
}

/** The approvals a report states (FR-027): the map's, and the approved entry steps the run could use. */
export interface ApprovalFacts {
  readonly map: "accepted" | "changed" | null;
  readonly mapHow: "chat" | "terminal" | null;
  readonly mapOn: string | null;
  readonly entry: { readonly chat: number; readonly terminal: number };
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
  /** On a production run only; absent on a test run's record, so every test report keeps today's shape. */
  readonly kind?: "test" | "production";
  readonly scope?: ProductionScope;
  readonly confirmedProduction?: string;
}

export interface IosApp {
  readonly id: string;
  readonly versionName: string;
  readonly build: string;
}

/** The Simulator the iOS run used, as the report states it; a value that could not be read is "unknown". */
export interface IosEnvironmentReport {
  readonly udid: string;
  readonly device: string;
  readonly iosVersion: string;
  readonly xcode: string;
  readonly screen:
    | { readonly width: number; readonly height: number; readonly scale: number }
    | "unknown";
  readonly language: string;
  readonly textSize: string;
  readonly appearance: "light" | "dark" | "unknown";
  readonly helper: { readonly name: string; readonly version: string };
  /** The app's own language setting is not read in the first release, so this is always false. */
  readonly appLanguageRead: false;
}

export interface IosBackend {
  readonly url: string;
  readonly confirmedNotProduction: string;
  readonly signedIn: boolean;
  /** On a production run only; absent on a test run's record, so every test report keeps today's shape. */
  readonly kind?: "test" | "production";
  readonly scope?: ProductionScope;
  readonly confirmedProduction?: string;
}

/**
 * The backend record a report states: a test run's carries exactly today's three fields; a production run
 * adds `kind`, `scope` and `confirmedProduction`, and states `confirmedNotProduction` as "". An absent
 * `kind` is a test backend and an absent `confirmedProduction` is "", so the options a test run builds
 * unchanged give the record it always gave. The same shape serves both platforms.
 */
export function appBackendRecord(backend: RunBackend, signedIn: boolean): AndroidBackend {
  const record: AndroidBackend = {
    url: backend.url,
    confirmedNotProduction: backend.confirmedNotProduction,
    signedIn,
  };
  if (backend.kind === "production" && backend.scope !== null && backend.scope !== undefined) {
    return {
      ...record,
      kind: "production",
      scope: backend.scope,
      confirmedProduction: backend.confirmedProduction ?? "",
    };
  }
  return record;
}

/** A departure from the app: the package the shopper was found in, and the step that was refused. */
export interface LeftAppRecord {
  readonly scenario: string;
  readonly step: number;
  readonly package: string;
}

/** An iOS departure: the bundle identifier the shopper was found in, or null, which the guard does not name. */
export interface IosLeftAppRecord {
  readonly scenario: string;
  readonly step: number;
  readonly bundle: string | null;
}

/** The name a departure is reported under: the package on Android, the bundle identifier on iOS (null for "unknown"). */
export function leftAppName(record: LeftAppRecord | IosLeftAppRecord): string {
  return "package" in record ? record.package : (record.bundle ?? "unknown");
}

/** The Android environment of a report, or undefined for a report of another platform. */
export function androidEnvironmentOf(report: RunReport): AndroidEnvironment | undefined {
  const environment = report.environment;
  return environment !== undefined && "androidRelease" in environment ? environment : undefined;
}

/** The platform a report was written for: a report with no `platform` is a web report. */
export function platformOf(report: RunReport): "web" | "android" | "ios" {
  return report.platform ?? "web";
}

/** True for a report written by an app run (Android or iOS). A web report is not. */
export function isAppReport(report: RunReport): boolean {
  return platformOf(report) !== "web";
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
