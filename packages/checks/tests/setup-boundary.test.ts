import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// Spec 010, FR-036: a run consults no agent and no model, so no file of run/ may load setup/ (the agent's
// picks, the proposal and the accept step). setup/ may not load src/ai either.
const SRC_DIR = fileURLToPath(new URL("../src", import.meta.url));
const MAIN_FILE = "cli/main.ts";

// Matches `import … from "x"`, `export … from "x"`, `import "x"` and `import("x")`, as ai-boundary.test.ts does.
const IMPORT_RE =
  /\b(import|export)\s+(type\s+)?(?:[^;'"`]*?\bfrom\s*)?["']([^"']+)["']|\bimport\s*\(\s*["']([^"']+)["']\s*\)/g;

interface Edge {
  readonly to: string;
  readonly typeOnly: boolean;
}

/** The import edges of one file, as paths relative to src; an import that leaves src or is a package is dropped. */
function edgesOf(file: string, source: string): Edge[] {
  const edges: Edge[] = [];
  for (const match of source.matchAll(IMPORT_RE)) {
    const specifier = match[3] ?? match[4];
    if (specifier === undefined || !specifier.startsWith(".")) continue;
    const resolved = path.posix.normalize(path.posix.join(path.posix.dirname(file), specifier));
    if (resolved.startsWith("..")) continue;
    edges.push({ to: resolved.replace(/\.js$/u, ".ts"), typeOnly: match[2] !== undefined });
  }
  return edges;
}

/** Every file reachable from the roots, each with the file it was first reached from (null for a root). */
function reachable(
  graph: ReadonlyMap<string, readonly Edge[]>,
  roots: readonly string[],
): Map<string, string | null> {
  const seen = new Map<string, string | null>();
  const queue: Array<[string, string | null]> = roots.map((root) => [root, null]);
  for (let next = queue.shift(); next !== undefined; next = queue.shift()) {
    const [file, from] = next;
    if (seen.has(file)) continue;
    seen.set(file, from);
    for (const edge of graph.get(file) ?? []) queue.push([edge.to, file]);
  }
  return seen;
}

/** The chain of files from a root down to the given file, as the first reach found it. */
function chainTo(reached: ReadonlyMap<string, string | null>, file: string): string[] {
  const chain: string[] = [];
  let at: string | null | undefined = file;
  while (at !== null && at !== undefined) {
    chain.unshift(at);
    at = reached.get(at);
  }
  return chain;
}

/** The files of the real tree, as paths relative to src, with the edges each one makes. */
function realGraph(): Map<string, Edge[]> {
  const graph = new Map<string, Edge[]>();
  const walk = (dir: string): void => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name.endsWith(".ts")) {
        const rel = path.relative(SRC_DIR, full).split(path.sep).join("/");
        graph.set(rel, edgesOf(rel, fs.readFileSync(full, "utf8")));
      }
    }
  };
  walk(SRC_DIR);
  return graph;
}

/**
 * The rule as one function, so the self-check below runs the same code on a made-up graph: a run/ file that
 * reaches setup/ is a violation, and so is a setup/ file that reaches src/ai. Returns the chains found.
 */
function violationsIn(
  graph: ReadonlyMap<string, readonly Edge[]>,
  runRoots: readonly string[],
): string[] {
  const out: string[] = [];
  const runFiles = [...graph.keys()].filter((file) => file.startsWith("run/"));
  for (const file of runFiles) {
    const reached = reachable(graph, [file]);
    for (const target of reached.keys()) {
      if (target.startsWith("setup/")) {
        out.push(`run/ ${chainTo(reached, target).join(" -> ")}`);
        break;
      }
    }
  }
  for (const file of [...graph.keys()].filter((item) => item.startsWith("setup/"))) {
    const reached = reachable(graph, [file]);
    for (const target of reached.keys()) {
      if (target.startsWith("ai/")) out.push(`setup/ ${chainTo(reached, target).join(" -> ")}`);
    }
  }
  // The run path from the command line: each run/ file it loads must not load setup/ either.
  const fromMain = reachable(graph, runRoots);
  for (const file of fromMain.keys()) {
    if (!file.startsWith("run/")) continue;
    const reached = reachable(graph, [file]);
    for (const target of reached.keys()) {
      if (target.startsWith("setup/"))
        out.push(`run/ from main ${chainTo(reached, target).join(" -> ")}`);
    }
  }
  return out;
}

/** The graph as a list of edges per file, for the self-check. */
function fakeGraph(edges: Record<string, readonly string[]>): Map<string, Edge[]> {
  return new Map(
    Object.entries(edges).map(([file, targets]) => [
      file,
      targets.map((to) => ({ to, typeOnly: false })),
    ]),
  );
}

describe("setup boundary: the rule catches the edge it must", () => {
  it("reports a run/ file that reaches setup/ through another file", () => {
    const graph = fakeGraph({
      "run/runner.ts": ["run/helpers.ts"],
      "run/helpers.ts": ["setup/picks.ts"],
      "setup/picks.ts": [],
    });
    // run/helpers.ts reaches setup/ directly, so it is reported too; the chain through runner.ts is the one under test.
    expect(violationsIn(graph, [])).toContain(
      "run/ run/runner.ts -> run/helpers.ts -> setup/picks.ts",
    );
  });

  it("reports a setup/ file that reaches src/ai", () => {
    const graph = fakeGraph({
      "setup/propose.ts": ["ai/client/client.ts"],
      "ai/client/client.ts": [],
    });
    expect(violationsIn(graph, [])).toEqual(["setup/ setup/propose.ts -> ai/client/client.ts"]);
  });

  it("passes a graph where run/ and setup/ stay apart", () => {
    const graph = fakeGraph({
      "run/runner.ts": ["run/types.ts"],
      "run/types.ts": [],
      "setup/picks.ts": ["map/schema.ts"],
      "map/schema.ts": [],
    });
    expect(violationsIn(graph, ["run/runner.ts"])).toEqual([]);
  });
});

describe("setup boundary: the real tree", () => {
  it("no file of run/ reaches setup/, from the run folder or from the command line's run path", () => {
    const graph = realGraph();
    expect([...graph.keys()].filter((file) => file.startsWith("run/")).length).toBeGreaterThan(0);
    const fromMain = reachable(graph, [MAIN_FILE]);
    expect(fromMain.size).toBeGreaterThan(0);
    const runRoots = [...graph.keys()].filter((file) => file.startsWith("run/"));
    expect(
      violationsIn(graph, [MAIN_FILE, ...runRoots]).filter((line) => line.startsWith("run/")),
    ).toEqual([]);
  });

  it("no file of setup/ reaches src/ai", () => {
    const graph = realGraph();
    const setupFiles = [...graph.keys()].filter((file) => file.startsWith("setup/"));
    expect(setupFiles.length).toBeGreaterThan(0);
    const found = violationsIn(graph, []).filter((line) => line.startsWith("setup/"));
    expect(found).toEqual([]);
  });
});
