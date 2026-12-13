import fs from "node:fs";
import path from "node:path";
import { DEFAULT_CONFIG_FILE, loadConfig, profileOf } from "../config/load.js";
import type { ConfigFile, UnconfirmedField } from "../config/schema.js";
import { appMissingError } from "../ios/types.js";
import { loadMap } from "../map/load.js";
import type { MeyarMap } from "../map/schema.js";
import { bundledPackIds, bundledPacksDir, resolvePackReference } from "../pack/bundled.js";
import { type LoadedPack, loadPack } from "../pack/load.js";
import { withProjectRules } from "../pack/overlay.js";
import { AVAILABLE_MODES, normalizeProfile, type Profile, type Stage } from "../profile.js";
import type { AndroidRunOptions } from "../run/android.js";
import type { IosRunOptions } from "../run/ios.js";
import type { Scenario } from "../run/scenario.js";
import { RunError } from "../scan/errors.js";
import type { RunArgs, ScenariosArgs } from "./args.js";
import { type BackendFlags, type ProductionScope, resolveBackend } from "./backend.js";

/** What the commands that need a pack and a profile take from the command line. */
export interface ProjectOptions {
  readonly config: string | null;
  readonly pack: string | null;
  readonly countries: readonly string[] | null;
  readonly stage: Stage | null;
  readonly flags: readonly string[];
  /** `meyar run` only: the tracking plan from --tracking; absent for the other commands. */
  readonly tracking?: string | null;
  /** `meyar run` only: --no-tracking; absent for the other commands. */
  readonly noTracking?: boolean;
}

/** The tracking settings of one run (spec 008), from the config's `tracking:` block and the run's flags. */
export interface TrackingSettings {
  /** Whether the store's tracking requests are let through. Always false on a live stage and in audit mode. */
  readonly send: boolean;
  readonly waitSeconds: number;
  /** The plan file, absolute; null when there is none, or when --no-tracking ignores it. */
  readonly plan: string | null;
  /** True when --no-tracking was given. */
  readonly disabled: boolean;
}

export interface ResolvedProject {
  readonly config: ConfigFile | null;
  readonly configFile: string | null;
  readonly pack: LoadedPack;
  readonly profile: Profile;
  readonly tracking: TrackingSettings;
}

/** Said once on standard error when a run or an explore finds no profile (spec 010, FR-004). */
export const NO_PROFILE_NOTICE =
  "There is no profile here: no meyar.config.yaml in this folder. Run meyar init for a person, or meyar init --questions --json for a coding agent.";

export interface ResolvedRun extends ResolvedProject {
  readonly url: string;
}

function hostOf(address: string): string | null {
  try {
    return new URL(address).host.toLowerCase();
  } catch {
    return null;
  }
}

/** The plan a run checks when the command line names none: the config's, else meyar.tracking.yaml when it exists. */
export const DEFAULT_TRACKING_PLAN = "meyar.tracking.yaml";

/**
 * The tracking settings of a run. A config asks for `send: true` only on a stage that is not live and in builder mode;
 * anything else stops the run here, before a browser or a device is touched. The plan is read from the command line
 * first, then the config (relative to the config's folder, as packs are), then the default file when it exists.
 */
function trackingOf(
  options: ProjectOptions,
  config: ConfigFile | null,
  profile: Profile,
  configDir: string,
  cwd: string,
): TrackingSettings {
  const block = config?.tracking;
  const send = block?.send === true;
  if (send && profile.stage === "live") {
    throw new RunError(
      "invalid_options",
      "Tracking requests are always blocked on a live store. Remove `send: true`, or change the stage.",
    );
  }
  if (send && profile.mode === "audit") {
    throw new RunError(
      "invalid_options",
      "Tracking requests are always blocked in audit mode. Remove `send: true`, or change the mode.",
    );
  }
  const waitSeconds = block?.wait_seconds ?? 5;
  if (options.noTracking === true) {
    return { send, waitSeconds, plan: null, disabled: true };
  }
  if (options.tracking !== null && options.tracking !== undefined) {
    return { send, waitSeconds, plan: path.resolve(cwd, options.tracking), disabled: false };
  }
  if (block?.plan !== undefined) {
    return { send, waitSeconds, plan: path.resolve(configDir, block.plan), disabled: false };
  }
  const fallback = path.resolve(configDir, DEFAULT_TRACKING_PLAN);
  return {
    send,
    waitSeconds,
    plan: fs.existsSync(fallback) ? fallback : null,
    disabled: false,
  };
}

/** The config the run uses: the one named, or meyar.config.yaml in the current folder if there is one. */
function findConfig(
  args: ProjectOptions,
  cwd: string,
): { file: string; config: ConfigFile } | null {
  if (args.config !== null) {
    const file = path.resolve(cwd, args.config);
    return { file, config: loadConfig(file) };
  }
  const file = path.resolve(cwd, DEFAULT_CONFIG_FILE);
  return fs.existsSync(file) ? { file, config: loadConfig(file) } : null;
}

function chooseBundledPack(countries: readonly string[]): LoadedPack {
  const dir = bundledPacksDir();
  const matches = bundledPackIds()
    .map((id) => loadPack(path.join(dir ?? "", id)))
    .filter((pack) => pack.countries.some((country) => countries.includes(country)));
  if (matches.length === 1 && matches[0] !== undefined) return matches[0];
  const known = bundledPackIds();
  throw new RunError(
    "invalid_options",
    matches.length === 0
      ? `No bundled rule pack covers ${countries.join(", ")}. Give --pack <folder or id>${known.length > 0 ? ` (bundled: ${known.join(", ")})` : ""}.`
      : `More than one bundled pack covers ${countries.join(", ")}: choose with --pack <id>.`,
  );
}

/**
 * Joins the command line and the config file into the pack and the profile a command needs. A
 * command-line option beats the config, and the config beats the pack's own countries. Nothing
 * here opens a browser.
 */
export function resolveProject(
  options: ProjectOptions,
  cwd: string = process.cwd(),
): ResolvedProject {
  const found = findConfig(options, cwd);
  const config = found?.config ?? null;
  if (config !== null && !AVAILABLE_MODES.includes(config.mode)) {
    throw new RunError(
      "invalid_options",
      `${config.mode} mode is coming soon. The config records it, and meyar supports builder and audit.`,
    );
  }
  const fromConfig = config === null ? null : profileOf(config);
  const countries = options.countries ?? fromConfig?.countries ?? null;
  let pack: LoadedPack;
  if (options.pack !== null) {
    pack = loadPack(resolvePackReference(options.pack, cwd));
  } else if (config?.packs !== undefined && config.packs.length > 0) {
    if (config.packs.length > 1) {
      throw new RunError(
        "invalid_options",
        "One rule pack per run for now: list one pack in the config.",
      );
    }
    pack = loadPack(
      resolvePackReference(config.packs[0] as string, path.dirname(found?.file ?? cwd)),
    );
  } else if (countries !== null) {
    pack = chooseBundledPack(countries);
  } else {
    throw new RunError(
      "invalid_options",
      "Give --pack <folder or id>, or --country, or run meyar init to write a config.",
    );
  }
  // The project's own rules sit beside its config file, or in the folder the command runs in.
  const projectDir = found === null ? cwd : path.dirname(found.file);
  pack = withProjectRules(pack, projectDir);
  const profile = normalizeProfile({
    countries: countries ?? pack.countries,
    stage: options.stage ?? fromConfig?.stage ?? null,
    flags: [...(fromConfig?.flags ?? []), ...options.flags],
    mode: fromConfig?.mode ?? null,
    businessType: fromConfig?.businessType ?? null,
    customerType: fromConfig?.customerType ?? null,
    languages: fromConfig?.languages ?? [],
    paymentMethods: fromConfig?.paymentMethods ?? [],
    environment: fromConfig?.environment ?? null,
    scope: fromConfig?.scope ?? null,
  });
  const tracking = trackingOf(options, config, profile, projectDir, cwd);
  return { config, configFile: found?.file ?? null, pack, profile, tracking };
}

/** The project, and the address a run opens: the command line's, or the config's. */
export function resolveRun(
  args: ProjectOptions & Pick<RunArgs, "url">,
  cwd: string = process.cwd(),
): ResolvedRun {
  const project = resolveProject(args, cwd);
  return { ...project, url: addressOf(args, project) };
}

/**
 * The profile's unconfirmed facts for one run: absent with no profile file, null when the profile does not record them.
 * A fact the command line answers for this run is not unconfirmed in it (FR-005).
 */
export function unconfirmedForRun(
  args: Pick<RunArgs, "url" | "countries" | "stage" | "flags">,
  config: ConfigFile | null,
): { readonly unconfirmed?: readonly UnconfirmedField[] | null } {
  if (config === null) return {};
  if (config.unconfirmed === undefined) return { unconfirmed: null };
  const answered = new Set<UnconfirmedField>();
  if (args.url !== null) answered.add("url");
  if (args.countries !== null) answered.add("countries");
  if (args.stage !== null) answered.add("stage");
  if (args.flags.includes("vat_registered")) answered.add("vat_registered");
  return { unconfirmed: config.unconfirmed.filter((fact) => !answered.has(fact)) };
}

/**
 * The address a web run opens: the command line's, or the config's. Checked only once a run has a choice, so a run that
 * stops before a page (no choice, --list) needs none (spec 010, contracts/cli.md).
 */
export function addressOf(
  args: Pick<RunArgs, "url">,
  project: Pick<ResolvedProject, "config">,
): string {
  const { config } = project;
  const url = args.url ?? config?.target?.url ?? null;
  if (url === null) {
    throw new RunError(
      "invalid_options",
      "Give the store address, or set target.url in the config.",
    );
  }
  // The permission an audit config records is for one store, and a command-line address must be it.
  if (config?.mode === "audit" && config.target?.environment !== "local") {
    const allowed = config.target?.url === undefined ? null : hostOf(config.target.url);
    if (allowed === null || hostOf(url) !== allowed) {
      throw new RunError(
        "invalid_options",
        "The permission in the config is for the store at target.url. Run meyar init again to test another store.",
      );
    }
  }
  return url;
}

/** What an Android run takes from the project: the pack, the profile, the config, the map and the run's settings. */
export interface ResolvedAndroidRun extends ResolvedProject {
  readonly map: MeyarMap;
  readonly android: AndroidRunOptions;
}

/** What the flags of the command line and the kind of command say to the backend resolver. */
function backendFlags(
  args: { readonly confirmProduction?: boolean; readonly productionScope?: ProductionScope | null },
  forRun: boolean,
): BackendFlags {
  return {
    confirmProduction: args.confirmProduction === true,
    productionScope: args.productionScope ?? null,
    forRun,
  };
}

/**
 * The project of an Android run. It takes no address: the app is `android.app`, the backend is the declared one, and
 * the deep link that restarts the app is the map's `home` slot. Nothing here touches the device. `forRun` is true
 * for `meyar run` and `meyar map-check`, which walk the approved journeys: inspect needs no production flag, because it
 * presses nothing.
 */
export function resolveAndroidRun(
  args: ProjectOptions & Pick<RunArgs, "map" | "serial" | "confirmProduction" | "productionScope">,
  cwd: string = process.cwd(),
  options: { readonly mapOptional?: boolean; readonly forRun?: boolean } = {},
): ResolvedAndroidRun {
  const project = resolveProject(args, cwd);
  const mapFile = path.resolve(cwd, args.map);
  // `inspect` is how a map starts: with no map file yet, it reads the screen and defines no slot.
  const map =
    options.mapOptional === true && !fs.existsSync(mapFile)
      ? ({ version: 1, elements: {}, android: { elements: {} } } satisfies MeyarMap)
      : loadMap(mapFile);
  const android = project.config?.android;
  return {
    ...project,
    map,
    android: {
      app: android?.app ?? "",
      backend: resolveBackend(
        "android",
        project.config?.apps,
        android?.backend,
        backendFlags(args, options.forRun === true),
      ),
      signedIn: android?.signed_in === true,
      serial: args.serial ?? android?.serial,
      restartLink: map.android?.slots?.home ?? null,
    },
  };
}

/** What an iOS run takes from the project: the pack, the profile, the config, the map and the iOS settings of the run. */
export interface ResolvedIosRun extends ResolvedProject {
  readonly map: MeyarMap;
  readonly ios: IosRunOptions;
}

/**
 * The project of an iOS run. It takes no address: the app is `ios.app`, the backend is the declared one, and the link
 * that restarts the app is the map's `home` slot. The app and the backend are checked here, before the Simulator is
 * touched; the Simulator checks are the preflight's (run/ios.ts). `--udid` wins over `ios.udid`.
 * `mapOptional` is for inspect: with no map file yet it reads the screen and defines no slot. `forRun` is true only
 * for `meyar run`: inspect and map-check need no production flag.
 */
export function resolveIosRun(
  args: ProjectOptions & {
    readonly map: string;
    readonly udid?: string | null;
    readonly confirmProduction?: boolean;
    readonly productionScope?: ProductionScope | null;
  },
  cwd: string = process.cwd(),
  options: { readonly mapOptional?: boolean; readonly forRun?: boolean } = {},
): ResolvedIosRun {
  const project = resolveProject(args, cwd);
  const mapFile = path.resolve(cwd, args.map);
  const map =
    options.mapOptional === true && !fs.existsSync(mapFile)
      ? ({ version: 1, elements: {}, ios: { elements: {} } } satisfies MeyarMap)
      : loadMap(mapFile);
  const ios = project.config?.ios;
  const app = ios?.app ?? "";
  if (app.trim() === "") throw appMissingError();
  const backend = resolveBackend(
    "ios",
    project.config?.apps,
    ios?.backend,
    backendFlags(args, options.forRun === true),
  );
  const udid = args.udid ?? ios?.udid;
  return {
    ...project,
    map,
    ios: {
      app,
      backend,
      signedIn: ios?.signed_in === true,
      ...(udid === undefined ? {} : { udid }),
      urlSchemes: ios?.url_schemes ?? [],
      slots: map.ios?.slots ?? {},
    },
  };
}

const PLACEHOLDER = /\{([^{}]*)\}/gu;

/**
 * The journeys with the `{slot}` placeholders of their `open` steps filled from the map's slots of one app platform. A
 * placeholder the map does not define stops the run before the device is touched.
 */
function fillSlots(
  scenarios: readonly Scenario[],
  slots: Readonly<Record<string, string>>,
  platform: "android" | "ios",
): Scenario[] {
  return scenarios.map((scenario) => {
    const missing: string[] = [];
    const steps = scenario.steps.map((step) => {
      if (step.verb !== "open" || step.target === null || !step.target.includes("{")) return step;
      const target = step.target.replace(PLACEHOLDER, (_all, name: string) => {
        const value = slots[name];
        if (value === undefined) {
          missing.push(name);
          return "";
        }
        return value;
      });
      return { ...step, target };
    });
    if (missing.length > 0) {
      throw new RunError(
        "invalid_options",
        missing
          .map(
            (name) =>
              `Journey ${scenario.id} needs the slot ${name}, which the ${platform} part of the map does not define.`,
          )
          .join("\n"),
      );
    }
    return { ...scenario, steps };
  });
}

/** The Android journeys with their slots filled from the map's `android` part. */
export function fillAndroidSlots(scenarios: readonly Scenario[], map: MeyarMap): Scenario[] {
  return fillSlots(scenarios, map.android?.slots ?? {}, "android");
}

/** The iOS journeys with their slots filled from the map's `ios` part. */
export function fillIosSlots(scenarios: readonly Scenario[], map: MeyarMap): Scenario[] {
  return fillSlots(scenarios, map.ios?.slots ?? {}, "ios");
}

export type { ScenariosArgs };
