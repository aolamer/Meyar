import path from "node:path";
import { describe, expect, it } from "vitest";
import { type Io, main } from "../src/cli/main.js";
import { loadPack } from "../src/pack/load.js";
import { TRACKING_FORMATS } from "../src/signals/types.js";

const REAL_PACK = path.resolve(import.meta.dirname, "../../../packs/sa-commerce");

async function run(args: string[]) {
  let out = "";
  const io: Io = {
    out: (text) => {
      out += text;
    },
    err: () => {},
  };
  const code = await main(args, io);
  return { code, out };
}

describe("the bundled sa-commerce pack's tracking.yaml", () => {
  it("names only endpoint formats the engine has a parser for", () => {
    const endpoints = loadPack(REAL_PACK).tracking?.endpoints ?? [];
    expect(endpoints.length).toBeGreaterThan(0);
    for (const endpoint of endpoints) {
      expect(TRACKING_FORMATS).toContain(endpoint.format);
    }
  });

  it("covers the five platforms of research 2 to 5", () => {
    const endpoints = loadPack(REAL_PACK).tracking?.endpoints ?? [];
    expect(endpoints.map((endpoint) => endpoint.platform)).toEqual([
      "ga4",
      "meta",
      "tiktok",
      "snap",
      "google_ads",
    ]);
  });

  it("passes meyar pack check and says what it holds", async () => {
    const result = await run(["pack", "check", "sa-commerce"]);
    expect(result.code).toBe(0);
    expect(result.out).toMatch(/ {2}tracking: 5 endpoints, \d+ identifying names\n/u);
  });
});

describe("the bundled sa-commerce pack's journey elements (spec 010, T067)", () => {
  const TYPES: readonly [string, string][] = [
    ["cart.open", "action"],
    ["cart.quantity", "field"],
    ["cart.quantity_update", "action"],
    ["cart.quantity_more", "action"],
    ["cart.quantity_fewer", "action"],
    ["cart.remove", "action"],
    ["cart.coupon_field", "field"],
    ["cart.coupon_apply", "action"],
    ["layout.language", "action"],
    ["catalogue.items", "count"],
  ];

  it("names each new element with its type", () => {
    const elements = loadPack(REAL_PACK).elements;
    for (const [id, type] of TYPES) {
      expect(elements.get(id)?.type, id).toBe(type);
    }
  });

  it("passes meyar pack check, with no rule added", async () => {
    const result = await run(["pack", "check", "sa-commerce"]);
    expect(result.code).toBe(0);
    expect(loadPack(REAL_PACK).rules).toHaveLength(17);
  });
});

describe("the bundled sa-commerce pack's rules", () => {
  it("holds seventeen rules, the two signal rules among them, web only", () => {
    const pack = loadPack(REAL_PACK);
    expect(pack.rules).toHaveLength(17);
    for (const id of ["signals.failed-calls", "signals.console-errors"]) {
      const rule = pack.rules.find((candidate) => candidate.id === id);
      expect(rule, id).toBeDefined();
      expect(rule?.severity).toBe("advice");
      expect(rule?.appliesTo.platforms).toEqual(["web"]);
    }
  });
});
