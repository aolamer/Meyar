import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { PNG } from "pngjs";
import { afterAll, describe, expect, it } from "vitest";
import { androidOf, loadConfig, profileOf } from "../src/config/load.js";
import { loadMap } from "../src/map/load.js";
import type { MeyarMap } from "../src/map/schema.js";
import { type LoadedPack, loadPack } from "../src/pack/load.js";
import { runChecks } from "../src/run/run.js";
import { loadApprovedScenarios } from "../src/run/scenario.js";
import type { RuleResult, RunReport } from "../src/run/types.js";
import { createFakeDevice, expectNoDisallowedCalls, type FakeDevice } from "./support/fake-adb.js";
import { type Graph, loadGraph, type ScreenSpec, type Transition } from "./support/screens.js";

/**
 * The Android rules on the fake device: the eleven rules that apply to Android, clean and each with its planted bug
 * (`contracts/demo-app.md` section 4). Every run goes through `runChecks` with the four approved Android journeys of
 * `fixtures/demo-app/meyar.scenarios.yaml`, so each rule is read where its journey reaches it. The screens are in
 * `fixtures/android/rules/`; the bug variants are built in memory from them. Money on the clean screens follows the
 * demo store's own numbers: 58.00 of goods, 25.00 of shipping (under the free-shipping line), so the total is 83.00
 * and the VAT is 83 x 15 / 115 = 10.83.
 */

const ROOT = path.resolve(import.meta.dirname, "../../..");
const DEMO = path.join(ROOT, "fixtures", "demo-app");
const PACK = path.join(ROOT, "packs", "sa-commerce");
const RULES = path.join(import.meta.dirname, "fixtures", "android", "rules");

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
const map = loadMap(path.join(DEMO, "meyar.map.json"));
const scenarios = loadApprovedScenarios(path.join(DEMO, "meyar.scenarios.yaml"), "android");
// The demo config declares vat_registered (the demo store is registered for VAT); without it checkout.vat-shown would
// be not applicable, and the clean run below would catch that.
const profile = profileOf(config);
const contact = config.contact ?? null;
const pack = loadPack(PACK);

/** The eleven rules whose `platforms:` line names android (packs/sa-commerce/rules). */
const ANDROID_RULES = [
  "checkout.vat-shown",
  "checkout.vat",
  "checkout.prices-include-vat",
  "checkout.totals",
  "payments.mada",
  "checkout.phone",
  "checkout.building-number",
  "checkout.postal-code",
  "checkout.additional-number",
  "catalogue.sort",
  "arabic.direction",
] as const;
/** The four rules with no android in `platforms:` (web only): not applicable in every Android run. */
const NOT_ANDROID = [
  "arabic.clipped",
  "arabic.overflow",
  "trust.returns",
  "search.spelling",
] as const;

type Status = RuleResult["status"];

/** One planted bug (or the clean app) as the screens it changes. */
interface Variant {
  /** Edits the checkout screen's XML (the error screens are built from it). */
  readonly checkout?: (xml: string) => string;
  /** Replaces the home screen with another file of this folder. */
  readonly home?: string;
  /** Replaces the sorted screen with another file of this folder. */
  readonly sorted?: string;
  /** Replaces the regular expression that accepts a field's value (the `if` of its error transition). */
  readonly retune?: ReadonlyArray<readonly [field: string, matches: string]>;
}

const VARIANTS: Readonly<Record<string, Variant>> = {
  clean: {},
  "wrong-vat": { checkout: (xml) => withText(xml, "summary_vat_value", "12.45 ر.س") },
  "no-vat-line": { checkout: () => readXml("checkout-no-vat.xml") },
  "vat-on-top": {
    checkout: (xml) =>
      withText(withText(xml, "summary_total_value", "95.45 ر.س"), "summary_vat_value", "12.45 ر.س"),
  },
  "wrong-totals": {
    checkout: (xml) =>
      withText(withText(xml, "summary_total_value", "88.00 ر.س"), "summary_vat_value", "11.48 ر.س"),
  },
  "no-mada": { checkout: (xml) => replaceOnce(xml, 'text="مدى"', 'text="Apple Pay"') },
  "rejects-966": { retune: [["field_mobile", "^(?:|05[0-9]{8})$"]] },
  "rejects-address": {
    retune: [
      ["field_building_number", "^(?:|[0-9]{5})$"],
      ["field_postal_code", "^(?:|[0-9]{6})$"],
      ["field_additional_number", "^(?:|[0-9]{3})$"],
    ],
  },
  "broken-sort": { sorted: "sorted-broken.xml" },
  "ltr-layout": { home: "home-ltr.xml" },
};

/**
 * Every bug and the rule it spoils, with the status that rule must end with. Every other Android rule must pass.
 * `vat-on-top` and `checkout.totals`: the store's own bug moves the total (to 95.45) away from the lines (58.00 + 25.00),
 * so the totals rule fails too. The brief expected only prices-include-vat to fail; that is a conflict, reported.
 */
const DEVIATIONS: ReadonlyArray<readonly [variant: string, rule: string, status: Status]> = [
  ["wrong-vat", "checkout.vat", "fail"],
  ["no-vat-line", "checkout.vat", "map_stale"],
  ["no-vat-line", "checkout.vat-shown", "map_stale"],
  ["vat-on-top", "checkout.prices-include-vat", "fail"],
  ["vat-on-top", "checkout.totals", "fail"],
  ["wrong-totals", "checkout.totals", "fail"],
  ["no-mada", "payments.mada", "map_stale"],
  ["rejects-966", "checkout.phone", "fail"],
  ["rejects-address", "checkout.building-number", "fail"],
  ["rejects-address", "checkout.postal-code", "fail"],
  ["rejects-address", "checkout.additional-number", "fail"],
  ["broken-sort", "catalogue.sort", "fail"],
  ["ltr-layout", "arabic.direction", "fail"],
];

/** The error screens: each shows the error node of one field, and only that one. */
const ERROR_SCREENS: ReadonlyArray<readonly [screen: string, errorId: string, top: number]> = [
  ["checkout_error_mobile", "field_mobile_error", 301],
  ["checkout_error_building", "field_building_number_error", 368],
  ["checkout_error_postal", "field_postal_code_error", 554],
  ["checkout_error_additional", "field_additional_number_error", 614],
];

interface Run {
  readonly device: FakeDevice;
  readonly report: RunReport;
  readonly evidence: string;
}

/** Folders made for this file; removed after the last test. */
const folders: string[] = [];

afterAll(() => {
  for (const folder of folders) rmSync(folder, { recursive: true, force: true });
});

function readXml(file: string): string {
  return readFileSync(path.join(RULES, file), "utf8").trim();
}

function withText(xml: string, id: string, text: string): string {
  const pattern = new RegExp(`text="[^"]*"(?= resource-id="${id}")`, "u");
  if (!pattern.test(xml)) throw new Error(`the screen has no node ${id}`);
  return xml.replace(pattern, `text="${text}"`);
}

function replaceOnce(xml: string, from: string, to: string): string {
  if (!xml.includes(from)) throw new Error(`the screen has no text ${from}`);
  return xml.replace(from, to);
}

/** A visible error node, placed in the root of the screen (its last closing tag). */
function errorNode(id: string, top: number): string {
  return (
    `<node index="90" text="خطأ" resource-id="${id}" class="android.widget.TextView" ` +
    `package="${APP}" content-desc="" checkable="false" checked="false" clickable="false" ` +
    `enabled="true" focusable="false" focused="false" scrollable="false" long-clickable="false" ` +
    `password="false" selected="false" bounds="[28,${top}][278,${top + 10}]" drawing-order="90" hint="" />`
  );
}

function withNode(xml: string, node: string): string {
  const at = xml.lastIndexOf("</node>");
  return xml.slice(0, at) + node + xml.slice(at);
}

/** The transitions whose field test accepts a different value: the planted bugs of the fields. */
function retuned(list: readonly Transition[], pairs: Variant["retune"]): Transition[] {
  return list.map((transition) => {
    const pair = pairs?.find(([field]) => transition.if?.field === field);
    if (pair === undefined || transition.if === undefined) return transition;
    return { ...transition, if: { ...transition.if, matches: pair[1] } };
  });
}

function buildGraph(variant: Variant): Graph {
  const base = loadGraph(RULES);
  const checkout = base.screens.checkout;
  if (checkout === undefined) throw new Error("the rules graph has no checkout screen");
  const checkoutXml =
    variant.checkout === undefined ? checkout.xml : variant.checkout(checkout.xml);
  const screens: Record<string, ScreenSpec> = {
    ...base.screens,
    checkout: { ...checkout, xml: checkoutXml },
  };
  for (const [screen, errorId, top] of ERROR_SCREENS) {
    const spec = base.screens[screen];
    if (spec === undefined) throw new Error(`the rules graph has no ${screen}`);
    screens[screen] = { ...spec, xml: withNode(checkoutXml, errorNode(errorId, top)) };
  }
  if (variant.home !== undefined && base.screens.home !== undefined) {
    screens.home = { ...base.screens.home, xml: readXml(variant.home) };
  }
  if (variant.sorted !== undefined && base.screens.sorted !== undefined) {
    screens.sorted = { ...base.screens.sorted, xml: readXml(variant.sorted) };
  }
  return { ...base, screens, transitions: retuned(base.transitions, variant.retune) };
}

/** One run of the four approved Android journeys over the fake device that shows `graph`. */
async function execute(graph: Graph, runPack: LoadedPack, runMap: MeyarMap = map): Promise<Run> {
  const device = createFakeDevice(graph);
  const evidence = mkdtempSync(path.join(os.tmpdir(), "meyar-rules-"));
  folders.push(evidence);
  const report = await runChecks({
    platform: "android",
    storeUrl: "",
    android: {
      app: APP,
      backend: BACKEND,
      signedIn: false,
      connect: () => device.adb,
    },
    pack: runPack,
    map: runMap,
    scenarios,
    profile,
    contact,
    version: "test",
    evidenceDir: evidence,
  });
  return { device, report, evidence };
}

const runs = new Map<string, Promise<Run>>();

/** Each variant runs once; the tests that read its report share the run. */
function runVariant(name: string): Promise<Run> {
  const cached = runs.get(name);
  if (cached !== undefined) return cached;
  const variant = VARIANTS[name];
  if (variant === undefined) throw new Error(`there is no variant ${name}`);
  const started = execute(buildGraph(variant), pack);
  runs.set(name, started);
  return started;
}

function resultOf(report: RunReport, ruleId: string): RuleResult {
  const found = report.results.find((result) => result.ruleId === ruleId);
  if (found === undefined) throw new Error(`the report has no result for ${ruleId}`);
  return found;
}

/** The statuses of the eleven Android rules, with the given deviations, and the four web-only rules. */
function expectStatuses(report: RunReport, deviations: ReadonlyMap<string, Status>): void {
  for (const rule of ANDROID_RULES) {
    expect(resultOf(report, rule).status, rule).toBe(deviations.get(rule) ?? "pass");
  }
  for (const rule of NOT_ANDROID) {
    expect(resultOf(report, rule), rule).toMatchObject({
      status: "not_applicable",
      reason: "not_on_platform",
    });
  }
}

function deviationsOf(variant: string): ReadonlyMap<string, Status> {
  return new Map(
    DEVIATIONS.filter(([name]) => name === variant).map(([, rule, status]) => [rule, status]),
  );
}

/** No disallowed call; the only text typed is digits and plus. */
function expectSafe(device: FakeDevice): void {
  expectNoDisallowedCalls(device);
  const typed = device.calls.filter((call) => call.includes("input") && call.includes("text"));
  for (const call of typed) {
    expect(String(call.at(-1))).toMatch(/^'?[0-9+]+'?$/u);
  }
}

describe("the eleven Android rules on the clean screens", () => {
  it("passes each rule, with a measured value and a photo of the element it read", async () => {
    const { report, evidence } = await runVariant("clean");
    expect(report.timedOut).toBe(false);
    expectStatuses(report, new Map());

    for (const rule of ANDROID_RULES) {
      const element = resultOf(report, rule).measured?.element;
      expect(element, rule).toBeDefined();
      const photo = report.evidence.find((record) => record.element === element);
      expect(photo, rule).toBeDefined();
      if (photo === undefined) continue;
      const file = path.isAbsolute(photo.file) ? photo.file : path.join(evidence, photo.file);
      expect(PNG.sync.read(readFileSync(file)).width, rule).toBeGreaterThan(0);
    }
  }, 30_000);

  it("is safe: no disallowed call, and only digits and plus typed", async () => {
    const { device } = await runVariant("clean");
    expectSafe(device);
  }, 30_000);
});

describe("each planted bug spoils its rule and nothing else", () => {
  it.each(DEVIATIONS)(
    "%s makes %s end %s",
    async (variant, rule, status) => {
      const { report } = await runVariant(variant);
      expect(resultOf(report, rule).status).toBe(status);
    },
    30_000,
  );

  it.each(Object.keys(VARIANTS).filter((name) => name !== "clean"))(
    "%s leaves every other rule as the clean run has it, and is safe",
    async (variant) => {
      const { device, report } = await runVariant(variant);
      expectStatuses(report, deviationsOf(variant));
      expectSafe(device);
    },
    30_000,
  );
});

describe("the rules that depend on the pack, not on the code", () => {
  it("reports a rule file with no platforms line as not applicable on Android", async () => {
    const folder = copyPack();
    writeFileSync(
      path.join(folder, "rules", "test.web-default.yaml"),
      [
        "id: test.web-default",
        "title:",
        "  ar: قاعدة بلا سطر للمنصات",
        "  en: A rule with no platforms line",
        "needs:",
        "  - checkout.total",
        "measure: checkout.total",
        "expect:",
        "  equals: 83",
        "  within: 0.05",
        "severity: advice",
        "applies_to:",
        "  countries: [SA]",
        "",
      ].join("\n"),
    );
    const run = await execute(buildGraph({}), loadPack(folder));
    expect(resultOf(run.report, "test.web-default")).toMatchObject({
      status: "not_applicable",
      reason: "not_on_platform",
    });
    expectSafe(run.device);
  }, 30_000);

  it("enables a web-only rule for Android by editing YAML only, and adds a new rule the same way", async () => {
    const folder = copyPack();
    writeFileSync(
      path.join(folder, "rules", "test.total-shown.yaml"),
      [
        "id: test.total-shown",
        "title:",
        "  ar: الإجمالي المعروض هو المبلغ المتوقع",
        "  en: The total shown is the expected amount",
        "needs:",
        "  - checkout.total",
        "measure: checkout.total",
        "expect:",
        "  equals: 83",
        "  within: 0.05",
        "severity: advice",
        "applies_to:",
        "  countries: [SA]",
        "  platforms: [android]",
        "",
      ].join("\n"),
    );
    const overflow = path.join(folder, "rules", "arabic.overflow.yaml");
    writeFileSync(
      overflow,
      replaceOnce(
        readFileSync(overflow, "utf8"),
        "  languages: [ar]\n",
        "  languages: [ar]\n  platforms: [web, android]\n",
      ),
    );

    const run = await execute(buildGraph({}), loadPack(folder));
    const added = resultOf(run.report, "test.total-shown");
    expect(added).toMatchObject({ status: "pass", measured: { element: "checkout.total" } });
    expect(resultOf(run.report, "arabic.overflow").reason).not.toBe("not_on_platform");
    expect(resultOf(run.report, "arabic.overflow").status).not.toBe("not_applicable");

    // Only YAML was added or changed: the copy holds the same files as the pack, plus the new rule.
    const before = readdirSync(PACK, { recursive: true }).map(String).sort();
    const after = readdirSync(folder, { recursive: true }).map(String).sort();
    expect(after.filter((name) => !before.includes(name))).toEqual([
      path.join("rules", "test.total-shown.yaml"),
    ]);
    expectSafe(run.device);
  }, 30_000);
});

/** A copy of the sa-commerce pack in a folder of its own, for a test that adds or changes a rule file. */
function copyPack(): string {
  const folder = mkdtempSync(path.join(os.tmpdir(), "meyar-pack-"));
  folders.push(folder);
  cpSync(PACK, folder, { recursive: true });
  return folder;
}

describe("a page is read only on a screen the map shows to be that page", () => {
  /**
   * The third Arabic re-run on a production app (ledger R40): the link launched the app, a consent sheet covered home,
   * the page's container was still under it, and the direction of the sheet passed as the direction of home. Here the
   * home screen keeps its list (the container `layout.page` names) and loses the button the map tells home by.
   */
  function sheetOverHome(): Graph {
    const base = loadGraph(RULES);
    const home = base.screens.home;
    if (home === undefined) throw new Error("the rules graph has no home screen");
    const covered = home.xml
      .split("\n")
      .filter((line) => !line.includes('resource-id="btn_open_cart"'))
      .join("\n");
    expect(covered).not.toBe(home.xml);
    return { ...base, screens: { ...base.screens, home: { ...home, xml: covered } } };
  }

  it("is not_on_page, never a pass, when none of the page's other entries is on the screen", async () => {
    const { device, report } = await execute(sheetOverHome(), pack);
    expect(resultOf(report, "arabic.direction")).toMatchObject({
      status: "could_not_test",
      reason: "not_on_page",
    });
    expectSafe(device);
  });

  it("is not_on_page when the map names nothing else on the page to tell it by", async () => {
    const elements = { ...(map.android?.elements ?? {}) };
    delete elements["home.open_cart"];
    const unmarked: MeyarMap = { ...map, android: { ...map.android, elements } };
    const { report } = await execute(loadGraph(RULES), pack, unmarked);
    expect(resultOf(report, "arabic.direction")).toMatchObject({
      status: "could_not_test",
      reason: "not_on_page",
    });
  });

  it("is read as before on the page itself: the clean run passes it", async () => {
    const { report } = await runVariant("clean");
    expect(resultOf(report, "arabic.direction").status).toBe("pass");
  });
});
