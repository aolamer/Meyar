import { describe, expect, it } from "vitest";
import { createCheckRegistry } from "../src/checks/registry.js";
import type { MissionObservation, ObservedElement } from "../src/checks/types.js";
import { vatCheck } from "../src/checks/vat.js";
import type { CheckResult } from "../src/report/model.js";
import { type RulePack, RuleSchema } from "../src/rules/schema.js";
import { parseScanOptions } from "../src/scan/options.js";

let refCounter = 0;

function line(role: string, text: string): ObservedElement {
  refCounter += 1;
  return { ref: `e${refCounter}`, role, text };
}

interface Setup {
  vatRegistered?: boolean;
  rate?: number;
  tolerance?: number;
  screenshots?: string[];
}

function judge(elements: ObservedElement[], setup: Setup = {}): CheckResult {
  const rule = RuleSchema.parse({
    id: "checkout.vat",
    group: "checkout",
    kind: "vat",
    severity: "blocker",
    legal: true,
    source: "https://zatca.gov.sa/",
    title: { ar: "ضريبة القيمة المضافة", en: "VAT" },
    fix: { ar: "أصلحها.", en: "Fix it." },
    params: { rate: setup.rate, tolerance: setup.tolerance },
  });
  const pack: RulePack = {
    id: "sa",
    country: "SA",
    version: "0.1.0",
    currency: "SAR",
    vatRate: 0.15,
    rules: [rule],
  };
  const options = parseScanOptions({
    storeUrl: "http://127.0.0.1:8080",
    productName: "test",
    vatRegistered: setup.vatRegistered ?? false,
  });
  const observation: MissionObservation = {
    mission: "checkout",
    outcome: { state: "done" },
    elements,
    pageUrl: "http://127.0.0.1:8080/checkout",
    screenshots: setup.screenshots ?? [],
  };
  const results = createCheckRegistry([vatCheck]).runAll({
    pack,
    options,
    observations: new Map([["checkout", observation]]),
  });
  const result = results[0];
  if (result === undefined) throw new Error("The VAT check gave no result");
  return result;
}

const INCLUSIVE_PRICE = (price: string) => line("line_item", `قميص أزرق ${price} ر.س`);
const TOTAL = (amount: string) => line("total", `الإجمالي ${amount} ر.س`);
const VAT = (amount: string) => line("vat", `ضريبة القيمة المضافة (15%) ${amount} ر.س`);

function expectNotTested(result: CheckResult): void {
  expect(result.status).toBe("could_not_test");
  expect(result.reason).toBe("not_observable");
  expect(result.decidedBy).toBeUndefined();
  expect(result.evidence).toEqual([]);
}

describe("the VAT check, one case per row of research.md R10", () => {
  it("passes when the VAT is 15/115 of the total and the total equals the prices", () => {
    const result = judge([INCLUSIVE_PRICE("115.00"), TOTAL("115.00"), VAT("15.00")]);
    expect(result.status).toBe("pass");
    expect(result.decidedBy).toBe("code");
    expect(result.facts).toMatchObject({ currency: "SAR", shown: { total: "115.00" } });
    expect(result.evidence.some((evidence) => evidence.value === "15.00 SAR")).toBe(true);
  });

  it("fails when the amount charged is the shown prices plus VAT on top", () => {
    const result = judge([INCLUSIVE_PRICE("100.00"), TOTAL("115.00"), VAT("15.00")]);
    expect(result.status).toBe("fail");
    expect(result.decidedBy).toBe("code");
    expect(result.facts).toMatchObject({
      shown: { items: "100.00", total: "115.00", vat: "15.00" },
      expected: { totalWithVatOnTop: "115.00", vatOnTop: "15.00" },
    });
    expect(result.summary.en).toContain("plus VAT on top");
  });

  it("fails when the VAT line matches neither calculation", () => {
    const result = judge([INCLUSIVE_PRICE("115.00"), TOTAL("115.00"), VAT("10.00")]);
    expect(result.status).toBe("fail");
    expect(result.decidedBy).toBe("code");
    expect(result.facts).toMatchObject({
      shown: { vat: "10.00", total: "115.00" },
      expected: { vatIncluded: "15.00", vatOnTop: "17.25" },
    });
    expect(result.fix).toEqual({ ar: "أصلحها.", en: "Fix it." });
  });

  it("could not test with no VAT line and no VAT number, and does not fail", () => {
    const result = judge([INCLUSIVE_PRICE("115.00"), TOTAL("115.00")]);
    expectNotTested(result);
  });

  it("fails a store declared VAT-registered that shows no VAT line", () => {
    const result = judge([INCLUSIVE_PRICE("115.00"), TOTAL("115.00")], { vatRegistered: true });
    expect(result.status).toBe("fail");
    expect(result.decidedBy).toBe("code");
    expect(result.evidence.length).toBeGreaterThan(0);
  });

  it("fails a store that shows a VAT number and no VAT line", () => {
    const result = judge([
      line("line_item", "قميص أزرق 115.00 ر.س الرقم الضريبي 300123456789003"),
      TOTAL("115.00"),
    ]);
    expect(result.status).toBe("fail");
    expect(result.decidedBy).toBe("code");
  });

  it("could not test with two VAT lines, which is mixed rates", () => {
    const result = judge([
      INCLUSIVE_PRICE("115.00"),
      TOTAL("115.00"),
      VAT("15.00"),
      line("vat", "VAT (5%) 5.00 SAR"),
    ]);
    expectNotTested(result);
  });

  it("could not test with a zero VAT line", () => {
    expectNotTested(judge([INCLUSIVE_PRICE("115.00"), TOTAL("115.00"), VAT("0.00")]));
  });

  it("could not test with a zero rate in the rule", () => {
    expectNotTested(judge([INCLUSIVE_PRICE("115.00"), TOTAL("115.00"), VAT("15.00")], { rate: 0 }));
  });

  it("could not test when the VAT line shows another rate", () => {
    expectNotTested(
      judge([INCLUSIVE_PRICE("105.00"), TOTAL("105.00"), line("vat", "VAT (5%) 5.00 SAR")]),
    );
  });

  it("could not test with no total, and with a second total", () => {
    expectNotTested(judge([INCLUSIVE_PRICE("115.00"), VAT("15.00")]));
    expectNotTested(
      judge([INCLUSIVE_PRICE("115.00"), TOTAL("115.00"), TOTAL("115.00"), VAT("15.00")]),
    );
  });

  it("could not test with no product price to judge against", () => {
    expectNotTested(judge([TOTAL("115.00"), VAT("15.00")]));
  });

  it("could not test when a label does not agree with its role", () => {
    expectNotTested(
      judge([
        INCLUSIVE_PRICE("115.00"),
        line("total", "ضريبة القيمة المضافة 15.00 ر.س"),
        VAT("15.00"),
      ]),
    );
    expectNotTested(
      judge([
        INCLUSIVE_PRICE("115.00"),
        TOTAL("115.00"),
        line("vat", "السعر شامل ضريبة القيمة المضافة 15.00 ر.س"),
      ]),
    );
  });

  it("could not test when an amount cannot be read, and does not fail", () => {
    const unreadable = line("vat", "ضريبة القيمة المضافة (15%)");
    expectNotTested(judge([INCLUSIVE_PRICE("115.00"), TOTAL("115.00"), unreadable]));
  });

  it("could not test when the total does not add up, even if the VAT matches it", () => {
    const result = judge([
      INCLUSIVE_PRICE("100.00"),
      line("shipping", "الشحن 15.00 ر.س"),
      TOTAL("120.00"),
      VAT("15.65"),
    ]);
    expectNotTested(result);
  });
});

describe("the VAT check, prices, tolerance and reading", () => {
  it("passes with shipping, fees and discounts that make the total", () => {
    const result = judge([
      INCLUSIVE_PRICE("200.00"),
      line("shipping", "الشحن 30.00 ر.س"),
      line("fee", "رسوم الخدمة 10.00 ر.س"),
      line("discount", "خصم -10.00 ر.س"),
      TOTAL("230.00"),
      VAT("30.00"),
    ]);
    expect(result.status).toBe("pass");
    expect(result.facts).toMatchObject({ shown: { discounts: "10.00", fees: "10.00" } });
  });

  it("accepts a difference of up to 0.05 SAR and no more", () => {
    const atLimit = judge([INCLUSIVE_PRICE("115.00"), TOTAL("115.00"), VAT("15.05")]);
    expect(atLimit.status).toBe("pass");
    const beyond = judge([INCLUSIVE_PRICE("115.00"), TOTAL("115.00"), VAT("15.06")]);
    expect(beyond.status).toBe("fail");
  });

  it("uses the tolerance and rate from the rule parameters", () => {
    const result = judge(
      [
        line("line_item", "قميص 105.00 ر.س"),
        line("total", "الإجمالي 105.00 ر.س"),
        line("vat", "VAT (5%) 5.00 SAR"),
      ],
      { rate: 0.05 },
    );
    expect(result.status).toBe("pass");
  });

  it("reads Arabic-Indic digits and separators", () => {
    const result = judge([
      line("line_item", "قميص ١١٥٫٠٠ ر.س"),
      line("total", "الإجمالي ١١٥٫٠٠ ر.س"),
      line("vat", "ضريبة القيمة المضافة ١٥٫٠٠ ر.س"),
    ]);
    expect(result.status).toBe("pass");
  });

  it("ignores elements whose role is not an amount role", () => {
    const result = judge([
      INCLUSIVE_PRICE("115.00"),
      TOTAL("115.00"),
      VAT("15.00"),
      line("textbox", "رسوم 999.00 ر.س"),
    ]);
    expect(result.status).toBe("pass");
  });

  it("keeps the observation's screenshot as evidence", () => {
    const result = judge([INCLUSIVE_PRICE("115.00"), TOTAL("115.00"), VAT("15.00")], {
      screenshots: ["evidence/checkout.jpg"],
    });
    expect(result.evidence).toContainEqual(
      expect.objectContaining({ type: "screenshot", file: "evidence/checkout.jpg" }),
    );
  });
});

describe("the VAT check, reading labels", () => {
  it("knows a total written without the article", () => {
    const total = line("total", "إجمالي الطلب 115.00 ر.س");
    expect(judge([INCLUSIVE_PRICE("115.00"), total, VAT("15.00")]).status).toBe("pass");
  });

  it("believes a VAT line that says the tax is included", () => {
    for (const text of [
      "ضريبة القيمة المضافة (15%) شاملة 15.00 ر.س",
      "إجمالي ضريبة القيمة المضافة 15.00 ر.س",
      "VAT (15%) included 15.00 SAR",
    ]) {
      const vat = line("vat", text);
      expect(judge([INCLUSIVE_PRICE("115.00"), TOTAL("115.00"), vat]).status, text).toBe("pass");
    }
  });

  it("never fails a store because a total was pointed at as the VAT line", () => {
    for (const text of [
      "الإجمالي شامل الضريبة 115.00 ر.س",
      "المبلغ متضمن ضريبة القيمة المضافة 115.00 ر.س",
      "الإجمالي يشمل الضريبة 115.00 ر.س",
      "الإجمالي بعد الضريبة 115.00 ر.س",
      "Total incl. VAT 115.00 SAR",
      "Total with tax 115.00 SAR",
      "Subtotal before VAT 100.00 SAR",
      "المجموع قبل الضريبة 100.00 ر.س",
    ]) {
      expectNotTested(judge([INCLUSIVE_PRICE("115.00"), TOTAL("115.00"), line("vat", text)]));
    }
  });
});
