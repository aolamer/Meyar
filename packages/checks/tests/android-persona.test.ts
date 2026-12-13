import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ADB_OPERATIONS } from "../src/android/adb.js";
import type { WebPersona } from "../src/browser/persona.js";
import { parseCommand } from "../src/cli/args.js";
import { type Io, main } from "../src/cli/main.js";
import { androidOf, loadConfig, profileOf } from "../src/config/load.js";
import { loadMap } from "../src/map/load.js";
import type { MeyarMap } from "../src/map/schema.js";
import { loadPack } from "../src/pack/load.js";
import { approvePersonas } from "../src/personas/approve.js";
import { PERSONAS_FILE } from "../src/personas/schema.js";
import { esc, renderHtml } from "../src/report/html.js";
import { personaText } from "../src/report/text.js";
import {
  type AdbFactory,
  androidPersonaMismatches,
  verifyAndroidPersona,
} from "../src/run/android.js";
import { runChecks } from "../src/run/run.js";
import { loadApprovedScenarios, type Scenario } from "../src/run/scenario.js";
import type { AndroidEnvironment } from "../src/run/types.js";
import { RunError } from "../src/scan/errors.js";
import { createFakeDevice, expectNoDisallowedCalls, type FakeDevice } from "./support/fake-adb.js";
import { type Graph, loadGraph } from "./support/screens.js";

/**
 * A persona on the Android emulator is read and compared, never set: Meyar reads size, language, font scale and night
 * mode, and refuses before any press when one differs. Nothing here needs an emulator; the fake device answers the reads.
 */

const ROOT = path.resolve(import.meta.dirname, "../../..");
const DEMO = path.join(ROOT, "fixtures", "demo-app");
const PACK = path.join(ROOT, "packs", "sa-commerce");
const JOURNEY = path.join(import.meta.dirname, "fixtures", "android", "journey");
const APP = "dev.meyar.demo.store";
const JOURNEY_ID = "product-to-checkout";
const TODAY = "2026-12-07";

/** The recorded emulator: 1080x2400 physical pixels, en-US, font scale 1, light (`no`). */
const EMULATOR_SIZE = { width: 1080, height: 2400 };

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
  "start",
];
/** The reads an emulator answers before a run: devices, properties, settings, size, night mode, packages. */
const READ_TOKENS = ["devices", "getprop", "settings", "wm", "uimode", "pm", "dumpsys"];

const MATCHING: AndroidEnvironment = {
  serial: "emulator-5554",
  androidRelease: "16",
  sdk: 36,
  screen: { width: 1080, height: 2400 },
  locale: "en-US",
  fontScale: 1,
  nightMode: "no",
  animations: { window: 1, transition: 1, animator: 1 },
};

/** A light English persona at 360x800 at 3x: 1080x2400 physical, the same as the emulator. */
const PHONE: WebPersona = {
  id: "plain-phone",
  screen: { width: 360, height: 800, scale: 3 },
  language: "en",
  textSize: "normal",
  defaultFontPx: 16,
  darkMode: false,
};

const SMALL_PHONE: WebPersona = {
  id: "small-phone",
  screen: { width: 360, height: 640, scale: 2 },
  language: "en",
  textSize: "normal",
  defaultFontPx: 16,
  darkMode: false,
};

/** The reason a persona is refused, as the message the run stops with. */
async function refusalOf(persona: WebPersona, env: AndroidEnvironment): Promise<RunError> {
  try {
    verifyAndroidPersona(persona, env);
  } catch (error) {
    if (error instanceof RunError) return error;
    throw error;
  }
  throw new Error("the persona was accepted");
}

function withoutNightMode(env: AndroidEnvironment): AndroidEnvironment {
  const { nightMode: _ignored, ...rest } = env;
  return rest;
}

describe("the comparison of a persona with the emulator's readings", () => {
  it("accepts a matching persona and states what was verified, with nothing applied", () => {
    expect(androidPersonaMismatches(PHONE, MATCHING)).toEqual([]);
    expect(verifyAndroidPersona(PHONE, MATCHING)).toEqual({
      id: "plain-phone",
      screen: { width: 360, height: 800, scale: 3 },
      language: "en",
      textSize: "normal",
      textSizePixels: null,
      darkMode: false,
      applied: [],
      verified: ["viewport", "language", "dark_mode", "text_size"],
    });
  });

  it("names the size in physical pixels when the screen differs", () => {
    expect(
      androidPersonaMismatches(PHONE, { ...MATCHING, screen: { width: 720, height: 1280 } }),
    ).toEqual([{ condition: "viewport", asked: "1080x2400", read: "720x1280" }]);
  });

  it.each([
    ["only the width", { width: 720, height: 2400 }, "720x2400"],
    ["only the height", { width: 1080, height: 2000 }, "1080x2000"],
    ["the two swapped", { width: 2400, height: 1080 }, "2400x1080"],
  ])("refuses a screen that differs in %s", (_label, screen, read) => {
    expect(androidPersonaMismatches(PHONE, { ...MATCHING, screen })).toEqual([
      { condition: "viewport", asked: "1080x2400", read },
    ]);
  });

  it("names the language when the emulator's locale does not start with the persona's", () => {
    expect(androidPersonaMismatches({ ...PHONE, language: "ar" }, MATCHING)).toEqual([
      { condition: "language", asked: "ar", read: "en-US" },
    ]);
  });

  it("names the text size as the font scale it asks for and the one read", () => {
    expect(
      androidPersonaMismatches({ ...PHONE, textSize: "largest", defaultFontPx: 21 }, MATCHING),
    ).toEqual([{ condition: "text_size", asked: "1.3", read: "1" }]);
  });

  it("names dark mode as dark or light on either side", () => {
    expect(androidPersonaMismatches({ ...PHONE, darkMode: true }, MATCHING)).toEqual([
      { condition: "dark_mode", asked: "dark", read: "light" },
    ]);
    expect(androidPersonaMismatches(PHONE, { ...MATCHING, nightMode: "yes" })).toEqual([
      { condition: "dark_mode", asked: "light", read: "dark" },
    ]);
  });

  it("names every mismatch in one refusal, in the order of the conditions", async () => {
    const error = await refusalOf(
      { ...PHONE, textSize: "largest", defaultFontPx: 21, darkMode: true },
      { ...MATCHING, screen: { width: 720, height: 1280 }, fontScale: 1, nightMode: "auto" },
    );
    expect(error.code).toBe("prerequisite_missing");
    expect(error.message).toBe(
      "The persona plain-phone does not match the emulator: viewport asked 1080x2400, read 720x1280; " +
        "text_size asked 1.3, read 1; dark_mode asked dark, read auto. " +
        "Meyar never changes the emulator: set it to match, then run again. Nothing was pressed.",
    );
  });

  it("refuses a reading that is unknown, for every condition it decides", async () => {
    const unknown: [string, Partial<AndroidEnvironment>, string][] = [
      ["screen", { screen: "unknown" }, "viewport asked 1080x2400, read unknown"],
      ["locale", { locale: "unknown" }, "language asked en, read unknown"],
      ["fontScale", { fontScale: "unknown" }, "text_size asked 1, read unknown"],
      ["nightMode", { nightMode: "unknown" }, "dark_mode asked light, read unknown"],
    ];
    for (const [name, change, text] of unknown) {
      const error = await refusalOf(PHONE, { ...MATCHING, ...change });
      expect(error.message, name).toContain(text);
    }
  });

  it("refuses a missing night mode reading as unknown", async () => {
    const error = await refusalOf(PHONE, withoutNightMode(MATCHING));
    expect(error.message).toContain("dark_mode asked light, read unknown");
  });

  it("refuses an emulator that follows the hour, for a light persona and for a dark one", () => {
    const auto = { ...MATCHING, nightMode: "auto" as const };
    expect(androidPersonaMismatches(PHONE, auto)).toEqual([
      { condition: "dark_mode", asked: "light", read: "auto" },
    ]);
    expect(androidPersonaMismatches({ ...PHONE, darkMode: true }, auto)).toEqual([
      { condition: "dark_mode", asked: "dark", read: "auto" },
    ]);
  });

  it("accepts a font scale within a hundredth and refuses one that is not", () => {
    const largest = { ...PHONE, textSize: "largest" as const, defaultFontPx: 21 };
    expect(androidPersonaMismatches(largest, { ...MATCHING, fontScale: 1.305 })).toEqual([]);
    expect(androidPersonaMismatches(largest, { ...MATCHING, fontScale: 1.32 })).toEqual([
      { condition: "text_size", asked: "1.3", read: "1.32" },
    ]);
  });

  it("rounds the physical size: a width of 391 at 2.5x is 978 pixels", () => {
    const persona: WebPersona = { ...PHONE, screen: { width: 391, height: 800, scale: 2.5 } };
    expect(
      androidPersonaMismatches(persona, { ...MATCHING, screen: { width: 978, height: 2000 } }),
    ).toEqual([]);
    expect(
      androidPersonaMismatches(persona, { ...MATCHING, screen: { width: 977, height: 2000 } }),
    ).toEqual([{ condition: "viewport", asked: "978x2000", read: "977x2000" }]);
  });

  it("states a width of 390 at 2.5x as 975 pixels", () => {
    const persona: WebPersona = { ...PHONE, screen: { width: 390, height: 800, scale: 2.5 } };
    expect(
      androidPersonaMismatches(persona, { ...MATCHING, screen: { width: 975, height: 2000 } }),
    ).toEqual([]);
  });
});

describe("a persona on an Android run, through runChecks, over the fake emulator", () => {
  const config = loadConfig(path.join(DEMO, "meyar.config.yaml"));
  const android = androidOf(config);
  if (android === null || android.app === undefined || android.backend === undefined) {
    throw new Error("the demo config has no complete android block");
  }
  const BACKEND = {
    url: android.backend.url ?? "",
    confirmedNotProduction: android.backend.confirmed_not_production ?? "",
  };
  const pack = loadPack(PACK);
  const map: MeyarMap = loadMap(path.join(DEMO, "meyar.map.json"));
  const journey: readonly Scenario[] = loadApprovedScenarios(
    path.join(DEMO, "meyar.scenarios.yaml"),
    "android",
  ).filter((scenario) => scenario.id === JOURNEY_ID);
  const profile = profileOf(config);
  const graph: Graph = loadGraph(JOURNEY);

  type DeviceOptions = NonNullable<Parameters<typeof createFakeDevice>[1]>;

  /** A run of the journey on a fake emulator of the given options, with the persona when one is given. */
  function startWith(options: { persona?: WebPersona; device?: DeviceOptions }): {
    readonly device: FakeDevice;
    readonly run: ReturnType<typeof runChecks>;
  } {
    const device = createFakeDevice(graph, { displaySize: EMULATOR_SIZE, ...options.device });
    const run = runChecks({
      platform: "android",
      storeUrl: "",
      android: { app: APP, backend: BACKEND, signedIn: false, connect: () => device.adb },
      pack,
      map,
      scenarios: journey,
      profile,
      contact: config.contact ?? null,
      version: "test",
      ...(options.persona === undefined ? {} : { persona: options.persona }),
    });
    return { device, run };
  }

  function expectOnlyReads(device: FakeDevice): void {
    expectNoDisallowedCalls(device);
    for (const call of device.calls) {
      expect(
        call.some((token) => READ_TOKENS.includes(token)),
        call.join(" "),
      ).toBe(true);
    }
    expect(
      device.calls.filter((call) => call.some((token) => CHANGING_TOKENS.includes(token))),
    ).toEqual([]);
  }

  it("runs a matching persona and states it as verified, with nothing applied", async () => {
    const { device, run } = startWith({ persona: PHONE });
    const report = await run;
    expect(report.persona).toEqual({
      id: "plain-phone",
      screen: { width: 360, height: 800, scale: 3 },
      language: "en",
      textSize: "normal",
      textSizePixels: null,
      darkMode: false,
      applied: [],
      verified: ["viewport", "language", "dark_mode", "text_size"],
    });
    expectNoDisallowedCalls(device);
    const html = renderHtml(report, { evidence: new Map(), diff: null });
    const persona = report.persona;
    if (persona === undefined) throw new Error("the report has no persona");
    expect(html).toContain(esc(personaText(persona).en));
  });

  it.each([
    ["the size", SMALL_PHONE, {}, "viewport"],
    ["the language", { ...PHONE, language: "ar" as const }, {}, "language"],
    [
      "the text size",
      { ...PHONE, textSize: "largest" as const, defaultFontPx: 21 },
      {},
      "text_size",
    ],
    ["dark mode on a light emulator", { ...PHONE, darkMode: true }, {}, "dark_mode"],
    ["an emulator that follows the hour", PHONE, { nightMode: "auto" as const }, "dark_mode"],
    [
      "an emulator whose night mode cannot be read",
      PHONE,
      { nightMode: "unreadable" as const },
      "dark_mode",
    ],
  ] as const)(
    "stops before any press when %s differs",
    async (_name, persona, device, condition) => {
      const { device: fake, run } = startWith({ persona, device });
      const error = await run.then(
        () => {
          throw new Error("the run was not refused");
        },
        (caught: unknown) => caught,
      );
      expect(error).toBeInstanceOf(RunError);
      expect((error as RunError).code).toBe("prerequisite_missing");
      expect((error as RunError).message).toContain(`${condition} asked`);
      expectOnlyReads(fake);
    },
  );

  it("exposes no setter on the device but the debug log's, which the constitution names (9.0.0)", () => {
    const device = createFakeDevice(graph, { displaySize: EMULATOR_SIZE });
    expect(Object.keys(device.adb).sort()).toEqual([...ADB_OPERATIONS].sort());
    // The one setter: the three Firebase debug properties, set for the run and restored after it (spec 008, T042).
    expect(Object.keys(device.adb).filter((name) => /^(set|put)[A-Z]/u.test(name))).toEqual([
      "setDebugProperty",
    ]);
  });

  it("leaves a run with no persona with no persona key in its report", async () => {
    const { device, run } = startWith({});
    const report = await run;
    expect("persona" in report).toBe(false);
    expectNoDisallowedCalls(device);
  });
});

describe("meyar run --platform android --persona through the CLI", () => {
  let before: string;
  let root: string;
  let connects: number;

  beforeEach(() => {
    before = process.cwd();
    root = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-android-persona-"));
    process.chdir(root);
    connects = 0;
    fs.copyFileSync(path.join(DEMO, "meyar.map.json"), path.join(root, "meyar.map.json"));
    fs.writeFileSync(
      path.join(root, "meyar.config.yaml"),
      `version: 1\nmode: builder\ncountries: [SA]\nlanguages: [ar]\nstage: pre_launch\nandroid:\n  app: ${APP}\n  backend:\n    url: http://10.0.2.2:4100\n    confirmed_not_production: 2026-12-06\n`,
    );
    fs.writeFileSync(path.join(root, "meyar.scenarios.yaml"), journeyOnly());
    fs.writeFileSync(
      PERSONAS_FILE,
      "version: 1\npersonas:\n  - id: plain-phone\n    title: Plain phone\n    screen: phone\n    language: en\n    text_size: normal\n    dark_mode: false\n",
    );
  });

  afterEach(() => {
    process.chdir(before);
    fs.rmSync(root, { recursive: true, force: true });
  });

  /** The demo's scenarios file with the one journey the run uses: its approval is per journey, so the text is kept as it is. */
  function journeyOnly(): string {
    const text = fs.readFileSync(path.join(DEMO, "meyar.scenarios.yaml"), "utf8");
    const [head = "", ...entries] = text.split(/\n(?=\s{2}- id: )/u);
    const kept = entries.find((entry) => entry.startsWith(`  - id: ${JOURNEY_ID}\n`));
    if (kept === undefined) throw new Error(`the demo scenarios have no ${JOURNEY_ID}`);
    return `${head}\n${kept}`;
  }

  async function cli(
    argv: readonly string[],
    device: FakeDevice,
  ): Promise<{ code: number; out: string; err: string }> {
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
    const connect: AdbFactory = () => {
      connects += 1;
      return device.adb;
    };
    const code = await main(argv, io, { connect });
    return { code, out, err };
  }

  function runArgs(): string[] {
    return [
      "run",
      "--platform",
      "android",
      "--config",
      path.join(root, "meyar.config.yaml"),
      "--map",
      path.join(root, "meyar.map.json"),
      "--scenarios",
      path.join(root, "meyar.scenarios.yaml"),
      "--persona",
      "plain-phone",
      "--all",
    ];
  }

  it("refuses an unapproved persona before the emulator is touched, and names the approval", async () => {
    const device = createFakeDevice(loadGraph(JOURNEY), { displaySize: EMULATOR_SIZE });
    const result = await cli(runArgs(), device);
    expect(result.code).toBe(2);
    expect(result.err).toContain("meyar personas approve plain-phone");
    expect(connects).toBe(0);
  });

  it("runs an approved matching persona and prints its line", async () => {
    await approvePersonas(PERSONAS_FILE, ["plain-phone"], TODAY);
    const device = createFakeDevice(loadGraph(JOURNEY), { displaySize: EMULATOR_SIZE });
    const result = await cli(runArgs(), device);
    expect(result.code).not.toBe(2);
    expect(result.out).toContain("Persona plain-phone: screen 360x800 at 3x");
    expect(connects).toBeGreaterThan(0);
  });
});

describe("the Android persona in the command line", () => {
  it("takes a persona id for an Android run", () => {
    const parsed = parseCommand(["run", "--platform", "android", "--persona", "small-phone"]);
    if (parsed.command !== "run") throw new Error(`parsed as ${parsed.command}`);
    expect(parsed.args.persona).toBe("small-phone");
  });
});
