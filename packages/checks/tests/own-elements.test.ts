import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { resolveProject } from "../src/cli/resolve.js";
import { FileError } from "../src/files.js";
import { loadPack } from "../src/pack/load.js";
import { RULES_DIR_NAME, withProjectRules } from "../src/pack/overlay.js";
import {
  isOwnElement,
  MAX_OWN_ELEMENTS,
  OWN_PREFIX,
  ownElementsOf,
} from "../src/pack/own-elements.js";
import { decide, type ElementFacts } from "../src/safety/gate.js";
import { intentAllows } from "../src/safety/intent.js";
import { createSiteScope } from "../src/safety/scope.js";

const REAL_PACK = path.resolve(import.meta.dirname, "../../../packs/sa-commerce");
const created: string[] = [];

afterEach(() => {
  for (const dir of created.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

function tempDir(prefix = "meyar-own-"): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  created.push(dir);
  return dir;
}

/** A project folder whose meyar-rules/elements.yaml holds the given body under `elements:`. */
function projectWithElements(body: string): string {
  const dir = tempDir();
  const target = path.join(dir, RULES_DIR_NAME, "elements.yaml");
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, `version: 1\nelements:\n${body}`);
  return dir;
}

/** A copy of the bundled pack in a folder of its own, so the test can change its elements.yaml. */
function copyOfPack(): string {
  const dir = path.join(tempDir("meyar-pack-"), "pack");
  fs.cpSync(REAL_PACK, dir, { recursive: true });
  return dir;
}

/**
 * The line a refusal names for an element: its first line of body, under the id. The parser reports
 * the node's start, which for an element is its first key, not the id line above it.
 */
function elementLine(file: string, id: string): number {
  const index = fs.readFileSync(file, "utf8").split("\n").indexOf(`  ${id}:`);
  expect(index).toBeGreaterThanOrEqual(0);
  return index + 2;
}

function failureOf(run: () => unknown): FileError {
  try {
    run();
  } catch (error) {
    expect(error).toBeInstanceOf(FileError);
    return error as FileError;
  }
  throw new Error("Expected the file to be refused");
}

const BUY_TAB = `  own.tab:
    type: action
    label_any: [buy now]
`;

const scope = createSiteScope("https://store.example");

function buttonFacts(name: string): ElementFacts {
  return {
    role: "button",
    name,
    visibleText: name,
    value: "",
    tag: "button",
    inputType: null,
    submits: false,
    formMethod: null,
    formAction: null,
    formFields: [],
    fieldKind: null,
    linkTarget: null,
  };
}

describe("the own. prefix", () => {
  it("is recognised on an id and nowhere else", () => {
    expect(OWN_PREFIX).toBe("own.");
    expect(isOwnElement("own.recommendations")).toBe(true);
    expect(isOwnElement("checkout.total")).toBe(false);
    expect(isOwnElement("project.own")).toBe(false);
    expect(isOwnElement("owners.total")).toBe(false);
  });
});

describe("a pack cannot define an own. element", () => {
  it("refuses it when the pack loads, with the file and the line", () => {
    const dir = copyOfPack();
    const file = path.join(dir, "elements.yaml");
    fs.appendFileSync(file, BUY_TAB);
    const error = failureOf(() => loadPack(dir));
    expect(error.file).toBe(file);
    expect(error.line).toBe(elementLine(file, "own.tab"));
    expect(error.message).toMatch(/own\.tab.*belongs to a project/u);
  });
});

describe("a project's own elements", () => {
  it("are added to the pack and listed sorted by ownElementsOf", () => {
    const dir = projectWithElements(
      `${BUY_TAB}  own.recommendations:\n    type: action\n    label_any: [recommended]\n`,
    );
    const pack = loadPack(REAL_PACK);
    const merged = withProjectRules(pack, dir);
    expect(merged.elements.has("own.tab")).toBe(true);
    expect(ownElementsOf(merged).map((element) => element.id)).toEqual([
      "own.recommendations",
      "own.tab",
    ]);
    expect(ownElementsOf(pack)).toEqual([]);
  });

  it("are read by resolveProject when a project folder is given", () => {
    const dir = projectWithElements(
      "  own.recommendations:\n    type: action\n    label_any: [recommended]\n",
    );
    const resolved = resolveProject(
      { config: null, pack: REAL_PACK, countries: null, stage: null, flags: [] },
      dir,
    );
    expect(resolved.pack.elements.get("own.recommendations")?.type).toBe("action");
  });

  it("are not proposed by the explorer, and explore hints are not required of them", () => {
    const dir = projectWithElements(BUY_TAB);
    const pack = loadPack(REAL_PACK);
    const merged = withProjectRules(pack, dir);
    expect(merged.exploreHints).toBe(pack.exploreHints);
    expect(merged.elements.has("own.tab")).toBe(true);
  });
});

describe("an own element is not a permission", () => {
  it("cannot hold a permission key: each is refused as an unknown key, with its line", () => {
    for (const key of ["intent", "allow", "press", "safe", "approved"]) {
      const dir = projectWithElements(`${BUY_TAB}    ${key}: true\n`);
      const file = path.join(dir, RULES_DIR_NAME, "elements.yaml");
      const error = failureOf(() => withProjectRules(loadPack(REAL_PACK), dir));
      expect(error.file).toBe(file);
      expect(error.message).toContain(key);
      expect(error.line).toBe(elementLine(file, "own.tab"));
    }
  });

  it("gives the same gate decision for a buying button declared as own.tab", () => {
    const buy = buttonFacts("Buy now");
    const before = {
      click: decide({ tool: "click", element: buy }, "checkout", scope),
      entry: intentAllows("go_to_checkout", buy),
    };
    const dir = projectWithElements(BUY_TAB);
    const merged = withProjectRules(loadPack(REAL_PACK), dir);
    expect(ownElementsOf(merged).map((element) => element.id)).toEqual(["own.tab"]);
    const after = {
      click: decide({ tool: "click", element: buy }, "checkout", scope),
      entry: intentAllows("go_to_checkout", buy),
    };
    expect(after).toEqual(before);
    expect(after.click).toEqual({ allowed: false, reason: "unsafe_to_continue" });
  });
});

describe("the limit on own elements", () => {
  function ownBlock(count: number): string {
    return Array.from(
      { length: count },
      (_, index) => `  own.item${index}:\n    type: action\n    label_any: [item ${index}]\n`,
    ).join("");
  }

  it("accepts exactly the limit", () => {
    const dir = projectWithElements(ownBlock(MAX_OWN_ELEMENTS));
    const merged = withProjectRules(loadPack(REAL_PACK), dir);
    expect(ownElementsOf(merged)).toHaveLength(MAX_OWN_ELEMENTS);
  });

  it("refuses one more, naming the line of the element past the limit", () => {
    const dir = projectWithElements(ownBlock(MAX_OWN_ELEMENTS + 1));
    const file = path.join(dir, RULES_DIR_NAME, "elements.yaml");
    const error = failureOf(() => withProjectRules(loadPack(REAL_PACK), dir));
    expect(error.file).toBe(file);
    expect(error.line).toBe(elementLine(file, `own.item${MAX_OWN_ELEMENTS}`));
    expect(error.message).toMatch(new RegExp(`at most ${MAX_OWN_ELEMENTS}`, "u"));
  });
});
