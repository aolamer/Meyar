import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { detectProject } from "../src/config/detect.js";

/**
 * The detection result's hasApp of contract production-runs.md section 7: true when the project
 * root holds an android/ or an ios/ directory. A plain directory check: no file is read.
 */

const created: string[] = [];
afterEach(() => {
  for (const dir of created.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});
function scratch(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-detect-app-"));
  created.push(dir);
  return dir;
}

describe("what init learns from a project: hasApp", () => {
  it("is true when the root holds an android/ directory", () => {
    const dir = scratch();
    fs.mkdirSync(path.join(dir, "android"));
    expect(detectProject(dir).hasApp).toBe(true);
  });

  it("is true when the root holds an ios/ directory", () => {
    const dir = scratch();
    fs.mkdirSync(path.join(dir, "ios"));
    expect(detectProject(dir).hasApp).toBe(true);
  });

  it("is true when the root holds both", () => {
    const dir = scratch();
    fs.mkdirSync(path.join(dir, "android"));
    fs.mkdirSync(path.join(dir, "ios"));
    expect(detectProject(dir).hasApp).toBe(true);
  });

  it("is false when the root holds neither", () => {
    const dir = scratch();
    fs.mkdirSync(path.join(dir, "src"));
    fs.writeFileSync(path.join(dir, "a.ts"), "export const x = 1;\n");
    const found = detectProject(dir);
    expect(found.hasApp).toBe(false);
    expect(found.filesScanned).toBe(1);
  });

  it("a file named android or ios is not an app folder", () => {
    const dir = scratch();
    fs.writeFileSync(path.join(dir, "android"), "not a directory\n");
    fs.writeFileSync(path.join(dir, "ios"), "not a directory\n");
    expect(detectProject(dir).hasApp).toBe(false);
  });

  it("an android folder outside the root is not the project's app", () => {
    const dir = scratch();
    fs.mkdirSync(path.join(dir, "packages", "android"), { recursive: true });
    expect(detectProject(dir).hasApp).toBe(false);
  });
});
