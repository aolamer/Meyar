import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { FileError } from "../src/files.js";
import { loadMap } from "../src/map/load.js";
import { loadPack } from "../src/pack/load.js";

const REAL_PACK = path.resolve(import.meta.dirname, "../../../packs/sa-commerce");
const created: string[] = [];

afterEach(() => {
  for (const dir of created.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

/** A copy of the real pack with some files replaced; a value of null deletes the file. */
function packWith(changes: Record<string, string | null>): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-pack-"));
  created.push(dir);
  fs.cpSync(REAL_PACK, dir, { recursive: true });
  for (const [name, content] of Object.entries(changes)) {
    const target = path.join(dir, name);
    if (content === null) fs.rmSync(target);
    else {
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, content);
    }
  }
  return dir;
}

function failure(dir: string): FileError {
  try {
    loadPack(dir);
  } catch (error) {
    expect(error).toBeInstanceOf(FileError);
    return error as FileError;
  }
  throw new Error("The pack loaded, but it should have been refused");
}

const RULE = (
  extra: string,
  expectBlock = "  equals: checkout.total * rate / (1 + rate)\n  within: 0.05\n",
) =>
  `id: checkout.vat
title:
  ar: ضريبة
  en: VAT
needs: [checkout.vat, checkout.total]
measure: checkout.vat
expect:
${expectBlock}severity: blocker
${extra}`;

describe("the Saudi commerce pack", () => {
  it("loads, with the VAT rule as data", () => {
    const pack = loadPack(REAL_PACK);
    expect(pack.id).toBe("sa-commerce");
    expect(pack.constants.get("rate")).toBe(0.15);
    expect(pack.rules.map((rule) => rule.id)).toEqual(
      expect.arrayContaining([
        "checkout.prices-include-vat",
        "checkout.totals",
        "checkout.vat-shown",
        "checkout.vat",
      ]),
    );
    const vat = pack.rules.find((rule) => rule.id === "checkout.vat");
    expect(vat?.severity).toBe("blocker");
    expect(vat?.appliesTo.countries).toEqual(["SA"]);
    expect(vat?.legal).toBe(true);
    expect(vat?.source).toMatch(/^https:\/\/zatca\.gov\.sa\//u);
    expect(vat?.expect.kind).toBe("equals");
  });
});

describe("pack files are checked before any store is visited", () => {
  it("accepts a rule written in the same shape", () => {
    expect(() => loadPack(packWith({ "rules/checkout.vat.yaml": RULE("") }))).not.toThrow();
  });

  it("refuses a fix field, naming the file, rule and line", () => {
    const dir = packWith({ "rules/checkout.vat.yaml": RULE("fix: add a VAT line\n") });
    const error = failure(dir);
    expect(error.file).toBe(path.join(dir, "rules", "checkout.vat.yaml"));
    expect(error.line).toBeGreaterThan(0);
    expect(error.message).toMatch(/fix/u);
  });

  it("refuses any other unknown field", () => {
    expect(
      failure(packWith({ "rules/checkout.vat.yaml": RULE("script: run()\n") })).message,
    ).toMatch(/script/u);
  });

  it("refuses a rule whose file is not named after it", () => {
    const dir = packWith({ "rules/checkout.vat.yaml": null, "rules/other.yaml": RULE("") });
    expect(failure(dir).message).toMatch(/named after the rule: checkout\.vat\.yaml/u);
  });

  it("refuses a need that elements.yaml does not define", () => {
    const text = RULE("").replace("checkout.total]", "checkout.total, cart.shipping]");
    const error = failure(packWith({ "rules/checkout.vat.yaml": text }));
    expect(error.ruleId).toBe("checkout.vat");
    expect(error.message).toMatch(/cart\.shipping is not defined in elements\.yaml/u);
  });

  it("refuses a measure that is not among the needs", () => {
    const text = RULE("")
      .replace("measure: checkout.vat", "measure: checkout.total")
      .replace("needs: [checkout.vat, checkout.total]", "needs: [checkout.vat]");
    expect(failure(packWith({ "rules/checkout.vat.yaml": text })).message).toMatch(
      /measure|not in needs|neither in needs/u,
    );
  });

  it("refuses an expression with a name that is neither a need nor a constant", () => {
    const text = RULE("", "  equals: checkout.total * tax_rate\n");
    const error = failure(packWith({ "rules/checkout.vat.yaml": text }));
    expect(error.message).toMatch(/tax_rate is neither in needs nor a constant/u);
    expect(error.line).toBeGreaterThan(1);
  });

  it("refuses an expression that is not the small language", () => {
    const text = RULE("", "  equals: process.exit(1)\n");
    expect(failure(packWith({ "rules/checkout.vat.yaml": text })).message).toMatch(
      /expect\.equals/u,
    );
    const eval_ = RULE("", "  equals: \"constructor.constructor('x')()\"\n");
    expect(failure(packWith({ "rules/checkout.vat.yaml": eval_ })).message).toMatch(
      /expect\.equals/u,
    );
  });

  it("refuses a legal rule without a source", () => {
    const text = RULE("legal: true\n");
    expect(failure(packWith({ "rules/checkout.vat.yaml": text })).message).toMatch(
      /cite its source/u,
    );
  });

  it("refuses a measurement of a type the engine cannot measure yet", () => {
    const elements = fs
      .readFileSync(path.join(REAL_PACK, "elements.yaml"), "utf8")
      .replace("checkout.total:\n    type: money", "checkout.total:\n    type: text");
    expect(
      failure(packWith({ "elements.yaml": elements, "rules/checkout.vat.yaml": RULE("") })).message,
    ).toMatch(/rules can only use the number of a money, count or field element/u);
  });

  it("refuses a duplicate rule id, a non-yaml rule file and a missing pack file", () => {
    const duplicate = packWith({ "rules/checkout.vat.yaml": RULE(""), "rules/a.yaml": RULE("") });
    expect(failure(duplicate).message).toMatch(/named after the rule|already defined/u);
    expect(failure(packWith({ "rules/notes.txt": "x" })).message).toMatch(/end in \.yaml/u);
    expect(failure(packWith({ "pack.yaml": null })).message).toMatch(/cannot be read/u);
  });

  it("refuses YAML that does not parse and keys that appear twice", () => {
    expect(
      failure(packWith({ "rules/checkout.vat.yaml": "id: [unclosed\n" })).line,
    ).toBeGreaterThan(0);
    const twice = RULE("").replace("severity: blocker", "severity: blocker\nseverity: advice");
    expect(failure(packWith({ "rules/checkout.vat.yaml": twice })).message).toMatch(
      /appears twice/u,
    );
  });
});

describe("the store map", () => {
  function mapFile(text: string): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-map-"));
    created.push(dir);
    const file = path.join(dir, "meyar.map.json");
    fs.writeFileSync(file, text);
    return file;
  }

  it("reads found and confirmed-absent elements", () => {
    const map = loadMap(
      mapFile(
        JSON.stringify({
          version: 1,
          elements: {
            "checkout.vat": { page: "checkout", find: { role: "definition", after: "ضريبة" } },
            "trust.returns": { page: "home", state: "absent", confirmed: "2026-12-05" },
          },
        }),
      ),
    );
    expect(Object.keys(map.elements)).toEqual(["checkout.vat", "trust.returns"]);
  });

  it("refuses a bad id, an unknown field, css mixed with a role, and a missing find", () => {
    const bad = (elements: unknown) => () =>
      loadMap(mapFile(JSON.stringify({ version: 1, elements })));
    expect(bad({ Checkout: { page: "checkout", find: { css: "dd" } } })).toThrow(FileError);
    expect(bad({ "a.b": { page: "x", find: { css: "dd" }, script: "1" } })).toThrow(FileError);
    expect(bad({ "a.b": { page: "x", find: { css: "dd", role: "button" } } })).toThrow(
      /either css, or a role/u,
    );
    expect(bad({ "a.b": { page: "x" } })).toThrow(FileError);
    expect(bad({ "a.b": { page: "x", find: {} } })).toThrow(/either css, or a role/u);
  });

  it("names the line of the problem and refuses a file that is not JSON", () => {
    const text = `{\n  "version": 1,\n  "elements": {\n    "a.b": { "page": "x", "find": { "css": "" } }\n  }\n}\n`;
    try {
      loadMap(mapFile(text));
      throw new Error("loaded");
    } catch (error) {
      expect(error).toBeInstanceOf(FileError);
      expect((error as FileError).line).toBe(4);
    }
    expect(() => loadMap(mapFile("{ not json"))).toThrow(FileError);
    expect(() => loadMap("/nonexistent/meyar.map.json")).toThrow(/cannot be read/u);
  });
});

describe("numbers in expect", () => {
  it("accepts a plain YAML number as an expression", () => {
    const text = RULE("", "  at_least: 0.01\n").replace(
      "measure: checkout.vat",
      "measure: checkout.total",
    );
    const pack = loadPack(packWith({ "rules/checkout.vat.yaml": text }));
    expect(pack.rules.find((rule) => rule.id === "checkout.vat")?.expect.kind).toBe("at_least");
  });
});

describe("platforms on a rule", () => {
  it("a rule listing both platforms loads, and one listing none is web only", () => {
    const dir = packWith({
      "rules/checkout.vat.yaml": RULE("applies_to:\n  platforms: [web, android]\n"),
    });
    const rule = loadPack(dir).rules.find((candidate) => candidate.id === "checkout.vat");
    expect(rule?.appliesTo.platforms).toEqual(["web", "android"]);
    const plain = loadPack(packWith({ "rules/checkout.vat.yaml": RULE("") })).rules.find(
      (candidate) => candidate.id === "checkout.vat",
    );
    expect(plain?.appliesTo.platforms).toEqual(["web"]);
  });

  it("an unknown platform names the file, the rule and the line", () => {
    const dir = packWith({
      "rules/checkout.vat.yaml": RULE("applies_to:\n  platforms: [windows]\n"),
    });
    const error = failure(dir);
    expect(error.file).toBe(path.join(dir, "rules", "checkout.vat.yaml"));
    expect(error.line).toBeGreaterThan(0);
    expect(error.message).toMatch(/platforms/u);
  });

  it("a rule listing web, android and ios loads with all three", () => {
    const dir = packWith({
      "rules/checkout.vat.yaml": RULE("applies_to:\n  platforms: [web, android, ios]\n"),
    });
    const rule = loadPack(dir).rules.find((candidate) => candidate.id === "checkout.vat");
    expect(rule?.appliesTo.platforms).toEqual(["web", "android", "ios"]);
  });

  it("a rule repeating a platform is refused with the message that names all three", () => {
    const dir = packWith({
      "rules/checkout.vat.yaml": RULE("applies_to:\n  platforms: [web, android, ios, ios]\n"),
    });
    expect(failure(dir).message).toMatch(/each platform once: web, android, ios/u);
  });

  it("a scenario template listing all three platforms loads", () => {
    const template = fs
      .readFileSync(path.join(REAL_PACK, "scenarios", "product-to-checkout.yaml"), "utf8")
      .replace("platforms: [web, android]", "platforms: [web, android, ios]");
    const dir = packWith({ "scenarios/product-to-checkout.yaml": template });
    const loaded = loadPack(dir).templates.find(
      (candidate) => candidate.id === "product-to-checkout",
    );
    expect(loaded?.appliesTo.platforms).toEqual(["web", "android", "ios"]);
  });
});
