import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { resolveProject } from "../src/cli/resolve.js";
import { FileError } from "../src/files.js";
import { loadPack } from "../src/pack/load.js";
import { RULES_DIR_NAME, withProjectRules } from "../src/pack/overlay.js";

const REAL_PACK = path.resolve(import.meta.dirname, "../../../packs/sa-commerce");
const created: string[] = [];

afterEach(() => {
  for (const dir of created.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

function tempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-overlay-"));
  created.push(dir);
  return dir;
}

/** A project folder whose meyar-rules/ holds the given files (path relative to meyar-rules/ => text). */
function project(files: Record<string, string>): string {
  const dir = tempDir();
  for (const [name, content] of Object.entries(files)) {
    const target = path.join(dir, RULES_DIR_NAME, name);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, content);
  }
  return dir;
}

function failure(dir: string): FileError {
  try {
    withProjectRules(loadPack(REAL_PACK), dir);
  } catch (error) {
    expect(error).toBeInstanceOf(FileError);
    return error as FileError;
  }
  throw new Error("The overlay loaded, but it should have been refused");
}

const RULE = (id: string, element = "checkout.total", extra = "") =>
  `id: ${id}
title:
  ar: قاعدة مشروع
  en: Project rule
needs: [${element}]
measure: ${element}
expect:
  at_least: 0
severity: advice
${extra}`;

const ELEMENTS = (body: string) => `version: 1
elements:
${body}`;

const SHIPPING_ELEMENT = `  project.shipping:
    type: money
    label_any: [shipping]
`;

describe("no meyar-rules folder", () => {
  it("returns the very same pack object", () => {
    const pack = loadPack(REAL_PACK);
    expect(withProjectRules(pack, tempDir())).toBe(pack);
  });

  it("leaves a bundled pack through resolveProject with the same rules", () => {
    const expected = loadPack(REAL_PACK).rules.map((rule) => rule.id);
    const resolved = resolveProject(
      { config: null, pack: REAL_PACK, countries: null, stage: null, flags: [] },
      tempDir(),
    );
    expect(resolved.pack.rules.map((rule) => rule.id)).toEqual(expected);
    expect(resolved.pack.rules.every((rule) => rule.origin === "pack")).toBe(true);
  });
});

describe("a valid overlay", () => {
  it("loads a rule after the pack's rules, as a project rule, with its regression read", () => {
    const dir = project({
      "rules/project.price.yaml": RULE(
        "project.price",
        "checkout.total",
        "regression:\n  from: F-12\n  bug_present: true\n  on: 2026-12-07\n",
      ),
    });
    const pack = loadPack(REAL_PACK);
    const merged = withProjectRules(pack, dir);
    const last = merged.rules[merged.rules.length - 1];
    expect(merged.rules.slice(0, pack.rules.length)).toEqual(pack.rules);
    expect(last?.id).toBe("project.price");
    expect(last?.origin).toBe("project");
    expect(last?.regression).toEqual({ from: "F-12", bugPresent: true, on: "2026-12-07" });
    expect(pack.rules.every((rule) => rule.regression === null)).toBe(true);
  });

  it("reads rules in name order", () => {
    const dir = project({
      "rules/project.b.yaml": RULE("project.b"),
      "rules/project.a.yaml": RULE("project.a"),
    });
    const ids = withProjectRules(loadPack(REAL_PACK), dir)
      .rules.slice(-2)
      .map((rule) => rule.id);
    expect(ids).toEqual(["project.a", "project.b"]);
  });

  it("adds an element in elements.yaml that a rule uses", () => {
    const dir = project({
      "elements.yaml": ELEMENTS(SHIPPING_ELEMENT),
      "rules/project.shipping.yaml": RULE("project.shipping", "project.shipping"),
    });
    const merged = withProjectRules(loadPack(REAL_PACK), dir);
    expect(merged.elements.has("project.shipping")).toBe(true);
    expect(merged.elements.has("checkout.total")).toBe(true);
    expect(merged.rules.some((rule) => rule.id === "project.shipping")).toBe(true);
  });

  it("is fine with an empty meyar-rules folder", () => {
    const dir = tempDir();
    fs.mkdirSync(path.join(dir, RULES_DIR_NAME));
    const pack = loadPack(REAL_PACK);
    const merged = withProjectRules(pack, dir);
    expect(merged.rules.map((rule) => rule.id)).toEqual(pack.rules.map((rule) => rule.id));
  });
});

describe("a refused overlay names the overlay file", () => {
  it("refuses a rule id the pack already has, naming the pack's file", () => {
    const dir = project({ "rules/checkout.vat.yaml": RULE("checkout.vat") });
    const error = failure(dir);
    expect(error.file).toBe(path.join(dir, RULES_DIR_NAME, "rules", "checkout.vat.yaml"));
    expect(error.message).toMatch(/already defined in .*checkout\.vat\.yaml/u);
  });

  it("refuses an overlay element with a pack element's id", () => {
    const dir = project({
      "elements.yaml": ELEMENTS("  checkout.total:\n    type: money\n    label_any: [total]\n"),
    });
    const error = failure(dir);
    expect(error.file).toBe(path.join(dir, RULES_DIR_NAME, "elements.yaml"));
    expect(error.message).toMatch(/checkout\.total/u);
  });

  it("refuses a rule that needs an element neither file defines", () => {
    const dir = project({
      "rules/project.ghost.yaml": RULE("project.ghost", "project.ghost"),
    });
    const error = failure(dir);
    expect(error.file).toBe(path.join(dir, RULES_DIR_NAME, "rules", "project.ghost.yaml"));
    expect(error.message).toMatch(/project\.ghost is not defined in elements\.yaml/u);
  });

  it("refuses an unknown measure", () => {
    const text = RULE("project.sparkle").replace(
      "measure: checkout.total",
      "measure:\n  element: checkout.total\n  as: sparkle",
    );
    const error = failure(project({ "rules/project.sparkle.yaml": text }));
    expect(error.message).toMatch(/sparkle|as/u);
  });

  it("refuses a rule file directly in meyar-rules/, saying to use rules/", () => {
    const error = failure(project({ "project.price.yaml": RULE("project.price") }));
    expect(error.message).toMatch(/rules\//u);
  });

  it("refuses a non-yaml file in rules/", () => {
    const error = failure(project({ "rules/notes.txt": "hello" }));
    expect(error.message).toMatch(/\.yaml/u);
  });

  it("refuses a rule file named differently from its id", () => {
    const error = failure(project({ "rules/other.yaml": RULE("project.price") }));
    expect(error.message).toMatch(/named after the rule: project\.price\.yaml/u);
  });

  it("refuses meyar-rules when it is a file, not a folder", () => {
    const dir = tempDir();
    fs.writeFileSync(path.join(dir, RULES_DIR_NAME), "not a folder");
    expect(() => withProjectRules(loadPack(REAL_PACK), dir)).toThrow(FileError);
  });
});

describe("resolveProject with an overlay", () => {
  it("throws before any browser when the overlay is bad", () => {
    const dir = project({ "rules/checkout.vat.yaml": RULE("checkout.vat") });
    expect(() =>
      resolveProject(
        { config: null, pack: REAL_PACK, countries: null, stage: null, flags: [] },
        dir,
      ),
    ).toThrow(FileError);
  });

  it("returns a pack whose rules include the overlay rule when the overlay is good", () => {
    const dir = project({ "rules/project.price.yaml": RULE("project.price") });
    const resolved = resolveProject(
      { config: null, pack: REAL_PACK, countries: null, stage: null, flags: [] },
      dir,
    );
    expect(resolved.pack.rules.map((rule) => rule.id)).toContain("project.price");
  });
});
