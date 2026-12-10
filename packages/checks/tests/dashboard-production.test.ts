import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  discoverRunFolders,
  loadRuns,
  type Run,
  runDetail,
  runSummaries,
} from "../src/dashboard/runs.js";

/*
 * The dashboard marks a production run beside the run's name (specs/006-production-app-runs,
 * contracts/production-runs.md section 6): the header of a production run carries its level, the
 * page words it in both languages through its word() mechanism, and a test run carries nothing new.
 */

const GOLDEN = path.join(import.meta.dirname, "fixtures", "android-golden", "clean.json");
const APP_SCRIPT = path.resolve(import.meta.dirname, "..", "src", "dashboard", "ui", "app.ts");

let root: string;

function readJson(file: string): Record<string, unknown> {
  return JSON.parse(fs.readFileSync(file, "utf8")) as Record<string, unknown>;
}

/** A copy of the golden report with its backend record replaced; written as its own report folder. */
function runWithBackend(parent: string, name: string, backend: unknown): void {
  const dir = path.join(parent, name);
  fs.mkdirSync(dir, { recursive: true });
  const report = readJson(GOLDEN);
  report.backend = backend;
  fs.writeFileSync(path.join(dir, "report.json"), `${JSON.stringify(report, null, 2)}\n`);
}

/** The run of a folder by its base name. */
function byName(runs: readonly Run[], name: string): Run {
  const found = runs.find((run) => run.name === name);
  if (found === undefined) throw new Error(`no run named ${name}`);
  return found;
}

async function loadAll(folder: string): Promise<Run[]> {
  return await loadRuns(await discoverRunFolders([folder]));
}

beforeAll(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "dashboard-production-"));
  const all = path.join(root, "all");
  runWithBackend(all, "production-readonly", {
    url: "https://api.example.com",
    confirmedNotProduction: "",
    signedIn: false,
    kind: "production",
    scope: "read_only",
    confirmedProduction: "2026-12-08",
  });
  runWithBackend(all, "production-full", {
    url: "https://api.example.com",
    confirmedNotProduction: "",
    signedIn: false,
    kind: "production",
    scope: "full",
    confirmedProduction: "2026-12-08",
  });
  // The golden report's own backend record: a test run, as every run before the amendment.
  fs.mkdirSync(path.join(all, "test"), { recursive: true });
  fs.copyFileSync(GOLDEN, path.join(all, "test", "report.json"));
});

afterAll(() => {
  if (root !== undefined) fs.rmSync(root, { recursive: true, force: true });
});

describe("the header of a production run", () => {
  it("carries read_only for a read-only production run, in the run detail", async () => {
    const runs = await loadAll(path.join(root, "all"));
    expect(runDetail(byName(runs, "production-readonly")).header.production).toBe("read_only");
  });

  it("carries full for a full production run", async () => {
    const runs = await loadAll(path.join(root, "all"));
    expect(runDetail(byName(runs, "production-full")).header.production).toBe("full");
  });

  it("carries nothing new for a test run", async () => {
    const runs = await loadAll(path.join(root, "all"));
    expect(runDetail(byName(runs, "test")).header.production).toBeNull();
    expect(
      JSON.parse(JSON.stringify(runDetail(byName(runs, "test")))).header.production,
    ).toBeNull();
  });

  it("reads a backend that is not a production record as a test run, even a hand-edited one", async () => {
    const parent = path.join(root, "hand-edited");
    runWithBackend(parent, "no-scope", {
      url: "https://api.example.com",
      confirmedNotProduction: "",
      signedIn: false,
      kind: "production",
      confirmedProduction: "2026-12-08",
    });
    runWithBackend(parent, "other-kind", {
      url: "https://api.example.com",
      confirmedNotProduction: "2026-12-06",
      signedIn: false,
      kind: "test",
      scope: "read_only",
      confirmedProduction: "",
    });
    runWithBackend(parent, "wrong-scope", {
      url: "https://api.example.com",
      confirmedNotProduction: "",
      signedIn: false,
      kind: "production",
      scope: "none",
      confirmedProduction: "2026-12-08",
    });
    const runs = await loadAll(parent);
    expect(runSummaries(runs).map((summary) => summary.folder)).toEqual([
      "no-scope",
      "other-kind",
      "wrong-scope",
    ]);
    for (const run of runs) expect(runDetail(run).header.production).toBeNull();
  });
});

describe("the page's words for a production run", () => {
  const script = fs.readFileSync(APP_SCRIPT, "utf8");

  it("words the label in both languages, through word()", () => {
    expect(script).toContain(
      'productionReadOnly: { ar: "إنتاج · للقراءة فقط", en: "Production · read-only" }',
    );
    expect(script).toContain('productionFull: { ar: "إنتاج · كامل", en: "Production · full" }');
    expect(script).toContain('word("productionReadOnly")');
    expect(script).toContain('word("productionFull")');
  });

  it("leaves the header of a web run without a production level", async () => {
    const runs = await loadAll(path.join(root, "all"));
    for (const run of runs) {
      expect(Object.keys(runDetail(run).header)).not.toContain("none");
    }
  });
});
