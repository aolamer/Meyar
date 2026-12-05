import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { loadRulePack } from "../src/rules/load.js";
import { ruleParams } from "../src/rules/schema.js";

const engineDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const saPackDir = path.join(engineDir, "packs", "sa");

describe("the bundled Saudi pack", () => {
  it("declares the Saudi pack header", () => {
    const pack = loadRulePack(saPackDir);
    expect(pack.id).toBe("sa");
    expect(pack.country).toBe("SA");
    expect(pack.version).toBe("0.1.0");
    expect(pack.currency).toBe("SAR");
    expect(pack.vatRate).toBe(0.15);
  });

  it("holds the legal VAT rule with its ZATCA source in Arabic and English", () => {
    const pack = loadRulePack(saPackDir);
    const vat = pack.rules.find((rule) => rule.id === "checkout.vat");
    if (vat === undefined) throw new Error("checkout.vat is missing from the Saudi pack");
    expect(vat.group).toBe("checkout");
    expect(vat.kind).toBe("vat");
    expect(vat.severity).toBe("blocker");
    expect(vat.legal).toBe(true);
    expect(vat.source).toBe(
      "https://zatca.gov.sa/en/HelpCenter/guidelines/Documents/Guideline-For-Retail-Sector-under-VAT-Provisions.pdf",
    );
    expect(vat.title.ar.length).toBeGreaterThan(0);
    expect(vat.title.en.length).toBeGreaterThan(0);
    expect(vat.fix.ar.length).toBeGreaterThan(0);
    expect(vat.fix.en.length).toBeGreaterThan(0);
    expect(ruleParams(vat, "vat")).toEqual({ rate: 0.15, tolerance: 0.05 });
  });
});
