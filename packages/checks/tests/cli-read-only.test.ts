import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type Io, main } from "../src/cli/main.js";
import type { AdbFactory } from "../src/run/android.js";
import { type RawStep, scenarioHash, stepToFile } from "../src/run/scenario.js";
import { createFakeDevice, expectNoDisallowedCalls } from "./support/fake-adb.js";
import { FakeSim } from "./support/fake-sim.js";
import { IOS_FIXTURES, loadIosGraph } from "./support/ios-screens.js";
import { type Graph, loadGraph } from "./support/screens.js";

/** The run's stderr ends with the refusal: the choice line and the warnings of a run come before it (spec 010, FR-047). */
function expectRefusedWith(
  result: { code: number; out: string; err: string },
  code: number,
  err: string,
): void {
  expect({ code: result.code, out: result.out, endsWith: result.err.endsWith(err) }).toEqual({
    code,
    out: "",
    endsWith: true,
  });
}

/**
 * The read-only refusal of a production run, driven through `meyar run` on both apps (production-runs.md
 * section 5): a journey with a refused verb stops the run before the emulator or the Simulator is touched;
 * the same journey at the full level, on a test backend, and a read-only run of open-only journeys run.
 */

const ROOT = path.resolve(import.meta.dirname, "..", "..", "..");
const APP = "dev.meyar.demo.store";
const PRODUCT_LINK = "meyardemo://product/dates-sukkari";
const ANDROID_GRAPH: Graph = loadGraph(
  path.join(import.meta.dirname, "fixtures", "android", "journey"),
);
const IOS_GRAPH = loadIosGraph(path.join(IOS_FIXTURES, "journey", "clean"));

const ADD_TO_CART_STEPS: readonly RawStep[] = [
  { verb: "open", target: PRODUCT_LINK, page: "product", variant: null },
  { verb: "add_to_cart", target: null, page: "cart", variant: null },
  { verb: "checkout", target: null, page: null, variant: null },
];
const OPEN_ONLY_STEPS: readonly RawStep[] = [
  { verb: "open", target: PRODUCT_LINK, page: "product", variant: null },
];

/** The journeys the fake device can walk: the app is started by the product's deep link, then taps on. */
const ADD_TO_CART_ID = "product-to-cart";
const OPEN_ONLY_ID = "product-page";

function refusalOf(id: string, step: number, verb: string): string {
  return `This run is read-only on a production backend, so journey ${id} step ${step} (${verb}) is refused. Only open and sort are allowed. Nothing was run.\n`;
}

/** One approved journey of one app platform, written as `meyar scenarios approve` leaves the file. */
function journeyFile(id: string, platform: "android" | "ios", steps: readonly RawStep[]): string {
  const lines = [
    "version: 1",
    "scenarios:",
    `  - id: ${id}`,
    `    title: ${id}`,
    `    platform: ${platform}`,
    "    steps:",
  ];
  for (const step of steps) {
    const written = stepToFile(step);
    if (typeof written === "string") {
      lines.push(`      - ${written}`);
      continue;
    }
    const [first, ...rest] = Object.entries(written);
    if (first === undefined) continue;
    lines.push(`      - ${first[0]}: ${String(first[1])}`);
    for (const [key, value] of rest) lines.push(`        ${key}: ${String(value)}`);
  }
  lines.push(
    "    approved:",
    "      on: 2026-12-08",
    `      hash: ${scenarioHash(id, steps, platform)}`,
    "",
  );
  return lines.join("\n");
}

/** The config of an app run: `apps` names the level (null leaves it absent) and `backend` the declared backend. */
function appConfig(
  platform: "android" | "ios",
  apps: string | null,
  backend: "test" | "production",
): string {
  const head =
    "version: 1\nmode: builder\ncountries: [SA]\nlanguages: [ar]\nstage: pre_launch\nflags: [vat_registered]\n";
  const appsBlock = apps === null ? "" : `apps:\n  production: ${apps}\n`;
  const backendBlock =
    backend === "test"
      ? "    confirmed_not_production: 2026-12-06\n"
      : "    confirmed_production: 2026-12-08\n";
  const url = platform === "android" ? "http://10.0.2.2:4100" : "http://127.0.0.1:4100";
  const appBlock =
    platform === "android"
      ? `android:\n  app: ${APP}\n  backend:\n    url: ${url}\n${backendBlock}  signed_in: false\n`
      : `ios:\n  app: ${APP}\n  backend:\n    url: ${url}\n${backendBlock}  signed_in: false\n  url_schemes: [meyardemo]\n`;
  return `${head}${appsBlock}${appBlock}`;
}

let dir: string;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-cli-read-only-"));
  // The maps are copied byte for byte: their entries are the ones the fake device's screens answer.
  fs.copyFileSync(
    path.join(ROOT, "fixtures", "demo-app", "meyar.map.json"),
    path.join(dir, "android.map.json"),
  );
  fs.copyFileSync(
    path.join(IOS_FIXTURES, "journey", "meyar.map.json"),
    path.join(dir, "ios.map.json"),
  );
});

afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

function writeConfig(text: string): void {
  fs.writeFileSync(path.join(dir, "meyar.config.yaml"), text);
}

function writeScenarios(text: string): void {
  fs.writeFileSync(path.join(dir, "meyar.scenarios.yaml"), text);
}

/** The run's arguments, with every file named in the temporary project and the per-run consent typed. */
function runArgs(platform: "android" | "ios", extra: readonly string[] = []): string[] {
  return [
    "run",
    "--platform",
    platform,
    "--config",
    path.join(dir, "meyar.config.yaml"),
    "--map",
    path.join(dir, platform === "android" ? "android.map.json" : "ios.map.json"),
    "--scenarios",
    path.join(dir, "meyar.scenarios.yaml"),
    "--all",
    ...extra,
  ];
}

interface Outcome {
  readonly code: number;
  readonly out: string;
  readonly err: string;
}

async function runCli(
  argv: readonly string[],
  deps: {
    readonly connect?: AdbFactory;
    readonly iosConnect?: (udid: string | undefined) => FakeSim;
    readonly platform?: string;
  } = {},
): Promise<Outcome> {
  let out = "";
  let err = "";
  const io: Io = {
    out: (text) => {
      out += text;
    },
    err: (text) => {
      err += text;
    },
  };
  const code = await main(argv, io, deps);
  return { code, out, err };
}

describe("meyar run --platform android on a production backend", () => {
  it("refuses a read-only run whose journey adds to the cart, before the emulator is touched", async () => {
    writeConfig(appConfig("android", "read_only", "production"));
    writeScenarios(journeyFile(ADD_TO_CART_ID, "android", ADD_TO_CART_STEPS));
    const device = createFakeDevice(ANDROID_GRAPH);
    const result = await runCli(runArgs("android", ["--confirm-production"]), {
      connect: () => device.adb,
    });
    expectRefusedWith(result, 2, refusalOf(ADD_TO_CART_ID, 2, "add_to_cart"));
    expect(device.calls).toEqual([]);
  });

  it("runs the same journey at the full level", async () => {
    writeConfig(appConfig("android", "full", "production"));
    writeScenarios(journeyFile(ADD_TO_CART_ID, "android", ADD_TO_CART_STEPS));
    const device = createFakeDevice(ANDROID_GRAPH);
    const result = await runCli(runArgs("android", ["--confirm-production"]), {
      connect: () => device.adb,
    });
    expect(result.err.replace(/^(Checking|journey) .*\n/gmu, "")).toBe("");
    expect(result.code).not.toBe(2);
    expect(result.out).toContain("Platform: Android");
    expect(device.calls.length).toBeGreaterThan(0);
    expectNoDisallowedCalls(device);
  });

  it("runs the same journey on a test backend", async () => {
    writeConfig(appConfig("android", null, "test"));
    writeScenarios(journeyFile(ADD_TO_CART_ID, "android", ADD_TO_CART_STEPS));
    const device = createFakeDevice(ANDROID_GRAPH);
    const result = await runCli(runArgs("android"), { connect: () => device.adb });
    expect(result.err.replace(/^(Checking|journey) .*\n/gmu, "")).toBe("");
    expect(result.code).not.toBe(2);
    expect(result.out).toContain("Platform: Android");
    expect(device.calls.length).toBeGreaterThan(0);
    expectNoDisallowedCalls(device);
  });

  it("runs a read-only run whose journeys only open", async () => {
    writeConfig(appConfig("android", "read_only", "production"));
    writeScenarios(journeyFile(OPEN_ONLY_ID, "android", OPEN_ONLY_STEPS));
    const device = createFakeDevice(ANDROID_GRAPH);
    const result = await runCli(runArgs("android", ["--confirm-production"]), {
      connect: () => device.adb,
    });
    expect(result.err.replace(/^(Checking|journey) .*\n/gmu, "")).toBe("");
    expect(result.code).not.toBe(2);
    expect(result.out).toContain("Platform: Android");
    expect(device.calls.length).toBeGreaterThan(0);
    expectNoDisallowedCalls(device);
  });
});

describe("meyar run --platform ios on a production backend", () => {
  function seamsFor(sim: FakeSim): {
    readonly iosConnect: (udid: string | undefined) => FakeSim;
    readonly platform: string;
  } {
    return {
      iosConnect: () => sim,
      platform: "darwin",
    };
  }

  it("refuses a read-only run whose journey adds to the cart, before the Simulator is touched", async () => {
    writeConfig(appConfig("ios", "read_only", "production"));
    writeScenarios(journeyFile(ADD_TO_CART_ID, "ios", ADD_TO_CART_STEPS));
    const sim = new FakeSim(IOS_GRAPH);
    const result = await runCli(runArgs("ios", ["--confirm-production"]), seamsFor(sim));
    expectRefusedWith(result, 2, refusalOf(ADD_TO_CART_ID, 2, "add_to_cart"));
    expect(sim.calls).toEqual([]);
  });

  it("runs the same journey at the full level", async () => {
    writeConfig(appConfig("ios", "full", "production"));
    writeScenarios(journeyFile(ADD_TO_CART_ID, "ios", ADD_TO_CART_STEPS));
    const sim = new FakeSim(IOS_GRAPH);
    const result = await runCli(runArgs("ios", ["--confirm-production"]), seamsFor(sim));
    expect(result.err.replace(/^(Checking|journey) .*\n/gmu, "")).toBe("");
    expect(result.code).not.toBe(2);
    expect(result.out).toContain("platform: ios");
    expect(sim.calls.length).toBeGreaterThan(0);
  });

  it("runs the same journey on a test backend", async () => {
    writeConfig(appConfig("ios", null, "test"));
    writeScenarios(journeyFile(ADD_TO_CART_ID, "ios", ADD_TO_CART_STEPS));
    const sim = new FakeSim(IOS_GRAPH);
    const result = await runCli(runArgs("ios"), seamsFor(sim));
    expect(result.err.replace(/^(Checking|journey) .*\n/gmu, "")).toBe("");
    expect(result.code).not.toBe(2);
    expect(result.out).toContain("platform: ios");
    expect(sim.calls.length).toBeGreaterThan(0);
  });

  it("runs a read-only run whose journeys only open", async () => {
    writeConfig(appConfig("ios", "read_only", "production"));
    writeScenarios(journeyFile(OPEN_ONLY_ID, "ios", OPEN_ONLY_STEPS));
    const sim = new FakeSim(IOS_GRAPH);
    const result = await runCli(runArgs("ios", ["--confirm-production"]), seamsFor(sim));
    expect(result.err.replace(/^(Checking|journey) .*\n/gmu, "")).toBe("");
    expect(result.code).not.toBe(2);
    expect(result.out).toContain("platform: ios");
    expect(sim.calls.length).toBeGreaterThan(0);
  });
});

/** Two approved journeys in one file: the second's entries follow the first's. */
function twoJourneys(platform: "android" | "ios"): string {
  const second = journeyFile(ADD_TO_CART_ID, platform, ADD_TO_CART_STEPS)
    .split("\n")
    .slice(2)
    .join("\n");
  return `${journeyFile(OPEN_ONLY_ID, platform, OPEN_ONLY_STEPS)}${second}`;
}

function leftOutOf(id: string, step: number, verb: string): string {
  return `This map check is read-only on a production backend, so journey ${id} is not walked: step ${step} (${verb}) is refused. Only open and sort are allowed. The elements only it reaches are listed as not reached.\n`;
}

/** A map check's arguments, every file in the temporary project. */
function mapCheckArgs(platform: "android" | "ios", extra: readonly string[] = []): string[] {
  const [, , ...rest] = runArgs(platform, extra);
  return [
    "map-check",
    "--platform",
    platform,
    "--pack",
    "sa-commerce",
    "--out",
    path.join(dir, "photos"),
    ...rest.slice(1).filter((arg) => arg !== "--all"),
  ];
}

/*
 * A map check walks the approved journeys with their presses, so on production it is held to what a run is held to
 * (ledger R43: on the iBrand production app, map-check pressed add-to-cart twice with no flag, at the read-only level).
 */
describe("meyar map-check on a production backend", () => {
  it("is refused without --confirm-production, before the emulator is touched", async () => {
    writeConfig(appConfig("android", "read_only", "production"));
    writeScenarios(twoJourneys("android"));
    const device = createFakeDevice(ANDROID_GRAPH);
    const result = await runCli(mapCheckArgs("android"), { connect: () => device.adb });
    expect(result.code).toBe(2);
    expect(result.err).toContain("Type --confirm-production to run it.");
    expect(device.calls).toEqual([]);
  });

  it("walks only the journeys that open and sort at the read-only level, and names the one it leaves out", async () => {
    writeConfig(appConfig("android", "read_only", "production"));
    writeScenarios(twoJourneys("android"));
    const device = createFakeDevice(ANDROID_GRAPH);
    const result = await runCli(mapCheckArgs("android", ["--confirm-production"]), {
      connect: () => device.adb,
    });
    expect(result.err).toBe(leftOutOf(ADD_TO_CART_ID, 2, "add_to_cart"));
    expect(device.calls.length).toBeGreaterThan(0);
    expect(device.calls.filter((call) => call.includes("tap"))).toEqual([]);
    expect(result.out).toMatch(/product\.add_to_cart\s.*/u);
    expectNoDisallowedCalls(device);
  });

  it("walks the journey that adds to the cart at the full level", async () => {
    writeConfig(appConfig("android", "full", "production"));
    writeScenarios(twoJourneys("android"));
    const device = createFakeDevice(ANDROID_GRAPH);
    const result = await runCli(mapCheckArgs("android", ["--confirm-production"]), {
      connect: () => device.adb,
    });
    expect(result.err.replace(/^(Checking|journey) .*\n/gmu, "")).toBe("");
    expect(device.calls.filter((call) => call.includes("tap")).length).toBeGreaterThan(0);
    expectNoDisallowedCalls(device);
  });

  it("needs no flag on a test backend, as before", async () => {
    writeConfig(appConfig("android", null, "test"));
    writeScenarios(twoJourneys("android"));
    const device = createFakeDevice(ANDROID_GRAPH);
    const result = await runCli(mapCheckArgs("android"), { connect: () => device.adb });
    expect(result.err.replace(/^(Checking|journey) .*\n/gmu, "")).toBe("");
    expect(device.calls.filter((call) => call.includes("tap")).length).toBeGreaterThan(0);
  });

  it("presses nothing on the Simulator at the read-only level", async () => {
    writeConfig(appConfig("ios", "read_only", "production"));
    writeScenarios(twoJourneys("ios"));
    const sim = new FakeSim(IOS_GRAPH);
    const result = await runCli(mapCheckArgs("ios", ["--confirm-production"]), {
      iosConnect: () => sim,
      platform: "darwin",
    });
    expect(result.err).toBe(leftOutOf(ADD_TO_CART_ID, 2, "add_to_cart"));
    expect(sim.count("tap")).toBe(0);
    expect(sim.calls.length).toBeGreaterThan(0);
  });
});
