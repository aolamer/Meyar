import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// The engine folders that src/ai and src/dashboard may not import from.
const ENGINE_LAYERS = ["browser", "android", "surface", "safety", "run", "scan", "static", "mcp"];
const SRC_DIR = fileURLToPath(new URL("../src", import.meta.url));
// The shape of report.json is the one thing a layer may take from run/, and only as a type.
// The two files that define the shapes of a run's results and of its path record: only their TYPES may cross the boundary (import type).
const ALLOWED_TYPE_ONLY_TARGETS: readonly string[] = ["run/types.js", "run/path.js"];
// run/scenario.ts is the one engine file whose VALUES src/ai may import: it parses and checks a journey (zod, a hash, no browser, no
// device, nothing that runs a step), which is how a proposed journey is checked by the very code that will later run it.
const ALLOWED_VALUE_TARGETS: readonly string[] = ["run/scenario.js"];
const HTTP_MODULES = ["node:http", "http", "node:https"];
// The one HTTP client of the engine: it talks to the helper on 127.0.0.1 inside the Simulator. It serves nothing, and
// ios-allowlist.test.ts pins it as the only file besides sim.ts that may open a connection.
const IOS_HELPER_CLIENT = "ios/helper-client.ts";
// The one proxy of the engine: a research visit's egress point (spec 011). It listens on 127.0.0.1 for the visit's own
// browser, asks for the visit's token and closes with the visit; research-egress.test.ts pins all three.
const EGRESS_POINT = "research/egress.ts";
const CHILD_PROCESS_MODULES = ["node:child_process", "child_process"];
const FETCH_CALL = /(?<![.\w$])fetch\s*\(/;
// Matches `import … from "x"`, `export … from "x"`, `import "x"` and `import("x")`.
const IMPORT_RE =
  /\b(import|export)\s+(type\s+)?(?:[^;'"`]*?\bfrom\s*)?["']([^"']+)["']|\bimport\s*\(\s*["']([^"']+)["']\s*\)/g;

interface ImportRef {
  specifier: string;
  typeOnly: boolean;
}

/** The imports a source file makes, with whether each one is type-only. */
function importsOf(source: string): ImportRef[] {
  const refs: ImportRef[] = [];
  for (const match of source.matchAll(IMPORT_RE)) {
    const specifier = match[3] ?? match[4];
    if (specifier === undefined) continue;
    refs.push({ specifier, typeOnly: match[2] !== undefined });
  }
  return refs;
}

/** The first folder of a path relative to src (the whole name for a file at the root). */
function folderOf(relPath: string): string {
  return relPath.split("/")[0] ?? relPath;
}

/** Resolves a relative import against the importing file, as a path relative to src; undefined if it leaves src. */
function resolveInSrc(file: string, specifier: string): string | undefined {
  if (!specifier.startsWith(".")) return undefined;
  const resolved = path.posix.normalize(path.posix.join(path.posix.dirname(file), specifier));
  return resolved.startsWith("..") ? undefined : resolved;
}

/**
 * The boundary rules for one source file. `file` is its POSIX path relative to src
 * (for example `ai/client/http.ts`); the result lists each broken rule, empty when clean.
 */
function violations(file: string, source: string): string[] {
  const out: string[] = [];
  const top = folderOf(file);

  for (const imp of importsOf(source)) {
    const target = resolveInSrc(file, imp.specifier);
    if (target !== undefined) {
      const targetTop = folderOf(target);
      const typeOnlyException = imp.typeOnly && ALLOWED_TYPE_ONLY_TARGETS.includes(target);
      const valueException = top === "ai" && ALLOWED_VALUE_TARGETS.includes(target);
      if (
        top === "ai" &&
        ENGINE_LAYERS.includes(targetTop) &&
        !typeOnlyException &&
        !valueException
      ) {
        out.push(`${file} imports ${imp.specifier}: src/ai must not import ${targetTop}/`);
      }
      if (top === "dashboard" && ENGINE_LAYERS.includes(targetTop) && !typeOnlyException) {
        out.push(`${file} imports ${imp.specifier}: src/dashboard must not import ${targetTop}/`);
      }
      if (targetTop === "ai" && top !== "ai" && top !== "cli") {
        out.push(`${file} imports ${imp.specifier}: only src/ai and src/cli may import src/ai`);
      }
      if (targetTop === "dashboard" && top !== "dashboard" && top !== "cli") {
        out.push(
          `${file} imports ${imp.specifier}: only src/dashboard and src/cli may import src/dashboard`,
        );
      }
    }

    if (
      HTTP_MODULES.includes(imp.specifier) &&
      top !== "dashboard" &&
      file !== IOS_HELPER_CLIENT &&
      file !== EGRESS_POINT
    ) {
      out.push(`${file} imports ${imp.specifier}: HTTP servers live only under src/dashboard`);
    }
    if (CHILD_PROCESS_MODULES.includes(imp.specifier) && (top === "ai" || top === "dashboard")) {
      out.push(
        `${file} imports ${imp.specifier}: no child processes under src/ai or src/dashboard`,
      );
    }
  }

  // The page script runs in the browser and reads only its own server; dashboard-offline.test.ts pins its one call to a GET of a path.
  const fetchAllowed =
    file.startsWith("ai/client/") || file === "static/fetch.ts" || file === "dashboard/ui/app.ts";
  if (!fetchAllowed) {
    const lines = source.split("\n");
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i] ?? "";
      const trimmed = line.trimStart();
      if (trimmed.startsWith("//") || trimmed.startsWith("*")) continue;
      if (FETCH_CALL.test(line)) {
        out.push(
          `${file}:${i + 1} calls fetch(): only src/ai/client, src/static/fetch.ts and the dashboard page script may`,
        );
      }
    }
  }

  return out;
}

function walk(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return walk(full);
    return entry.name.endsWith(".ts") ? [full] : [];
  });
}

describe("ai boundary: the rules catch what they must", () => {
  it("reports an src/ai file importing an engine folder", () => {
    expect(violations("ai/x.ts", `import { y } from "../browser/session.js";`)).toHaveLength(1);
    expect(violations("ai/x.ts", `export { a } from "../scan/x.js";`)).toHaveLength(1);
    expect(violations("ai/x.ts", `const m = await import("../mcp/server.js");`)).toHaveLength(1);
  });

  it("allows a type-only import of run/types.js from src/ai", () => {
    expect(violations("ai/x.ts", `import type { Report } from "../run/types.js";`)).toEqual([]);
  });

  it("allows src/ai to import the values of run/scenario.js, and no other run/ file", () => {
    expect(violations("ai/x.ts", `import { parseScenarios } from "../run/scenario.js";`)).toEqual(
      [],
    );
    expect(violations("ai/x.ts", `import { run } from "../run/runner.js";`)).toHaveLength(1);
    expect(
      violations("dashboard/x.ts", `import { parseScenarios } from "../run/scenario.js";`),
    ).toHaveLength(1);
  });

  it("reports a value import of run/types.js from src/ai", () => {
    expect(violations("ai/x.ts", `import { isReport } from "../run/types.js";`)).toHaveLength(1);
  });

  it("reports a file outside src/ai and src/cli importing src/ai", () => {
    expect(violations("report/x.ts", `import { z } from "../ai/x.js";`)).toHaveLength(1);
  });

  it("allows src/cli importing src/ai", () => {
    expect(violations("cli/x.ts", `import { z } from "../ai/x.js";`)).toEqual([]);
  });

  it("reports a file outside src/dashboard and src/cli importing src/dashboard", () => {
    expect(violations("report/x.ts", `import { app } from "../dashboard/ui/app.js";`)).toHaveLength(
      1,
    );
  });

  it("reports fetch() outside the allowed files", () => {
    expect(violations("run/x.ts", `const r = await fetch(url);`)).toHaveLength(1);
  });

  it("allows fetch() in the dashboard page script and nowhere else in src/dashboard", () => {
    expect(violations("dashboard/ui/app.ts", `const r = await fetch(url);`)).toEqual([]);
    expect(violations("dashboard/server.ts", `const r = await fetch(url);`)).toHaveLength(1);
  });

  it("allows fetch() in src/static/fetch.ts and src/ai/client", () => {
    expect(violations("static/fetch.ts", `response = await fetch(url, {`)).toEqual([]);
    expect(violations("ai/client/http.ts", `const r = await fetch(url);`)).toEqual([]);
  });

  it("ignores fetch() in a comment line and a .fetch() method", () => {
    expect(violations("ai/x.ts", `// call fetch(url) later`)).toEqual([]);
    expect(violations("ai/x.ts", ` * fetch(url) is described here`)).toEqual([]);
    expect(violations("run/x.ts", `page.fetch(x);`)).toEqual([]);
  });

  it("reports an http import outside src/dashboard and allows it inside", () => {
    expect(violations("run/x.ts", `import http from "node:http";`)).toHaveLength(1);
    expect(violations("dashboard/server.ts", `import http from "node:http";`)).toEqual([]);
    expect(violations("ios/helper-client.ts", `import http from "node:http";`)).toEqual([]);
    expect(violations("ios/sim.ts", `import http from "node:http";`)).toHaveLength(1);
    expect(violations("research/egress.ts", `import http from "node:http";`)).toEqual([]);
    expect(violations("research/visit.ts", `import http from "node:http";`)).toHaveLength(1);
  });

  it("reports child_process under src/ai and src/dashboard only", () => {
    expect(violations("ai/x.ts", `import { spawn } from "node:child_process";`)).toHaveLength(1);
    expect(
      violations("dashboard/x.ts", `import { spawn } from "node:child_process";`),
    ).toHaveLength(1);
    expect(violations("android/adb.ts", `import { spawn } from "node:child_process";`)).toEqual([]);
  });

  it("reports src/dashboard importing an engine folder but allows report/ and type-only run/types", () => {
    expect(violations("dashboard/x.ts", `import { a } from "../browser/x.js";`)).toHaveLength(1);
    expect(violations("dashboard/x.ts", `import { a } from "../report/x.js";`)).toEqual([]);
    expect(violations("dashboard/x.ts", `import type { R } from "../run/types.js";`)).toEqual([]);
    expect(violations("dashboard/x.ts", `import type { P } from "../run/path.js";`)).toEqual([]);
    // A value import of the same files, or any other run file, is still a violation.
    expect(
      violations("dashboard/x.ts", `import { parsePathRecord } from "../run/path.js";`),
    ).toHaveLength(1);
    expect(violations("dashboard/x.ts", `import type { R } from "../run/runner.js";`)).toHaveLength(
      1,
    );
  });
});

describe("ai boundary: the real tree", () => {
  it("has no boundary violation under packages/checks/src", () => {
    const files = walk(SRC_DIR);
    expect(files.length).toBeGreaterThan(0);
    const found = files.flatMap((abs) => {
      const rel = path.relative(SRC_DIR, abs).split(path.sep).join("/");
      return violations(rel, fs.readFileSync(abs, "utf8"));
    });
    expect(found).toEqual([]);
  });
});
