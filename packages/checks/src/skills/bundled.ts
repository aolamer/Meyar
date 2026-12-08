import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export type AssetKind = "skills" | "agents";

/** A file that must be there for a folder to count as the shipped assets, so a stale or empty one is skipped. */
const MARKER: Readonly<Record<AssetKind, string>> = {
  skills: path.join("check", "SKILL.md"),
  agents: "claude-project.md",
};

/** Where an asset lives in a checkout of the repository. */
const IN_CHECKOUT: Readonly<Record<AssetKind, readonly string[]>> = {
  skills: ["plugins", "meyar", "skills"],
  agents: ["agents"],
};

/**
 * The folder that holds the skills, or the paste-mode instruction files, shipped with Meyar. An
 * installed package carries its own copy, made at build time. A checkout of the repository uses the
 * source folders themselves, so a copy left over from an earlier build can never hide the current ones.
 */
export function bundledAssetDir(kind: AssetKind): string | null {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const packageDir = path.resolve(here, "..", "..");
  const installed = packageDir.split(path.sep).includes("node_modules");
  const own = path.join(packageDir, kind);
  const source = path.resolve(packageDir, "..", "..", ...IN_CHECKOUT[kind]);
  const candidates = installed ? [own] : [source, own];
  return candidates.find((dir) => fs.existsSync(path.join(dir, MARKER[kind]))) ?? null;
}

/**
 * Skills that live in the Claude Code plugin and are never copied into a project or a zip. The agent route's skill
 * needs a reader that cannot run commands or write files, which only Claude Code can express (FR-086): on any other
 * host the skill must not be shipped.
 */
export const PLUGIN_ONLY_SKILLS: readonly string[] = ["ai-review"];

export function bundledSkillNames(): string[] {
  const dir = bundledAssetDir("skills");
  if (dir === null) return [];
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .filter(
      (entry) =>
        entry.isDirectory() &&
        !PLUGIN_ONLY_SKILLS.includes(entry.name) &&
        fs.existsSync(path.join(dir, entry.name, "SKILL.md")),
    )
    .map((entry) => entry.name)
    .sort();
}

/** Every regular file under a folder, as paths relative to it with forward slashes, sorted. */
export function filesUnder(root: string): string[] {
  const out: string[] = [];
  const walk = (dir: string, prefix: string): void => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const relative = prefix === "" ? entry.name : `${prefix}/${entry.name}`;
      if (entry.isDirectory()) walk(path.join(dir, entry.name), relative);
      else if (entry.isFile()) out.push(relative);
    }
  };
  walk(root, "");
  return out.sort();
}
