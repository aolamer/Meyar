import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  messageAdbMissing,
  messageAppMissing,
  messageAppNotInstalled,
  messageBackendMissing,
  messageNoDevice,
  messageOnlyPhysical,
  messageSerialNotEmulator,
  messageSeveral,
} from "../src/android/device.js";
import { AdbError, type DeviceLine } from "../src/android/types.js";
import { parseCommand } from "../src/cli/args.js";
import { type Io, main } from "../src/cli/main.js";
import type { AdbFactory } from "../src/run/android.js";
import { scenarioHash } from "../src/run/scenario.js";
import { createFakeDevice, expectNoDisallowedCalls, type FakeDevice } from "./support/fake-adb.js";
import { loadGraph } from "./support/screens.js";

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

const APP = "dev.meyar.demo.store";
const DEMO = path.resolve(import.meta.dirname, "..", "..", "..", "fixtures", "demo-app");
const MINI = path.join(import.meta.dirname, "fixtures", "android", "mini");
const graph = loadGraph(MINI);

/** Calls that change the device: taps, text, key events, starts, stops, installs, clears. Only reads may precede a refusal. */
const CHANGING_TOKENS = [
  "input",
  "am",
  "keyevent",
  "swipe",
  "force-stop",
  "install",
  "uninstall",
  "clear",
  "monkey",
];

const APP_LINE = `  app: ${APP}\n`;
const BACKEND_LINE =
  "  backend:\n    url: http://10.0.2.2:4100\n    confirmed_not_production: 2026-12-06\n";

/** A config with the given android block; the rest is what the demo project has. */
function configWith(android: string): string {
  return `version: 1\nmode: builder\ncountries: [SA]\nlanguages: [ar]\nstage: pre_launch\nandroid:\n${android}`;
}

let dir: string;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-cli-android-"));
  // The demo's map and journeys are copied byte for byte: their approvals are hashes of their steps.
  fs.copyFileSync(path.join(DEMO, "meyar.map.json"), path.join(dir, "meyar.map.json"));
  fs.copyFileSync(path.join(DEMO, "meyar.scenarios.yaml"), path.join(dir, "meyar.scenarios.yaml"));
});

afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

function writeConfig(text: string): void {
  fs.writeFileSync(path.join(dir, "meyar.config.yaml"), text);
}

function readScenarios(): string {
  return fs.readFileSync(path.join(dir, "meyar.scenarios.yaml"), "utf8");
}

function writeScenarios(text: string): void {
  fs.writeFileSync(path.join(dir, "meyar.scenarios.yaml"), text);
}

/** The android run's arguments, with every file named in the temporary project. */
function runArgs(extra: readonly string[] = []): string[] {
  return [
    "run",
    "--platform",
    "android",
    "--config",
    path.join(dir, "meyar.config.yaml"),
    "--map",
    path.join(dir, "meyar.map.json"),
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

async function runCli(argv: readonly string[], connect?: AdbFactory): Promise<Outcome> {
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
  const code = await main(argv, io, connect === undefined ? {} : { connect });
  return { code, out, err };
}

/** The fake device, with `devices` replaced when a test needs another list of attached devices. */
function connectWith(device: FakeDevice, devices?: () => Promise<DeviceLine[]>): AdbFactory {
  return (serial) =>
    serial === undefined && devices !== undefined ? { ...device.adb, devices } : device.adb;
}

function expectOnlyReads(device: FakeDevice): void {
  expectNoDisallowedCalls(device);
  const changing = device.calls.filter((call) =>
    call.some((token) => CHANGING_TOKENS.includes(token)),
  );
  expect(changing).toEqual([]);
}

function emulator(serial: string): DeviceLine {
  return { serial, state: "device", fields: {} };
}

describe("meyar run --platform android: a run that cannot start stops with the fixed message", () => {
  it("names the app when android.app is missing", async () => {
    writeConfig(configWith(BACKEND_LINE));
    const device = createFakeDevice(graph);
    const result = await runCli(runArgs(), connectWith(device));
    expectRefusedWith(result, 2, `${messageAppMissing()}\n`);
    expect(device.calls).toEqual([]);
  });

  it("names the test backend when none is declared", async () => {
    writeConfig(configWith(APP_LINE));
    const device = createFakeDevice(graph);
    const result = await runCli(runArgs(), connectWith(device));
    expectRefusedWith(result, 2, `${messageBackendMissing()}\n`);
    expectOnlyReads(device);
  });

  it("names the test backend when it is not confirmed as not production", async () => {
    writeConfig(configWith(`${APP_LINE}  backend:\n    url: http://10.0.2.2:4100\n`));
    const device = createFakeDevice(graph);
    const result = await runCli(runArgs(), connectWith(device));
    expectRefusedWith(result, 2, `${messageBackendMissing()}\n`);
    expectOnlyReads(device);
  });

  it("says adb was not found", async () => {
    writeConfig(configWith(`${APP_LINE}${BACKEND_LINE}`));
    const device = createFakeDevice(graph);
    const connect = connectWith(device, async () => {
      throw new AdbError("adb_missing", "x");
    });
    const result = await runCli(runArgs(), connect);
    expectRefusedWith(result, 2, `${messageAdbMissing()}\n`);
    expectOnlyReads(device);
  });

  it("says no emulator is running when the list of devices is empty", async () => {
    writeConfig(configWith(`${APP_LINE}${BACKEND_LINE}`));
    const device = createFakeDevice(graph);
    const result = await runCli(
      runArgs(),
      connectWith(device, async () => []),
    );
    expectRefusedWith(result, 2, `${messageNoDevice()}\n`);
    expectOnlyReads(device);
  });

  it("refuses a physical device as the only device", async () => {
    writeConfig(configWith(`${APP_LINE}${BACKEND_LINE}`));
    const device = createFakeDevice(graph);
    const connect = connectWith(device, async () => [
      { serial: "R58M123ABC", state: "device", fields: {} },
    ]);
    const result = await runCli(runArgs(), connect);
    expectRefusedWith(result, 2, `${messageOnlyPhysical()}\n`);
    expectOnlyReads(device);
  });

  it("asks which emulator when several are running and none is named", async () => {
    writeConfig(configWith(`${APP_LINE}${BACKEND_LINE}`));
    const device = createFakeDevice(graph);
    const connect = connectWith(device, async () => [
      emulator("emulator-5556"),
      emulator("emulator-5554"),
    ]);
    const result = await runCli(runArgs(), connect);
    expectRefusedWith(result, 2, `${messageSeveral(["emulator-5554", "emulator-5556"])}\n`);
    expectOnlyReads(device);
  });

  it("refuses a named serial that is not a running emulator", async () => {
    writeConfig(configWith(`${APP_LINE}${BACKEND_LINE}`));
    const device = createFakeDevice(graph);
    const result = await runCli(runArgs(["--serial", "emulator-5558"]), connectWith(device));
    expectRefusedWith(result, 2, `${messageSerialNotEmulator("emulator-5558")}\n`);
    expectOnlyReads(device);
  });

  it("says the app is not installed, and never installs it", async () => {
    writeConfig(configWith(`${APP_LINE}${BACKEND_LINE}`));
    const device = createFakeDevice(graph, { packages: [] });
    const result = await runCli(runArgs(), connectWith(device));
    expectRefusedWith(result, 2, `${messageAppNotInstalled(APP, "emulator-5554")}\n`);
    expectOnlyReads(device);
  });
});

describe("meyar run --platform android: the arguments", () => {
  it("takes no address", async () => {
    writeConfig(configWith(`${APP_LINE}${BACKEND_LINE}`));
    const device = createFakeDevice(graph);
    const result = await runCli(runArgs(["https://shop.example.com"]), connectWith(device));
    expectRefusedWith(
      result,
      2,
      "An Android run takes no address. The app is named by android.app.\n",
    );
    expect(device.calls).toEqual([]);
  });

  it("refuses --no-sandbox and --headed", async () => {
    writeConfig(configWith(`${APP_LINE}${BACKEND_LINE}`));
    const device = createFakeDevice(graph);
    for (const flag of ["--no-sandbox", "--headed"]) {
      const result = await runCli(runArgs([flag]), connectWith(device));
      expectRefusedWith(result, 2, "--no-sandbox and --headed have no meaning on Android.\n");
    }
    expect(device.calls).toEqual([]);
  });

  it("refuses a serial that is not an emulator's", () => {
    expect(parseCommand(["run", "--platform", "android", "--serial", "R58M123ABC"])).toEqual({
      command: "error",
      message: "--serial takes an emulator serial such as emulator-5554; only emulators are used.",
    });
  });

  it("refuses --serial without --platform android, as an unknown option", () => {
    expect(parseCommand(["run", "https://shop.example.com", "--serial", "emulator-5554"])).toEqual({
      command: "error",
      message: "An option is not known or is missing its value. See meyar --help.",
    });
  });

  it("parses the happy path to the run arguments, with the time cap left for runChecks", () => {
    expect(
      parseCommand([
        "run",
        "--platform",
        "android",
        "--serial",
        "emulator-5554",
        "--max-minutes",
        "3",
      ]),
    ).toEqual({
      command: "run",
      args: {
        url: null,
        pack: null,
        map: "meyar.map.json",
        scenarios: "meyar.scenarios.yaml",
        json: false,
        maxMinutes: 3,
        sandbox: true,
        headed: false,
        config: null,
        countries: null,
        stage: null,
        flags: [],
        reportDir: "meyar-report",
        previous: null,
        platform: "android",
        serial: "emulator-5554",
        persona: null,
        tracking: null,
        noTracking: false,
        areas: [],
        journeys: [],
        rules: [],
        all: false,
        list: false,
      },
    });
  });

  it("leaves the web run unchanged: an address, the web platform and no serial", () => {
    expect(parseCommand(["run", "https://shop.example.com"])).toMatchObject({
      command: "run",
      args: { url: "https://shop.example.com", platform: "web", serial: null, maxMinutes: null },
    });
  });
});

describe("meyar run --platform android: the journeys", () => {
  const FULL = configWith(`${APP_LINE}${BACKEND_LINE}  signed_in: false\n`);

  it("refuses a journey changed after it was approved, before the device is touched", async () => {
    writeConfig(FULL);
    const original = readScenarios();
    const edited = original.replace(
      "        page: cart\n      - checkout\n    approved:",
      "        page: basket\n      - checkout\n    approved:",
    );
    expect(edited).not.toBe(original);
    writeScenarios(edited);
    const device = createFakeDevice(graph);
    const result = await runCli(runArgs(), connectWith(device));
    expectRefusedWith(
      result,
      2,
      "Journey product-to-checkout was changed after it was approved. Run: meyar scenarios approve product-to-checkout --platform android\n",
    );
    expect(device.calls).toEqual([]);
  });

  it("refuses a journey that is not approved", async () => {
    writeConfig(FULL);
    const original = readScenarios();
    const unapproved = original.replace(
      "    approved:\n      on: 2026-12-06\n      hash: sha256:1b4c32868964011cd4d1b363008ff768b9b367163c7c16263bff229eab581514\n",
      "",
    );
    expect(unapproved).not.toBe(original);
    writeScenarios(unapproved);
    const device = createFakeDevice(graph);
    const result = await runCli(runArgs(), connectWith(device));
    expectRefusedWith(
      result,
      2,
      "Journey product-to-checkout is not approved. Run: meyar scenarios approve product-to-checkout --platform android\n",
    );
    expect(device.calls).toEqual([]);
  });

  it("refuses a journey that uses search, which Android lacks", async () => {
    writeConfig(FULL);
    writeScenarios(
      [
        "version: 1",
        "scenarios:",
        "  - id: search-app",
        "    title: Search the app",
        "    platform: android",
        "    steps:",
        "      - search: dates",
        "        page: search",
        "",
      ].join("\n"),
    );
    const device = createFakeDevice(graph);
    const result = await runCli(runArgs(), connectWith(device));
    expect(result.code).toBe(2);
    expect(result.out).toBe("");
    expect(result.err).toMatch(
      /Journey search-app uses search, which is not available on Android\.\n$/u,
    );
    expect(device.calls).toEqual([]);
  });

  it("refuses an open step whose slot the android part of the map does not define", async () => {
    writeConfig(FULL);
    const step = {
      verb: "open" as const,
      target: "meyardemo://{missing}",
      page: "home",
      variant: null,
    };
    const hash = scenarioHash("slot-missing", [step], "android");
    writeScenarios(
      [
        "version: 1",
        "scenarios:",
        "  - id: slot-missing",
        "    title: Opens a slot the map does not define",
        "    platform: android",
        "    steps:",
        '      - open: "meyardemo://{missing}"',
        "        page: home",
        "    approved:",
        "      on: 2026-12-06",
        `      hash: ${hash}`,
        "",
      ].join("\n"),
    );
    const device = createFakeDevice(graph);
    const result = await runCli(runArgs(), connectWith(device));
    expectRefusedWith(
      result,
      2,
      "Journey slot-missing needs the slot missing, which the android part of the map does not define.\n",
    );
    expect(device.calls).toEqual([]);
  });
});
