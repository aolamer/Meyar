import fs from "node:fs";
import path from "node:path";
import { AndroidSurface } from "../android/session.js";
import { type PersonaRecord, recordOf, type WebPersona } from "../browser/persona.js";
import type { PromptRecord } from "../browser/prompts.js";
import { ScreenshotSaver } from "../browser/screenshot.js";
import type { BlockedNavigation } from "../browser/session.js";
import { createBrowserSession } from "../browser/session.js";
import type { Contact, UnconfirmedField } from "../config/schema.js";
import type { CoverRecord, EntryRecord } from "../entry/act.js";
import { approvedEntrySteps, type EntryStep } from "../entry/load.js";
import { namesIn } from "../expr/expr.js";
import { checkPageElements } from "../map/check.js";
import { isAbsent, type MeyarMap } from "../map/schema.js";
import { areaOfRule, areasOf, prefixesOfScope } from "../pack/areas.js";
import type { LoadedPack, LoadedRule } from "../pack/load.js";
import { PRODUCT_NAME } from "../product.js";
import {
  appliesTo,
  inScope,
  normalizeProfile,
  type Profile,
  type ProfileInput,
} from "../profile.js";
import { buildSignalsFile, type SignalsFile } from "../report/signals-file.js";
import { createSiteScope, type SiteScope } from "../safety/scope.js";
import { RunError } from "../scan/errors.js";
import { APP_LOG_PLATFORM } from "../signals/app-log.js";
import { callObservations, SIGNALS_PAGE, signalObservations } from "../signals/calls.js";
import { followedNames, judgeChains } from "../signals/chain.js";
import {
  type JourneyStepKind,
  judgeTracking,
  type MeasuredElement,
  type PressedBanner,
  resultIdOf,
} from "../signals/judge.js";
import { chainReachability, reachability, type TrackingPlan } from "../signals/plan.js";
import { SignalRecorder, type VisitRecord } from "../signals/recorder.js";
import { loadShape } from "../signals/shape.js";
import { type NamedShape, WebSignals } from "../signals/web.js";
import { readStaticElements } from "../static/read.js";
import type { Platform, Surface } from "../surface/surface.js";
import { WebSurface } from "../surface/web.js";
import {
  ANDROID_STEP_LIMIT_MS,
  type AndroidRunOptions,
  androidMapView,
  DEFAULT_ANDROID_MAX_MINUTES,
  openAndroidSurface,
  preflightAndroid,
  verifyAndroidPersona,
} from "./android.js";
import {
  chainsWithChosenLinks,
  journeysNothingJudges,
  type ResolvedChoice,
  watchedEvents,
} from "./choice.js";
import { type Blocking, evaluateRule, evaluateRuleByJourney, pagesOf } from "./evaluate.js";
import {
  DEFAULT_IOS_MAX_MINUTES,
  IOS_STEP_LIMIT_MS,
  type IosDebugLogOptions,
  type IosLogSession,
  type IosPreflight,
  type IosRunOptions,
  IosSignals,
  IosSurface,
  iosMapView,
  openIosSurface,
  preflightIos,
  stopOnInterrupt,
  verifyIosPersona,
} from "./ios.js";
import { PathRecorder, pictureSize, writePath } from "./path.js";
import { NO_BANNER_NOTE, type RunnerInput, runScenario, type ScenarioOutcome } from "./runner.js";
import {
  CONSENT_VERB,
  isRunnable,
  landingPageOf,
  type RunnableScenario,
  readOnlyRefusal,
  readOnlyViolations,
  requireRunnable,
  type Scenario,
} from "./scenario.js";
import {
  type AppLogFacts,
  type AppLogRefusal,
  type BlockedNavigationRecord,
  type ChainLine,
  countResults,
  type EvidenceRecord,
  type IosEnvironmentReport,
  type IosLeftAppRecord,
  type LeftAppRecord,
  type MapApproval,
  type Observation,
  type OrderFieldsDiff,
  REPORT_VERSION,
  type ReportOrder,
  type ReportTracking,
  type RuleResult,
  type RunReport,
  STATIC_PAGE,
  type StepRecord,
  type StoppedStep,
  scoreOf,
} from "./types.js";
import { unconfirmedFacts } from "./unconfirmed.js";

export interface RunChecksOptions {
  /** The platform the run drives; the web when absent. */
  readonly platform?: Platform;
  /** The web store's address; an Android run names its app in `android` instead and ignores this. */
  readonly storeUrl: string;
  /** Android only: the app, the declared backend, which emulator and the test seams. */
  readonly android?: AndroidRunOptions;
  /** iOS only: the app, the declared backend, which Simulator and the test seams. */
  readonly ios?: IosRunOptions;
  readonly pack: LoadedPack;
  readonly map: MeyarMap;
  readonly scenarios: readonly Scenario[];
  readonly profile: ProfileInput;
  readonly version: string;
  /** The time cap in minutes; every run has one. */
  readonly maxMinutes?: number;
  /** Chromium's sandbox; on unless the caller says otherwise. */
  readonly sandbox?: boolean;
  readonly headed?: boolean;
  readonly settleMs?: number;
  /** What the project supplied for steps that fill a checkout form; none when absent. */
  readonly contact?: Contact | null;
  /** Where to keep a photo of each element the rules read; no photos when absent. */
  readonly evidenceDir?: string;
  /** The conditions a web run sets and reads back before any page is visited; none when absent. */
  readonly persona?: WebPersona;
  /**
   * The folder the map sits in: a named call's answer shape is read from it (contracts/map-calls.md).
   * When absent no answer is checked against a shape. The command line always gives it.
   */
  readonly projectDir?: string;
  /** The tracking plan and the profile's tracking block (spec 008); no plan and nothing sent when absent. */
  readonly tracking?: RunTracking;
  /**
   * What the run checks, from `resolveChoice` (spec 010). Without it every rule, event and journey the
   * profile names is checked, as before. With it only the chosen rules are decided, only the chosen
   * events judged, and only `choice.walk` is walked.
   */
  readonly choice?: ResolvedChoice;
  /** The facts the profile took by default; null when it does not record them; absent with no profile file (FR-005). */
  readonly unconfirmed?: readonly UnconfirmedField[] | null;
  /** The steps of the project's meyar.entry.yaml (web only); an empty list still records what covered the page. */
  readonly entrySteps?: readonly EntryStep[];
  /** How the map was approved, read by the caller from its stamp (spec 010, FR-027); nothing is reported when absent. */
  readonly mapApproval?: MapApproval;
  /**
   * The door of an order test (spec 010, FR-085): how its journeys are opened, walked and judged. Web only, with no evidence
   * folder, and tracking is never sent. Absent: the run walks no journey that orders, as before.
   */
  readonly orders?: OrderDoor;
}

/**
 * How an order test opens, walks and judges its journeys (spec 010, FR-085). Only `orders/` makes one; run/ knows only this
 * shape. The run asks for it in place of the judges of tracking and chains, and takes the order list for the report.
 */
export interface OrderDoor {
  /** The scope of the run's store: the sandbox's, without the live store's hosts. Throws when the address is not the sandbox's. */
  scope(storeUrl: URL): SiteScope;
  open(options: Parameters<typeof openSurface>[1]): Promise<OpenedSurface>;
  walk(input: {
    readonly scenario: Scenario;
    readonly opened: OpenedSurface;
    readonly runner: Omit<RunnerInput, "scenario" | "surface" | "stepOffset">;
  }): Promise<ScenarioOutcome>;
  followed(plan: TrackingPlan, pack: LoadedPack, platform: string, name: string): readonly string[];
  judge(input: {
    readonly plan: TrackingPlan;
    readonly pack: LoadedPack;
    readonly profile: Profile;
    readonly journeys: readonly Scenario[];
    readonly visits: readonly VisitRecord[];
    readonly steps: readonly JourneyStepKind[];
    readonly pressed: readonly PressedBanner[];
    readonly measured: readonly MeasuredElement[];
  }): readonly RuleResult[];
  orders(): readonly ReportOrder[];
  /** The fields that journeys differing only in the payment method have apart, judged after the walks (FR-085). */
  orderFields(): readonly OrderFieldsDiff[];
}

/** The recorder's followed names: the door's when an order test runs, else the plan's (spec 010, FR-085). */
function followedFor(
  plan: TrackingPlan | null,
  orders: OrderDoor | undefined,
  pack: LoadedPack,
): (platform: string, name: string) => readonly string[] {
  if (orders === undefined) return followedParamsOf(plan);
  if (plan === null) return () => [];
  return (platform, name) => orders.followed(plan, pack, platform, name);
}

/** A journey the runner takes: the order steps were split off by `orderParts`, so the type narrows here, never silently. */
function runnableOf(scenario: Scenario): RunnableScenario {
  if (!isRunnable(scenario)) {
    throw new RunError("invalid_options", `Journey ${scenario.id} has an order step: nothing ran`);
  }
  return scenario;
}

/**
 * The approvals a report states (FR-027). Absent when the map was never accepted and no approved entry step
 * could be used, so a project that never used approvals keeps its report as it was.
 */
function approvalsIn(options: RunChecksOptions): Pick<RunReport, "approvals"> {
  const map = options.mapApproval ?? { state: null, how: null, on: null };
  const approved = approvedEntrySteps(options.entrySteps ?? []);
  const entry = {
    chat: approved.filter((step) => step.approval?.how === "chat").length,
    terminal: approved.filter((step) => step.approval?.how === "terminal").length,
  };
  if (map.state === null && entry.chat + entry.terminal === 0) return {};
  return {
    approvals: { map: map.state, mapHow: map.how, mapOn: map.on, entry },
  };
}

/** The run's unconfirmed facts for the report. A part names only the rules kept out of the areas it chose. */
function unconfirmedIn(
  options: RunChecksOptions,
  profile: Profile,
): Pick<RunReport, "unconfirmed"> {
  const { unconfirmed, choice, pack } = options;
  if (unconfirmed === undefined || unconfirmed === null) {
    return unconfirmed === null ? { unconfirmed } : {};
  }
  const part = choice?.choice.kind === "part" ? choice.choice : null;
  const areas = areasOf(pack);
  const rules =
    part === null
      ? pack.rules
      : pack.rules.filter(
          (rule) => part.areas.includes(areaOfRule(areas, rule.id)) || part.rules.includes(rule.id),
        );
  return { unconfirmed: unconfirmedFacts(unconfirmed, rules, profile) };
}

/** The journeys a run walks: the choice's, or every journey the run was given when there is no choice. */
function walkedOf(options: RunChecksOptions): readonly Scenario[] {
  return options.choice === undefined ? options.scenarios : options.choice.walk;
}

/** The chains the report lists: each judged chain with its first event and its links' names (T080). */
function chainLinesOf(plan: TrackingPlan | null, choice: ResolvedChoice | undefined): ChainLine[] {
  if (plan === null) return [];
  return chainsWithChosenLinks(plan, choice).map((chain) => ({
    id: chain.id,
    first: chain.starts.event,
    links: chain.then,
  }));
}

/** The plan with only the events the choice judges; the whole plan when there is no choice. */
function judgedPlan(
  plan: TrackingPlan | null,
  choice: ResolvedChoice | undefined,
): TrackingPlan | null {
  if (plan === null || choice === undefined) return plan;
  return { ...plan, events: plan.events.filter((event) => choice.events.has(event.id)) };
}

/** What a run needs of tracking: the plan (or none), whether requests go out, and the wait. */
export interface RunTracking {
  readonly plan: TrackingPlan | null;
  /** The plan file as the report names it. */
  readonly planFile: string | null;
  /** Already refused on a live stage and in audit mode by the resolver. */
  readonly send: boolean;
  readonly waitSeconds: number;
}

/** A run's report, and what it took from the store's requests for signals.json (web runs only). */
export interface RunOutput {
  readonly report: RunReport;
  readonly signals: SignalsFile | null;
}

export const DEFAULT_MAX_MINUTES = 5;
export { DEFAULT_ANDROID_MAX_MINUTES };

/** A surface opened for one scenario, and what it refused while it was open. */
export interface OpenedSurface {
  readonly surface: Surface;
  /** What the browser was set to and read back as; null when the surface has no persona. */
  readonly persona: PersonaRecord | null;
  blockedNavigations(): readonly BlockedNavigation[];
  /** Message boxes and permission requests this surface saw; absent on a surface that has none (FR-035). */
  prompts?(): PromptRecord;
  close(): Promise<void>;
}

/** The counts of every session added up; null when no session saw a message box or a permission request. */
export function sumPrompts(records: readonly PromptRecord[]): PromptRecord | null {
  const dialogs = { alert: 0, confirm: 0, prompt: 0, beforeunload: 0 };
  const permissions = { geolocation: 0, notifications: 0 };
  for (const record of records) {
    for (const key of Object.keys(dialogs) as (keyof typeof dialogs)[]) {
      dialogs[key] += record.dialogs[key];
    }
    for (const key of Object.keys(permissions) as (keyof typeof permissions)[]) {
      permissions[key] += record.permissions[key];
    }
  }
  const total = Object.values(dialogs).concat(Object.values(permissions));
  return total.some((count) => count > 0) ? { dialogs, permissions } : null;
}

/**
 * The one place a run opens its web surfaces: one over a fresh browser session. An Android surface is opened by
 * `openAndroidSurface` from the preflight, which has the device; a web surface needs nothing of the kind.
 */
export async function openSurface(
  platform: Platform,
  options: {
    readonly scope: SiteScope;
    readonly startUrl: string;
    readonly version: string;
    readonly sandbox?: boolean;
    readonly headed?: boolean;
    readonly settleMs?: number;
    readonly persona?: WebPersona;
    readonly signals?: WebSignals;
  },
): Promise<OpenedSurface> {
  if (platform === "android") {
    throw new Error("An Android surface is opened from the preflight, not from a browser session");
  }
  const session = await createBrowserSession({
    scope: options.scope,
    startUrl: options.startUrl,
    productName: PRODUCT_NAME,
    productVersion: options.version,
    sandbox: options.sandbox,
    headed: options.headed,
    settleMs: options.settleMs,
    persona: options.persona,
    ...(options.signals === undefined ? {} : { signals: options.signals }),
  });
  const surface = new WebSurface(session);
  return {
    surface,
    persona: session.persona,
    blockedNavigations: () => surface.blockedNavigations,
    prompts: () => surface.prompts,
    close: () => surface.close(),
  };
}

function parseStoreUrl(storeUrl: string): URL {
  let url: URL;
  try {
    url = new URL(storeUrl);
  } catch {
    throw new RunError("invalid_options", "The store address is not a valid address");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new RunError("invalid_options", "The store address must start with http:// or https://");
  }
  if (url.username !== "" || url.password !== "") {
    throw new RunError(
      "invalid_options",
      "The store address must not contain a user name or password",
    );
  }
  return url;
}

/** Elements the active rules and the tracking plan read, by the page they sit on in the map. */
export function needsByPage(
  rules: LoadedPack["rules"],
  planned: readonly string[],
  map: MeyarMap,
): Map<string, string[]> {
  const byPage = new Map<string, string[]>();
  // A static element is read from the served page, never from a mapped place in the browser.
  const ruled = rules.flatMap((rule) =>
    rule.needs.filter((need) => need.layer !== "static").map((need) => need.element),
  );
  for (const need of [...ruled, ...planned]) {
    const mapped = map.elements[need];
    if (mapped === undefined || isAbsent(mapped)) continue;
    const list = byPage.get(mapped.page) ?? [];
    if (!list.includes(need)) list.push(need);
    byPage.set(mapped.page, list);
  }
  return byPage;
}

/**
 * The needed elements that every rule reading them binds to languages, with those languages. One that a planned event or a
 * rule of every language reads too is not among them.
 */
export function languagesOfNeeds(
  rules: LoadedPack["rules"],
  planned: readonly string[],
): Map<string, readonly string[]> {
  const bound = new Map<string, readonly string[]>();
  const free = new Set(planned);
  for (const rule of rules) {
    const { languages } = rule.appliesTo;
    for (const { element } of rule.needs) {
      if (languages === null) free.add(element);
      else bound.set(element, [...(bound.get(element) ?? []), ...languages]);
    }
  }
  for (const element of free) bound.delete(element);
  return bound;
}

/** The elements among these that no journey can measure, since the map has no place for them. */
function unplacedElements(
  names: readonly string[],
  map: MeyarMap,
): Map<string, "not_mapped" | "confirmed_absent"> {
  const unplaced = new Map<string, "not_mapped" | "confirmed_absent">();
  for (const name of names) {
    const mapped = map.elements[name];
    if (mapped === undefined) unplaced.set(name, "not_mapped");
    else if (isAbsent(mapped)) unplaced.set(name, "confirmed_absent");
  }
  return unplaced;
}

/** The elements a plan's expressions compare with. Up to 0.3.2 one that no rule needed was never read. */
export function elementsOfPlan(plan: TrackingPlan | null, pack: LoadedPack): string[] {
  if (plan === null) return [];
  const names = plan.events.flatMap((event) =>
    Object.values(event.params).flatMap((param) => ("expr" in param ? namesIn(param.expr) : [])),
  );
  return [...new Set(names)].filter((name) => pack.elements.has(name));
}

/** The static elements the active rules need, each once. */
function staticNeeds(rules: LoadedPack["rules"]): string[] {
  return [
    ...new Set(
      rules.flatMap((rule) =>
        rule.needs.filter((need) => need.layer === "static").map((need) => need.element),
      ),
    ),
  ];
}

/**
 * Runs the scenarios against the store and decides every rule of the pack. Rules that apply to
 * another country are not applicable and need no browser. Nothing here asks a model.
 */
export async function runChecks(options: RunChecksOptions): Promise<RunReport> {
  return (await runChecksWithSignals(options)).report;
}

/**
 * The run, with signals.json's content beside the report. The store's text goes there and never into
 * the report (contracts/report.md, C1).
 */
export async function runChecksWithSignals(options: RunChecksOptions): Promise<RunOutput> {
  const platform = options.platform ?? "web";
  const android = platform === "android";
  const ios = platform === "ios";
  if (android && options.android === undefined) {
    throw new RunError(
      "invalid_options",
      "An Android run needs the android settings of the project",
    );
  }
  if (ios && options.ios === undefined) {
    throw new RunError("invalid_options", "An iOS run needs the ios settings of the project");
  }
  // An order test (spec 010, FR-085) is a web run that takes no pictures: the checkout shows an account and an address.
  const orders = options.orders;
  if (orders !== undefined && platform !== "web") {
    throw new RunError("invalid_options", "An order test runs on the web only");
  }
  if (orders !== undefined && options.evidenceDir !== undefined) {
    throw new RunError(
      "invalid_options",
      "An order test takes no evidence folder: the checkout shows an account and an address, so it takes no pictures",
    );
  }
  /** An app run (Android or iOS) names its app, takes no address and runs its surface on the device. */
  const appRun = android || ios;
  const profile = normalizeProfile(appRun ? { ...options.profile, platform } : options.profile);
  /** What the shared code reads: the map's `elements`, which for an app run are its entries for that platform. */
  const map = ios ? iosMapView(options.map) : android ? androidMapView(options.map) : options.map;
  // A part that walks no journey opens no browser and no device: the preflight below is skipped for it. Everything is
  // checked as it was before there was a choice, so a project with no journey still learns what its device lacks.
  const choice = options.choice;
  // The profile the rules and events are judged by. With a choice the profile's scope decides nothing: it was read when
  // the choice was made. Without one its names, which are areas, are read as the groups of their rules.
  const judgedProfile: Profile = {
    ...profile,
    scope:
      choice !== undefined || profile.scope === null
        ? null
        : prefixesOfScope(profile.scope, options.pack),
  };
  const journeys = walkedOf(options);
  const walksNothing = choice?.choice.kind === "part" && choice.walk.length === 0;
  // The options are checked before anything touches a device or the network.
  const maxMinutes =
    options.maxMinutes ??
    (ios ? DEFAULT_IOS_MAX_MINUTES : android ? DEFAULT_ANDROID_MAX_MINUTES : DEFAULT_MAX_MINUTES);
  if (!Number.isFinite(maxMinutes) || maxMinutes <= 0 || maxMinutes > 120) {
    throw new RunError("invalid_options", "The time cap must be between 0 and 120 minutes");
  }
  // A read-only production run presses nothing that adds, saves or sends: the first journey step
  // outside READ_ONLY_VERBS stops the run here, before the preflight touches the device.
  const backend = android ? options.android?.backend : ios ? options.ios?.backend : undefined;
  if (backend?.kind === "production" && backend.scope === "read_only") {
    const first = readOnlyViolations(journeys)[0];
    if (first !== undefined) throw new RunError("invalid_options", readOnlyRefusal(first));
  }
  // An order step is taken by `meyar orders run` only (spec 010, O-S1): refused before any device or browser is touched.
  const walkable: readonly Scenario[] = orders === undefined ? requireRunnable(journeys) : journeys;
  // An app run names its app, not an address: the preflight below is the first thing that touches the device.
  const preflight =
    android && options.android !== undefined && !walksNothing
      ? await preflightAndroid(options.android)
      : null;
  // The slots' schemes are checked inside the preflight, before the Simulator is touched.
  // A run with a tracking plan launches the app with the debug arguments (spec 008, research 12).
  const iosPreflight: IosPreflight | null =
    ios && options.ios !== undefined && !walksNothing
      ? await preflightIos(
          options.tracking?.plan == null
            ? options.ios
            : { ...options.ios, debugLog: options.ios.debugLog ?? {} },
        )
      : null;
  const storeUrl = android
    ? new URL(`android-app://${options.android?.app ?? ""}`)
    : ios
      ? new URL(`ios-app://${options.ios?.app ?? ""}`)
      : parseStoreUrl(options.storeUrl);
  const generatedAt = new Date().toISOString();
  const deadline = Date.now() + maxMinutes * 60_000;
  // An order test's scope is the door's, which refuses the live store's hosts (spec 010, FR-075).
  const scope = appRun
    ? null
    : orders !== undefined
      ? orders.scope(storeUrl)
      : createSiteScope(storeUrl.origin);
  // An order test never sends tracking, whatever the profile says (spec 010, FR-085).
  const tracking =
    orders === undefined || options.tracking === undefined
      ? options.tracking
      : { ...options.tracking, send: false };
  /** The whole plan, as the chains need it: a link is judged by where the plan says its event is sent. */
  const wholePlan = tracking?.plan ?? null;
  const plan = judgedPlan(wholePlan, choice);
  // The page's calls to the store and its console are recorded on the web (spec 008). One recorder for
  // the run, one tap per scenario's session; each session's documents carry their own prefix. An app run
  // records only with a plan: its app's debug log is read then, and nothing is switched on without one.
  const signalRecorder =
    scope === null && (!appRun || plan === null)
      ? null
      : new SignalRecorder({
          identifying: options.pack.tracking?.identifying ?? [],
          plannedParams: plannedParamsOf(plan),
          // An order test's names are read from the whole plan: a chain is judged from it, whatever the choice judges.
          followedParams: followedFor(
            orders === undefined ? plan : wholePlan,
            orders,
            options.pack,
          ),
          send: tracking?.send ?? false,
        });

  const runStartedAt = Date.now();
  /** What an app run's surfaces need to read the app's debug log (spec 008, T044); null without a plan. */
  const appLog: AppRunLog | null =
    appRun && signalRecorder !== null
      ? {
          recorder: signalRecorder,
          // The app's log keeps a chain's names as well: the recorder then holds their values in memory (T079).
          plannedParams: appLogParamsOf(plan),
          identifying: options.pack.tracking?.identifying ?? [],
          startMs: runStartedAt,
          deadline,
          debugLog: ios ? (options.ios?.debugLog ?? {}) : {},
        }
      : null;
  // Without the project folder no shape can be found, so no answer is checked (`shape_errors` is unreadable).
  const shapes =
    scope === null || options.projectDir === undefined
      ? []
      : namedShapes(map, options.projectDir, options.pack.rules);
  let sessions = 0;
  const signalsFor = (): WebSignals | undefined =>
    signalRecorder === null || scope === null
      ? undefined
      : new WebSignals({
          recorder: signalRecorder,
          scope,
          storeHost: storeUrl.host,
          planEndpoints: plan?.endpoints ?? [],
          packEndpoints: options.pack.tracking?.endpoints ?? [],
          send: tracking?.send ?? false,
          now: () => Date.now() - runStartedAt,
          documentPrefix: `s${++sessions}-`,
          shapes,
        });
  /** An app run's debug log over the journeys so far: codes and names only (spec 008, T044). */
  const appLogFacts: MutableAppLogFacts = { fallbackUsed: false, refused: null, restoreFailed: [] };
  const observations = new Map<string, Map<string, Observation>>();
  /** Each journey's own readings, for the expressions of the tracking plan. */
  const journeyObservations: {
    scenario: string;
    observations: ReadonlyMap<string, ReadonlyMap<string, Observation>>;
  }[] = [];
  /** The first scenario to read each element supplies its reading. */
  const observedIn = new Map<string, string>();
  const evidence = new Map<string, EvidenceRecord>();
  const saver = options.evidenceDir === undefined ? null : new ScreenshotSaver(options.evidenceDir);
  /** The plain screen pictures have their own label and counter, so the evidence photos keep the names they always had. */
  const screenSaver =
    options.evidenceDir === undefined ? null : new ScreenshotSaver(options.evidenceDir, "screen");
  /** The path of the run: the screens reached with a plain picture each, and where each press landed. */
  const recorder = new PathRecorder(platform);
  const steps: StepRecord[] = [];
  const blockedNavigations: BlockedNavigationRecord[] = [];
  /** Each session's message boxes and refused permission requests (FR-035), added up into the report. */
  const promptRecords: PromptRecord[] = [];
  const leftApp: (LeftAppRecord | IosLeftAppRecord)[] = [];
  /** The entry steps and covers of every journey (spec 010); empty unless the run was given entry steps. */
  const entryRecords: EntryRecord[] = [];
  const coverRecords: CoverRecord[] = [];
  let blocking: Blocking | null = null;
  let timedOut = false;
  /** The Simulator's screen as the helper reads it; "unknown" when no run of the helper read it. */
  let iosScreen: IosEnvironmentReport["screen"] = "unknown";
  /** The persona as the first surface read it back; every later surface verified it again or the run stopped. */
  let personaRecord: PersonaRecord | null = null;
  // An Android persona is read from the emulator, never set: a mismatch stops the run before any surface is opened.
  if (preflight !== null && options.persona !== undefined) {
    personaRecord = verifyAndroidPersona(options.persona, preflight.environment);
  }
  // An iOS persona is read from the Simulator and compared: a difference stops the run before any surface is opened.
  if (iosPreflight !== null && options.persona !== undefined) {
    personaRecord = verifyIosPersona(options.persona, iosPreflight.environment);
  }

  // With a choice, the rules the choice names are the ones read; the profile's scope decides nothing then.
  const applicable = options.pack.rules.filter(
    (rule) =>
      (choice === undefined ? inScope(rule.id, judgedProfile) : choice.rules.has(rule.id)) &&
      appliesTo(rule.appliesTo, profile),
  );
  const planned = elementsOfPlan(plan, options.pack);
  const needs = needsByPage(applicable, planned, map);
  const needLanguages = languagesOfNeeds(applicable, planned);
  const watched = wholePlan === null ? [] : watchedEvents(wholePlan, choice);
  // The store is opened for a rule, for a planned event or a chain's, and for a journey the developer named.
  const opens =
    applicable.length > 0 ||
    watched.some((event) => appliesTo(event.appliesTo, profile)) ||
    (choice?.choice.scenarios.length ?? 0) > 0;

  if (opens) {
    // The static layer first: it needs no browser, so it answers even when no scenario runs.
    if (scope !== null) {
      const staticRead = await readStaticElements({
        storeUrl,
        scope,
        pack: options.pack,
        ids: staticNeeds(applicable),
        userAgent: `${PRODUCT_NAME}/${options.version}`,
        deadline,
      });
      if (staticRead.size > 0) observations.set(STATIC_PAGE, staticRead);
    }
    // The iOS helper runs for the whole run: it starts once here and is stopped on every exit, a thrown error or the time
    // cap included. A run that stopped before the helper started has nothing to stop.
    const iosSim = iosPreflight === null ? null : iosPreflight.sim;
    /** The log session of the journey now open on the Simulator, when the run has a plan. */
    let openIosLog: IosLogSession | null = null;
    // An interrupt (Ctrl+C, a terminate signal) stops the helper and the app's debug log too, so a killed run leaves
    // nothing in the Simulator and the app's debug defaults, when written, are deleted.
    const releaseInterrupt =
      iosSim === null
        ? () => undefined
        : stopOnInterrupt(async () => {
            await openIosLog?.stop();
            await iosSim.helperStop();
          });
    try {
      if (iosSim !== null) {
        await iosSim.helperStart();
        iosScreen = await iosSim.state().then(
          (state) => ({
            width: state.screen.width,
            height: state.screen.height,
            scale: state.screen.scale,
          }),
          () => "unknown" as const,
        );
      }
      for (const scenario of walkable) {
        recorder.beginScenario(scenario.id);
        const opened = await openSurfaceFor(
          options,
          preflight,
          iosPreflight,
          scope,
          storeUrl,
          signalsFor(),
          appLog,
        );
        const { surface } = opened;
        openIosLog = surface instanceof IosSurface ? (surface.logSession ?? null) : null;
        personaRecord ??= opened.persona;
        try {
          const runner: Omit<RunnerInput, "scenario" | "surface"> = {
            pack: options.pack,
            map: map,
            needsByPage: needs,
            needLanguages,
            storeUrl,
            contact: options.contact,
            deadline,
            ...(appRun ? { stepLimitMs: ios ? IOS_STEP_LIMIT_MS : ANDROID_STEP_LIMIT_MS } : {}),
            ...(wholePlan === null || signalRecorder === null
              ? {}
              : {
                  tracking: {
                    events: watched,
                    waitMs: (tracking?.waitSeconds ?? DEFAULT_WAIT_SECONDS) * 1000,
                  },
                }),
            path: recorder,
            ...(options.entrySteps === undefined || platform !== "web"
              ? {}
              : {
                  entry: {
                    steps: options.entrySteps,
                    language: profile.languages[0] ?? null,
                    ...(saver === null
                      ? {}
                      : {
                          // A picture that cannot be taken gives null and changes nothing (spec 010, T049).
                          photo: async (): Promise<string | null> =>
                            surface.screenPicture(saver).catch(() => null),
                        }),
                  },
                }),
            afterPage:
              saver === null
                ? undefined
                : async (page) => {
                    // The plain picture of the screen comes first, before any outlined photo changes the page.
                    if (screenSaver !== null) {
                      await recordScreen(surface, page, screenSaver, recorder, options.evidenceDir);
                    }
                    // A photo is a courtesy: failing to take one never changes a result.
                    try {
                      const wanted = (needs.get(page) ?? []).filter((id) => !evidence.has(id));
                      const elements = Object.fromEntries(
                        wanted.flatMap((id) => {
                          const mapped = map.elements[id];
                          return mapped === undefined ? [] : [[id, mapped] as const];
                        }),
                      );
                      if (wanted.length === 0) return;
                      const found = await checkPageElements(
                        surface,
                        page,
                        { ...map, elements },
                        options.pack,
                        saver,
                      );
                      for (const check of found) {
                        if (check.status === "ok" && check.screenshot !== null) {
                          evidence.set(check.element, {
                            element: check.element,
                            page,
                            file: check.screenshot,
                          });
                        }
                      }
                    } catch {
                      // no photo for these elements
                    }
                  },
          };
          const outcome =
            orders === undefined
              ? await runScenario({ ...runner, surface, scenario: runnableOf(scenario) })
              : await orders.walk({ scenario, opened, runner });
          steps.push(...outcome.steps);
          journeyObservations.push({ scenario: scenario.id, observations: outcome.observations });
          for (const [page, seen] of outcome.observations) {
            const merged = observations.get(page) ?? new Map<string, Observation>();
            for (const [id, observation] of seen) {
              if (merged.has(id)) continue;
              merged.set(id, observation);
              observedIn.set(id, scenario.id);
            }
            observations.set(page, merged);
          }
          blocking ??= outcome.blocking;
          leftApp.push(...outcome.leftApp);
          entryRecords.push(...outcome.entry);
          coverRecords.push(...outcome.covers);
          if (outcome.blocking?.kind === "time_cap") timedOut = true;
          for (const blocked of opened.blockedNavigations()) {
            blockedNavigations.push({ url: blocked.url, via: blocked.via });
          }
          if (opened.prompts !== undefined) promptRecords.push(opened.prompts());
        } finally {
          await opened.close();
          // Read after the close: a restore that failed is known only then (spec 008, T044).
          if (appLog !== null) noteAppLog(appLogFacts, surface);
        }
        if (timedOut) break;
      }
    } finally {
      releaseInterrupt();
      if (iosSim !== null) await iosSim.helperStop();
    }
  }
  // Written beside report.json, also when the time cap stopped the run; a failure to write it changes nothing.
  if (options.evidenceDir !== undefined) await writePath(options.evidenceDir, recorder.toRecord());

  if (signalRecorder !== null)
    addSignalObservations(observations, signalRecorder, options.pack, map);

  // A rule the choice does not name gets no result at all, not "not applicable".
  const ruleResults = options.pack.rules
    .filter((rule) => choice === undefined || choice.rules.has(rule.id))
    .map((rule) => {
      // A rule on several pages takes its browser readings from each journey alone (FR-073).
      if (pagesOf(rule, map).length > 1) {
        return withRegression(
          rule,
          evaluateRuleByJourney(
            rule,
            { map: map, constants: options.pack.constants, profile: judgedProfile, blocking },
            journeyObservations,
            observations,
          ),
        );
      }
      const result = evaluateRule(rule, {
        map: map,
        constants: options.pack.constants,
        profile: judgedProfile,
        observations,
        blocking,
      });
      const scenario =
        result.elements.map((element) => observedIn.get(element)).find((id) => id !== undefined) ??
        null;
      return withRegression(rule, { ...result, scenario });
    });
  const visits = signalRecorder?.visits() ?? [];
  const judged =
    orders !== undefined || plan === null || signalRecorder === null
      ? null
      : judgeTracking({
          plan,
          profile: judgedProfile,
          endpoints: [...(options.pack.tracking?.endpoints ?? []), ...plan.endpoints],
          reachability: reachability(plan, options.pack, journeys, platform, {
            walked: true,
          }),
          visits,
          steps: journeys.flatMap((scenario) => journeySteps(scenario, steps, timedOut)),
          // A journey pressed the banner when its consent step was done and found one (not "no banner").
          pressed: steps.flatMap((step) =>
            step.verb === CONSENT_VERB && step.outcome === "done" && step.note !== NO_BANNER_NOTE
              ? [{ scenario: step.scenario, step: step.index }]
              : [],
          ),
          measured: measuredElements(journeyObservations, visits),
          constants: options.pack.constants,
          unplaced: unplacedElements(elementsOfPlan(plan, options.pack), map),
        });
  // A chain is judged when the choice names one of its links; the report keeps only the chosen links (T079, T080).
  const judgedChains = wholePlan === null ? [] : chainsWithChosenLinks(wholePlan, choice);
  const chainResults: RuleResult[] =
    orders !== undefined ||
    wholePlan === null ||
    signalRecorder === null ||
    judgedChains.length === 0
      ? []
      : judgeChains({
          plan: { ...wholePlan, chains: judgedChains },
          profile: judgedProfile,
          endpoints: [...(options.pack.tracking?.endpoints ?? []), ...wholePlan.endpoints],
          reachability: chainReachability(wholePlan, options.pack, platform),
          visits,
          steps: journeys.flatMap((scenario) => journeySteps(scenario, steps, timedOut)),
        }).filter((result) => choice === undefined || choice.links.has(result.ruleId));
  // An order test judges its events and chains through its door, in place of the two judges above (spec 010, FR-085).
  // The results of the choice only: an event by its id, a chain by its link's id.
  const doorResults: readonly RuleResult[] =
    orders === undefined || wholePlan === null || signalRecorder === null
      ? []
      : orders
          .judge({
            plan: { ...wholePlan, chains: judgedChains },
            pack: options.pack,
            profile: judgedProfile,
            journeys,
            visits,
            steps: journeys.flatMap((scenario) => journeySteps(scenario, steps, timedOut)),
            pressed: steps.flatMap((step) =>
              step.verb === CONSENT_VERB && step.outcome === "done" && step.note !== NO_BANNER_NOTE
                ? [{ scenario: step.scenario, step: step.index }]
                : [],
            ),
            measured: measuredElements(journeyObservations, visits),
          })
          .filter(
            (result) =>
              choice === undefined ||
              plan?.events.some((event) => resultIdOf(event) === result.ruleId) === true ||
              choice.links.has(result.ruleId),
          );
  const results = [...ruleResults, ...(judged?.results ?? []), ...chainResults, ...doorResults];
  const stepsWithSignals =
    signalRecorder === null
      ? steps
      : steps.map((step) => ({
          ...step,
          signals: signalRecorder.stepSignals(step.scenario, step.index),
        }));
  // The chains the choice judges are listed in the report, with their first event's name (T080).
  const chainLines = chainLinesOf(plan, choice);
  const trackingBlock: ReportTracking | null =
    signalRecorder === null
      ? null
      : {
          ...trackingBlockOf(
            visits,
            tracking,
            plan,
            options,
            platform,
            appLog === null ? null : appLogFacts,
          ),
          ...(chainLines.length === 0 ? {} : { chains: chainLines }),
        };

  // The walked journeys nothing judges (spec 010, US7): read from the whole plan, since a part's events are judged only in its choice.
  const nothingChecked =
    choice === undefined
      ? []
      : journeysNothingJudges(
          {
            pack: options.pack,
            profile: judgedProfile,
            map,
            scenarios: options.scenarios,
            plan: tracking?.plan ?? null,
          },
          choice.walk,
          choice,
        );
  const prompts = sumPrompts(promptRecords);
  // A person's order follows a watched journey's rules: no score (FR-085, spec 010). Nothing else changes for a run.
  const orderList = orders?.orders() ?? [];
  const personOrdered = orderList.some((order) => order.by === "person");
  const report: RunReport = {
    reportVersion: REPORT_VERSION,
    generatedAt,
    tool: { name: PRODUCT_NAME, version: options.version },
    pack: {
      id: options.pack.id,
      version: options.pack.version,
      currency: options.pack.currency,
    },
    store: android
      ? (options.android?.app ?? "")
      : ios
        ? (options.ios?.app ?? "")
        : storeUrl.origin,
    profile,
    results,
    steps: stepsWithSignals,
    blockedNavigations,
    counts: countResults(results),
    score: personOrdered ? null : scoreOf(results),
    timedOut,
    evidence: [...evidence.values()],
    ...(options.entrySteps !== undefined && options.entrySteps.length > 0
      ? { entry: entryRecords }
      : {}),
    ...(coverRecords.length > 0 ? { covers: coverRecords } : {}),
    ...(prompts === null ? {} : { prompts }),
    // With no surface opened (no rule applies, or no scenario) the persona is still stated as asked.
    ...(options.persona === undefined
      ? {}
      : { persona: personaRecord ?? recordOf(options.persona, null) }),
    ...(android && preflight !== null
      ? {
          platform: "android" as const,
          app: preflight.app,
          environment: preflight.environment,
          backend: preflight.backend,
          leftApp,
        }
      : {}),
    ...(iosPreflight !== null
      ? {
          platform: "ios" as const,
          app: iosPreflight.app,
          environment: { ...iosPreflight.environment, screen: iosScreen },
          backend: iosPreflight.backend,
          leftApp,
        }
      : {}),
    ...(trackingBlock === null ? {} : { tracking: trackingBlock }),
    ...(choice === undefined ? {} : { choice: choice.choice, notChosen: choice.notChosen }),
    ...(nothingChecked.length === 0 ? {} : { nothingChecked }),
    ...unconfirmedIn(options, judgedProfile),
    ...approvalsIn(options),
    ...(orders === undefined ? {} : { orders: orderList }),
    ...(orders === undefined || orders.orderFields().length === 0
      ? {}
      : { orderFields: orders.orderFields() }),
  };
  return {
    report,
    signals: signalRecorder === null ? null : buildSignalsFile(visits, judged?.storeText ?? []),
  };
}

/** The wait for planned events when the profile names none (contracts/cli.md). */
const DEFAULT_WAIT_SECONDS = 5;

/** The names a chain needs of each event, held in memory only: the recorder keeps their values, never a file (T079). */
function followedParamsOf(
  plan: TrackingPlan | null,
): (platform: string, name: string) => readonly string[] {
  if (plan === null) return () => [];
  return (platform, name) => followedNames(plan, platform, name);
}

/**
 * The names the app log keeps: the planned ones and the chains' (T078). The reader splits by these, and the recorder then
 * keeps the planned values as `params` and the chains' as `followed`, so a chain's name reaches the recorder.
 */
function appLogParamsOf(
  plan: TrackingPlan | null,
): (platform: string, name: string) => readonly string[] {
  const planned = plannedParamsOf(plan);
  const followed = followedParamsOf(plan);
  return (platform, name) => [
    ...new Set([...planned(platform, name), ...followed(platform, name)]),
  ];
}

/** The parameter names the plan names for an event, so the recorder keeps only those values. */
function plannedParamsOf(
  plan: TrackingPlan | null,
): (platform: string, name: string) => readonly string[] {
  if (plan === null) return () => [];
  return (platform, name) => [
    ...new Set(
      plan.events
        .filter((event) => event.name === name && (event.platform ?? platform) === platform)
        .flatMap((event) => Object.keys(event.params)),
    ),
  ];
}

/**
 * Each journey's readings as the plan's expressions read them: an element counts on the first step
 * of that journey whose visit reached the page it sits on.
 */
export function measuredElements(
  journeys: readonly {
    scenario: string;
    observations: ReadonlyMap<string, ReadonlyMap<string, Observation>>;
  }[],
  visits: readonly VisitRecord[],
): MeasuredElement[] {
  const measured: MeasuredElement[] = [];
  for (const journey of journeys) {
    for (const [page, seen] of journey.observations) {
      const visit = visits.find((v) => v.scenario === journey.scenario && v.page === page);
      if (visit === undefined) continue;
      for (const [element, observation] of seen) {
        if (observation.state !== "found" && observation.state !== "stale") continue;
        measured.push({ scenario: journey.scenario, step: visit.step, element, observation });
      }
    }
  }
  return measured;
}

/** The report-level tracking block: what was recorded and refused, and what the plan cannot reach. */
function trackingBlockOf(
  visits: readonly VisitRecord[],
  tracking: RunTracking | undefined,
  plan: TrackingPlan | null,
  options: RunChecksOptions,
  platform: Platform,
  appLog: AppLogFacts | null,
): ReportTracking {
  const events = visits.flatMap((visit) => visit.tracking);
  return {
    plan: plan === null ? null : (tracking?.planFile ?? null),
    // An app's events are sent by the app itself: Meyar cannot hold them back, so `send` does not apply (spec 008).
    delivery: platform === "web" ? (tracking?.send === true ? "sent" : "blocked") : "app_sent",
    recorded: events.length,
    blocked: events.filter((event) => !event.delivered).length,
    outOfReach:
      plan === null
        ? []
        : reachability(plan, options.pack, walkedOf(options), platform, { walked: true }).flatMap(
            (item) => (item.state === "out_of_reach" ? [{ id: item.id, reason: item.reason }] : []),
          ),
    ...(appLog === null ? {} : { appLog }),
  };
}

/** The facts of an app run's debug log, as they are gathered over the journeys. */
interface MutableAppLogFacts {
  fallbackUsed: boolean;
  refused: AppLogRefusal | null;
  restoreFailed: string[];
}

/** Adds one journey's debug-log facts to the run's: the first refusal, every failed restore, and any fallback. */
function noteAppLog(facts: MutableAppLogFacts, surface: Surface): void {
  if (surface instanceof AndroidSurface) {
    facts.refused ??= surface.appLogRefusalCode;
    facts.restoreFailed.push(...surface.appLogRestoreFailures);
  } else if (surface instanceof IosSurface && surface.logSession !== undefined) {
    facts.fallbackUsed ||= surface.logSession.fallbackUsed;
    if (surface.logSession.state === "unavailable") facts.refused ??= "unavailable";
  }
}

/**
 * Adds the developer's regression note to the result of a rule that carries one. A rule without a note gets a result
 * with no `regression` key at all, so its report.json is the same as before the note existed. The status never changes.
 */
export function withRegression(rule: LoadedRule, result: RuleResult): RuleResult {
  if (rule.regression === null) return result;
  const note = rule.regression;
  return {
    ...result,
    regression: {
      from: note.from,
      bugPresent: note.bugPresent,
      on: note.on,
      doesNotCatch: note.bugPresent && result.status === "pass",
    },
  };
}

/**
 * Takes the plain picture of a page the shopper has just reached and records it, once per page and scenario. A picture
 * that cannot be taken is recorded as missing: the path record never changes a result.
 */
async function recordScreen(
  surface: Surface,
  page: string,
  saver: ScreenshotSaver,
  recorder: PathRecorder,
  dir: string | undefined,
): Promise<void> {
  if (recorder.hasScreen(page)) {
    recorder.screen(page, null, null);
    return;
  }
  let picture: string | null = null;
  let size: { width: number; height: number } | null = null;
  try {
    picture = await surface.screenPicture(saver);
    if (picture !== null && dir !== undefined) {
      size = pictureSize(await fs.promises.readFile(path.join(dir, ...picture.split("/"))));
    }
  } catch {
    // no picture or no size for this screen
  }
  recorder.screen(page, picture, size);
}

/**
 * What an app run with a plan gives its surfaces to read the app's debug log (spec 008, T044): the run's recorder, the
 * plan's names, the run's start and deadline, and the iOS debug-log seams.
 */
interface AppRunLog {
  readonly recorder: SignalRecorder;
  readonly plannedParams: (platform: string, name: string) => readonly string[];
  readonly identifying: readonly string[];
  /** The run's start, in epoch milliseconds: the clock of every visit and event. */
  readonly startMs: number;
  /** The run's deadline: a log session restores its properties no later than this. */
  readonly deadline: number;
  readonly debugLog: IosDebugLogOptions;
}

/** The surface for one journey: a browser session on the web, the emulator on Android, the Simulator on iOS. */
async function openSurfaceFor(
  options: RunChecksOptions,
  preflight: Awaited<ReturnType<typeof preflightAndroid>> | null,
  iosPreflight: IosPreflight | null,
  scope: SiteScope | null,
  storeUrl: URL,
  signals: WebSignals | undefined,
  appLog: AppRunLog | null,
): Promise<OpenedSurface> {
  if (preflight !== null) {
    const surface: AndroidSurface = await openAndroidSurface(preflight, {
      restartLink: options.android?.restartLink ?? null,
      appLog:
        appLog === null
          ? null
          : {
              recorder: appLog.recorder,
              plannedParams: appLog.plannedParams,
              identifying: appLog.identifying,
              startMs: appLog.startMs,
              capMs: Math.max(1, appLog.deadline - Date.now()),
            },
    });
    return {
      surface,
      persona: null,
      blockedNavigations: () => [],
      close: () => surface.close(),
    };
  }
  if (iosPreflight !== null) {
    const surface = await openIosSurface(
      iosPreflight,
      appLog === null
        ? null
        : {
            ...appLog.debugLog,
            signals: new IosSignals(appLog.recorder, appLog.startMs),
            endpoint: APP_LOG_PLATFORM,
            plannedParams: appLog.plannedParams,
            identifying: appLog.identifying,
          },
    );
    return {
      surface,
      persona: null,
      blockedNavigations: () => [],
      close: () => surface.close(),
    };
  }
  if (scope === null) throw new RunError("invalid_options", "The run has no scope");
  if (options.orders !== undefined) {
    return options.orders.open({
      scope,
      startUrl: storeUrl.href,
      version: options.version,
      sandbox: options.sandbox,
      headed: options.headed,
      settleMs: options.settleMs,
      persona: options.persona,
      ...(signals === undefined ? {} : { signals }),
    });
  }
  return openSurface("web", {
    scope,
    startUrl: storeUrl.href,
    version: options.version,
    sandbox: options.sandbox,
    headed: options.headed,
    settleMs: options.settleMs,
    persona: options.persona,
    ...(signals === undefined ? {} : { signals }),
  });
}

/**
 * The named calls whose answer a rule measures against its shape, each shape read from the project
 * folder. A shape no rule reads is not loaded, so a map copied without it still runs.
 */
function namedShapes(map: MeyarMap, projectDir: string, rules: LoadedPack["rules"]): NamedShape[] {
  const measured = new Set(
    rules.filter((rule) => rule.measure.as === "shape_errors").map((rule) => rule.measure.element),
  );
  return Object.entries(map.calls ?? {}).flatMap(([id, call]) =>
    call.shape === undefined || !measured.has(id)
      ? []
      : [
          {
            method: call.method,
            path: call.path,
            shape: loadShape(path.resolve(projectDir, call.shape)),
          },
        ],
  );
}

/** A journey's steps for the tracking judge, each with the step that stopped the journey when it did not end as done. */
export function journeySteps(
  scenario: Scenario,
  records: readonly StepRecord[],
  timedOut: boolean,
): JourneyStepKind[] {
  const walked = new Map(
    records.filter((record) => record.scenario === scenario.id).map((item) => [item.index, item]),
  );
  let stoppedAt: StoppedStep | undefined;
  return scenario.steps.map((step, index): JourneyStepKind => {
    const record = walked.get(index);
    if (
      stoppedAt === undefined &&
      record?.outcome !== "done" &&
      (record !== undefined || timedOut)
    ) {
      stoppedAt = {
        scenario: scenario.id,
        step: index,
        verb: step.verb,
        element: record?.element ?? null,
        reason: record === undefined ? "time_cap" : record.reason,
      };
    }
    return {
      scenario: scenario.id,
      index,
      kind: step.verb,
      page: landingPageOf(step),
      ...(stoppedAt === undefined ? {} : { stoppedAt }),
    };
  });
}

/**
 * Adds what the signals read to the observations the rules are decided from: the run-wide counts
 * under their own key, and each named call on its page. A reading already there is kept.
 */
function addSignalObservations(
  observations: Map<string, Map<string, Observation>>,
  recorder: SignalRecorder,
  pack: LoadedPack,
  map: MeyarMap,
): void {
  const visits = recorder.visits();
  const elements = [...pack.elements].flatMap(([id, definition]) =>
    definition.type === "signal" && definition.signal !== undefined
      ? [{ id, signal: definition.signal }]
      : [],
  );
  const counts = signalObservations(visits, elements);
  if (counts.size > 0) observations.set(SIGNALS_PAGE, counts);
  for (const [page, seen] of callObservations(visits, map.calls ?? {})) {
    const merged = observations.get(page) ?? new Map<string, Observation>();
    for (const [id, observation] of seen) if (!merged.has(id)) merged.set(id, observation);
    observations.set(page, merged);
  }
}
