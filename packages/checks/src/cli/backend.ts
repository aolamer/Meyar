import {
  messageBackendBothDates,
  messageBackendConfirmProduction,
  messageBackendFlagsOnTest,
  messageBackendNotPermitted,
  messageBackendScopeAbove,
  PreflightError,
} from "../android/device.js";
import {
  backendBothDatesError,
  backendConfirmProductionError,
  backendFlagsOnTestError,
  backendMissingError,
  backendNotPermittedError,
  backendScopeAboveError,
  type IosRunError,
} from "../ios/types.js";

/** The two kinds of backend an app run may target, as the config declares one of the two dates. */
export type BackendKind = "test" | "production";

/** The level a production run works at: read_only, or full with the journeys the developer approved. */
export type ProductionScope = "read_only" | "full";

/** The backend a run targets, as the config and the command line decide it together. */
export interface ResolvedBackend {
  readonly url: string;
  readonly kind: BackendKind;
  /** The level of a production run; null for a test backend. */
  readonly scope: ProductionScope | null;
  /** The date on a test backend, "" on a production one. */
  readonly confirmedNotProduction: string;
  /** The date on a production backend, "" on a test one. */
  readonly confirmedProduction: string;
}

/**
 * What a run takes for its backend: the resolved one, or the three fields a config alone gives. An absent
 * `kind` means "test", an absent `confirmedProduction` means "", so the options a test run builds are
 * unchanged; `ResolvedBackend` is always accepted.
 */
export interface RunBackend {
  readonly url: string;
  readonly confirmedNotProduction: string;
  readonly kind?: BackendKind;
  readonly scope?: ProductionScope | null;
  readonly confirmedProduction?: string;
}

/** The production flags of the command line, and whether the command runs a journey. */
export interface BackendFlags {
  /** `--confirm-production`. */
  readonly confirmProduction: boolean;
  /** `--production-scope`. */
  readonly productionScope: ProductionScope | null;
  /** True for `meyar run` and `meyar map-check` (it walks the approved journeys); inspect passes false. */
  readonly forRun: boolean;
}

/** The word a refusal shows for a scope: `read-only` or `full`. */
function scopeWord(scope: ProductionScope): string {
  return scope === "read_only" ? "read-only" : "full";
}

/** A refusal with the shared wording, as the platform's own error of the run that cannot start. */
function refusal(
  platform: "android" | "ios",
  android: () => string,
  ios: () => IosRunError,
): never {
  if (platform === "android") throw new PreflightError("backend_invalid", android());
  throw ios();
}

/**
 * The one backend check of both platforms, before the emulator or the Simulator is touched. A backend with
 * no url, or neither date, stops an iOS run here (its resolver refused it before the amendment); an Android
 * run carries the declaration that is present down to its preflight, which checks the app first and throws
 * the "backend missing" error exactly as it always has. Then, in order: both dates (R1), the production
 * flags on a test backend (R5), no permission (R2), a scope above the permitted level (R4), and the missing
 * per-run consent (R3). R3, R4 and R5 belong to a run and to a map check, which walks the
 * approved journeys with their presses (until 2026-12-10 it skipped them, and on a production app it added a product
 * to the basket: spec 005 ledger R43). Inspect (`forRun` false) needs no flag: it opens a link and presses nothing. The effective scope is `--production-scope`
 * when given, else `apps.production`.
 */
export function resolveBackend(
  platform: "android" | "ios",
  apps: { production: "none" | "read_only" | "full" } | undefined,
  backend:
    | { url?: string; confirmed_not_production?: string; confirmed_production?: string }
    | undefined,
  flags: BackendFlags,
): ResolvedBackend {
  const url = backend?.url ?? "";
  const notProduction = backend?.confirmed_not_production ?? "";
  const production = backend?.confirmed_production ?? "";
  const test = notProduction.trim() !== "";
  const confirmed = production.trim() !== "";
  if (url.trim() === "" || (!test && !confirmed)) {
    if (platform === "ios") throw backendMissingError();
    return {
      url,
      kind: "test",
      scope: null,
      confirmedNotProduction: notProduction,
      confirmedProduction: "",
    };
  }
  if (test && confirmed) {
    refusal(platform, messageBackendBothDates, backendBothDatesError);
  }
  if (!confirmed) {
    if (flags.forRun && (flags.confirmProduction || flags.productionScope !== null)) {
      refusal(platform, messageBackendFlagsOnTest, backendFlagsOnTestError);
    }
    return {
      url,
      kind: "test",
      scope: null,
      confirmedNotProduction: notProduction,
      confirmedProduction: "",
    };
  }
  const permitted = apps?.production ?? "none";
  if (permitted === "none") {
    refusal(platform, messageBackendNotPermitted, backendNotPermittedError);
  }
  const scope: ProductionScope = flags.productionScope ?? permitted;
  if (flags.forRun) {
    if (flags.productionScope === "full" && permitted === "read_only") {
      refusal(platform, messageBackendScopeAbove, backendScopeAboveError);
    }
    if (!flags.confirmProduction) {
      const word = scopeWord(scope);
      refusal(
        platform,
        () => messageBackendConfirmProduction(url, word),
        () => backendConfirmProductionError(url, word),
      );
    }
  }
  return {
    url,
    kind: "production",
    scope,
    confirmedNotProduction: "",
    confirmedProduction: production,
  };
}
