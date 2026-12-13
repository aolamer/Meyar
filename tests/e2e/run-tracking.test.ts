import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { startDemoStore } from "../../fixtures/demo-store/src/server.js";
import { loadConfig, profileOf } from "../../packages/checks/src/config/load.js";
import { loadMap } from "../../packages/checks/src/map/load.js";
import type { MeyarMap } from "../../packages/checks/src/map/schema.js";
import { loadPack } from "../../packages/checks/src/pack/load.js";
import { withProjectRules } from "../../packages/checks/src/pack/overlay.js";
import { writeReports } from "../../packages/checks/src/report/write.js";
import { runChecksWithSignals } from "../../packages/checks/src/run/run.js";
import { loadScenarios } from "../../packages/checks/src/run/scenario.js";
import { loadTrackingPlan } from "../../packages/checks/src/signals/plan.js";
import { demoScenarios } from "./helpers.js";

/**
 * T029: a run with a tracking plan on the demo store. The demo tags send to the sink, whose endpoints
 * the demo project adds in its meyar-rules/tracking.yaml.
 */

const ROOT = path.resolve(import.meta.dirname, "../..");
const DEMO = path.join(ROOT, "fixtures", "demo-store");
const PLAN = path.join(ROOT, "examples", "tracking", "meyar.tracking.yaml");
const TIMEOUT = 180_000;

interface Changes {
  readonly variants?: string[];
  /** An element the project's map does not have. */
  readonly unmapped?: string;
  readonly planFile?: string;
}

async function trackedRun(
  bugs: string[],
  { variants = [], unmapped, planFile = PLAN }: Changes = {},
) {
  const store = await startDemoStore({ bugs, variants });
  try {
    const config = loadConfig(path.join(DEMO, "meyar.config.yaml"));
    // The demo project's own meyar-rules/ adds its sink and first-party endpoints to the pack's.
    const pack = withProjectRules(loadPack(path.join(ROOT, "packs", "sa-commerce")), DEMO);
    const output = await runChecksWithSignals({
      storeUrl: store.address,
      pack,
      map: demoMap(unmapped),
      scenarios: loadScenarios(
        await demoScenarios(["product-to-checkout", "search-arabic-spelling"]),
      ),
      profile: profileOf(config),
      contact: config.contact ?? null,
      version: "test",
      sandbox: false,
      projectDir: DEMO,
      tracking: {
        plan: loadTrackingPlan(planFile, pack.tracking?.endpoints ?? []),
        planFile: "meyar.tracking.yaml",
        send: false,
        waitSeconds: 2,
      },
    });
    return { ...output, sinkHits: store.trackingSink.hits() };
  } finally {
    await store.close();
  }
}

/** Every file and folder under `dir`, by its path from `dir`, and the text of each file. */
function everythingUnder(dir: string): { names: string[]; texts: string[] } {
  const names: string[] = [];
  const texts: string[] = [];
  for (const entry of fs.readdirSync(dir, { recursive: true, withFileTypes: true })) {
    const name = path.relative(dir, path.join(entry.parentPath, entry.name));
    names.push(name);
    if (entry.isFile())
      texts.push(fs.readFileSync(path.join(entry.parentPath, entry.name), "utf8"));
  }
  return { names, texts };
}

function demoMap(unmapped: string | undefined): MeyarMap {
  const map = loadMap(path.join(DEMO, "meyar.map.json"));
  if (unmapped === undefined) return map;
  expect(map.elements).toHaveProperty([unmapped]);
  const elements = Object.entries(map.elements).filter(([id]) => id !== unmapped);
  return { ...map, elements: Object.fromEntries(elements) };
}

describe("a run with a tracking plan (T029)", () => {
  it.each([
    ["the clean store", []],
    // Spec 010, T035: each GA4 event goes to two accounts, and the plan still passes.
    ["a store with two accounts", ["tag-two-accounts"]],
  ])(
    "adds a result per planned event on %s, blocks every request, and keeps the store's text out of report.json",
    {
      timeout: TIMEOUT,
    },
    async (_label, variants) => {
      const { report, signals, sinkHits } = await trackedRun([], { variants });
      const tracking = report.results.filter((result) => result.ruleId.startsWith("tracking."));
      expect(tracking.map((result) => result.ruleId).sort()).toEqual([
        "tracking.ga4-add-to-cart",
        "tracking.ga4-begin-checkout",
        "tracking.ga4-page-view",
        "tracking.ga4-purchase",
        "tracking.ga4-view-item",
        "tracking.meta-add-to-cart",
        "tracking.store-search",
      ]);
      // The clean store passes every event a journey reaches; ga4-purchase is out of reach.
      expect(
        tracking
          .filter((result) => result.status !== "pass")
          .map((result) => [result.ruleId, result.reason]),
      ).toEqual([["tracking.ga4-purchase", "not_reachable_order"]]);
      for (const result of tracking) {
        if (result.status === "pass" || result.status === "fail") {
          expect(result.measured, result.ruleId).not.toBeNull();
        }
      }
      expect(report.tracking?.delivery).toBe("blocked");
      expect(report.tracking?.recorded).toBeGreaterThan(0);
      expect(report.tracking?.blocked).toBe(report.tracking?.recorded);
      expect(report.tracking?.outOfReach.map((item) => item.id)).toContain("ga4-purchase");
      expect(sinkHits).toBe(0);
      // The counts follow the results, tracking ones included.
      expect(
        report.counts.pass + report.counts.fail + report.counts.could_not_test,
      ).toBeGreaterThan(0);
      expect(report.steps.some((step) => (step.signals?.tracking.events ?? 0) > 0)).toBe(true);

      expect(signals?.notice).toMatch(/^Text taken from the store/u);
      expect(signals?.steps.some((step) => step.tracking.length > 0)).toBe(true);
      const json = JSON.stringify(report);
      expect(json).not.toContain("MEYAR-STORE-TEXT");
      expect(json).not.toContain("/api/delivery-estimate");
    },
  );

  // Spec 010, T035: an event sent to each of two accounts once is not a double, but sent twice to each still is.
  it("fails track-twice with two accounts, each account having had the event twice", {
    timeout: TIMEOUT,
  }, async () => {
    const { report } = await trackedRun(["track-twice"], { variants: ["tag-two-accounts"] });
    const cart = report.results.find((result) => result.ruleId === "tracking.ga4-add-to-cart");
    expect([cart?.status, cart?.tracking?.verdict]).toEqual(["fail", "fail_times"]);
    expect(cart?.measured).toMatchObject({ value: 2, as: "times" });
  });

  it.each([
    ["track-twice", "tracking.ga4-add-to-cart"],
    ["track-missing-param", "tracking.ga4-view-item"],
    ["track-value-without-vat", "tracking.ga4-begin-checkout"],
    ["track-wrong-currency", "tracking.ga4-view-item"],
  ])("%s fails its event, %s", { timeout: TIMEOUT }, async (bug, ruleId) => {
    const { report, sinkHits } = await trackedRun([bug]);
    const failed = report.results
      .filter((result) => result.ruleId.startsWith("tracking.") && result.status === "fail")
      .map((result) => result.ruleId);
    expect(failed).toContain(ruleId);
    if (bug !== "track-wrong-currency") expect(failed).toEqual([ruleId]);
    expect(sinkHits).toBe(0);
  });

  // Spec 010, quickstart 17: 0.3.2 said the search event was not sent, though nobody had searched.
  it("could not test an event whose step the map did not let the journey do", {
    timeout: TIMEOUT,
  }, async () => {
    const { report } = await trackedRun([], { unmapped: "search.input" });
    const search = report.results.find((result) => result.ruleId === "tracking.store-search");
    expect(search).toMatchObject({
      status: "could_not_test",
      reason: "step_not_reached",
      measured: null,
      elements: ["search.input"],
      scenario: "search-arabic-spelling",
      tracking: { stoppedAt: { verb: "search", element: "search.input", reason: "not_mapped" } },
    });
    expect(report.results.filter((result) => result.status === "fail")).toEqual([]);
  });

  // Spec 010, FR-044: the plan in docs/tracking.md, as a reader copies it. In 0.3.2 the pack had no product.price.
  it("passes the documented example, whose value is the price the product page shows", {
    timeout: TIMEOUT,
  }, async () => {
    const guide = fs.readFileSync(path.join(ROOT, "docs", "tracking.md"), "utf8");
    const example = /```yaml\n(version: 1\nevents:[\s\S]*?)```/u.exec(guide)?.[1] ?? "";
    expect(example).toContain("product.price");
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-tracking-doc-"));
    try {
      const planFile = path.join(dir, "meyar.tracking.yaml");
      // No journey here presses a consent banner: the demo store has none.
      fs.writeFileSync(planFile, example.replace(/^\s*consent: after\n/mu, ""));
      const { report } = await trackedRun([], { planFile });
      const cart = report.results.find((result) => result.ruleId === "tracking.ga4-add-to-cart");
      expect([cart?.status, cart?.reason]).toEqual(["pass", null]);
      const wrong = await trackedRun(["track-value-without-vat"], { planFile });
      expect(
        wrong.report.results.find((result) => result.ruleId === "tracking.ga4-add-to-cart")
          ?.tracking?.verdict,
      ).toBe("fail_param");
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  // Spec 010, quickstart 18: 0.3.2 failed each request, the tag sent it again, and the run counted two.
  it("counts one event of a tag that sends again when its request fails", {
    timeout: TIMEOUT,
  }, async () => {
    const { report, sinkHits } = await trackedRun([], { variants: ["tag-retries"] });
    const cart = report.results.find((result) => result.ruleId === "tracking.ga4-add-to-cart");
    expect([cart?.status, cart?.tracking?.verdict]).toEqual(["pass", "pass"]);
    expect(report.tracking?.blocked).toBe(report.tracking?.recorded);
    expect(sinkHits).toBe(0);
  });

  // Spec 010, T035: an account's id is held in memory for counting only. Every file of the report folder is read
  // (names too), and neither made-up measurement id of the two-account store is in any of them.
  it("writes neither made-up account id to any file of the report folder", {
    timeout: TIMEOUT,
  }, async () => {
    const { report, signals } = await trackedRun([], { variants: ["tag-two-accounts"] });
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-tracking-accounts-"));
    try {
      await writeReports(dir, report, null, signals);
      const { names, texts } = everythingUnder(dir);
      expect(names).toEqual(expect.arrayContaining(["report.json", "signals.json"]));
      const ids = ["G-MEYAR0DEMO", "G-MEYAR0TWIN"];
      for (const id of ids) {
        expect(names.filter((name) => name.includes(id))).toEqual([]);
        expect(texts.filter((text) => text.includes(id))).toEqual([]);
      }
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  // Spec 010, T072 (third round): a journey whose open_item lands on a product page. The page's planned event is looked
  // for there, and found: the tracking visit lands on the page the step named.
  it("finds the page view planned for a product page that an open_item step landed on", {
    timeout: TIMEOUT,
  }, async () => {
    const store = await startDemoStore({ bugs: [], variants: ["lists"] });
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-open-item-tracking-"));
    try {
      const journey = path.join(dir, "meyar.scenarios.yaml");
      fs.writeFileSync(
        journey,
        [
          "version: 1",
          "scenarios:",
          "  - id: open-a-product",
          "    title: Open the first product of a category",
          "    steps:",
          "      - open: /category/dates",
          "        page: category",
          "      - open_item: { list: catalogue.items, place: 1 }",
          "        page: product",
          "",
        ].join("\n"),
      );
      const config = loadConfig(path.join(DEMO, "meyar.config.yaml"));
      const pack = withProjectRules(loadPack(path.join(ROOT, "packs", "sa-commerce")), DEMO);
      const output = await runChecksWithSignals({
        storeUrl: store.address,
        pack,
        map: loadMap(path.join(DEMO, "meyar.map.lists.json")),
        scenarios: loadScenarios(journey),
        profile: profileOf(config),
        contact: config.contact ?? null,
        version: "test",
        sandbox: false,
        projectDir: DEMO,
        tracking: {
          plan: loadTrackingPlan(PLAN, pack.tracking?.endpoints ?? []),
          planFile: "meyar.tracking.yaml",
          send: false,
          waitSeconds: 2,
        },
      });
      const item = output.report.steps.find((step) => step.verb === "open_item");
      expect(item?.outcome).toBe("done");
      const view = output.report.results.find(
        (result) => result.ruleId === "tracking.ga4-page-view",
      );
      expect([view?.status, view?.reason]).toEqual(["pass", null]);
      // The visit was judged at the open_item step (index 1), the one that landed on the product page.
      expect(view?.tracking?.decidedBy).toEqual({ scenario: "open-a-product", step: 1 });
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
      await store.close();
    }
  });
});
