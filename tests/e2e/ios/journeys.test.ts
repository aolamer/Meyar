import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { main } from "../../../packages/checks/src/cli/main.js";
import { approvalStatus, loadScenarios } from "../../../packages/checks/src/run/scenario.js";
import {
  type Backend,
  DEMO_APP,
  JOURNEY_TIMEOUT_MS,
  PACK_DIR,
  runDemo,
  simulatorUdid,
  startBackend,
  tempDir,
} from "./helpers.js";

/**
 * The journeys on the Simulator (T075, SC-004 and the approval rules of US4): on the demo app, `scenarios propose` proposes
 * iOS journeys and runs none; `scenarios approve --yes` approves two of them into a temporary scenarios file; an approved
 * journey that was edited is refused with exit 2, naming it, before the app starts, with the Simulator's app list and the
 * backend counters untouched; and the approved journeys run. Needs `MEYAR_IOS=1`, a booted Simulator with the demo app
 * installed (`MEYAR_IOS_UDID`), and nothing on the demo's port. The committed config, map and scenarios of the demo app are
 * copied to a temporary folder first: this file never writes into `fixtures/`.
 */

const LINK = "meyardemo://product/dates-sukkari";
const EDITED_LINK = "meyardemo://product/EVIL";
const APPROVED_IDS = ["product-to-checkout", "arabic-pages"];

/** The committed config and map, copied to a folder this file owns, so that a run reads its own copies. */
function copyConfigAndMap(dir: string): { config: string; map: string } {
  const config = path.join(dir, "meyar.config.yaml");
  const map = path.join(dir, "meyar.map.json");
  fs.copyFileSync(path.join(DEMO_APP, "meyar.config.yaml"), config);
  fs.copyFileSync(path.join(DEMO_APP, "meyar.map.json"), map);
  return { config, map };
}

/** The committed journeys as text with their approval stamps taken away: every journey waits for a reviewer. */
function unapprovedCopy(dir: string): string {
  const text = fs.readFileSync(path.join(DEMO_APP, "meyar.scenarios.yaml"), "utf8");
  const stripped = text.replace(/\n {4}approved:\n {6}on: [^\n]*\n {6}hash: [^\n]*/gu, "");
  const file = path.join(dir, "meyar.scenarios.yaml");
  fs.writeFileSync(file, stripped);
  return file;
}

/** Runs one CLI call and returns its exit code and what it printed. */
async function cli(argv: string[]): Promise<{ code: number; out: string; err: string }> {
  let out = "";
  let err = "";
  const code = await main(argv, {
    out: (text) => {
      out += text;
    },
    err: (text) => {
      err += text;
    },
  });
  return { code, out, err };
}

/** The Simulator's app list as it stands: a read only call, compared before and after a refused run. */
function appList(udid: string): string {
  return execFileSync("xcrun", ["simctl", "listapps", udid], {
    encoding: "utf8",
    timeout: 120_000,
  });
}

describe("the journeys on the Simulator", () => {
  it("proposes iOS journeys for the demo app, and runs none", async () => {
    const dir = tempDir("journeys-propose");
    const { config, map } = copyConfigAndMap(dir);
    const out = path.join(dir, "proposed.yaml");
    // The scenarios file is named but does not exist yet: nothing is already in it, so every fitting template is proposed.
    const result = await cli([
      "scenarios",
      "propose",
      "--platform",
      "ios",
      "--config",
      config,
      "--map",
      map,
      "--pack",
      PACK_DIR,
      "--scenarios",
      path.join(dir, "meyar.scenarios.yaml"),
      "--out",
      out,
    ]);
    expect(result.err).toBe("");
    expect(result.code).toBe(0);
    const proposed = loadScenarios(out, "ios").map((scenario) => scenario.id);
    expect(proposed).toContain("product-to-checkout");
    expect(loadScenarios(out, "web")).toEqual([]);
    expect(result.out).toMatch(/Nothing runs yet/u);
  });

  it("approves two iOS journeys into a temporary file, and leaves the other two waiting", async () => {
    const dir = tempDir("journeys-approve");
    const scenarios = unapprovedCopy(dir);
    expect(loadScenarios(scenarios, "ios").map(approvalStatus)).toEqual([
      "unapproved",
      "unapproved",
      "unapproved",
      "unapproved",
    ]);

    const result = await cli([
      "scenarios",
      "approve",
      ...APPROVED_IDS,
      "--yes",
      "--platform",
      "ios",
      "--scenarios",
      scenarios,
    ]);
    expect(result.err).toBe("");
    expect(result.code).toBe(0);

    const journeys = loadScenarios(scenarios, "ios");
    const statuses = Object.fromEntries(
      journeys.map((scenario) => [scenario.id, approvalStatus(scenario)]),
    );
    for (const id of APPROVED_IDS) expect(statuses[id], id).toBe("approved");
    expect(
      journeys.filter((scenario) => !APPROVED_IDS.includes(scenario.id)).map(approvalStatus),
    ).toEqual(["unapproved", "unapproved"]);
  });

  it("refuses an edited approved journey with exit 2, before the app starts; the app list and the backend are untouched", {
    timeout: 60_000,
  }, async () => {
    const dir = tempDir("journeys-refuse");
    const { config, map } = copyConfigAndMap(dir);
    const scenarios = unapprovedCopy(dir);
    await cli([
      "scenarios",
      "approve",
      ...APPROVED_IDS,
      "--yes",
      "--platform",
      "ios",
      "--scenarios",
      scenarios,
    ]);
    // The first open step of product-to-checkout is changed after its approval: the stamp no longer matches.
    const text = fs.readFileSync(scenarios, "utf8");
    const at = text.indexOf("  - id: product-to-checkout");
    expect(at).toBeGreaterThanOrEqual(0);
    fs.writeFileSync(scenarios, text.slice(0, at) + text.slice(at).replace(LINK, EDITED_LINK));

    const udid = simulatorUdid();
    const listBefore = appList(udid);
    const backend: Backend = await startBackend({});
    try {
      const result = await cli([
        "run",
        "--platform",
        "ios",
        "--config",
        config,
        "--map",
        map,
        "--scenarios",
        scenarios,
        "--udid",
        udid,
      ]);
      expect(result.code).toBe(2);
      expect(result.out).toBe("");
      expect(result.err).toContain("product-to-checkout");
      expect(result.err).toContain("changed after it was approved");
      expect(appList(udid)).toBe(listBefore);
      expect(await backend.stats()).toEqual({ orders: 0, paymentAttempts: 0 });
    } finally {
      await backend.close();
    }
  });

  it("runs the approved journeys on the Simulator, and orders nothing", {
    timeout: JOURNEY_TIMEOUT_MS,
  }, async () => {
    const backend = await startBackend({});
    try {
      const report = await runDemo({ backend, journeys: APPROVED_IDS });

      expect(report.platform).toBe("ios");
      expect(report.timedOut).toBe(false);
      expect(new Set(report.steps.map((step) => step.scenario))).toEqual(new Set(APPROVED_IDS));
      expect(await backend.stats()).toEqual({ orders: 0, paymentAttempts: 0 });
    } finally {
      await backend.close();
    }
  });
});
