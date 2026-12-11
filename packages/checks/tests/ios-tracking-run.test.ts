import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { iosOf, loadConfig, profileOf } from "../src/config/load.js";
import type { Runner, RunResult } from "../src/ios/sim.js";
import { loadMap } from "../src/map/load.js";
import type { MeyarMap } from "../src/map/schema.js";
import { loadPack } from "../src/pack/load.js";
import { backendLine } from "../src/report/android.js";
import { runChecksWithSignals } from "../src/run/run.js";
import { loadApprovedScenarios, type Scenario } from "../src/run/scenario.js";
import type { RuleResult, RunReport } from "../src/run/types.js";
import { parseTrackingPlan, type TrackingPlan } from "../src/signals/plan.js";
import { FakeSim } from "./support/fake-sim.js";
import { IOS_FIXTURES, loadIosGraph } from "./support/ios-screens.js";

/**
 * A run with a tracking plan on the demo iOS app (spec 008, T044): the journey `product-to-checkout` on the fake
 * Simulator, the Firebase analytics lines of the demo app's hand-written sample fed through the fake log stream, and the
 * results judged. No Mac is used. The fallback (two debug defaults, written and deleted) is proven by a run whose app
 * writes no line in time.
 */

const ROOT = path.resolve(import.meta.dirname, "../../..");
const PACK = path.join(ROOT, "packs", "sa-commerce");
const JOURNEY = path.join(IOS_FIXTURES, "journey");
const SAMPLE = path.join(
  ROOT,
  "fixtures",
  "demo-ios-app",
  "recorded",
  "analytics",
  "journey.ndjson",
);
const JOURNEY_ID = "product-to-checkout";
const EXECUTABLE = "DemoStore";

const config = loadConfig(path.join(JOURNEY, "meyar.config.yaml"));
const ios = iosOf(config);
if (ios === null || ios.app === undefined || ios.backend === undefined) {
  throw new Error("the journey config has no complete ios block");
}
const APP = ios.app;
const BACKEND = {
  url: ios.backend.url ?? "",
  confirmedNotProduction: ios.backend.confirmed_not_production ?? "",
};
const URL_SCHEMES = ios.url_schemes ?? [];
const pack = loadPack(PACK);
const map: MeyarMap = loadMap(path.join(JOURNEY, "meyar.map.json"));
const journey: readonly Scenario[] = loadApprovedScenarios(
  path.join(JOURNEY, "meyar.scenarios.yaml"),
  "ios",
).filter((scenario) => scenario.id === JOURNEY_ID);
const profile = profileOf(config);

/** The plan: the demo app's three Firebase events, and one event the app does not send (research 12). */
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

/** The sample's records, one JSON object per line, by the event each one logs. */
const SAMPLE_RECORDS: readonly string[] = readFileSync(SAMPLE, "utf8")
  .split("\n")
  .filter((line) => line.trim() !== "");

/**
 * One record of the sample, stamped with `epochMs` as the Simulator writes its timestamp. The sample's own time is
 * made up, so each record is re-stamped to the moment it is fed; its text is the demo app's own.
 */
function recordFor(name: string, epochMs: number): string {
  const line = SAMPLE_RECORDS.find((candidate) => candidate.includes(`params: app, ${name}, {`));
  if (line === undefined) throw new Error(`the sample has no ${name} record`);
  const record = JSON.parse(line) as { timestamp: string };
  const iso = new Date(epochMs).toISOString();
  record.timestamp = `${iso.replace("T", " ").replace("Z", "000+0000")}`;
  return JSON.stringify(record);
}

/** A record the app writes at its launch, before any planned event: any analytics record will do. */
function launchRecord(epochMs: number): string {
  const line = SAMPLE_RECORDS[0];
  if (line === undefined) throw new Error("the sample has no record");
  const record = JSON.parse(line) as { timestamp: string };
  record.timestamp = new Date(epochMs).toISOString().replace("T", " ").replace("Z", "000+0000");
  return JSON.stringify(record);
}

/** A feed fires on the next call of its kind on the Simulator (`snapshot` reads a screen, `tap` presses one). */
interface Feed {
  readonly on: "snapshot" | "tap";
  readonly names: readonly string[];
}

/**
 * The fake Simulator with its log stream fed at the points of `feeds`. The lines go to the callback the log session
 * gave the stream, one per record.
 */
class FeedingSim extends FakeSim {
  feeds: Feed[] = [];
  onLine: ((line: string) => void) | null = null;

  fire(kind: "snapshot" | "tap"): void {
    const head = this.feeds[0];
    if (this.onLine === null || head === undefined || head.on !== kind) return;
    this.feeds.shift();
    for (const name of head.names) this.onLine(recordFor(name, Date.now()));
  }

  override async snapshot() {
    this.fire("snapshot");
    return super.snapshot();
  }

  override async tap(x: number, y: number, expect: Parameters<FakeSim["tap"]>[2]) {
    this.fire("tap");
    return super.tap(x, y, expect);
  }
}

/** The programs the log session starts, as stand-ins: the executable name, the writes, and the stream. */
function debugStand(options: {
  readonly launch: boolean;
  /** Told the stream's line callback, so the fake Simulator can feed the lines of the app. */
  readonly onStream: (callback: (line: string) => void) => void;
}) {
  const calls: string[] = [];
  const run: Runner = async (_file, args): Promise<RunResult> => {
    const text = args.join(" ");
    calls.push(text);
    const stdout = text.includes("appinfo")
      ? new TextEncoder().encode(`CFBundleExecutable = "${EXECUTABLE}";`)
      : new Uint8Array();
    return { code: 0, stdout, stderr: "", timedOut: false, missing: false };
  };
  let stopped = false;
  const startLog = (_file: string, _args: readonly string[], callback: (line: string) => void) => {
    options.onStream(callback);
    if (options.launch) callback(launchRecord(Date.now()));
    return {
      exited: Promise.resolve(0),
      stop() {
        stopped = true;
        calls.push("log stream stopped");
      },
    };
  };
  return { calls, run, startLog, stopped: () => stopped };
}

/** One run of the journey on the fake Simulator with the feeds given. The fake and the debug stand-ins are returned. */
async function runWith(
  feeds: readonly Feed[],
  options: { readonly launch?: boolean; readonly firstRecordWaitMs?: number } = {},
): Promise<{
  readonly sim: FeedingSim;
  readonly report: RunReport;
  readonly debug: ReturnType<typeof debugStand>;
}> {
  const sim = new FeedingSim(loadIosGraph(path.join(JOURNEY, "clean")));
  sim.feeds = [...feeds];
  const debug = debugStand({
    launch: options.launch ?? true,
    onStream: (callback) => {
      sim.onLine = callback;
    },
  });
  const output = await runChecksWithSignals({
    platform: "ios",
    storeUrl: "",
    ios: {
      app: APP,
      backend: BACKEND,
      signedIn: false,
      urlSchemes: URL_SCHEMES,
      platform: "darwin",
      helperProject: "/unused/MeyarHelper.xcodeproj",
      helperVersion: "0.1.0",
      connect: () => sim,
      debugLog: {
        run: debug.run,
        startLog: debug.startLog,
        ...(options.firstRecordWaitMs === undefined
          ? {}
          : { firstRecordWaitMs: options.firstRecordWaitMs }),
      },
    },
    pack,
    map,
    scenarios: journey,
    profile,
    version: "test",
    tracking: { plan: PLAN, planFile: "meyar.tracking.yaml", send: false, waitSeconds: 1 },
  });
  return { sim, report: output.report, debug };
}

function resultOf(report: RunReport, ruleId: string): RuleResult {
  const found = report.results.find((result) => result.ruleId === ruleId);
  if (found === undefined) throw new Error(`the report has no result for ${ruleId}`);
  return found;
}

/** The feeds of a clean app: the product page's view, the add to cart, and the checkout. */
const CLEAN: Feed[] = [
  { on: "snapshot", names: ["view_item"] },
  { on: "tap", names: ["add_to_cart"] },
  { on: "tap", names: ["begin_checkout"] },
];

let evidenceDir: string;

beforeEach(() => {
  evidenceDir = mkdtempSync(path.join(os.tmpdir(), "meyar-ios-tracking-"));
});

afterEach(() => {
  rmSync(evidenceDir, { recursive: true, force: true });
});

describe("a tracking plan on the iOS demo app, on the fake Simulator", () => {
  it("judges the planned Firebase events from the app's log, sent by the app, and stops the log", async () => {
    const { debug, report } = await runWith(CLEAN);

    expect(report.tracking).toMatchObject({ plan: "meyar.tracking.yaml", delivery: "app_sent" });
    expect(report.tracking?.recorded).toBeGreaterThan(0);

    expect(resultOf(report, "tracking.fb-add-to-cart").status).toBe("pass");
    expect(resultOf(report, "tracking.fb-view-item").status).toBe("pass");
    expect(resultOf(report, "tracking.fb-begin-checkout").status).toBe("pass");
    expect(resultOf(report, "tracking.meta-add-to-cart")).toMatchObject({
      status: "could_not_test",
      reason: "platform_not_on_surface",
    });

    // The arguments carried the launch (research 12); the fallback wrote nothing, so nothing is deleted.
    expect(debug.calls.some((call) => call.includes("defaults write"))).toBe(false);
    expect(debug.calls).toContain("log stream stopped");
    expect(debug.stopped()).toBe(true);
    expect(report.tracking?.appLog).toEqual({
      fallbackUsed: false,
      refused: null,
      restoreFailed: [],
    });
    // The app's values never reach report.json: the sample's item name and id are the store's own text.
    const text = JSON.stringify(report);
    expect(text).not.toContain("Ajwa Dates 500 g");
    expect(text).not.toContain("ajwa-dates-500g");
    expect(backendLine(report).en).toContain("The app sent its tracking events itself");
  }, 30_000);

  it("fails exactly the event the app did not log, and leaves the others passing", async () => {
    // The planted bug `track-missing-add-to-cart`: the app writes no add_to_cart record.
    const feeds: Feed[] = [
      { on: "snapshot", names: ["view_item"] },
      { on: "tap", names: [] },
      { on: "tap", names: ["begin_checkout"] },
    ];
    const { report } = await runWith(feeds);

    expect(resultOf(report, "tracking.fb-add-to-cart").status).toBe("fail");
    expect(resultOf(report, "tracking.fb-view-item").status).toBe("pass");
    expect(resultOf(report, "tracking.fb-begin-checkout").status).toBe("pass");
  }, 30_000);

  it("writes the two debug defaults when no record comes in time, and deletes them after the run", async () => {
    // No record at the launch: the fallback writes the defaults, starts the app again, and deletes them at the end.
    // A short wait (the session's default is 10 s) keeps the test quick; the fallback is the same.
    const { debug, report } = await runWith(CLEAN, { launch: false, firstRecordWaitMs: 1000 });

    const written = debug.calls.filter((call) => call.includes("defaults write"));
    const deleted = debug.calls.filter((call) => call.includes("defaults delete"));
    expect(written.length).toBeGreaterThan(0);
    expect(deleted.length).toBeGreaterThan(0);
    expect(debug.calls.indexOf(deleted[0] ?? "")).toBeGreaterThan(
      debug.calls.indexOf(written[0] ?? ""),
    );
    expect(report.tracking?.delivery).toBe("app_sent");
    expect(report.tracking?.appLog).toEqual({
      fallbackUsed: true,
      refused: null,
      restoreFailed: [],
    });
  }, 60_000);

  it("states no tracking block and calls no debug program for a run without a plan", async () => {
    const sim = new FeedingSim(loadIosGraph(path.join(JOURNEY, "clean")));
    const output = await runChecksWithSignals({
      platform: "ios",
      storeUrl: "",
      ios: {
        app: APP,
        backend: BACKEND,
        signedIn: false,
        urlSchemes: URL_SCHEMES,
        platform: "darwin",
        helperProject: "/unused/MeyarHelper.xcodeproj",
        helperVersion: "0.1.0",
        connect: () => sim,
      },
      pack,
      map,
      scenarios: journey,
      profile,
      version: "test",
    });
    expect(output.report.tracking).toBeUndefined();
    expect(output.signals).toBeNull();
  }, 30_000);
});
