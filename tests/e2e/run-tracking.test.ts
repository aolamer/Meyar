import path from "node:path";
import { describe, expect, it } from "vitest";
import { startDemoStore } from "../../fixtures/demo-store/src/server.js";
import { loadConfig, profileOf } from "../../packages/checks/src/config/load.js";
import { loadMap } from "../../packages/checks/src/map/load.js";
import { loadPack } from "../../packages/checks/src/pack/load.js";
import { withProjectRules } from "../../packages/checks/src/pack/overlay.js";
import { runChecksWithSignals } from "../../packages/checks/src/run/run.js";
import { loadScenarios } from "../../packages/checks/src/run/scenario.js";
import { loadTrackingPlan } from "../../packages/checks/src/signals/plan.js";
import { demoScenarios } from "./helpers.js";

/**
 * T029: a run with a tracking plan on the demo store. The demo tags send to the sink, whose endpoints
 * the demo project adds in its meyar-rules/tracking.yaml.
 */

const ROOT = path.resolve(import.meta.dirname, "../..");
const DEMO = path.join(ROOT, "fixtures", "demo-store");
const PLAN = path.join(ROOT, "examples", "tracking", "meyar.tracking.yaml");
const TIMEOUT = 180_000;

async function trackedRun(bugs: string[]) {
  const store = await startDemoStore({ bugs });
  try {
    const config = loadConfig(path.join(DEMO, "meyar.config.yaml"));
    // The demo project's own meyar-rules/ adds its sink and first-party endpoints to the pack's.
    const pack = withProjectRules(loadPack(path.join(ROOT, "packs", "sa-commerce")), DEMO);
    const output = await runChecksWithSignals({
      storeUrl: store.address,
      pack,
      map: loadMap(path.join(DEMO, "meyar.map.json")),
      scenarios: loadScenarios(
        await demoScenarios(["product-to-checkout", "search-arabic-spelling"]),
      ),
      profile: profileOf(config),
      contact: config.contact ?? null,
      version: "test",
      sandbox: false,
      projectDir: DEMO,
      tracking: {
        plan: loadTrackingPlan(PLAN),
        planFile: "meyar.tracking.yaml",
        send: false,
        waitSeconds: 2,
      },
    });
    return { ...output, sinkHits: store.trackingSink.hits() };
  } finally {
    await store.close();
  }
}

describe("a run with a tracking plan (T029)", () => {
  it("adds a result per planned event, blocks every request, and keeps the store's text out of report.json", {
    timeout: TIMEOUT,
  }, async () => {
    const { report, signals, sinkHits } = await trackedRun([]);
    const tracking = report.results.filter((result) => result.ruleId.startsWith("tracking."));
    expect(tracking.map((result) => result.ruleId).sort()).toEqual([
      "tracking.ga4-add-to-cart",
      "tracking.ga4-begin-checkout",
      "tracking.ga4-page-view",
      "tracking.ga4-purchase",
      "tracking.ga4-view-item",
      "tracking.meta-add-to-cart",
      "tracking.store-search",
    ]);
    // The clean store passes every event a journey reaches; ga4-purchase is out of reach.
    expect(
      tracking
        .filter((result) => result.status !== "pass")
        .map((result) => [result.ruleId, result.reason]),
    ).toEqual([["tracking.ga4-purchase", "not_reachable_order"]]);
    for (const result of tracking) {
      if (result.status === "pass" || result.status === "fail") {
        expect(result.measured, result.ruleId).not.toBeNull();
      }
    }
    expect(report.tracking?.delivery).toBe("blocked");
    expect(report.tracking?.recorded).toBeGreaterThan(0);
    expect(report.tracking?.blocked).toBe(report.tracking?.recorded);
    expect(report.tracking?.outOfReach.map((item) => item.id)).toContain("ga4-purchase");
    expect(sinkHits).toBe(0);
    // The counts follow the results, tracking ones included.
    expect(report.counts.pass + report.counts.fail + report.counts.could_not_test).toBeGreaterThan(
      0,
    );
    expect(report.steps.some((step) => (step.signals?.tracking.events ?? 0) > 0)).toBe(true);

    expect(signals?.notice).toMatch(/^Text taken from the store/u);
    expect(signals?.steps.some((step) => step.tracking.length > 0)).toBe(true);
    const json = JSON.stringify(report);
    expect(json).not.toContain("MEYAR-STORE-TEXT");
    expect(json).not.toContain("/api/delivery-estimate");
  });

  it.each([
    ["track-twice", "tracking.ga4-add-to-cart"],
    ["track-missing-param", "tracking.ga4-view-item"],
    ["track-value-without-vat", "tracking.ga4-begin-checkout"],
    ["track-wrong-currency", "tracking.ga4-view-item"],
  ])("%s fails its event, %s", { timeout: TIMEOUT }, async (bug, ruleId) => {
    const { report, sinkHits } = await trackedRun([bug]);
    const failed = report.results
      .filter((result) => result.ruleId.startsWith("tracking.") && result.status === "fail")
      .map((result) => result.ruleId);
    expect(failed).toContain(ruleId);
    if (bug !== "track-wrong-currency") expect(failed).toEqual([ruleId]);
    expect(sinkHits).toBe(0);
  });
});
