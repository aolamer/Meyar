import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import type { Adb } from "../src/android/types.js";
import { androidOf, loadConfig, profileOf } from "../src/config/load.js";
import { loadMap } from "../src/map/load.js";
import { loadPack } from "../src/pack/load.js";
import { writeReports } from "../src/report/write.js";
import { DEFAULT_ANDROID_MAX_MINUTES } from "../src/run/android.js";
import { runChecks } from "../src/run/run.js";
import { loadApprovedScenarios } from "../src/run/scenario.js";
import type { RunReport } from "../src/run/types.js";
import { RunError } from "../src/scan/errors.js";
import { createFakeDevice, expectNoDisallowedCalls, type FakeDevice } from "./support/fake-adb.js";
import { loadGraph } from "./support/screens.js";

/**
 * The time cap on Android (T085), on the fake device: the cap reached part-way through a journey, an adb call that
 * never answers, and the report that is still written. The adb layer's own per-call timeouts are proven in
 * `android-adb.test.ts`; the emulator proof of the `slow-screen` trap is `tests/e2e/android/time-cap.test.ts`.
 */

const ROOT = path.resolve(import.meta.dirname, "../../..");
const DEMO = path.join(ROOT, "fixtures", "demo-app");
const JOURNEY = path.join(import.meta.dirname, "fixtures", "android", "journey");

const config = loadConfig(path.join(DEMO, "meyar.config.yaml"));
const android = androidOf(config);
if (android === null || android.app === undefined || android.backend === undefined) {
  throw new Error("the demo config has no complete android block");
}
const APP = android.app;
const BACKEND = {
  url: android.backend.url ?? "",
  confirmedNotProduction: android.backend.confirmed_not_production ?? "",
};
const pack = loadPack(path.join(ROOT, "packs", "sa-commerce"));
const map = loadMap(path.join(DEMO, "meyar.map.json"));
const journey = loadApprovedScenarios(path.join(DEMO, "meyar.scenarios.yaml"), "android").filter(
  (scenario) => scenario.id === "product-to-checkout",
);
const graph = loadGraph(JOURNEY);
const profile = profileOf(config);

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-timecap-"));
afterAll(() => {
  fs.rmSync(scratch, { recursive: true, force: true });
});

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** The same sink with every dump delayed by `ms`, or never answering when `ms` is `"never"`. */
function slowed(adb: Adb, ms: number | "never"): Adb {
  return {
    ...adb,
    dump: async () => {
      if (ms === "never") return new Promise<string>(() => undefined);
      await sleep(ms);
      return adb.dump();
    },
  };
}

async function runWith(
  device: FakeDevice,
  adb: Adb,
  maxMinutes: number | undefined,
): Promise<{ readonly report: RunReport; readonly seconds: number }> {
  const started = Date.now();
  const report = await runChecks({
    platform: "android",
    storeUrl: "",
    android: { app: APP, backend: BACKEND, signedIn: false, connect: () => adb },
    pack,
    map,
    scenarios: journey,
    profile,
    contact: config.contact ?? null,
    version: "test",
    ...(maxMinutes === undefined ? {} : { maxMinutes }),
    evidenceDir: fs.mkdtempSync(path.join(scratch, "evidence-")),
  });
  expectNoDisallowedCalls(device);
  return { report, seconds: (Date.now() - started) / 1000 };
}

describe("the default time cap of an Android run", () => {
  it("is 15 minutes, longer than the web's, because a dump takes seconds", () => {
    expect(DEFAULT_ANDROID_MAX_MINUTES).toBe(15);
  });

  it("refuses a cap of nothing or of more than two hours, before the device is touched", async () => {
    for (const maxMinutes of [0, -1, 121]) {
      let connected = 0;
      const device = createFakeDevice(graph);
      await expect(
        runChecks({
          platform: "android",
          storeUrl: "",
          android: {
            app: APP,
            backend: BACKEND,
            connect: () => {
              connected += 1;
              return device.adb;
            },
          },
          pack,
          map,
          scenarios: journey,
          profile,
          version: "test",
          maxMinutes,
        }),
      ).rejects.toBeInstanceOf(RunError);
      expect(connected).toBe(0);
    }
  });

  it("is not reached by the first journey on the fake device, which finishes with no cap hit", async () => {
    const device = createFakeDevice(graph);
    const { report } = await runWith(device, device.adb, undefined);
    expect(report.timedOut).toBe(false);
    expect(report.steps.some((step) => step.outcome === "time_cap")).toBe(false);
  }, 30_000);
});

describe("the cap reached part-way through a journey", () => {
  it("ends the run with a report: the unfinished checks are could_not_test with time_cap", async () => {
    const device = createFakeDevice(graph);
    // Every dump takes 150 ms and the cap is 600 ms: the journey cannot reach the checkout.
    const { report, seconds } = await runWith(device, slowed(device.adb, 150), 0.01);

    expect(report.timedOut).toBe(true);
    expect(seconds).toBeLessThan(10);
    expect(report.steps.some((step) => step.outcome === "time_cap")).toBe(true);

    const vat = report.results.find((result) => result.ruleId === "checkout.vat");
    expect(vat).toMatchObject({ status: "could_not_test", reason: "time_cap" });
    // Nothing the run did not measure is a pass or a fail.
    for (const result of report.results) {
      if (result.status === "pass" || result.status === "fail") {
        expect(result.measured).not.toBeNull();
      }
    }
    const unfinished = report.results.filter((result) => result.status === "could_not_test");
    expect(unfinished.length).toBeGreaterThan(0);
    expect(unfinished.every((result) => result.reason === "time_cap")).toBe(true);
  }, 30_000);

  it("still writes report.html, report.json and the JUnit file, and says the time cap ended it", async () => {
    const device = createFakeDevice(graph);
    const { report } = await runWith(device, slowed(device.adb, 150), 0.01);
    const dir = fs.mkdtempSync(path.join(scratch, "report-"));
    const written = await writeReports(dir, report, null);

    for (const file of [written.html, written.json, written.junit]) {
      expect(fs.existsSync(file)).toBe(true);
    }
    expect(JSON.parse(fs.readFileSync(written.json, "utf8")).timedOut).toBe(true);
    const html = fs.readFileSync(written.html, "utf8");
    expect(html).toContain("The time cap ended the run early.");
    expect(html).toContain("أنهى الحد الزمني التشغيل مبكرًا.");
  }, 30_000);
});

describe("an adb call that never answers", () => {
  it("is given up at the cap: the run returns, with the report, instead of waiting for it", async () => {
    const device = createFakeDevice(graph);
    // The first dump hangs for ever and the cap is 300 ms.
    const { report, seconds } = await runWith(device, slowed(device.adb, "never"), 0.005);

    expect(seconds).toBeLessThan(10);
    expect(report.timedOut).toBe(true);
    expect(report.results.length).toBeGreaterThan(0);
    expect(report.results.every((result) => result.status !== "pass")).toBe(true);
  }, 30_000);
});
