import fs from "node:fs";
import path from "node:path";
import { DEFAULT_CONFIG_FILE, loadConfig, profileOf } from "../config/load.js";
import type { ConfigFile } from "../config/schema.js";
import { bundledPackIds, bundledPacksDir, resolvePackReference } from "../pack/bundled.js";
import { type LoadedPack, loadPack } from "../pack/load.js";
import { AVAILABLE_MODES, normalizeProfile, type Profile } from "../profile.js";
import { RunError } from "../scan/errors.js";
import type { RunArgs } from "./args.js";

export interface ResolvedRun {
  readonly url: string;
  readonly pack: LoadedPack;
  readonly profile: Profile;
  readonly configFile: string | null;
}

function hostOf(address: string): string | null {
  try {
    return new URL(address).host.toLowerCase();
  } catch {
    return null;
  }
}

/** The config the run uses: the one named, or meyar.config.yaml in the current folder if there is one. */
function findConfig(args: RunArgs, cwd: string): { file: string; config: ConfigFile } | null {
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
 * Joins the command line and the config file into what a run needs. A command-line option beats
 * the config, and the config beats the pack's own countries. Nothing here opens a browser.
 */
export function resolveRun(args: RunArgs, cwd: string = process.cwd()): ResolvedRun {
  const found = findConfig(args, cwd);
  const config = found?.config ?? null;

  if (config !== null && !AVAILABLE_MODES.includes(config.mode)) {
    throw new RunError(
      "invalid_options",
      `${config.mode} mode is coming soon. The config records it, and meyar run supports builder and audit.`,
    );
  }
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

  const fromConfig = config === null ? null : profileOf(config);
  const countries = args.countries ?? fromConfig?.countries ?? null;
  let pack: LoadedPack;
  if (args.pack !== null) {
    pack = loadPack(resolvePackReference(args.pack, cwd));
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

  const profile = normalizeProfile({
    countries: countries ?? pack.countries,
    stage: args.stage ?? fromConfig?.stage ?? null,
    flags: [...(fromConfig?.flags ?? []), ...args.flags],
    mode: fromConfig?.mode ?? null,
    businessType: fromConfig?.businessType ?? null,
    customerType: fromConfig?.customerType ?? null,
    languages: fromConfig?.languages ?? [],
    paymentMethods: fromConfig?.paymentMethods ?? [],
    environment: fromConfig?.environment ?? null,
    scope: fromConfig?.scope ?? null,
  });
  return { url, pack, profile, configFile: found?.file ?? null };
}
