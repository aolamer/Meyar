import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import { HELP_TEXT, parseCommand } from "../src/cli/args.js";

const ROOT = path.resolve(import.meta.dirname, "../../..");
const read = (...parts: string[]): string => fs.readFileSync(path.join(ROOT, ...parts), "utf8");

const DOCS = [
  "README.md",
  "CONTRIBUTING.md",
  "CONTRIBUTING.ar.md",
  path.join("docs", "rule-guide.md"),
  path.join("agents", "README.md"),
];

/** Things the documents name as not built yet: a command shown to say it does not exist. */
const NOT_BUILT = ["--static"];

/** Every `meyar <command> ...` the document shows, as the words after `meyar`, with placeholders filled. */
function commandsIn(text: string): string[][] {
  const found: string[][] = [];
  for (const raw of text.split("\n")) {
    const line = raw.replace(/\s+#.*$/u, "");
    for (const match of line.matchAll(
      /(?<![\w@-])meyar ((?:init|scenarios|run|inspect|map|pack|skill|mcp)\b[^`|\n]*)/gu,
    )) {
      const words = (match[1] as string)
        .split(/\s+/u)
        .filter((word) => word !== "")
        .map((word) => (word.startsWith("<") ? "x" : word));
      // Stop at prose: an optional part in brackets, a sentence's end, a dash introducing an aside.
      const end = words.findIndex((word) => /^[[(.,;:—–-]$|^\[/u.test(word) || word.endsWith("."));
      const command = (
        end === -1 ? words : words.slice(0, end + (words[end]?.endsWith(".") ? 1 : 0))
      )
        .map((word) => word.replace(/[.,;:)]+$/u, ""))
        .filter((word) => word !== "");
      if (command.length > 0 && !NOT_BUILT.some((flag) => command.includes(flag)))
        found.push(command);
    }
  }
  return found;
}

describe("commands in the documents", () => {
  for (const file of DOCS) {
    it(`${file} names only commands and options the tool has`, () => {
      const commands = commandsIn(read(file));
      const options = new Set(HELP_TEXT.match(/--[a-z][a-z-]*/gu));
      for (const command of commands) {
        // A bare mention in prose ("meyar map check") names a command; one with options is a whole command.
        const whole = command.some((word) => word === "x" || word.startsWith("--"));
        if (whole) {
          expect(parseCommand(command).command, `${file}: meyar ${command.join(" ")}`).not.toBe(
            "error",
          );
        }
        for (const word of command.filter((w) => w.startsWith("--"))) {
          expect(options.has(word), `${file}: ${word}`).toBe(true);
        }
      }
    });
  }

  it("are found in the first place", () => {
    expect(commandsIn(read("README.md")).length).toBeGreaterThan(5);
    expect(commandsIn(read("CONTRIBUTING.md")).length).toBeGreaterThan(0);
  });
});

describe("the README", () => {
  it("lists every rule of the bundled pack, and no other", () => {
    const rules = fs
      .readdirSync(path.join(ROOT, "packs", "sa-commerce", "rules"))
      .map((file) => file.replace(/\.yaml$/u, ""))
      .sort();
    const text = read("README.md");
    const section = text.slice(
      text.indexOf("## The rules so far"),
      text.indexOf("## What Meyar will not do"),
    );
    const mentioned = [...section.matchAll(/`([a-z]+\.[a-z-]+)`/gu)]
      .map((m) => m[1] as string)
      .sort();
    expect(mentioned).toEqual(rules);
    expect(section).toContain(`holds ${rules.length === 15 ? "fifteen" : "NUMBER"} rules`);
  });

  it("says what the demo run prints, as it is printed", () => {
    const text = read("README.md");
    const catalogue = fs.readFileSync(
      path.join(ROOT, "packs", "sa-commerce", "rules", "checkout.vat.yaml"),
      "utf8",
    );
    const title = (parse(catalogue) as { title: { en: string } }).title.en;
    expect(text).toContain(`checkout.vat [blocker]  ${title}`);
    expect(text).toContain("measured 12.45 SAR, expected 10.83 SAR");
  });

  it("states the version it describes and the five results", () => {
    const text = read("README.md");
    const version = (JSON.parse(read("packages", "checks", "package.json")) as { version: string })
      .version;
    expect(text).toContain(`npx meyar@${version}`);
    for (const result of ["pass", "fail", "not applicable", "could not test", "map stale"]) {
      expect(text, result).toMatch(new RegExp(`\\|\\s*${result}\\s*\\|`, "u"));
    }
  });
});

describe("links between the documents", () => {
  for (const file of DOCS) {
    it(`${file}: every relative link points at a file that exists`, () => {
      const dir = path.dirname(path.join(ROOT, file));
      for (const link of read(file).matchAll(/\]\(([^)#\s]+)(?:#[^)]*)?\)/gu)) {
        const target = link[1] as string;
        if (/^[a-z]+:/u.test(target)) continue;
        expect(fs.existsSync(path.resolve(dir, target)), `${file} -> ${target}`).toBe(true);
      }
    });
  }
});

describe("CONTRIBUTING in two languages", () => {
  const english = read("CONTRIBUTING.md");
  const arabic = read("CONTRIBUTING.ar.md");

  it("point at each other and are written in their language", () => {
    expect(english).toContain("(CONTRIBUTING.ar.md)");
    expect(arabic).toContain("(CONTRIBUTING.md)");
    expect(arabic.match(/\p{Script=Arabic}/gu)?.length ?? 0).toBeGreaterThan(1000);
    expect(english.match(/\p{Script=Arabic}/gu)?.length ?? 0).toBeLessThan(40);
  });

  it("give the same setup commands, the same files to touch and the same list of what a change must not do", () => {
    const codes = (text: string): string[] =>
      [
        ...[...text.matchAll(/`([^`\n]+)`/gu)].map((m) => m[1] as string),
        // And the commands in a fenced block, one to a line, without a trailing comment.
        ...text.split("\n").map((line) => line.replace(/\s+#.*$/u, "").trim()),
      ]
        .filter((code) =>
          /^(npm |npx |packages\/|packs\/|fixtures\/|tests\/|specs\/|docs\/|\.specify)/u.test(code),
        )
        .sort();
    const shared = codes(english).filter((code) => codes(arabic).includes(code));
    // Whatever the English names to run or edit, the Arabic names too.
    for (const code of [
      "npm run typecheck",
      "npm run lint",
      "npm test",
      "npx playwright install chromium",
      "tests/e2e/rule-groups.test.ts",
      "fixtures/demo-store/src/switches.ts",
      "specs/002-qa-toolkit/contracts/demo-store.md",
      "docs/rule-guide.md",
    ]) {
      expect(shared, code).toContain(code);
    }
    const bullets = (text: string): number => {
      const section = text.slice(
        text.search(/## (What a change must not do|ما لا يجوز)/u),
        text.search(/## (Commits and pull|الإيداعات)/u),
      );
      return section.split("\n").filter((line) => line.startsWith("- **")).length;
    };
    expect(bullets(english)).toBeGreaterThan(5);
    expect(bullets(arabic)).toBe(bullets(english));
  });

  it("name the principles of the constitution that exist", () => {
    const constitution = read(".specify", "memory", "constitution.md");
    expect(fs.existsSync(path.join(ROOT, ".specify", "memory", "constitution.md"))).toBe(true);
    expect(constitution).toContain("Never Buy by Accident");
    expect(english).toContain(".specify/memory/constitution.md");
  });
});

describe("the CI workflow", () => {
  const workflow = parse(read(".github", "workflows", "ci.yml")) as {
    on: Record<string, unknown>;
    jobs: Record<
      string,
      {
        strategy: { matrix: { os: string[] } };
        steps: { run?: string; with?: Record<string, unknown>; uses?: string }[];
      }
    >;
  };

  it("runs the gate on Ubuntu and on Windows, and the extension on both", () => {
    for (const job of ["check", "extension"]) {
      expect(workflow.jobs[job]?.strategy.matrix.os).toEqual(["ubuntu-latest", "windows-latest"]);
    }
    const commands = (job: string): string[] =>
      (workflow.jobs[job]?.steps ?? []).flatMap((step) =>
        step.run === undefined ? [] : [step.run],
      );
    expect(commands("check")).toEqual(
      expect.arrayContaining(["npm ci", "npm run typecheck", "npm run lint", "npm test"]),
    );
    expect(commands("check").some((run) => run.includes("playwright install"))).toBe(true);
    expect(commands("extension")).toEqual(expect.arrayContaining(["npm ci", "npm run mcpb"]));
    expect(workflow.on).toHaveProperty("pull_request");
  });

  it("uses the Node major the package needs, and scripts that exist", () => {
    const engines = JSON.parse(read("package.json")) as {
      engines: { node: string };
      scripts: Record<string, string>;
    };
    const major = engines.engines.node.match(/(\d+)/u)?.[1];
    for (const job of Object.values(workflow.jobs)) {
      const setup = job.steps.find((step) => step.uses?.startsWith("actions/setup-node"));
      expect(String(setup?.with?.["node-version"])).toBe(major);
    }
    for (const script of ["typecheck", "lint", "test", "mcpb"])
      expect(engines.scripts).toHaveProperty(script);
  });

  it("keeps Unix line endings on every platform", () => {
    expect(read(".gitattributes")).toMatch(/^\* text=auto eol=lf$/mu);
  });
});
