import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { PNG } from "pngjs";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { iosOf, loadConfig, profileOf } from "../src/config/load.js";
import { loadMap } from "../src/map/load.js";
import type { MeyarMap } from "../src/map/schema.js";
import { loadPack } from "../src/pack/load.js";
import { runChecks } from "../src/run/run.js";
import { loadApprovedScenarios, type Scenario } from "../src/run/scenario.js";
import type { RuleResult, RunReport } from "../src/run/types.js";
import { FAKE_UDID, FakeSim } from "./support/fake-sim.js";
import { IOS_FIXTURES, loadIosGraph } from "./support/ios-screens.js";

/**
 * The first iOS journey (`product-to-checkout`, approved in `fixtures/ios/journey/meyar.scenarios.yaml`) run through the
 * whole stack on the fake Simulator: `runChecks`, the preflight, the iOS map view, the surface and the rules. No Mac is
 * needed. The journey file is read as it is committed, so its approval hash is the real one.
 */

const ROOT = path.resolve(import.meta.dirname, "../../..");
const PACK = path.join(ROOT, "packs", "sa-commerce");
const JOURNEY = path.join(IOS_FIXTURES, "journey");
const JOURNEY_ID = "product-to-checkout";
const AGAIN_ID = "product-to-checkout-again";
/** The screen of an iPhone 17 at 390 by 844 points, at scale 3: the size of every picture of the fake. */
const PIXELS = { width: 1170, height: 2532 };
/** The helper's reads: the calls that change nothing on the app or the Simulator. */
const READS = [
  "devices",
  "toolsVersion",
  "licenceAccepted",
  "appInfo",
  "contentSize",
  "appearance",
  "languages",
  "screenshot",
  "state",
  "snapshot",
] as const;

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
const approved: readonly Scenario[] = loadApprovedScenarios(
  path.join(JOURNEY, "meyar.scenarios.yaml"),
  "ios",
);
const journey: readonly Scenario[] = approved.filter((scenario) => scenario.id === JOURNEY_ID);
const twoJourneys: readonly Scenario[] = approved.filter(
  (scenario) => scenario.id === JOURNEY_ID || scenario.id === AGAIN_ID,
);
const profile = profileOf(config);

let evidenceDir: string;

beforeEach(() => {
  evidenceDir = mkdtempSync(path.join(os.tmpdir(), "meyar-ios-journey-"));
});

afterEach(() => {
  rmSync(evidenceDir, { recursive: true, force: true });
});

/** One run over the fake Simulator that shows the screen graph in `folder`. The fake is returned with the report. */
async function runOn(
  folder: string,
  scenarios: readonly Scenario[] = journey,
): Promise<{ readonly sim: FakeSim; readonly report: RunReport }> {
  const sim = new FakeSim(loadIosGraph(path.join(JOURNEY, folder)));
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
    evidenceDir,
  });
  return { sim, report };
}

function resultOf(report: RunReport, ruleId: string): RuleResult {
  const found = report.results.find((result) => result.ruleId === ruleId);
  if (found === undefined) throw new Error(`the report has no result for ${ruleId}`);
  return found;
}

/** Whether a PNG holds the outline colour the photos draw round an element. */
function hasOutline(image: PNG): boolean {
  for (let at = 0; at < image.data.length; at += 4) {
    if (image.data[at] === 214 && image.data[at + 1] === 0 && image.data[at + 2] === 28) {
      return true;
    }
  }
  return false;
}

describe("the product-to-checkout journey on the fake Simulator", () => {
  it("passes checkout.vat on the clean app, with both amounts, the app and an outlined photo", async () => {
    const { report } = await runOn("clean");

    expect(report.timedOut).toBe(false);
    expect(report.platform).toBe("ios");
    expect(report.app).toMatchObject({ id: APP });
    expect(report.environment).toMatchObject({ udid: FAKE_UDID });
    expect(report.backend).toEqual({ ...BACKEND, signedIn: false });

    const vat = resultOf(report, "checkout.vat");
    expect(vat.status).toBe("pass");
    expect(vat.measured).toMatchObject({ element: "checkout.vat", value: 15 });
    expect(vat.expected?.comparison).toBe("equals");
    expect(vat.expected?.value).toBeCloseTo(15, 6);
    expect(vat.scenario).toBe(JOURNEY_ID);

    const photos = report.evidence.filter((evidence) => evidence.element === "checkout.vat");
    expect(photos.length).toBeGreaterThan(0);
    for (const evidence of photos) {
      const file = path.isAbsolute(evidence.file)
        ? evidence.file
        : path.join(evidenceDir, evidence.file);
      expect(existsSync(file)).toBe(true);
      const image = PNG.sync.read(readFileSync(file));
      expect(image.width).toBe(PIXELS.width);
      expect(image.height).toBe(PIXELS.height);
      expect(hasOutline(image)).toBe(true);
    }
  }, 30_000);

  it("fails checkout.vat when the VAT line is not 15 of 115 of the total, with both amounts", async () => {
    const { report } = await runOn("wrong-vat");
    const vat = resultOf(report, "checkout.vat");
    expect(vat.status).toBe("fail");
    expect(vat.measured).toMatchObject({ element: "checkout.vat", value: 11.5 });
    expect(vat.expected?.value).toBeCloseTo(15, 6);
  }, 30_000);

  it("reports map_stale, never pass or fail, when the VAT row is not on the checkout screen, and presses nothing after", async () => {
    const { sim, report } = await runOn("no-vat");
    const vat = resultOf(report, "checkout.vat");
    expect(vat.status).toBe("map_stale");
    expect(vat.reason).toBe("element_not_found");
    expect(vat.status).not.toBe("pass");
    expect(vat.status).not.toBe("fail");
    // The journey's two presses (add to cart, checkout) and nothing after the checkout screen was read.
    expect(sim.pressCount()).toBe(2);
    expect(sim.count("tap")).toBe(2);
  }, 30_000);

  it("reports every rule that does not name iOS as not applicable on the platform", async () => {
    const { report } = await runOn("clean");
    const elsewhere = pack.rules.filter((rule) => !rule.appliesTo.platforms.includes("ios"));
    for (const rule of elsewhere) {
      expect(resultOf(report, rule.id)).toMatchObject({
        status: "not_applicable",
        reason: "not_on_platform",
      });
    }
  }, 30_000);

  it("takes the reading of the first approved journey when a second one reaches the same element", async () => {
    const { report } = await runOn("clean", twoJourneys);
    const vat = resultOf(report, "checkout.vat");
    expect(vat.status).toBe("pass");
    expect(vat.scenario).toBe(JOURNEY_ID);
    expect(new Set(report.steps.map((step) => step.scenario))).toEqual(
      new Set([JOURNEY_ID, AGAIN_ID]),
    );
  }, 30_000);

  it("is safe on the way: every tap names its element, nothing is refused, the helper starts and stops once", async () => {
    const { sim } = await runOn("clean");

    const taps = sim.calls.filter((call) => call.operation === "tap");
    expect(taps).toHaveLength(2);
    for (const call of taps) {
      expect(call.args[2]).toBeDefined();
      expect(call.outcome).toBe("accepted");
    }
    expect(sim.calls.some((call) => call.reason?.startsWith("system_modal") === true)).toBe(false);

    // The journey types nothing and moves nothing; apart from the reads, the only calls are the journey's own.
    const allowed = new Set<string>([
      ...READS,
      "tap",
      "openLink",
      "stopApp",
      "helperStart",
      "helperStop",
    ]);
    const others = [...new Set(sim.calls.map((call) => call.operation))].filter(
      (operation) => !allowed.has(operation),
    );
    expect(others).toEqual([]);

    expect(sim.count("helperStart")).toBe(1);
    expect(sim.count("helperStop")).toBe(1);
    expect(sim.calls.at(-1)?.operation).toBe("helperStop");
  }, 30_000);
});
