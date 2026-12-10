import { describe, expect, it } from "vitest";
import { PreflightError } from "../src/android/device.js";
import {
  type BackendFlags,
  type ProductionScope,
  type ResolvedBackend,
  resolveBackend,
} from "../src/cli/backend.js";
import { backendMissingError, IosRunError } from "../src/ios/types.js";
import { appBackendRecord } from "../src/run/types.js";

/**
 * An independent oracle for the backend resolver (specs/006-production-app-runs,
 * contracts/production-runs.md section 2), written from the contract's order of checks — missing,
 * R1, R5, R2, R4, R3 — and not by calling the code to learn an answer. Every row of the grid over
 * platform x `apps` x the backend's dates x `forRun` x the two flags gets the outcome the contract
 * gives it, and the resolver must agree on all 320 of them. Section 8 binds this file: a test
 * backend's behaviour is unchanged, so its run record keeps exactly the three keys it always had.
 */

const URL_TEXT = "https://api.example.com";
const TEST_DATE = "2026-12-06";
const PRODUCTION_DATE = "2026-12-08";

const R1_TEXT =
  "The backend names both confirmed_not_production and confirmed_production. Name only one: the date you confirmed that it is not production, or the date you confirmed that it is production.";
const R2_TEXT =
  "The project has not permitted production runs. This backend names confirmed_production, but apps.production is none. Run meyar init, or set apps.production to read_only or full in meyar.config.yaml.";
const R3_TEXT = (url: string, scope: string): string =>
  `This run is against a PRODUCTION backend (${url}) at the ${scope} level. Type --confirm-production to run it. Meyar does not observe or limit the app's network traffic.`;
const R4_TEXT =
  "--production-scope full is above the level this project permits (read_only). The flag can only lower the level.";
const R5_TEXT =
  "--confirm-production and --production-scope belong to a production backend, but this backend is declared with confirmed_not_production. Remove the flags, or declare the backend as production.";

type AppsWord = "absent" | "none" | "read_only" | "full";
type Dates = "neither" | "test" | "production" | "both";

/** The two flags of the command line. `both` is `--confirm-production --production-scope read_only`, the consent that lowers a full project. */
interface FlagRow {
  readonly name: string;
  readonly confirmProduction: boolean;
  readonly productionScope: ProductionScope | null;
}

const FLAGS: readonly FlagRow[] = [
  { name: "no flags", confirmProduction: false, productionScope: null },
  { name: "--confirm-production", confirmProduction: true, productionScope: null },
  { name: "--production-scope read_only", confirmProduction: false, productionScope: "read_only" },
  { name: "--production-scope full", confirmProduction: false, productionScope: "full" },
  { name: "both flags", confirmProduction: true, productionScope: "read_only" },
];

interface Row {
  readonly platform: "android" | "ios";
  readonly apps: AppsWord;
  readonly dates: Dates;
  readonly forRun: boolean;
  readonly flags: FlagRow;
}

const ROWS: readonly Row[] = (["android", "ios"] as const).flatMap((platform) =>
  (["absent", "none", "read_only", "full"] as const).flatMap((apps) =>
    (["neither", "test", "production", "both"] as const).flatMap((dates) =>
      [true, false].flatMap((forRun) =>
        FLAGS.map((flags) => ({ platform, apps, dates, forRun, flags })),
      ),
    ),
  ),
);

/** The `apps` block the row's config holds. */
function appsOf(row: Row): { production: "none" | "read_only" | "full" } | undefined {
  return row.apps === "absent" ? undefined : { production: row.apps };
}

/** The backend block the row's config holds: `neither` names a url and no date of either kind. */
function backendOf(row: Row): {
  url: string;
  confirmed_not_production?: string;
  confirmed_production?: string;
} {
  const backend: { url: string; confirmed_not_production?: string; confirmed_production?: string } =
    { url: URL_TEXT };
  if (row.dates === "test" || row.dates === "both") {
    backend.confirmed_not_production = TEST_DATE;
  }
  if (row.dates === "production" || row.dates === "both") {
    backend.confirmed_production = PRODUCTION_DATE;
  }
  return backend;
}

function flagsOf(row: Row): BackendFlags {
  return {
    confirmProduction: row.flags.confirmProduction,
    productionScope: row.flags.productionScope,
    forRun: row.forRun,
  };
}

function rowName(row: Row): string {
  return `${row.platform} · apps ${row.apps} · dates ${row.dates} · ${row.forRun ? "meyar run" : "a tool"} · ${row.flags.name}`;
}

/**
 * The outcome the contract gives the row. The word of a scope in a refusal is the effective scope,
 * `read-only` or `full`. A backend with no url or neither date is the missing case: the contract
 * moves the iOS resolver's missing check into `resolveBackend` (section 3) and leaves the Android
 * one with its preflight (sections 2 and 4), so an Android row resolves and its preflight refuses.
 */
function expected(
  row: Row,
):
  | { readonly verdict: "missing" }
  | { readonly verdict: "refusal"; readonly text: string }
  | { readonly verdict: "resolved"; readonly backend: ResolvedBackend } {
  const test = row.dates === "test" || row.dates === "both";
  const production = row.dates === "production" || row.dates === "both";
  const testBackend: ResolvedBackend = {
    url: URL_TEXT,
    kind: "test",
    scope: null,
    confirmedNotProduction: row.dates === "test" ? TEST_DATE : "",
    confirmedProduction: "",
  };
  // Missing: no url, or neither date.
  if (!test && !production) {
    return row.platform === "ios"
      ? { verdict: "missing" }
      : { verdict: "resolved", backend: testBackend };
  }
  // R1: both dates.
  if (test && production) return { verdict: "refusal", text: R1_TEXT };
  // A test backend: R5 refuses the production flags on a run.
  if (!production) {
    if (row.forRun && (row.flags.confirmProduction || row.flags.productionScope !== null)) {
      return { verdict: "refusal", text: R5_TEXT };
    }
    return { verdict: "resolved", backend: testBackend };
  }
  // A production backend: R2 refuses it while the project has not permitted production runs.
  const permitted = row.apps === "absent" || row.apps === "none" ? "none" : row.apps;
  if (permitted === "none") return { verdict: "refusal", text: R2_TEXT };
  // The effective scope is the flag when given, else the level the project permits.
  const scope: ProductionScope = row.flags.productionScope ?? (permitted as ProductionScope);
  // R4, then R3, are a run's checks; a tool that presses nothing needs neither.
  if (row.forRun) {
    if (row.flags.productionScope === "full" && permitted === "read_only") {
      return { verdict: "refusal", text: R4_TEXT };
    }
    if (!row.flags.confirmProduction) {
      return {
        verdict: "refusal",
        text: R3_TEXT(URL_TEXT, scope === "read_only" ? "read-only" : "full"),
      };
    }
  }
  return {
    verdict: "resolved",
    backend: {
      url: URL_TEXT,
      kind: "production",
      scope,
      confirmedNotProduction: "",
      confirmedProduction: PRODUCTION_DATE,
    },
  };
}

/** What the resolver does with the row: the backend it returns, or the error it throws. */
function resolveRow(
  row: Row,
):
  | { readonly thrown: false; readonly backend: ResolvedBackend }
  | { readonly thrown: true; readonly error: unknown } {
  try {
    return {
      thrown: false,
      backend: resolveBackend(row.platform, appsOf(row), backendOf(row), flagsOf(row)),
    };
  } catch (error) {
    return { thrown: true, error };
  }
}

describe("the production matrix: the resolver agrees with the contract on every row", () => {
  it("walks the whole grid: 2 platforms x 4 apps x 4 dates x 2 forRun x 5 flags, no row named twice", () => {
    expect(ROWS.length).toBe(2 * 4 * 4 * 2 * FLAGS.length);
    expect(new Set(ROWS.map(rowName)).size).toBe(ROWS.length);
  });

  for (const row of ROWS) {
    it(rowName(row), () => {
      const want = expected(row);
      const got = resolveRow(row);
      if (want.verdict === "resolved") {
        expect(got).toEqual({ thrown: false, backend: want.backend });
        return;
      }
      expect(got.thrown, `${rowName(row)} must refuse, not resolve`).toBe(true);
      if (got.thrown !== true) return;
      const error: unknown = got.error;
      if (want.verdict === "missing") {
        expect(error).toBeInstanceOf(IosRunError);
        expect((error as IosRunError).code).toBe("backend_missing");
        expect((error as IosRunError).message).toBe(backendMissingError().message);
        return;
      }
      const refused =
        row.platform === "android" ? error instanceof PreflightError : error instanceof IosRunError;
      expect(refused, `${rowName(row)} must refuse in the platform's own error class`).toBe(true);
      expect((error as PreflightError | IosRunError).code).toBe("backend_invalid");
      expect((error as PreflightError | IosRunError).message).toBe(want.text);
    });
  }
});

describe("the run record of a resolved backend (contract section 4)", () => {
  const RUN_NO_FLAGS: BackendFlags = {
    confirmProduction: false,
    productionScope: null,
    forRun: true,
  };

  it("a test backend's record has exactly url, confirmedNotProduction and signedIn, in that order, on both platforms", () => {
    for (const platform of ["android", "ios"] as const) {
      const resolved = resolveBackend(
        platform,
        undefined,
        { url: URL_TEXT, confirmed_not_production: TEST_DATE },
        RUN_NO_FLAGS,
      );
      const record = appBackendRecord(resolved, true);
      expect(Object.keys(record), platform).toEqual(["url", "confirmedNotProduction", "signedIn"]);
      expect(record).toEqual({ url: URL_TEXT, confirmedNotProduction: TEST_DATE, signedIn: true });
    }
  });

  it("a production record has the six keys of section 4, with confirmedNotProduction empty, for both scopes", () => {
    for (const scope of ["read_only", "full"] as const) {
      for (const platform of ["android", "ios"] as const) {
        const resolved = resolveBackend(
          platform,
          { production: scope },
          { url: URL_TEXT, confirmed_production: PRODUCTION_DATE },
          { ...RUN_NO_FLAGS, confirmProduction: true },
        );
        const record = appBackendRecord(resolved, false);
        expect(Object.keys(record), `${platform} ${scope}`).toEqual([
          "url",
          "confirmedNotProduction",
          "signedIn",
          "kind",
          "scope",
          "confirmedProduction",
        ]);
        expect(record).toEqual({
          url: URL_TEXT,
          confirmedNotProduction: "",
          signedIn: false,
          kind: "production",
          scope,
          confirmedProduction: PRODUCTION_DATE,
        });
      }
    }
  });
});
