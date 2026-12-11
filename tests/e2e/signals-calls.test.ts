import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { startDemoStore } from "../../fixtures/demo-store/src/server.js";
import { loadConfig, profileOf } from "../../packages/checks/src/config/load.js";
import { loadMap } from "../../packages/checks/src/map/load.js";
import { loadPack } from "../../packages/checks/src/pack/load.js";
import { withProjectRules } from "../../packages/checks/src/pack/overlay.js";
import { type RunOutput, runChecksWithSignals } from "../../packages/checks/src/run/run.js";
import { loadScenarios } from "../../packages/checks/src/run/scenario.js";
import type { RunReport } from "../../packages/checks/src/run/types.js";
import { demoScenarios, expectNoTrackingTraffic } from "./helpers.js";

/*
 * T017 (spec 008): the store's calls and console errors, read by a run on the demo store. Each planted
 * call bug fails exactly its rules; a clean store fails none of them. After every run, Meyar's own
 * code made no request but the static layer's page reads (T-S2), and nothing reached the sink (T-S1).
 */

const ROOT = path.resolve(import.meta.dirname, "../..");
const DEMO = path.join(ROOT, "fixtures", "demo-store");
const PACK = path.join(ROOT, "packs", "sa-commerce");
const TIMEOUT = 180_000;

const scratch: string[] = [];
afterAll(() => {
  for (const dir of scratch) fs.rmSync(dir, { recursive: true, force: true });
});

/**
 * A copy of the demo project's rules and shapes with one more rule: the delivery estimate's answer must
 * carry the fields its shape names. The demo project itself has no shape rule, so the test adds it here.
 */
function projectWithShapeRule(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-shape-project-"));
  scratch.push(dir);
  fs.cpSync(path.join(DEMO, "meyar-rules"), path.join(dir, "meyar-rules"), { recursive: true });
  fs.cpSync(path.join(DEMO, "shapes"), path.join(dir, "shapes"), { recursive: true });
  fs.writeFileSync(
    path.join(dir, "meyar-rules", "rules", "project.delivery-estimate-shape.yaml"),
    [
      "id: project.delivery-estimate-shape",
      "title: { ar: تقدير التوصيل يطابق شكله, en: The delivery estimate has the fields it needs }",
      "needs: [call.delivery_estimate]",
      "measure: { element: call.delivery_estimate, as: shape_errors }",
      "expect: { at_most: 0 }",
      "severity: advice",
      "applies_to: { platforms: [web] }",
      "",
    ].join("\n"),
  );
  return dir;
}

interface RunOptions {
  readonly bugs?: string[];
  /** The project folder: the demo's, or a scratch copy with more rules. */
  readonly projectDir?: string;
}

/** One run of the product-to-checkout journey on the demo store, then the T-S2 check. */
async function run(options: RunOptions = {}): Promise<RunOutput> {
  const store = await startDemoStore({ bugs: options.bugs ?? [] });
  try {
    const config = loadConfig(path.join(DEMO, "meyar.config.yaml"));
    const projectDir = options.projectDir ?? DEMO;
    const output = await runChecksWithSignals({
      storeUrl: store.address,
      pack: withProjectRules(loadPack(PACK), projectDir),
      map: loadMap(path.join(DEMO, "meyar.map.json")),
      scenarios: loadScenarios(await demoScenarios(["product-to-checkout"])),
      profile: profileOf(config),
      contact: config.contact ?? null,
      version: "test",
      sandbox: false,
      projectDir,
    });
    await expectNoTrackingTraffic(store.address);
    return output;
  } finally {
    await store.close();
  }
}

/** The ids of the rules that failed, sorted, so a case can say exactly which ones failed. */
function failedRules(report: RunReport): string[] {
  return report.results
    .filter((result) => result.status === "fail")
    .map((result) => result.ruleId)
    .sort();
}

function statusOf(report: RunReport, ruleId: string): string | undefined {
  return report.results.find((result) => result.ruleId === ruleId)?.status;
}

describe("the store's calls and console errors on the demo store (T017)", () => {
  it("a clean store passes the two signal rules and both call rules, and fails nothing", {
    timeout: TIMEOUT,
  }, async () => {
    const { report } = await run({ projectDir: projectWithShapeRule() });
    expect(statusOf(report, "signals.failed-calls")).toBe("pass");
    expect(statusOf(report, "signals.console-errors")).toBe("pass");
    expect(statusOf(report, "project.delivery-estimate")).toBe("pass");
    expect(statusOf(report, "project.delivery-estimate-shape")).toBe("pass");
    expect(failedRules(report)).toEqual([]);
  });

  it("call-500 fails signals.failed-calls and project.delivery-estimate only", {
    timeout: TIMEOUT,
  }, async () => {
    const { report } = await run({ bugs: ["call-500"] });
    expect(failedRules(report)).toEqual(["project.delivery-estimate", "signals.failed-calls"]);
  });

  it("call-bad-shape fails only the shape rule", { timeout: TIMEOUT }, async () => {
    const { report } = await run({
      bugs: ["call-bad-shape"],
      projectDir: projectWithShapeRule(),
    });
    expect(failedRules(report)).toEqual(["project.delivery-estimate-shape"]);
  });

  it("console-error fails only signals.console-errors", { timeout: TIMEOUT }, async () => {
    const { report } = await run({ bugs: ["console-error"] });
    expect(failedRules(report)).toEqual(["signals.console-errors"]);
  });
});
