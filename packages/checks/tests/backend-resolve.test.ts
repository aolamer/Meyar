import { describe, expect, it } from "vitest";
import {
  messageBackendBothDates,
  messageBackendConfirmProduction,
  messageBackendFlagsOnTest,
  messageBackendNotPermitted,
  messageBackendScopeAbove,
  PreflightError,
} from "../src/android/device.js";
import { type BackendFlags, resolveBackend } from "../src/cli/backend.js";
import { backendMissingError, IosRunError } from "../src/ios/types.js";

/**
 * The one backend resolver of both platforms (contract production-runs.md section 2): the five refusals R1
 * to R5 with their exact texts, their order, the effective scope, and the test backend unchanged. The
 * Android refusals are PreflightErrors and the iOS ones IosRunErrors, both with code backend_invalid.
 */

const TEST_BACKEND = { url: "http://10.0.2.2:4100", confirmed_not_production: "2026-12-06" };
const PRODUCTION_BACKEND = { url: "https://api.example.com", confirmed_production: "2026-12-08" };
const BOTH_DATES = {
  url: "https://api.example.com",
  confirmed_not_production: "2026-12-06",
  confirmed_production: "2026-12-08",
};

const RUN_NO_FLAGS: BackendFlags = {
  confirmProduction: false,
  productionScope: null,
  forRun: true,
};
const TOOL: BackendFlags = { confirmProduction: false, productionScope: null, forRun: false };

const R1_TEXT =
  "The backend names both confirmed_not_production and confirmed_production. Name only one: the date you confirmed that it is not production, or the date you confirmed that it is production.";
const R2_TEXT =
  "The project has not permitted production runs. This backend names confirmed_production, but apps.production is none. Run meyar init, or set apps.production to read_only or full in meyar.config.yaml.";
const R5_TEXT =
  "--confirm-production and --production-scope belong to a production backend, but this backend is declared with confirmed_not_production. Remove the flags, or declare the backend as production.";
const R4_TEXT =
  "--production-scope full is above the level this project permits (read_only). The flag can only lower the level.";

/** The error a resolver call throws; fails the test when nothing is thrown or the class differs. */
function refusalOf(platform: "android" | "ios", run: () => unknown): PreflightError | IosRunError {
  try {
    run();
  } catch (error) {
    if (platform === "android") {
      if (error instanceof PreflightError) return error;
    } else if (error instanceof IosRunError) return error;
    throw error;
  }
  throw new Error("expected a refusal, nothing was thrown");
}

describe("the backend resolver: a test backend is unchanged", () => {
  it("resolves the test backend with the date, no scope and an empty production date", () => {
    for (const platform of ["android", "ios"] as const) {
      expect(resolveBackend(platform, undefined, TEST_BACKEND, RUN_NO_FLAGS)).toEqual({
        url: "http://10.0.2.2:4100",
        kind: "test",
        scope: null,
        confirmedNotProduction: "2026-12-06",
        confirmedProduction: "",
      });
    }
  });

  it("does not refuse a test backend that carries no production flag on a run", () => {
    for (const platform of ["android", "ios"] as const) {
      expect(
        resolveBackend(platform, { production: "full" }, TEST_BACKEND, RUN_NO_FLAGS).kind,
      ).toBe("test");
    }
  });
});

describe("the backend resolver: the backend missing cases", () => {
  const cases: readonly { readonly name: string; readonly backend: unknown }[] = [
    { name: "no backend block", backend: undefined },
    { name: "no url", backend: { confirmed_not_production: "2026-12-06" } },
    { name: "an empty url", backend: { url: " ", confirmed_not_production: "2026-12-06" } },
    { name: "no date of either kind", backend: { url: "http://10.0.2.2:4100" } },
  ];

  it("returns the declaration that is present as the empty test backend on android, for its preflight to refuse", () => {
    // The resolver never threw the missing error on android: the preflight checks the app first and
    // throws there, exactly as it did before the amendment.
    expect(resolveBackend("android", { production: "full" }, undefined, RUN_NO_FLAGS)).toEqual({
      url: "",
      kind: "test",
      scope: null,
      confirmedNotProduction: "",
      confirmedProduction: "",
    });
    for (const testCase of cases.slice(1)) {
      const resolved = resolveBackend(
        "android",
        { production: "full" },
        testCase.backend as never,
        RUN_NO_FLAGS,
      );
      expect(resolved.kind).toBe("test");
      expect(resolved.scope).toBeNull();
      expect(resolved.confirmedProduction).toBe("");
    }
    expect(
      resolveBackend(
        "android",
        undefined,
        { confirmed_not_production: "2026-12-06" } as never,
        RUN_NO_FLAGS,
      ),
    ).toEqual({
      url: "",
      kind: "test",
      scope: null,
      confirmedNotProduction: "2026-12-06",
      confirmedProduction: "",
    });
  });

  it("returns the empty test backend on android however the production flags are set", () => {
    const resolved = resolveBackend(
      "android",
      undefined,
      { url: "http://10.0.2.2:4100" },
      { confirmProduction: true, productionScope: "full", forRun: true },
    );
    expect(resolved).toEqual({
      url: "http://10.0.2.2:4100",
      kind: "test",
      scope: null,
      confirmedNotProduction: "",
      confirmedProduction: "",
    });
  });

  for (const testCase of cases) {
    it(`stops an ios run at resolve time with today's message: ${testCase.name}`, () => {
      const error = refusalOf("ios", () =>
        resolveBackend("ios", { production: "full" }, testCase.backend as never, RUN_NO_FLAGS),
      );
      expect(error.message).toBe(backendMissingError().message);
      expect(error.code).toBe("backend_missing");
    });
  }
});

describe("the backend resolver: the five refusals, in both platforms' own error class", () => {
  it("R1 refuses both dates before anything else", () => {
    for (const platform of ["android", "ios"] as const) {
      const error = refusalOf(platform, () =>
        resolveBackend(platform, undefined, BOTH_DATES, {
          confirmProduction: true,
          productionScope: "full",
          forRun: true,
        }),
      );
      expect(error.code).toBe("backend_invalid");
      expect(error.message).toBe(R1_TEXT);
      expect(error.message).toBe(messageBackendBothDates());
    }
  });

  it("R1 wins over every other condition", () => {
    // Both dates, no permission and the flags given: R1 is still the one reported.
    const error = refusalOf("android", () =>
      resolveBackend("android", undefined, BOTH_DATES, {
        confirmProduction: false,
        productionScope: "full",
        forRun: true,
      }),
    );
    expect(error.message).toBe(R1_TEXT);
  });

  it("R2 refuses a production backend when apps.production is none or absent", () => {
    for (const apps of [undefined, { production: "none" as const }]) {
      for (const platform of ["android", "ios"] as const) {
        const error = refusalOf(platform, () =>
          resolveBackend(platform, apps, PRODUCTION_BACKEND, RUN_NO_FLAGS),
        );
        expect(error.code).toBe("backend_invalid");
        expect(error.message).toBe(R2_TEXT);
        expect(error.message).toBe(messageBackendNotPermitted());
      }
    }
  });

  it("R3 names the backend, the effective scope and the flag, and is skipped by inspect", () => {
    for (const platform of ["android", "ios"] as const) {
      const read_only = refusalOf(platform, () =>
        resolveBackend(platform, { production: "read_only" }, PRODUCTION_BACKEND, RUN_NO_FLAGS),
      );
      expect(read_only.message).toBe(
        messageBackendConfirmProduction("https://api.example.com", "read-only"),
      );
      expect(read_only.message).toBe(
        "This run is against a PRODUCTION backend (https://api.example.com) at the read-only level. Type --confirm-production to run it. Meyar does not observe or limit the app's network traffic.",
      );
      const full = refusalOf(platform, () =>
        resolveBackend(platform, { production: "full" }, PRODUCTION_BACKEND, RUN_NO_FLAGS),
      );
      expect(full.message).toBe(messageBackendConfirmProduction("https://api.example.com", "full"));
      // A tool that presses nothing needs no flag.
      expect(
        resolveBackend(platform, { production: "read_only" }, PRODUCTION_BACKEND, TOOL),
      ).toEqual({
        url: "https://api.example.com",
        kind: "production",
        scope: "read_only",
        confirmedNotProduction: "",
        confirmedProduction: "2026-12-08",
      });
    }
  });

  it("R4 refuses a scope raised above what the project permits", () => {
    for (const platform of ["android", "ios"] as const) {
      const error = refusalOf(platform, () =>
        resolveBackend(platform, { production: "read_only" }, PRODUCTION_BACKEND, {
          confirmProduction: true,
          productionScope: "full",
          forRun: true,
        }),
      );
      expect(error.message).toBe(R4_TEXT);
      expect(error.message).toBe(messageBackendScopeAbove());
    }
  });

  it("R4 is skipped by inspect", () => {
    for (const platform of ["android", "ios"] as const) {
      expect(
        resolveBackend(platform, { production: "read_only" }, PRODUCTION_BACKEND, {
          confirmProduction: true,
          productionScope: "full",
          forRun: false,
        }).scope,
      ).toBe("full");
    }
  });

  it("R5 refuses the production flags on a test backend", () => {
    for (const platform of ["android", "ios"] as const) {
      const confirmed = refusalOf(platform, () =>
        resolveBackend(platform, { production: "full" }, TEST_BACKEND, {
          confirmProduction: true,
          productionScope: null,
          forRun: true,
        }),
      );
      expect(confirmed.message).toBe(R5_TEXT);
      expect(confirmed.message).toBe(messageBackendFlagsOnTest());
      const scoped = refusalOf(platform, () =>
        resolveBackend(platform, { production: "full" }, TEST_BACKEND, {
          confirmProduction: false,
          productionScope: "read_only",
          forRun: true,
        }),
      );
      expect(scoped.message).toBe(R5_TEXT);
    }
  });

  it("R5 is skipped by inspect", () => {
    for (const platform of ["android", "ios"] as const) {
      expect(
        resolveBackend(platform, { production: "full" }, TEST_BACKEND, {
          confirmProduction: true,
          productionScope: "full",
          forRun: false,
        }).kind,
      ).toBe("test");
    }
  });
});

describe("the backend resolver: the order of the checks", () => {
  it("reports the missing backend before R1 on ios, and returns on android", () => {
    const error = refusalOf("ios", () =>
      resolveBackend(
        "ios",
        undefined,
        { ...BOTH_DATES, url: "" },
        { confirmProduction: true, productionScope: "full", forRun: true },
      ),
    );
    expect(error.message).toBe(backendMissingError().message);
    expect(
      resolveBackend(
        "android",
        undefined,
        { ...BOTH_DATES, url: "" },
        { confirmProduction: true, productionScope: "full", forRun: true },
      ).kind,
    ).toBe("test");
  });

  it("reports R2 before R4 and R3", () => {
    for (const platform of ["android", "ios"] as const) {
      const error = refusalOf(platform, () =>
        resolveBackend(platform, undefined, PRODUCTION_BACKEND, {
          confirmProduction: false,
          productionScope: "full",
          forRun: true,
        }),
      );
      expect(error.message).toBe(R2_TEXT);
    }
  });

  it("reports R4 before R3", () => {
    for (const platform of ["android", "ios"] as const) {
      const error = refusalOf(platform, () =>
        resolveBackend(platform, { production: "read_only" }, PRODUCTION_BACKEND, {
          confirmProduction: false,
          productionScope: "full",
          forRun: true,
        }),
      );
      expect(error.message).toBe(R4_TEXT);
    }
  });
});

describe("the backend resolver: the effective scope", () => {
  const cases: readonly {
    readonly name: string;
    readonly apps: { production: "none" | "read_only" | "full" } | undefined;
    readonly productionScope: "read_only" | "full" | null;
    readonly scope: "read_only" | "full";
  }[] = [
    {
      name: "apps read_only, no flag",
      apps: { production: "read_only" },
      productionScope: null,
      scope: "read_only",
    },
    {
      name: "apps full, no flag",
      apps: { production: "full" },
      productionScope: null,
      scope: "full",
    },
    {
      name: "the flag lowers full to read_only",
      apps: { production: "full" },
      productionScope: "read_only",
      scope: "read_only",
    },
    {
      name: "the flag keeps full at full",
      apps: { production: "full" },
      productionScope: "full",
      scope: "full",
    },
  ];

  for (const platform of ["android", "ios"] as const) {
    for (const testCase of cases) {
      it(`takes ${testCase.name} on ${platform}`, () => {
        const resolved = resolveBackend(platform, testCase.apps, PRODUCTION_BACKEND, {
          confirmProduction: true,
          productionScope: testCase.productionScope,
          forRun: true,
        });
        expect(resolved).toEqual({
          url: "https://api.example.com",
          kind: "production",
          scope: testCase.scope,
          confirmedNotProduction: "",
          confirmedProduction: "2026-12-08",
        });
      });
    }
  }

  it("treats an empty confirmed_not_production as absent", () => {
    const resolved = resolveBackend(
      "ios",
      { production: "read_only" },
      {
        url: "https://api.example.com",
        confirmed_not_production: "",
        confirmed_production: "2026-12-08",
      },
      { confirmProduction: true, productionScope: null, forRun: true },
    );
    expect(resolved.kind).toBe("production");
  });
});
