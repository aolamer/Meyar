import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { FileError } from "../src/files.js";
import { areaOfRule, areasOf } from "../src/pack/areas.js";
import { loadPack } from "../src/pack/load.js";
import { PackFileSchema } from "../src/pack/schema.js";

const REAL_PACK = path.resolve(import.meta.dirname, "../../../packs/sa-commerce");
const SIX_AREAS = ["arabic", "search", "catalogue", "checkout", "calls", "trust"];
const created: string[] = [];

afterEach(() => {
  for (const dir of created.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

/** A copy of the real pack with its pack.yaml replaced. */
function packWith(yaml: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-areas-"));
  created.push(dir);
  fs.cpSync(REAL_PACK, dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "pack.yaml"), yaml);
  return dir;
}

const BASE = { id: "x-pack", version: "0.1.0", countries: ["SA"], currency: "SAR" };

function area(id: string, rules: string[]) {
  return { id, title: { ar: "عنوان", en: "Title" }, rules };
}

/** The first issue of a pack file that the schema refuses, with its path and message. */
function refusal(areas: unknown): { path: string; message: string } {
  const result = PackFileSchema.safeParse({ ...BASE, areas });
  if (result.success) throw new Error("the schema accepted the areas");
  const issue = result.error.issues[0];
  return { path: (issue?.path ?? []).join("."), message: issue?.message ?? "" };
}

describe("the pack schema's areas", () => {
  it("accepts a pack with no areas", () => {
    expect(PackFileSchema.safeParse(BASE).success).toBe(true);
  });

  it("accepts an area with bilingual titles and rule prefixes", () => {
    const parsed = PackFileSchema.safeParse({
      ...BASE,
      areas: [area("checkout", ["checkout", "payments"])],
    });
    expect(parsed.success).toBe(true);
  });

  it("refuses the same area id twice, at the second one", () => {
    const found = refusal([area("checkout", ["checkout"]), area("checkout", ["payments"])]);
    expect(found.path).toBe("areas.1.id");
    expect(found.message).toMatch(/checkout is listed twice/u);
  });

  it("refuses a prefix in two areas, naming the prefix and both areas", () => {
    const found = refusal([area("checkout", ["checkout"]), area("money", ["checkout"])]);
    expect(found.path).toBe("areas.1.rules.0");
    expect(found.message).toMatch(/checkout is in two areas, checkout and money/u);
  });

  it("refuses a prefix listed twice in one area", () => {
    const found = refusal([area("checkout", ["checkout", "checkout"])]);
    expect(found.path).toBe("areas.0.rules.1");
    expect(found.message).toMatch(/listed twice in area checkout/u);
  });

  it("refuses the id tracking, which the engine adds itself", () => {
    const found = refusal([area("tracking", ["signals"])]);
    expect(found.path).toBe("areas.0.id");
    expect(found.message).toMatch(/tracking is reserved/u);
  });

  it("refuses the id all", () => {
    const found = refusal([area("all", ["search"])]);
    expect(found.path).toBe("areas.0.id");
    expect(found.message).toMatch(/all is reserved/u);
  });

  it("refuses an id or a prefix that does not match the pattern", () => {
    expect(refusal([area("Checkout", ["checkout"])]).path).toBe("areas.0.id");
    expect(refusal([area("checkout", ["1checkout"])]).path).toBe("areas.0.rules.0");
  });

  it("refuses an empty list of areas and an area with no prefixes", () => {
    expect(refusal([]).path).toBe("areas");
    expect(refusal([area("checkout", [])]).path).toBe("areas.0.rules");
  });
});

describe("a pack's areas as the loader reads them", () => {
  it("is an empty list when the pack names none", () => {
    const yaml =
      "id: sa-commerce\nversion: 0.2.0\ncountries: [SA]\ncurrency: SAR\nconstants:\n  rate: 0.15\n";
    expect(loadPack(packWith(yaml)).areas).toEqual([]);
  });

  it("names the pack's areas in the file's order", () => {
    const pack = loadPack(REAL_PACK);
    expect(pack.areas?.map((item) => item.id)).toEqual(SIX_AREAS);
  });
});

describe("areasOf", () => {
  it("gives a prefix in no area its own area, titled with the prefix in both languages", () => {
    const pack = loadPack(REAL_PACK);
    const withoutTrust = {
      areas: pack.areas?.filter((item) => item.id !== "trust"),
      rules: pack.rules,
    };
    const own = areasOf(withoutTrust).find((item) => item.id === "trust");
    expect(own).toEqual({ id: "trust", title: { ar: "trust", en: "trust" }, rules: ["trust"] });
  });

  it("gives one area per prefix, in the order the rules come, when the pack names none", () => {
    const pack = loadPack(REAL_PACK);
    const areas = areasOf({ areas: undefined, rules: pack.rules });
    const prefixes = [...new Set(pack.rules.map((rule) => rule.id.split(".")[0]))];
    expect(areas.map((item) => item.id)).toEqual(prefixes);
  });

  it("leaves out an area that holds none of the pack's rules", () => {
    const pack = loadPack(REAL_PACK);
    const rules = pack.rules.filter((rule) => !rule.id.startsWith("signals."));
    const ids = areasOf({ areas: pack.areas, rules }).map((item) => item.id);
    expect(ids).not.toContain("calls");
    expect(ids).toContain("checkout");
  });
});

describe("areaOfRule", () => {
  it("gives the area of a rule by its prefix, and its own prefix when no area names it", () => {
    const pack = loadPack(REAL_PACK);
    expect(areaOfRule(pack.areas ?? [], "payments.mada")).toBe("checkout");
    expect(areaOfRule(pack.areas ?? [], "signals.failed-calls")).toBe("calls");
    expect(areaOfRule([], "trust.returns")).toBe("trust");
  });
});

describe("the bundled sa-commerce pack's areas", () => {
  it("names the six areas, each with a title in Arabic and in English", () => {
    const pack = loadPack(REAL_PACK);
    expect(pack.areas?.map((item) => item.id)).toEqual(SIX_AREAS);
    for (const item of pack.areas ?? []) {
      expect(item.title.ar).toMatch(/[؀-ۿ]/u);
      expect(item.title.en).toMatch(/^[\x20-\x7E]+$/u);
    }
  });

  it("puts every rule in one of the six areas", () => {
    const pack = loadPack(REAL_PACK);
    expect(pack.rules.length).toBeGreaterThan(0);
    for (const rule of pack.rules) {
      expect(SIX_AREAS).toContain(areaOfRule(pack.areas ?? [], rule.id));
    }
  });

  it("gives the six areas for the rules, with no area of its own", () => {
    const pack = loadPack(REAL_PACK);
    const ids = areasOf(pack).map((item) => item.id);
    expect(ids).toEqual(SIX_AREAS);
  });
});

describe("an area whose id is a rule prefix", () => {
  const HEAD =
    "id: sa-commerce\nversion: 0.2.0\ncountries: [SA]\ncurrency: SAR\nconstants:\n  rate: 0.15\n";

  it("is refused when no area holds that prefix, at the area's line", () => {
    const yaml = `${HEAD}areas:\n  - id: trust\n    title: { ar: "ثقة", en: "Trust" }\n    rules: [checkout]\n`;
    const dir = packWith(yaml);
    let thrown: unknown;
    try {
      loadPack(dir);
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(FileError);
    const error = thrown as FileError;
    expect(error.file).toBe(path.join(dir, "pack.yaml"));
    expect(error.line).toBe(8);
    expect(error.message).toMatch(
      /area trust has the rule prefix trust, which belongs to no area/u,
    );
    expect(error.message).toMatch(/add trust to the rules of area trust, or rename the area/u);
  });

  it("is refused when another area holds that prefix, and names that area", () => {
    const yaml = `${HEAD}areas:\n  - id: trust\n    title: { ar: "ثقة", en: "Trust" }\n    rules: [checkout]\n  - id: calls\n    title: { ar: "نداءات", en: "Calls" }\n    rules: [trust, signals]\n`;
    const error = refusedBy(packWith(yaml));
    expect(error.line).toBe(8);
    expect(error.message).toMatch(
      /area trust has the rule prefix trust, which belongs to the area calls/u,
    );
  });

  it("is allowed when the area holds its own prefix", () => {
    const pack = loadPack(REAL_PACK);
    const checkout = pack.areas?.find((item) => item.id === "checkout");
    expect(checkout?.rules).toContain("checkout");
    expect(() => loadPack(REAL_PACK)).not.toThrow();
  });

  it("is allowed when no rule has that prefix", () => {
    const yaml = `${HEAD}areas:\n  - id: wallet\n    title: { ar: "محفظة", en: "Wallet" }\n    rules: [checkout]\n`;
    expect(loadPack(packWith(yaml)).areas?.map((item) => item.id)).toEqual(["wallet"]);
  });
});

/** The FileError loadPack throws for a pack that should be refused. */
function refusedBy(dir: string): FileError {
  try {
    loadPack(dir);
  } catch (error) {
    if (error instanceof FileError) return error;
    throw error;
  }
  throw new Error("loadPack accepted the pack");
}
