import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { contentHash } from "../src/approval/stamp.js";
import { FileError, parseStructured } from "../src/files.js";
import { loadPack } from "../src/pack/load.js";
import { RULES_DIR_NAME, withProjectRules } from "../src/pack/overlay.js";

const REAL_PACK = path.resolve(import.meta.dirname, "../../../packs/sa-commerce");
const FILE = "rules/project.price.yaml";
const created: string[] = [];

afterEach(() => {
  for (const dir of created.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

/** The rule's lines by key, so a test can write them in any order. */
const BLOCKS: Record<string, string> = {
  id: "id: project.price\n",
  title: "title:\n  ar: قاعدة مشروع\n  en: Project price\n",
  needs: "needs: [checkout.total]\n",
  measure: "measure: checkout.total\n",
  expect: "expect:\n  at_least: 0\n",
  severity: "severity: advice\n",
};
const ORDER = ["id", "title", "needs", "measure", "expect", "severity"];
const PROPOSED =
  "proposed_by:\n  model: claude-haiku-5-5\n  interface: messages\n  on: 2026-12-07\n  from:\n    report: null\n    pictures: []\n";
const REGRESSION = "regression:\n  from: F-12\n  bug_present: true\n  on: 2026-12-07\n";

function ruleText(
  options: {
    order?: string[];
    proposed?: boolean;
    extra?: string;
    body?: Record<string, string>;
  } = {},
): string {
  const blocks = { ...BLOCKS, ...(options.body ?? {}) };
  const head = (options.order ?? ORDER).map((key) => blocks[key]).join("");
  return `${head}${options.proposed === false ? "" : PROPOSED}${options.extra ?? ""}`;
}

/** The stamp a reviewer writes once the rule is read: the hash of the rule as it stands, without its meta. */
function stamped(text: string, on = "2026-12-07"): string {
  const hash = contentHash(parseStructured(FILE, text).data, ["regression", "approved"]);
  return `${text}approved:\n  on: ${on}\n  hash: ${hash}\n`;
}

function projectWith(text: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-approval-"));
  created.push(dir);
  const target = path.join(dir, RULES_DIR_NAME, "rules", "project.price.yaml");
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, text);
  return dir;
}

function overlayError(text: string): FileError {
  try {
    withProjectRules(loadPack(REAL_PACK), projectWith(text));
  } catch (error) {
    expect(error).toBeInstanceOf(FileError);
    return error as FileError;
  }
  throw new Error("The rule loaded, but it should have been refused");
}

function loadsAs(text: string): string[] {
  return withProjectRules(loadPack(REAL_PACK), projectWith(text))
    .rules.filter((rule) => rule.origin === "project")
    .map((rule) => rule.id);
}

describe("a rule proposed with a model's help", () => {
  it("is refused with no stamp, saying how to approve it", () => {
    const error = overlayError(ruleText());
    expect(error.message).toMatch(/not approved/u);
    expect(error.message).toMatch(/meyar rules approve project\.price/u);
    expect(error.line).toBeGreaterThan(0);
  });

  it("loads with a stamp whose hash is the rule's content hash", () => {
    expect(loadsAs(stamped(ruleText()))).toEqual(["project.price"]);
  });

  it.each([
    ["expect value", { expect: "expect:\n  at_least: 1\n" }],
    ["severity", { severity: "severity: blocker\n" }],
    ["title word", { title: "title:\n  ar: قاعدة مشروع\n  en: Project prices\n" }],
  ])("is refused as changed after one edit of the %s", (_label, body) => {
    // The stamp is the one the rule had before the edit; only the rule's own lines change.
    const stamp = stamped(ruleText()).slice(ruleText().length);
    const error = overlayError(ruleText({ body }) + stamp);
    expect(error.message).toMatch(/changed after it was approved/u);
    expect(error.message).toMatch(/meyar rules approve project\.price/u);
  });

  it("stays approved when only the key order changes", () => {
    const reordered = ["severity", "expect", "measure", "needs", "title", "id"];
    const stampOfOrdinary = stamped(ruleText());
    const approvedOrder = stampOfOrdinary.slice(ruleText().length);
    expect(loadsAs(ruleText({ order: reordered }) + approvedOrder)).toEqual(["project.price"]);
  });

  it("stays approved when regression.bug_present is flipped", () => {
    const approved = stamped(ruleText());
    const withBug = approved.replace("approved:", `${REGRESSION}approved:`);
    expect(loadsAs(withBug)).toEqual(["project.price"]);
    expect(loadsAs(withBug.replace("bug_present: true", "bug_present: false"))).toEqual([
      "project.price",
    ]);
  });

  it("stays approved when regression is added after the stamp", () => {
    const approved = stamped(ruleText());
    expect(loadsAs(approved.replace("approved:", `${REGRESSION}approved:`))).toEqual([
      "project.price",
    ]);
  });

  it("refuses a stamp with a malformed hash, naming the file", () => {
    const text = `${ruleText()}approved:\n  on: 2026-12-07\n  hash: sha256:not-a-hash\n`;
    const error = overlayError(text);
    expect(error.file).toMatch(/project\.price\.yaml$/u);
    expect(error.message).toMatch(/approved\.hash/u);
  });
});

describe("a rule the developer wrote", () => {
  it("runs without a stamp", () => {
    expect(loadsAs(ruleText({ proposed: false }))).toEqual(["project.price"]);
  });

  it("ignores a stamp on it", () => {
    const text = ruleText({
      proposed: false,
      extra: `approved:\n  on: 2026-12-07\n  hash: sha256:${"0".repeat(64)}\n`,
    });
    expect(loadsAs(text)).toEqual(["project.price"]);
  });
});

describe("the bundled packs never carry the project meta", () => {
  const packWith = (key: string) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-bundled-"));
    created.push(dir);
    fs.cpSync(REAL_PACK, dir, { recursive: true });
    const file = path.join(dir, "rules", "checkout.vat.yaml");
    const text = fs.readFileSync(file, "utf8");
    const addition =
      key === "proposed_by"
        ? PROPOSED
        : key === "regression"
          ? REGRESSION
          : `approved:\n  on: 2026-12-07\n  hash: sha256:${"0".repeat(64)}\n`;
    fs.writeFileSync(file, `${text}${addition}`);
    return dir;
  };

  it.each(["proposed_by", "regression", "approved"])("refuses %s in a pack rule file", (key) => {
    const dir = packWith(key);
    try {
      loadPack(dir);
    } catch (error) {
      expect(error).toBeInstanceOf(FileError);
      const found = error as FileError;
      expect(found.file).toBe(path.join(dir, "rules", "checkout.vat.yaml"));
      expect(found.message).toMatch(new RegExp(`${key}.*meyar-rules/`, "u"));
      expect(found.line).toBeGreaterThan(0);
      return;
    }
    throw new Error(`The pack loaded with ${key}, but it should have been refused`);
  });
});
