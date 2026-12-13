import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { parseCommand } from "../src/cli/args.js";
import { type Io, main } from "../src/cli/main.js";
import type { Sim } from "../src/ios/types.js";
import { approvePersonas } from "../src/personas/approve.js";
import { PERSONAS_FILE } from "../src/personas/schema.js";
import { scenarioHash } from "../src/run/scenario.js";
import { FakeSim } from "./support/fake-sim.js";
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

/**
 * `meyar run --platform ios --persona <id>` over the fake Simulator. The fake is an iPhone 17 with the default text size,
 * light appearance and the language `en`. A persona is read and compared, never set: a difference exits 2 with the
 * message of contracts/config-and-cli.md section 4, and nothing is pressed or launched.
 */

const ROOT = path.resolve(import.meta.dirname, "..", "..", "..");
const DEMO = path.join(ROOT, "fixtures", "demo-app");
const GRAPH: IosGraph = loadIosGraph(path.join(IOS_FIXTURES, "product-to-cart"));
const TODAY = "2026-12-07";

const IOS_BLOCK = "ios:\n  app: dev.meyar.demo.store\n";
const BACKEND_BLOCK =
  "  backend:\n    url: http://127.0.0.1:4100\n    confirmed_not_production: 2026-12-07\n";
const FULL_IOS = `${IOS_BLOCK}${BACKEND_BLOCK}  url_schemes: [meyardemo]\n`;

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

const PERSONA_FILE_TEXT = `version: 1
personas:
  - id: ios-largest
    title: Largest text on a phone
    screen: phone
    language: en
    text_size: largest
    dark_mode: false
  - id: ios-tablet
    title: Tablet on an iPhone
    screen: tablet
    language: en
    text_size: normal
    dark_mode: false
`;

let dir: string;
let before: string;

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
  before = process.cwd();
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-cli-run-persona-ios-"));
  // The personas file is read from the working folder, as the web and Android persona tests read it.
  process.chdir(dir);
  fs.copyFileSync(path.join(DEMO, "meyar.map.json"), path.join(dir, "meyar.map.json"));
  fs.writeFileSync(path.join(dir, "meyar.scenarios.yaml"), approvedIosJourney());
  fs.writeFileSync(PERSONAS_FILE, PERSONA_FILE_TEXT);
  fs.writeFileSync(
    path.join(dir, "meyar.config.yaml"),
    `version: 1\nmode: builder\ncountries: [SA]\nlanguages: [ar]\nstage: pre_launch\n${FULL_IOS}`,
  );
});

afterEach(() => {
  process.chdir(before);
  fs.rmSync(dir, { recursive: true, force: true });
});

interface Outcome {
  readonly code: number;
  readonly out: string;
  readonly err: string;
}

async function runCli(argv: readonly string[], sim: Sim): Promise<Outcome> {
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
  const code = await main(argv, io, {
    iosConnect: () => sim,
    platform: "darwin",
  });
  return { code, out, err };
}

/** The iOS run's arguments, with every file named in the temporary project, and the persona flag. */
function runArgs(persona: string): string[] {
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
    "--persona",
    persona,
    "--all",
  ];
}

/** A run that stopped before anything changed on the Simulator: no tap, no launch, no helper, no link. */
function expectNothingChanged(sim: FakeSim): void {
  const changed = sim.calls.filter((call) => CHANGING_OPERATIONS.includes(call.operation));
  expect(changed.map((call) => call.operation)).toEqual([]);
  expect(sim.pressCount()).toBe(0);
}

describe("meyar run --platform ios --persona", () => {
  it("parses the persona id on an iOS run", () => {
    const parsed = parseCommand(runArgs("ios-largest"));
    expect(parsed.command).toBe("run");
    if (parsed.command !== "run") throw new Error(`parsed as ${parsed.command}`);
    expect(parsed.args.persona).toBe("ios-largest");
    expect(parsed.args.platform).toBe("ios");
  });

  it("keeps the persona flag for a web run: it names the persona that sets the browser", () => {
    const parsed = parseCommand(["run", "https://store.example.test", "--persona", "ios-largest"]);
    if (parsed.command !== "run") throw new Error(`parsed as ${parsed.command}`);
    expect(parsed.args.persona).toBe("ios-largest");
    expect(parsed.args.platform).toBe("web");
  });

  it("refuses an id the personas file does not have, before the Simulator is touched", async () => {
    const sim = new FakeSim(GRAPH);
    const result = await runCli(runArgs("ghost"), sim);
    expect(result.code).toBe(2);
    expect(result.err).toContain("no persona ghost");
    expect(sim.calls).toEqual([]);
  });

  it("refuses an unapproved persona until it is approved, and names meyar personas approve", async () => {
    const sim = new FakeSim(GRAPH);
    const result = await runCli(runArgs("ios-largest"), sim);
    expect(result.code).toBe(2);
    expect(result.err).toContain("persona ios-largest is not approved");
    expect(result.err).toContain("meyar personas approve ios-largest");
    expect(sim.calls).toEqual([]);
  });

  it("refuses an edited persona until it is approved again", async () => {
    await approvePersonas(PERSONAS_FILE, ["ios-largest"], TODAY);
    fs.writeFileSync(
      PERSONAS_FILE,
      fs.readFileSync(PERSONAS_FILE, "utf8").replace("text_size: largest", "text_size: large"),
    );
    const sim = new FakeSim(GRAPH);
    const result = await runCli(runArgs("ios-largest"), sim);
    expect(result.code).toBe(2);
    expect(result.err).toContain("was changed after it was approved");
    expect(result.err).toContain("meyar personas approve ios-largest");
    expect(sim.calls).toEqual([]);
  });

  it("exits 2 with the exact message when the Simulator's text size is not the persona's", async () => {
    await approvePersonas(PERSONAS_FILE, ["ios-largest"], TODAY);
    const sim = new FakeSim(GRAPH);
    const result = await runCli(runArgs("ios-largest"), sim);
    expectRefusedWith(
      result,
      2,
      "The persona ios-largest does not match the Simulator: text_size asked extra-extra-extra-large, read large. Meyar never changes the Simulator: set it to match, then run again. Nothing was pressed.\n",
    );
    expectNothingChanged(sim);
  });

  it("names the screen and the class of a tablet persona on the iPhone, and presses nothing", async () => {
    await approvePersonas(PERSONAS_FILE, ["ios-tablet"], TODAY);
    const sim = new FakeSim(GRAPH);
    const result = await runCli(runArgs("ios-tablet"), sim);
    expectRefusedWith(
      result,
      2,
      `The persona ios-tablet does not match the Simulator: viewport asked 820x1180@2 (tablet), read 402x874@3 (phone). Meyar never changes the Simulator: set it to match, then run again. Nothing was pressed.\n`,
    );
    expect(sim.calls.some((call) => call.operation === "helperStart")).toBe(false);
    expect(sim.calls.every((call) => call.operation !== "launchApp")).toBe(true);
    expectNothingChanged(sim);
  });
});
