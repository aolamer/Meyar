import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it, vi } from "vitest";
import { iosOf, loadConfig, profileOf } from "../src/config/load.js";
import { loadMap } from "../src/map/load.js";
import type { MeyarMap } from "../src/map/schema.js";
import { loadPack } from "../src/pack/load.js";
import { writeReports } from "../src/report/write.js";
import { DEFAULT_IOS_MAX_MINUTES } from "../src/run/ios.js";
import { runChecks } from "../src/run/run.js";
import { loadApprovedScenarios, parseScenarios } from "../src/run/scenario.js";
import type { RunReport } from "../src/run/types.js";
import { RunError } from "../src/scan/errors.js";
import { FAKE_APP, FakeSim } from "./support/fake-sim.js";
import { IOS_FIXTURES, type IosGraph, loadIosGraph } from "./support/ios-screens.js";

/**
 * The time cap on iOS, on the fake Simulator: the cap reached part-way through a journey, an operation that never
 * answers, and the helper stopped on every one of those exits. The cap is the one the run reads (`Date.now`), so these
 * caps are short real times.
 */

const ROOT = path.resolve(import.meta.dirname, "../../..");
const DEMO = path.join(ROOT, "fixtures", "demo-app");
const PACK = path.join(ROOT, "packs", "sa-commerce");
const PRODUCT = path.join(IOS_FIXTURES, "product-to-cart");

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-ios-timecap-"));
afterAll(() => {
  fs.rmSync(scratch, { recursive: true, force: true });
});

const pack = loadPack(PACK);
/** The sa-commerce rules name the web and Android only; the test widens them to iOS in memory, as ios-runner does. */
const iosPack = {
  ...pack,
  rules: pack.rules.map((rule) => ({
    ...rule,
    appliesTo: { ...rule.appliesTo, platforms: [...rule.appliesTo.platforms, "ios" as const] },
  })),
};
const profile = profileOf(loadConfig(path.join(DEMO, "meyar.config.yaml")));
const BACKEND = { url: "http://127.0.0.1:4100", confirmedNotProduction: "2026-12-07" };
const map = {
  version: 1,
  ios: {
    elements: {
      "product.add_to_cart": { screen: "product", find: { id: "add_to_cart" } },
      "cart.summary": { screen: "cart", find: { id: "order_summary" } },
    },
  },
} as unknown as MeyarMap;
const journey = parseScenarios(
  "ios-timecap.yaml",
  `version: 1
scenarios:
  - id: first-cart
    title: first
    from: product
    platform: ios
    steps:
      - add_to_cart: true
        page: cart
  - id: second-cart
    title: second
    from: product
    platform: ios
    steps:
      - add_to_cart: true
        page: cart
`,
  "ios",
);

/** The approved product-to-checkout journey of the demo app: several steps, so a cap can fall between two of them. */
const JOURNEY_DIR = path.join(IOS_FIXTURES, "journey");
const journeyConfig = iosOf(loadConfig(path.join(JOURNEY_DIR, "meyar.config.yaml")));
const journeyMap = loadMap(path.join(JOURNEY_DIR, "meyar.map.json"));
const checkout = loadApprovedScenarios(
  path.join(JOURNEY_DIR, "meyar.scenarios.yaml"),
  "ios",
).filter((scenario) => scenario.id === "product-to-checkout");

/** A Simulator whose clock jumps past the cap when its `from`th state reading is made, so the run is cut there. */
class CutAfter extends FakeSim {
  private readonly from: number;

  constructor(graph: IosGraph, from: number) {
    super(graph);
    this.from = from;
  }

  override state(): ReturnType<FakeSim["state"]> {
    if (this.count("state") === this.from) jumpPastCap();
    return super.state();
  }
}

/** The clock of the run: `Date.now` plus this offset, so a jump needs no waiting. */
let clockOffset = 0;
function jumpPastCap(): void {
  clockOffset += 60 * 60_000;
}

/** The product-to-checkout journey, cut by the cap at the `from`th state reading. */
async function runCutAt(
  from: number,
): Promise<{ readonly report: RunReport; readonly sim: CutAfter }> {
  const realNow = Date.now;
  const spy = vi.spyOn(Date, "now").mockImplementation(() => realNow() + clockOffset);
  clockOffset = 0;
  try {
    const sim = new CutAfter(loadIosGraph(path.join(JOURNEY_DIR, "clean")), from);
    if (journeyConfig?.app === undefined || journeyConfig.backend === undefined) {
      throw new Error("the journey config has no complete ios block");
    }
    const report = await runChecks({
      platform: "ios",
      storeUrl: "",
      ios: {
        app: journeyConfig.app,
        backend: {
          url: journeyConfig.backend.url ?? "",
          confirmedNotProduction: journeyConfig.backend.confirmed_not_production ?? "",
        },
        signedIn: false,
        urlSchemes: journeyConfig.url_schemes ?? [],
        platform: "darwin",
        helperProject: "/unused/MeyarHelper.xcodeproj",
        helperVersion: "0.1.0",
        connect: () => sim,
      },
      pack,
      map: journeyMap,
      scenarios: checkout,
      profile,
      version: "test",
      maxMinutes: 1,
    });
    return { report, sim };
  } finally {
    spy.mockRestore();
    clockOffset = 0;
  }
}

function runWith(
  sim: FakeSim,
  maxMinutes: number | undefined,
  connected: () => void = () => undefined,
): Promise<RunReport> {
  return runChecks({
    platform: "ios",
    storeUrl: "",
    ios: {
      app: FAKE_APP,
      backend: BACKEND,
      signedIn: false,
      urlSchemes: ["meyardemo"],
      platform: "darwin",
      helperProject: "/unused/MeyarHelper.xcodeproj",
      helperVersion: "0.1.0",
      connect: () => {
        connected();
        return sim;
      },
    },
    pack: iosPack,
    map,
    scenarios: journey,
    profile,
    version: "test",
    ...(maxMinutes === undefined ? {} : { maxMinutes }),
  });
}

describe("the default time cap of an iOS run", () => {
  it("is 15 minutes, as the Android run's is", () => {
    expect(DEFAULT_IOS_MAX_MINUTES).toBe(15);
  });

  it("refuses a cap of nothing or of more than two hours, before the Simulator is touched", async () => {
    for (const maxMinutes of [0, -1, 121]) {
      let connected = 0;
      const sim = new FakeSim(loadIosGraph(PRODUCT));
      await expect(runWith(sim, maxMinutes, () => (connected += 1))).rejects.toBeInstanceOf(
        RunError,
      );
      expect(connected).toBe(0);
      expect(sim.calls).toHaveLength(0);
    }
  });
});

describe("the cap reached part-way through an iOS journey", () => {
  it("ends the run with a report that says the time cap ended it, and stops the helper", async () => {
    const sim = new FakeSim(loadIosGraph(PRODUCT));
    // Every state reading takes 150 ms and the cap is 0.6 s: the journey cannot finish inside it.
    sim.slow("state", 150);
    const started = Date.now();
    const report = await runWith(sim, 0.01);

    expect(report.timedOut).toBe(true);
    expect(Date.now() - started).toBeLessThan(10_000);
    expect(report.steps.some((step) => step.outcome === "time_cap")).toBe(true);
    expect(sim.count("helperStart")).toBe(1);
    expect(sim.count("helperStop")).toBe(1);
    expect(sim.calls[sim.calls.length - 1]?.operation).toBe("helperStop");
  }, 30_000);

  it("gives every unfinished check time_cap as its reason, and marks the rest it did not reach", async () => {
    const { report } = await runCutAt(9);

    expect(report.timedOut).toBe(true);
    const unfinished = report.results.filter((result) => result.status === "could_not_test");
    expect(unfinished.length).toBeGreaterThan(0);
    // A rule the test's four-element map does not name is `not_mapped` whatever the cap; the others were cut by the cap.
    const cut = unfinished.filter((result) => result.reason !== "not_mapped");
    expect(cut.length).toBeGreaterThan(0);
    expect(cut.every((result) => result.reason === "time_cap")).toBe(true);
    expect(report.results.find((result) => result.ruleId === "checkout.vat")).toMatchObject({
      status: "could_not_test",
      reason: "time_cap",
    });
  }, 30_000);

  it("keeps the steps finished before the cap, and records the step the cap ended", async () => {
    const { report, sim } = await runCutAt(9);

    const outcomes = report.steps.map((step) => step.outcome);
    const ended = outcomes.indexOf("time_cap");
    expect(ended).toBeGreaterThan(0);
    expect(outcomes.slice(0, ended).every((outcome) => outcome === "done")).toBe(true);
    expect(sim.count("helperStop")).toBe(1);
  }, 30_000);

  it("still writes report.html, report.json and the JUnit file, and says the time cap ended it", async () => {
    const { report } = await runCutAt(9);
    const dir = fs.mkdtempSync(path.join(scratch, "report-"));
    const written = await writeReports(dir, report, null);

    for (const file of [written.html, written.json, written.junit]) {
      expect(fs.existsSync(file)).toBe(true);
    }
    expect(JSON.parse(fs.readFileSync(written.json, "utf8")).timedOut).toBe(true);
    expect(fs.readFileSync(written.html, "utf8")).toContain("The time cap ended the run early.");
  }, 30_000);
});

describe("an iOS operation that never answers", () => {
  /** A Simulator whose snapshot never returns: the step can end only by the cap. */
  class NeverAnswers extends FakeSim {
    override snapshot(): ReturnType<FakeSim["snapshot"]> {
      return new Promise(() => undefined);
    }
  }

  it("is given up at the cap: the run returns with the report, and the helper is stopped", async () => {
    const sim = new NeverAnswers(loadIosGraph(PRODUCT));
    const started = Date.now();
    const report = await runWith(sim, 0.005);

    expect(Date.now() - started).toBeLessThan(10_000);
    expect(report.timedOut).toBe(true);
    expect(report.results.length).toBeGreaterThan(0);
    expect(report.results.every((result) => result.status !== "pass")).toBe(true);
    expect(sim.count("helperStop")).toBe(1);
  }, 30_000);
});
