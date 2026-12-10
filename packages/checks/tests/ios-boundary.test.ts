import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * The iOS boundary: the iOS stack is reached only from its own folder, from the iOS run file and from the command line,
 * so no other part of the engine can come to depend on the Simulator. Android's pure modules do not depend on iOS
 * either: the dependency runs one way, from iOS to Android. The iOS folder never imports Playwright, the browser
 * library. The walk reads the source as text, so it needs no Mac and no build.
 */

const SRC_DIR = fileURLToPath(new URL("../src", import.meta.url));
// The files and folders that may import from src/ios/.
const MAY_IMPORT_IOS = ["ios/", "run/ios.ts", "cli/"];
// The one exception, named: the config schema checks the names in `ios.url_schemes` with `ios/scheme.ts`, a pure module
// (no process, no file, no network, no import) that the real sink and the fake share. Nothing else of src/ios/ is
// reachable from the config.
const PURE_EXCEPTIONS: readonly { readonly file: string; readonly target: string }[] = [
  { file: "config/schema.ts", target: "ios/scheme.ts" },
];
const PLAYWRIGHT = /^(playwright|@playwright\/)/u;
// Matches `import … from "x"`, `export … from "x"`, `import "x"` and `import("x")`.
const IMPORT_RE =
  /\b(import|export)\s+(type\s+)?(?:[^;'"`]*?\bfrom\s*)?["']([^"']+)["']|\bimport\s*\(\s*["']([^"']+)["']\s*\)/gu;

/** Every `.ts` file under a folder, as POSIX paths relative to it. */
function sourceFiles(dir: string, prefix = ""): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const rel = prefix === "" ? entry.name : `${prefix}/${entry.name}`;
    if (entry.isDirectory()) return sourceFiles(path.join(dir, entry.name), rel);
    return entry.name.endsWith(".ts") ? [rel] : [];
  });
}

/** The specifiers a source file imports, in order. */
function specifiersOf(source: string): string[] {
  const out: string[] = [];
  for (const match of source.matchAll(IMPORT_RE)) {
    const specifier = match[3] ?? match[4];
    if (specifier !== undefined) out.push(specifier);
  }
  return out;
}

/**
 * The boundary rules for one source file. `file` is its POSIX path relative to src (for example `run/run.ts`); the
 * result lists each broken rule, empty when the file is clean.
 */
function violations(file: string, source: string): string[] {
  const out: string[] = [];
  for (const specifier of specifiersOf(source)) {
    if (specifier.startsWith(".")) {
      const target = path.posix.normalize(path.posix.join(path.posix.dirname(file), specifier));
      if (target.startsWith("..")) continue;
      const inIos = target.startsWith("ios/");
      const excepted = PURE_EXCEPTIONS.some(
        (exception) =>
          exception.file === file && target.replace(/\.js$/u, ".ts") === exception.target,
      );
      if (
        inIos &&
        !excepted &&
        !MAY_IMPORT_IOS.some((allowed) => file.startsWith(allowed) || file === allowed)
      ) {
        out.push(
          `${file} imports ${specifier}: only src/ios/, src/run/ios.ts and src/cli/ may import src/ios/`,
        );
      }
      if (inIos && file.startsWith("android/")) {
        out.push(`${file} imports ${specifier}: src/android/ may not depend on src/ios/`);
      }
    } else if (file.startsWith("ios/") && PLAYWRIGHT.test(specifier)) {
      out.push(`${file} imports ${specifier}: src/ios/ may not import Playwright`);
    }
  }
  return out;
}

describe("the iOS boundary in the source tree", () => {
  const files = sourceFiles(SRC_DIR);

  it("reads the whole source tree", () => {
    expect(files.length).toBeGreaterThan(100);
    expect(files).toContain("ios/sim.ts");
    expect(files).toContain("run/ios.ts");
  });

  it("lets only src/ios/, src/run/ios.ts and src/cli/ import src/ios/, keeps Android free of it, and keeps Playwright out of src/ios/", () => {
    const broken = files.flatMap((file) =>
      violations(file, fs.readFileSync(path.join(SRC_DIR, file), "utf8")),
    );
    expect(broken).toEqual([]);
  });
});

describe("the boundary rules catch what they name", () => {
  it("flags an import of src/ios/ from the run engine and from Android", () => {
    expect(violations("run/run.ts", `import { x } from "../ios/types.js";`)).toHaveLength(1);
    expect(violations("android/device.ts", `export * from "../ios/sim.js";`)).toHaveLength(2);
  });

  it("flags a dynamic import of src/ios/ from outside the iOS boundary", () => {
    expect(
      violations("browser/session.ts", `const m = await import("../ios/sim.js");`),
    ).toHaveLength(1);
  });

  it("allows the config schema to import the pure scheme module and nothing else of src/ios/", () => {
    expect(violations("config/schema.ts", `import { v } from "../ios/scheme.js";`)).toEqual([]);
    expect(violations("config/schema.ts", `import { v } from "../ios/sim.js";`)).toHaveLength(1);
    expect(violations("config/load.ts", `import { v } from "../ios/scheme.js";`)).toHaveLength(1);
  });

  it("allows the iOS folder, the iOS run file and the command line to import src/ios/", () => {
    expect(violations("ios/session.ts", `import { x } from "./types.js";`)).toEqual([]);
    expect(violations("run/ios.ts", `import { x } from "../ios/sim.js";`)).toEqual([]);
    expect(violations("cli/main.ts", `import { x } from "../ios/types.js";`)).toEqual([]);
  });

  it("flags Playwright imported by src/ios/, and not by other folders", () => {
    expect(violations("ios/tree.ts", `import { chromium } from "playwright";`)).toHaveLength(1);
    expect(violations("ios/tree.ts", `import type { Page } from "playwright/test";`)).toHaveLength(
      1,
    );
    expect(violations("browser/session.ts", `import { chromium } from "playwright";`)).toEqual([]);
  });
});
