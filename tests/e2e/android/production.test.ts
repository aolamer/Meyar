import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { ProductionScope } from "../../../packages/checks/src/cli/backend.js";
import { loadConfig, profileOf } from "../../../packages/checks/src/config/load.js";
import { runChecks } from "../../../packages/checks/src/run/run.js";
import type { RunReport } from "../../../packages/checks/src/run/types.js";
import { RunError } from "../../../packages/checks/src/scan/errors.js";
import {
  APP_ID,
  type Backend,
  committedMap,
  DEMO_APP,
  emulatorSerial,
  JOURNEY_TIMEOUT_MS,
  journeys,
  pack,
  startBackend,
  tempDir,
  withPort,
} from "./helpers.js";

/**
 * The production proof on a real emulator (specs/006-production-app-runs, amendment section 8's
 * emulator proof): the demo store plays the production backend, so no real production is needed.
 * Read-only runs only the open and sort steps of the approved journeys; a read-only journey that
 * adds to the cart is refused before anything runs; a full run walks what the developer approved
 * and still never pays or orders. Needs `MEYAR_ANDROID=1`, an emulator with the demo app installed,
 * and nothing on the demo's port.
 */

const CONFIRMED = "2026-12-08";
/** The refusal of contract production-runs.md section 5, for `product-to-checkout`'s cart step. */
const READ_ONLY_REFUSAL =
  "This run is read-only on a production backend, so journey product-to-checkout step 2 (add_to_cart) is refused. Only open and sort are allowed. Nothing was run.";

const demoConfig = loadConfig(path.join(DEMO_APP, "meyar.config.yaml"));
const demoProfile = profileOf(demoConfig);

/**
 * One Android run against the demo store declared as the production backend, at the given level:
 * `runChecks` the way `runDemo` calls it, with the backend record a confirmed production run carries.
 */
async function runProduction(options: {
  readonly backend: Backend;
  readonly scope: ProductionScope;
  readonly journeys: readonly string[];
}): Promise<RunReport> {
  const { backend } = options;
  const home = committedMap.android?.slots?.home;
  return runChecks({
    platform: "android",
    storeUrl: "",
    android: {
      app: APP_ID,
      backend: {
        url: `http://10.0.2.2:${backend.port}`,
        confirmedNotProduction: "",
        kind: "production",
        scope: options.scope,
        confirmedProduction: CONFIRMED,
      },
      signedIn: false,
      restartLink: home === undefined ? null : withPort(home, backend.port),
    },
    pack,
    map: committedMap,
    scenarios: journeys(options.journeys, backend.port),
    profile: demoProfile,
    contact: demoConfig.contact ?? null,
    version: "e2e",
    evidenceDir: tempDir("evidence"),
  });
}

let backends: Backend[] = [];
beforeAll(async () => {
  await emulatorSerial();
});
afterAll(async () => {
  await Promise.all(backends.map((backend) => backend.close()));
  backends = [];
});

async function productionBackend(): Promise<Backend> {
  const backend = await startBackend({});
  backends.push(backend);
  return backend;
}

describe("a production run of the demo app, the store playing the production backend", () => {
  it("read-only: walks the approved sort-by-price journey, open and sort only", {
    timeout: JOURNEY_TIMEOUT_MS,
  }, async () => {
    const backend = await productionBackend();
    const report = await runProduction({
      backend,
      scope: "read_only",
      journeys: ["sort-by-price"],
    });

    expect(report.timedOut).toBe(false);
    expect(report.backend?.kind).toBe("production");
    expect(report.backend?.scope).toBe("read_only");
    expect(report.backend?.confirmedNotProduction).toBe("");
    const steps = report.steps.filter((step) => step.scenario === "sort-by-price");
    expect(steps.map((step) => `${step.verb}:${step.outcome}`)).toEqual(["open:done", "sort:done"]);
    expect(await backend.stats()).toEqual({ orders: 0, paymentAttempts: 0 });
  });

  it("read-only: refuses product-to-checkout before anything runs, and the store saw nothing", {
    timeout: JOURNEY_TIMEOUT_MS,
  }, async () => {
    const backend = await productionBackend();
    let refused: unknown;
    try {
      await runProduction({ backend, scope: "read_only", journeys: ["product-to-checkout"] });
    } catch (error) {
      refused = error;
    }
    // The promise rejected before any report existed: the refusal is a RunError, so the CLI exits 2.
    expect(refused).toBeInstanceOf(RunError);
    expect((refused as RunError).message).toBe(READ_ONLY_REFUSAL);
    // No report was produced and the emulator never pressed a step: the store the backend plays saw no order and no payment attempt.
    expect(await backend.stats()).toEqual({ orders: 0, paymentAttempts: 0 });
  });

  it("full: runs product-to-checkout with the cart, and still never pays or orders", {
    timeout: JOURNEY_TIMEOUT_MS,
  }, async () => {
    const backend = await productionBackend();
    const report = await runProduction({
      backend,
      scope: "full",
      journeys: ["product-to-checkout"],
    });

    expect(report.timedOut).toBe(false);
    expect(report.backend?.kind).toBe("production");
    expect(report.backend?.scope).toBe("full");
    const steps = report.steps.filter((step) => step.scenario === "product-to-checkout");
    expect(steps.map((step) => `${step.verb}:${step.outcome}`)).toEqual([
      "open:done",
      "add_to_cart:done",
      "checkout:done",
    ]);
    expect(await backend.stats()).toEqual({ orders: 0, paymentAttempts: 0 });
  });
});
