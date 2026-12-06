import path from "node:path";
import { describe, expect, it } from "vitest";
import { ZodError } from "zod";
import {
  normalizeSaudiMobile,
  parseScanOptions,
  SAUDI_MOBILE_PATTERN,
} from "../src/scan/options.js";

const MINIMAL = {
  storeUrl: "http://127.0.0.1:8080",
  productName: "test-product",
} as const;

describe("ScanOptions", () => {
  it("fills every default", () => {
    const options = parseScanOptions({ ...MINIMAL });
    expect(options.model).toBe("claude-opus-5-5");
    expect(options.limits).toEqual({
      maxCostUsd: 4,
      maxMinutes: 15,
      maxTokens: null,
    });
    expect(options.vatRegistered).toBe(false);
    expect(options.brands).toEqual([]);
    expect(options.sandbox).toBe(true);
    expect(options.contact).toBeUndefined();
    expect(options.testMode).toBeUndefined();
    expect(options.extraCheckoutHost).toBeUndefined();
  });

  it("takes headed, which defaults to false", () => {
    expect(parseScanOptions({ ...MINIMAL }).headed).toBe(false);
    expect(parseScanOptions({ ...MINIMAL, headed: true }).headed).toBe(true);
    expect(() => parseScanOptions({ ...MINIMAL, headed: "yes" })).toThrow(ZodError);
  });

  it("defaults packDir to the bundled sa pack", () => {
    const options = parseScanOptions({ ...MINIMAL });
    expect(path.basename(options.packDir)).toBe("sa");
    expect(path.basename(path.dirname(options.packDir))).toBe("packs");
    expect(path.isAbsolute(options.packDir)).toBe(true);
  });

  it("defaults outDir to reports/<host>-<timestamp>", () => {
    const options = parseScanOptions({ ...MINIMAL });
    expect(options.outDir).toMatch(/^reports[/\\]127\.0\.0\.1-\d{8}-\d{6}$/);
  });

  it("keeps explicit packDir and outDir", () => {
    const options = parseScanOptions({
      ...MINIMAL,
      packDir: "packs/mine",
      outDir: "out/run",
    });
    expect(options.packDir).toBe("packs/mine");
    expect(options.outDir).toBe("out/run");
  });

  it("accepts http and https store addresses, including local ones", () => {
    for (const storeUrl of [
      "http://localhost:3000",
      "https://store.example",
      "http://[::1]:4000",
    ]) {
      expect(parseScanOptions({ ...MINIMAL, storeUrl }).storeUrl).toBe(storeUrl);
    }
  });

  it("refuses store addresses that are not http or https URLs", () => {
    for (const storeUrl of ["ftp://store.example", "store.example", ""]) {
      expect(() => parseScanOptions({ ...MINIMAL, storeUrl })).toThrow(ZodError);
    }
  });

  it("refuses a store address that carries a user name or password", () => {
    for (const storeUrl of ["https://user@store.example", "https://user:secret@store.example"]) {
      expect(() => parseScanOptions({ ...MINIMAL, storeUrl })).toThrow(ZodError);
    }
  });

  it("requires a product name", () => {
    expect(() => parseScanOptions({ storeUrl: MINIMAL.storeUrl })).toThrow(ZodError);
    expect(() => parseScanOptions({ ...MINIMAL, productName: "  " })).toThrow(ZodError);
  });

  it("accepts every common written form of a Saudi mobile", () => {
    for (const phone of [
      "0512345678",
      "966512345678",
      "+966512345678",
      "00966512345678",
      "05 12 34 56 78",
      "+966-5-1234-5678",
    ]) {
      const options = parseScanOptions({
        ...MINIMAL,
        contact: { phone, email: "dev@example.com" },
      });
      expect(options.contact?.phone).toBe(phone);
    }
  });

  it("refuses phone numbers that are not Saudi mobiles", () => {
    for (const phone of [
      "05123456789",
      "512345678",
      "+966612345678",
      "0096651234567",
      "not-a-phone",
    ]) {
      expect(() =>
        parseScanOptions({
          ...MINIMAL,
          contact: { phone, email: "dev@example.com" },
        }),
      ).toThrow(ZodError);
    }
  });

  it("refuses an invalid email address", () => {
    expect(() =>
      parseScanOptions({
        ...MINIMAL,
        contact: { phone: "0512345678", email: "not-an-email" },
      }),
    ).toThrow(ZodError);
    expect(
      parseScanOptions({
        ...MINIMAL,
        contact: { phone: "0512345678" },
      }).contact?.phone,
    ).toBe("0512345678");
  });

  it("requires contact phone and email for test mode", () => {
    const card = {
      number: "4000000000000002",
      expiry: "12/30",
      cvc: "123",
      holder: "Test Holder",
    };
    expect(() => parseScanOptions({ ...MINIMAL, testMode: card })).toThrow(/contact\.phone/);
    expect(() =>
      parseScanOptions({
        ...MINIMAL,
        testMode: card,
        contact: { phone: "0512345678" },
      }),
    ).toThrow(/contact\.email/);
    expect(() =>
      parseScanOptions({
        ...MINIMAL,
        testMode: card,
        contact: { phone: "0512345678", email: "dev@example.com" },
      }),
    ).not.toThrow();
  });

  it("accepts at most one extra checkout host and validates its shape", () => {
    expect(
      parseScanOptions({ ...MINIMAL, extraCheckoutHost: "pay.example.com" }).extraCheckoutHost,
    ).toBe("pay.example.com");
    for (const extraCheckoutHost of [
      "https://pay.example.com",
      "pay.example.com/path",
      "pay.example.com?next=1",
      "pay.example.com#part",
      ":secret@pay.example.com",
      "pay.example .com",
      "",
    ]) {
      expect(() => parseScanOptions({ ...MINIMAL, extraCheckoutHost })).toThrow(ZodError);
    }
  });

  it("refuses non-positive cost and time limits and non-positive token caps", () => {
    expect(() => parseScanOptions({ ...MINIMAL, limits: { maxCostUsd: 0 } })).toThrow(ZodError);
    expect(() => parseScanOptions({ ...MINIMAL, limits: { maxMinutes: -1 } })).toThrow(ZodError);
    expect(() => parseScanOptions({ ...MINIMAL, limits: { maxTokens: 0 } })).toThrow(ZodError);
    expect(parseScanOptions({ ...MINIMAL, limits: { maxTokens: 100000 } }).limits.maxTokens).toBe(
      100000,
    );
  });

  it("requires both names for a brand", () => {
    expect(() => parseScanOptions({ ...MINIMAL, brands: [{ en: "Brand" }] })).toThrow(ZodError);
    expect(
      parseScanOptions({
        ...MINIMAL,
        brands: [{ en: "Brand", ar: "براند" }],
      }).brands,
    ).toEqual([{ en: "Brand", ar: "براند" }]);
  });
});

describe("Saudi mobile forms", () => {
  it("ignores spaces and hyphens", () => {
    expect(normalizeSaudiMobile("+966-5-1234 5678")).toBe("+966512345678");
  });

  it("matches the accepted forms", () => {
    for (const phone of ["0512345678", "966512345678", "+966512345678", "00966512345678"]) {
      expect(SAUDI_MOBILE_PATTERN.test(normalizeSaudiMobile(phone))).toBe(true);
    }
    for (const phone of ["05123456789", "512345678", "+966612345678", "051234567"]) {
      expect(SAUDI_MOBILE_PATTERN.test(normalizeSaudiMobile(phone))).toBe(false);
    }
  });
});
