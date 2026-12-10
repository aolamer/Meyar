import { createHash } from "node:crypto";
import {
  cpSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import type { MeyarMap } from "../src/map/schema.js";
import { loadPack } from "../src/pack/load.js";
import { normalizeProfile, type Platform } from "../src/profile.js";
import { type EvaluationContext, evaluateRule } from "../src/run/evaluate.js";

/**
 * The iOS pack: which rules and journey templates list `ios`, the applicability of a rule on an iOS run, and the claim
 * that the pack is changed in YAML only (SC-005). Reads the real `packs/sa-commerce` and copies of it.
 */

const REAL_PACK = path.resolve(import.meta.dirname, "../../../packs/sa-commerce");
const SRC = path.resolve(import.meta.dirname, "../src");

/** The eleven rules the iOS release enables: the same eleven as Android (contracts/rules-and-templates.md section 2). */
const IOS_RULES = [
  "checkout.vat",
  "checkout.vat-shown",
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
/** The four rules with no ios in `platforms:`: cut-off text, sideways scrolling, a served page, a search journey. */
const NOT_IOS_RULES = ["arabic.clipped", "arabic.overflow", "trust.returns", "search.spelling"];
/** The four journey templates the iOS release enables; the other two stay web and Android only. */
const IOS_TEMPLATES = [
  "arabic-pages",
  "checkout-contact-forms",
  "product-to-checkout",
  "sort-by-price",
];

/** Folders made for this file; removed after the last test. */
const folders: string[] = [];

afterAll(() => {
  for (const folder of folders) rmSync(folder, { recursive: true, force: true });
});

/** A copy of the sa-commerce pack in a folder of its own. */
function copyPack(): string {
  const folder = mkdtempSync(path.join(os.tmpdir(), "meyar-pack-ios-"));
  folders.push(folder);
  cpSync(REAL_PACK, folder, { recursive: true });
  return folder;
}

/** The profile of a demo store: the one `meyar.config.yaml` of the iOS demo describes, on the given platform. */
function profileOn(platform: Platform) {
  return normalizeProfile({
    countries: ["SA"],
    stage: "pre_launch",
    flags: ["vat_registered"],
    languages: ["ar"],
    paymentMethods: ["mada"],
    platform,
  });
}

function contextOn(platform: Platform): EvaluationContext {
  return {
    map: { elements: {} } as unknown as MeyarMap,
    constants: loadPack(REAL_PACK).constants,
    profile: profileOn(platform),
    observations: new Map(),
    blocking: null,
  };
}

/** Sha256 of every file under a folder, with its path: a change to any file of the folder changes the digest. */
function digestOf(folder: string): string {
  const hash = createHash("sha256");
  for (const name of readdirSync(folder, { recursive: true }).map(String).sort()) {
    const file = path.join(folder, name);
    if (!statSync(file).isFile()) continue;
    hash.update(`${name}\n`);
    hash.update(readFileSync(file));
  }
  return hash.digest("hex");
}

describe("the pack enables the iOS rules and journeys, YAML only", () => {
  const pack = loadPack(REAL_PACK);

  it("exactly the eleven rules include ios, and every other rule is web and Android", () => {
    const iosRules = pack.rules
      .filter((rule) => rule.appliesTo.platforms.includes("ios"))
      .map((rule) => rule.id);
    expect(iosRules.sort()).toEqual([...IOS_RULES].sort());
    for (const rule of pack.rules.filter((entry) => !IOS_RULES.includes(entry.id))) {
      expect(rule.appliesTo.platforms, rule.id).not.toContain("ios");
    }
  });

  it("exactly the four journey templates include ios, and the other two do not", () => {
    const iosTemplates = pack.templates
      .filter((template) => template.appliesTo.platforms.includes("ios"))
      .map((template) => template.id);
    expect(iosTemplates.sort()).toEqual([...IOS_TEMPLATES].sort());
    for (const template of pack.templates.filter((entry) => !IOS_TEMPLATES.includes(entry.id))) {
      expect(template.appliesTo.platforms, template.id).not.toContain("ios");
    }
  });

  it("each of the four rules that are not on iOS is not applicable on an iOS run, for not_on_platform", () => {
    for (const id of NOT_IOS_RULES) {
      const rule = pack.rules.find((entry) => entry.id === id);
      expect(rule, id).toBeDefined();
      const result = evaluateRule(rule as NonNullable<typeof rule>, contextOn("ios"));
      expect(result.status, id).toBe("not_applicable");
      expect(result.reason, id).toBe("not_on_platform");
    }
  });

  it("each of the eleven rules applies on an iOS run, so its reason is never not_on_platform", () => {
    for (const id of IOS_RULES) {
      const rule = pack.rules.find((entry) => entry.id === id);
      expect(rule, id).toBeDefined();
      const result = evaluateRule(rule as NonNullable<typeof rule>, contextOn("ios"));
      expect(result.reason, id).not.toBe("not_on_platform");
    }
  });
});

/**
 * FR-024: a rule limited to a country, a stage, a flag, a language or a payment method is applicable or not on an iOS run
 * exactly as on the web and Android, decided by the profile alone. Each kind has a rule the profile meets and a rule it
 * misses; the same rule file is read on each platform and the result must be the same on all three.
 */
const KINDS: ReadonlyArray<readonly [kind: string, met: string, missed: string]> = [
  ["a country", "countries: [SA]", "countries: [AE]"],
  ["a stage", "stages: [pre_launch]", "stages: [live]"],
  ["a flag", "flags: [vat_registered]", "flags: [no_such_flag]"],
  ["a language", "languages: [ar]", "languages: [en]"],
  ["a payment method", "payment_methods: [mada]", "payment_methods: [apple-pay]"],
];

/** A rule file limited by one condition, listed on all three platforms. */
function ruleText(id: string, condition: string): string {
  return [
    `id: ${id}`,
    "title:",
    "  ar: قاعدة لاختبار الشروط",
    "  en: A rule for testing the conditions",
    "needs:",
    "  - checkout.total",
    "measure: checkout.total",
    "expect:",
    "  equals: 83",
    "  within: 0.05",
    "severity: advice",
    "applies_to:",
    `  ${condition}`,
    "  platforms: [web, android, ios]",
    "",
  ].join("\n");
}

describe("a rule limited by a country, stage, flag, language or payment method is decided by the profile alone (FR-024)", () => {
  const folder = copyPack();
  KINDS.forEach(([, met, missed], index) => {
    writeFileSync(
      path.join(folder, "rules", `test.fr24-${index}-met.yaml`),
      ruleText(`test.fr24-${index}-met`, met),
    );
    writeFileSync(
      path.join(folder, "rules", `test.fr24-${index}-missed.yaml`),
      ruleText(`test.fr24-${index}-missed`, missed),
    );
  });
  const pack = loadPack(folder);

  const platforms: Platform[] = ["web", "android", "ios"];

  for (const [index, [kind]] of KINDS.entries()) {
    it(`${kind}: the profile misses it, so it is not applicable on every platform, for not_in_profile`, () => {
      const rule = pack.rules.find((entry) => entry.id === `test.fr24-${index}-missed`);
      expect(rule).toBeDefined();
      for (const platform of platforms) {
        const result = evaluateRule(rule as NonNullable<typeof rule>, contextOn(platform));
        expect(result, platform).toMatchObject({
          status: "not_applicable",
          reason: "not_in_profile",
        });
      }
    });

    it(`${kind}: the profile meets it, so it applies on every platform with the same result`, () => {
      const rule = pack.rules.find((entry) => entry.id === `test.fr24-${index}-met`);
      expect(rule).toBeDefined();
      const results = platforms.map((platform) =>
        evaluateRule(rule as NonNullable<typeof rule>, contextOn(platform)),
      );
      for (const [position, result] of results.entries()) {
        expect(result.reason, platforms[position]).not.toBe("not_in_profile");
        expect(result.reason, platforms[position]).not.toBe("not_on_platform");
      }
      // The three answers differ only in the platform they name: the decision is the same on each.
      const decided = results.map((result) => [result.status, result.reason]);
      expect(decided[1]).toEqual(decided[0]);
      expect(decided[2]).toEqual(decided[0]);
    });
  }
});

describe("SC-005: adding ios to one rule file changes that file and nothing under packages/checks/src", () => {
  it("makes arabic.overflow run on iOS by editing its YAML only, and the source folder keeps its digest", () => {
    const before = digestOf(SRC);
    const folder = copyPack();
    const file = path.join(folder, "rules", "arabic.overflow.yaml");
    const original = readFileSync(file, "utf8");
    const edited = original.replace(
      "  languages: [ar]\n",
      "  languages: [ar]\n  platforms: [web, ios]\n",
    );
    expect(edited).not.toBe(original);
    writeFileSync(file, edited);

    const pack = loadPack(folder);
    const rule = pack.rules.find((entry) => entry.id === "arabic.overflow");
    expect(rule).toBeDefined();
    const result = evaluateRule(rule as NonNullable<typeof rule>, contextOn("ios"));
    expect(result.reason).not.toBe("not_on_platform");
    expect(result.status).not.toBe("not_applicable");

    // Only that one YAML file differs from the pack it was copied from.
    const names = readdirSync(REAL_PACK, { recursive: true })
      .map(String)
      .filter((name) => statSync(path.join(REAL_PACK, name)).isFile());
    for (const name of names) {
      if (name === path.join("rules", "arabic.overflow.yaml")) continue;
      expect(readFileSync(path.join(folder, name), "utf8"), name).toBe(
        readFileSync(path.join(REAL_PACK, name), "utf8"),
      );
    }
    expect(digestOf(SRC)).toBe(before);
  });
});
