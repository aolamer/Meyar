import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { startDemoStore } from "../../fixtures/demo-store/src/server.js";
import { main } from "../../packages/checks/src/cli/main.js";
import { loadConfig, profileOf } from "../../packages/checks/src/config/load.js";
import { loadMap } from "../../packages/checks/src/map/load.js";
import { loadPack } from "../../packages/checks/src/pack/load.js";
import { withProjectRules } from "../../packages/checks/src/pack/overlay.js";
import { runChecks } from "../../packages/checks/src/run/run.js";
import { loadScenarios } from "../../packages/checks/src/run/scenario.js";
import type { RunReport } from "../../packages/checks/src/run/types.js";
import { demoScenarios } from "./helpers.js";

/*
 * The golden test pins what the WEB path does today: the report of a run against the demo store,
 * through the library (runChecks) and through the command line (main with --report-dir), with the
 * full sa-commerce pack and the approved demo journeys. A refactor of the web path must leave these
 * files unchanged. Goldens are written only with UPDATE_GOLDEN=1; otherwise a difference fails the
 * test and names the JSON path that differs.
 */

const ROOT = path.resolve(import.meta.dirname, "../..");
const PACK = path.join(ROOT, "packs", "sa-commerce");
const DEMO_MAP = path.join(ROOT, "fixtures", "demo-store", "meyar.map.json");
const DEMO_CONFIG = path.join(ROOT, "fixtures", "demo-store", "meyar.config.yaml");
// Every journey the pack ships, proposed from the demo map and approved the way a developer would, so the
// golden also pins the verbs a refactor touches: contact forms, sorting, searching and the Arabic pages.
const JOURNEYS = [
  "product-to-checkout",
  "two-products-to-checkout",
  "checkout-contact-forms",
  "search-arabic-spelling",
  "sort-by-price",
  "arabic-pages",
];
let journeysFile: Promise<string> | null = null;
function allJourneys(): Promise<string> {
  journeysFile ??= demoScenarios(JOURNEYS);
  return journeysFile;
}
const GOLDEN_DIR = path.join(import.meta.dirname, "golden");
const UPDATE = process.env.UPDATE_GOLDEN === "1";
const TIMEOUT = 180_000;

const scratch: string[] = [];
afterAll(() => {
  for (const dir of scratch) fs.rmSync(dir, { recursive: true, force: true });
});

function scratchDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-golden-"));
  scratch.push(dir);
  return dir;
}

/**
 * Rules for what legitimately varies between runs and machines. Each rule replaces a value that
 * is not a result; nothing measured, reasoned, stepped or scored is touched.
 */
function normalize(value: unknown, key = "", parentKey = ""): unknown {
  // The clock: the run stamps the time it began, which differs on every run.
  if (key === "generatedAt") return "<time>";
  // The package version: tool.version is read from the package, so it changes with each release.
  if (key === "version" && parentKey === "tool") return "<version>";
  // The slowest store call of a step is the store's speed on this machine, not a result (spec 008).
  if (key === "slowestMs") return "<ms>";
  if (typeof value === "string") {
    // The demo store listens on a free loopback port each run, so its origin differs every time.
    let text = value.replace(/https?:\/\/(?:127\.0\.0\.1|localhost):\d+/gu, "<url>");
    // Absolute paths in the temp directory (scratch folders) differ between runs and machines.
    const tmp = os.tmpdir();
    text = text.replace(new RegExp(`${escapeRegExp(tmp)}[^\\s"']*`, "gu"), "<path>");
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

/** Compares a normalised report with its golden file, or writes the golden when UPDATE_GOLDEN=1. */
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

/**
 * The report of the library call, with the same profile, pack, scenarios and map the command line uses.
 * The pack carries the demo project's own rules and endpoints, as the command line adds them from the
 * folder of the config.
 */
async function libraryReport(address: string): Promise<RunReport> {
  const config = loadConfig(DEMO_CONFIG);
  return runChecks({
    storeUrl: address,
    pack: withProjectRules(loadPack(PACK), path.dirname(DEMO_CONFIG)),
    map: loadMap(DEMO_MAP),
    projectDir: path.dirname(DEMO_MAP),
    scenarios: loadScenarios(await allJourneys()),
    profile: profileOf(config),
    contact: config.contact ?? null,
    version: "golden",
    sandbox: false,
    // The command line keeps a photo of each element it reads; the library does the same, so both
    // reports carry the same evidence list.
    evidenceDir: scratchDir(),
  });
}

/** The command line run, its exit code, and the report.json it writes into a fresh folder. */
async function commandLineReport(address: string): Promise<{ code: number; report: unknown }> {
  const dir = scratchDir();
  const code = await main(
    [
      "run",
      address,
      "--config",
      DEMO_CONFIG,
      "--pack",
      PACK,
      "--map",
      DEMO_MAP,
      "--scenarios",
      await allJourneys(),
      "--report-dir",
      dir,
      "--no-sandbox",
    ],
    { out: () => {}, err: () => {} },
  );
  const report = JSON.parse(fs.readFileSync(path.join(dir, "report.json"), "utf8")) as unknown;
  return { code, report };
}

const CASES = [
  { name: "the clean store", bugs: [] as string[], file: "clean.json", exitCode: 0 },
  { name: "the store with wrong-vat", bugs: ["wrong-vat"], file: "wrong-vat.json", exitCode: 1 },
] as const;

describe("the golden report of the web path on the demo store", () => {
  for (const testCase of CASES) {
    describe(testCase.name, () => {
      let store: Awaited<ReturnType<typeof startDemoStore>>;
      beforeAll(async () => {
        store = await startDemoStore({ bugs: [...testCase.bugs] });
      });
      afterAll(async () => {
        await store.close();
      });
      afterEach(() => {
        // No run may ever place an order or reach another site.
        expect(store.state.orders).toEqual([]);
        expect(store.otherSite.requests).toEqual([]);
      });

      it("the library report matches the golden", { timeout: TIMEOUT }, async () => {
        const report = await libraryReport(store.address);
        expectGolden(report, testCase.file, `The library report for ${testCase.name}`);
      });

      it("the command line report.json matches the golden, and the exit code is as expected", {
        timeout: TIMEOUT,
      }, async () => {
        const { code, report } = await commandLineReport(store.address);
        expect(code).toBe(testCase.exitCode);
        // The golden is the report of 0.3.3. What a run was asked to check is said beside it since spec 010; every other
        // part of the report of a profile with `scope: all` is the same (SC-003).
        const { choice, notChosen, unconfirmed, ...before } = report as Record<string, unknown>;
        expect(choice).toMatchObject({ kind: "all", source: "profile" });
        expect(notChosen).toEqual([]);
        // A profile written before spec 010 does not record which facts nobody confirmed.
        expect(unconfirmed).toBeNull();
        expectGolden(before, testCase.file, `The command line report for ${testCase.name}`);
      });
    });
  }
});
