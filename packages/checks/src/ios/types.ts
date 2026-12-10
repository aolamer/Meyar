/**
 * The plain data of the iOS run, the operations of the one module that talks to the Simulator (`ios/sim.ts`), the
 * messages of a run that cannot start, and the pure validators that the real sink and the fake both call before any
 * process or request starts (contracts/surface-and-simulator.md section 3, contracts/config-and-cli.md section 4,
 * contracts/helper-protocol.md section 4). Nothing here touches a process, a file or the network.
 */

// ---------------------------------------------------------------------------------------------------------------------
// Plain data

/** One Simulator as `xcrun simctl list devices -j` reports it. `booted` is set for the ones that are running. */
export interface SimDevice {
  readonly udid: string;
  readonly name: string;
  /** The runtime's name, for example `iOS 26.0`. */
  readonly runtime: string;
  readonly booted: boolean;
}

/**
 * The text-size names `xcrun simctl ui <udid> content_size` accepts. The first Simulator recording (fact F14 of the
 * spike) confirms or corrects this list; until it does, a name not in it is reported as `unknown`.
 */
export const CONTENT_SIZES = [
  "extra-small",
  "small",
  "medium",
  "large",
  "extra-large",
  "extra-extra-large",
  "extra-extra-extra-large",
  "accessibility-medium",
  "accessibility-large",
  "accessibility-extra-large",
  "accessibility-extra-extra-large",
  "accessibility-extra-extra-extra-large",
] as const;

export type ContentSize = (typeof CONTENT_SIZES)[number];

/** One element of the app's tree, as `/snapshot` answers it. Frames are in points from the top left of the app. */
export interface HelperElement {
  readonly order: number;
  readonly depth: number;
  readonly parent: number | null;
  readonly children: readonly number[];
  readonly type: string;
  readonly identifier: string;
  readonly label: string;
  /** `null` for a secure field (the helper never sends its value) and for an element with no value. */
  readonly value: string | null;
  readonly placeholder: string | null;
  readonly frame: {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
  };
  readonly enabled: boolean;
  readonly selected: boolean;
  readonly focused: boolean;
  /** Sent by the final helper; absent from the spike's answers, so optional. */
  readonly hittable?: boolean;
  readonly secure: boolean;
}

/** The answer of `GET /snapshot`. `truncated` is set when the helper's depth or size cap was hit. */
export interface HelperSnapshot {
  readonly elements: readonly HelperElement[];
  readonly truncated: boolean;
}

/** The answer of `GET /state`. The spike helper also sends a `springboard` string, which is not part of the type. */
export interface HelperState {
  readonly app: "foreground" | "background" | "notRunning" | "unknown";
  readonly modal: "none" | "alert" | "sheet" | "unknown";
  readonly keyboardUp: boolean;
  readonly screen: { readonly width: number; readonly height: number; readonly scale: number };
}

/** The result of `xcodebuild build-for-testing`: the `.xctestrun` the start uses, and whether it came from the cache. */
export interface HelperBuild {
  readonly cached: boolean;
  readonly xctestrun: string;
}

/** The element a tap names. The helper presses the point only when the element there is this one. */
export interface ExpectedElement {
  readonly type: string;
  readonly identifier: string;
  readonly label: string;
}

// ---------------------------------------------------------------------------------------------------------------------
// The sink's operations

/**
 * The operation names of `Sim`, by name. A test of the allowlist reads this list; the compile-time checks below make a
 * method added to `Sim` without a name here (or a name here that `Sim` lacks) a compile error.
 */
export const IOS_OPERATIONS = [
  "devices",
  "toolsVersion",
  "licenceAccepted",
  "appInfo",
  "contentSize",
  "appearance",
  "languages",
  "openLink",
  "launchApp",
  "stopApp",
  "screenshot",
  "helperBuild",
  "helperStart",
  "helperStop",
  "state",
  "snapshot",
  "tap",
  "typeDigits",
  "clearField",
  "leaveField",
  "swipe",
  "activate",
] as const;

export type IosOperation = (typeof IOS_OPERATIONS)[number];

/**
 * The only way the rest of the code reaches the Simulator and the helper. `ios/sim.ts` implements it with fixed argument
 * lists and no shell; `FakeSim` implements it for tests. Every call has its own timeout.
 */
export interface Sim {
  // Device and environment (read only)
  devices(): Promise<SimDevice[]>;
  toolsVersion(): Promise<{ xcode: string; build: string } | null>;
  licenceAccepted(): Promise<boolean | null>;
  appInfo(
    bundleId: string,
  ): Promise<{ installed: boolean; version: string | null; build: string | null }>;
  contentSize(): Promise<ContentSize | "unknown">;
  appearance(): Promise<"light" | "dark" | "unknown">;
  languages(): Promise<string[] | null>;

  // The app
  openLink(url: string): Promise<"opened" | "failed">;
  launchApp(): Promise<"ok" | "failed">;
  stopApp(): Promise<void>;
  screenshot(): Promise<Uint8Array>;

  // The helper (build, start, stop)
  helperBuild(): Promise<HelperBuild>;
  helperStart(): Promise<void>;
  helperStop(): Promise<void>;

  // Through the helper (the only way to read and press)
  state(): Promise<HelperState>;
  snapshot(): Promise<HelperSnapshot>;
  tap(x: number, y: number, expect: ExpectedElement): Promise<void>;
  typeDigits(text: string): Promise<void>;
  clearField(length: number): Promise<void>;
  /**
   * Takes the focus off a field by tapping the static text the Mac chose, named like any tap (S12). The helper chooses
   * nothing: it presses the point only when the element there is the one named, then waits for the keyboard to go.
   */
  leaveField(x: number, y: number, expect: ExpectedElement): Promise<"left" | "unavailable">;
  swipe(x1: number, y1: number, x2: number, y2: number): Promise<void>;
  activate(): Promise<void>;
}

/**
 * A sink that has no time of its own, as the fake one of the routine suite: the surface's pause between two looks at the
 * screen is over at once. It is not an operation of `Sim` (nothing happens on a device), so it is a separate shape; the
 * real sink does not have it and the surface sleeps on its clock.
 */
export interface PacedSim {
  pause(ms: number): Promise<void>;
}

export function isPaced(sim: Sim): sim is Sim & PacedSim {
  return typeof (sim as Partial<PacedSim>).pause === "function";
}

// Compile-time guard: every method of Sim is named in IOS_OPERATIONS, and every name is a method of Sim. A mismatch
// makes one of these aliases resolve to a type that the `true` below cannot be assigned to.
type MissingFromList = Exclude<keyof Sim, IosOperation>;
type NotAMethod = Exclude<IosOperation, keyof Sim>;
export const SIM_OPERATIONS_COMPLETE: [MissingFromList, NotAMethod] extends [never, never]
  ? true
  : never = true;

// ---------------------------------------------------------------------------------------------------------------------
// Typed errors: a run that cannot start. Each carries a stable code and the fixed wording of config-and-cli.md
// section 4; the tests compare the wording, so it must not change. The placeholders are filled from the arguments.

/** The codes of a run that cannot start. The CLI exits 2 on any of them, before anything changes on the Simulator. */
export type IosRunCode =
  | "not_macos"
  | "app_missing"
  | "backend_missing"
  | "backend_invalid"
  | "xcode_missing"
  | "licence_not_accepted"
  | "no_booted_simulator"
  | "several_booted"
  | "identifier_not_booted"
  | "app_not_installed"
  | "helper_build_failed"
  | "helper_build_cap"
  | "helper_silent"
  | "simctl_slow"
  | "persona_mismatch";

export class IosRunError extends Error {
  readonly code: IosRunCode;
  constructor(code: IosRunCode, message: string) {
    super(message);
    this.name = "IosRunError";
    this.code = code;
  }
}

function fill(template: string, values: Readonly<Record<string, string | number>>): string {
  return template.replace(/<([a-z]+)>/gu, (whole, key: string) =>
    Object.hasOwn(values, key) ? String(values[key]) : whole,
  );
}

const MESSAGES = {
  notMacos: "An iOS run needs a Mac with Xcode. Run it on one, or in a macOS CI job.",
  appMissing:
    "The project does not name the app. Add ios.app (the bundle identifier) to meyar.config.yaml.",
  backendMissing:
    "The test backend is not declared. Add ios.backend.url and ios.backend.confirmed_not_production. Meyar does not observe the app's network traffic, so you are the one who keeps the test build off production.",
  backendBothDates:
    "The backend names both confirmed_not_production and confirmed_production. Name only one: the date you confirmed that it is not production, or the date you confirmed that it is production.",
  backendNotPermitted:
    "The project has not permitted production runs. This backend names confirmed_production, but apps.production is none. Run meyar init, or set apps.production to read_only or full in meyar.config.yaml.",
  backendConfirmProduction:
    "This run is against a PRODUCTION backend (<url>) at the <scope> level. Type --confirm-production to run it. Meyar does not observe or limit the app's network traffic.",
  backendScopeAbove:
    "--production-scope full is above the level this project permits (read_only). The flag can only lower the level.",
  backendFlagsOnTest:
    "--confirm-production and --production-scope belong to a production backend, but this backend is declared with confirmed_not_production. Remove the flags, or declare the backend as production.",
  xcodeMissing:
    "Xcode was not found (xcrun could not run). Install Xcode and select it with xcode-select.",
  licenceNotAccepted:
    "The Xcode licence has not been accepted. Open Xcode once, or run: sudo xcodebuild -license accept",
  noBootedSimulator:
    'No iOS Simulator is booted. Boot one (for example: xcrun simctl boot "iPhone 17") and wait until it has booted.',
  severalBooted: "Several Simulators are booted (<list>). Say which with --udid or ios.udid.",
  identifierNotBooted:
    "The identifier <id> is not a booted iOS Simulator. Only Simulators are used, never a physical iPhone or iPad, because a real phone brings real accounts and wallets within reach.",
  appNotInstalled:
    "The app <app> is not installed on <name>. Install your debug build on it (xcrun simctl install). Meyar never installs or changes the app.",
  helperBuildFailed:
    "The helper could not be built. Meyar builds it from helper-ios/ with Xcode. The build log is at <path>.",
  helperBuildCap:
    "The helper build took longer than 10 minutes and was stopped. Run meyar helper build to see why.",
  helperSilent:
    "The helper did not answer within <n> seconds. Its log is at <path>. Nothing was pressed.",
  simctlSlow:
    "The Simulator tool did not answer within 240 seconds. A freshly started Mac can need several minutes the first time. Run: xcrun simctl list",
  personaMismatch:
    "The persona <id> does not match the Simulator: <condition> asked <asked>, read <read>; ... Meyar never changes the Simulator: set it to match, then run again. Nothing was pressed.",
} as const;

/** The fixed wording of each message with its placeholders as written in the contract, for the tests to compare. */
export const IOS_MESSAGE_TEMPLATES: Readonly<Record<keyof typeof MESSAGES, string>> = MESSAGES;

export function notMacosError(): IosRunError {
  return new IosRunError("not_macos", MESSAGES.notMacos);
}

export function appMissingError(): IosRunError {
  return new IosRunError("app_missing", MESSAGES.appMissing);
}

export function backendMissingError(): IosRunError {
  return new IosRunError("backend_missing", MESSAGES.backendMissing);
}

export function backendBothDatesError(): IosRunError {
  return new IosRunError("backend_invalid", MESSAGES.backendBothDates);
}

export function backendNotPermittedError(): IosRunError {
  return new IosRunError("backend_invalid", MESSAGES.backendNotPermitted);
}

/** `scope` is the effective level of the run, shown as `read-only` or `full`. */
export function backendConfirmProductionError(url: string, scope: string): IosRunError {
  return new IosRunError(
    "backend_invalid",
    fill(MESSAGES.backendConfirmProduction, { url, scope }),
  );
}

export function backendScopeAboveError(): IosRunError {
  return new IosRunError("backend_invalid", MESSAGES.backendScopeAbove);
}

export function backendFlagsOnTestError(): IosRunError {
  return new IosRunError("backend_invalid", MESSAGES.backendFlagsOnTest);
}

export function xcodeMissingError(): IosRunError {
  return new IosRunError("xcode_missing", MESSAGES.xcodeMissing);
}

export function licenceNotAcceptedError(): IosRunError {
  return new IosRunError("licence_not_accepted", MESSAGES.licenceNotAccepted);
}

export function noBootedSimulatorError(): IosRunError {
  return new IosRunError("no_booted_simulator", MESSAGES.noBootedSimulator);
}

/** `booted` lists the booted Simulators as `<name> <identifier>` pairs; the message shows them joined by commas. */
export function severalBootedError(
  booted: readonly { readonly name: string; readonly udid: string }[],
): IosRunError {
  const list = booted.map((device) => `${device.name} ${device.udid}`).join(", ");
  return new IosRunError("several_booted", fill(MESSAGES.severalBooted, { list }));
}

export function identifierNotBootedError(id: string): IosRunError {
  return new IosRunError("identifier_not_booted", fill(MESSAGES.identifierNotBooted, { id }));
}

/** `app` is the configured bundle identifier; `name` is the Simulator's name. */
export function appNotInstalledError(app: string, name: string): IosRunError {
  return new IosRunError("app_not_installed", fill(MESSAGES.appNotInstalled, { app, name }));
}

export function helperBuildFailedError(path: string): IosRunError {
  return new IosRunError("helper_build_failed", fill(MESSAGES.helperBuildFailed, { path }));
}

export function helperBuildCapError(): IosRunError {
  return new IosRunError("helper_build_cap", MESSAGES.helperBuildCap);
}

export function helperSilentError(seconds: number, path: string): IosRunError {
  return new IosRunError("helper_silent", fill(MESSAGES.helperSilent, { n: seconds, path }));
}

export function simctlSlowError(): IosRunError {
  return new IosRunError("simctl_slow", MESSAGES.simctlSlow);
}

export function personaMismatchError(
  id: string,
  condition: string,
  asked: string,
  read: string,
): IosRunError {
  return new IosRunError(
    "persona_mismatch",
    fill(MESSAGES.personaMismatch, { id, condition, asked, read }),
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// Pure validators. The sink refuses a bad argument with these before any process or request starts, and FakeSim calls
// the same functions so a test that passes against the fake would fail against the real sink for the same reason.

const DIGITS = /^[0-9+]{1,20}$/u;

/** Text typed into a field: digits and `+`, 1 to 20 characters. */
export function validateDigits(text: string): boolean {
  return DIGITS.test(text);
}

/** A point in points: finite, from 0 to 20 000. `NaN` and the infinities are refused. */
export function validateCoordinate(value: number): boolean {
  return Number.isFinite(value) && value >= 0 && value <= 20_000;
}

/** A number of characters to clear: an integer from 0 to 200. */
export function validateLength(value: number): boolean {
  return Number.isInteger(value) && value >= 0 && value <= 200;
}

/** A string an element is named by: at most 200 characters, counted as code points. */
const TEXT_LIMIT = 200;

/** Direction and format marks, removed from every string (the same set the Android outline removes). */
const MARKS = /[؜​-‏‪-‮⁦-⁩﻿]/gu;
/** The control characters that separate words become a space; the rest of them are removed. */
const SEPARATORS = /[\t\n\r\v\f]/gu;
const CONTROL = /\p{Cc}/gu;

/**
 * Checks the element a tap names. Returns it cleaned of control characters and direction marks (white space collapsed
 * and trimmed, as the Mac cleans the outline) or `null` when the value is not an object with three strings, or a string
 * is over 200 characters before cleaning.
 */
export function validateExpected(value: unknown): ExpectedElement | null {
  if (typeof value !== "object" || value === null) return null;
  const candidate = value as Partial<Record<keyof ExpectedElement, unknown>>;
  const { type, identifier, label } = candidate;
  if (typeof type !== "string" || typeof identifier !== "string" || typeof label !== "string")
    return null;
  if (![type, identifier, label].every((text) => Array.from(text).length <= TEXT_LIMIT))
    return null;
  return {
    type: clean(type),
    identifier: clean(identifier),
    label: clean(label),
  };
}

function clean(text: string): string {
  return text
    .replace(SEPARATORS, " ")
    .replace(CONTROL, "")
    .replace(MARKS, "")
    .replace(/\s+/gu, " ")
    .trim();
}
