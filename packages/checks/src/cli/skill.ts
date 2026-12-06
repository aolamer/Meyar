import fs from "node:fs";
import path from "node:path";
import { RunError } from "../scan/errors.js";
import { bundledAssetDir, bundledSkillNames } from "../skills/bundled.js";
import { installSkills, SKILL_FOLDERS, type SkillTarget } from "../skills/install.js";
import { zipSkill } from "../skills/zip.js";
import type { SkillArgs } from "./args.js";
import type { Io } from "./io.js";

const INSTRUCTION_FILES: Readonly<Record<string, string>> = {
  "claude-project": "claude-project.md",
  chatgpt: "chatgpt.md",
};

function install(args: SkillArgs, io: Io): number {
  const targets: SkillTarget[] =
    args.target === "all" ? (Object.keys(SKILL_FOLDERS) as SkillTarget[]) : [args.target];
  const result = installSkills({ projectDir: args.dir, targets, force: args.force });
  if (args.json) {
    io.out(`${JSON.stringify(result, null, 2)}\n`);
  } else {
    const lines = [
      ...result.written.map((folder) => `Wrote ${folder}`),
      ...result.unchanged.map((folder) => `Already there: ${folder}`),
      ...result.refused.map(
        (folder) => `Left alone: ${folder} holds something else (use --force to replace it)`,
      ),
    ];
    io.out(`${lines.join("\n")}\n`);
  }
  return result.refused.length > 0 ? 2 : 0;
}

function zip(args: SkillArgs, io: Io): number {
  const dir = bundledAssetDir("skills");
  const name = args.name ?? "";
  if (dir === null || !bundledSkillNames().includes(name)) {
    throw new RunError(
      "invalid_options",
      `There is no such skill (shipped: ${bundledSkillNames().join(", ") || "none"})`,
    );
  }
  const out = path.resolve(args.out ?? `${name}.zip`);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, zipSkill(path.join(dir, name), name));
  io.out(`Wrote ${out}\n`);
  return 0;
}

function instructions(args: SkillArgs, io: Io): number {
  const dir = bundledAssetDir("agents");
  const file = INSTRUCTION_FILES[args.name ?? ""];
  if (dir === null || file === undefined) {
    throw new RunError("invalid_options", "This copy of Meyar carries no instruction files");
  }
  io.out(fs.readFileSync(path.join(dir, file), "utf8"));
  return 0;
}

/**
 * `meyar skill`: puts the skills where an agent reads them, makes the zip claude.ai takes, and prints the
 * text to paste into a Claude Project or a ChatGPT custom GPT. Only `install` writes into a project, and
 * only the two skill folders; nothing here opens a browser or a store.
 */
export function runSkill(args: SkillArgs, io: Io): number {
  if (args.action === "install") return install(args, io);
  if (args.action === "zip") return zip(args, io);
  return instructions(args, io);
}
