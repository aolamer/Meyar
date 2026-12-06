import fs from "node:fs";
import path from "node:path";
import { RunError } from "../scan/errors.js";
import { bundledAssetDir, bundledSkillNames, filesUnder } from "./bundled.js";

/** Where each kind of agent looks for skills inside a project. */
export const SKILL_FOLDERS = {
  /** Codex, OpenCode and agy read this. */
  agents: path.join(".agents", "skills"),
  /** Claude Code reads this. */
  claude: path.join(".claude", "skills"),
} as const;
export type SkillTarget = keyof typeof SKILL_FOLDERS;
export const SKILL_TARGETS = ["agents", "claude", "all"] as const;

export interface InstallResult {
  /** Skill folders created or replaced, relative to the project. */
  readonly written: readonly string[];
  /** Skill folders that already held exactly these files. */
  readonly unchanged: readonly string[];
  /** Skill folders that hold something else, left alone because --force was not given. */
  readonly refused: readonly string[];
}

function sameFiles(source: string, destination: string): boolean {
  // Something that is not a folder (a file in the way) is not these files.
  if (!fs.existsSync(destination) || !fs.statSync(destination).isDirectory()) return false;
  const wanted = filesUnder(source);
  const present = filesUnder(destination);
  return (
    wanted.length === present.length &&
    wanted.every(
      (file, index) =>
        file === present[index] &&
        fs
          .readFileSync(path.join(source, file))
          .equals(fs.readFileSync(path.join(destination, file))),
    )
  );
}

function isLink(file: string): boolean {
  try {
    return fs.lstatSync(file).isSymbolicLink();
  } catch {
    return false;
  }
}

/**
 * Copies the bundled skills into `.agents/skills/<name>/` and `.claude/skills/<name>/` of a project.
 * It writes nowhere else, replaces nothing that differs unless told to, and follows no link: a skill
 * folder or a parent that is a link is refused, so an install can never write outside the project.
 */
export function installSkills(options: {
  readonly projectDir: string;
  readonly targets: readonly SkillTarget[];
  readonly force: boolean;
}): InstallResult {
  const source = bundledAssetDir("skills");
  if (source === null)
    throw new RunError("invalid_options", "This copy of Meyar carries no skills");
  const project = path.resolve(options.projectDir);
  if (!fs.existsSync(project) || !fs.statSync(project).isDirectory()) {
    throw new RunError("invalid_options", "The project folder does not exist");
  }
  const written: string[] = [];
  const unchanged: string[] = [];
  const refused: string[] = [];
  for (const target of options.targets) {
    const folder = SKILL_FOLDERS[target];
    for (const name of bundledSkillNames()) {
      const relative = path.join(folder, name);
      const destination = path.join(project, relative);
      const parents = [
        path.join(project, path.dirname(folder)),
        path.join(project, folder),
        destination,
      ];
      if (parents.some(isLink)) {
        refused.push(relative);
        continue;
      }
      const from = path.join(source, name);
      if (sameFiles(from, destination)) {
        unchanged.push(relative);
        continue;
      }
      if (fs.existsSync(destination) && !options.force) {
        refused.push(relative);
        continue;
      }
      fs.rmSync(destination, { recursive: true, force: true });
      fs.mkdirSync(path.dirname(destination), { recursive: true });
      fs.cpSync(from, destination, { recursive: true });
      written.push(relative);
    }
  }
  return { written, unchanged, refused };
}
