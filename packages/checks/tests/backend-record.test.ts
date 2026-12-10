import path from "node:path";
import { describe, expect, it } from "vitest";
import type { ResolvedBackend } from "../src/cli/backend.js";
import { preflightAndroid } from "../src/run/android.js";
import { preflightIos } from "../src/run/ios.js";
import { createFakeDevice, type FakeDevice } from "./support/fake-adb.js";
import { FAKE_APP, FakeSim } from "./support/fake-sim.js";
import { IOS_FIXTURES, type IosGraph, loadIosGraph } from "./support/ios-screens.js";
import { loadGraph } from "./support/screens.js";

/**
 * The backend record of contract production-runs.md section 4: a production run's record carries `kind`,
 * `scope` and `confirmedProduction`, and states `confirmedNotProduction` as ""; a test run's record is
 * exactly today's, with none of the three. Each preflight is driven with the fakes of the device tests.
 */

const MINI = path.join(import.meta.dirname, "fixtures", "android", "mini");
const graph = loadGraph(MINI);
const APP = "dev.meyar.demo.store";
const PRODUCT = path.join(IOS_FIXTURES, "product-to-cart");

const ANDROID_TEST_BACKEND: ResolvedBackend = {
  url: "http://10.0.2.2:4100",
  kind: "test",
  scope: null,
  confirmedNotProduction: "2026-12-06",
  confirmedProduction: "",
};
const ANDROID_PRODUCTION_BACKEND: ResolvedBackend = {
  url: "http://10.0.2.2:4100",
  kind: "production",
  scope: "read_only",
  confirmedNotProduction: "",
  confirmedProduction: "2026-12-08",
};
const IOS_TEST_BACKEND: ResolvedBackend = {
  url: "http://127.0.0.1:4100",
  kind: "test",
  scope: null,
  confirmedNotProduction: "2026-12-07",
  confirmedProduction: "",
};
const IOS_PRODUCTION_BACKEND: ResolvedBackend = {
  url: "http://127.0.0.1:4100",
  kind: "production",
  scope: "full",
  confirmedNotProduction: "",
  confirmedProduction: "2026-12-08",
};

/** The fake device stands in for the emulator for every read the preflight makes. */
function androidConnect(device: FakeDevice): () => FakeDevice["adb"] {
  return () => device.adb;
}

describe("the backend record of an android run", () => {
  it("states the production kind, the scope and the production date on a production run", async () => {
    const device = createFakeDevice(graph);
    const preflight = await preflightAndroid({
      app: APP,
      backend: ANDROID_PRODUCTION_BACKEND,
      signedIn: true,
      connect: androidConnect(device),
    });
    expect(preflight.backend).toEqual({
      url: "http://10.0.2.2:4100",
      confirmedNotProduction: "",
      signedIn: true,
      kind: "production",
      scope: "read_only",
      confirmedProduction: "2026-12-08",
    });
  });

  it("states exactly today's fields on a test run, however the options name the backend", async () => {
    const device = createFakeDevice(graph);
    // The three fields the tests and configs have always built: an absent kind is a test backend.
    const fromBare = await preflightAndroid({
      app: APP,
      backend: { url: "http://10.0.2.2:4100", confirmedNotProduction: "2026-12-06" },
      connect: androidConnect(device),
    });
    expect(fromBare.backend).toEqual({
      url: "http://10.0.2.2:4100",
      confirmedNotProduction: "2026-12-06",
      signedIn: false,
    });
    // Byte for byte the same record as before the amendment: no new key, in the same order.
    expect(Object.keys(fromBare.backend)).toEqual(["url", "confirmedNotProduction", "signedIn"]);
    // The resolved shape (every field present) gives the same record.
    const fromResolved = await preflightAndroid({
      app: APP,
      backend: ANDROID_TEST_BACKEND,
      connect: androidConnect(device),
    });
    expect(fromResolved.backend).toEqual(fromBare.backend);
  });
});

describe("the backend record of an ios run", () => {
  it("states the production kind, the scope and the production date on a production run", async () => {
    const sim = new FakeSim(loadIosGraph(PRODUCT) as IosGraph);
    const preflight = await preflightIos({
      app: FAKE_APP,
      backend: IOS_PRODUCTION_BACKEND,
      signedIn: true,
      urlSchemes: ["meyardemo"],
      platform: "darwin",
      helperProject: "/unused/MeyarHelper.xcodeproj",
      helperVersion: "0.1.0",
      connect: () => sim,
    });
    expect(preflight.backend).toEqual({
      url: "http://127.0.0.1:4100",
      confirmedNotProduction: "",
      signedIn: true,
      kind: "production",
      scope: "full",
      confirmedProduction: "2026-12-08",
    });
  });

  it("states exactly today's fields on a test run", async () => {
    const sim = new FakeSim(loadIosGraph(PRODUCT) as IosGraph);
    const preflight = await preflightIos({
      app: FAKE_APP,
      backend: IOS_TEST_BACKEND,
      urlSchemes: ["meyardemo"],
      platform: "darwin",
      helperProject: "/unused/MeyarHelper.xcodeproj",
      helperVersion: "0.1.0",
      connect: () => sim,
    });
    expect(preflight.backend).toEqual({
      url: "http://127.0.0.1:4100",
      confirmedNotProduction: "2026-12-07",
      signedIn: false,
    });
    expect(Object.keys(preflight.backend)).toEqual(["url", "confirmedNotProduction", "signedIn"]);
  });
});
