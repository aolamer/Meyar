import path from "node:path";
import { describe, expect, it } from "vitest";
import { ConfigFileSchema } from "../src/config/schema.js";
import { notLookedFor } from "../src/explore/explore.js";
import {
  type KeptPreferences,
  type PreferenceOptions,
  packGroups,
  resolvePreferences,
} from "../src/explore/preferences.js";
import { loadPack } from "../src/pack/load.js";
import { normalizeProfile, type Profile, type ProfileInput } from "../src/profile.js";
import { RunError } from "../src/scan/errors.js";

const ROOT = path.resolve(import.meta.dirname, "../../..");
const PACK = loadPack(path.join(ROOT, "packs", "sa-commerce"));

/** The six rule groups of sa-commerce (research 11). */
const SA_GROUPS = ["arabic", "catalogue", "checkout", "payments", "search", "signals", "trust"];

/** Options that give nothing: every list empty, every value null. */
const NONE: PreferenceOptions = {
  interests: [],
  languages: [],
  cart: null,
  pages: null,
  maxMinutes: null,
  first: [],
  never: [],
};

/** A builder profile for Saudi Arabia, before launch, in Arabic and English; input overrides it. */
function profile(input: Omit<ProfileInput, "countries"> = {}): Profile {
  return normalizeProfile({
    countries: ["SA"],
    mode: "builder",
    stage: "pre_launch",
    languages: ["ar", "en"],
    ...input,
  });
}

/** The error a call throws; fails the test when the call returns instead. */
function refusal(run: () => unknown): unknown {
  try {
    run();
  } catch (error) {
    return error;
  }
  throw new Error("the call did not throw");
}

describe("resolvePreferences: the defaults", () => {
  it("takes every group, the profile's languages and the research 14 numbers", () => {
    expect([...packGroups(PACK)].sort()).toEqual(SA_GROUPS);
    expect(resolvePreferences(null, profile(), NONE, PACK)).toEqual({
      interests: { value: packGroups(PACK), source: "default" },
      languages: { value: ["ar", "en"], source: "default" },
      cart: { value: "yes", source: "default" },
      pages: { value: 30, source: "default" },
      per_kind: { value: 3, source: "default" },
      max_minutes: { value: 10, source: "default" },
      first: { value: [], source: "default" },
      never: { value: [], source: "default" },
    });
  });

  it.each<[string, Profile]>([
    ["a live store, in builder mode", profile({ stage: "live" })],
    ["an audit, before launch", profile({ mode: "audit" })],
    ["an audit of a live store", profile({ mode: "audit", stage: "live" })],
    ["an audit with no stage", profile({ mode: "audit", stage: null })],
  ])("the cart defaults to no for %s", (_label, input) => {
    expect(resolvePreferences(null, input, NONE, PACK).cart).toEqual({
      value: "no",
      source: "default",
    });
  });

  it.each<[string, Profile]>([
    ["a builder project before launch", profile()],
    ["a builder prototype", profile({ stage: "prototype" })],
    ["a builder project with no stage", profile({ stage: null })],
  ])("the cart defaults to yes for %s", (_label, input) => {
    expect(resolvePreferences(null, input, NONE, PACK).cart).toEqual({
      value: "yes",
      source: "default",
    });
  });

  it("takes the profile's scope as the interests when it has one", () => {
    const scoped = profile({ scope: ["arabic", "search"] });
    expect(resolvePreferences(null, scoped, NONE, PACK).interests).toEqual({
      value: ["arabic", "search"],
      source: "default",
    });
  });
});

describe("resolvePreferences: the profile's scope holds areas, and the interests are rule groups (T132)", () => {
  const interests = (scope: readonly string[]) =>
    resolvePreferences(null, profile({ scope }), NONE, PACK).interests.value;

  it("reads the calls area as its group, which has another name", () => {
    expect(interests(["calls"])).toEqual(["signals"]);
  });

  it("reads the checkout area as both of its groups", () => {
    expect(interests(["search", "checkout"])).toEqual(["search", "checkout", "payments"]);
  });

  it("looks for everything when the scope is the tracking plan alone", () => {
    expect(interests(["tracking"])).toEqual(packGroups(PACK));
  });

  it("looks for what the steps of a fed journey press, such as the list of search-to-cart", () => {
    const preferences = resolvePreferences(null, profile({ scope: ["search"] }), NONE, PACK);
    const left = notLookedFor(PACK, preferences, () => undefined);
    expect(left.has("catalogue.items")).toBe(false);
    expect(left.has("catalogue.sort_price_asc")).toBe(true);
  });
});

describe("resolvePreferences: kept answers and options", () => {
  const KEPT: KeptPreferences = {
    interests: ["checkout"],
    languages: ["en"],
    cart: "no",
    pages: 50,
    per_kind: 7,
    max_minutes: 15,
    first: ["/sale"],
    never: ["/account"],
  };

  it("a kept answer beats the default, for every field", () => {
    expect(resolvePreferences(KEPT, profile(), NONE, PACK)).toEqual({
      interests: { value: ["checkout"], source: "kept" },
      languages: { value: ["en"], source: "kept" },
      cart: { value: "no", source: "kept" },
      pages: { value: 50, source: "kept" },
      per_kind: { value: 7, source: "kept" },
      max_minutes: { value: 15, source: "kept" },
      first: { value: ["/sale"], source: "kept" },
      never: { value: ["/account"], source: "kept" },
    });
  });

  it("an interest: a kept answer beats the default, and an option beats the kept answer", () => {
    expect(resolvePreferences(KEPT, profile(), NONE, PACK).interests).toEqual({
      value: ["checkout"],
      source: "kept",
    });
    expect(
      resolvePreferences(KEPT, profile(), { ...NONE, interests: ["search"] }, PACK).interests,
    ).toEqual({ value: ["search"], source: "option" });
  });

  it("a language: a kept answer beats the default, and an option beats the kept answer", () => {
    expect(resolvePreferences(KEPT, profile(), NONE, PACK).languages).toEqual({
      value: ["en"],
      source: "kept",
    });
    expect(
      resolvePreferences(KEPT, profile(), { ...NONE, languages: ["ar"] }, PACK).languages,
    ).toEqual({ value: ["ar"], source: "option" });
  });

  it("the cart: a kept answer beats the default, and an option beats the kept answer", () => {
    expect(resolvePreferences(KEPT, profile(), NONE, PACK).cart).toEqual({
      value: "no",
      source: "kept",
    });
    expect(resolvePreferences(KEPT, profile(), { ...NONE, cart: "yes" }, PACK).cart).toEqual({
      value: "yes",
      source: "option",
    });
  });

  it("pages: a kept answer beats the default, and an option beats the kept answer", () => {
    expect(resolvePreferences(KEPT, profile(), NONE, PACK).pages).toEqual({
      value: 50,
      source: "kept",
    });
    expect(resolvePreferences(KEPT, profile(), { ...NONE, pages: 20 }, PACK).pages).toEqual({
      value: 20,
      source: "option",
    });
  });

  it("max_minutes: a kept answer beats the default, and an option beats the kept answer", () => {
    expect(resolvePreferences(KEPT, profile(), NONE, PACK).max_minutes).toEqual({
      value: 15,
      source: "kept",
    });
    expect(
      resolvePreferences(KEPT, profile(), { ...NONE, maxMinutes: 5 }, PACK).max_minutes,
    ).toEqual({ value: 5, source: "option" });
  });

  it("first: a kept answer beats the default, and an option beats the kept answer", () => {
    expect(resolvePreferences(KEPT, profile(), NONE, PACK).first).toEqual({
      value: ["/sale"],
      source: "kept",
    });
    expect(resolvePreferences(KEPT, profile(), { ...NONE, first: ["/new"] }, PACK).first).toEqual({
      value: ["/new"],
      source: "option",
    });
  });

  it("never: a kept answer beats the default, and an option beats the kept answer", () => {
    expect(resolvePreferences(KEPT, profile(), NONE, PACK).never).toEqual({
      value: ["/account"],
      source: "kept",
    });
    expect(resolvePreferences(KEPT, profile(), { ...NONE, never: ["/cart"] }, PACK).never).toEqual({
      value: ["/cart"],
      source: "option",
    });
  });

  it("per_kind has no option, so a kept answer is used and labelled kept", () => {
    expect(resolvePreferences(KEPT, profile(), NONE, PACK).per_kind).toEqual({
      value: 7,
      source: "kept",
    });
  });

  it("an option that is given in full beats every kept answer at once", () => {
    const options: PreferenceOptions = {
      interests: ["search"],
      languages: ["ar"],
      cart: "yes",
      pages: 20,
      maxMinutes: 5,
      first: ["/new"],
      never: ["/cart"],
    };
    expect(resolvePreferences(KEPT, profile(), options, PACK)).toEqual({
      interests: { value: ["search"], source: "option" },
      languages: { value: ["ar"], source: "option" },
      cart: { value: "yes", source: "option" },
      pages: { value: 20, source: "option" },
      per_kind: { value: 7, source: "kept" },
      max_minutes: { value: 5, source: "option" },
      first: { value: ["/new"], source: "option" },
      never: { value: ["/cart"], source: "option" },
    });
  });
});

describe("resolvePreferences: interests that the pack does not have", () => {
  it("refuses an interest given as an option, with the invalid_options code", () => {
    const error = refusal(() =>
      resolvePreferences(null, profile(), { ...NONE, interests: ["shipping"] }, PACK),
    );
    expect(error).toBeInstanceOf(RunError);
    expect((error as RunError).code).toBe("invalid_options");
  });

  it("refuses an interest kept in the config", () => {
    const error = refusal(() =>
      resolvePreferences({ interests: ["shipping"] }, profile(), NONE, PACK),
    );
    expect(error).toBeInstanceOf(RunError);
    expect((error as RunError).code).toBe("invalid_options");
  });

  it("refuses an interest that is the profile's scope", () => {
    const error = refusal(() =>
      resolvePreferences(null, profile({ scope: ["shipping"] }), NONE, PACK),
    );
    expect(error).toBeInstanceOf(RunError);
    expect((error as RunError).code).toBe("invalid_options");
  });
});

describe("the explore block of meyar.config.yaml", () => {
  const BASE = { version: 1, mode: "builder", countries: ["SA"] };

  const FULL = {
    interests: ["checkout", "search"],
    languages: ["ar", "en"],
    cart: "no",
    pages: 30,
    per_kind: 3,
    max_minutes: 10,
    first: ["/sale"],
    never: ["/account"],
  };

  /** A valid config with the given explore block. */
  function withExplore(explore: unknown): unknown {
    return { ...BASE, explore };
  }

  /** The first path segment of each issue, so a refusal can be traced to the explore block. */
  function issueRoots(result: ReturnType<typeof ConfigFileSchema.safeParse>): unknown[] {
    return result.success ? [] : result.error.issues.map((issue) => issue.path[0]);
  }

  it("accepts a config with a full explore block, and keeps its answers", () => {
    const result = ConfigFileSchema.safeParse(withExplore(FULL));
    expect(result.success).toBe(true);
    expect(result.success ? result.data.explore : undefined).toEqual(FULL);
  });

  it("accepts a config with no explore block", () => {
    expect(ConfigFileSchema.safeParse(BASE).success).toBe(true);
  });

  it("accepts the limits of each range", () => {
    const limits: unknown[] = [
      { pages: 1 },
      { pages: 200 },
      { per_kind: 1 },
      { per_kind: 20 },
      { max_minutes: 1 },
      { max_minutes: 60 },
      { first: Array.from({ length: 20 }, (_, index) => `/page-${index}`) },
      { never: Array.from({ length: 50 }, (_, index) => `/section-${index}`) },
    ];
    for (const explore of limits) {
      const result = ConfigFileSchema.safeParse(withExplore(explore));
      expect(result.success, JSON.stringify(explore)).toBe(true);
    }
  });

  it.each<[string, unknown]>([
    ["an unknown key inside explore", { ...FULL, sneaky: 1 }],
    ["pages of 0", { ...FULL, pages: 0 }],
    ["pages of 201", { ...FULL, pages: 201 }],
    ["per_kind of 21", { ...FULL, per_kind: 21 }],
    ["max_minutes of 61", { ...FULL, max_minutes: 61 }],
    ["a cart of maybe", { ...FULL, cart: "maybe" }],
    ["a never path that does not start with /", { ...FULL, never: ["account"] }],
    [
      "21 first entries",
      { ...FULL, first: Array.from({ length: 21 }, (_, index) => `/page-${index}`) },
    ],
  ])("refuses %s, and names the explore block", (_label, explore) => {
    const result = ConfigFileSchema.safeParse(withExplore(explore));
    expect(result.success).toBe(false);
    expect(issueRoots(result)).toContain("explore");
  });
});
