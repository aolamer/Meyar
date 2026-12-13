import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { nodeVersionProblem, OLDEST_NODE } from "../src/cli/node-version.js";

const root = path.join(import.meta.dirname, "..");

describe("the Node.js version (spec 010, FR-043)", () => {
  it("is refused when it is older, with both versions named", () => {
    for (const version of ["20.20.2", "v18.0.0", "22.11.0"]) {
      const problem = nodeVersionProblem(version);
      expect(problem, version).toContain(OLDEST_NODE);
      expect(problem, version).toContain(version.replace("v", ""));
    }
  });

  it("is accepted from the oldest supported on", () => {
    for (const version of ["22.12.0", "v22.20.1", "24.0.0", "26.1.0"]) {
      expect(nodeVersionProblem(version), version).toBeNull();
    }
  });

  it("is the one package.json asks for", () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
    expect(pkg.engines.node).toBe(`>=${OLDEST_NODE}`);
  });

  it("is checked by the command line's first import", () => {
    const main = fs.readFileSync(path.join(root, "src", "cli", "main.ts"), "utf8");
    expect(/^import .*$/mu.exec(main)?.[0]).toBe('import "./require-node.js";');
  });
});
