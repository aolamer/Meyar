import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { parse } from "yaml";
import { startDemoStore } from "../../fixtures/demo-store/src/server.js";
import { HELP_TEXT } from "../../packages/checks/src/cli/args.js";
import { main } from "../../packages/checks/src/cli/main.js";
import type { RunReport } from "../../packages/checks/src/run/types.js";
import { resultOf } from "./helpers.js";

const ROOT = path.resolve(import.meta.dirname, "../..");
const DEMO_DIR = path.join(ROOT, "fixtures", "demo-store");
const EXAMPLES = path.join(ROOT, "examples");
const TIMEOUT = 240_000;

const scratch: string[] = [];
afterAll(() => {
  for (const dir of scratch) fs.rmSync(dir, { recursive: true, force: true });
});

/** A project folder with the demo store's profile and map, as the README's walk-through makes one. */
function project(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-examples-"));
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

async function runReport(dir: string, address: string, extra: string[] = []): Promise<RunReport> {
  const run = await cli(dir, ["run", address, "--json", ...extra]);
  // The one line before a run says what it checks: the demo's profile saves `scope: all` (spec 010, FR-013).
  expect(run.err).toMatch(/^Checking everything, chosen by "scope: all" in .*\n$/u);
  return JSON.parse(run.out) as RunReport;
}

describe("the starter pack: a rule of your own, with no change to the engine", () => {
  const pack = path.join(EXAMPLES, "starter-pack");

  it("is a valid pack", async () => {
    const check = await cli(project(), ["pack", "check", pack, "--json"]);
    expect(check.code).toBe(0);
    expect(check.out).toMatch(/starter-pack/u);
  });

  it("proposes its journey, and its rule reads the demo store's shipping line", {
    timeout: TIMEOUT,
  }, async () => {
    const dir = project();
    const store = await startDemoStore();
    try {
      const proposed = await cli(dir, ["scenarios", "propose", "--pack", pack]);
      expect(proposed.code).toBe(0);
      expect(proposed.out).toMatch(/proposed product-to-checkout/u);
      const approved = await cli(dir, [
        "scenarios",
        "approve",
        "--from",
        "meyar.scenarios.proposed.yaml",
        "--yes",
      ]);
      expect(approved.code).toBe(0);

      const report = await runReport(dir, store.address, ["--pack", pack]);
      expect(report.results.map((result) => result.ruleId)).toEqual(["shop.shipping-cap"]);
      const rule = resultOf(report, "shop.shipping-cap");
      expect(rule?.status).toBe("pass");
      expect(rule?.measured?.value).toBe(25);

      // The number is the pack's own: a copy that allows less than the demo store charges fails.
      const strict = path.join(dir, "strict-pack");
      fs.cpSync(pack, strict, { recursive: true });
      const manifest = path.join(strict, "pack.yaml");
      fs.writeFileSync(
        manifest,
        fs.readFileSync(manifest, "utf8").replace("max_shipping: 50", "max_shipping: 20"),
      );
      const failing = await runReport(dir, store.address, ["--pack", strict]);
      expect(resultOf(failing, "shop.shipping-cap")?.status).toBe("fail");
      expect(store.state.orders).toEqual([]);
      expect(store.otherSite.requests).toEqual([]);
    } finally {
      await store.close();
    }
  });
});

describe("your own journey: the checkout rules in one browser session", () => {
  const journey = path.join(EXAMPLES, "journeys", "full-checkout.yaml");
  const CHECKOUT_RULES = [
    "checkout.vat",
    "checkout.totals",
    "checkout.prices-include-vat",
    "payments.mada",
    "checkout.phone",
    "checkout.building-number",
    "checkout.postal-code",
    "checkout.additional-number",
  ];

  it("reads every checkout rule from one journey, and leaves the rules of other pages untested", {
    timeout: TIMEOUT,
  }, async () => {
    const dir = project();
    const store = await startDemoStore();
    try {
      const approved = await cli(dir, ["scenarios", "approve", "--from", journey, "--yes"]);
      expect(approved.code).toBe(0);
      const report = await runReport(dir, store.address);
      for (const id of CHECKOUT_RULES) expect(resultOf(report, id)?.status, id).toBe("pass");
      // No journey reaches the home page, a sorted list or search results, so those rules say so.
      for (const id of ["arabic.direction", "catalogue.sort", "search.spelling"]) {
        expect(resultOf(report, id)?.status, id).toBe("could_not_test");
      }
      expect(store.state.orders).toEqual([]);
    } finally {
      await store.close();
    }
  });

  it("with the three journeys for other pages, four journeys measure every rule", {
    timeout: TIMEOUT,
  }, async () => {
    const dir = project();
    const store = await startDemoStore();
    try {
      for (const args of [
        ["scenarios", "propose", "--pack", "sa-commerce"],
        [
          "scenarios",
          "approve",
          "arabic-pages",
          "search-arabic-spelling",
          "sort-by-price",
          "--from",
          "meyar.scenarios.proposed.yaml",
          "--yes",
        ],
        ["scenarios", "approve", "--from", journey, "--yes"],
      ]) {
        expect((await cli(dir, args)).code).toBe(0);
      }
      const status = await cli(dir, ["scenarios", "status"]);
      expect(status.out.match(/^approved /gmu)).toHaveLength(4);
      const report = await runReport(dir, store.address);
      const unmeasured = report.results.filter(
        (result) => result.status !== "pass" && result.status !== "not_applicable",
      );
      expect(unmeasured.map((result) => result.ruleId)).toEqual([]);
      expect(report.counts.pass).toBe(16);
    } finally {
      await store.close();
    }
  });

  it("fails the planted VAT bug the same way the bundled journeys do", {
    timeout: TIMEOUT,
  }, async () => {
    const dir = project();
    const store = await startDemoStore({ bugs: ["wrong-vat"] });
    try {
      await cli(dir, ["scenarios", "approve", "--from", journey, "--yes"]);
      const report = await runReport(dir, store.address);
      const vat = resultOf(report, "checkout.vat");
      expect(vat?.status).toBe("fail");
      // The numbers examples/README.md shows for this run.
      expect(vat?.measured?.value).toBe(22.2);
      expect(vat?.expected?.value).toBeCloseTo(19.3, 2);
      expect(resultOf(report, "checkout.phone")?.status).toBe("pass");
      expect(store.state.orders).toEqual([]);
    } finally {
      await store.close();
    }
  });
});

describe("the iOS CI example", () => {
  const file = fs.readFileSync(path.join(EXAMPLES, "ci", "github-actions-ios.yml"), "utf8");
  const workflow = parse(file) as {
    jobs: Record<
      string,
      {
        "runs-on": string;
        steps: {
          name?: string;
          run?: string;
          uses?: string;
          with?: { path?: unknown; name?: string };
        }[];
      }
    >;
  };
  const jobs = Object.values(workflow.jobs);
  const steps = jobs.flatMap((job) => job.steps);
  const indexOf = (pattern: RegExp): number =>
    steps.findIndex((step) => pattern.test(step.run ?? ""));

  it("is valid YAML with one job on a macOS runner", () => {
    expect(jobs).toHaveLength(1);
    expect(jobs[0]?.["runs-on"]).toMatch(/^macos-/u);
  });

  it("selects Xcode, boots a Simulator, installs the app, then runs Meyar on iOS, in that order", () => {
    const select = indexOf(/xcode-select/u);
    const boot = indexOf(/simctl boot/u);
    const install = indexOf(/simctl install/u);
    const run = indexOf(/npx meyar run --platform ios/u);
    for (const index of [select, boot, install, run]) expect(index).toBeGreaterThanOrEqual(0);
    expect(select).toBeLessThan(boot);
    expect(boot).toBeLessThan(install);
    expect(install).toBeLessThan(run);
  });

  it("names no secret and uploads no built artifact: only the report folder leaves the job", () => {
    expect(file).not.toMatch(/secrets\./u);
    const uploads = steps.filter((step) => step.uses?.startsWith("actions/upload-artifact"));
    expect(uploads).toHaveLength(1);
    for (const upload of uploads) {
      expect(String(upload.with?.path)).not.toMatch(
        /\.app\b|\.xctest|DerivedData|derived-data|build/iu,
      );
    }
  });

  it("keeps the folder Meyar writes to, and uses only flags that exist", () => {
    const reportDir = /--report-dir (\S+)/u.exec(steps[indexOf(/meyar run/u)]?.run ?? "")?.[1];
    expect(reportDir).toBeDefined();
    expect(steps.some((step) => step.with?.path === reportDir)).toBe(true);
    const options = new Set(HELP_TEXT.match(/--[a-z][a-z-]*/gu));
    const meyarLines = file.split("\n").filter((line) => line.includes("meyar run"));
    expect(meyarLines.length).toBeGreaterThan(0);
    for (const word of meyarLines.join(" ").match(/--[a-z][a-z-]*/gu) ?? []) {
      expect(options.has(word), word).toBe(true);
    }
  });

  it("names the exit codes 0, 1 and 2, and says it has not run on a real runner yet", () => {
    expect(file).toMatch(/0 means nothing failed/u);
    expect(file).toMatch(/1 means a rule failed/u);
    expect(file).toMatch(/2 means Meyar could not start/u);
    expect(file).toMatch(/Not run on a real runner yet/u);
  });
});

describe("the CI example runs weekly (T037)", () => {
  const file = fs.readFileSync(path.join(EXAMPLES, "ci", "github-actions.yml"), "utf8");
  const workflow = parse(file) as { on: { schedule?: { cron?: string }[] } };

  it("runs the tracking check on a weekly schedule, Monday at 05:00 UTC", () => {
    expect(workflow.on.schedule).toEqual([{ cron: "0 5 * * 1" }]);
  });

  it("keeps the pull request and push triggers next to the schedule", () => {
    expect(file).toMatch(/^ {2}pull_request:$/mu);
    expect(file).toMatch(/^ {2}push:$/mu);
  });
});

// Spec 010 (T081): the ten journeys of contracts/journeys.md, each walked on the demo store with its `lists` variant. The
// journeys are approved in a temporary project and walked in one run. The results below are what decides them: a chain
// link or an event of examples/journeys/meyar.tracking.yaml, or a rule of examples/journeys/meyar-rules/.
describe("the ten journeys of contracts/journeys.md, on the lists variant (T081)", () => {
  const scenarios = path.join(EXAMPLES, "journeys", "ten-scenarios.yaml");
  const journeys = path.join(EXAMPLES, "journeys");
  const IDS = [
    "clicked-from-search",
    "added-from-recommendations",
    "came-from-banner",
    "filtered-then-sized",
    "coupon-lowers-total",
    "three-of-one",
    "changed-their-mind",
    "switched-language",
    "came-from-campaign",
    "saved-then-added",
  ];
  // Each journey, and the results that decide it (all must pass). Chain links are `tracking.<chain>.<event>`.
  const DECIDED_BY: Readonly<Record<string, readonly string[]>> = {
    "clicked-from-search": [
      "tracking.bought-from-search.add_to_cart",
      "tracking.bought-from-search.begin_checkout",
    ],
    "added-from-recommendations": [
      "tracking.ga4-select-recommended",
      "tracking.recommendation-list.add_to_cart",
    ],
    "came-from-banner": ["tracking.banner-to-cart.add_to_cart"],
    "filtered-then-sized": [
      "tracking.ga4-add-to-cart-sized",
      "tracking.variant-chosen.begin_checkout",
    ],
    "coupon-lowers-total": ["project.coupon-lowers-total", "tracking.ga4-begin-checkout-coupon"],
    "three-of-one": [
      "project.three-line-total",
      "tracking.ga4-view-cart-three",
      "tracking.ga4-quantity-value",
    ],
    "changed-their-mind": [
      "tracking.changed-mind-same-product.remove_from_cart",
      "tracking.ga4-remove-from-cart",
    ],
    "switched-language": ["tracking.language-keeps-cart.view_cart", "tracking.ga4-view-cart"],
    "came-from-campaign": ["tracking.ga4-add-to-cart-campaign"],
    "saved-then-added": ["tracking.ga4-select-favourite", "tracking.favourite-list.add_to_cart"],
  };
  // Events of the plan that no chain decides: the add-to-cart and checkout events, which every journey that reaches them judges.
  const EVENTS = ["tracking.ga4-add-to-cart", "tracking.ga4-begin-checkout"];
  const TEN_TIMEOUT = 900_000;

  /** A project folder with the lists variant's map (and the own elements' entries), the rules and the plan of the examples. */
  function listsProject(): string {
    const dir = project();
    const map = JSON.parse(
      fs.readFileSync(path.join(DEMO_DIR, "meyar.map.lists.json"), "utf8"),
    ) as { elements: Record<string, unknown> };
    const own = JSON.parse(
      fs.readFileSync(path.join(journeys, "own-elements.map.json"), "utf8"),
    ) as { elements: Record<string, unknown> };
    map.elements = { ...map.elements, ...own.elements };
    fs.writeFileSync(path.join(dir, "meyar.map.json"), JSON.stringify(map, null, 2));
    fs.cpSync(path.join(journeys, "meyar-rules"), path.join(dir, "meyar-rules"), {
      recursive: true,
    });
    fs.copyFileSync(
      path.join(journeys, "meyar.tracking.yaml"),
      path.join(dir, "meyar.tracking.yaml"),
    );
    return dir;
  }

  function filesUnder(dir: string): string[] {
    return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      const full = path.join(dir, entry.name);
      return entry.isDirectory() ? filesUnder(full) : [full];
    });
  }

  it("approves the ten, walks them in one run, and each journey's deciding results pass", {
    timeout: TEN_TIMEOUT,
  }, async () => {
    const dir = listsProject();
    const store = await startDemoStore({ variants: ["lists"] });
    try {
      const approved = await cli(dir, [
        "scenarios",
        "approve",
        ...IDS,
        "--from",
        scenarios,
        "--yes",
      ]);
      expect(approved.code).toBe(0);
      const reportDir = path.join(dir, "report");
      const run = await cli(dir, ["run", store.address, "--json", "--report-dir", reportDir]);
      const report = JSON.parse(run.out) as RunReport;
      const failed = report.results.filter((result) => result.status === "fail");
      expect(failed.map((result) => [result.ruleId, result.tracking?.verdict])).toEqual([]);
      expect(run.code, run.err).toBe(0);
      const judged = report.results
        .filter(
          (result) => result.ruleId.startsWith("tracking.") || result.ruleId.startsWith("project."),
        )
        .map((result) => result.ruleId);
      const decided = Object.values(DECIDED_BY).flat();
      // Every chain link, event and rule of the examples is judged, and by at least one journey.
      expect([...judged].sort()).toEqual([...new Set([...decided, ...EVENTS])].sort());
      for (const id of [...decided, ...EVENTS]) {
        expect(resultOf(report, id)?.status, id).toBe("pass");
      }
      // The journeys walked are the ten, and none of them placed an order or reached another site.
      expect(
        report.steps.map((step) => step.scenario).filter((id, i, all) => all.indexOf(id) === i),
      ).toEqual(IDS);
      expect(store.state.orders).toEqual([]);
      expect(store.otherSite.requests).toEqual([]);
      // The report folder holds neither the coupon code nor the search word (the shopper's words).
      for (const file of filesUnder(reportDir)) {
        const text = fs.readFileSync(file, "utf8");
        expect(text, file).not.toContain("MEYAR10");
        expect(text, file).not.toContain("قهوه");
      }
      // One link or one event chosen alone: its journeys are walked, and it is judged as in the whole run (T080).
      for (const id of [
        "tracking.bought-from-search.begin_checkout",
        "tracking.ga4-add-to-cart-campaign",
      ]) {
        const one = await cli(dir, [
          "run",
          store.address,
          "--json",
          "--rule",
          id,
          "--report-dir",
          reportDir,
        ]);
        const part = JSON.parse(one.out) as RunReport;
        expect(part.results.map((result) => [result.ruleId, result.status])).toEqual([
          [id, "pass"],
        ]);
        expect(one.code, one.err).toBe(0);
      }
    } finally {
      await store.close();
    }
  });
});
