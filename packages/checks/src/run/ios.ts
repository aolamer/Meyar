import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { PersonaRecord, WebPersona } from "../browser/persona.js";
import type { RunBackend } from "../cli/backend.js";
import {
  type IosEnvironment,
  type PreflightSim,
  preflight,
  selectSimulator,
} from "../ios/device.js";
import { verifyIosPersonaWith } from "../ios/persona.js";
import { validateLink } from "../ios/scheme.js";
import { IosLogSession, type IosSignals, IosSurface } from "../ios/session.js";
import {
  createDebugLogSink,
  createSim,
  DEBUG_LAUNCH_ARGUMENTS,
  type LogStarter,
  type Runner,
} from "../ios/sim.js";
import { notMacosError, type Sim, type SimDevice } from "../ios/types.js";
import type { MapElement, MeyarMap } from "../map/schema.js";
import { RunError } from "../scan/errors.js";
import type { IosApp, IosBackend, IosEnvironmentReport } from "./types.js";
import { appBackendRecord } from "./types.js";

/** Stops the helper when the run is interrupted; `run.ts` reaches it here, as it reaches the rest of `src/ios/`. */
/** The explorer's wait for the app in front after a launch (`explore/app.ts`); it reaches it here, as it reaches the rest of `src/ios/`. */
export { untilInFront } from "../ios/guard.js";
export { stopOnInterrupt } from "../ios/interrupt.js";
/** The deep-link check `--open` uses; the explorer (`explore/app.ts`) reaches it here, as it reaches the rest of `src/ios/`. */
export { validateLink } from "../ios/scheme.js";
/** The default time cap of an iOS run: a Simulator's answer takes seconds, as an Android dump does (`spike.md`). */
/** The iOS session types `run.ts` reads (the log session and the signals); `run.ts` reaches them only through here. */
export { IosLogSession, IosSignals, IosSurface } from "../ios/session.js";

export const DEFAULT_IOS_MAX_MINUTES = 15;

/** The helper's name, as the report states it. */
const HELPER_NAME = "MeyarHelper";

/** The nil identifier of the listing. It is never a Simulator: only `devices`, `toolsVersion` and `licenceAccepted` are used on it. */
const NIL_UDID = "00000000-0000-0000-0000-000000000000";

/** Builds the sink for one Simulator. `undefined` is only good for the listing. A test hands in the fake. */
export type IosSimFactory = (udid: string | undefined) => Sim;

/** What an iOS run needs beyond a web run: the app, the resolved backend, which Simulator and the test seams. */
export interface IosRunOptions {
  /** The bundle identifier of the app. */
  readonly app: string;
  /** The backend the config and the command line name, as `resolveBackend` resolved it. */
  readonly backend: RunBackend;
  /** The developer says the Simulator was prepared with a signed-in test account. */
  readonly signedIn?: boolean;
  /** `--udid`, or `ios.udid` when the flag is absent. */
  readonly udid?: string;
  /** The schemes the app registers; a slot may open links only on these. */
  readonly urlSchemes: readonly string[];
  /** The map's `ios` slots: each is a link, checked before the Simulator is touched. */
  readonly slots?: Readonly<Record<string, string>>;
  /** Builds the sink. The default is the real one over `xcrun` and the helper. */
  readonly connect?: IosSimFactory;
  /** The platform the run reads; `process.platform` when absent. */
  readonly platform?: string;
  /** The `.xcodeproj` of the helper and the helper's version. */
  readonly helperProject?: string;
  readonly helperVersion?: string;
  /**
   * Present on a run with a tracking plan (spec 008): the launch carries the debug arguments and the app's log is read.
   * `run` and `startLog` are the seams of the debug-log sink; the real programs when absent.
   */
  readonly debugLog?: IosDebugLogOptions;
}

/** The seams of a run's debug log: the programs the sink starts (tests pass stand-ins). */
export interface IosDebugLogOptions {
  readonly run?: Runner;
  readonly startLog?: LogStarter;
  /** How long the first analytics record is waited for before the fallback; the session's default when absent. */
  readonly firstRecordWaitMs?: number;
}

/** What an iOS run's log session is built from, beyond the Simulator: the run's signals and the plan's names. */
export interface IosAppLogSetup extends IosDebugLogOptions {
  readonly signals: IosSignals;
  /** The endpoint the app's events are reported under. */
  readonly endpoint: string;
  readonly plannedParams: (platform: string, name: string) => readonly string[];
  /** The pack's identifying names; the built-in ones are always added (identifying.ts). */
  readonly identifying: readonly string[];
}

/** What the preflight found: the run's sink, the Simulator and what the report states about them. */
export interface IosPreflight {
  readonly sim: Sim;
  readonly device: SimDevice;
  readonly app: IosApp;
  readonly environment: IosEnvironmentReport;
  readonly backend: IosBackend;
}

/** The helper's version: part of the cache key, so a new helper is built again and never reused from an old one. */
/**
 * What one step may take on the iOS Simulator before it is given up as failed. The Android limit (30 s) was inherited at
 * first; on a GitHub runner a step that opens a link started the app and waited for the system, and took 5 to 12 s,
 * more than once 30 s. A step that is stuck is still given up, at a minute.
 */
export const IOS_STEP_LIMIT_MS = 60_000;

export const HELPER_VERSION = "0.1.5";

/** The folder of the helper's sources, shipped beside the package; `project.yml` is what marks it. */
const HELPER_FOLDER = "helper-ios";

/**
 * The first folder, from this file's own folder upwards, that holds the helper's sources. From source that is the
 * repository's `helper-ios/`; from `dist` it is the package's. Throws when no folder above holds them.
 */
function shippedHelperFolder(): string {
  let dir = path.dirname(fileURLToPath(import.meta.url));
  for (;;) {
    const candidate = path.join(dir, HELPER_FOLDER);
    if (fs.existsSync(path.join(candidate, "project.yml"))) return candidate;
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  throw new RunError(
    "prerequisite_missing",
    "The helper's sources (helper-ios/) are not in this Meyar installation. Reinstall Meyar: a run cannot build the helper without them.",
  );
}

/** Where the shipped helper's project is, and its version. Throws when the sources are missing. */
export function defaultHelperLocation(): {
  readonly helperProject: string;
  readonly helperVersion: string;
} {
  const folder = shippedHelperFolder();
  return {
    helperProject: path.join(folder, "MeyarHelper.xcodeproj"),
    helperVersion: HELPER_VERSION,
  };
}

function helperLocationOf(options: IosRunOptions): {
  readonly helperProject: string;
  readonly helperVersion: string;
} {
  if (options.helperProject !== undefined && options.helperVersion !== undefined) {
    return {
      helperProject: options.helperProject,
      helperVersion: options.helperVersion,
    };
  }
  return defaultHelperLocation();
}

/** The default factory: the real sink for a Simulator, or the nil identifier for the listing. */
function defaultConnect(options: IosRunOptions): IosSimFactory {
  return (udid) => {
    const location = helperLocationOf(options);
    return createSim({
      udid: udid ?? NIL_UDID,
      app: options.app,
      urlSchemes: options.urlSchemes,
      helperProject: location.helperProject,
      helperVersion: location.helperVersion,
      // A run with a plan launches the app with the debug arguments (research 12); any other run passes none.
      ...(options.debugLog === undefined ? {} : { debugArguments: DEBUG_LAUNCH_ARGUMENTS }),
    });
  };
}

/**
 * Refuses a slot whose link is not one the app declares, before the Simulator is touched. A link that Meyar will not
 * open (`https`, `tel`, a settings page) or one whose scheme the app does not register fails the same way.
 */
export function checkSlotSchemes(
  slots: Readonly<Record<string, string>>,
  urlSchemes: readonly string[],
): void {
  for (const [name, link] of Object.entries(slots)) {
    const check = validateLink(link, urlSchemes);
    if (check.ok) continue;
    // A link with no `//` (`tel:`, `mailto:`, `prefs:`) has no scheme in the validator's terms, but the message must still
    // name the scheme the link uses, so the developer can see what was refused.
    const named = check.scheme ?? /^([a-zA-Z][a-zA-Z0-9+.-]*):/u.exec(link)?.[1]?.toLowerCase();
    throw new RunError(
      "invalid_options",
      `The slot ${name} in the ios part of the map uses the scheme ${named ?? "(none)"}, which Meyar will not open. Use a scheme your app registers and list it in ios.url_schemes.`,
    );
  }
}

/** The environment of the Simulator in the numbers the report states; the screen is read once the helper runs. */
export function reportIosEnvironment(
  env: IosEnvironment,
  helperVersion: string,
): IosEnvironmentReport {
  return {
    udid: env.udid,
    device: env.device,
    iosVersion: env.iosVersion,
    xcode: env.xcode.xcode,
    screen: "unknown",
    language: env.language,
    textSize: env.textSize,
    appearance: env.appearance,
    helper: { name: HELPER_NAME, version: helperVersion },
    appLanguageRead: false,
  };
}

/**
 * Everything that has to be true before the helper starts: the slots' schemes are declared, the host, the config, Xcode,
 * the licence, exactly one booted Simulator, and the app on it. Only reads happen here. The listing goes through the
 * nil identifier; the reads of the chosen Simulator go through the one sink that is then the run's.
 */
export async function preflightIos(options: IosRunOptions): Promise<IosPreflight> {
  // The first check of an iOS run is the host (contracts/config-and-cli.md section 4): nothing else is read before it.
  if ((options.platform ?? process.platform) !== "darwin") throw notMacosError();
  checkSlotSchemes(options.slots ?? {}, options.urlSchemes);
  const helperVersion = options.helperVersion ?? defaultHelperLocation().helperVersion;
  const connect = options.connect ?? defaultConnect(options);
  const listing = connect(undefined);
  let listed: SimDevice[] = [];
  let chosen: Sim | null = null;
  /** The sink of the chosen Simulator, made once; `selectSimulator` picks the same device `preflight` picks. */
  const target = (): Sim => {
    if (chosen === null) chosen = connect(selectSimulator(listed, options.udid).udid);
    return chosen;
  };
  const sim: PreflightSim = {
    toolsVersion: () => listing.toolsVersion(),
    licenceAccepted: () => listing.licenceAccepted(),
    devices: async () => {
      listed = await listing.devices();
      return listed;
    },
    appInfo: (bundleId) => target().appInfo(bundleId),
    contentSize: () => target().contentSize(),
    appearance: () => target().appearance(),
    languages: () => target().languages(),
  };
  const result = await preflight(sim, options.platform ?? process.platform, {
    app: options.app,
    backend: {
      url: options.backend.url,
      // The config states a date; `preflight` takes each declaration as a yes or no, and the dates are in the report.
      confirmed_not_production: options.backend.confirmedNotProduction.trim() !== "",
      confirmed_production: (options.backend.confirmedProduction ?? "").trim() !== "",
    },
    udid: options.udid,
  });
  const env = result.environment;
  return {
    sim: target(),
    device: result.device,
    app: { id: options.app, versionName: env.appVersionName, build: env.build },
    environment: reportIosEnvironment(env, helperVersion),
    backend: appBackendRecord(options.backend, options.signedIn === true),
  };
}

/**
 * The explorer's surface for its first pass (spec 007): it reads the screen it is on and never scrolls, and it is not
 * begun here, because the exploration begins it before it launches the app.
 */
export function iosLookSurface(preflightResult: IosPreflight): IosSurface {
  return new IosSurface({ sim: preflightResult.sim, app: preflightResult.app.id, scrollLimit: 0 });
}

/**
 * A surface for one journey: the app is stopped first, so the journey starts from a cold app; the helper is already up.
 * With `appLog` (a run with a plan) the surface gets its own log session over the run's signals; `begin` starts it.
 */
export async function openIosSurface(
  preflightResult: IosPreflight,
  appLog?: IosAppLogSetup | null,
): Promise<IosSurface> {
  await preflightResult.sim.stopApp();
  const logSession =
    appLog === undefined || appLog === null
      ? undefined
      : new IosLogSession({
          sink: createDebugLogSink({
            udid: preflightResult.device.udid,
            app: preflightResult.app.id,
            ...(appLog.run === undefined ? {} : { run: appLog.run }),
            ...(appLog.startLog === undefined ? {} : { startLog: appLog.startLog }),
          }),
          sim: preflightResult.sim,
          signals: appLog.signals,
          endpoint: appLog.endpoint,
          plannedParams: appLog.plannedParams,
          identifying: appLog.identifying,
          ...(appLog.firstRecordWaitMs === undefined
            ? {}
            : { firstRecordWaitMs: appLog.firstRecordWaitMs }),
        });
  const surface = new IosSurface({
    sim: preflightResult.sim,
    app: preflightResult.app.id,
    ...(logSession === undefined ? {} : { logSession }),
  });
  await surface.begin();
  return surface;
}

/**
 * The map the shared run reads for an iOS run: the iOS entries, shaped as the web's (`screen` becomes `page`; a field's
 * `error` find becomes an entry of its own with the same page). The web part of the map is not read.
 */
export function iosMapView(map: MeyarMap): MeyarMap {
  const elements: Record<string, MapElement> = {};
  for (const [id, entry] of Object.entries(map.ios?.elements ?? {})) {
    if ("state" in entry) {
      elements[id] = { page: entry.screen, state: "absent", confirmed: entry.confirmed };
      continue;
    }
    const shaped = {
      page: entry.screen,
      find: entry.find,
      ...(entry.error === undefined ? {} : { error: { page: entry.screen, find: entry.error } }),
    };
    elements[id] = shaped as unknown as MapElement;
  }
  return { ...map, elements };
}

/**
 * The persona hook of an iOS run. The Simulator is read, never changed: the persona is compared with its readings and a
 * difference stops the run before any surface is opened (ios/persona.ts).
 */
export function verifyIosPersona(persona: WebPersona, env: IosEnvironmentReport): PersonaRecord {
  return verifyIosPersonaWith(persona, persona.screenName ?? null, env);
}
