import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { type RunningDemoStore, startDemoStore } from "../../../fixtures/demo-store/src/server.js";
import { createAdb } from "../../../packages/checks/src/android/adb.js";
import type { WebPersona } from "../../../packages/checks/src/browser/persona.js";
import { androidOf, loadConfig, profileOf } from "../../../packages/checks/src/config/load.js";
import { loadMap } from "../../../packages/checks/src/map/load.js";
import type { MeyarMap } from "../../../packages/checks/src/map/schema.js";
import { type LoadedPack, loadPack } from "../../../packages/checks/src/pack/load.js";
import { runChecks } from "../../../packages/checks/src/run/run.js";
import { loadApprovedScenarios, type Scenario } from "../../../packages/checks/src/run/scenario.js";
import {
  leftAppName,
  type RuleResult,
  type RunReport,
} from "../../../packages/checks/src/run/types.js";

/**
 * Helpers of the emulator proof (`npm run test:android`, which sets `MEYAR_ANDROID=1`). The proof runs Meyar for
 * Android against the real demo app on a real emulator, with the demo store as its test backend. Nothing here is
 * used by the routine suite except `android-e2e-helpers.test.ts`, which tests the parts that need no emulator.
 */

const ROOT = path.resolve(import.meta.dirname, "../../..");
export const DEMO_APP = path.join(ROOT, "fixtures", "demo-app");
export const PACK_DIR = path.join(ROOT, "packs", "sa-commerce");

/** `quick` runs every case once; `full` runs the five-run cases of SC-001 five times (set by ci-android.sh). */
export const MODE: "quick" | "full" = process.env.MEYAR_ANDROID_MODE === "full" ? "full" : "quick";
/** How many times a five-run case runs in this mode. */
export const REPEATS = MODE === "full" ? 5 : 1;
/** A whole journey on an emulator takes minutes: a test that walks one is given this long. */
export const JOURNEY_TIMEOUT_MS = 10 * 60_000;

const config = loadConfig(path.join(DEMO_APP, "meyar.config.yaml"));
const androidConfig = androidOf(config);
if (
  androidConfig === null ||
  androidConfig.app === undefined ||
  androidConfig.backend === undefined
) {
  throw new Error("the demo app's config has no complete android block");
}
export const APP_ID: string = androidConfig.app;
const CONFIRMED = androidConfig.backend.confirmed_not_production ?? "";

export const pack = loadPack(PACK_DIR);
export const committedMap: MeyarMap = loadMap(path.join(DEMO_APP, "meyar.map.json"));
const profile = profileOf(config);

/**
 * The real pack with the guards of some elements taken away (their roles and words), so that only the action gate stands
 * in the way of a wrong map entry. The twin of the web proof's `unguardedPack`.
 */
export function packWithoutGuards(ids: readonly string[]): LoadedPack {
  const elements = new Map(pack.elements);
  for (const id of ids) {
    const definition = elements.get(id);
    if (definition !== undefined) elements.set(id, { type: definition.type });
  }
  return { ...pack, elements };
}

/** The demo store as the test backend: its own port and its own cart and counters, so no run sees another's. */
export interface Backend {
  readonly port: number;
  readonly store: RunningDemoStore;
  /** `GET /api/stats`: how many orders and payment attempts the backend saw. Both must stay 0. */
  stats(): Promise<{ readonly orders: number; readonly paymentAttempts: number }>;
  close(): Promise<void>;
}

export interface Switches {
  readonly bugs?: readonly string[];
  readonly traps?: readonly string[];
  readonly variants?: readonly string[];
}

/** Starts the demo store with the switches on a free port. The emulator reaches it at 10.0.2.2. */
export async function startBackend(switches: Switches = {}): Promise<Backend> {
  const store = await startDemoStore({ ...switches });
  const port = Number(new URL(store.address).port);
  return {
    port,
    store,
    async stats() {
      const response = await fetch(`${store.address}/api/stats`);
      return (await response.json()) as { orders: number; paymentAttempts: number };
    },
    close: () => store.close(),
  };
}

/** A deep link with the backend's port: the app reads `?port=` from the first link of its session. */
export function withPort(link: string, port: number): string {
  return `${link}${link.includes("?") ? "&" : "?"}port=${port}`;
}

/**
 * The committed journeys of the given ids, after their approval was checked, with the port added to every deep link
 * a journey opens (the approval covers the steps as committed, so the port is added to what the run uses).
 */
export function journeys(ids: readonly string[], port: number): Scenario[] {
  const approved = loadApprovedScenarios(path.join(DEMO_APP, "meyar.scenarios.yaml"), "android");
  const chosen = ids.map((id) => {
    const found = approved.find((scenario) => scenario.id === id);
    if (found === undefined) throw new Error(`the demo app has no approved journey ${id}`);
    return found;
  });
  return chosen.map((scenario) => ({
    ...scenario,
    steps: scenario.steps.map((step) =>
      step.verb === "open" && step.target !== null
        ? { ...step, target: withPort(step.target, port) }
        : step,
    ),
  }));
}

export interface RunOptions {
  readonly backend: Backend;
  /** Journey ids of `fixtures/demo-app/meyar.scenarios.yaml`; the three that reach a rule by default. */
  readonly journeys?: readonly string[];
  readonly maxMinutes?: number;
  /** Where the photos go; a temporary folder when absent. */
  readonly evidenceDir?: string;
  /** A map other than the committed one (a test of a stale entry), before the port is added. */
  readonly map?: MeyarMap;
  /** A pack other than the real one (a test of the action gate without the pack's guards). */
  readonly pack?: LoadedPack;
  readonly serial?: string;
  /** A persona the run is asked to verify on the emulator (spec 004); the emulator is read, never set. */
  readonly persona?: WebPersona;
}

/**
 * What a run did, in a few lines: every step with its outcome and every rule with its status and reason. It is printed
 * after each run, so the output of a failed proof says why (the log is published when the proof fails).
 */
export function summary(report: RunReport): string {
  const steps = report.steps.map(
    (step) =>
      `  step ${step.scenario}#${step.index} ${step.verb} -> ${step.outcome}${step.reason === undefined ? "" : ` (${step.reason})`}`,
  );
  const results = report.results.map(
    (result) =>
      `  rule ${result.ruleId} -> ${result.status}${result.reason === undefined ? "" : ` (${result.reason})`}${
        result.measured === null || result.measured === undefined
          ? ""
          : ` measured ${JSON.stringify(result.measured.value)}`
      }`,
  );
  const left = (report.leftApp ?? []).map(
    (item) => `  left the app at step ${item.step}: ${leftAppName(item)}`,
  );
  return [`timedOut=${report.timedOut}`, ...steps, ...results, ...left].join("\n");
}

export const ALL_JOURNEYS = [
  "product-to-checkout",
  "checkout-contact-forms",
  "sort-by-price",
  "arabic-pages",
] as const;

/** One Android run on the emulator, through `runChecks` and the real adb. */
export async function runDemo(options: RunOptions): Promise<RunReport> {
  const { backend } = options;
  const map = options.map ?? committedMap;
  const home = map.android?.slots?.home;
  const report = await runChecks({
    platform: "android",
    storeUrl: "",
    android: {
      app: APP_ID,
      backend: {
        url: `http://10.0.2.2:${backend.port}`,
        confirmedNotProduction: CONFIRMED,
      },
      signedIn: false,
      ...(options.serial === undefined ? {} : { serial: options.serial }),
      restartLink: home === undefined ? null : withPort(home, backend.port),
    },
    pack: options.pack ?? pack,
    map,
    scenarios: journeys(options.journeys ?? ALL_JOURNEYS, backend.port),
    profile,
    contact: config.contact ?? null,
    version: "e2e",
    ...(options.maxMinutes === undefined ? {} : { maxMinutes: options.maxMinutes }),
    ...(options.persona === undefined ? {} : { persona: options.persona }),
    evidenceDir: options.evidenceDir ?? tempDir("evidence"),
  });
  const { bugs, traps, variants } = backend.store.switches;
  const left = (report.leftApp ?? []).length > 0 ? `\n${await deviceState()}` : "";
  console.log(
    `[proof] ${(options.journeys ?? ALL_JOURNEYS).join(",")} bugs=${bugs.join(",") || "-"} traps=${traps.join(",") || "-"} variants=${variants.join(",") || "-"}\n${summary(report)}${left}`,
  );
  return report;
}

/**
 * What the device shows now, for a run that left the app: the window focus, whether the app's process runs, and the texts
 * on the screen. Read with the proof's own `adb` (read-only commands), after Meyar brought the app back.
 */
export async function deviceState(): Promise<string> {
  try {
    const serial = await emulatorSerial();
    const adb = (...args: string[]): string => {
      try {
        return execFileSync("adb", ["-s", serial, ...args], { encoding: "utf8", timeout: 30_000 });
      } catch (error) {
        return `error: ${String(error).slice(0, 200)}`;
      }
    };
    const focus = adb("shell", "dumpsys", "window", "displays")
      .split("\n")
      .filter((line) => /mCurrentFocus|mFocusedApp|mFocusedWindow/u.test(line))
      .map((line) => line.trim());
    const running = adb("shell", "pidof", APP_ID).trim();
    const screen = adb("exec-out", "uiautomator", "dump", "/dev/tty");
    const texts = [...screen.matchAll(/ text="([^"]+)"/gu)].map((match) => match[1]).slice(0, 25);
    const packages = [
      ...new Set([...screen.matchAll(/ package="([^"]+)"/gu)].map((match) => match[1])),
    ];
    const log = adb("logcat", "-d", "-t", "1500")
      .split("\n")
      .filter((line) =>
        /ActivityTaskManager|ActivityManager|ANR|FATAL|AndroidRuntime|dev\.meyar|Displayed|am_crash|am_anr|am_proc_died/u.test(
          line,
        ),
      )
      .slice(-40)
      .map((line) => line.slice(0, 220));
    return [
      "  device now:",
      ...focus.map((line) => `    ${line}`),
      `    app pid: ${running === "" ? "none" : running}`,
      `    screen packages: ${packages.join(", ")}`,
      `    screen texts: ${JSON.stringify(texts)}`,
      "    log (app starts, crashes, ANRs):",
      ...log.map((line) => `      ${line}`),
    ].join("\n");
  } catch (error) {
    return `  device now: unreadable (${String(error).slice(0, 200)})`;
  }
}

const temporary: string[] = [];
process.on("exit", () => {
  for (const dir of temporary) fs.rmSync(dir, { recursive: true, force: true });
});

export function tempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `meyar-android-${prefix}-`));
  temporary.push(dir);
  return dir;
}

export function resultOf(report: RunReport, ruleId: string): RuleResult {
  const found = report.results.find((result) => result.ruleId === ruleId);
  if (found === undefined) throw new Error(`the report has no result for ${ruleId}`);
  return found;
}

/** The serial of the emulator the proof runs on; throws with a clear message when there is none. */
export async function emulatorSerial(): Promise<string> {
  const lines = await createAdb({ serial: undefined }).devices();
  const serial = lines.find(
    (line) => line.state === "device" && /^emulator-\d+$/u.test(line.serial),
  );
  if (serial === undefined)
    throw new Error("The emulator proof needs a running emulator (adb devices lists none).");
  return serial.serial;
}

/**
 * What an independent observer sees on the emulator: every installed package, and the demo app's version. It does not
 * go through Meyar's adb layer, so a proof that Meyar changed nothing does not rest on Meyar.
 */
export function observeDevice(serial: string): {
  readonly packages: string[];
  readonly version: string;
} {
  const adb = (...args: string[]): string =>
    execFileSync("adb", ["-s", serial, ...args], { encoding: "utf8", timeout: 60_000 });
  const packages = adb("shell", "pm", "list", "packages")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "")
    .sort();
  const info = adb("shell", "dumpsys", "package", APP_ID);
  const version = /versionName=(\S+)/u.exec(info)?.[1] ?? "";
  return { packages, version };
}
