import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { startDemoStore } from "../../fixtures/demo-store/src/server.js";
import { main } from "../../packages/checks/src/cli/main.js";
import type { RunReport } from "../../packages/checks/src/run/types.js";
import { resultOf } from "./helpers.js";

const ROOT = path.resolve(import.meta.dirname, "../..");
const DEMO_DIR = path.join(ROOT, "fixtures", "demo-store");
const TIMEOUT = 120_000;
// Nothing listens here: a command that opened the store would not end the way these tests expect.
const NOWHERE = "http://127.0.0.1:1";

const scratch: string[] = [];
afterAll(() => {
  for (const dir of scratch) fs.rmSync(dir, { recursive: true, force: true });
});

/** A project folder holding what a developer has before approving anything: a config and a map. */
function project(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-approval-"));
  scratch.push(dir);
  for (const name of ["meyar.config.yaml", "meyar.map.json"]) {
    fs.copyFileSync(path.join(DEMO_DIR, name), path.join(dir, name));
  }
  return dir;
}

async function cli(dir: string, args: string[]) {
  let out = "";
  let err = "";
  const before = process.cwd();
  process.chdir(dir);
  try {
    const code = await main([...args, "--no-sandbox"], {
      out: (text) => {
        out += text;
      },
      err: (text) => {
        err += text;
      },
    });
    return { code, out, err };
  } finally {
    process.chdir(before);
  }
}

describe("nothing runs until the developer approves it", () => {
  it("a run, an inspect and a map check all refuse unapproved scenarios before opening the store", {
    timeout: TIMEOUT,
  }, async () => {
    const dir = project();
    fs.writeFileSync(
      path.join(dir, "meyar.scenarios.yaml"),
      "version: 1\nscenarios:\n  - id: mine\n    title: Mine\n    steps:\n      - open: /\n        page: home\n",
    );
    const run = await cli(dir, ["run", NOWHERE, "--json"]);
    expect(run.code).toBe(2);
    expect(run.out).toBe("");
    expect(run.err).toMatch(/not confirmed: mine \(not approved\)/u);
    const inspect = await cli(dir, [
      "inspect",
      NOWHERE,
      "--pack",
      "sa-commerce",
      "--scenario",
      "mine",
    ]);
    expect(inspect.code).toBe(2);
    expect(inspect.err).toMatch(/not confirmed/u);
    const check = await cli(dir, ["map", "check", NOWHERE, "--pack", "sa-commerce"]);
    expect(check.code).toBe(2);
    expect(check.err).toMatch(/not confirmed/u);
  });

  it("a scenario edited after approval stops the run and says which one", {
    timeout: TIMEOUT,
  }, async () => {
    const dir = project();
    fs.copyFileSync(
      path.join(DEMO_DIR, "meyar.scenarios.yaml"),
      path.join(dir, "meyar.scenarios.yaml"),
    );
    const file = path.join(dir, "meyar.scenarios.yaml");
    fs.writeFileSync(file, fs.readFileSync(file, "utf8").replace("dates-sukkari", "dates-medjool"));
    const run = await cli(dir, ["run", NOWHERE]);
    expect(run.code).toBe(2);
    expect(run.err).toMatch(
      /product-to-checkout \(changed after it was approved on \d{4}-\d{2}-\d{2}\)/u,
    );
  });
});

describe("from a profile and a map to a run", () => {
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

  it("proposes journeys from the pack, approves them and runs them on the demo store", {
    timeout: TIMEOUT,
  }, async () => {
    const dir = project();
    const propose = await cli(dir, ["scenarios", "propose"]);
    expect(propose.code).toBe(0);
    expect(propose.out).toMatch(/proposed product-to-checkout/u);
    expect(propose.out).toMatch(/proposed two-products-to-checkout/u);
    expect(propose.out).toMatch(/proposed arabic-pages/u);
    // Proposing wrote only the proposal, so a run is still refused.
    expect(fs.existsSync(path.join(dir, "meyar.scenarios.yaml"))).toBe(false);

    const approve = await cli(dir, [
      "scenarios",
      "approve",
      "--from",
      "meyar.scenarios.proposed.yaml",
      "--yes",
    ]);
    expect(approve.out).toMatch(
      /Approved: arabic-pages, checkout-contact-forms, product-to-checkout, search-arabic-spelling, sort-by-price, two-products-to-checkout/u,
    );

    const run = await cli(dir, ["run", store.address, "--json"]);
    const report = JSON.parse(run.out) as RunReport;
    expect(run.code).toBe(0);
    expect(resultOf(report, "checkout.vat")?.status).toBe("pass");
    // All three checkout journeys were walked, and the Arabic page was opened.
    expect(report.steps.filter((step) => step.verb === "checkout")).toHaveLength(3);
  });
});
