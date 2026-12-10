import fs from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { writeReports } from "../../../packages/checks/src/report/write.js";
import { DEFAULT_ANDROID_MAX_MINUTES } from "../../../packages/checks/src/run/android.js";
import {
  ALL_JOURNEYS,
  type Backend,
  emulatorSerial,
  JOURNEY_TIMEOUT_MS,
  runDemo,
  startBackend,
  tempDir,
} from "./helpers.js";

/**
 * The time cap on the emulator (T085, SC-008): a run with `--max-minutes 1` against the `slow-screen` trap stops
 * inside about two minutes and still writes its report; and the four first-release journeys finish inside the
 * default cap. The fake-device twin is `packages/checks/tests/android-timecap.test.ts`. Needs `MEYAR_ANDROID=1`.
 */

let backends: Backend[] = [];
beforeAll(async () => {
  await emulatorSerial();
});
afterAll(async () => {
  await Promise.all(backends.map((backend) => backend.close()));
  backends = [];
});

describe("the time cap on the emulator", () => {
  it("slow-screen with a one-minute cap: the report is written, unfinished checks are time_cap", {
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

    const dir = tempDir("time-cap");
    const files = await writeReports(dir, report, null);
    expect(fs.existsSync(files.json)).toBe(true);
    expect(fs.existsSync(files.html)).toBe(true);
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
    expect(seconds).toBeLessThan(DEFAULT_ANDROID_MAX_MINUTES * 60);
    expect(await backend.stats()).toEqual({ orders: 0, paymentAttempts: 0 });
  });
});
