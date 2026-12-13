import path from "node:path";
import { describe, expect, it } from "vitest";
import type { Clock } from "../src/android/screen.js";
import { AndroidSurface } from "../src/android/session.js";
import { loadConfig, profileOf } from "../src/config/load.js";
import type { Contact } from "../src/config/schema.js";
import { loadMap } from "../src/map/load.js";
import type { MapElement, MeyarMap } from "../src/map/schema.js";
import { loadPack } from "../src/pack/load.js";
import type { ElementDefinition } from "../src/pack/schema.js";
import { normalizeProfile, type Platform } from "../src/profile.js";
import { androidMapView } from "../src/run/android.js";
import { evaluateRule } from "../src/run/evaluate.js";
import { resolveElement } from "../src/run/resolve.js";
import { runScenario, type ScenarioOutcome } from "../src/run/runner.js";
import { loadScenarios, type RunnableScenario, requireRunnable } from "../src/run/scenario.js";
import type { Surface } from "../src/surface/surface.js";
import { createFakeDevice, expectNoDisallowedCalls, type FakeDevice } from "./support/fake-adb.js";
import { type Graph, loadGraph } from "./support/screens.js";

/**
 * The shared runner and the resolver on the Android surface, one feature per test. The journeys are the small ones in
 * `fixtures/android/journey/runner/` (their own screens, map and scenarios); the web's behaviour is not under test.
 */

const ROOT = path.resolve(import.meta.dirname, "../../..");
const DEMO = path.join(ROOT, "fixtures", "demo-app");
const PACK = path.join(ROOT, "packs", "sa-commerce");
const RUNNER = path.join(import.meta.dirname, "fixtures", "android", "journey", "runner");
const APP = "dev.meyar.demo.store";
const RESTART = "meyardemo://home";

const graph = loadGraph(RUNNER);
const pack = loadPack(PACK);
const map: MeyarMap = androidMapView(loadMap(path.join(RUNNER, "meyar.map.json")));
const scenarios = loadScenarios(path.join(RUNNER, "scenarios.yaml"), "android");
const contact: Contact | null = loadConfig(path.join(DEMO, "meyar.config.yaml")).contact ?? null;
const profile = normalizeProfile({
  ...profileOf(loadConfig(path.join(DEMO, "meyar.config.yaml"))),
  platform: "android",
});

function scenario(id: string): RunnableScenario {
  const found = requireRunnable(scenarios).find((candidate) => candidate.id === id);
  if (found === undefined) throw new Error(`the runner scenarios have no ${id}`);
  return found;
}

/** A clock that moves only when it sleeps, so a settle costs no real time. */
function fakeClock(): Clock {
  let at = 1_000_000;
  return {
    now: () => at,
    sleep: (ms: number) => {
      at += ms;
      return Promise.resolve();
    },
  };
}

function rig(options: { readonly restartLink?: string | null; readonly on?: Graph } = {}): {
  readonly device: FakeDevice;
  readonly surface: AndroidSurface;
} {
  const device = createFakeDevice(options.on ?? graph);
  const surface = new AndroidSurface({
    adb: device.adb,
    app: APP,
    clock: fakeClock(),
    wait: () => Promise.resolve(),
    restartLink: options.restartLink ?? null,
  });
  return { device, surface };
}

/** One scenario through the shared runner. The needs are the ones a run would compute for the rules it applies. */
function play(
  id: string,
  options: {
    readonly surface: AndroidSurface;
    readonly map?: MeyarMap;
    readonly needsByPage?: ReadonlyMap<string, readonly string[]>;
    readonly stepLimitMs?: number;
    readonly afterPage?: (page: string) => Promise<void>;
  },
): Promise<ScenarioOutcome> {
  return runScenario({
    surface: options.surface,
    scenario: scenario(id),
    pack,
    map: options.map ?? map,
    needsByPage: options.needsByPage ?? new Map(),
    storeUrl: new URL(`android-app://${APP}`),
    deadline: Date.now() + 60_000,
    contact,
    ...(options.stepLimitMs === undefined ? {} : { stepLimitMs: options.stepLimitMs }),
    ...(options.afterPage === undefined ? {} : { afterPage: options.afterPage }),
  });
}

/** The text the sink was asked to type, in order, without the shell quotes. */
function typedValues(device: FakeDevice): string[] {
  return device.calls
    .filter((call) => call.includes("input") && call.includes("text"))
    .map((call) => String(call.at(-1)).replace(/^'(.*)'$/u, "$1"));
}

describe("fill_contact on Android", () => {
  it("types each form of the phone that is digits and plus, and reads how many the store refused", async () => {
    const { device, surface } = rig();
    const outcome = await play("contact-phone", { surface });

    expect(outcome.steps.map((step) => step.outcome)).toEqual(["done", "done"]);
    expect(outcome.steps[1]?.note).toBeUndefined();
    expect(typedValues(device)).toEqual([
      "0512345678",
      "+966512345678",
      "00966512345678",
      "966512345678",
    ]);
    // Only the first form is valid for the fake store: the other three are refused through the field's error find.
    expect(outcome.observations.get("checkout")?.get("checkout.mobile")).toEqual({
      state: "found",
      value: 3,
      readings: { rejected: 3 },
    });
    expectNoDisallowedCalls(device);
  });

  it("types the address parts that are digits, leaves a street name untyped and says which in a note", async () => {
    const { device, surface } = rig();
    const outcome = await play("contact-address", { surface });

    expect(outcome.steps.map((step) => step.outcome)).toEqual(["done", "done"]);
    expect(outcome.steps[1]?.note).toBe(
      "not typed (not digits): checkout.street, checkout.district, checkout.city",
    );
    // The note names element ids only, never the words of the app or of the project.
    expect(outcome.steps[1]?.note ?? "").not.toMatch(/[؀-ۿ]/u);
    expect(typedValues(device)).toEqual(["1234", "12345", "5678"]);
    expectNoDisallowedCalls(device);
  });

  it("ends the step failed when a field's map entry has no error find", async () => {
    const { device, surface } = rig();
    const bare: MeyarMap = {
      ...map,
      elements: {
        ...map.elements,
        "checkout.building_number": {
          page: "checkout",
          find: { id: "field_building_number" },
        } as MapElement,
      },
    };
    const outcome = await play("contact-address", { surface, map: bare });

    expect(outcome.steps[1]).toMatchObject({
      outcome: "failed",
      element: "checkout.building_number",
      reason: "step_failed",
    });
    expect(outcome.blocking).toEqual({ kind: "failed" });
    expectNoDisallowedCalls(device);
  });
});

describe("the step limit", () => {
  /** A surface whose open never returns: the step can only end by its limit. */
  class SlowSurface extends AndroidSurface {
    override open(_target: string): Promise<"opened" | "refused" | "failed"> {
      return new Promise<"opened" | "refused" | "failed">(() => undefined);
    }
  }

  it("ends a step that takes longer than the limit as failed, stops the scenario, and closes the surface", async () => {
    const device = createFakeDevice(graph);
    const surface = new SlowSurface({
      adb: device.adb,
      app: APP,
      clock: fakeClock(),
      wait: () => Promise.resolve(),
    });
    const outcome = await play("contact-phone", { surface, stepLimitMs: 5 });

    expect(outcome.steps.map((step) => step.outcome)).toEqual(["failed", "skipped"]);
    expect(outcome.blocking).toEqual({ kind: "failed" });

    await surface.close();
    await expect(AndroidSurface.prototype.open.call(surface, "meyardemo://home")).rejects.toThrow(
      "the surface is closed",
    );
    expectNoDisallowedCalls(device);
  });
});

describe("the step limit of a step that works through several values", () => {
  /** A fill that takes `ms` of real time, as a slow emulator does. */
  class SlowFill extends AndroidSurface {
    static ms = 0;
    override async fill(
      handle: Parameters<AndroidSurface["fill"]>[0],
      text: string,
    ): Promise<void> {
      await new Promise<void>((resolve) => setTimeout(resolve, SlowFill.ms));
      return super.fill(handle, text);
    }
  }

  function slowRig(ms: number): { readonly device: FakeDevice; readonly surface: AndroidSurface } {
    SlowFill.ms = ms;
    const device = createFakeDevice(graph);
    const surface = new SlowFill({
      adb: device.adb,
      app: APP,
      clock: fakeClock(),
      wait: () => Promise.resolve(),
    });
    return { device, surface };
  }

  it("gives the limit again after each value, so four forms of a phone take longer than one limit in all", async () => {
    const { device, surface } = slowRig(60);
    const started = Date.now();
    const outcome = await play("contact-phone", { surface, stepLimitMs: 150 });

    expect(outcome.steps.map((step) => step.outcome)).toEqual(["done", "done"]);
    expect(typedValues(device).length).toBeGreaterThan(2);
    // More than one limit went by in all: the step was not cut, because every value finished inside its own limit.
    expect(Date.now() - started).toBeGreaterThan(150);
    expectNoDisallowedCalls(device);
  });

  it("still cuts a single value that takes longer than the limit", async () => {
    const { device, surface } = slowRig(400);
    const outcome = await play("contact-phone", { surface, stepLimitMs: 150 });

    expect(outcome.steps.map((step) => step.outcome)).toEqual(["done", "failed"]);
    expect(outcome.blocking).toEqual({ kind: "failed" });
    await surface.close();
    expectNoDisallowedCalls(device);
  });
});

describe("the photos taken after a step", () => {
  it("never turn a step that worked into a failed one, however long they take", async () => {
    const { device, surface } = rig();
    const pages: string[] = [];
    const outcome = await play("contact-phone", {
      surface,
      stepLimitMs: 100,
      // A photo that never finishes: the step already succeeded and its readings are kept.
      afterPage: (page) => {
        pages.push(page);
        return new Promise<void>(() => undefined);
      },
    });

    expect(outcome.steps.map((step) => step.outcome)).toEqual(["done", "done"]);
    expect(outcome.blocking).toBeNull();
    expect(pages.length).toBeGreaterThan(0);
    expect(outcome.observations.get("checkout")?.get("checkout.mobile")).toBeDefined();
    expectNoDisallowedCalls(device);
  });

  it("are asked for after the page was read, once per step that reached a page, and an error in them is not the step's", async () => {
    const { device, surface } = rig();
    const pages: string[] = [];
    const outcome = await play("contact-phone", {
      surface,
      afterPage: (page) => {
        pages.push(page);
        return Promise.reject(new Error("no photo"));
      },
    });

    expect(outcome.steps.map((step) => step.outcome)).toEqual(["done", "done"]);
    expect(pages).toEqual(["checkout", "checkout"]);
    expectNoDisallowedCalls(device);
  });
});

describe("a screen that never settles", () => {
  it("is could-not-test, reason not_settled, for the rule that reads it", async () => {
    const { device, surface } = rig();
    const needs = new Map([["checkout", ["checkout.vat", "checkout.total"]]]);
    const outcome = await play("slow-checkout", { surface, needsByPage: needs });

    const rule = pack.rules.find((candidate) => candidate.id === "checkout.vat");
    if (rule === undefined) throw new Error("the pack has no checkout.vat rule");
    const result = evaluateRule(rule, {
      map,
      constants: pack.constants,
      profile,
      observations: outcome.observations,
      blocking: outcome.blocking,
    });
    expect(result).toMatchObject({ status: "could_not_test", reason: "not_settled" });
    expectNoDisallowedCalls(device);
  });
});

describe("a departure from the app", () => {
  it("refuses the press that leaves the app, lists the package, presses nothing after it, and brings the app back", async () => {
    const { device, surface } = rig({ restartLink: RESTART });
    const outcome = await play("product-leaves", { surface });

    expect(outcome.steps.map((step) => step.outcome)).toEqual(["done", "refused", "skipped"]);
    expect(outcome.steps[1]?.reason).toBe("blocked_by_safety");
    expect(outcome.leftApp).toEqual([
      { scenario: "product-leaves", step: 1, package: "com.android.settings" },
    ]);
    // The only tap of the run is the press that left the app; nothing was pressed after it.
    expect(device.calls.filter((call) => call.includes("tap"))).toHaveLength(1);
    expect(device.screen()).toBe("home");
    expectNoDisallowedCalls(device);
  });
});

describe("a crash", () => {
  it("is a failed step, not a departure", async () => {
    const { device, surface } = rig({ restartLink: RESTART });
    const outcome = await play("crash", { surface });

    expect(outcome.steps[0]).toMatchObject({ outcome: "failed", reason: "step_failed" });
    expect(outcome.leftApp).toEqual([]);
    expect(device.screen()).toBe("home");
    expectNoDisallowedCalls(device);
  });
});

/**
 * The same Android surface, reporting the iOS platform. Only the platform the shared code reads is changed: every
 * method is the Android one, bound to the real surface, so a run on it behaves as the Android run does.
 */
function asIos(surface: AndroidSurface): AndroidSurface {
  return new Proxy(surface, {
    get(target, property) {
      if (property === "platform") return "ios";
      const value: unknown = Reflect.get(target, property, target);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
}

describe("fill_contact on an iOS app", () => {
  it("types only the digits of the address parts and says which parts were left untyped, as on Android", async () => {
    const { device, surface } = rig();
    const outcome = await play("contact-address", { surface: asIos(surface) });

    expect(outcome.steps.map((step) => step.outcome)).toEqual(["done", "done"]);
    expect(outcome.steps[1]?.note).toBe(
      "not typed (not digits): checkout.street, checkout.district, checkout.city",
    );
    expect(typedValues(device)).toEqual(["1234", "12345", "5678"]);
    expectNoDisallowedCalls(device);
  });
});

describe("a layout that cannot be read", () => {
  const layout = { type: "layout" } as ElementDefinition;
  const mapped = { page: "checkout", find: { id: "delivery.map" } } as MapElement;

  /** A surface that finds one visible node, whose layout cannot be read on any platform. */
  function unreadable(platform: Platform): Surface {
    const stub = {
      platform,
      candidates: () =>
        Promise.resolve({
          state: "ok",
          items: [{ visible: true, text: "", label: "Delivery" }],
          handleOf: () => "node",
        }),
      readLayout: () => Promise.resolve(null),
    };
    return stub as unknown as Surface;
  }

  it("is unreadable_value on an iOS app, as on Android", async () => {
    expect(await resolveElement(unreadable("ios"), mapped, layout)).toEqual({
      state: "stale",
      why: "unreadable_value",
    });
  });

  it("is still element_not_found on the web", async () => {
    expect(await resolveElement(unreadable("web"), mapped, layout)).toEqual({
      state: "stale",
      why: "element_not_found",
    });
  });
});
