import path from "node:path";
import { describe, expect, it } from "vitest";
import { loadConfig, profileOf } from "../src/config/load.js";
import { IosRunError } from "../src/ios/types.js";
import type { MeyarMap } from "../src/map/schema.js";
import { loadPack } from "../src/pack/load.js";
import type { IosRunOptions } from "../src/run/ios.js";
import { iosMapView } from "../src/run/ios.js";
import { runChecks } from "../src/run/run.js";
import { parseScenarios } from "../src/run/scenario.js";
import type { RunReport } from "../src/run/types.js";
import { RunError } from "../src/scan/errors.js";
import { FAKE_APP, FAKE_UDID, FakeSim } from "./support/fake-sim.js";
import { IOS_FIXTURES, loadIosGraph } from "./support/ios-screens.js";

/**
 * The iOS run end to end over the fake Simulator: the journey, the helper's start and stop, a wall, the report and the
 * refusals of the preflight. The fixture is `product-to-cart`; its screens and presses are the ones `ios-fake-sim`
 * tests. The time cap is in `ios-timecap.test.ts`.
 */

const ROOT = path.resolve(import.meta.dirname, "../../..");
const DEMO = path.join(ROOT, "fixtures", "demo-app");
const PACK = path.join(ROOT, "packs", "sa-commerce");
const PRODUCT = path.join(IOS_FIXTURES, "product-to-cart");

/**
 * The sa-commerce rules name the web and Android only, so an iOS run would apply none of them. The test widens each rule
 * to iOS in memory, to exercise the run; the pack files are not changed here.
 */
const pack = loadPack(PACK);
const iosPack = {
  ...pack,
  rules: pack.rules.map((rule) => ({
    ...rule,
    appliesTo: { ...rule.appliesTo, platforms: [...rule.appliesTo.platforms, "ios" as const] },
  })),
};
const profile = profileOf(loadConfig(path.join(DEMO, "meyar.config.yaml")));
const BACKEND = { url: "http://127.0.0.1:4100", confirmedNotProduction: "2026-12-07" };

/** The map of the run: the iOS entries for the product's add-to-cart button and the cart's summary. */
const map = iosMapViewInput({
  "product.add_to_cart": { screen: "product", find: { id: "add_to_cart" } },
  "cart.summary": { screen: "cart", find: { id: "order_summary" } },
});

function iosMapViewInput(elements: Record<string, unknown>): MeyarMap {
  return { version: 1, ios: { elements } } as unknown as MeyarMap;
}

/** Two journeys, each one press, from the same start screen: the second one is a fresh journey of its own. */
const scenarios = parseScenarios(
  "ios-runner.yaml",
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

/** The fixed options of an iOS run over `sim`; the helper's location is passed in so no helper is needed. */
function optionsFor(sim: FakeSim, extra: Partial<IosRunOptions> = {}) {
  return {
    app: FAKE_APP,
    backend: BACKEND,
    signedIn: false,
    urlSchemes: ["meyardemo"],
    platform: "darwin",
    helperProject: "/unused/MeyarHelper.xcodeproj",
    helperVersion: "0.1.0",
    connect: () => sim,
    ...extra,
  };
}

function runWith(
  sim: FakeSim,
  options: {
    readonly scenarios?: typeof scenarios;
    readonly ios?: Partial<IosRunOptions>;
  } = {},
): Promise<RunReport> {
  return runChecks({
    platform: "ios",
    storeUrl: "",
    ios: optionsFor(sim, options.ios),
    pack: iosPack,
    map,
    scenarios: options.scenarios ?? scenarios,
    profile,
    version: "test",
  });
}

describe("an iOS run end to end", () => {
  it("opens a cold app for each journey, starts the helper once, and reports the iOS shape", async () => {
    const sim = new FakeSim(loadIosGraph(PRODUCT));
    const report = await runWith(sim);

    expect(report.platform).toBe("ios");
    expect(report.store).toBe(FAKE_APP);
    expect(report.profile.platform).toBe("ios");
    expect(report.app).toMatchObject({ id: FAKE_APP });
    expect(report.environment).toMatchObject({
      udid: FAKE_UDID,
      appLanguageRead: false,
      appearance: "light",
      textSize: "large",
      language: "en",
      helper: { name: "MeyarHelper", version: "0.1.0" },
      screen: { width: 390, height: 844, scale: 3 },
    });
    expect(report.backend).toEqual({ ...BACKEND, signedIn: false });

    // Two journeys, each from a cold app; the helper is started once for the run and stopped last.
    expect(sim.count("stopApp")).toBe(2);
    expect(sim.count("helperStart")).toBe(1);
    expect(sim.count("helperStop")).toBe(1);
    expect(sim.calls[sim.calls.length - 1]?.operation).toBe("helperStop");
    // Each journey reached its step: the step is on the record of its own scenario.
    expect(report.steps.map((step) => step.scenario)).toEqual(["first-cart", "second-cart"]);
  });

  it("gives the second journey its own surface after the first journey's step", async () => {
    const sim = new FakeSim(loadIosGraph(PRODUCT));
    const report = await runWith(sim);

    const starts = sim.calls
      .map((call, index) => ({ call, index }))
      .filter(({ call }) => call.operation === "stopApp")
      .map(({ index }) => index);
    expect(starts).toHaveLength(2);
    // Between the two journeys' cold starts, the first journey's step was made: it is on the record first.
    expect(report.steps[0]?.scenario).toBe("first-cart");
    expect(report.steps[1]?.scenario).toBe("second-cart");
  });

  it("reports an empty left-app list when the journey never leaves the app", async () => {
    const sim = new FakeSim(loadIosGraph(PRODUCT));
    const report = await runWith(sim, { scenarios: scenarios.slice(0, 1) });

    expect(report.platform).toBe("ios");
    expect(report.leftApp).toEqual([]);
  });
});

describe("the helper on an iOS run", () => {
  /** A Simulator whose app cannot be stopped: the journey throws before any press. */
  class ThrowingStop extends FakeSim {
    override stopApp(): Promise<void> {
      return Promise.reject(new Error("the simulator tool failed"));
    }
  }

  it("is stopped and removed when a journey throws, and the throw reaches the caller", async () => {
    const sim = new ThrowingStop(loadIosGraph(PRODUCT));
    await expect(runWith(sim)).rejects.toThrow("the simulator tool failed");

    expect(sim.count("helperStart")).toBe(1);
    expect(sim.count("helperStop")).toBe(1);
    expect(sim.calls[sim.calls.length - 1]?.operation).toBe("helperStop");
  });
});

describe("the preflight of an iOS run", () => {
  it("refuses a link whose scheme is not declared before the Simulator is touched", async () => {
    const sim = new FakeSim(loadIosGraph(PRODUCT));
    const refused = runWith(sim, {
      ios: { slots: { product: "https://example.com/product" } },
    });
    await expect(refused).rejects.toBeInstanceOf(RunError);
    await expect(refused).rejects.toThrow("uses the scheme https, which Meyar will not open");
    expect(sim.count("devices")).toBe(0);
    expect(sim.calls).toHaveLength(0);
  });

  it("refuses a host that is not macOS with the iOS host message", async () => {
    const sim = new FakeSim(loadIosGraph(PRODUCT));
    const linux = runWith(sim, { ios: { platform: "linux" } });
    await expect(linux).rejects.toBeInstanceOf(IosRunError);
    await expect(linux).rejects.toMatchObject({ code: "not_macos" });
    expect(sim.calls).toHaveLength(0);
  });

  it("refuses an iOS run that names no ios settings, before the Simulator is touched", async () => {
    const sim = new FakeSim(loadIosGraph(PRODUCT));
    await expect(
      runChecks({
        platform: "ios",
        storeUrl: "",
        pack: iosPack,
        map,
        scenarios,
        profile,
        version: "test",
      }),
    ).rejects.toBeInstanceOf(RunError);
    expect(sim.calls).toHaveLength(0);
  });
});

describe("the map of an iOS run", () => {
  it("reads only the ios entries and shapes them as the web's (screen becomes page)", () => {
    const shaped = iosMapView(map);
    expect(shaped.elements["product.add_to_cart"]).toEqual({
      page: "product",
      find: { id: "add_to_cart" },
    });
  });
});
