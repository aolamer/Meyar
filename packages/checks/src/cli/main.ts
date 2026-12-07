#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import { fileURLToPath } from "node:url";
import type { ModelClient } from "../ai/client/client.js";
import type { AiSettings } from "../ai/types.js";
import { PreflightError } from "../android/device.js";
import type { WebPersona } from "../browser/persona.js";
import { detectProject } from "../config/detect.js";
import { type Answers, buildConfig, interview, type Preset, renderConfig } from "../config/init.js";
import type { startDashboard } from "../dashboard/server.js";
import { FileError } from "../files.js";
import { loadMap } from "../map/load.js";
import { resolvePackReference } from "../pack/bundled.js";
import { loadPack } from "../pack/load.js";
import { loadPersonas, requireApprovedPersona } from "../personas/load.js";
import { PERSONAS_FILE } from "../personas/schema.js";
import { TEXT_SIZE_PIXELS } from "../personas/screens.js";
import { PRODUCT_NAME } from "../product.js";
import { diffReports } from "../report/diff.js";
import { readPrevious, type WrittenReports, writeReports } from "../report/write.js";
import type { AdbFactory } from "../run/android.js";
import { runChecks } from "../run/run.js";
import { loadApprovedScenarios } from "../run/scenario.js";
import { checkAndroidMap, checkMap, inspectAndroid, inspectStore } from "../run/tools.js";
import type { RunReport } from "../run/types.js";
import { RunError } from "../scan/errors.js";
import { runAi } from "./ai.js";
import {
  type AndroidToolArgs,
  HELP_TEXT,
  type InitArgs,
  type InspectArgs,
  type MapCheckArgs,
  parseCommand,
  type RunArgs,
} from "./args.js";
import { runDashboard } from "./dashboard.js";
import { formatMapCheck, formatReport } from "./format.js";
import type { Io } from "./io.js";
import { serveMcp } from "./mcp.js";
import { packCheck } from "./pack.js";
import { runPersonas } from "./personas.js";
import { runProposals } from "./proposals.js";
import { fillAndroidSlots, resolveAndroidRun, resolveRun } from "./resolve.js";
import { runRules } from "./rules.js";
import { runScenarios } from "./scenarios.js";
import { runSkill } from "./skill.js";

export type { Io } from "./io.js";

function packageVersion(): string {
  const file = path.join(import.meta.dirname, "..", "..", "package.json");
  const data = JSON.parse(fs.readFileSync(file, "utf8")) as { version?: unknown };
  return typeof data.version === "string" ? data.version : "0.0.0";
}

async function inspect(args: InspectArgs, io: Io): Promise<number> {
  const common = {
    storeUrl: args.url,
    version: packageVersion(),
    maxMinutes: args.maxMinutes ?? undefined,
    sandbox: args.sandbox,
    headed: args.headed,
  };
  if (args.scenario === null || args.pack === null) {
    io.out(await inspectStore(common));
    return 0;
  }
  const pack = loadPack(resolvePackReference(args.pack));
  const map = loadMap(path.resolve(args.map));
  const scenario = loadApprovedScenarios(path.resolve(args.scenarios)).find(
    (candidate) => candidate.id === args.scenario,
  );
  if (scenario === undefined) {
    io.err("That scenario is not in the scenarios file.\n");
    return 2;
  }
  io.out(
    await inspectStore({
      ...common,
      journey: { scenario, pack, map, steps: args.steps ?? undefined },
    }),
  );
  return 0;
}

/** `meyar inspect --platform android`: the outline of the screen now in front, or of the one a link opens. Presses nothing. */
async function inspectOnAndroid(args: AndroidToolArgs, io: Io, deps: MainDeps): Promise<number> {
  const { map, android } = resolveAndroidRun(args, process.cwd(), { mapOptional: true });
  io.out(
    await inspectAndroid({ android: { ...android, connect: deps.connect }, map, open: args.open }),
  );
  return 0;
}

/** `meyar map-check --platform android`: the approved Android journeys, with an outlined photo of every mapped element. */
async function mapCheckOnAndroid(args: AndroidToolArgs, io: Io, deps: MainDeps): Promise<number> {
  const { pack, map, android, config } = resolveAndroidRun(args);
  const scenarios = fillAndroidSlots(
    loadApprovedScenarios(path.resolve(args.scenarios), "android"),
    map,
  );
  const checks = await checkAndroidMap({
    android: { ...android, connect: deps.connect },
    pack,
    map,
    scenarios,
    contact: config?.contact ?? null,
    outDir: args.out,
    maxMinutes: args.maxMinutes ?? undefined,
  });
  io.out(
    args.json ? `${JSON.stringify(checks, null, 2)}\n` : formatMapCheck(checks, pack.currency),
  );
  return checks.some((check) => check.status === "stale") ? 1 : 0;
}

async function mapCheck(args: MapCheckArgs, io: Io): Promise<number> {
  const pack = loadPack(resolvePackReference(args.pack));
  const map = loadMap(path.resolve(args.map));
  const scenarios = loadApprovedScenarios(path.resolve(args.scenarios));
  const checks = await checkMap({
    storeUrl: args.url,
    version: packageVersion(),
    maxMinutes: args.maxMinutes ?? undefined,
    sandbox: args.sandbox,
    headed: args.headed,
    pack,
    map,
    scenarios,
    outDir: args.out,
  });
  io.out(
    args.json ? `${JSON.stringify(checks, null, 2)}\n` : formatMapCheck(checks, pack.currency),
  );
  return checks.some((check) => check.status === "stale") ? 1 : 0;
}

function presetOf(args: InitArgs): Preset {
  const preset: { -readonly [K in keyof Answers]?: Answers[K] } = {};
  if (args.mode !== null) preset.mode = args.mode;
  if (args.url !== null) preset.url = args.url;
  if (args.countries !== null) preset.countries = args.countries;
  if (args.customer !== null) preset.customerType = args.customer;
  if (args.languages !== null) preset.languages = args.languages;
  if (args.payments !== null) preset.paymentMethods = args.payments;
  if (args.stage !== null) preset.stage = args.stage;
  if (args.vatRegistered !== null) preset.vatRegistered = args.vatRegistered;
  if (args.confirmPermission) preset.permissionConfirmed = true;
  return preset;
}

/** Writes meyar.config.yaml after at most eight questions; --defaults asks none. */
async function init(args: InitArgs, io: Io): Promise<number> {
  const file = path.resolve(args.out);
  if (fs.existsSync(file) && !args.force) {
    io.err(`${args.out} already exists. Edit it, or run meyar init --force to ask again.\n`);
    return 2;
  }
  const detected = detectProject(args.dir);
  const ask = args.defaults ? null : (io.ask ?? null);
  const answers = await interview(detected, presetOf(args), ask);
  const today = new Date().toISOString().slice(0, 10);
  const config = buildConfig(answers, today);
  fs.writeFileSync(file, renderConfig(config, detected));
  io.out(
    `Wrote ${args.out}.${
      detected.filesScanned > 0
        ? ` Looked at ${detected.filesScanned} project files; nothing left this machine.`
        : ""
    }\nNext: meyar run${config.target?.url === undefined ? " <address>" : ""}\n`,
  );
  return 0;
}

/** The seams a test passes in: the sink an Android run talks to. The real run passes nothing. */
export interface MainDeps {
  readonly connect?: AdbFactory;
  /** The model client the AI layer uses; tests pass a stand-in. The real run uses createModelClient. */
  readonly makeAiClient?: (settings: AiSettings, readKey: () => string | null) => ModelClient;
  /** The dashboard's server; tests pass a stand-in that does not listen. The real command uses startDashboard. */
  readonly startDashboard?: typeof startDashboard;
  /** The date `meyar ai measure` is dated with (YYYY-MM-DD); tests set it. The real run passes nothing. */
  readonly today?: string;
}

/** Writes the report folder and prints the summary of a run; returns its exit code. Shared by the web and Android runs. */
async function finishRun(
  args: RunArgs,
  io: Io,
  report: RunReport,
  reportDir: string | null,
  previous: ReturnType<typeof readPrevious>,
): Promise<number> {
  let diff = previous === null ? null : diffReports(previous, report);
  let written: WrittenReports | null = null;
  if (reportDir !== null) {
    written = await writeReports(reportDir, report, previous);
    diff = written.diff;
  }
  io.out(
    args.json
      ? `${JSON.stringify(report, null, 2)}\n`
      : `${formatReport(report, diff)}${written === null ? "" : `Report: ${written.html}\n`}`,
  );
  return report.counts.fail > 0 ? 1 : 0;
}

/** The report folder of a run, or null when nothing is written. */
function reportDirOf(args: RunArgs): string | null {
  return args.reportDir === null ? null : path.resolve(args.reportDir);
}

/** The earlier report, read before this run replaces anything in the folder. */
function previousOf(args: RunArgs, reportDir: string | null): ReturnType<typeof readPrevious> {
  if (args.previous !== null) return readPrevious(".", args.previous);
  return reportDir === null ? null : readPrevious(reportDir, null);
}

/** The approved persona a web run sets the browser from. A persona that is missing, unapproved or changed is refused here. */
function webPersonaOf(id: string): WebPersona {
  const file = path.resolve(PERSONAS_FILE);
  const persona = requireApprovedPersona(loadPersonas(file), id, file);
  return {
    id: persona.id,
    screen: {
      width: persona.screen.width,
      height: persona.screen.height,
      scale: persona.screen.scale,
    },
    language: persona.language,
    textSize: persona.text_size,
    defaultFontPx: TEXT_SIZE_PIXELS[persona.text_size],
    darkMode: persona.dark_mode,
  };
}

/** `meyar run --platform android`: the journeys approved for Android, against the emulator; takes no address. */
async function runAndroid(args: RunArgs, io: Io, deps: MainDeps): Promise<number> {
  // An unapproved or changed persona stops the run here, before the emulator is touched.
  const persona = args.persona === null ? null : webPersonaOf(args.persona);
  const { pack, profile, config, map, android } = resolveAndroidRun(args);
  const scenarios = fillAndroidSlots(
    loadApprovedScenarios(path.resolve(args.scenarios), "android"),
    map,
  );
  const reportDir = reportDirOf(args);
  const previous = previousOf(args, reportDir);
  const report = await runChecks({
    platform: "android",
    storeUrl: "",
    android: { ...android, connect: deps.connect },
    evidenceDir: reportDir ?? undefined,
    pack,
    map,
    scenarios,
    profile,
    contact: config?.contact ?? null,
    version: packageVersion(),
    maxMinutes: args.maxMinutes ?? undefined,
    ...(persona === null ? {} : { persona }),
  });
  return finishRun(args, io, report, reportDir, previous);
}

/** Runs the command and returns the exit code: 0 nothing failed, 1 a rule failed, 2 it could not start. */
export async function main(argv: readonly string[], io: Io, deps: MainDeps = {}): Promise<number> {
  const command = parseCommand(argv);
  if (command.command === "help") {
    io.out(HELP_TEXT);
    return 0;
  }
  if (command.command === "version") {
    io.out(`${PRODUCT_NAME} ${packageVersion()}\n`);
    return 0;
  }
  if (command.command === "error") {
    io.err(`${command.message}\n`);
    return 2;
  }

  try {
    if (command.command === "inspect") return await inspect(command.args, io);
    if (command.command === "map-check") return await mapCheck(command.args, io);
    if (command.command === "android-inspect")
      return await inspectOnAndroid(command.args, io, deps);
    if (command.command === "android-map-check") {
      return await mapCheckOnAndroid(command.args, io, deps);
    }
    if (command.command === "init") return await init(command.args, io);
    if (command.command === "scenarios") return await runScenarios(command.args, io);
    if (command.command === "pack-check") return packCheck(command.args, io);
    if (command.command === "skill") return runSkill(command.args, io);
    if (command.command === "ai") {
      return await runAi(command.args, io, {
        makeAiClient: deps.makeAiClient,
        layerVersion: packageVersion(),
        today: deps.today,
      });
    }
    if (command.command === "proposals") return await runProposals(command.args, io);
    if (command.command === "rules") return await runRules(command.args, io);
    if (command.command === "personas") return await runPersonas(command.args, io);
    if (command.command === "dashboard") {
      return await runDashboard(command.args, io, { startDashboard: deps.startDashboard });
    }
    if (command.command === "mcp") {
      return await serveMcp(command.args, {
        input: process.stdin,
        output: process.stdout,
        version: packageVersion(),
        run: async (argv) => {
          let out = "";
          let err = "";
          const code = await main(argv, {
            out: (text) => {
              out += text;
            },
            err: (text) => {
              err += text;
            },
          });
          return { code, out, err };
        },
      });
    }
    const { args } = command;
    if (args.platform === "android") return await runAndroid(args, io, deps);
    // An unapproved or changed persona stops the run here, before the project or the browser is touched.
    const persona = args.persona === null ? null : webPersonaOf(args.persona);
    const { url, pack, profile, config } = resolveRun(args);
    const map = loadMap(path.resolve(args.map));
    const scenarios = loadApprovedScenarios(path.resolve(args.scenarios));
    const reportDir = reportDirOf(args);
    // The earlier report is read before this run replaces anything in the folder.
    const previous = previousOf(args, reportDir);
    const report = await runChecks({
      evidenceDir: reportDir ?? undefined,
      storeUrl: url,
      pack,
      map,
      scenarios,
      profile,
      contact: config?.contact ?? null,
      version: packageVersion(),
      maxMinutes: args.maxMinutes ?? undefined,
      sandbox: args.sandbox,
      headed: args.headed,
      ...(persona === null ? {} : { persona }),
    });
    return finishRun(args, io, report, reportDir, previous);
  } catch (error) {
    if (
      error instanceof FileError ||
      error instanceof RunError ||
      error instanceof PreflightError
    ) {
      io.err(`${error.message}\n`);
      return 2;
    }
    io.err(
      "Meyar stopped on an unexpected error. Run again; if it repeats, report it with the command you ran.\n",
    );
    return 2;
  }
}

/**
 * True when this file is the program being run. npm starts a package's command through a link
 * (node_modules/.bin/meyar), so the two paths are compared after following links.
 */
function isEntryPoint(): boolean {
  const entry = process.argv[1];
  if (entry === undefined) return false;
  try {
    return fs.realpathSync(entry) === fs.realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isEntryPoint()) {
  // The question reader is made only when a command asks something: `meyar mcp` owns standard input.
  const reader: { lines: readline.Interface | null; closed: boolean } = {
    lines: null,
    closed: false,
  };
  process.exitCode = await main(process.argv.slice(2), {
    out: (text) => process.stdout.write(text),
    err: (text) => process.stderr.write(text),
    ask: (prompt) =>
      new Promise((resolve) => {
        if (reader.lines === null) {
          reader.lines = readline.createInterface({ input: process.stdin, output: process.stderr });
          reader.lines.once("close", () => {
            reader.closed = true;
          });
        }
        // Once input has ended nobody can answer: an empty answer takes the default.
        if (reader.closed) return resolve("");
        reader.lines.question(prompt, resolve);
        reader.lines.once("close", () => resolve(""));
      }),
  });
  reader.lines?.close();
}
