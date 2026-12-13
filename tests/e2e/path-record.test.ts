import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { startDemoStore } from "../../fixtures/demo-store/src/server.js";
import { main } from "../../packages/checks/src/cli/main.js";
import { parsePathRecord } from "../../packages/checks/src/run/path.js";
import type { RunReport } from "../../packages/checks/src/run/types.js";

/*
 * T025: every run, with no AI layer anywhere, leaves a path record and one plain picture of each screen it reached.
 * The record holds names from the map and numbers; the pictures are the page as a shopper sees it, with no outline.
 */

const ROOT = path.resolve(import.meta.dirname, "../..");
const PACK = path.join(ROOT, "packs", "sa-commerce");
const DEMO_MAP = path.join(ROOT, "fixtures", "demo-store", "meyar.map.json");
const DEMO_SCENARIOS = path.join(ROOT, "fixtures", "demo-store", "meyar.scenarios.yaml");
const TIMEOUT = 120_000;

const scratch: string[] = [];
afterAll(() => {
  for (const dir of scratch) fs.rmSync(dir, { recursive: true, force: true });
});

function reportDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-path-"));
  scratch.push(dir);
  return dir;
}

async function run(address: string, dir: string): Promise<number> {
  return main(
    [
      "run",
      address,
      "--all",
      "--pack",
      PACK,
      "--map",
      DEMO_MAP,
      "--scenarios",
      DEMO_SCENARIOS,
      "--report-dir",
      dir,
      "--no-sandbox",
    ],
    { out: () => {}, err: () => {} },
  );
}

describe("the path record of a web run", () => {
  let store: Awaited<ReturnType<typeof startDemoStore>>;
  beforeAll(async () => {
    store = await startDemoStore();
  });
  afterAll(async () => {
    await store.close();
  });
  afterEach(() => {
    expect(store.state.orders).toEqual([]);
    expect(store.otherSite.requests).toEqual([]);
  });

  it("writes path.json beside report.json with a plain picture for each screen", {
    timeout: TIMEOUT,
  }, async () => {
    const dir = reportDir();
    expect(await run(store.address, dir)).toBe(0);
    const text = fs.readFileSync(path.join(dir, "path.json"), "utf8");
    const record = parsePathRecord(text);
    expect(record).not.toBeNull();
    if (record === null) return;
    expect(record.platform).toBe("web");
    expect(record.screens.length).toBeGreaterThan(2);
    for (const screen of record.screens) {
      expect(screen.picture).toMatch(/^evidence\/screen-\d+\.(jpg|png)$/u);
      expect(fs.statSync(path.join(dir, screen.picture ?? "")).size).toBeGreaterThan(500);
      expect(screen.size?.width).toBeGreaterThan(0);
      expect(screen.size?.height).toBeGreaterThan(0);
    }
    // The pictures of the plain screens never replace the outlined photos the report always had.
    const report = JSON.parse(fs.readFileSync(path.join(dir, "report.json"), "utf8")) as RunReport;
    for (const item of report.evidence)
      expect(item.file).toMatch(/^evidence\/screenshot-\d+\.jpg$/u);
  });

  it("records where each press landed, as fractions of the picture, and what happened to it", {
    timeout: TIMEOUT,
  }, async () => {
    const dir = reportDir();
    await run(store.address, dir);
    const record = parsePathRecord(fs.readFileSync(path.join(dir, "path.json"), "utf8"));
    expect(record?.presses.length).toBeGreaterThan(0);
    const located = (record?.presses ?? []).filter((press) => press.x !== null);
    expect(located.length).toBeGreaterThan(0);
    for (const press of located) {
      expect(press.x).toBeGreaterThanOrEqual(0);
      expect(press.x).toBeLessThanOrEqual(1);
      expect(press.y).toBeGreaterThanOrEqual(0);
      expect(press.y).toBeLessThanOrEqual(1);
    }
    for (const press of record?.presses ?? []) expect(press.outcome).toBe("done");
  });

  it("holds no typed value, no address and no page text", { timeout: TIMEOUT }, async () => {
    const dir = reportDir();
    await run(store.address, dir);
    const text = fs.readFileSync(path.join(dir, "path.json"), "utf8");
    expect(text).not.toContain("127.0.0.1");
    expect(text).not.toContain("http");
    // The demo's contact details come from its config; none of them may be in the record.
    expect(text).not.toMatch(/05\d{8}/u);
  });

  it("changes nothing in the results: report.json and the JUnit file name no path", {
    timeout: TIMEOUT,
  }, async () => {
    const dir = reportDir();
    await run(store.address, dir);
    expect(fs.readFileSync(path.join(dir, "report.json"), "utf8")).not.toContain("path.json");
    expect(fs.readFileSync(path.join(dir, "report.junit.xml"), "utf8")).not.toContain("screen-");
  });
});
