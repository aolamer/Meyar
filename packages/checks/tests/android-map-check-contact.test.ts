import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { androidOf, loadConfig } from "../src/config/load.js";
import { loadMap } from "../src/map/load.js";
import { loadPack } from "../src/pack/load.js";
import { loadApprovedScenarios } from "../src/run/scenario.js";
import { checkAndroidMap } from "../src/run/tools.js";
import { createFakeDevice, expectNoDisallowedCalls } from "./support/fake-adb.js";
import { loadGraph } from "./support/screens.js";

/**
 * The Android map check on the fake device, over the four approved journeys of the demo app. The contact-form journey
 * reaches the phone and address pages only when the project's contact details are given to the runner: without them
 * every `fill_contact` step is not run and the fields of those pages are listed as not reached, whatever the map says.
 */

const ROOT = path.resolve(import.meta.dirname, "../../..");
const DEMO = path.join(ROOT, "fixtures", "demo-app");
const RULES = path.join(import.meta.dirname, "fixtures", "android", "rules");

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
const map = loadMap(path.join(DEMO, "meyar.map.json"));
const scenarios = loadApprovedScenarios(path.join(DEMO, "meyar.scenarios.yaml"), "android");
const pack = loadPack(path.join(ROOT, "packs", "sa-commerce"));

const folders: string[] = [];
afterAll(() => {
  for (const folder of folders) rmSync(folder, { recursive: true, force: true });
});

const FORM_FIELDS = [
  "checkout.mobile",
  "checkout.building_number",
  "checkout.postal_code",
  "checkout.additional_number",
] as const;

async function check(contact: typeof config.contact | null) {
  const device = createFakeDevice(loadGraph(RULES));
  const outDir = mkdtempSync(path.join(os.tmpdir(), "meyar-mapcheck-"));
  folders.push(outDir);
  const checks = await checkAndroidMap({
    android: { app: APP, backend: BACKEND, signedIn: false, connect: () => device.adb },
    pack,
    map,
    scenarios,
    outDir,
    contact: contact ?? null,
  });
  return { device, checks };
}

describe("the Android map check and the contact details", () => {
  it("photographs the fields of the phone and address pages when the contact details are given", async () => {
    const { device, checks } = await check(config.contact);
    for (const element of FORM_FIELDS) {
      const found = checks.find((item) => item.element === element);
      expect(found?.status, element).toBe("ok");
      expect(found?.screenshot, `a photo for ${element}`).not.toBeNull();
    }
    expectNoDisallowedCalls(device);
  }, 120_000);

  it("lists those fields as not reached when no contact details are given, and types nothing", async () => {
    const { device, checks } = await check(null);
    for (const element of FORM_FIELDS) {
      expect(checks.find((item) => item.element === element)?.status, element).toBe("not_reached");
    }
    expect(device.calls.some((call) => call.includes("text"))).toBe(false);
    expectNoDisallowedCalls(device);
  }, 120_000);
});
