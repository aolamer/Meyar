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
  // The map's named call reads its answer shape from the project folder.
  fs.cpSync(path.join(DEMO_DIR, "shapes"), path.join(dir, "shapes"), { recursive: true });
  return dir;
}

/** --no-sandbox says how the browser starts: a command that opens none refuses it (spec 010, FR-014). */
function opensBrowser(args: readonly string[]): boolean {
  return args[0] === "run" || args[0] === "inspect" || args[0] === "map";
}

async function cli(dir: string, args: string[]) {
  let out = "";
  let err = "";
  const before = process.cwd();
  process.chdir(dir);
  try {
    const code = await main(opensBrowser(args) ? [...args, "--no-sandbox"] : [...args], {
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
      /Approved: arabic-pages, checkout-contact-forms, product-to-checkout, search-arabic-spelling, search-to-cart, sort-by-price, three-of-one-product, two-products-to-checkout/u,
    );

    const run = await cli(dir, ["run", store.address, "--json"]);
    const report = JSON.parse(run.out) as RunReport;
    expect(run.code).toBe(0);
    expect(resultOf(report, "checkout.vat")?.status).toBe("pass");
    // All four checkout journeys were walked, and the Arabic page was opened.
    expect(report.steps.filter((step) => step.verb === "checkout")).toHaveLength(4);
  });
});

/** The text of one journey's entry in a scenarios file, from its `- id:` line to the next entry. */
function entryText(text: string, id: string): string {
  const lines = text.split("\n");
  const start = lines.indexOf(`  - id: ${id}`);
  const next = lines.slice(start + 1).findIndex((line) => line.startsWith("  - "));
  const entry = lines.slice(start, next === -1 ? undefined : start + 1 + next);
  while (entry.at(-1) === "") entry.pop();
  return entry.join("\n");
}

const WEB_JOURNEY = `version: 1
scenarios:
  - id: web-one
    title: On the web
    steps:
      - open: /
        page: home
`;
const APP_PROPOSAL = `version: 1
scenarios:
  - id: app-one
    title: In the app
    platform: android
    steps:
      - open: /product/a
        page: product
      - add_to_cart: true
        page: cart
`;

describe("Android journeys sit beside the web ones and leave them as they are", () => {
  it("approving an Android journey leaves an approved web journey byte-identical", async () => {
    const dir = project();
    fs.writeFileSync(path.join(dir, "meyar.scenarios.yaml"), WEB_JOURNEY);
    expect((await cli(dir, ["scenarios", "approve", "--yes"])).code).toBe(0);
    const before = fs.readFileSync(path.join(dir, "meyar.scenarios.yaml"), "utf8");
    const webBefore = entryText(before, "web-one");
    fs.writeFileSync(path.join(dir, "app.proposed.yaml"), APP_PROPOSAL);
    const approve = await cli(dir, [
      "scenarios",
      "approve",
      "--from",
      "app.proposed.yaml",
      "--platform",
      "android",
      "--yes",
    ]);
    expect(approve.out).toMatch(/Approved: app-one/u);
    const after = fs.readFileSync(path.join(dir, "meyar.scenarios.yaml"), "utf8");
    expect(entryText(after, "web-one")).toBe(webBefore);
    expect(after).toMatch(/platform: android/u);
    // The web entry gets no platform line, and the Android one carries its own.
    expect(entryText(after, "web-one")).not.toMatch(/platform/u);
    expect(entryText(after, "app-one")).toMatch(/platform: android/u);
  });

  it("approving a web journey leaves an approved Android journey byte-identical", async () => {
    const dir = project();
    fs.writeFileSync(path.join(dir, "app.proposed.yaml"), APP_PROPOSAL);
    await cli(dir, [
      "scenarios",
      "approve",
      "--from",
      "app.proposed.yaml",
      "--platform",
      "android",
      "--yes",
    ]);
    const file = path.join(dir, "meyar.scenarios.yaml");
    const appBefore = entryText(fs.readFileSync(file, "utf8"), "app-one");
    // The web journey is written into the same file afterwards; the Android one must not move.
    fs.writeFileSync(
      file,
      `${fs.readFileSync(file, "utf8")}  - id: web-one\n    title: On the web\n    steps:\n      - open: /\n        page: home\n`,
    );
    expect((await cli(dir, ["scenarios", "approve", "--yes"])).code).toBe(0);
    const after = fs.readFileSync(file, "utf8");
    expect(entryText(after, "app-one")).toBe(appBefore);
    expect(entryText(after, "web-one")).not.toMatch(/platform/u);
  });
});
