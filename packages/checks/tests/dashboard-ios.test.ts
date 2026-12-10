import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { PNG } from "pngjs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { iosOf, loadConfig, profileOf } from "../src/config/load.js";
import {
  diffRuns,
  discoverRunFolders,
  loadRuns,
  type Run,
  runDetail,
  runSummaries,
} from "../src/dashboard/runs.js";
import { loadMap } from "../src/map/load.js";
import type { MeyarMap } from "../src/map/schema.js";
import { loadPack } from "../src/pack/load.js";
import { writeReports } from "../src/report/write.js";
import { parsePathRecord } from "../src/run/path.js";
import { runChecks } from "../src/run/run.js";
import { loadApprovedScenarios, type Scenario } from "../src/run/scenario.js";
import type { RunReport } from "../src/run/types.js";
import { FakeSim } from "./support/fake-sim.js";
import { IOS_FIXTURES, loadIosGraph } from "./support/ios-screens.js";

/*
 * SC-010: the dashboard reads a folder that holds a web, an Android and an iOS report. Each run shows its own
 * platform, the results and press positions are the report's own, the iOS path record has a plain picture of the display's
 * size for each page reached, and two personas' runs sit side by side and are never merged. The iOS run is a real run of the
 * approved journey on the fake Simulator (ios-journey.test.ts), written the way the CLI writes it.
 */

const JOURNEY = path.join(IOS_FIXTURES, "journey");
const WEB_REPORT = path.resolve(
  import.meta.dirname,
  "..",
  "..",
  "..",
  "tests",
  "e2e",
  "golden",
  "clean.json",
);
const ANDROID_REPORT = path.join(import.meta.dirname, "fixtures", "android-golden", "clean.json");
/** The screen of an iPhone 17 at 390 by 844 points, at scale 3: the size of every picture of the fake. */
const PIXELS = { width: 1170, height: 2532 };
const TIMEOUT = 60_000;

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
const ROOT = path.resolve(import.meta.dirname, "..", "..", "..");
const PACK = path.join(ROOT, "packs", "sa-commerce");
const pack = loadPack(PACK);
const map: MeyarMap = loadMap(path.join(JOURNEY, "meyar.map.json"));
// The first approved journey only, as ios-journey.test.ts runs it: a second journey would revisit the same pages.
const scenarios: readonly Scenario[] = loadApprovedScenarios(
  path.join(JOURNEY, "meyar.scenarios.yaml"),
  "ios",
).filter((scenario) => scenario.id === "product-to-checkout");
const profile = profileOf(config);

let root: string;
let iosReport: RunReport;

/** One run of the approved iOS journey on the fake Simulator, written beside its evidence as the CLI writes it. */
async function writeIosRun(dir: string): Promise<RunReport> {
  fs.mkdirSync(dir, { recursive: true });
  const sim = new FakeSim(loadIosGraph(path.join(JOURNEY, "clean")));
  const report = await runChecks({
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
    scenarios,
    profile,
    version: "test",
    evidenceDir: dir,
  });
  await writeReports(dir, report, null);
  return report;
}

function readJson(file: string): Record<string, unknown> {
  return JSON.parse(fs.readFileSync(file, "utf8")) as Record<string, unknown>;
}

/** A copy of a report folder with its report.json edited by `change`; the pictures and path.json are copied too. */
function copyRun(
  from: string,
  to: string,
  change: (report: Record<string, unknown>) => void,
): void {
  fs.cpSync(from, to, { recursive: true });
  const file = path.join(to, "report.json");
  const report = readJson(file);
  change(report);
  fs.writeFileSync(file, JSON.stringify(report, null, 2));
}

/** The run of a folder by its base name. */
function byName(runs: readonly Run[], name: string): Run {
  const found = runs.find((run) => run.name === name);
  if (found === undefined) throw new Error(`no run named ${name}`);
  return found;
}

beforeAll(async () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "dashboard-ios-"));
  // One folder with the three platforms, as a team keeps them: each report folder is a child of `all`.
  const all = path.join(root, "all");
  fs.mkdirSync(path.join(all, "web"), { recursive: true });
  fs.mkdirSync(path.join(all, "android"), { recursive: true });
  fs.copyFileSync(WEB_REPORT, path.join(all, "web", "report.json"));
  fs.copyFileSync(ANDROID_REPORT, path.join(all, "android", "report.json"));
  iosReport = await writeIosRun(path.join(all, "ios"));
}, TIMEOUT);

afterAll(() => {
  if (root !== undefined) fs.rmSync(root, { recursive: true, force: true });
});

async function loadAll(folder: string): Promise<Run[]> {
  return await loadRuns(await discoverRunFolders([folder]));
}

describe("a folder with a web, an Android and an iOS report", () => {
  it("shows each run with its own platform, and never shows ios as web", async () => {
    const runs = await loadAll(path.join(root, "all"));
    const summaries = runSummaries(runs);
    const platforms = Object.fromEntries(summaries.map((item) => [item.folder, item.platform]));
    expect(platforms).toEqual({ android: "android", ios: "ios", web: "web" });
    expect(iosReport.platform).toBe("ios");
    expect(summaries.filter((item) => item.platform === "web").map((item) => item.folder)).toEqual([
      "web",
    ]);
    expect(runDetail(byName(runs, "ios")).header.platform).toBe("ios");
    expect(runDetail(byName(runs, "android")).header.platform).toBe("android");
  });

  it("shows every result of each run as the report wrote it", async () => {
    const runs = await loadAll(path.join(root, "all"));
    for (const name of ["web", "android", "ios"]) {
      const run = byName(runs, name);
      const report = readJson(path.join(root, "all", name, "report.json"));
      expect(runDetail(run).results, name).toEqual(report.results);
    }
    expect(runDetail(byName(runs, "ios")).results).toEqual(iosReport.results);
    expect(runDetail(byName(runs, "ios")).results.length).toBeGreaterThan(0);
  });

  it("shows every press position of the iOS path record as the file has it", async () => {
    const runs = await loadAll(path.join(root, "all"));
    const text = fs.readFileSync(path.join(root, "all", "ios", "path.json"), "utf8");
    const written = parsePathRecord(text);
    expect(written).not.toBeNull();
    const detail = runDetail(byName(runs, "ios"));
    expect(detail.path?.presses).toEqual(written?.presses);
    expect(detail.path?.presses.length).toBeGreaterThan(0);
    for (const press of detail.path?.presses ?? []) {
      if (press.x !== null) expect(press.x).toBeGreaterThanOrEqual(0);
      if (press.x !== null) expect(press.x).toBeLessThanOrEqual(1);
      if (press.y !== null) expect(press.y).toBeGreaterThanOrEqual(0);
      if (press.y !== null) expect(press.y).toBeLessThanOrEqual(1);
    }
  });

  it("gives the iOS path a screen per page reached, each with a picture of the display's size and contactTyped false", async () => {
    const runs = await loadAll(path.join(root, "all"));
    const folder = path.join(root, "all", "ios");
    const detail = runDetail(byName(runs, "ios"));
    const screens = detail.path?.screens ?? [];
    expect(screens.length).toBeGreaterThan(0);
    // Each page is one screen in a journey: no page appears twice.
    expect(new Set(screens.map((screen) => screen.page)).size).toBe(screens.length);
    for (const screen of screens) {
      expect(screen.contactTyped).toBe(false);
      expect(screen.picture).not.toBeNull();
      expect(screen.size).toEqual(PIXELS);
      const file = path.join(folder, screen.picture ?? "");
      expect(fs.existsSync(file), file).toBe(true);
      const image = PNG.sync.read(fs.readFileSync(file));
      expect([image.width, image.height]).toEqual([PIXELS.width, PIXELS.height]);
    }
  });

  it("keeps the iOS run's own presses to its screens", async () => {
    const runs = await loadAll(path.join(root, "all"));
    const detail = runDetail(byName(runs, "ios"));
    const ids = new Set((detail.path?.screens ?? []).map((screen) => screen.id));
    for (const press of detail.path?.presses ?? []) {
      expect(press.screen === null || ids.has(press.screen)).toBe(true);
    }
  });
});

describe("two personas' runs of one folder", () => {
  it("shows them side by side, each with its own persona, and never merges them", async () => {
    const personas = path.join(root, "personas");
    const persona = (id: string, language: "ar" | "en", darkMode: boolean) => ({
      id,
      screen: { width: 390, height: 844, scale: 3 },
      language,
      textSize: "large",
      textSizePixels: null,
      darkMode,
      applied: [],
      verified: [],
    });
    copyRun(path.join(root, "all", "ios"), path.join(personas, "ar-large"), (report) => {
      report.persona = persona("ar-large", "ar", false);
    });
    copyRun(path.join(root, "all", "ios"), path.join(personas, "en-dark"), (report) => {
      report.persona = persona("en-dark", "en", true);
    });

    const runs = await loadAll(personas);
    const summaries = runSummaries(runs);
    expect(summaries.map((item) => item.folder)).toEqual(["ar-large", "en-dark"]);
    expect(summaries.map((item) => item.persona?.id)).toEqual(["ar-large", "en-dark"]);
    expect(new Set(summaries.map((item) => item.id)).size).toBe(2);
    expect(summaries.map((item) => item.platform)).toEqual(["ios", "ios"]);

    // Each run keeps its own results and its own header; the comparison names both runs and keeps their rows apart.
    const [first, second] = runs;
    if (first === undefined || second === undefined) throw new Error("two runs expected");
    expect(runDetail(first).results).toEqual(iosReport.results);
    expect(runDetail(second).results).toEqual(iosReport.results);
    expect(runDetail(first).header.persona?.id).toBe("ar-large");
    expect(runDetail(second).header.persona?.id).toBe("en-dark");
    const diff = diffRuns(first, second);
    expect(diff.a).toBe(first.id);
    expect(diff.b).toBe(second.id);
    expect(diff.rows.some((row) => row.differs)).toBe(false);
  });
});
