import fs from "node:fs";
import { FileError, parseStructured, validateFile } from "../files.js";
import {
  AVAILABLE_MODES,
  type Environment,
  normalizeProfile,
  type Profile,
  type Stage,
} from "../profile.js";
import {
  type AndroidConfig,
  type ConfigFile,
  ConfigFileSchema,
  type IosConfig,
  type UnconfirmedField,
} from "./schema.js";

export const DEFAULT_CONFIG_FILE = "meyar.config.yaml";

/** The facts the config lists as unconfirmed, or an empty list when it lists none. */
export function unconfirmedOf(config: ConfigFile): readonly UnconfirmedField[] {
  return config.unconfirmed ?? [];
}

/** The `android` block, or null when the config has none. A web run never reads it. */
export function androidOf(config: ConfigFile): AndroidConfig | null {
  return config.android ?? null;
}

/** The `ios` block, or null when the config has none. A web or Android run never reads it. */
export function iosOf(config: ConfigFile): IosConfig | null {
  return config.ios ?? null;
}

/** Reads `meyar.config.yaml`. A file that cannot be read or does not fit stops the run. */
export function loadConfig(file: string): ConfigFile {
  let text: string;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch {
    throw new FileError({ file, line: 0, message: "The config file cannot be read" });
  }
  const parsed = parseStructured(file, text);
  const config = validateFile(file, parsed, ConfigFileSchema);
  if (config.mode === "audit" && !isLocal(config)) {
    if (config.target?.url === undefined) {
      throw new FileError({
        file,
        line: parsed.lineOf(["mode"]),
        message: "audit mode needs target.url: the permission is for one store",
      });
    }
    if (config.permission === undefined) {
      throw new FileError({
        file,
        line: parsed.lineOf(["mode"]),
        message:
          "audit mode on a store that is not local needs a permission.confirmed date: run meyar init, which asks you to confirm that you own the store or may test it",
      });
    }
  }
  return config;
}

function isLocal(config: ConfigFile): boolean {
  return config.target?.environment === "local";
}

/** The profile a config states, before command-line options change it. */
export function profileOf(config: ConfigFile): Profile {
  return normalizeProfile({
    countries: config.countries,
    stage: config.stage ?? null,
    flags: config.flags ?? [],
    mode: config.mode,
    businessType: config.project?.business_type ?? null,
    customerType: config.project?.customer_type ?? null,
    languages: config.languages ?? [],
    paymentMethods: config.payment_methods ?? [],
    environment: config.target?.environment ?? null,
    scope: config.scope === undefined || config.scope === "all" ? null : config.scope,
  });
}

export function isModeAvailable(config: ConfigFile): boolean {
  return AVAILABLE_MODES.includes(config.mode);
}

export type { AndroidConfig, ConfigFile, Environment, IosConfig, Stage };
