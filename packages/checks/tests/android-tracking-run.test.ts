import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Adb } from "../src/android/types.js";
import { androidOf, loadConfig, profileOf } from "../src/config/load.js";
import { loadMap } from "../src/map/load.js";
import type { MeyarMap } from "../src/map/schema.js";
import { loadPack } from "../src/pack/load.js";
import { backendLine } from "../src/report/android.js";
import { runChecksWithSignals } from "../src/run/run.js";
import { loadApprovedScenarios, type Scenario } from "../src/run/scenario.js";
import type { RuleResult, RunReport } from "../src/run/types.js";
import { parseTrackingPlan, type TrackingPlan } from "../src/signals/plan.js";
import { createFakeDevice, expectNoDisallowedCalls, type FakeDevice } from "./support/fake-adb.js";
import { loadGraph } from "./support/screens.js";

/**
 * A run with a tracking plan on the demo Android app (spec 008, T044): the journey `product-to-checkout` on the fake
 * device, the Firebase debug lines of the demo app's recorded sample fed through the fake's `logcat` stream, and the
 * results judged. No emulator is used. The debug properties are set for the app and put back at the end of the run.
 */

const ROOT = path.resolve(import.meta.dirname, "../../..");
const DEMO = path.join(ROOT, "fixtures", "demo-app");
const PACK = path.join(ROOT, "packs", "sa-commerce");
const JOURNEY = path.join(import.meta.dirname, "fixtures", "android", "journey");
const SAMPLE = path.join(
  ROOT,
  "fixtures",
  "demo-app",
  "recorded",
  "14-analytics",
  "journey-lines.txt",
);
const JOURNEY_ID = "product-to-checkout";
const PROPERTIES = ["debug.firebase.analytics.app", "log.tag.FA", "log.tag.FA-SVC"] as const;

const config = loadConfig(path.join(DEMO, "meyar.config.yaml"));
const android = androidOf(config);
if (android === null || android.app === undefined || android.backend === undefined) {
  throw new Error("the demo config has no complete android block");
}
const APP = android.app;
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
const contact = config.contact ?? null;
const graph = loadGraph(JOURNEY);

/** The plan a developer writes for the demo app's four Firebase events and one event the app does not send. */
const PLAN: TrackingPlan = parseTrackingPlan(
  "meyar.tracking.yaml",
  `version: 1
events:
  - id: fb-view-item
    platform: firebase
    name: view_item
    on: { page: product }
    params:
      currency: SAR
      value: { type: number }
      items: present
  - id: fb-add-to-cart
    platform: firebase
    name: add_to_cart
    on: { step: add_to_cart }
    params:
      currency: SAR
      value: { type: number }
  - id: fb-begin-checkout
    platform: firebase
    name: begin_checkout
    on: { page: checkout }
    params:
      currency: SAR
      value: { type: number }
  - id: meta-add-to-cart
    platform: meta
    name: AddToCart
    on: { step: add_to_cart }
`,
);

/** The recorded lines of the demo app's journey (research 12): the `(FE)` line of each event, by its name. */
const SAMPLE_LINES = readFileSync(SAMPLE, "utf8")
  .split("\n")
  .filter((line) => line.includes("Logging event (FE): "));

/** One sample line of `name` as `logcat -v epoch` writes it, stamped with `epochMs`. */
function sampleLine(name: string, epochMs: number): string {
  const line = SAMPLE_LINES.find((candidate) => candidate.includes(`Logging event (FE): ${name}(`));
  if (line === undefined) throw new Error(`the sample has no ${name} line`);
  return `${(epochMs / 1000).toFixed(3)} 4242 4242 ${line.trim()}`;
}

/**
 * A fake device whose `logcat` lines are fed at fixed points of the run: a feed fires on the next call of its kind
 * (`dump` reads a screen, `tap` presses one), and its lines are stamped with the time they are fed. The sample of each
 * event is the demo app's own line; a test chooses which events the app logged.
 */
interface Feed {
  readonly on: "dump" | "tap";
  readonly names: readonly string[];
}

function feedingAdb(device: FakeDevice, feeds: readonly Feed[]): Adb {
  let onLine: ((line: string) => void) | null = null;
  const queue = [...feeds];
  const fire = (kind: "dump" | "tap"): void => {
    const head = queue[0];
    if (onLine === null || head === undefined || head.on !== kind) return;
    queue.shift();
    for (const name of head.names) onLine(sampleLine(name, Date.now()));
  };
  return {
    ...device.adb,
    async dump() {
      fire("dump");
      return device.adb.dump();
    },
    async tap(x: number, y: number) {
      fire("tap");
      return device.adb.tap(x, y);
    },
    async logStream(pkg: string, callback: (line: string) => void) {
      onLine = callback;
      return device.adb.logStream(pkg, callback);
    },
  };
}

/** One run of the journey, with the feeds given and the plan. The device is returned with the report. */
async function runWith(
  feeds: readonly Feed[],
  options: { readonly graph?: typeof graph } = {},
): Promise<{ readonly device: FakeDevice; readonly report: RunReport }> {
  const device = createFakeDevice(options.graph ?? graph);
  const adb = feedingAdb(device, feeds);
  const output = await runChecksWithSignals({
    platform: "android",
    storeUrl: "",
    android: {
      app: APP,
      backend: BACKEND,
      signedIn: false,
      connect: () => adb,
    },
    pack,
    map,
    scenarios: journey,
    profile,
    contact,
    version: "test",
    tracking: { plan: PLAN, planFile: "meyar.tracking.yaml", send: false, waitSeconds: 1 },
  });
  return { device, report: output.report };
}

function resultOf(report: RunReport, ruleId: string): RuleResult {
  const found = report.results.find((result) => result.ruleId === ruleId);
  if (found === undefined) throw new Error(`the report has no result for ${ruleId}`);
  return found;
}

/** The feeds of a clean app: the view on the product page, the add to cart, and the checkout. */
const CLEAN: Feed[] = [
  { on: "dump", names: ["view_item"] },
  { on: "tap", names: ["add_to_cart"] },
  { on: "tap", names: ["begin_checkout"] },
];

let evidenceDir: string;

beforeEach(() => {
  evidenceDir = mkdtempSync(path.join(os.tmpdir(), "meyar-android-tracking-"));
});

afterEach(() => {
  rmSync(evidenceDir, { recursive: true, force: true });
});

describe("a tracking plan on the Android demo app, on the fake device", () => {
  it("judges the planned Firebase events from the app's log, sent by the app, and puts the debug properties back", async () => {
    const { device, report } = await runWith(CLEAN);

    expect(report.tracking).toMatchObject({ plan: "meyar.tracking.yaml", delivery: "app_sent" });
    expect(report.tracking?.recorded).toBeGreaterThan(0);
    // The log switched on and every property was put back: no refusal, no failed restore, and no fallback on Android.
    expect(report.tracking?.appLog).toEqual({
      fallbackUsed: false,
      refused: null,
      restoreFailed: [],
    });

    expect(resultOf(report, "tracking.fb-add-to-cart").status).toBe("pass");
    expect(resultOf(report, "tracking.fb-view-item").status).toBe("pass");
    expect(resultOf(report, "tracking.fb-begin-checkout").status).toBe("pass");

    // The event of another platform cannot be tested on an app (research 12, platform_not_on_surface).
    expect(resultOf(report, "tracking.meta-add-to-cart")).toMatchObject({
      status: "could_not_test",
      reason: "platform_not_on_surface",
    });

    // The app's values never reach report.json: the sample's item name and id are the store's own text.
    const text = JSON.stringify(report);
    expect(text).not.toContain("Sample product");
    expect(text).not.toContain("sample-1");
    expect(backendLine(report).en).toContain("The app sent its tracking events itself");

    expectNoDisallowedCalls(device);
    for (const name of PROPERTIES) expect(device.debugProperty(name)).toBe("");
    expect(device.streams.every((stream) => stream.stopped)).toBe(true);
  }, 30_000);

  it("fails exactly the event the app did not log, and leaves the others passing", async () => {
    // The planted bug `track-missing-add-to-cart`: the app writes no add_to_cart line.
    const feeds: Feed[] = [
      { on: "dump", names: ["view_item"] },
      { on: "tap", names: [] },
      { on: "tap", names: ["begin_checkout"] },
    ];
    const { device, report } = await runWith(feeds);

    expect(resultOf(report, "tracking.fb-add-to-cart").status).toBe("fail");
    expect(resultOf(report, "tracking.fb-view-item").status).toBe("pass");
    expect(resultOf(report, "tracking.fb-begin-checkout").status).toBe("pass");
    for (const name of PROPERTIES) expect(device.debugProperty(name)).toBe("");
  }, 30_000);

  it("switches nothing on and states no tracking block for a run without a plan", async () => {
    const device = createFakeDevice(graph);
    const output = await runChecksWithSignals({
      platform: "android",
      storeUrl: "",
      android: { app: APP, backend: BACKEND, signedIn: false, connect: () => device.adb },
      pack,
      map,
      scenarios: journey,
      profile,
      contact,
      version: "test",
    });
    expect(output.report.tracking).toBeUndefined();
    expect(output.signals).toBeNull();
    expect(device.calls.some((call) => call.some((word) => word.includes("setprop")))).toBe(false);
  }, 30_000);
});
