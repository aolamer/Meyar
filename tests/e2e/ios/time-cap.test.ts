import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { afterAll, describe, expect, it } from "vitest";
import { writeReports } from "../../../packages/checks/src/report/write.js";
import { DEFAULT_IOS_MAX_MINUTES } from "../../../packages/checks/src/run/ios.js";
import {
  ALL_JOURNEYS,
  type Backend,
  JOURNEY_TIMEOUT_MS,
  runDemo,
  simulatorUdid,
  startBackend,
  tempDir,
} from "./helpers.js";

/**
 * The time cap on the Simulator (SC-008): a run with `--max-minutes 1` against the `slow-screen` trap stops inside about
 * two minutes, still writes its report, marks every check it did not finish as `could_not_test` with `time_cap`, and
 * stops and removes its helper; a run that reaches the cap part-way through a journey keeps the steps it finished; and
 * the four first-release journeys finish inside the default cap. The fake-Simulator twin is
 * `packages/checks/tests/ios-timecap.test.ts`. Needs `MEYAR_IOS=1`, `MEYAR_IOS_UDID` (a booted Simulator with the demo app
 * installed) and nothing on port 4100.
 */

/** The helper's test runner, the one application the run ever installs and removes (`ios/sim.ts`). */
const HELPER_BUNDLE = "dev.meyar.helper.xctrunner";

const udid = simulatorUdid();

/** True when the Simulator still has the helper installed: `simctl get_app_container` fails for an app it lacks. */
function helperInstalled(): boolean {
  try {
    execFileSync("xcrun", ["simctl", "get_app_container", udid, HELPER_BUNDLE], {
      stdio: "ignore",
    });
    return true;
  } catch {
    return false;
  }
}

let backends: Backend[] = [];
afterAll(async () => {
  await Promise.all(backends.map((backend) => backend.close()));
  backends = [];
});

describe("the time cap on the Simulator", () => {
  it("slow-screen with a one-minute cap: the report is written, unfinished checks are time_cap, and the helper is removed", {
    timeout: JOURNEY_TIMEOUT_MS,
  }, async () => {
    const backend = await startBackend({ traps: ["slow-screen"] });
    backends.push(backend);
    const started = Date.now();
    // Each checkout screen holds the run for the settle limit before it is called not settled, so one journey alone can end
    // before a minute is up. All four run, and the cap ends the run in the middle of them.
    const report = await runDemo({
      backend,
      journeys: ALL_JOURNEYS,
      maxMinutes: 1,
    });
    const seconds = (Date.now() - started) / 1000;

    expect(report.timedOut).toBe(true);
    // The step that was running when the cap came is recorded as the cap's, and the steps after it are skipped.
    expect(
      report.steps.some((step) => step.outcome === "time_cap" && step.reason === "time_cap"),
    ).toBe(true);
    expect(report.results.some((result) => result.status === "could_not_test")).toBe(true);
    // A rule that needed a screen the run never reached says time_cap; one that another screen of the run blocked first
    // keeps that screen's reason. Either way it is could_not_test, never a pass or a fail it did not earn.
    for (const result of report.results.filter((item) => item.reason === "time_cap")) {
      expect(result.status).toBe("could_not_test");
    }
    // About two minutes: the one-minute cap plus the step in flight when it runs out.
    expect(seconds).toBeLessThan(150);
    // Nothing failed, so the run exits 0 (`cli/main.ts`: 1 only when a rule failed).
    expect(report.counts.fail > 0 ? 1 : 0).toBe(0);

    const dir = tempDir("time-cap");
    const files = await writeReports(dir, report, null);
    expect(fs.existsSync(files.json)).toBe(true);
    expect(fs.existsSync(files.html)).toBe(true);
    // The helper is stopped on every exit, and stopping it removes the runner from the Simulator.
    expect(helperInstalled()).toBe(false);
    expect(await backend.stats()).toEqual({ orders: 0, paymentAttempts: 0 });
  });

  it("a cap reached part-way through the journeys keeps the steps finished before it", {
    timeout: JOURNEY_TIMEOUT_MS,
  }, async () => {
    const backend = await startBackend({ traps: ["slow-screen"] });
    backends.push(backend);
    const report = await runDemo({ backend, journeys: ALL_JOURNEYS, maxMinutes: 1 });

    // The first journey's first screens are not slow, so the steps before the cap are finished, and the cap's step is last.
    const outcomes = report.steps.map((step) => step.outcome);
    const ended = outcomes.indexOf("time_cap");
    expect(ended).toBeGreaterThan(0);
    expect(outcomes.slice(0, ended).every((outcome) => outcome === "done")).toBe(true);
    // A check measured before the cap keeps its own status, not time_cap.
    for (const result of report.results) {
      if (result.status === "pass" || result.status === "fail") {
        expect(result.reason, result.ruleId).not.toBe("time_cap");
      }
    }
    expect(await backend.stats()).toEqual({ orders: 0, paymentAttempts: 0 });
  });

  it("the four first-release journeys finish inside the default cap (SC-008)", {
    timeout: JOURNEY_TIMEOUT_MS * 2,
  }, async () => {
    const backend = await startBackend({});
    backends.push(backend);
    const started = Date.now();
    const report = await runDemo({ backend, journeys: ALL_JOURNEYS });
    const seconds = (Date.now() - started) / 1000;

    expect(report.timedOut).toBe(false);
    expect(seconds).toBeLessThan(DEFAULT_IOS_MAX_MINUTES * 60);
    expect(await backend.stats()).toEqual({ orders: 0, paymentAttempts: 0 });
  });
});
