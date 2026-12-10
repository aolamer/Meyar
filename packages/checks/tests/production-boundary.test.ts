import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * The boundary of contract production-runs.md section 8 (and amendment section 3, rule 5): no
 * skill, agent surface, MCP tool or AI layer passes `--confirm-production`, sets `apps.production`
 * or declares `confirmed_production` — an agent that wants a production run says so in words and
 * the developer types the flag. The MCP and AI layers reach neither the backend resolver nor the
 * interview, so they cannot resolve a production backend of their own. Every file is read as text
 * and scanned; the same scanner, fed a file that does carry the flag, must catch it.
 */

const CHECKS = path.resolve(import.meta.dirname, "..");
const ROOT = path.resolve(CHECKS, "..", "..");

/** The surfaces an agent can see. A folder that does not exist is skipped; the test says what was walked. */
const SURFACES = [
  "plugins/meyar/skills",
  "plugins/meyar/agents",
  "packages/checks/skills",
  "packages/checks/agents",
  "packages/checks/src/mcp",
  "packages/checks/src/ai",
].map((relative) => path.join(ROOT, relative));

/** The words no scanned surface may carry: the flag, its argument fields, and the config date key. */
const FORBIDDEN = [
  "--confirm-production",
  "confirmProduction",
  "confirmed_production",
  "apps.production",
] as const;

/** An `apps:` config key of its own line: what `meyar init` writes when it sets apps.production. */
const APPS_KEY = /^[ \t]*apps[ \t]*:/mu;

/** Every file under a folder, walked; none when the folder is not there. */
function walk(root: string): string[] {
  if (!fs.existsSync(root)) return [];
  const files: string[] = [];
  const visit = (dir: string): void => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) visit(full);
      else files.push(full);
    }
  };
  visit(root);
  return files;
}

/** The rules the text of one scanned file breaks, as `file: rule`. */
function offences(file: string, text: string): string[] {
  const found: string[] = [];
  for (const word of FORBIDDEN) {
    if (text.includes(word)) found.push(`${file} contains ${word}`);
  }
  if (APPS_KEY.test(text)) found.push(`${file} carries an apps: config key`);
  return found;
}

const WALKED = SURFACES.map((root) => ({ root, files: walk(root) }));
const ALL_FILES = WALKED.flatMap((surface) => surface.files);

describe("no skill, agent, MCP tool or AI layer reaches the production decision", () => {
  it("found the surfaces to scan: the plugin's skills and agents and the mcp and ai folders are there", () => {
    const names = WALKED.map(
      (surface) =>
        `${path.relative(ROOT, surface.root).split(path.sep).join("/")}: ${surface.files.length}`,
    );
    expect(names.join(", ")).toMatch(/plugins[/]meyar[/]skills: [1-9]/u);
    expect(names.join(", ")).toMatch(/plugins[/]meyar[/]agents: [1-9]/u);
    expect(names.join(", ")).toMatch(/src[/]mcp: [1-9]/u);
    expect(names.join(", ")).toMatch(/src[/]ai: [1-9]/u);
    expect(ALL_FILES.length).toBeGreaterThan(0);
  });

  it("no scanned file names the flag, its fields, the production date key or an apps: config key", () => {
    const found = ALL_FILES.flatMap((file) => offences(file, fs.readFileSync(file, "utf8")));
    expect(found).toEqual([]);
  });

  it("no mcp or ai file imports the backend resolver or the interview", () => {
    const tools = [
      ...walk(path.join(CHECKS, "src", "mcp")),
      ...walk(path.join(CHECKS, "src", "ai")),
    ];
    expect(tools.length).toBeGreaterThan(0);
    for (const file of tools) {
      const text = fs.readFileSync(file, "utf8");
      expect(text.includes("cli/backend"), file).toBe(false);
      expect(text.includes("config/init"), file).toBe(false);
    }
  });
});

describe("the scanner itself catches what it must catch", () => {
  it("a text that carries the flag, a field, the date key or the apps key is caught, one rule each", () => {
    expect(offences("a.md", "Type --confirm-production to run it.")).toEqual([
      "a.md contains --confirm-production",
    ]);
    expect(offences("b.ts", "const confirmProduction = true;")).toEqual([
      "b.ts contains confirmProduction",
    ]);
    expect(offences("c.yaml", "    confirmed_production: 2026-12-08")).toEqual([
      "c.yaml contains confirmed_production",
    ]);
    expect(offences("d.ts", "config.apps.production = 'full'")).toEqual([
      "d.ts contains apps.production",
    ]);
    expect(offences("e.yaml", "apps:\n  production: full")).toEqual([
      "e.yaml carries an apps: config key",
    ]);
  });

  it("innocent text about the same subject passes", () => {
    expect(
      offences(
        "f.md",
        "An agent that wants a production run says so in words and the developer types the consent flag on the command line.",
      ),
    ).toEqual([]);
  });
});
