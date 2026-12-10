import { describe, expect, it } from "vitest";
import {
  LINK_PATTERN,
  REFUSED_SCHEMES,
  SCHEME_NAME_PATTERN,
  validateLink,
  validateSchemeName,
} from "../src/ios/scheme.js";

const DECLARED = ["meyardemo"] as const;

describe("the pattern source strings are the contract's", () => {
  it("keeps LINK_PATTERN and SCHEME_NAME_PATTERN exactly as the contract writes them", () => {
    // `.source` renders every slash as `\/` (the spec's EscapeRegExpPattern), so the slashes are
    // unescaped before comparing with the contract's source string.
    expect(LINK_PATTERN.source.replace(/\\\//gu, "/")).toBe(
      "^[a-z][a-z0-9+.-]*://[^\\s\\x00-\\x1f]{1,280}$",
    );
    expect(SCHEME_NAME_PATTERN.source).toBe("^[a-z][a-z0-9+.-]*$");
  });
});

describe("validateLink", () => {
  it("refuses every refused scheme alone", () => {
    for (const scheme of REFUSED_SCHEMES) {
      expect(validateLink(`${scheme}://example/x`, [])).toEqual({
        ok: false,
        reason: "refused_scheme",
        scheme,
      });
    }
  });

  it("refuses a universal link", () => {
    expect(validateLink("https://example.com/product/dates-sukkari", DECLARED)).toEqual({
      ok: false,
      reason: "refused_scheme",
      scheme: "https",
    });
  });

  it("refuses a refused scheme even when the app declares it", () => {
    expect(validateLink("https://example.com", ["meyardemo", "https"])).toEqual({
      ok: false,
      reason: "refused_scheme",
      scheme: "https",
    });
    expect(validateLink("maps://q=Riyadh", ["maps"])).toEqual({
      ok: false,
      reason: "refused_scheme",
      scheme: "maps",
    });
  });

  it("refuses a scheme the app did not declare", () => {
    expect(validateLink("otherapp://checkout", DECLARED)).toEqual({
      ok: false,
      reason: "undeclared_scheme",
      scheme: "otherapp",
    });
  });

  it("accepts a declared custom scheme", () => {
    expect(validateLink("meyardemo://checkout/cart", DECLARED)).toEqual({
      ok: true,
      scheme: "meyardemo",
    });
    expect(validateLink("meyardemo://home", DECLARED)).toEqual({ ok: true, scheme: "meyardemo" });
  });

  it("accepts a declared scheme written in capitals in the link", () => {
    expect(validateLink("MEYARDEMO://checkout/cart", DECLARED)).toEqual({
      ok: true,
      scheme: "meyardemo",
    });
    expect(validateLink("MeyarDemo://Home", DECLARED)).toEqual({ ok: true, scheme: "meyardemo" });
  });

  it("accepts a link of exactly 280 characters after the :// and refuses 281", () => {
    expect(validateLink(`meyardemo://${"a".repeat(280)}`, DECLARED)).toEqual({
      ok: true,
      scheme: "meyardemo",
    });
    expect(validateLink(`meyardemo://${"a".repeat(281)}`, DECLARED)).toEqual({
      ok: false,
      reason: "malformed",
      scheme: "meyardemo",
    });
  });

  it("calls a link holding a control character malformed", () => {
    expect(validateLink("meyardemo://cart\u0000", DECLARED)).toEqual({
      ok: false,
      reason: "malformed",
      scheme: "meyardemo",
    });
    expect(validateLink("meyardemo://car\tt", DECLARED)).toEqual({
      ok: false,
      reason: "malformed",
      scheme: "meyardemo",
    });
    expect(validateLink("meyardemo://cart\n", DECLARED)).toEqual({
      ok: false,
      reason: "malformed",
      scheme: "meyardemo",
    });
  });

  it("calls the empty string malformed with no scheme", () => {
    expect(validateLink("", DECLARED)).toEqual({ ok: false, reason: "malformed", scheme: null });
  });

  it("calls a link with no :// malformed with no scheme", () => {
    expect(validateLink("meyardemo checkout", DECLARED)).toEqual({
      ok: false,
      reason: "malformed",
      scheme: null,
    });
    expect(validateLink("meyardemo", DECLARED)).toEqual({
      ok: false,
      reason: "malformed",
      scheme: null,
    });
    expect(validateLink("meyardemo:checkout", DECLARED)).toEqual({
      ok: false,
      reason: "malformed",
      scheme: null,
    });
  });
});

describe("validateSchemeName", () => {
  it("accepts good names", () => {
    expect(validateSchemeName("meyardemo")).toEqual({ ok: true });
    expect(validateSchemeName("a")).toEqual({ ok: true });
    expect(validateSchemeName("app-2.shop")).toEqual({ ok: true });
  });

  it("refuses a name with a capital as malformed", () => {
    expect(validateSchemeName("MeyarDemo")).toEqual({ ok: false, reason: "malformed" });
    expect(validateSchemeName("HTTPS")).toEqual({ ok: false, reason: "malformed" });
  });

  it("refuses a name with a space as malformed", () => {
    expect(validateSchemeName("my scheme")).toEqual({ ok: false, reason: "malformed" });
  });

  it("refuses a refused scheme as a declared name", () => {
    for (const scheme of REFUSED_SCHEMES) {
      expect(validateSchemeName(scheme)).toEqual({ ok: false, reason: "refused_scheme" });
    }
  });

  it("refuses the empty string as malformed", () => {
    expect(validateSchemeName("")).toEqual({ ok: false, reason: "malformed" });
  });
});
