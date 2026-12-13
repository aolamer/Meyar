import path from "node:path";
import { describe, expect, it } from "vitest";
import { startDemoStore } from "../../fixtures/demo-store/src/server.js";
import { formatReport } from "../../packages/checks/src/cli/format.js";
import { loadConfig, profileOf } from "../../packages/checks/src/config/load.js";
import { loadMap } from "../../packages/checks/src/map/load.js";
import { loadPack } from "../../packages/checks/src/pack/load.js";
import { withProjectRules } from "../../packages/checks/src/pack/overlay.js";
import {
  diffReports,
  groupDiffEntries,
  parsePreviousReport,
} from "../../packages/checks/src/report/diff.js";
import { renderHtml } from "../../packages/checks/src/report/html.js";
import { TRACKING_TEXT } from "../../packages/checks/src/report/text.js";
import { runChecksWithSignals } from "../../packages/checks/src/run/run.js";
import { loadScenarios } from "../../packages/checks/src/run/scenario.js";
import { loadTrackingPlan } from "../../packages/checks/src/signals/plan.js";
import { demoScenarios } from "./helpers.js";

/**
 * T037: two runs of the example tracking plan on the demo store. The second run has one tracking bug on, so the
 * comparison with the first lists that event's result alone, under the Tracking group.
 */

const ROOT = path.resolve(import.meta.dirname, "../..");
const DEMO = path.join(ROOT, "fixtures", "demo-store");
const PLAN = path.join(ROOT, "examples", "tracking", "meyar.tracking.yaml");
const TIMEOUT = 240_000;

async function trackedRun(bugs: string[]) {
  const store = await startDemoStore({ bugs });
  try {
    const config = loadConfig(path.join(DEMO, "meyar.config.yaml"));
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
        plan: loadTrackingPlan(PLAN, pack.tracking?.endpoints ?? []),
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

describe("the comparison of two tracking runs (T037)", () => {
  it("lists only the changed event, under the Tracking group", { timeout: TIMEOUT }, async () => {
    const first = await trackedRun([]);
    const second = await trackedRun(["track-missing-add-to-cart"]);
    expect(first.sinkHits).toBe(0);
    expect(second.sinkHits).toBe(0);

    const earlier = parsePreviousReport("report.json", JSON.stringify(first.report));
    const diff = diffReports(earlier, second.report);
    expect(diff.notCompared).toBeUndefined();
    expect(diff.entries.map((entry) => entry.ruleId)).toEqual(["tracking.ga4-add-to-cart"]);

    const grouped = groupDiffEntries(diff.entries);
    expect(grouped.rules).toEqual([]);
    expect(grouped.tracking.map((entry) => [entry.ruleId, entry.change])).toEqual([
      ["tracking.ga4-add-to-cart", "regressed"],
    ]);

    const text = formatReport(second.report, diff);
    expect(text).toMatch(new RegExp(`^  ${TRACKING_TEXT.changed.en}$`, "mu"));
    expect(text).toContain("tracking.ga4-add-to-cart");

    const html = renderHtml(second.report, { evidence: new Map(), diff });
    expect(html).toContain(TRACKING_TEXT.changed.en);
    expect(html).toContain("tracking.ga4-add-to-cart");
  });
});
