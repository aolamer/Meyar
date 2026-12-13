import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { parseCommand } from "../src/cli/args.js";
import { type Io, main } from "../src/cli/main.js";
import { IosRunError, type Sim, type SimDevice } from "../src/ios/types.js";
import { scenarioHash } from "../src/run/scenario.js";
import { FAKE_UDID, FakeSim } from "./support/fake-sim.js";
import { IOS_FIXTURES, type IosGraph, loadIosGraph } from "./support/ios-screens.js";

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

const ROOT = path.resolve(import.meta.dirname, "..", "..", "..");
const DEMO = path.join(ROOT, "fixtures", "demo-app");
const GRAPH: IosGraph = loadIosGraph(path.join(IOS_FIXTURES, "product-to-cart"));

const OTHER_UDID = "0A1B2C3D-4E5F-4A6B-8C7D-9E0F1A2B3C4D";
/** A physical device's identifier has another form: it is never a booted Simulator, so the run names it as such. */
const PHYSICAL_ID = "00008110-000A1B2C3D4E5F60";

const HOST_MESSAGE = "An iOS run needs a Mac with Xcode. Run it on one, or in a macOS CI job.";

const IOS_BLOCK = "ios:\n  app: dev.meyar.demo.store\n";
const BACKEND_BLOCK =
  "  backend:\n    url: http://127.0.0.1:4100\n    confirmed_not_production: 2026-12-07\n";
/** A config that lets a run reach the Simulator: the app, the backend confirmed, and the one scheme the app registers. */
const FULL_IOS = `${IOS_BLOCK}${BACKEND_BLOCK}  url_schemes: [meyardemo]\n`;

/** The config's common head; the `ios` block is the only part a test changes. */
function configWith(ios: string | null): string {
  const head = "version: 1\nmode: builder\ncountries: [SA]\nlanguages: [ar]\nstage: pre_launch\n";
  return ios === null ? head : `${head}${ios}`;
}

/** Changing operations: taps, text, key events, starts, stops and opened links. Only reads may precede a refusal. */
const CHANGING_OPERATIONS = [
  "tap",
  "typeDigits",
  "clearField",
  "leaveField",
  "swipe",
  "activate",
  "openLink",
  "launchApp",
  "stopApp",
  "helperStart",
];

let dir: string;

/** One approved iOS journey, so a run walks something and the Simulator is checked (its preflight is skipped for a choice that walks nothing). */
function approvedIosJourney(): string {
  const step = {
    verb: "open",
    target: "meyardemo://product",
    page: "product",
    variant: null,
  } as const;
  const hash = scenarioHash("product-to-checkout", [step], "ios");
  return [
    "version: 1",
    "scenarios:",
    "  - id: product-to-checkout",
    "    title: Product to checkout",
    "    platform: ios",
    "    steps:",
    '      - open: "meyardemo://product"',
    "        page: product",
    "    approved:",
    "      on: 2026-12-07",
    `      hash: ${hash}`,
    "",
  ].join("\n");
}

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-cli-ios-"));
  // The demo's map and journeys are copied byte for byte, as the Android CLI test does.
  fs.copyFileSync(path.join(DEMO, "meyar.map.json"), path.join(dir, "meyar.map.json"));
  fs.writeFileSync(path.join(dir, "meyar.scenarios.yaml"), approvedIosJourney());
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

/** The iOS run's arguments, with every file named in the temporary project. */
function runArgs(extra: readonly string[] = []): string[] {
  return [
    "run",
    "--platform",
    "ios",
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

/** What the run's injected seams saw: each Simulator the sink was built for, and the host it was told it runs on. */
interface Seams {
  readonly connects: (string | undefined)[];
  readonly deps: {
    readonly iosConnect: (udid: string | undefined) => Sim;
    readonly platform: string;
  };
}

function seamsFor(sim: Sim, platform = "darwin"): Seams {
  const connects: (string | undefined)[] = [];
  return {
    connects,
    deps: {
      iosConnect: (udid) => {
        connects.push(udid);
        return sim;
      },
      platform,
    },
  };
}

async function runCli(argv: readonly string[], seams: Seams): Promise<Outcome> {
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
  const code = await main(argv, io, seams.deps);
  return { code, out, err };
}

/** A fake Simulator whose named operations answer as the patch says; every other operation is the fake's own. */
function simWith(patch: Partial<Sim> = {}, options: { installed?: boolean } = {}): FakeSim {
  return Object.assign(new FakeSim(GRAPH, options), patch);
}

function device(udid: string, name: string, booted: boolean): SimDevice {
  return { udid, name, runtime: "iOS 26.0", booted };
}

/** A run that stopped before anything changed on the Simulator: no tap, no launch, no helper, no link. */
function expectNothingChanged(sim: FakeSim): void {
  const changed = sim.calls.filter((call) => CHANGING_OPERATIONS.includes(call.operation));
  expect(changed.map((call) => call.operation)).toEqual([]);
}

describe("meyar run --platform ios: the host check comes first", () => {
  it("stops on a host that is not macOS, before any file but the config is read", async () => {
    // The map and the journeys do not exist: a run that read them first would fail on them, not on the host.
    writeConfig(configWith(FULL_IOS));
    const sim = simWith();
    const seams = seamsFor(sim, "linux");
    const argv = [
      "run",
      "--platform",
      "ios",
      "--config",
      path.join(dir, "meyar.config.yaml"),
      "--map",
      path.join(dir, "missing.map.json"),
      "--scenarios",
      path.join(dir, "missing.scenarios.yaml"),
      "--all",
    ];
    const started = performance.now();
    const result = await runCli(argv, seams);
    const elapsed = performance.now() - started;
    expectRefusedWith(result, 2, `${HOST_MESSAGE}\n`);
    expect(elapsed).toBeLessThan(5000);
    expect(seams.connects).toEqual([]);
    expect(sim.calls).toEqual([]);
  });

  it("beats every other problem, with a config that has no ios block at all", async () => {
    writeConfig(configWith(null));
    const sim = simWith();
    const seams = seamsFor(sim, "linux");
    const result = await runCli(runArgs(), seams);
    expectRefusedWith(result, 2, `${HOST_MESSAGE}\n`);
    expect(seams.connects).toEqual([]);
    expect(sim.calls).toEqual([]);
  });

  it("beats a missing app and a missing backend on a host that is not macOS", async () => {
    writeConfig(configWith(`ios:\n  signed_in: false\n`));
    const sim = simWith();
    const result = await runCli(runArgs(), seamsFor(sim, "linux"));
    expectRefusedWith(result, 2, `${HOST_MESSAGE}\n`);
    expect(sim.calls).toEqual([]);
  });
});

describe("meyar run --platform ios: a run that cannot start stops with the fixed message", () => {
  it("names the app when ios.app is missing", async () => {
    writeConfig(configWith(`ios:\n${BACKEND_BLOCK}`));
    const sim = simWith();
    const result = await runCli(runArgs(), seamsFor(sim));
    expectRefusedWith(
      result,
      2,
      "The project does not name the app. Add ios.app (the bundle identifier) to meyar.config.yaml.\n",
    );
    expectNothingChanged(sim);
  });

  it("names the test backend when none is declared", async () => {
    writeConfig(configWith(IOS_BLOCK));
    const sim = simWith();
    const result = await runCli(runArgs(), seamsFor(sim));
    expectRefusedWith(
      result,
      2,
      "The test backend is not declared. Add ios.backend.url and ios.backend.confirmed_not_production. Meyar does not observe the app's network traffic, so you are the one who keeps the test build off production.\n",
    );
    expectNothingChanged(sim);
  });

  it("names the test backend when it is not confirmed as not production", async () => {
    writeConfig(configWith(`${IOS_BLOCK}  backend:\n    url: http://127.0.0.1:4100\n`));
    const sim = simWith();
    const result = await runCli(runArgs(), seamsFor(sim));
    expectRefusedWith(
      result,
      2,
      "The test backend is not declared. Add ios.backend.url and ios.backend.confirmed_not_production. Meyar does not observe the app's network traffic, so you are the one who keeps the test build off production.\n",
    );
    expectNothingChanged(sim);
  });

  it("says Xcode was not found when xcrun cannot run", async () => {
    writeConfig(configWith(FULL_IOS));
    const sim = simWith({ toolsVersion: async () => null });
    const result = await runCli(runArgs(), seamsFor(sim));
    expectRefusedWith(
      result,
      2,
      "Xcode was not found (xcrun could not run). Install Xcode and select it with xcode-select.\n",
    );
    expectNothingChanged(sim);
  });

  it("says the Xcode licence has not been accepted", async () => {
    writeConfig(configWith(FULL_IOS));
    const sim = simWith({ licenceAccepted: async () => false });
    const result = await runCli(runArgs(), seamsFor(sim));
    expectRefusedWith(
      result,
      2,
      "The Xcode licence has not been accepted. Open Xcode once, or run: sudo xcodebuild -license accept\n",
    );
    expectNothingChanged(sim);
  });

  it("says no Simulator is booted when none is", async () => {
    writeConfig(configWith(FULL_IOS));
    const sim = simWith({ devices: async () => [device(FAKE_UDID, "iPhone 17", false)] });
    const result = await runCli(runArgs(), seamsFor(sim));
    expectRefusedWith(
      result,
      2,
      'No iOS Simulator is booted. Boot one (for example: xcrun simctl boot "iPhone 17") and wait until it has booted.\n',
    );
    expectNothingChanged(sim);
  });

  it("lists the booted Simulators when several are booted and none is named", async () => {
    writeConfig(configWith(FULL_IOS));
    const sim = simWith({
      devices: async () => [
        device(FAKE_UDID, "iPhone 17", true),
        device(OTHER_UDID, "iPhone 16", true),
      ],
    });
    const result = await runCli(runArgs(), seamsFor(sim));
    expectRefusedWith(
      result,
      2,
      `Several Simulators are booted (iPhone 17 ${FAKE_UDID}, iPhone 16 ${OTHER_UDID}). Say which with --udid or ios.udid.\n`,
    );
    expectNothingChanged(sim);
  });

  it("refuses a physical device's identifier, never a physical iPhone or iPad", async () => {
    writeConfig(configWith(FULL_IOS));
    const sim = simWith();
    const result = await runCli(runArgs(["--udid", PHYSICAL_ID]), seamsFor(sim));
    expectRefusedWith(
      result,
      2,
      `The identifier ${PHYSICAL_ID} is not a booted iOS Simulator. Only Simulators are used, never a physical iPhone or iPad, because a real phone brings real accounts and wallets within reach.\n`,
    );
    expectNothingChanged(sim);
  });

  it("says the app is not installed, and never installs it", async () => {
    writeConfig(configWith(FULL_IOS));
    const sim = simWith({}, { installed: false });
    const result = await runCli(runArgs(), seamsFor(sim));
    expectRefusedWith(
      result,
      2,
      "The app dev.meyar.demo.store is not installed on iPhone 17. Install your debug build on it (xcrun simctl install). Meyar never installs or changes the app.\n",
    );
    expect(sim.count("launchApp")).toBe(0);
    expectNothingChanged(sim);
  });

  it("says the helper could not be built, and gives the build log", async () => {
    writeConfig(configWith(FULL_IOS));
    const failure = async (): Promise<never> => {
      throw new IosRunError(
        "helper_build_failed",
        "The helper could not be built. Meyar builds it from helper-ios/ with Xcode. The build log is at /tmp/meyar/build.log.",
      );
    };
    const sim = simWith({ helperBuild: failure, helperStart: failure });
    const result = await runCli(runArgs(), seamsFor(sim));
    expectRefusedWith(
      result,
      2,
      "The helper could not be built. Meyar builds it from helper-ios/ with Xcode. The build log is at /tmp/meyar/build.log.\n",
    );
    expectNothingChanged(sim);
  });

  it("says the helper build was stopped at its cap", async () => {
    writeConfig(configWith(FULL_IOS));
    const sim = simWith({
      helperBuild: async () => {
        throw new IosRunError(
          "helper_build_cap",
          "The helper build took longer than 10 minutes and was stopped. Run meyar helper build to see why.",
        );
      },
      helperStart: async () => {
        throw new IosRunError(
          "helper_build_cap",
          "The helper build took longer than 10 minutes and was stopped. Run meyar helper build to see why.",
        );
      },
    });
    const result = await runCli(runArgs(), seamsFor(sim));
    expectRefusedWith(
      result,
      2,
      "The helper build took longer than 10 minutes and was stopped. Run meyar helper build to see why.\n",
    );
    expectNothingChanged(sim);
  });

  it("says the helper did not answer, and that nothing was pressed", async () => {
    writeConfig(configWith(FULL_IOS));
    const sim = simWith({
      helperStart: async () => {
        throw new IosRunError(
          "helper_silent",
          "The helper did not answer within 20 seconds. Its log is at /tmp/meyar/helper.log. Nothing was pressed.",
        );
      },
    });
    const result = await runCli(runArgs(), seamsFor(sim));
    expectRefusedWith(
      result,
      2,
      "The helper did not answer within 20 seconds. Its log is at /tmp/meyar/helper.log. Nothing was pressed.\n",
    );
    expectNothingChanged(sim);
  });

  it("says the Simulator tool was too slow to answer on its first call", async () => {
    writeConfig(configWith(FULL_IOS));
    const sim = simWith({
      devices: async () => {
        throw new IosRunError(
          "simctl_slow",
          "The Simulator tool did not answer within 240 seconds. A freshly started Mac can need several minutes the first time. Run: xcrun simctl list",
        );
      },
    });
    const result = await runCli(runArgs(), seamsFor(sim));
    expectRefusedWith(
      result,
      2,
      "The Simulator tool did not answer within 240 seconds. A freshly started Mac can need several minutes the first time. Run: xcrun simctl list\n",
    );
    expectNothingChanged(sim);
  });
});

describe("meyar run --platform ios: the first problem in the table is the one reported", () => {
  it("reports the missing backend before a missing Xcode", async () => {
    writeConfig(configWith(IOS_BLOCK));
    const sim = simWith({ toolsVersion: async () => null });
    const result = await runCli(runArgs(), seamsFor(sim));
    expect(result.err).toMatch(/^The test backend is not declared\./u);
    expect(result.err.split("\n")).toHaveLength(2);
    expect(result.code).toBe(2);
  });

  it("reports the missing app before a Simulator that is not booted", async () => {
    writeConfig(configWith(`ios:\n${BACKEND_BLOCK}`));
    const sim = simWith({ devices: async () => [] });
    const result = await runCli(runArgs(), seamsFor(sim));
    expect(result.err).toMatch(/^The project does not name the app\./u);
    expect(result.code).toBe(2);
  });

  it("reports the licence before the Simulator", async () => {
    writeConfig(configWith(FULL_IOS));
    const sim = simWith({ licenceAccepted: async () => false, devices: async () => [] });
    const result = await runCli(runArgs(), seamsFor(sim));
    expect(result.err).toMatch(/^The Xcode licence has not been accepted\./mu);
    expect(result.code).toBe(2);
  });
});

describe("meyar run --platform ios: the arguments", () => {
  it("takes no address", async () => {
    writeConfig(configWith(FULL_IOS));
    const sim = simWith();
    const seams = seamsFor(sim);
    const result = await runCli(runArgs(["https://shop.example.com"]), seams);
    expectRefusedWith(result, 2, "An iOS run takes no address. The app is named by ios.app.\n");
    expect(seams.connects).toEqual([]);
    expect(sim.calls).toEqual([]);
  });

  for (const flags of [["--no-sandbox"], ["--headed"], ["--serial", "emulator-5554"]]) {
    it(`refuses ${flags[0]} with a message that says it does not apply to iOS`, async () => {
      writeConfig(configWith(FULL_IOS));
      const sim = simWith();
      const seams = seamsFor(sim);
      const result = await runCli(runArgs(flags), seams);
      expect(result.code).toBe(2);
      expect(result.out).toBe("");
      expect(result.err).toContain(flags[0] as string);
      expect(result.err).toContain("iOS");
      expect(result.err.split("\n")).toHaveLength(2);
      expect(seams.connects).toEqual([]);
      expect(sim.calls).toEqual([]);
    });
  }

  it("parses the iOS run with no address and the platform named", () => {
    expect(parseCommand(["run", "--platform", "ios"])).toMatchObject({
      command: "run",
      args: { platform: "ios" },
    });
  });

  it("leaves the web run unchanged: an address, the web platform and no serial", () => {
    expect(parseCommand(["run", "https://shop.example.com"])).toMatchObject({
      command: "run",
      args: { url: "https://shop.example.com", platform: "web", serial: null, maxMinutes: null },
    });
  });
});

describe("meyar run --platform ios: the terminal summary", () => {
  it("prints the header lines of contracts/config-and-cli.md section 5 before the results", async () => {
    writeConfig(configWith(FULL_IOS));
    const sim = simWith();
    const version = (
      JSON.parse(
        fs.readFileSync(path.join(ROOT, "packages", "checks", "package.json"), "utf8"),
      ) as { version: string }
    ).version;
    const result = await runCli(runArgs(), seamsFor(sim));
    const lines = result.out.split("\n");
    expect(lines[0]).toBe(`Meyar ${version}  platform: ios  app: dev.meyar.demo.store 1.0 (1)`);
    expect(lines[1]).toMatch(
      /^iPhone 17 {2}iOS 26\.0 {2}\d+x\d+ {2}language \S+ {2}text size \S+ {2}appearance \S+$/u,
    );
    expect(lines[2]).toBe("helper: MeyarHelper 0.1.5 (built with Xcode 26.0)");
    expect(lines[3]).toBe(
      "test backend: http://127.0.0.1:4100  (declared by the developer; Meyar does not observe or limit the app's network traffic)",
    );
    expect(lines[4]).toBe("signed in: no");
  });
});

describe("meyar run --platform ios: the journeys", () => {
  it("refuses a journey changed after it was approved, before anything is pressed", async () => {
    const approved = scenarioHash(
      "product-to-checkout",
      [{ verb: "open", target: "meyardemo://product", page: "product", variant: null }],
      "ios",
    );
    writeConfig(configWith(FULL_IOS));
    writeScenarios(
      [
        "version: 1",
        "scenarios:",
        "  - id: product-to-checkout",
        "    title: Product to checkout",
        "    platform: ios",
        "    steps:",
        '      - open: "meyardemo://cart"',
        "        page: product",
        "    approved:",
        "      on: 2026-12-07",
        `      hash: ${approved}`,
        "",
      ].join("\n"),
    );
    const sim = simWith();
    const result = await runCli(runArgs(), seamsFor(sim));
    expectRefusedWith(
      result,
      2,
      "Journey product-to-checkout was changed after it was approved. Run: meyar scenarios approve product-to-checkout --platform ios\n",
    );
    expectNothingChanged(sim);
  });

  it("refuses a journey that uses search, which iOS lacks", async () => {
    writeConfig(configWith(FULL_IOS));
    writeScenarios(
      [
        "version: 1",
        "scenarios:",
        "  - id: search-app",
        "    title: Search the app",
        "    platform: ios",
        "    steps:",
        "      - search: dates",
        "        page: search",
        "",
      ].join("\n"),
    );
    const sim = simWith();
    const result = await runCli(runArgs(), seamsFor(sim));
    expect(result.code).toBe(2);
    expect(result.out).toBe("");
    expect(result.err).toMatch(
      /Journey search-app uses search, which is not available on iOS\.\n$/u,
    );
    expectNothingChanged(sim);
  });

  it("refuses an open step whose slot the ios part of the map does not define", async () => {
    writeConfig(configWith(FULL_IOS));
    const step = {
      verb: "open" as const,
      target: "meyardemo://{missing}",
      page: "home",
      variant: null,
    };
    const hash = scenarioHash("slot-missing", [step], "ios");
    writeScenarios(
      [
        "version: 1",
        "scenarios:",
        "  - id: slot-missing",
        "    title: Opens a slot the map does not define",
        "    platform: ios",
        "    steps:",
        '      - open: "meyardemo://{missing}"',
        "        page: home",
        "    approved:",
        "      on: 2026-12-07",
        `      hash: ${hash}`,
        "",
      ].join("\n"),
    );
    const sim = simWith();
    const result = await runCli(runArgs(), seamsFor(sim));
    expectRefusedWith(
      result,
      2,
      "Journey slot-missing needs the slot missing, which the ios part of the map does not define.\n",
    );
    expectNothingChanged(sim);
  });
});
