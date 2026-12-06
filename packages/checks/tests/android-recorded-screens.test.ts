import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { parseDump } from "../src/android/dump.js";
import { AndroidSurface } from "../src/android/session.js";
import type { ScreenshotSaver } from "../src/browser/screenshot.js";
import { androidOf, loadConfig, profileOf } from "../src/config/load.js";
import { checkPageElements } from "../src/map/check.js";
import { loadMap } from "../src/map/load.js";
import { loadPack } from "../src/pack/load.js";
import { androidMapView } from "../src/run/android.js";
import { runChecks } from "../src/run/run.js";
import { loadApprovedScenarios } from "../src/run/scenario.js";
import { createFakeDevice, expectNoDisallowedCalls } from "./support/fake-adb.js";
import { type Graph, loadGraph } from "./support/screens.js";

/**
 * The fake device over what the emulator really showed (T093). `fixtures/demo-app/recorded/screens/` holds the dumps of
 * the clean demo app's screens, recorded by `tests/e2e/android/record-screens.test.ts` in the `record` mode of the android
 * workflow, and the graph the recorder walked between them. Nothing here is written by hand: if the app's screens change,
 * the recording is made again and these tests say what the engine makes of the new screens.
 */

const ROOT = path.resolve(import.meta.dirname, "../../..");
const DEMO = path.join(ROOT, "fixtures", "demo-app");
const RECORDED = path.join(DEMO, "recorded", "screens");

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
const committed = loadMap(path.join(DEMO, "meyar.map.json"));
const view = androidMapView(committed);
const pack = loadPack(path.join(ROOT, "packs", "sa-commerce"));
const recorded: Graph = loadGraph(RECORDED);

const folders: string[] = [];
afterAll(() => {
  for (const folder of folders) rmSync(folder, { recursive: true, force: true });
});

/** The screen of the recording that shows each page of the map (a page of the map is a name, not always a screen). */
const PAGES: ReadonlyArray<readonly [page: string, screen: string]> = [
  ["home", "home"],
  ["category", "home"],
  ["product", "product"],
  ["cart", "cart"],
  ["checkout", "checkout"],
  ["checkout_phone", "checkout"],
  ["checkout_address", "checkout"],
  ["sorted", "sorted"],
];

const noPhotos = {
  saveBytes: () => Promise.resolve("evidence/shot.png"),
} as unknown as ScreenshotSaver;

describe("the recording", () => {
  it("is a graph of screens that all parse, with the transitions the recorder walked", () => {
    for (const [name, screen] of Object.entries(recorded.screens)) {
      expect(() => parseDump(screen.xml, 1, 0), name).not.toThrow();
    }
    expect(recorded.start).toBe("home");
    expect(recorded.display).toEqual({ width: 1080, height: 2400 });
    expect(recorded.transitions.length).toBeGreaterThanOrEqual(5);
  });

  it("holds an error line with text on each error screen, and none on the clean checkout", () => {
    const errorOf = (screen: string, id: string): string | undefined =>
      parseDump(recorded.screens[screen]?.xml ?? "", 1, 0).nodes.find(
        (node) => node.resourceId === id,
      )?.text;
    for (const [screen, id] of [
      ["checkout_error_mobile", "field_mobile_error"],
      ["checkout_error_building", "field_building_number_error"],
      ["checkout_error_postal", "field_postal_code_error"],
      ["checkout_error_additional", "field_additional_number_error"],
    ] as const) {
      expect(errorOf(screen, id)?.length, screen).toBeGreaterThan(0);
    }
    expect(errorOf("checkout", "field_mobile_error")).toBeUndefined();
  });
});

describe("the map of the demo app on the recorded screens", () => {
  it.each(PAGES)(
    "finds every mapped element of the page %s on the screen %s",
    async (page, screen) => {
      const device = createFakeDevice({ ...recorded, start: screen });
      const surface = new AndroidSurface({
        adb: device.adb,
        app: APP,
        clock: { now: () => 0, sleep: () => Promise.resolve() },
        wait: () => Promise.resolve(),
      });
      const checks = await checkPageElements(surface, page, view, pack, noPhotos);
      const expected = Object.entries(view.elements).filter(([, entry]) => entry.page === page);
      expect(checks.length).toBe(expected.length);
      for (const check of checks) {
        const confirmedAbsent = "state" in (view.elements[check.element] ?? {});
        expect(check.status, `${check.element} on ${page}`).toBe(confirmedAbsent ? "absent" : "ok");
      }
      expectNoDisallowedCalls(device);
    },
    60_000,
  );

  it("reads the money of the checkout as the clean store has it", async () => {
    const device = createFakeDevice({ ...recorded, start: "checkout" });
    const surface = new AndroidSurface({
      adb: device.adb,
      app: APP,
      clock: { now: () => 0, sleep: () => Promise.resolve() },
      wait: () => Promise.resolve(),
    });
    const checks = await checkPageElements(surface, "checkout", view, pack, noPhotos);
    const value = (element: string): number | null | undefined =>
      checks.find((check) => check.element === element)?.value as number | null | undefined;
    expect(value("checkout.items")).toBe(58);
    expect(value("checkout.shipping")).toBe(25);
    expect(value("checkout.vat")).toBe(10.83);
    expect(value("checkout.total")).toBe(83);
  }, 60_000);
});

describe("the journeys that type nothing, on the recorded screens", () => {
  it("pass the rules they reach, and send nothing a shopper could not", async () => {
    const device = createFakeDevice(recorded);
    const evidence = mkdtempSync(path.join(os.tmpdir(), "meyar-recorded-"));
    folders.push(evidence);
    const scenarios = loadApprovedScenarios(
      path.join(DEMO, "meyar.scenarios.yaml"),
      "android",
    ).filter((scenario) => scenario.id !== "checkout-contact-forms");
    const report = await runChecks({
      platform: "android",
      storeUrl: "",
      android: { app: APP, backend: BACKEND, signedIn: false, connect: () => device.adb },
      pack,
      map: committed,
      scenarios,
      profile: profileOf(config),
      contact: config.contact ?? null,
      version: "test",
      evidenceDir: evidence,
    });
    const status = (rule: string): string | undefined =>
      report.results.find((result) => result.ruleId === rule)?.status;
    for (const rule of [
      "checkout.vat-shown",
      "checkout.vat",
      "checkout.prices-include-vat",
      "checkout.totals",
      "payments.mada",
      "catalogue.sort",
      "arabic.direction",
    ]) {
      expect(status(rule), rule).toBe("pass");
    }
    expectNoDisallowedCalls(device);
  }, 120_000);
});
