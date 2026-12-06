import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { FileError } from "../src/files.js";
import { orderOf } from "../src/measure.js";
import { loadPack } from "../src/pack/load.js";
import { normalizeProfile } from "../src/profile.js";
import { evaluateRule } from "../src/run/evaluate.js";
import type { Observation } from "../src/run/types.js";

const REAL_PACK = path.resolve(import.meta.dirname, "../../../packs/sa-commerce");
const created: string[] = [];
afterEach(() => {
  for (const dir of created.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

function packWith(changes: Record<string, string>): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-readings-"));
  created.push(dir);
  fs.cpSync(REAL_PACK, dir, { recursive: true });
  for (const [name, content] of Object.entries(changes)) {
    const target = path.join(dir, name);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, content);
  }
  return dir;
}

function refusal(dir: string): string {
  try {
    loadPack(dir);
  } catch (error) {
    expect(error).toBeInstanceOf(FileError);
    return (error as FileError).message;
  }
  throw new Error("The pack loaded, but it should have been refused");
}

describe("the order of a list of prices", () => {
  it("is rising, falling or neither, and needs two prices", () => {
    expect(orderOf([10, 20, 20, 35])).toBe(1);
    expect(orderOf([35, 20, 10])).toBe(-1);
    expect(orderOf([10, 30, 20])).toBe(0);
    expect(orderOf([5, 5])).toBe(1);
    expect(orderOf([5])).toBeNull();
    expect(orderOf([])).toBeNull();
  });
});

describe("the readings a rule may name", () => {
  const RULE = (measure: string): string => `id: arabic.direction
title:
  ar: اتجاه
  en: Direction
needs: [layout.page]
measure: ${measure}
expect:
  equals: 1
severity: blocker
`;

  it("the bare id of a layout element is its direction", () => {
    const rule = loadPack(
      packWith({ "rules/arabic.direction.yaml": RULE("layout.page") }),
    ).rules.find((candidate) => candidate.id === "arabic.direction");
    expect(rule?.measure).toEqual({ element: "layout.page", as: "direction" });
  });

  it("refuses a reading the element's type cannot give, and says which it can", () => {
    expect(
      refusal(
        packWith({ "rules/arabic.direction.yaml": RULE("{ element: layout.page, as: count }") }),
      ),
    ).toMatch(
      /layout\.page has type layout; it can be measured as direction, overflow, clipped, present/u,
    );
  });

  it("refuses an order reading of an element that is not a list", () => {
    const elements = `${fs.readFileSync(path.join(REAL_PACK, "elements.yaml"), "utf8")}  catalogue.prices:\n    type: money\n`;
    const rule = `id: catalogue.sort
title:
  ar: ترتيب
  en: Sort
needs: [catalogue.prices]
measure: { element: catalogue.prices, as: order }
expect:
  equals: 1
severity: blocker
`;
    expect(
      refusal(packWith({ "elements.yaml": elements, "rules/catalogue.sort.yaml": rule })),
    ).toMatch(/needs many: true/u);
  });
});

describe("deciding a rule from a reading", () => {
  const pack = loadPack(REAL_PACK);
  const rule = (id: string) => {
    const found = pack.rules.find((candidate) => candidate.id === id);
    if (found === undefined) throw new Error(`no rule ${id}`);
    return found;
  };
  const decide = (id: string, element: string, observation: Observation) =>
    evaluateRule(rule(id), {
      map: { version: 1, elements: { [element]: { page: "home", find: { css: "html" } } } },
      constants: pack.constants,
      profile: normalizeProfile({ countries: ["SA"], languages: ["ar"] }),
      observations: new Map([["home", new Map([[element, observation]])]]),
      blocking: null,
    });

  it("a layout reading of 0 for direction fails and 1 passes, and the result names the reading", () => {
    const left = decide("arabic.direction", "layout.page", {
      state: "found",
      value: null,
      readings: { direction: 0, overflow: 0, clipped: 0 },
    });
    expect(left.status).toBe("fail");
    expect(left.measured).toEqual({ element: "layout.page", value: 0, as: "direction" });
    expect(
      decide("arabic.direction", "layout.page", {
        state: "found",
        value: null,
        readings: { direction: 1 },
      }).status,
    ).toBe("pass");
  });

  it("a page one pixel too wide is rounding, three is a fault", () => {
    const wide = (overflow: number) =>
      decide("arabic.overflow", "layout.page", {
        state: "found",
        value: null,
        readings: { overflow },
      });
    expect(wide(1).status).toBe("pass");
    expect(wide(3).status).toBe("fail");
  });

  it("a reading the step never produced is not decided as zero", () => {
    expect(
      decide("arabic.clipped", "layout.page", { state: "found", value: null, readings: {} }).status,
    ).toBe("could_not_test");
  });
});
