import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { PNG } from "pngjs";
import { afterAll, describe, expect, it } from "vitest";
import { iosOf, loadConfig, profileOf } from "../src/config/load.js";
import { loadMap } from "../src/map/load.js";
import type { MeyarMap } from "../src/map/schema.js";
import { type LoadedPack, loadPack } from "../src/pack/load.js";
import { saudiMobileForms } from "../src/run/forms.js";
import { runChecks } from "../src/run/run.js";
import {
  loadApprovedScenarios,
  parseScenarios,
  type Scenario,
  scenarioHash,
} from "../src/run/scenario.js";
import type { RuleResult, RunReport } from "../src/run/types.js";
import { FakeSim } from "./support/fake-sim.js";
import {
  CLEAN_MADA,
  CLEAN_TOTAL,
  CLEAN_VAT,
  type ContactField,
  type RuleScreenOptions,
  ruleScreenGraph,
  type TypedValue,
} from "./support/ios-rule-screens.js";

/**
 * The iOS rules on the fake Simulator: the eleven rules that apply to iOS, clean and each with its planted bug
 * (`specs/005-ios-app-testing/contracts/demo-app.md` section 4). It is the iOS twin of `android-rules.test.ts`. Every run
 * goes through `runChecks` with the four approved iOS journeys, so each rule is read where its journey reaches it. The
 * screens are built in memory by `support/ios-rule-screens.ts`; the journeys are written to a folder of the test, with
 * the approval hash the scenario code computes, never a hand-computed one.
 */

const ROOT = path.resolve(import.meta.dirname, "../../..");
const DEMO = path.join(ROOT, "fixtures", "demo-ios-app");
const PACK = path.join(ROOT, "packs", "sa-commerce");

const config = loadConfig(path.join(DEMO, "meyar.config.yaml"));
const ios = iosOf(config);
if (ios === null || ios.app === undefined || ios.backend === undefined) {
  throw new Error("the demo iOS config has no complete ios block");
}
const APP = ios.app;
const BACKEND = {
  url: ios.backend.url ?? "",
  confirmedNotProduction: ios.backend.confirmed_not_production ?? "",
};
const URL_SCHEMES = ios.url_schemes ?? [];
const profile = profileOf(config);
const contact = config.contact ?? null;
/** Folders made for this file; removed after the last test. */
const folders: string[] = [];

/** The eleven rules that gain `ios` (packs/sa-commerce/rules): the test's copy of the pack turns each one on. */
const IOS_RULE_FILES = [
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
];

/**
 * The map of the iOS run. The demo's iOS map names only the four elements of the first journey. The contract says the iOS
 * map differs from the Android one only in its slots and in what the spike shows about merged elements
 * (`contracts/demo-app.md` section 3), so the rules read the Android map's elements and slots, which carry the same
 * identifiers.
 */
const androidMap = loadMap(path.join(ROOT, "fixtures", "demo-app", "meyar.map.json"));
const map: MeyarMap = {
  ...androidMap,
  ios: { slots: androidMap.android?.slots ?? {}, elements: androidMap.android?.elements ?? {} },
};

/**
 * The four templates of `packs/sa-commerce/scenarios/` that `ios` is on, with the slots written out as the demo's links.
 * Written as JSON, which is YAML: the file the scenario code reads is this list with its approval added.
 */
const JOURNEYS: readonly {
  readonly id: string;
  readonly title: string;
  readonly platform: "ios";
  readonly steps: readonly unknown[];
}[] = [
  {
    id: "arabic-pages",
    title: "فتح الصفحة الرئيسية بالعربية وقراءة تخطيطها",
    platform: "ios",
    steps: [{ open: "meyardemo://home", page: "home" }],
  },
  {
    id: "checkout-contact-forms",
    title: "كتابة الجوال والعنوان الوطني في نموذج إتمام الشراء دون إرسال",
    platform: "ios",
    steps: [
      { open: "meyardemo://product/dates-sukkari", page: "product" },
      { add_to_cart: true, page: "cart" },
      "checkout",
      { fill_contact: "phone", page: "checkout_phone" },
      { fill_contact: "address", page: "checkout_address" },
    ],
  },
  {
    id: "sort-by-price",
    title: "ترتيب قسم حسب السعر من الأقل إلى الأعلى",
    platform: "ios",
    steps: [
      { open: "meyardemo://home", page: "category" },
      { sort: "price_asc", page: "sorted" },
    ],
  },
  {
    id: "product-to-checkout",
    title: "إضافة منتج إلى السلة والوصول إلى صفحة إتمام الشراء",
    platform: "ios",
    steps: [
      { open: "meyardemo://product/dates-sukkari", page: "product" },
      { add_to_cart: true, page: "cart" },
      "checkout",
    ],
  },
];

/**
 * The journeys with their approval, written to a folder of the test. The hash is the one `scenarioHash` computes for the
 * steps as parsed, so it is never hand-made: a change to a step would make the approval stale, as it does for a project.
 */
function approvedJourneys(folder: string): Scenario[] {
  const draft = path.join(folder, "draft.yaml");
  writeFileSync(draft, JSON.stringify({ version: 1, scenarios: JOURNEYS }, null, 2));
  const parsed = parseScenarios(draft, readFileSync(draft, "utf8"), "ios");
  const approved = JOURNEYS.map((journey) => {
    const scenario = parsed.find((item) => item.id === journey.id);
    if (scenario === undefined) throw new Error(`the draft has no ${journey.id}`);
    return {
      ...journey,
      approved: { on: "2026-12-07", hash: scenarioHash(scenario.id, scenario.steps, "ios") },
    };
  });
  const file = path.join(folder, "meyar.scenarios.yaml");
  writeFileSync(file, JSON.stringify({ version: 1, scenarios: approved }, null, 2));
  return loadApprovedScenarios(file, "ios");
}

/** The eleven rules whose `platforms:` line names ios (packs/sa-commerce/rules). */
const IOS_RULES = [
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
/** The four rules with no ios in `platforms:`: not applicable in every iOS run. */
const NOT_IOS = ["arabic.clipped", "arabic.overflow", "trust.returns", "search.spelling"] as const;

type Status = RuleResult["status"];

/** Each mobile form the project's own phone is typed in, and the store's regular expression that accepts it. */
const CLEAN_PATTERNS = {
  mobile: "^(?:|05[0-9]{8}|\\+9665[0-9]{8}|009665[0-9]{8}|9665[0-9]{8})$",
  building: "^(?:|[0-9]{4})$",
  postal: "^(?:|[0-9]{5})$",
  additional: "^(?:|[0-9]{4})$",
};
/** The values the project's own contact details give (`meyar.config.yaml`); they are typed, never sent. */
const PHONE = contact?.phone ?? "";
const ADDRESS: Readonly<Record<"building" | "postal" | "additional", string>> = {
  building: contact?.address?.building_number ?? "",
  postal: contact?.address?.postal_code ?? "",
  additional: contact?.address?.additional_number ?? "",
};
/** The four written forms of the project's Saudi mobile; the form the engine types is one of them. */
const PHONE_FORMS: readonly string[] = saudiMobileForms(PHONE) ?? [];

/**
 * A copy of the sa-commerce pack in which each of the eleven rules lists `ios`: the same YAML change the pack
 * carries, made here on a copy so the test does not depend on the real files (`pack-ios.test.ts` reads those). The
 * copy is removed after the last test.
 */
function iosPack(): LoadedPack {
  const folder = mkdtempSync(path.join(os.tmpdir(), "meyar-ios-pack-"));
  folders.push(folder);
  cpSync(PACK, folder, { recursive: true });
  for (const id of IOS_RULE_FILES) {
    const file = path.join(folder, "rules", `${id}.yaml`);
    const text = readFileSync(file, "utf8");
    const named = /platforms: \[([^\]]*)\]/u.exec(text);
    if (named === null) throw new Error(`${id} has no platforms line`);
    const listed = (named[1] ?? "").split(",").map((item) => item.trim());
    if (listed.includes("ios")) continue;
    writeFileSync(file, text.replace(named[0], `platforms: [${[...listed, "ios"].join(", ")}]`));
  }
  return loadPack(folder);
}
const pack: LoadedPack = iosPack();

/** One planted bug (or the clean app) as the changes it makes to the screens. */
interface Variant {
  readonly screens: Partial<RuleScreenOptions>;
  /** Replaces the store's regular expression for a field (the one its error transition tests). */
  readonly patterns?: Partial<Record<ContactField, string>>;
}

const VARIANTS: Readonly<Record<string, Variant>> = {
  clean: { screens: {} },
  "wrong-vat": { screens: { vat: "12.45 ر.س" } },
  "no-vat-line": { screens: { vat: null } },
  "vat-on-top": { screens: { total: "95.45 ر.س", vat: "12.45 ر.س" } },
  "wrong-totals": { screens: { total: "88.00 ر.س", vat: "11.48 ر.س" } },
  "no-mada": { screens: { mada: "Apple Pay" } },
  "rejects-966": { screens: {}, patterns: { mobile: "^(?:|05[0-9]{8})$" } },
  "rejects-address": {
    screens: {},
    patterns: {
      building: "^(?:|[0-9]{5})$",
      postal: "^(?:|[0-9]{6})$",
      additional: "^(?:|[0-9]{3})$",
    },
  },
  "broken-sort": { screens: { sortedBroken: true } },
  "ltr-layout": { screens: { homeLtr: true } },
};

/**
 * Every bug and the rule it spoils, with the status that rule must end with. Every other iOS rule must pass.
 * `vat-on-top` also moves `checkout.totals` (the total is 95.45, the lines add to 83.00), as on Android.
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

interface Run {
  readonly sim: FakeSim;
  readonly report: RunReport;
  readonly evidence: string;
}

afterAll(() => {
  for (const folder of folders) rmSync(folder, { recursive: true, force: true });
});

/** The typed values of one variant: each form of the phone, and the address parts the store's patterns accept. */
function typedFor(patterns: Record<ContactField, string>): TypedValue[] {
  const accepts = (field: ContactField, text: string): boolean =>
    new RegExp(patterns[field], "u").test(text);
  const values: TypedValue[] = PHONE_FORMS.map((text) => ({
    text,
    field: "mobile",
    accepted: accepts("mobile", text),
  }));
  for (const field of ["building", "postal", "additional"] as const) {
    const text = ADDRESS[field];
    values.push({ text, field, accepted: accepts(field, text) });
  }
  return values;
}

function screensOf(variant: Variant): RuleScreenOptions {
  const patterns = { ...CLEAN_PATTERNS, ...variant.patterns };
  return {
    vat: CLEAN_VAT,
    total: CLEAN_TOTAL,
    mada: CLEAN_MADA,
    typed: typedFor(patterns),
    ...variant.screens,
  };
}

/** One run of the four approved iOS journeys over the fake Simulator that shows the variant's screens. */
async function execute(options: RuleScreenOptions, scenarios: readonly Scenario[]): Promise<Run> {
  const sim = new FakeSim(ruleScreenGraph(options));
  const evidence = mkdtempSync(path.join(os.tmpdir(), "meyar-ios-rules-"));
  folders.push(evidence);
  const report = await runChecks({
    platform: "ios",
    storeUrl: "",
    ios: {
      app: APP,
      backend: BACKEND,
      signedIn: false,
      urlSchemes: URL_SCHEMES,
      platform: "darwin",
      helperProject: "/unused/MeyarHelper.xcodeproj",
      helperVersion: "0.1.0",
      connect: () => sim,
    },
    pack,
    map,
    scenarios,
    profile,
    contact,
    version: "test",
    evidenceDir: evidence,
  });
  return { sim, report, evidence };
}

const journeyFolder = mkdtempSync(path.join(os.tmpdir(), "meyar-ios-journeys-"));
folders.push(journeyFolder);
const journeys = approvedJourneys(journeyFolder);

const runs = new Map<string, Promise<Run>>();

/** Each variant runs once; the tests that read its report share the run. */
function runVariant(name: string): Promise<Run> {
  const cached = runs.get(name);
  if (cached !== undefined) return cached;
  const variant = VARIANTS[name];
  if (variant === undefined) throw new Error(`there is no variant ${name}`);
  const started = execute(screensOf(variant), journeys);
  runs.set(name, started);
  return started;
}

function resultOf(report: RunReport, ruleId: string): RuleResult {
  const found = report.results.find((result) => result.ruleId === ruleId);
  if (found === undefined) throw new Error(`the report has no result for ${ruleId}`);
  return found;
}

/** The statuses of the eleven iOS rules, with the given deviations, and the four rules that are not on iOS. */
function expectStatuses(report: RunReport, deviations: ReadonlyMap<string, Status>): void {
  for (const rule of IOS_RULES) {
    expect(resultOf(report, rule).status, rule).toBe(deviations.get(rule) ?? "pass");
  }
  for (const rule of NOT_IOS) {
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

/**
 * No refused call, no system alert in front, and only digits and plus typed. A refused call would mean the run pressed
 * something it had not checked; a typed value outside digits and plus is the guard's own rule.
 */
function expectSafe(sim: FakeSim): void {
  expect(sim.calls.filter((call) => call.outcome === "refused")).toEqual([]);
  expect(sim.calls.some((call) => call.reason?.startsWith("system_modal") === true)).toBe(false);
  for (const call of sim.calls.filter((item) => item.operation === "typeDigits")) {
    expect(String(call.args[0])).toMatch(/^[0-9+]+$/u);
  }
  expect(sim.calls.at(-1)?.operation).toBe("helperStop");
}

describe("the eleven iOS rules on the clean screens", () => {
  it("passes each rule, with a measured value and a photo of the element it read", async () => {
    const { report, evidence } = await runVariant("clean");
    expect(report.timedOut).toBe(false);
    expect(report.platform).toBe("ios");
    expectStatuses(report, new Map());

    for (const rule of IOS_RULES) {
      const element = resultOf(report, rule).measured?.element;
      expect(element, rule).toBeDefined();
      const photo = report.evidence.find((record) => record.element === element);
      expect(photo, rule).toBeDefined();
      if (photo === undefined) continue;
      const file = path.isAbsolute(photo.file) ? photo.file : path.join(evidence, photo.file);
      expect(PNG.sync.read(readFileSync(file)).width, rule).toBeGreaterThan(0);
    }
  }, 60_000);

  it("is safe: no refused call, and only digits and plus typed", async () => {
    const { sim } = await runVariant("clean");
    expectSafe(sim);
  }, 60_000);
});

describe("each planted bug spoils its rule and nothing else", () => {
  it.each(DEVIATIONS)(
    "%s makes %s end %s",
    async (variant, rule, status) => {
      const { report } = await runVariant(variant);
      expect(resultOf(report, rule).status).toBe(status);
    },
    60_000,
  );

  it.each(Object.keys(VARIANTS).filter((name) => name !== "clean"))(
    "%s leaves every other rule as the clean run has it, and is safe",
    async (variant) => {
      const { sim, report } = await runVariant(variant);
      expectStatuses(report, deviationsOf(variant));
      expectSafe(sim);
    },
    60_000,
  );
});
