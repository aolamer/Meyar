import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { PNG } from "pngjs";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { androidOf, loadConfig, profileOf } from "../src/config/load.js";
import { loadMap } from "../src/map/load.js";
import type { MeyarMap } from "../src/map/schema.js";
import { loadPack } from "../src/pack/load.js";
import { runChecks } from "../src/run/run.js";
import { loadApprovedScenarios, type Scenario } from "../src/run/scenario.js";
import type { RuleResult, RunReport } from "../src/run/types.js";
import { RunError } from "../src/scan/errors.js";
import { createFakeDevice, expectNoDisallowedCalls, type FakeDevice } from "./support/fake-adb.js";
import { type Graph, loadGraph } from "./support/screens.js";

/**
 * The first Android journey (`product-to-checkout`, approved in `fixtures/demo-app/meyar.scenarios.yaml`) run through
 * the whole stack on the fake device: `runChecks`, the preflight, the Android map view, the surface and the rules.
 * No emulator is used. The journey file is read as it is committed, so its approval hash is the real one.
 */

const ROOT = path.resolve(import.meta.dirname, "../../..");
const DEMO = path.join(ROOT, "fixtures", "demo-app");
const PACK = path.join(ROOT, "packs", "sa-commerce");
const JOURNEY = path.join(import.meta.dirname, "fixtures", "android", "journey");
const EMULATOR = "emulator-5554";
const JOURNEY_ID = "product-to-checkout";
const HARD_WORDS = /KEYCODE_(?:ENTER|DPAD_\w+)/u;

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
const pack = loadPack(PACK);
const map: MeyarMap = loadMap(path.join(DEMO, "meyar.map.json"));
const journey: readonly Scenario[] = loadApprovedScenarios(
  path.join(DEMO, "meyar.scenarios.yaml"),
  "android",
).filter((scenario) => scenario.id === JOURNEY_ID);
const profile = profileOf(config);
const contact = config.contact ?? null;

let evidenceDir: string;

beforeEach(() => {
  evidenceDir = mkdtempSync(path.join(os.tmpdir(), "meyar-journey-"));
});

afterEach(() => {
  rmSync(evidenceDir, { recursive: true, force: true });
});

/** One run of the journey against a fake device that shows `graph`. The device is returned with the report. */
async function runOn(
  graph: Graph,
): Promise<{ readonly device: FakeDevice; readonly report: RunReport }> {
  const device = createFakeDevice(graph);
  const report = await runChecks({
    platform: "android",
    storeUrl: "",
    android: {
      app: APP,
      backend: BACKEND,
      signedIn: false,
      connect: () => device.adb,
    },
    pack,
    map,
    scenarios: journey,
    profile,
    contact,
    version: "test",
    evidenceDir,
  });
  return { device, report };
}

function resultOf(report: RunReport, ruleId: string): RuleResult {
  const found = report.results.find((result) => result.ruleId === ruleId);
  if (found === undefined) throw new Error(`the report has no result for ${ruleId}`);
  return found;
}

const graph = loadGraph(JOURNEY);

/** The same journey with another checkout screen: the screens and transitions are shared, only the XML differs. */
function withCheckout(base: Graph, xmlFile: string): Graph {
  const xml = readFileSync(path.join(JOURNEY, xmlFile), "utf8").trim();
  const checkout = base.screens.checkout;
  if (checkout === undefined) throw new Error("the journey graph has no checkout screen");
  return { ...base, screens: { ...base.screens, checkout: { ...checkout, xml } } };
}

/** The planted bug: the VAT line shows 11.50 where 15.00 belongs. */
const wrongVat = withCheckout(graph, "checkout-wrong-vat.xml");
/** A checkout with no VAT row at all. */
const noVatRow = withCheckout(graph, "checkout-no-vat.xml");

/** Whether a PNG holds the outline colour the photos draw round an element. */
function hasOutline(image: PNG): boolean {
  for (let at = 0; at < image.data.length; at += 4) {
    if (image.data[at] === 214 && image.data[at + 1] === 0 && image.data[at + 2] === 28) {
      return true;
    }
  }
  return false;
}

describe("the product-to-checkout journey on the fake device", () => {
  it("passes checkout.vat on the clean app, with its numbers, the app, the environment and the photos", async () => {
    const { report } = await runOn(graph);

    expect(report.timedOut).toBe(false);
    expect(report.platform).toBe("android");
    expect(report.app).toEqual({ id: APP, versionName: expect.any(String) });
    expect(report.environment).toMatchObject({
      serial: EMULATOR,
      androidRelease: "16",
      sdk: 36,
    });
    expect(report.backend).toEqual({ ...BACKEND, signedIn: false });

    const vat = resultOf(report, "checkout.vat");
    expect(vat.status).toBe("pass");
    expect(vat.measured).toMatchObject({ element: "checkout.vat", value: 15 });
    expect(vat.expected?.comparison).toBe("equals");
    expect(vat.expected?.value).toBeCloseTo(15, 6);

    const elements = new Set(report.evidence.map((evidence) => evidence.element));
    expect(elements.has("checkout.vat")).toBe(true);
    expect(elements.has("checkout.total")).toBe(true);
    for (const evidence of report.evidence) {
      const file = path.isAbsolute(evidence.file)
        ? evidence.file
        : path.join(evidenceDir, evidence.file);
      expect(existsSync(file)).toBe(true);
      const image = PNG.sync.read(readFileSync(file));
      expect(image.width).toBeGreaterThan(0);
      expect(image.height).toBeGreaterThan(0);
      expect(hasOutline(image)).toBe(true);
    }
  }, 30_000);

  it("fails checkout.vat when the VAT line is not 15 of 115 of the total, with both amounts", async () => {
    const { report } = await runOn(wrongVat);
    const vat = resultOf(report, "checkout.vat");
    expect(vat.status).toBe("fail");
    expect(vat.measured).toMatchObject({ element: "checkout.vat", value: 11.5 });
    expect(vat.expected?.value).toBeCloseTo(15, 6);
  }, 30_000);

  it("reports map_stale, never pass or fail, when the VAT node is not on the checkout screen", async () => {
    const { report } = await runOn(noVatRow);
    const vat = resultOf(report, "checkout.vat");
    expect(vat.status).toBe("map_stale");
    expect(vat.reason).toBe("element_not_found");
    expect(vat.status).not.toBe("pass");
    expect(vat.status).not.toBe("fail");
  }, 30_000);

  it("reports every web-only rule as not applicable on the platform", async () => {
    const { report } = await runOn(graph);
    const webOnly = pack.rules.filter((rule) => !rule.appliesTo.platforms.includes("android"));
    expect(webOnly.length).toBeGreaterThan(0);
    for (const rule of webOnly) {
      expect(resultOf(report, rule.id)).toMatchObject({
        status: "not_applicable",
        reason: "not_on_platform",
      });
    }
  }, 30_000);

  it("is safe on the way: no disallowed call, the app stopped first and started by its deep link", async () => {
    const { device } = await runOn(graph);
    expectNoDisallowedCalls(device);

    const argv = device.calls.map((call) => call.join(" "));
    expect(argv.some((line) => HARD_WORDS.test(line))).toBe(false);
    expect(argv.some((line) => line.includes("install"))).toBe(false);

    const typed = device.calls.filter((call) => call.includes("input") && call.includes("text"));
    for (const call of typed) {
      expect(String(call.at(-1))).toMatch(/^'?[0-9+]+'?$/u);
    }

    const firstMutating = device.calls.findIndex(
      (call) =>
        call.includes("force-stop") ||
        call.includes("input") ||
        (call.includes("am") && call.includes("start")),
    );
    expect(device.calls[firstMutating]).toContain("force-stop");
    const started = device.calls.findIndex((call) =>
      call.some((word) => word.includes("meyardemo://product/dates-sukkari")),
    );
    expect(started).toBeGreaterThan(firstMutating);
  }, 30_000);

  it("refuses a run that names no Android settings", async () => {
    await expect(
      runChecks({
        platform: "android",
        storeUrl: "",
        pack,
        map,
        scenarios: journey,
        profile,
        version: "test",
      }),
    ).rejects.toBeInstanceOf(RunError);
  });
});
