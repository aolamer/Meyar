import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// Spec 010 (FR-066, FR-084, the import table of plan.md "Structure Decision"): a session that keeps its network at the
// payment step is asked for by name, and only watch/ and orders/ ask for it. Only they may hand a window over. And the
// import table holds: watch/ is imported by the command line and orders/, and imports neither the gate, the runner nor
// entry/; orders/ is imported by the command line and orders/ only, and imports neither setup/, explore/ nor research/.

const SRC_DIR = fileURLToPath(new URL("../src", import.meta.url));

// The two files that define `keep` and `handOver`: they may hold the name, and no other file may.
const DEFINING_FILES: Readonly<Record<string, string>> = {
  "safety/request-filter.ts":
    "the AtPayment type and the check of the options (assertAtPaymentOptions)",
  "browser/session.ts": "the atPayment option, the handover and its check",
};
const KEEP_OWNERS = ["watch/", "orders/"] as const;
const HANDOVER_OWNERS = ["watch/", "orders/"] as const;
// Files that may import watch/ or orders/: the command line, and the owners themselves. No tools door exists yet, so the
// tools import nothing from orders/ until it does, and then it is named here.
const WATCH_IMPORTERS = ["cli/", "orders/", "watch/"] as const;
const ORDERS_IMPORTERS = ["cli/", "orders/"] as const;
// The gate and the runner: the files that drive a run. The types of a run's report (run/types.ts) are not forbidden.
const WATCH_FORBIDDEN = ["entry/"] as const;
const WATCH_FORBIDDEN_FILES = ["safety/gate.ts", "run/run.ts", "run/runner.ts"] as const;
const ORDERS_FORBIDDEN = ["setup/", "explore/", "research/"] as const;

// Matches `import … from "x"`, `export … from "x"`, `import "x"` and `import("x")`, as setup-boundary.test.ts does.
const IMPORT_RE =
  /\b(import|export)\s+(type\s+)?(?:[^;'"`]*?\bfrom\s*)?["']([^"']+)["']|\bimport\s*\(\s*["']([^"']+)["']\s*\)/g;
// A `keep` written as a value: a quoted word, not the word in a comment.
const KEEP_VALUE_RE = /["']keep["']/u;
// A call of the handover: `.handOver(` on any value.
const HANDOVER_CALL_RE = /\.handOver\s*\(/u;

export interface Violation {
  readonly file: string;
  readonly rule: string;
}

/** The import targets of a file, relative to src; a package or a path out of src is dropped. */
export function importsOf(file: string, source: string): string[] {
  const targets: string[] = [];
  for (const match of source.matchAll(IMPORT_RE)) {
    const specifier = match[3] ?? match[4];
    if (specifier === undefined || !specifier.startsWith(".")) continue;
    const resolved = path.posix.normalize(path.posix.join(path.posix.dirname(file), specifier));
    if (resolved.startsWith("..")) continue;
    targets.push(resolved.replace(/\.js$/u, ".ts"));
  }
  return targets;
}

/** Every rule the files break, given each file's path (relative to src) and its text. Pure, so a planted text can test it. */
export function violationsOf(files: ReadonlyMap<string, string>): Violation[] {
  const found: Violation[] = [];
  const inOwners = (file: string, owners: readonly string[]): boolean =>
    owners.some((owner) => file.startsWith(owner));
  for (const [file, source] of files) {
    const isDefining = Object.hasOwn(DEFINING_FILES, file);
    const mayKeep = isDefining || inOwners(file, KEEP_OWNERS);
    if (!mayKeep && KEEP_VALUE_RE.test(source)) {
      found.push({
        file,
        rule: 'asks for the network kept at the payment step ("keep") outside watch/ and orders/',
      });
    }
    const mayHandOver = isDefining || inOwners(file, HANDOVER_OWNERS);
    if (!mayHandOver && HANDOVER_CALL_RE.test(source)) {
      found.push({ file, rule: "calls handOver outside watch/ and orders/" });
    }
    for (const target of importsOf(file, source)) {
      if (inOwners(target, ["watch/"]) && !inOwners(file, WATCH_IMPORTERS)) {
        found.push({
          file,
          rule: `imports ${target}, which only the command line and orders/ may import`,
        });
      }
      if (inOwners(target, ["orders/"]) && !inOwners(file, ORDERS_IMPORTERS)) {
        found.push({
          file,
          rule: `imports ${target}, which only the command line and orders/ may import`,
        });
      }
    }
    if (inOwners(file, ["watch/"])) {
      for (const target of importsOf(file, source)) {
        if (
          inOwners(target, WATCH_FORBIDDEN) ||
          WATCH_FORBIDDEN_FILES.some((file) => file === target)
        ) {
          found.push({ file, rule: `watch/ imports ${target}, which it never imports` });
        }
      }
    }
    if (inOwners(file, ["orders/"])) {
      for (const target of importsOf(file, source)) {
        if (inOwners(target, ORDERS_FORBIDDEN)) {
          found.push({ file, rule: `orders/ imports ${target}, which it never imports` });
        }
      }
    }
  }
  return found;
}

/** The text of every .ts file under src, keyed by its path relative to src. */
function realFiles(): Map<string, string> {
  const files = new Map<string, string>();
  const walk = (dir: string): void => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name.endsWith(".ts")) {
        const rel = path.relative(SRC_DIR, full).split(path.sep).join("/");
        files.set(rel, fs.readFileSync(full, "utf8"));
      }
    }
  };
  walk(SRC_DIR);
  return files;
}

describe("the files that may ask for the network to stay open at the payment step", () => {
  it("are only watch/ and orders/, and the two files that define the name", () => {
    const names = Object.keys(DEFINING_FILES);
    expect(names.every((file) => fs.existsSync(path.join(SRC_DIR, file)))).toBe(true);
    expect(violationsOf(realFiles()).filter((v) => v.rule.includes("keep"))).toEqual([]);
  });

  it("hold the import table for watch/ and orders/ in the real tree", () => {
    expect(violationsOf(realFiles())).toEqual([]);
  });

  it("catch a planted text of each kind", () => {
    const planted = (file: string, source: string): Violation[] =>
      violationsOf(new Map([[file, source]]));
    expect(planted("cli/run.ts", 'createBrowserSession({ atPayment: "keep" });')).not.toEqual([]);
    expect(planted("ai/agent.ts", "session.handOver();")).not.toEqual([]);
    expect(planted("cli/run.ts", 'import { x } from "../watch/session.js";')).toEqual([]);
    expect(planted("setup/tool.ts", 'import { y } from "../watch/session.js";')).not.toEqual([]);
    expect(planted("watch/session.ts", 'import { z } from "../entry/cover.js";')).not.toEqual([]);
    expect(planted("watch/session.ts", 'import { g } from "../safety/gate.js";')).not.toEqual([]);
    expect(planted("watch/session.ts", 'import { r } from "../run/runner.js";')).not.toEqual([]);
    expect(planted("watch/report.ts", 'import type { R } from "../run/types.js";')).toEqual([]);
    expect(planted("orders/list.ts", 'import { s } from "../setup/choice.js";')).not.toEqual([]);
    expect(planted("orders/list.ts", 'import { r } from "../research/visit.js";')).not.toEqual([]);
    expect(planted("watch/session.ts", 'const note = "keep the window";')).toEqual([]);
    expect(planted("watch/session.ts", 'const mode = "keep";')).toEqual([]);
    expect(
      planted("entry/cover.ts", "const forbidden = await import('../orders/list.js');"),
    ).not.toEqual([]);
  });
});
