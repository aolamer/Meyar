import { readFileSync } from "node:fs";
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

  it("have a map that names elements the pack defines, and markers of a page by a find of one element", () => {
    const entries = Object.entries(map.android?.elements ?? {});
    expect(entries.length).toBeGreaterThan(0);
    for (const [name, entry] of entries) {
      if (pack.elements.has(name)) continue;
      // An entry the pack does not define only tells the page (runner.ts, the page check): it must name one element.
      const find =
        "find" in entry ? (entry.find as { id?: string; text?: string; name?: string }) : {};
      expect(
        find.id !== undefined || find.text !== undefined || find.name !== undefined,
        `${name} is not defined by the pack, and its find does not name one element`,
      ).toBe(true);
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

describe("the demo app's analytics (T045)", () => {
  const KOTLIN = path.join(
    APP_DIR,
    "app",
    "src",
    "main",
    "kotlin",
    "dev",
    "meyar",
    "demo",
    "store",
  );
  const analytics = readFileSync(path.join(KOTLIN, "Analytics.kt"), "utf8");
  const sample = readFileSync(
    path.join(APP_DIR, "recorded", "14-analytics", "journey-lines.txt"),
    "utf8",
  )
    .split("\n")
    .filter((line) => line.length > 0);

  it("has Analytics.kt, which writes only while the debug property names the app", () => {
    expect(analytics.length).toBeGreaterThan(0);
    expect(analytics).toContain('DEBUG_PROPERTY = "debug.firebase.analytics.app"');
    expect(analytics).toContain('APP_PACKAGE = "dev.meyar.demo.store"');
    // Every Log call comes after the gate, and the gate is the first thing logEvent does.
    const gate = analytics.indexOf("if (debugPropertyValue() != APP_PACKAGE) return");
    expect(gate).toBeGreaterThan(0);
    for (const call of ["Log.i(", "Log.v("]) {
      expect(analytics.indexOf(call), call).toBeGreaterThan(gate);
    }
  });

  it("names the four events and the three bug ids", () => {
    for (const event of ["screen_view", "view_item", "add_to_cart", "begin_checkout"]) {
      expect(analytics, event).toContain(`"${event}"`);
    }
    for (const bug of [
      "track-missing-add-to-cart",
      "track-value-without-vat",
      "track-missing-param",
    ]) {
      expect(analytics, bug).toContain(`switches.bug("${bug}")`);
    }
  });

  it("writes the sample lines in research 12's two forms, each event twice", () => {
    const fe =
      /^I FA\s+: Logging event \(FE\): ([a-z_]+)\((_[a-z]+)\), Bundle\[\{ga_event_origin\(_o\)=app, .+\}\]$/;
    const svc =
      /^V FA-SVC\s+: Logging event: origin=app,name=([a-z_]+)\((_[a-z]+)\),params=Bundle\[\{.+\}\]$/;
    const names = new Set<string>();
    for (let i = 0; i < sample.length; i += 2) {
      const first = fe.exec(sample[i] ?? "");
      const second = svc.exec(sample[i + 1] ?? "");
      expect(first, sample[i]).not.toBeNull();
      expect(second, sample[i + 1]).not.toBeNull();
      expect(second?.[1]).toBe(first?.[1]);
      names.add(first?.[1] ?? "");
    }
    expect([...names].sort()).toEqual([
      "add_to_cart",
      "begin_checkout",
      "screen_view",
      "view_item",
    ]);
  });
});
