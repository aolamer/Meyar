import { execFileSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { type RunningDemoStore, startDemoStore } from "../../../fixtures/demo-store/src/server.js";
import type { WebPersona } from "../../../packages/checks/src/browser/persona.js";
import { fillIosSlots } from "../../../packages/checks/src/cli/resolve.js";
import { iosOf, loadConfig, profileOf } from "../../../packages/checks/src/config/load.js";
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
 * Helpers of the Simulator proof (`npm run test:ios`, which sets `MEYAR_IOS=1`). The proof runs Meyar for iOS against
 * the real demo app on a booted Simulator, with the demo store as its test backend. The CI job boots the Simulator and
 * installs the demo app itself; Meyar never installs it. Nothing here is used by the routine suite except
 * `ios-e2e-helpers.test.ts`, which tests the parts that need no Simulator.
 */

const ROOT = path.resolve(import.meta.dirname, "../../..");
export const DEMO_APP = path.join(ROOT, "fixtures", "demo-ios-app");
export const PACK_DIR = path.join(ROOT, "packs", "sa-commerce");

/** The port the demo store listens on for the Simulator: the Simulator shares the machine's network. */
export const BACKEND_PORT = 4100;

/** `quick` runs every case once; `full` runs the five-run cases of SC-001 five times (set by the ios workflow). */
export function modeOf(value: string | undefined): "quick" | "full" {
  return value === "full" ? "full" : "quick";
}
export const MODE: "quick" | "full" = modeOf(process.env.MEYAR_IOS_MODE);
/** How many times a five-run case runs in this mode. */
export const REPEATS = MODE === "full" ? 5 : 1;
/** A whole journey on a Simulator takes minutes, and a first run builds the helper: a test that walks one is given this long. */
export const JOURNEY_TIMEOUT_MS = 10 * 60_000;

const config = loadConfig(path.join(DEMO_APP, "meyar.config.yaml"));
const iosConfig = iosOf(config);
if (iosConfig === null || iosConfig.app === undefined || iosConfig.backend === undefined) {
  throw new Error("the demo app's config has no complete ios block");
}
export const APP_ID: string = iosConfig.app;
const CONFIRMED = iosConfig.backend.confirmed_not_production ?? "";
const BACKEND_URL = iosConfig.backend.url ?? "";
const SIGNED_IN = iosConfig.signed_in === true;
const URL_SCHEMES: readonly string[] = iosConfig.url_schemes ?? [];

export const pack = loadPack(PACK_DIR);
export const committedMap: MeyarMap = loadMap(path.join(DEMO_APP, "meyar.map.json"));
const profile = profileOf(config);

/**
 * The Simulator the proof runs on, from `MEYAR_IOS_UDID` (set by the CI job after it boots the Simulator). Read when it
 * is called, not at import, so a test that needs no Simulator can import this file on any system.
 */
export function simulatorUdid(): string {
  const udid = process.env.MEYAR_IOS_UDID?.trim() ?? "";
  if (udid === "") {
    throw new Error(
      "MEYAR_IOS_UDID is not set: the iOS proof needs a booted Simulator with the demo app installed",
    );
  }
  return udid;
}

/**
 * Shuts the Simulator down and boots it again. The proof never answers a system alert, so an alert a case raised (the
 * permission dialog of the `permission-request` trap) would stay on the screen and stop every later case at its first
 * step; a restart is what clears it. The demo app stays installed.
 */
export function restartSimulator(): void {
  const udid = simulatorUdid();
  try {
    execFileSync("xcrun", ["simctl", "shutdown", udid], { stdio: "pipe", timeout: 120_000 });
  } catch {
    // Already shut down: nothing to end.
  }
  execFileSync("xcrun", ["simctl", "bootstatus", udid, "-b"], { stdio: "pipe", timeout: 300_000 });
}

/**
 * The real pack with the guards of some elements taken away (their roles and words), so that only the action gate stands
 * in the way of a wrong map entry. The twin of the Android proof's `packWithoutGuards`.
 */
export function packWithoutGuards(ids: readonly string[]): LoadedPack {
  const elements = new Map(pack.elements);
  for (const id of ids) {
    const definition = elements.get(id);
    if (definition !== undefined) elements.set(id, { type: definition.type });
  }
  return { ...pack, elements };
}

/** The demo store as the test backend, on the port the Simulator's config names; one case at a time owns it. */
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

/**
 * Starts the demo store with the switches on port 4100, where the config's backend URL points. The file runs one case at
 * a time, so each case closes its backend before the next one starts.
 */
export async function startBackend(switches: Switches = {}): Promise<Backend> {
  // Every backend binds the same port, so a backend the last case did not close is closed here: a test file may keep
  // its backends until `afterAll`, as the Android files do, and the next case still starts.
  await openBackend?.close();
  const store = await startDemoStore({ ...switches, port: BACKEND_PORT });
  const port = Number(new URL(store.address).port);
  let closing: Promise<void> | null = null;
  const backend: Backend = {
    port,
    store,
    stats() {
      return getJson<{ orders: number; paymentAttempts: number }>(`${store.address}/api/stats`);
    },
    // Closing twice is closing once.
    close() {
      closing ??= store.close().finally(() => {
        if (openBackend === backend) openBackend = null;
      });
      return closing;
    },
  };
  openBackend = backend;
  return backend;
}

/** The backend that is listening now, if any. */
let openBackend: Backend | null = null;

/**
 * A GET on a fresh connection. Every backend of the proof is on the same port, so a connection kept alive from a closed
 * backend would be reused by the next one and fail with "other side closed".
 */
function getJson<T>(url: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const request = http.get(url, { agent: false }, (response) => {
      let text = "";
      response.setEncoding("utf8");
      response.on("data", (chunk: string) => {
        text += chunk;
      });
      response.on("end", () => {
        try {
          resolve(JSON.parse(text) as T);
        } catch (error) {
          reject(error);
        }
      });
    });
    request.on("error", reject);
  });
}

/**
 * The committed journeys of the given ids, after their approval was checked. The iOS journeys name their links with
 * the `meyardemo` scheme and no port: the backend's address is the config's, so nothing is added here.
 */
export function journeys(ids: readonly string[]): Scenario[] {
  const approved = loadApprovedScenarios(path.join(DEMO_APP, "meyar.scenarios.yaml"), "ios");
  return ids.map((id) => {
    const found = approved.find((scenario) => scenario.id === id);
    if (found === undefined) throw new Error(`no approved journey "${id}"`);
    return found;
  });
}

export interface RunOptions {
  readonly backend: Backend;
  /** Journey ids of `fixtures/demo-ios-app/meyar.scenarios.yaml`; the three that reach a rule by default. */
  readonly journeys?: readonly string[];
  readonly maxMinutes?: number;
  /** Where the photos go; a folder under `reports/ios` on CI, a temporary folder otherwise, when absent. */
  readonly evidenceDir?: string;
  /** A map other than the committed one (a test of a stale entry). */
  readonly map?: MeyarMap;
  /** A pack other than the real one (a test of the action gate without the pack's guards). */
  readonly pack?: LoadedPack;
  /** A persona the run is asked to verify on the Simulator (spec 004); the Simulator is read, never set. */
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

let runs = 0;

/** One iOS run on the Simulator, through `runChecks` and the real `xcrun simctl` and helper. */
export async function runDemo(options: RunOptions): Promise<RunReport> {
  const { backend } = options;
  const map = options.map ?? committedMap;
  const report = await runChecks({
    platform: "ios",
    storeUrl: "",
    ios: {
      app: APP_ID,
      backend: {
        url: BACKEND_URL,
        confirmedNotProduction: CONFIRMED,
      },
      signedIn: SIGNED_IN,
      udid: simulatorUdid(),
      urlSchemes: URL_SCHEMES,
      slots: map.ios?.slots,
    },
    pack: options.pack ?? pack,
    map,
    scenarios: fillIosSlots(journeys(options.journeys ?? ALL_JOURNEYS), map),
    profile,
    contact: config.contact ?? null,
    version: "e2e",
    ...(options.maxMinutes === undefined ? {} : { maxMinutes: options.maxMinutes }),
    ...(options.persona === undefined ? {} : { persona: options.persona }),
    evidenceDir: options.evidenceDir ?? reportsDir(`run-${String(++runs).padStart(3, "0")}`),
  });
  const { bugs, traps, variants } = backend.store.switches;
  console.log(
    `[proof] ${(options.journeys ?? ALL_JOURNEYS).join(",")} bugs=${bugs.join(",") || "-"} traps=${traps.join(",") || "-"} variants=${variants.join(",") || "-"}\n${summary(report)}`,
  );
  return report;
}

const temporary: string[] = [];
process.on("exit", () => {
  for (const dir of temporary) fs.rmSync(dir, { recursive: true, force: true });
});

export function tempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `meyar-ios-${prefix}-`));
  temporary.push(dir);
  return dir;
}

/**
 * The folder a run keeps its photos in. On CI it is `reports/ios/<name>`, which the workflow uploads; elsewhere it is a
 * temporary folder. The name is a single folder name (letters, digits, `.`, `_`, `-`, not starting with a dot), so
 * Windows can check the folder out and nothing can climb out of `reports/ios`.
 */
export function reportsDir(name: string): string {
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/u.test(name)) {
    throw new Error(
      `the report folder name "${name}" must use only letters, digits, ".", "_" and "-", and start with a letter or digit`,
    );
  }
  if (process.env.CI === undefined) return tempDir(name);
  const dir = path.join(ROOT, "reports", "ios", name);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function resultOf(report: RunReport, ruleId: string): RuleResult {
  const found = report.results.find((result) => result.ruleId === ruleId);
  if (found === undefined) throw new Error(`the report has no result for ${ruleId}`);
  return found;
}
