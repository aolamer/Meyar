import path from "node:path";
import { describe, expect, it } from "vitest";
import { loadConfig, profileOf } from "../../packages/checks/src/config/load.js";
import { loadMap } from "../../packages/checks/src/map/load.js";
import { loadPack } from "../../packages/checks/src/pack/load.js";
import { appliesToPlatform } from "../../packages/checks/src/profile.js";
import { approvalStatus, loadScenarios } from "../../packages/checks/src/run/scenario.js";

const ROOT = path.resolve(import.meta.dirname, "../..");
const APP_DIR = path.join(ROOT, "fixtures", "demo-app");
const PACK_DIR = path.join(ROOT, "packs", "sa-commerce");

const config = loadConfig(path.join(APP_DIR, "meyar.config.yaml"));
const map = loadMap(path.join(APP_DIR, "meyar.map.json"));
const pack = loadPack(PACK_DIR);
const androidProfile = { ...profileOf(config), platform: "android" as const };

describe("the demo app's project files", () => {
  it("name the app and a backend that is confirmed not to be production", () => {
    expect(config.android?.app).toBe("dev.meyar.demo.store");
    expect(config.android?.backend?.url).toBe("http://10.0.2.2:4100");
    expect(config.android?.backend?.confirmed_not_production).toBeTruthy();
    expect(config.android?.serial).toBeUndefined();
  });

  it("have a map that only names elements the pack defines", () => {
    const names = Object.keys(map.android?.elements ?? {});
    expect(names.length).toBeGreaterThan(0);
    for (const name of names) {
      expect(pack.elements.has(name), `${name} is not defined by the pack`).toBe(true);
    }
  });

  it("map every element the rules for Android need", () => {
    const mapped = new Set(Object.keys(map.android?.elements ?? {}));
    const missing: string[] = [];
    for (const rule of pack.rules) {
      if (!appliesToPlatform(rule.appliesTo, androidProfile)) continue;
      for (const need of rule.needs) {
        if (!mapped.has(need.element)) missing.push(`${rule.id} needs ${need.element}`);
      }
    }
    expect(missing).toEqual([]);
  });

  it("give every journey an approval that still holds", () => {
    const journeys = loadScenarios(path.join(APP_DIR, "meyar.scenarios.yaml"), "android");
    expect(journeys.map((journey) => journey.id).sort()).toEqual([
      "arabic-pages",
      "checkout-contact-forms",
      "product-to-checkout",
      "sort-by-price",
    ]);
    for (const journey of journeys) {
      expect(approvalStatus(journey), journey.id).toBe("approved");
    }
  });

  it("define every slot the journeys open", () => {
    const slots = new Set(Object.keys(map.android?.slots ?? {}));
    for (const slot of ["product", "home", "category", "arabic_home"]) {
      expect(slots.has(slot), slot).toBe(true);
    }
  });
});
