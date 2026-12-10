import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { loadMap } from "../src/map/load.js";
import { loadPack } from "../src/pack/load.js";

const FIXTURES = path.resolve(import.meta.dirname, "fixtures");
const PACK = path.join(FIXTURES, "packs", "en-explore");
const SITE = path.join(FIXTURES, "explore-en");

/** The files under a folder, as paths relative to it. */
function filesUnder(dir: string): string[] {
  return fs
    .readdirSync(dir, { recursive: true, encoding: "utf8" })
    .filter((name) => fs.statSync(path.join(dir, name)).isFile());
}

describe("the English test pack", () => {
  it("loads, with its explore hints", () => {
    const pack = loadPack(PACK);
    expect(pack.id).toBe("en-explore");
    expect(pack.countries).toEqual(["GB"]);
    expect(pack.rules.map((rule) => rule.id)).toEqual(["catalogue.sort"]);
    expect(pack.templates.map((template) => template.id)).toEqual(["sort-by-price"]);
    expect(pack.exploreHints).toBeDefined();
  });

  it("uses English words only", () => {
    for (const name of filesUnder(PACK)) {
      const text = fs.readFileSync(path.join(PACK, name), "utf8");
      expect(text, name).not.toMatch(/\p{Script=Arabic}/u);
    }
  });
});

describe("the English test store", () => {
  it("serves English pages, each with lang and dir set", () => {
    const pages = filesUnder(SITE).filter((name) => name.endsWith(".html"));
    expect(pages.length).toBeGreaterThanOrEqual(8);
    for (const name of pages) {
      const text = fs.readFileSync(path.join(SITE, name), "utf8");
      expect(text, name).toContain('<html lang="en" dir="ltr">');
    }
  });

  it("has an expected map that loads and names the pack's elements", () => {
    const map = loadMap(path.join(SITE, "expected-map.json"));
    const pack = loadPack(PACK);
    expect(Object.keys(map.slots ?? {}).sort()).toEqual(["category", "product"]);
    expect(Object.keys(map.elements ?? {}).sort()).toEqual([...pack.elements.keys()].sort());
  });
});
