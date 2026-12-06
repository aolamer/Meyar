import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { loadRulePack, RulePackError } from "../src/rules/load.js";

let packDir: string;

const PACK_YAML = [
  "id: test",
  "country: SA",
  "version: 1.2.3",
  "currency: SAR",
  "vatRate: 0.15",
  "",
].join("\n");

function writePack(files: Record<string, string>): string {
  fs.mkdirSync(path.join(packDir, "rules"), { recursive: true });
  fs.writeFileSync(path.join(packDir, "pack.yaml"), PACK_YAML);
  for (const [name, content] of Object.entries(files)) {
    fs.writeFileSync(path.join(packDir, "rules", name), content);
  }
  return packDir;
}

beforeEach(() => {
  packDir = fs.mkdtempSync(path.join(os.tmpdir(), "sell-ready-pack-"));
});

afterEach(() => {
  fs.rmSync(packDir, { recursive: true, force: true });
});

describe("loadRulePack", () => {
  it("loads a valid pack and applies defaults", () => {
    writePack({
      "checkout.yaml": [
        "- id: checkout.vat",
        "  group: checkout",
        "  kind: vat",
        "  severity: blocker",
        "  title: { ar: الضريبة, en: VAT }",
        "  fix: { ar: أصلحها., en: Fix it. }",
        "  params: { rate: 0.15 }",
        "",
      ].join("\n"),
    });
    const pack = loadRulePack(packDir);
    expect(pack.id).toBe("test");
    expect(pack.country).toBe("SA");
    expect(pack.version).toBe("1.2.3");
    expect(pack.currency).toBe("SAR");
    expect(pack.vatRate).toBe(0.15);
    expect(pack.rules).toHaveLength(1);
    const rule = pack.rules[0];
    expect(rule?.enabled).toBe(true);
    expect(rule?.legal).toBe(false);
    expect(rule?.params).toEqual({ rate: 0.15, tolerance: 0.05 });
  });

  it("reports an unknown kind with file, rule and line", () => {
    writePack({
      "checkout.yaml": [
        "- id: checkout.vat",
        "  group: checkout",
        "  kind: vat",
        "  severity: blocker",
        "  title: { ar: الضريبة, en: VAT }",
        "  fix: { ar: أصلحها., en: Fix it. }",
        "",
        "- id: checkout.magic",
        "  group: checkout",
        "  kind: magic",
        "  severity: blocker",
        "  title: { ar: سحر, en: Magic }",
        "  fix: { ar: أصلحها., en: Fix it. }",
        "",
      ].join("\n"),
    });
    try {
      loadRulePack(packDir);
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(RulePackError);
      const packError = error as RulePackError;
      expect(packError.message).toContain("checkout.yaml");
      expect(packError.file.endsWith(path.join("rules", "checkout.yaml"))).toBe(true);
      expect(packError.ruleId).toBe("checkout.magic");
      expect(packError.line).toBe(10);
    }
  });

  it("reports an unknown param", () => {
    writePack({
      "checkout.yaml": [
        "- id: checkout.vat",
        "  group: checkout",
        "  kind: vat",
        "  severity: blocker",
        "  title: { ar: الضريبة, en: VAT }",
        "  fix: { ar: أصلحها., en: Fix it. }",
        "  params: { rate: 0.15, mystery: 1 }",
        "",
      ].join("\n"),
    });
    try {
      loadRulePack(packDir);
      expect.unreachable();
    } catch (error) {
      const packError = error as RulePackError;
      expect(packError.message).toContain("mystery");
      expect(packError.ruleId).toBe("checkout.vat");
      expect(packError.line).toBe(7);
    }
  });

  it("reports a missing param", () => {
    writePack({
      "checkout.yaml": [
        "- id: checkout.vat",
        "  group: checkout",
        "  kind: vat",
        "  severity: blocker",
        "  title: { ar: الضريبة, en: VAT }",
        "  fix: { ar: أصلحها., en: Fix it. }",
        "",
      ].join("\n"),
      "payments.yaml": [
        "- id: payments.mada",
        "  group: payments",
        "  kind: payment-method",
        "  severity: blocker",
        "  title: { ar: مدى, en: mada }",
        "  fix: { ar: فعّل مدى., en: Enable mada. }",
        "  params: { require: advertised }",
        "",
      ].join("\n"),
    });
    try {
      loadRulePack(packDir);
      expect.unreachable();
    } catch (error) {
      const packError = error as RulePackError;
      expect(packError.message).toMatch(/names/);
      expect(packError.ruleId).toBe("payments.mada");
      expect(packError.file.endsWith("payments.yaml")).toBe(true);
    }
  });

  it("reports a duplicate id, naming the second file", () => {
    writePack({
      "a.yaml": [
        "- id: checkout.vat",
        "  group: checkout",
        "  kind: vat",
        "  severity: blocker",
        "  title: { ar: الضريبة, en: VAT }",
        "  fix: { ar: أصلحها., en: Fix it. }",
        "",
      ].join("\n"),
      "b.yaml": [
        "- id: checkout.vat",
        "  group: checkout",
        "  kind: vat",
        "  severity: blocker",
        "  title: { ar: الضريبة, en: VAT }",
        "  fix: { ar: أصلحها., en: Fix it. }",
        "",
      ].join("\n"),
    });
    try {
      loadRulePack(packDir);
      expect.unreachable();
    } catch (error) {
      const packError = error as RulePackError;
      expect(packError.ruleId).toBe("checkout.vat");
      expect(packError.file.endsWith("b.yaml")).toBe(true);
      expect(packError.line).toBe(1);
    }
  });

  it("reports a missing language in title or fix", () => {
    writePack({
      "checkout.yaml": [
        "- id: checkout.vat",
        "  group: checkout",
        "  kind: vat",
        "  severity: blocker",
        "  title: { ar: الضريبة }",
        "  fix: { ar: أصلحها., en: Fix it. }",
        "",
      ].join("\n"),
    });
    try {
      loadRulePack(packDir);
      expect.unreachable();
    } catch (error) {
      const packError = error as RulePackError;
      expect(packError.message).toMatch(/title/);
      expect(packError.ruleId).toBe("checkout.vat");
      expect(packError.line).toBe(5);
    }
  });

  it("reports a legal rule without a source", () => {
    writePack({
      "checkout.yaml": [
        "- id: checkout.vat",
        "  group: checkout",
        "  kind: vat",
        "  severity: blocker",
        "  legal: true",
        "  title: { ar: الضريبة, en: VAT }",
        "  fix: { ar: أصلحها., en: Fix it. }",
        "",
      ].join("\n"),
    });
    try {
      loadRulePack(packDir);
      expect.unreachable();
    } catch (error) {
      const packError = error as RulePackError;
      expect(packError.message).toMatch(/source/);
      expect(packError.ruleId).toBe("checkout.vat");
      expect(packError.line).toBe(5);
    }
  });

  it("reports a kind outside its group and a mismatched id", () => {
    writePack({
      "trust.yaml": [
        "- id: trust.vat",
        "  group: trust",
        "  kind: vat",
        "  severity: blocker",
        "  title: { ar: الضريبة, en: VAT }",
        "  fix: { ar: أصلحها., en: Fix it. }",
        "",
        "- id: checkout.other",
        "  group: trust",
        "  kind: policy-page",
        "  severity: advice",
        "  title: { ar: سياسة, en: Policy }",
        "  fix: { ar: أضفها., en: Add it. }",
        "  params: { linkWords: [سياسة], textPatterns: [استرجاع] }",
        "",
      ].join("\n"),
    });
    try {
      loadRulePack(packDir);
      expect.unreachable();
    } catch (error) {
      const packError = error as RulePackError;
      expect(packError.ruleId).toBe("trust.vat");
      expect(packError.message).toMatch(/checkout/);
    }
  });

  it("reports an invalid pack.yaml", () => {
    fs.mkdirSync(packDir, { recursive: true });
    fs.writeFileSync(
      path.join(packDir, "pack.yaml"),
      "id: test\ncountry: SAUDI ARABIA\nversion: 1.2.3\ncurrency: SAR\nvatRate: 0.15\n",
    );
    try {
      loadRulePack(packDir);
      expect.unreachable();
    } catch (error) {
      const packError = error as RulePackError;
      expect(packError.file.endsWith("pack.yaml")).toBe(true);
      expect(packError.ruleId).toBeNull();
      expect(packError.line).toBe(2);
    }
  });

  it("reports broken YAML with its line", () => {
    writePack({
      "checkout.yaml": ["- id: checkout.vat", "  group: checkout", "    kind: vat", ""].join("\n"),
    });
    try {
      loadRulePack(packDir);
      expect.unreachable();
    } catch (error) {
      const packError = error as RulePackError;
      expect(packError.line).toBe(2);
    }
  });

  it("reports a missing pack.yaml", () => {
    try {
      loadRulePack(packDir);
      expect.unreachable();
    } catch (error) {
      const packError = error as RulePackError;
      expect(packError.file.endsWith("pack.yaml")).toBe(true);
      expect(packError.line).toBe(0);
    }
  });

  it("refuses a pack with nothing to check", () => {
    fs.mkdirSync(packDir, { recursive: true });
    fs.writeFileSync(path.join(packDir, "pack.yaml"), PACK_YAML);
    expect(() => loadRulePack(packDir)).toThrow(RulePackError);
    expect(() => loadRulePack(packDir)).toThrow(/no enabled rule/);
    writePack({
      "checkout.yaml": [
        "- id: checkout.vat",
        "  group: checkout",
        "  kind: vat",
        "  severity: blocker",
        "  enabled: false",
        "  title: { ar: الضريبة, en: VAT }",
        "  fix: { ar: أصلحها., en: Fix it. }",
        "",
      ].join("\n"),
    });
    expect(() => loadRulePack(packDir)).toThrow(/no enabled rule/);
  });

  it("resolves YAML anchors and reports an unknown alias as a pack error", () => {
    const rule = (id: string, title: string) => [
      `- id: ${id}`,
      "  group: checkout",
      "  kind: vat",
      "  severity: blocker",
      `  title: ${title}`,
      "  fix: { ar: أصلحها., en: Fix it. }",
    ];
    writePack({
      "checkout.yaml": [
        ...rule("checkout.vat", "&title { ar: الضريبة, en: VAT }"),
        ...rule("checkout.vat-again", "*title"),
        "",
      ].join("\n"),
    });
    expect(loadRulePack(packDir).rules[1]?.title.en).toBe("VAT");
    writePack({ "checkout.yaml": [...rule("checkout.vat", "*missing"), ""].join("\n") });
    expect(() => loadRulePack(packDir)).toThrow(RulePackError);
  });
});
