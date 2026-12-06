import { describe, expect, it } from "vitest";
import { formatAmount, parseAmount, percentHundredths } from "../src/checks/amounts.js";

describe("parseAmount: riyal markers", () => {
  it.each([
    ["115.00 SAR", 11500],
    ["115.00 sar", 11500],
    ["115 SR", 11500],
    ["SAR 115.5", 11550],
    ["115.50 ر.س", 11550],
    ["115.50ر.س", 11550],
    ["115.50 ريال", 11550],
    ["115.50 ﷼", 11550],
    ["115.50 ⃁", 11550],
    ["115.50 \uE900", 11550],
  ])("reads %s as %i halalas", (text, halalas) => {
    expect(parseAmount(text)).toEqual({ halalas, marked: true });
  });

  it("does not take SRI for SR", () => {
    expect(parseAmount("115 SRI")).toEqual({ halalas: 11500, marked: false });
  });
});

describe("parseAmount: digits and separators", () => {
  it.each([
    ["١١٥٫٥٠ ر.س", 11550],
    ["١٬٢٣٤٫٥٠ ريال", 123450],
    ["۱۱۵٫۰۰ ﷼", 11500],
    ["1,234.50 SAR", 123450],
    ["1.234,50 SAR", 123450],
    ["1,234 SAR", 123400],
    ["115,50 SAR", 11550],
    ["0.5 ريال", 50],
    ["0,05 SAR", 5],
    ["1,234,567.89 SAR", 123456789],
    ["1.234 SAR", 123400],
    ["12.345 SAR", 1234500],
    ["١٬٢٣٤ ريال", 123400],
  ])("reads %s as %i halalas", (text, halalas) => {
    expect(parseAmount(text)).toEqual({ halalas, marked: true });
  });

  it("reads a non-breaking space as a thousands separator", () => {
    expect(parseAmount("1\u00A0234.50 SAR")).toEqual({ halalas: 123450, marked: true });
    expect(parseAmount("1\u202F234 SAR")).toEqual({ halalas: 123400, marked: true });
  });

  it("ignores direction marks and non-breaking spaces around the amount", () => {
    expect(parseAmount("\u200F115.00\u00A0ر.س\u200E")).toEqual({ halalas: 11500, marked: true });
    expect(parseAmount("\u202B115.00 SAR\u202C")).toEqual({ halalas: 11500, marked: true });
  });

  it("reads a minus sign, and not a hyphen inside a word", () => {
    expect(parseAmount("-10.00 SAR")).toEqual({ halalas: -1000, marked: true });
    expect(parseAmount("−10.00 ر.س")).toEqual({ halalas: -1000, marked: true });
    expect(parseAmount("SKU-123: 115.00 SAR")).toEqual({ halalas: 11500, marked: true });
  });

  it("reads a bare number when it is the only number", () => {
    expect(parseAmount("115.00")).toEqual({ halalas: 11500, marked: false });
  });
});

describe("parseAmount: text that gives no amount", () => {
  it.each([
    "",
    "Free shipping",
    "Total",
    "(15%)",
    "15%",
    "(15%) VAT included",
    "1.5.5 SAR",
    "115.5555 SAR",
    "1 234 ر.س",
    "Qty 2 115.00 ر.س",
    "Order 1234 115.00",
    "Order 1234 and 115.00",
    "Total 115.00 SAR, Total 230.00 SAR",
    "115.00 USD",
    "$10",
    "1,234,567,890.00 SAR",
  ])("gives no amount for %j", (text) => {
    expect(parseAmount(text)).toBeNull();
  });

  it("does not take a percentage for an amount", () => {
    expect(parseAmount("(15%) 13.04 ر.س")).toEqual({ halalas: 1304, marked: true });
    expect(parseAmount("VAT 15% 13.04 SAR")).toEqual({ halalas: 1304, marked: true });
    expect(parseAmount("١٥٪ ١٣٫٠٤ ر.س")).toEqual({ halalas: 1304, marked: true });
  });

  it("takes the marked amount when a quantity sits beside it", () => {
    expect(parseAmount("2 × 115.00 ر.س")).toEqual({ halalas: 11500, marked: true });
  });

  it("skips amounts in another currency", () => {
    expect(parseAmount("10 USD 115.00 ر.س")).toEqual({ halalas: 11500, marked: true });
  });
});

describe("percentHundredths", () => {
  it("reads percentages in hundredths of a percent, Western or Arabic-Indic", () => {
    expect(percentHundredths("ضريبة القيمة المضافة (15%) 13.04 ر.س")).toEqual([1500]);
    expect(percentHundredths("١٥٪")).toEqual([1500]);
    expect(percentHundredths("12.5%")).toEqual([1250]);
    expect(percentHundredths("115.00 SAR")).toEqual([]);
  });
});

describe("formatAmount", () => {
  it("writes halalas as two-decimal riyals without floating point", () => {
    expect(formatAmount(11500)).toBe("115.00");
    expect(formatAmount(5)).toBe("0.05");
    expect(formatAmount(0)).toBe("0.00");
    expect(formatAmount(-1000)).toBe("-10.00");
    expect(formatAmount(123456789)).toBe("1234567.89");
  });
});
