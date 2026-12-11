import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { expect } from "vitest";
import type { RuleResult, RunReport } from "../../packages/checks/src/run/types.js";

/** The result of one rule of the run, by id; the sa-commerce pack has several rules now. */
export function resultOf(
  report: RunReport | null | undefined,
  ruleId = "checkout.vat",
): RuleResult | undefined {
  return report?.results.find((result) => result.ruleId === ruleId);
}

/**
 * After an e2e file, the demo store's counters must show that nothing left Meyar's hands: no request
 * reached the tracking sink (T-S1), and Meyar's own code made no request but the static layer's reads
 * of store pages (T-S2). The static layer has read pages without a browser since 0.2.0, naming itself
 * in its user agent; spec 008 adds no request (FR-001), so a call, a tag or a POST from Node fails.
 * A test that switches `send` on passes the number of sink hits it expects; every other test expects 0.
 */
export async function expectNoTrackingTraffic(
  storeAddress: string,
  options: { readonly sinkHits?: number } = {},
): Promise<void> {
  const sinkHits = (await readDemoReport(storeAddress, "/__demo/sink-count")).count;
  const foreign = (await readDemoReport(storeAddress, "/__demo/foreign-requests")).requests ?? [];
  expect(sinkHits, "tracking sink hits").toBe(options.sinkHits ?? 0);
  const notStaticReads = foreign.filter(
    (request) => !request.startsWith("GET ") || request.startsWith("GET /api/"),
  );
  expect(notStaticReads, "requests from Meyar's own code (T-S2)").toEqual([]);
}

async function readDemoReport(
  storeAddress: string,
  reportPath: string,
): Promise<{ count: number; requests?: string[] }> {
  const response = await fetch(`${storeAddress}${reportPath}`);
  return (await response.json()) as { count: number; requests?: string[] };
}

/** Approves every scenario of a hand-written scenarios file, the way a developer would with --yes. */
export async function approveAll(file: string): Promise<void> {
  const { main } = await import("../../packages/checks/src/cli/main.js");
  const code = await main(["scenarios", "approve", "--scenarios", file, "--yes"], {
    out: () => {},
    err: () => {},
  });
  if (code !== 0) throw new Error(`Approving ${file} stopped with exit code ${code}`);
}

const ROOT = path.resolve(import.meta.dirname, "../..");
export const PACK_DIR = path.join(ROOT, "packs", "sa-commerce");
export const DEMO_MAP_FILE = path.join(ROOT, "fixtures", "demo-store", "meyar.map.json");
/** The demo store's profile and the contact details its steps type into the checkout form. */
export const DEMO_CONFIG_FILE = path.join(ROOT, "fixtures", "demo-store", "meyar.config.yaml");

const scratchDirs: string[] = [];
process.on("exit", () => {
  for (const dir of scratchDirs) fs.rmSync(dir, { recursive: true, force: true });
});

/**
 * A scenarios file holding just these scenarios of the pack, filled from the demo map and approved
 * the way a developer would. Every scenario is a browser session, so a test asks for what it needs.
 */
export async function demoScenarios(ids: readonly string[]): Promise<string> {
  const { main } = await import("../../packages/checks/src/cli/main.js");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-scenarios-"));
  scratchDirs.push(dir);
  const file = path.join(dir, "meyar.scenarios.yaml");
  const proposed = path.join(dir, "meyar.scenarios.proposed.yaml");
  const quiet = { out: () => {}, err: () => {} };
  const steps = [
    [
      "scenarios",
      "propose",
      "--pack",
      PACK_DIR,
      "--map",
      DEMO_MAP_FILE,
      "--scenarios",
      file,
      "--out",
      proposed,
    ],
    ["scenarios", "approve", ...ids, "--from", proposed, "--scenarios", file, "--yes"],
  ];
  for (const args of steps) {
    const code = await main(args, quiet);
    if (code !== 0)
      throw new Error(`meyar ${args.slice(0, 2).join(" ")} stopped with exit code ${code}`);
  }
  return file;
}

/** Runs `meyar run` on a demo store with the sa-commerce pack and the demo map; the report comes back as data. */
export async function runDemo(
  address: string,
  scenarios: string,
  extra: readonly string[] = [],
  map: string = DEMO_MAP_FILE,
): Promise<{ code: number; report: RunReport; out: string }> {
  const { main } = await import("../../packages/checks/src/cli/main.js");
  let out = "";
  const code = await main(
    [
      "run",
      address,
      "--pack",
      PACK_DIR,
      "--map",
      map,
      "--scenarios",
      scenarios,
      "--no-sandbox",
      "--json",
      // A run writes meyar-report to the working folder by default; these tests read the report as data.
      ...(extra.includes("--report-dir") ? [] : ["--no-report"]),
      ...extra,
    ],
    {
      out: (text) => {
        out += text;
      },
      err: () => {},
    },
  );
  return { code, report: JSON.parse(out) as RunReport, out };
}

/** The demo map with some elements marked absent, the way a developer confirms what the page does not show. */
export function demoMapWithAbsent(ids: readonly string[]): string {
  const map = JSON.parse(fs.readFileSync(DEMO_MAP_FILE, "utf8")) as {
    elements: Record<string, { page: string }>;
  };
  for (const id of ids) {
    // A static element has no entry in the demo map; its absence is confirmed on the home page.
    const page = map.elements[id]?.page ?? "home";
    map.elements[id] = { page, state: "absent", confirmed: "2026-12-06" } as never;
  }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-map-"));
  scratchDirs.push(dir);
  const file = path.join(dir, "meyar.map.json");
  fs.writeFileSync(file, JSON.stringify(map));
  return file;
}
