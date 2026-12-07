import fs from "node:fs";
import path from "node:path";
import { DEFAULT_CONFIG_FILE, loadConfig, profileOf } from "../config/load.js";
import type { ConfigFile } from "../config/schema.js";
import { loadMap } from "../map/load.js";
import type { MeyarMap } from "../map/schema.js";
import { bundledPackIds, bundledPacksDir, resolvePackReference } from "../pack/bundled.js";
import { type LoadedPack, loadPack } from "../pack/load.js";
import { withProjectRules } from "../pack/overlay.js";
import { AVAILABLE_MODES, normalizeProfile, type Profile, type Stage } from "../profile.js";
import type { AndroidRunOptions } from "../run/android.js";
import type { Scenario } from "../run/scenario.js";
import { RunError } from "../scan/errors.js";
import type { RunArgs, ScenariosArgs } from "./args.js";

/** What the commands that need a pack and a profile take from the command line. */
export interface ProjectOptions {
  readonly config: string | null;
  readonly pack: string | null;
  readonly countries: readonly string[] | null;
  readonly stage: Stage | null;
  readonly flags: readonly string[];
}

export interface ResolvedProject {
  readonly config: ConfigFile | null;
  readonly configFile: string | null;
  readonly pack: LoadedPack;
  readonly profile: Profile;
}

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
  pack = withProjectRules(pack, found === null ? cwd : path.dirname(found.file));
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
  return { config, configFile: found?.file ?? null, pack, profile };
}

/** The project, and the address a run opens: the command line's, or the config's. */
export function resolveRun(args: RunArgs, cwd: string = process.cwd()): ResolvedRun {
  const project = resolveProject(args, cwd);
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
  return { ...project, url };
}

/** What an Android run takes from the project: the pack, the profile, the config, the map and the run's settings. */
export interface ResolvedAndroidRun extends ResolvedProject {
  readonly map: MeyarMap;
  readonly android: AndroidRunOptions;
}

/**
 * The project of an Android run. It takes no address: the app is `android.app`, the backend is the declared one, and
 * the deep link that restarts the app is the map's `home` slot. Nothing here touches the device.
 */
export function resolveAndroidRun(
  args: ProjectOptions & Pick<RunArgs, "map" | "serial">,
  cwd: string = process.cwd(),
  options: { readonly mapOptional?: boolean } = {},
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
      backend: {
        url: android?.backend?.url ?? "",
        confirmedNotProduction: android?.backend?.confirmed_not_production ?? "",
      },
      signedIn: android?.signed_in === true,
      serial: args.serial ?? android?.serial,
      restartLink: map.android?.slots?.home ?? null,
    },
  };
}

const PLACEHOLDER = /\{([^{}]*)\}/gu;

/**
 * The Android journeys with the `{slot}` placeholders of their `open` steps filled from the map's Android slots. A
 * placeholder the map does not define stops the run before the device is touched.
 */
export function fillAndroidSlots(scenarios: readonly Scenario[], map: MeyarMap): Scenario[] {
  const slots = map.android?.slots ?? {};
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
              `Journey ${scenario.id} needs the slot ${name}, which the android part of the map does not define.`,
          )
          .join("\n"),
      );
    }
    return { ...scenario, steps };
  });
}

export type { ScenariosArgs };
