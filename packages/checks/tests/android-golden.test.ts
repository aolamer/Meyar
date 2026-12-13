import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { main } from "../src/cli/main.js";
import { androidOf, loadConfig, profileOf } from "../src/config/load.js";
import { loadMap } from "../src/map/load.js";
import type { MeyarMap } from "../src/map/schema.js";
import { loadPack } from "../src/pack/load.js";
import { runChecks } from "../src/run/run.js";
import { loadApprovedScenarios, type Scenario } from "../src/run/scenario.js";
import type { RunReport } from "../src/run/types.js";
import { createFakeDevice, expectNoDisallowedCalls, type FakeDevice } from "./support/fake-adb.js";
import { type Graph, loadGraph } from "./support/screens.js";

/*
 * The golden test pins what the ANDROID path does today: the approved Android journey of the demo app run on the
 * fake device (no emulator), once on the clean checkout and once with the planted bug wrong-vat, through the library
 * (runChecks) and through the command line (main with --report-dir). A refactor of the Android path must leave these
 * files unchanged. Goldens are written only with UPDATE_GOLDEN=1; otherwise a difference fails the test and names the
 * JSON path (or the line of the JUnit file) that differs.
 */

const ROOT = path.resolve(import.meta.dirname, "../../..");
const DEMO = path.join(ROOT, "fixtures", "demo-app");
const PACK = path.join(ROOT, "packs", "sa-commerce");
const JOURNEY = path.join(import.meta.dirname, "fixtures", "android", "journey");
const GOLDEN_DIR = path.join(import.meta.dirname, "fixtures", "android-golden");
const UPDATE = process.env.UPDATE_GOLDEN === "1";
const JOURNEY_ID = "product-to-checkout";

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
const JOURNEYS_FILE = path.join(DEMO, "meyar.scenarios.yaml");
const journey: readonly Scenario[] = loadApprovedScenarios(JOURNEYS_FILE, "android").filter(
  (scenario) => scenario.id === JOURNEY_ID,
);
const profile = profileOf(config);
const contact = config.contact ?? null;
const graph = loadGraph(JOURNEY);

const scratch: string[] = [];
afterAll(() => {
  for (const dir of scratch) fs.rmSync(dir, { recursive: true, force: true });
});

function scratchDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-android-golden-"));
  scratch.push(dir);
  return dir;
}

/**
 * A scenarios file holding only the product-to-checkout block, copied byte for byte from the committed file, so its
 * approval hash is still the real one. The command line would otherwise run every approved Android journey, and the
 * fake device models only this one's screens.
 */
function journeyOnlyFile(): string {
  const text = fs.readFileSync(JOURNEYS_FILE, "utf8");
  const start = text.indexOf(`  - id: ${JOURNEY_ID}\n`);
  if (start < 0) throw new Error(`the demo scenarios have no ${JOURNEY_ID}`);
  const next = text.indexOf("\n  - id: ", start + 1);
  const block = text.slice(start, next < 0 ? undefined : next + 1);
  const dir = scratchDir();
  const file = path.join(dir, "meyar.scenarios.yaml");
  fs.writeFileSync(file, `version: 1\nscenarios:\n${block}`);
  return file;
}

/** The same journey with another checkout screen: the screens and transitions are shared, only the XML differs. */
function withCheckout(base: Graph, xmlFile: string): Graph {
  const xml = fs.readFileSync(path.join(JOURNEY, xmlFile), "utf8").trim();
  const checkout = base.screens.checkout;
  if (checkout === undefined) throw new Error("the journey graph has no checkout screen");
  return { ...base, screens: { ...base.screens, checkout: { ...checkout, xml } } };
}

/** The planted bug: the VAT line shows 11.50 where 15.00 belongs. */
const wrongVat = withCheckout(graph, "checkout-wrong-vat.xml");

/**
 * Rules for what legitimately varies between runs and machines. Each rule replaces a value that is not a result;
 * nothing measured, reasoned, stepped or scored is touched.
 */
function normalize(value: unknown, key = "", parentKey = ""): unknown {
  // The clock: the run stamps the time it began, and the path stamps the time each step began; both differ per run.
  if (key === "generatedAt" || key === "startedAt") return "<time>";
  // The package version: tool.version is read from the package, so it changes with each release.
  if (key === "version" && parentKey === "tool") return "<version>";
  if (typeof value === "string") {
    // A loopback origin (as the web golden has) is not a result: normalise it the same way.
    let text = value.replace(/https?:\/\/(?:127\.0\.0\.1|localhost):\d+/gu, "<url>");
    // Absolute paths in the temp directory (scratch folders) differ between runs and machines.
    text = text.replace(new RegExp(`${escapeRegExp(os.tmpdir())}[^\\s"']*`, "gu"), "<path>");
    return text;
  }
  if (Array.isArray(value)) return value.map((item) => normalize(item, "", key));
  if (value !== null && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [name, item] of Object.entries(value)) out[name] = normalize(item, name, key);
    return out;
  }
  return value;
}

/** The same normalisation for the JUnit XML, which carries the run's time and the temp paths in its text. */
function normalizeXml(text: string): string {
  return (
    text
      .replace(/timestamp="[^"]*"/gu, 'timestamp="<time>"')
      // The package version, as in the JSON golden: it changes with each release.
      .replace(/value="meyar \d+\.\d+\.\d+[^"]*"/gu, 'value="meyar <version>"')
      .replace(/https?:\/\/(?:127\.0\.0\.1|localhost):\d+/gu, "<url>")
      .replace(new RegExp(`${escapeRegExp(os.tmpdir())}[^\\s"'<]*`, "gu"), "<path>")
  );
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
}

/** Object keys sorted at every level so the golden files diff cleanly; arrays keep their order. */
function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (value !== null && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const name of Object.keys(value).sort()) {
      out[name] = sortKeys((value as Record<string, unknown>)[name]);
    }
    return out;
  }
  return value;
}

/** The first place two JSON values differ, as a JSON path, or null when they are equal. */
function firstDifference(expected: unknown, actual: unknown, where = "$"): string | null {
  if (Object.is(expected, actual)) return null;
  if (Array.isArray(expected) && Array.isArray(actual)) {
    const length = Math.max(expected.length, actual.length);
    for (let index = 0; index < length; index += 1) {
      if (index >= expected.length || index >= actual.length) {
        return `${where}[${index}] (length ${expected.length} in the golden, ${actual.length} now)`;
      }
      const found = firstDifference(expected[index], actual[index], `${where}[${index}]`);
      if (found !== null) return found;
    }
    return null;
  }
  if (isObject(expected) && isObject(actual)) {
    const names = [...new Set([...Object.keys(expected), ...Object.keys(actual)])].sort();
    for (const name of names) {
      if (!(name in actual)) return `${where}.${name} (missing now)`;
      if (!(name in expected)) return `${where}.${name} (not in the golden)`;
      const found = firstDifference(expected[name], actual[name], `${where}.${name}`);
      if (found !== null) return found;
    }
    return null;
  }
  return `${where}: golden ${JSON.stringify(expected)}, now ${JSON.stringify(actual)}`;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** Compares a normalised JSON report with its golden file, or writes the golden when UPDATE_GOLDEN=1. */
function expectGolden(report: unknown, file: string, label: string): void {
  const normal = sortKeys(normalize(report));
  const golden = path.join(GOLDEN_DIR, file);
  if (UPDATE) {
    fs.mkdirSync(GOLDEN_DIR, { recursive: true });
    fs.writeFileSync(golden, `${JSON.stringify(normal, null, 2)}\n`);
    return;
  }
  if (!fs.existsSync(golden)) {
    throw new Error(
      `${label}: the golden ${file} is missing. Run with UPDATE_GOLDEN=1 to write it.`,
    );
  }
  const expected = JSON.parse(fs.readFileSync(golden, "utf8")) as unknown;
  const difference = firstDifference(expected, normal);
  if (difference !== null) {
    throw new Error(`${label} differs from golden ${file} at ${difference}`);
  }
}

/** Compares a normalised JUnit file with its golden, naming the first line that differs. */
function expectGoldenXml(xml: string, file: string, label: string): void {
  const normal = normalizeXml(xml);
  const golden = path.join(GOLDEN_DIR, file);
  if (UPDATE) {
    fs.mkdirSync(GOLDEN_DIR, { recursive: true });
    fs.writeFileSync(golden, normal);
    return;
  }
  if (!fs.existsSync(golden)) {
    throw new Error(
      `${label}: the golden ${file} is missing. Run with UPDATE_GOLDEN=1 to write it.`,
    );
  }
  const expected = fs.readFileSync(golden, "utf8").split("\n");
  const now = normal.split("\n");
  const length = Math.max(expected.length, now.length);
  for (let line = 0; line < length; line += 1) {
    if (expected[line] !== now[line]) {
      throw new Error(
        `${label} differs from golden ${file} at line ${line + 1}: golden ${JSON.stringify(expected[line])}, now ${JSON.stringify(now[line])}`,
      );
    }
  }
}

/** The report of the library call, with the same settings the command line uses. */
async function libraryReport(device: FakeDevice): Promise<RunReport> {
  return runChecks({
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
    version: "golden",
    evidenceDir: scratchDir(),
  });
}

/** The command line run: its exit code, the report.json and the report.junit.xml it writes into a fresh folder. */
async function commandLineReport(
  device: FakeDevice,
): Promise<{ code: number; report: unknown; junit: string }> {
  const dir = scratchDir();
  const code = await main(
    [
      "run",
      "--platform",
      "android",
      "--config",
      path.join(DEMO, "meyar.config.yaml"),
      "--map",
      path.join(DEMO, "meyar.map.json"),
      "--scenarios",
      journeyOnlyFile(),
      "--report-dir",
      dir,
    ],
    { out: () => {}, err: () => {} },
    { connect: () => device.adb },
  );
  const report = JSON.parse(fs.readFileSync(path.join(dir, "report.json"), "utf8")) as unknown;
  const junit = fs.readFileSync(path.join(dir, "report.junit.xml"), "utf8");
  return { code, report, junit };
}

const CASES = [
  { name: "the clean app", graph, stem: "clean" },
  { name: "the app with wrong-vat", graph: wrongVat, stem: "wrong-vat" },
] as const;
// The exit codes are what the runs return today. The clean checkout fixture fails two blocker rules
// (checkout.totals and checkout.prices-include-vat: its total adds the VAT on top of the items while the
// screen says the VAT is included), so the clean run exits 1 as well; the golden pins that as found.
const EXIT_CODES: Readonly<Record<string, number>> = { clean: 1, "wrong-vat": 1 };

describe("the golden report of the android path on the fake device", () => {
  for (const testCase of CASES) {
    describe(testCase.name, () => {
      it("the library report matches the golden", { timeout: 60_000 }, async () => {
        const device = createFakeDevice(testCase.graph);
        const report = await libraryReport(device);
        expectNoDisallowedCalls(device);
        expectGolden(report, `${testCase.stem}.json`, `The library report for ${testCase.name}`);
      });

      it("the command line report.json and report.junit.xml match the goldens, and the exit code is as expected", {
        timeout: 60_000,
      }, async () => {
        const device = createFakeDevice(testCase.graph);
        const { code, report, junit } = await commandLineReport(device);
        expectNoDisallowedCalls(device);
        expect(code).toBe(EXIT_CODES[testCase.stem]);
        // The goldens are 0.3.3's, which recorded no choice and no unconfirmed facts (spec 010).
        const { choice, notChosen, unconfirmed, ...before } = report as Record<string, unknown>;
        expect(choice).toMatchObject({ kind: "all", source: "profile" });
        expect(notChosen ?? []).toEqual([]);
        expect(unconfirmed ?? null).toBeNull();
        expectGolden(
          before,
          `${testCase.stem}.json`,
          `The command line report for ${testCase.name}`,
        );
        expectGoldenXml(junit, `${testCase.stem}.junit.xml`, `The JUnit file for ${testCase.name}`);
      });
    });
  }
});
