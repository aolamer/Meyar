import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";

/**
 * The project's own iOS workflow (`.github/workflows/ios.yml`) holds three promises that a later edit could break
 * without any other test noticing: nothing built is uploaded, every Xcode build signs nothing, and no secret is read.
 * The workflow is read as text and as YAML, so these checks need no Mac.
 */

const ROOT = path.resolve(import.meta.dirname, "../../..");
const WORKFLOW = path.join(ROOT, ".github", "workflows", "ios.yml");

/** A built app, a test bundle, a test run file, a result bundle, or a derived-data folder, in an upload path. */
const BUILT_PRODUCT =
  /\.(app|xctest|xctestrun|xcresult)\b|derived[-_]?data|(^|[\s/])build(\/|\s|$)/iu;
const XCODE_BUILD = /xcodebuild\s+(build|build-for-testing|test)\b/u;

const text = fs.readFileSync(WORKFLOW, "utf8");

interface Step {
  readonly uses?: string;
  readonly with?: { readonly path?: unknown };
}

const steps = Object.values(
  (parse(text) as { jobs: Record<string, { steps: Step[] }> }).jobs,
).flatMap((job) => job.steps);

/** The command that starts at `start` and runs on, line after line, while each line ends with a backslash. */
function commandAt(lines: readonly string[], start: number): string {
  const out: string[] = [];
  for (let i = start; i < lines.length; i++) {
    const line = lines[i] ?? "";
    out.push(line);
    if (!line.trimEnd().endsWith("\\")) break;
  }
  return out.join("\n");
}

describe("the iOS workflow uploads only text and reports", () => {
  it("uploads no built app, test bundle, test run file, result bundle or derived-data folder", () => {
    const uploads = steps.filter((step) => step.uses?.startsWith("actions/upload-artifact"));
    expect(uploads.length).toBeGreaterThan(0);
    for (const upload of uploads) {
      const paths = String(upload.with?.path ?? "").split("\n");
      for (const entry of paths) {
        expect(entry, entry).not.toMatch(BUILT_PRODUCT);
      }
    }
  });
});

describe("the iOS workflow never signs", () => {
  it("passes CODE_SIGNING_ALLOWED=NO to every xcodebuild that builds or tests", () => {
    const lines = text.split("\n");
    const starts = lines.flatMap((line, index) => (XCODE_BUILD.test(line) ? [index] : []));
    expect(starts.length).toBeGreaterThanOrEqual(2);
    for (const start of starts) {
      expect(commandAt(lines, start), `line ${start + 1}`).toContain("CODE_SIGNING_ALLOWED=NO");
    }
  });
});

describe("the iOS workflow holds no secret", () => {
  it("reads no secrets context, so no credential reaches a run of it", () => {
    expect(text).not.toMatch(/\bsecrets\./u);
  });
});
