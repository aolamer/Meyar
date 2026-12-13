#!/usr/bin/env node
import "./require-node.js";

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { ModelClient } from "../ai/client/client.js";
import type { AiSettings } from "../ai/types.js";
import { PreflightError } from "../android/device.js";
import { cleanText } from "../android/outline.js";
import type { WebPersona } from "../browser/persona.js";
import { ScreenshotSaver } from "../browser/screenshot.js";
import { commandName, withCommandName } from "../command-name.js";
import { detectProject } from "../config/detect.js";
import {
  type AreasOf,
  buildConfig,
  interview,
  openQuestions,
  type Preset,
  questionsText,
  renderConfig,
} from "../config/init.js";
import { DEFAULT_CONFIG_FILE, loadConfig } from "../config/load.js";
import type { ConfigFile, Contact } from "../config/schema.js";
import type { startDashboard } from "../dashboard/server.js";
import { entryStepsBeside } from "../entry/load.js";
import type { EntryPlan } from "../entry/plan.js";
import { FileError } from "../files.js";
import { stopOnInterrupt } from "../ios/interrupt.js";
import { IosSurface } from "../ios/session.js";
import { IosRunError, notMacosError, type Sim } from "../ios/types.js";
import { checkPageElements, type ElementCheck } from "../map/check.js";
import { formatAndroidOutline } from "../map/inspect.js";
import { loadMap } from "../map/load.js";
import type { MeyarMap } from "../map/schema.js";
import { areasOf } from "../pack/areas.js";
import { bundledPackIds, bundledPacksDir } from "../pack/bundled.js";
import { type LoadedPack, loadPack } from "../pack/load.js";
import { loadPersonas, requireApprovedPersona } from "../personas/load.js";
import { PERSONAS_FILE } from "../personas/schema.js";
import { type ScreenPresetName, TEXT_SIZE_PIXELS } from "../personas/screens.js";
import { PRODUCT_NAME } from "../product.js";
import type { Platform } from "../profile.js";
import { diffReports } from "../report/diff.js";
import type { SignalsFile } from "../report/signals-file.js";
import { readPrevious, type WrittenReports, writeReports } from "../report/write.js";
import type { PublicAddressPolicy } from "../research/address-policy.js";
import type { ConfirmationState } from "../research/confirmation.js";
import { RUN_RESEARCH_INSTEAD } from "../research/text.js";
import type { AdbFactory } from "../run/android.js";
import { type ResolvedChoice, unmappedSteps } from "../run/choice.js";
import {
  DEFAULT_IOS_MAX_MINUTES,
  type IosRunOptions,
  iosMapView,
  openIosSurface,
  preflightIos,
} from "../run/ios.js";
import { type RunTracking, runChecks, runChecksWithSignals } from "../run/run.js";
import { runScenario } from "../run/runner.js";
import type { Scenario } from "../run/scenario.js";
import {
  approvalStatus,
  loadApprovedScenarios,
  loadScenarios,
  readOnlyLeftOut,
  readOnlyWalk,
  requireApproved,
  requireRunnable,
  withoutOrderJourneys,
} from "../run/scenario.js";
import {
  checkAndroidMap,
  checkMap,
  emptyOutlineNote,
  inspectAndroid,
  inspectCover,
  inspectStore,
  movingNote,
} from "../run/tools.js";
import type { MapApproval, RunReport } from "../run/types.js";
import { RunError } from "../scan/errors.js";
import { mapAcceptance } from "../setup/accept.js";
import type { proposeSetup } from "../setup/propose.js";
import { reachability } from "../signals/plan.js";
import { runAi } from "./ai.js";
import {
  type AppToolArgs,
  HELP_TEXT,
  type InitArgs,
  type InspectArgs,
  type MapCheckArgs,
  parseCommand,
  type RunArgs,
} from "./args.js";
import { createAsker } from "./ask.js";
import type { RunBackend } from "./backend.js";
import { chooseForRun } from "./choice.js";
import { runDashboard } from "./dashboard.js";
import { exploreCommand } from "./explore.js";
import { formatMapCheck, formatReport } from "./format.js";
import { runHelperBuild } from "./helper.js";
import type { Io } from "./io.js";
import { runMapAccept } from "./map-accept.js";
import { serveMcp } from "./mcp.js";
import { runOrders } from "./orders.js";
import { packCheck } from "./pack.js";
import { runPersonas } from "./personas.js";
import { runProposals } from "./proposals.js";
import { runResearchCommand } from "./research.js";
import {
  addressOf,
  fillAndroidSlots,
  fillIosSlots,
  NO_PROFILE_NOTICE,
  type ResolvedProject,
  resolveAndroidRun,
  resolveIosRun,
  resolveProject,
  unconfirmedForRun,
} from "./resolve.js";
import { runRules } from "./rules.js";
import { planForRun } from "./run-plan.js";
import { runScenarios } from "./scenarios.js";
import { setupCommand } from "./setup.js";
import { runSkill } from "./skill.js";
import { trackingCheck, trackingPropose } from "./tracking.js";
import { runWatch } from "./watch.js";

export type { Io } from "./io.js";

function packageVersion(): string {
  const file = path.join(import.meta.dirname, "..", "..", "package.json");
  const data = JSON.parse(fs.readFileSync(file, "utf8")) as { version?: unknown };
  return typeof data.version === "string" ? data.version : "0.0.0";
}

/** The project's config, or null when there is none or it cannot be read; nothing is said about it here. */
function readableConfig(configOption: string | null): ConfigFile | null {
  const file = path.resolve(process.cwd(), configOption ?? DEFAULT_CONFIG_FILE);
  try {
    return fs.existsSync(file) ? loadConfig(file) : null;
  } catch {
    return null;
  }
}

/**
 * The words that stop a run in a research-mode project, in the project's language, or null when the
 * project is not research. A config that cannot be read here is left to the run's own resolver,
 * which reports it with the file named.
 */
function researchModeNotice(configOption: string | null): string | null {
  const config = readableConfig(configOption);
  if (config?.mode !== "research") return null;
  return RUN_RESEARCH_INSTEAD[config.languages?.[0] === "ar" ? "ar" : "en"];
}

/**
 * How the map was approved, as the report states it (FR-027). The state is read from the stamp as the map is now.
 * It is handed to the run as an option: the run does not import the setup code.
 */
function mapApprovalOf(map: MeyarMap): MapApproval {
  const state = mapAcceptance(map);
  if (state === "none" || map.accepted === undefined) return { state: null, how: null, on: null };
  return { state, how: map.accepted.how, on: map.accepted.on };
}

/**
 * The project's entry steps and its first language, for a command that opens the store to look. An invalid entry file
 * stops the command with its message before any page is opened.
 */
function entryPlanOf(args: { readonly map: string; readonly config: string | null }): EntryPlan {
  return {
    steps: entryStepsBeside(args.map),
    language: readableConfig(args.config)?.languages?.[0] ?? null,
  };
}

/**
 * The rule pack of a command that only looks, with the project's own elements and rules added (spec 010, FR-068): the
 * pack --pack names, else the one the project's config names or its countries need.
 */
function packOf(args: {
  readonly pack: string | null;
  readonly config: string | null;
}): LoadedPack {
  return resolveProject({
    config: args.config,
    pack: args.pack,
    countries: null,
    stage: null,
    flags: [],
    noTracking: true,
  }).pack;
}

async function inspect(args: InspectArgs, io: Io): Promise<number> {
  const common = {
    storeUrl: args.url,
    version: packageVersion(),
    maxMinutes: args.maxMinutes ?? undefined,
    sandbox: args.sandbox,
    headed: args.headed,
  };
  if (args.cover) {
    io.out(await inspectCover(common));
    return 0;
  }
  if (args.scenario === null) {
    const entry = entryPlanOf(args);
    const reading = await inspectStore({ ...common, entry });
    io.out(reading.text);
    if (reading.covered) {
      io.err(
        "Something covers this page. To see only what covers it: meyar inspect <address> --cover\n",
      );
    }
    return 0;
  }
  const pack = packOf(args);
  const map = loadMap(path.resolve(args.map));
  const scenario = loadApprovedScenarios(path.resolve(args.scenarios)).find(
    (candidate) => candidate.id === args.scenario,
  );
  if (scenario === undefined) {
    io.err("That scenario is not in the scenarios file.\n");
    return 2;
  }
  const entry = entryPlanOf(args);
  const reading = await inspectStore({
    ...common,
    entry,
    journey: { scenario, pack, map, steps: args.steps ?? undefined },
  });
  io.out(reading.text);
  return 0;
}

/** `meyar inspect --platform android|ios`: the outline of the screen now in front, or of the one a link opens. Presses nothing. */
async function inspectOnApp(args: AppToolArgs, io: Io, deps: MainDeps): Promise<number> {
  if (args.platform === "ios") return await inspectOnIos(args, io, deps);
  return await inspectOnAndroid(args, io, deps);
}

/** `meyar map-check --platform android|ios`: the approved journeys, with an outlined photo of every mapped element. */
async function mapCheckOnApp(args: AppToolArgs, io: Io, deps: MainDeps): Promise<number> {
  if (args.platform === "ios") return await mapCheckOnIos(args, io, deps);
  return await mapCheckOnAndroid(args, io, deps);
}

async function inspectOnAndroid(args: AppToolArgs, io: Io, deps: MainDeps): Promise<number> {
  const { map, android } = resolveAndroidRun(args, process.cwd(), {
    mapOptional: true,
    forRun: false,
  });
  io.out(
    await inspectAndroid({ android: { ...android, connect: deps.connect }, map, open: args.open }),
  );
  return 0;
}

/**
 * The journeys a map check walks. On a production backend at the read-only level, a journey with a step that adds,
 * saves or sends is left out and named: the map check presses what the journeys press, as a run does.
 */
function mapCheckWalk(scenarios: Scenario[], backend: RunBackend | undefined, io: Io): Scenario[] {
  if (backend?.kind !== "production" || backend.scope !== "read_only") return scenarios;
  const { walk, left } = readOnlyWalk(scenarios);
  for (const violation of left) io.err(`${readOnlyLeftOut(violation)}\n`);
  return walk;
}

async function mapCheckOnAndroid(args: AppToolArgs, io: Io, deps: MainDeps): Promise<number> {
  // A map check walks the approved journeys, presses included: on production it needs what a run needs.
  const { pack, map, android, config } = resolveAndroidRun(args, process.cwd(), { forRun: true });
  const scenarios = mapCheckWalk(
    fillAndroidSlots(loadApprovedScenarios(path.resolve(args.scenarios), "android"), map),
    android.backend,
    io,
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

/** The iOS project of an inspect or a map check. The host is the first check, as for a run: nothing else is read first. */
function iosToolProject(args: AppToolArgs, deps: MainDeps, forRun = false) {
  if ((deps.platform ?? process.platform) !== "darwin") throw notMacosError();
  const { pack, map, ios, config } = resolveIosRun(args, process.cwd(), {
    mapOptional: true,
    forRun,
  });
  return {
    pack,
    map,
    config,
    ios: {
      ...ios,
      ...(deps.iosConnect === undefined ? {} : { connect: deps.iosConnect }),
      ...(deps.platform === undefined ? {} : { platform: deps.platform }),
    },
  };
}

/**
 * `meyar inspect --platform ios`: the outline of the app's screen now in front, or of the one a link opens. The helper
 * reads the screen; nothing is pressed or typed, and the app is not stopped or started.
 */
async function inspectOnIos(args: AppToolArgs, io: Io, deps: MainDeps): Promise<number> {
  const { map, ios } = iosToolProject(args, deps);
  // The slots' schemes are checked by the preflight, before the Simulator is touched.
  const preflight = await preflightIos(ios);
  const sim = preflight.sim;
  const releaseInterrupt = stopOnInterrupt(() => sim.helperStop());
  try {
    await sim.helperStart();
  } catch (error) {
    releaseInterrupt();
    throw error;
  }
  const surface = new IosSurface({ sim, app: preflight.app.id });
  try {
    await surface.begin();
    let screen = "current";
    if (args.open !== null) {
      const target = iosOpenTarget(args.open, map);
      if ((await surface.open(target)) !== "opened") {
        throw new RunError("invalid_options", "The screen could not be opened with that link.");
      }
      screen = cleanText(args.open);
    }
    // A screen that kept changing, or that the helper could not give, is not an empty screen: say which it was.
    const read = await surface.outlineRead();
    io.out(
      `${formatAndroidOutline(read.items, screen, preflight.app.id)}${emptyOutlineNote(read)}${movingNote(read.moving)}`,
    );
    return 0;
  } finally {
    releaseInterrupt();
    await surface.close();
    await sim.helperStop();
  }
}

/** The deep link a `--open` value stands for on iOS: the value itself when it is a link, else the map's ios slot of that name. */
function iosOpenTarget(value: string, map: MeyarMap): string {
  if (value.includes("://")) return value;
  const slot = map.ios?.slots?.[value];
  if (slot === undefined) {
    throw new RunError(
      "invalid_options",
      "--open takes a slot of the ios part of the map, or a deep link such as yourapp://home.",
    );
  }
  return slot;
}

/** `meyar map-check --platform ios`: the approved iOS journeys, with an outlined photo of every mapped element. */
async function mapCheckOnIos(args: AppToolArgs, io: Io, deps: MainDeps): Promise<number> {
  // A map check walks the approved journeys, presses included: on production it needs what a run needs.
  const { pack, map, ios, config } = iosToolProject(args, deps, true);
  const scenarios = mapCheckWalk(
    fillIosSlots(loadApprovedScenarios(path.resolve(args.scenarios), "ios"), map),
    ios.backend,
    io,
  );
  const checks = await checkIosMap({
    ios,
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

/**
 * Walks the approved iOS journeys and checks every mapped element on the pages reached, with an outlined photo of each.
 * The helper runs for the whole check and is stopped on every exit; each journey starts from a cold app, as a run does.
 */
async function checkIosMap(options: {
  readonly ios: IosRunOptions;
  readonly pack: LoadedPack;
  readonly map: MeyarMap;
  readonly scenarios: readonly Scenario[];
  readonly contact: Contact | null;
  readonly outDir: string;
  readonly maxMinutes?: number;
}): Promise<ElementCheck[]> {
  const scenarios = requireRunnable(options.scenarios);
  const preflight = await preflightIos(options.ios);
  const map = iosMapView(options.map);
  const saver = new ScreenshotSaver(path.resolve(options.outDir));
  const checks: ElementCheck[] = [];
  const deadline = Date.now() + (options.maxMinutes ?? DEFAULT_IOS_MAX_MINUTES) * 60_000;
  const storeUrl = new URL(`ios-app://${preflight.app.id}`);
  const releaseInterrupt = stopOnInterrupt(() => preflight.sim.helperStop());
  try {
    await preflight.sim.helperStart();
  } catch (error) {
    releaseInterrupt();
    throw error;
  }
  try {
    for (const scenario of scenarios) {
      const surface = await openIosSurface(preflight);
      try {
        await runScenario({
          surface,
          scenario,
          pack: options.pack,
          map,
          needsByPage: new Map(),
          storeUrl,
          contact: options.contact,
          deadline,
          afterPage: async (page) => {
            const seen = new Set(checks.map((check) => check.element));
            const found = await checkPageElements(surface, page, map, options.pack, saver);
            checks.push(...found.filter((check) => !seen.has(check.element)));
          },
        });
      } finally {
        await surface.close();
      }
    }
  } finally {
    releaseInterrupt();
    await preflight.sim.helperStop();
  }
  // Every mapped element no journey reached is listed, so a map entry is never silently unchecked.
  const seen = new Set(checks.map((check) => check.element));
  for (const [element, mapped] of Object.entries(map.elements)) {
    if (!seen.has(element)) {
      checks.push({
        element,
        page: mapped.page,
        status: "not_reached",
        why: null,
        value: null,
        screenshot: null,
      });
    }
  }
  return checks;
}

async function mapCheck(args: MapCheckArgs, io: Io): Promise<number> {
  const pack = packOf(args);
  const map = loadMap(path.resolve(args.map));
  // A journey that places an order is never walked here: it is left out, with the line that says so (spec 010, O-S1).
  const { walk: scenarios, left } = withoutOrderJourneys(
    loadApprovedScenarios(path.resolve(args.scenarios)),
  );
  for (const line of left) io.err(`${line}\n`);
  const entry = entryPlanOf(args);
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
    entry,
  });
  io.out(
    args.json ? `${JSON.stringify(checks, null, 2)}\n` : formatMapCheck(checks, pack.currency),
  );
  return checks.some((check) => check.status === "stale") ? 1 : 0;
}

function presetOf(args: InitArgs): Preset {
  const preset: { -readonly [K in keyof Preset]?: Preset[K] } = {};
  if (args.mode !== null) preset.mode = args.mode;
  if (args.url !== null) preset.url = args.url;
  if (args.countries !== null) preset.countries = args.countries;
  if (args.customer !== null) preset.customerType = args.customer;
  if (args.languages !== null) preset.languages = args.languages;
  if (args.payments !== null) preset.paymentMethods = args.payments;
  if (args.stage !== null) preset.stage = args.stage;
  if (args.vatRegistered !== null) preset.vatRegistered = args.vatRegistered;
  if (args.apps !== null) preset.apps = args.apps;
  if (args.scope !== null) preset.scope = args.scope;
  if (args.confirmPermission) preset.permissionConfirmed = true;
  return preset;
}

/**
 * The areas of the bundled packs that serve a set of countries, for the scope question. The packs are read
 * once per command, the first time a country set needs them.
 */
function areasInBundledPacks(): AreasOf {
  let packs: LoadedPack[] | null = null;
  return (countries) => {
    if (packs === null) {
      const dir = bundledPacksDir();
      packs = bundledPackIds().map((id) => loadPack(path.join(dir ?? "", id)));
    }
    const areas = packs
      .filter((pack) => pack.countries.some((country) => countries.includes(country)))
      .flatMap((pack) => areasOf(pack));
    return areas.filter(
      (area, index) => areas.findIndex((other) => other.id === area.id) === index,
    );
  };
}

/** `meyar init --questions`: lists the questions still open, with the options that answer them. Writes nothing. */
function listQuestions(args: InitArgs, io: Io): number {
  const open = openQuestions(detectProject(args.dir), presetOf(args), areasInBundledPacks());
  io.out(
    args.json
      ? `${JSON.stringify({ status: open.length === 0 ? "answered" : "unanswered", questions: open }, null, 2)}\n`
      : questionsText(open),
  );
  return 0;
}

/** What comes after the profile: a run needs the map, so a project without one explores first (FR-008). */
function nextAfterInit(url: string | undefined): string {
  if (fs.existsSync(path.resolve("meyar.map.json"))) {
    return `meyar run${url === undefined ? " <address>" : ""}`;
  }
  if (url === undefined) return "meyar explore <address>";
  // A shell reads & and ; in a bare address as its own, on Windows and on Linux.
  return `meyar explore ${/^[\w:/.%~-]+$/u.test(url) ? url : `"${url}"`}`;
}

/**
 * Writes meyar.config.yaml after the open questions (at most MAX_QUESTIONS). --defaults asks none and names
 * what it took by default; --questions writes nothing and lists what is open.
 */
async function init(args: InitArgs, io: Io): Promise<number> {
  if (args.questions) return listQuestions(args, io);
  const file = path.resolve(args.out);
  if (fs.existsSync(file) && !args.force) {
    io.err(`${args.out} already exists. Edit it, or run meyar init --force to ask again.\n`);
    return 2;
  }
  const detected = detectProject(args.dir);
  // Only --defaults takes defaults unasked. With nobody to ask, the interview stops and nothing is written.
  const ask = args.defaults ? null : (io.ask ?? (async () => null));
  const answers = await interview(detected, presetOf(args), ask, areasInBundledPacks());
  const today = new Date().toISOString().slice(0, 10);
  const config = buildConfig(answers, today);
  fs.writeFileSync(file, renderConfig(config, detected));
  const lines = [
    `Wrote ${args.out}.${
      detected.filesScanned > 0
        ? ` Looked at ${detected.filesScanned} project files; nothing left this machine.`
        : ""
    }`,
  ];
  const unconfirmed = answers.unconfirmed ?? [];
  if (unconfirmed.length > 0) {
    lines.push(
      `Took the defaults for: ${unconfirmed.join(", ")}. Confirm one by answering it in meyar init --force, or delete its name from unconfirmed in ${args.out}.`,
    );
  }
  lines.push(`Next: ${nextAfterInit(config.target?.url)}`);
  if (answers.scope === null) {
    lines.push(
      `A plain meyar run will ask what to check, because scope is not set. Answer it in meyar init --force, or add scope: all to ${args.out}.`,
    );
  }
  io.out(`${lines.join("\n")}\n`);
  return 0;
}

/** The seams a test passes in: the sink an Android run talks to. The real run passes nothing. */
export interface MainDeps {
  /** The Android sink. */
  readonly connect?: AdbFactory;
  /** The iOS sink: builds the Simulator's sink for an identifier, or for the listing when none is given. */
  readonly iosConnect?: (udid: string | undefined) => Sim;
  /** The host's platform for the iOS commands; `process.platform` when absent. */
  readonly platform?: string;
  /** The model client the AI layer uses; tests pass a stand-in. The real run uses createModelClient. */
  readonly makeAiClient?: (settings: AiSettings, readKey: () => string | null) => ModelClient;
  /** The dashboard's server; tests pass a stand-in that does not listen. The real command uses startDashboard. */
  readonly startDashboard?: typeof startDashboard;
  /** The date `meyar ai measure` is dated with (YYYY-MM-DD); tests set it. The real run passes nothing. */
  readonly today?: string;
  /** The pause between two page loads of `meyar explore`; tests set zero. The command line never offers it (FR-004). */
  readonly explorePauseMs?: number;
  /** True when standard input is a terminal; `meyar explore` runs its first-run interview only then. */
  readonly interactive?: boolean;
  /** `meyar research`: the address policy; tests pass one that answers without DNS. The real run uses createPublicAddressPolicy. */
  readonly researchPolicy?: PublicAddressPolicy;
  /** `meyar research`: the pause between page loads; tests set zero. The command line never offers it. */
  readonly researchPauseMs?: number;
  /** `meyar research`: the user-level confirmation state; tests point it at a temporary directory. */
  readonly researchStateDir?: ConfirmationState;
  /** `meyar research`: the confirmation prompt; tests answer it without a person. */
  readonly researchPrompt?: (question: string) => Promise<string>;
  /** `meyar research`: extra browser launch arguments; the e2e harness maps fixture hosts with them. */
  readonly researchLaunchArgs?: readonly string[];
  /** `meyar setup propose`: the check of the store; tests pass a stand-in that opens no page. */
  readonly setupPropose?: typeof proposeSetup;
  /** `meyar watch`: whether the window is shown; tests pass false. The command line never sets it. */
  readonly watchHeaded?: boolean;
  /** `meyar watch`: extra browser launch arguments, the way a test reaches the window's debugging port. */
  readonly watchLaunchArgs?: readonly string[];
  /** `meyar watch`: whether a screen is there; tests pass true or false. */
  readonly hasScreen?: boolean;
  /** `meyar orders`: the folder of orders.json and its permission; tests pass their own. Absent: the research folder. */
  readonly ordersDir?: string;
}

/** Writes the report folder and prints the summary of a run; returns its exit code. Shared by the web and Android runs. */
async function finishRun(
  args: RunArgs,
  io: Io,
  report: RunReport,
  reportDir: string | null,
  previous: ReturnType<typeof readPrevious>,
  signals: SignalsFile | null = null,
): Promise<number> {
  let diff = previous === null ? null : diffReports(previous, report);
  let written: WrittenReports | null = null;
  if (reportDir !== null) {
    written = await writeReports(reportDir, report, previous, signals);
    diff = written.diff;
  }
  io.out(
    args.json
      ? `${JSON.stringify(report, null, 2)}\n`
      : `${formatReport(report, diff)}${written === null ? "" : `Report: ${written.html}\n`}`,
  );
  return report.counts.fail > 0 ? 1 : 0;
}

/**
 * What the run's surface cannot reach among the chosen events is listed before any page opens (contracts/cli.md): a web
 * run for the web's events, an app run for the app's. Events that were not chosen are not judged, so are not counted.
 */
function announceOutOfReach(
  tracking: RunTracking,
  pack: LoadedPack,
  approved: readonly Scenario[],
  io: Io,
  platform: "web" | "android" | "ios",
  chosen: ReadonlySet<string>,
): void {
  if (tracking.plan === null) return;
  const plan = { ...tracking.plan, events: tracking.plan.events.filter((e) => chosen.has(e.id)) };
  const reasons = new Map<string, number>();
  for (const item of reachability(plan, pack, approved, platform)) {
    if (item.state === "out_of_reach")
      reasons.set(item.reason, (reasons.get(item.reason) ?? 0) + 1);
  }
  for (const [reason, count] of reasons) {
    io.err(
      `Tracking: ${count} planned ${count === 1 ? "event is" : "events are"} out of reach: ${reason}\n`,
    );
  }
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

/**
 * The approved persona a run sets the browser from, or a Simulator is checked against. A persona that is missing,
 * unapproved or changed is refused here. `forIos` adds the preset the persona names its screen by: the iOS check needs
 * it, and the web and Android records do not carry it.
 */
function webPersonaOf(id: string, forIos = false): WebPersona {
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
    ...(forIos ? { screenName: persona.screenName as ScreenPresetName | null } : {}),
  };
}

/**
 * The journeys of a file, all of them, for the choice. A missing file is not an error for a choice that walks nothing; the
 * error is kept, and raised only when a journey is walked or everything is checked (as before).
 */
function readJourneys(
  file: string,
  platform: Platform,
): { readonly journeys: Scenario[]; readonly missing: FileError | null } {
  if (fs.existsSync(file)) return { journeys: loadScenarios(file, platform), missing: null };
  try {
    loadScenarios(file, platform);
  } catch (error) {
    if (error instanceof FileError) return { journeys: [], missing: error };
    throw error;
  }
  return { journeys: [], missing: null };
}

/** A run's resolved choice, with its tracking plan. */
interface RunChoice {
  readonly resolved: ResolvedChoice;
  readonly tracking: RunTracking;
}

/** What a run decides before a page, a device or an address is touched: the choice, its tracking and its journeys. */
interface RunChoiceInput {
  readonly args: RunArgs;
  readonly io: Io;
  readonly deps: MainDeps;
  readonly project: ResolvedProject;
  readonly map: MeyarMap;
  readonly platform: Platform;
}

/**
 * The choice of a run, with the journeys it walks approved (FR-010, FR-011, FR-013). Only the walked journeys need
 * approval: a journey the choice does not need does not stop the run. Stops with an exit code when nothing was chosen.
 */
async function chooseForRunOn(
  input: RunChoiceInput,
): Promise<{ readonly stop: number } | RunChoice> {
  const { args, io, deps, project, map, platform } = input;
  const { pack, profile, config, configFile, tracking } = project;
  if (configFile === null && !args.list) io.err(`${NO_PROFILE_NOTICE}\n`);
  const journeysFile = path.resolve(args.scenarios);
  const loaded = readJourneys(journeysFile, platform);
  const approved = loaded.journeys.filter((scenario) => approvalStatus(scenario) === "approved");
  const runTracking = planForRun(tracking, pack, map, loaded.journeys);
  const chosen = await chooseForRun(
    args,
    {
      pack,
      profile: { ...profile, platform },
      map,
      scenarios: loaded.journeys,
      plan: runTracking.plan,
    },
    config?.scope,
    configFile,
    io,
    { interactive: deps.interactive === true },
  );
  if ("stop" in chosen) return chosen;
  const { resolved } = chosen;
  if (loaded.missing !== null && (resolved.walk.length > 0 || resolved.choice.kind === "all")) {
    throw loaded.missing;
  }
  requireApproved(resolved.walk, journeysFile, platform);
  announceOutOfReach(runTracking, pack, approved, io, platform, resolved.events);
  return { resolved, tracking: runTracking };
}

/** Names, on standard error, each step of a walked journey whose element the map lacks (FR-047). The run goes on. */
function reportUnmapped(
  io: Io,
  walk: readonly Scenario[],
  map: MeyarMap,
  pack: LoadedPack,
  propose: string,
): void {
  for (const item of unmappedSteps(walk, map, pack)) {
    io.err(
      `journey ${item.journey}, step ${item.step} (${item.verb}): ${item.element} is not in the map. Propose it: ${propose}\n`,
    );
  }
}

/** `meyar run --platform android`: the journeys approved for Android, against the emulator; takes no address. */
async function runAndroid(args: RunArgs, io: Io, deps: MainDeps): Promise<number> {
  // An unapproved or changed persona stops the run here, before the emulator is touched.
  const persona = args.persona === null ? null : webPersonaOf(args.persona);
  const project = resolveAndroidRun(args, process.cwd(), { forRun: true });
  const { pack, profile, config, map, android } = project;
  const chosen = await chooseForRunOn({ args, io, deps, project, map, platform: "android" });
  if ("stop" in chosen) return chosen.stop;
  reportUnmapped(io, chosen.resolved.walk, map, pack, "meyar explore --platform android");
  const scenarios = fillAndroidSlots([...chosen.resolved.walk], map);
  const reportDir = reportDirOf(args);
  const previous = previousOf(args, reportDir);
  const report = await runChecks({
    platform: "android",
    storeUrl: "",
    mapApproval: mapApprovalOf(map),
    android: { ...android, connect: deps.connect },
    tracking: chosen.tracking,
    choice: chosen.resolved,
    ...unconfirmedForRun(args, config),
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

/** `meyar run --platform ios`: the journeys approved for iOS, against the booted Simulator; takes no address. */
async function runIos(args: RunArgs, io: Io, deps: MainDeps): Promise<number> {
  // The host is the first check: on a host that is not macOS nothing but the config is read (config-and-cli.md section 4).
  if ((deps.platform ?? process.platform) !== "darwin") throw notMacosError();
  // An unapproved or changed persona stops the run here, before the Simulator is touched.
  const persona = args.persona === null ? null : webPersonaOf(args.persona, true);
  const project = resolveIosRun(args, process.cwd(), { forRun: true });
  const { pack, profile, config, map, ios } = project;
  const chosen = await chooseForRunOn({ args, io, deps, project, map, platform: "ios" });
  if ("stop" in chosen) return chosen.stop;
  reportUnmapped(io, chosen.resolved.walk, map, pack, "meyar explore --platform ios");
  const scenarios = fillIosSlots([...chosen.resolved.walk], map);
  const reportDir = reportDirOf(args);
  const previous = previousOf(args, reportDir);
  const report = await runChecks({
    platform: "ios",
    storeUrl: "",
    mapApproval: mapApprovalOf(map),
    tracking: chosen.tracking,
    choice: chosen.resolved,
    ...unconfirmedForRun(args, config),
    ios: {
      ...ios,
      ...(deps.iosConnect === undefined ? {} : { connect: deps.iosConnect }),
      ...(deps.platform === undefined ? {} : { platform: deps.platform }),
    },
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
    if (command.command === "run") {
      // A research profile has no rules for a run to evaluate (FR-001): the visit of a public site
      // is `meyar research`, and the run stops here, before any project or rule is resolved.
      const notice = researchModeNotice(command.args.config);
      if (notice !== null) {
        io.err(`${notice}\n`);
        return 2;
      }
    }
    if (command.command === "inspect") return await inspect(command.args, io);
    if (command.command === "map-check") return await mapCheck(command.args, io);
    if (command.command === "map-accept") return runMapAccept(command.args, io);
    if (command.command === "explore") {
      return await exploreCommand(command.args, io, {
        version: packageVersion(),
        pauseMs: deps.explorePauseMs,
        today: deps.today,
        interactive: deps.interactive,
      });
    }
    if (command.command === "setup") {
      return await setupCommand(command.args, io, {
        version: packageVersion(),
        today: deps.today,
        interactive: deps.interactive,
        propose: deps.setupPropose,
      });
    }
    if (command.command === "research") {
      return await runResearchCommand(command.args, io, {
        version: packageVersion(),
        ...(deps.researchPolicy === undefined ? {} : { policy: deps.researchPolicy }),
        ...(deps.researchPauseMs === undefined ? {} : { pauseMs: deps.researchPauseMs }),
        ...(deps.researchStateDir === undefined ? {} : { stateDir: deps.researchStateDir }),
        ...(deps.researchPrompt === undefined ? {} : { prompt: deps.researchPrompt }),
        ...(deps.researchLaunchArgs === undefined ? {} : { launchArgs: deps.researchLaunchArgs }),
        ...(deps.makeAiClient === undefined ? {} : { makeAiClient: deps.makeAiClient }),
      });
    }
    if (command.command === "android-inspect") return await inspectOnApp(command.args, io, deps);
    if (command.command === "android-map-check") {
      return await mapCheckOnApp(command.args, io, deps);
    }
    if (command.command === "helper-build") {
      return await runHelperBuild(io, { platform: deps.platform, connect: deps.iosConnect });
    }
    if (command.command === "init") return await init(command.args, io);
    if (command.command === "scenarios") return await runScenarios(command.args, io);
    if (command.command === "pack-check") return packCheck(command.args, io);
    if (command.command === "tracking-check") return trackingCheck(command.args, io);
    if (command.command === "tracking-propose") return trackingPropose(command.args, io);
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
    if (command.command === "watch") {
      return await runWatch(command.args, io, {
        version: packageVersion(),
        ...(deps.today === undefined ? {} : { today: deps.today }),
        ...(deps.interactive === undefined ? {} : { interactive: deps.interactive }),
        ...(deps.hasScreen === undefined ? {} : { hasScreen: deps.hasScreen }),
        ...(deps.watchHeaded === undefined ? {} : { headed: deps.watchHeaded }),
        ...(deps.watchLaunchArgs === undefined ? {} : { launchArgs: deps.watchLaunchArgs }),
      });
    }
    if (command.command === "orders") {
      return await runOrders(command.args, io, {
        version: packageVersion(),
        ...(deps.ordersDir === undefined ? {} : { dir: deps.ordersDir }),
        ...(deps.interactive === undefined ? {} : { interactive: deps.interactive }),
      });
    }
    const { args } = command;
    if (args.platform === "android") return await runAndroid(args, io, deps);
    if (args.platform === "ios") return await runIos(args, io, deps);
    // An unapproved or changed persona stops the run here, before the project or the browser is touched.
    const persona = args.persona === null ? null : webPersonaOf(args.persona);
    const project = resolveProject(args);
    const { pack, profile, config } = project;
    const map = loadMap(path.resolve(args.map));
    // The entry steps are read before any page opens: an invalid file stops the run here (spec 010, FR-026).
    const entrySteps = entryStepsBeside(args.map);
    const chosen = await chooseForRunOn({ args, io, deps, project, map, platform: "web" });
    if ("stop" in chosen) return chosen.stop;
    // The address is needed only now: a run with no choice, or --list, opens nothing and needs none.
    const url = addressOf(args, project);
    reportUnmapped(io, chosen.resolved.walk, map, pack, `meyar explore ${url}`);
    const reportDir = reportDirOf(args);
    // The earlier report is read before this run replaces anything in the folder.
    const previous = previousOf(args, reportDir);
    const { report, signals } = await runChecksWithSignals({
      evidenceDir: reportDir ?? undefined,
      storeUrl: url,
      pack,
      map,
      scenarios: [...chosen.resolved.walk],
      choice: chosen.resolved,
      ...unconfirmedForRun(args, config),
      profile,
      contact: config?.contact ?? null,
      version: packageVersion(),
      maxMinutes: args.maxMinutes ?? undefined,
      sandbox: args.sandbox,
      headed: args.headed,
      projectDir: path.dirname(path.resolve(args.map)),
      tracking: chosen.tracking,
      entrySteps,
      mapApproval: mapApprovalOf(map),
      ...(persona === null ? {} : { persona }),
    });
    return finishRun(args, io, report, reportDir, previous, signals);
  } catch (error) {
    if (
      error instanceof FileError ||
      error instanceof RunError ||
      error instanceof PreflightError ||
      error instanceof IosRunError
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
  // Standard input is read from the first question on, never before: `meyar mcp` owns it.
  const asker = createAsker({
    input: process.stdin,
    output: process.stderr,
    person: process.stdin.isTTY === true,
  });
  const argv = process.argv.slice(2);
  // The printed commands use the name the person runs (npx, a project install or a global one).
  const name = commandName({
    entry: process.argv[1],
    cwd: process.cwd(),
    version: packageVersion(),
  });
  // `mcp` writes a protocol to standard output, and `inspect` writes the store's page text there.
  // Neither is renamed; their errors are.
  const rawOut = argv[0] === "mcp" || argv[0] === "inspect";
  process.exitCode = await main(
    argv,
    {
      out: (text) => process.stdout.write(rawOut ? text : withCommandName(text, name)),
      err: (text) => process.stderr.write(withCommandName(text, name)),
      ask: (prompt) => asker.ask(withCommandName(prompt, name)),
      release: () => asker.release(),
      interrupted: () => asker.interrupted(),
    },
    { interactive: process.stdin.isTTY === true },
  );
  asker.close();
}
