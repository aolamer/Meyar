import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { afterEach, describe, expect, it } from "vitest";
import { parseCommand } from "../src/cli/args.js";
import { type Io, main } from "../src/cli/main.js";
import { bundledAssetDir, bundledSkillNames, filesUnder } from "../src/skills/bundled.js";
import { zipSkill } from "../src/skills/zip.js";

const created: string[] = [];
afterEach(() => {
  for (const dir of created.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});
function scratch(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-skills-"));
  created.push(dir);
  return dir;
}

async function run(args: string[]) {
  let out = "";
  let err = "";
  const io: Io = {
    out: (text) => {
      out += text;
    },
    err: (text) => {
      err += text;
    },
  };
  const code = await main(args, io);
  return { code, out, err };
}

/** Every file in a tree with its content, so two trees can be compared. */
function snapshot(root: string): Record<string, string> {
  return Object.fromEntries(
    filesUnder(root).map((file) => [file, fs.readFileSync(path.join(root, file), "utf8")]),
  );
}

const SKILLS = bundledAssetDir("skills") as string;

describe("meyar skill install", () => {
  it("copies all four skills into .agents/skills and .claude/skills, and writes nothing else", async () => {
    const project = scratch();
    fs.writeFileSync(path.join(project, "package.json"), "{}");
    const before = snapshot(project);
    const result = await run(["skill", "install", "--dir", project]);
    expect(result.code).toBe(0);
    const after = snapshot(project);
    const added = Object.keys(after).filter((file) => !(file in before));
    expect(
      added.every((file) =>
        /^\.(agents|claude)\/skills\/(check|new-pack|research|setup)\//u.test(file),
      ),
    ).toBe(true);
    expect(after["package.json"]).toBe("{}");
    for (const target of [".agents/skills", ".claude/skills"]) {
      for (const name of bundledSkillNames()) {
        expect(snapshot(path.join(project, target, name))).toEqual(
          snapshot(path.join(SKILLS, name)),
        );
      }
    }
  });

  it("says it is already there on a second run, and leaves what differs alone without --force", async () => {
    const project = scratch();
    await run(["skill", "install", "--dir", project]);
    expect((await run(["skill", "install", "--dir", project])).out).toMatch(/Already there/u);
    const mine = path.join(project, ".claude", "skills", "check", "SKILL.md");
    fs.writeFileSync(mine, "my own edit");
    const refused = await run(["skill", "install", "--dir", project]);
    expect(refused.code).toBe(2);
    expect(refused.out).toMatch(/Left alone: .*check .*--force/u);
    expect(fs.readFileSync(mine, "utf8")).toBe("my own edit");
    const forced = await run(["skill", "install", "--dir", project, "--force"]);
    expect(forced.code).toBe(0);
    expect(fs.readFileSync(mine, "utf8")).toBe(
      fs.readFileSync(path.join(SKILLS, "check", "SKILL.md"), "utf8"),
    );
  });

  it("leaves a plain file where a skill folder should be alone, and replaces it with --force", async () => {
    const project = scratch();
    const inTheWay = path.join(project, ".claude", "skills", "check");
    fs.mkdirSync(path.dirname(inTheWay), { recursive: true });
    fs.writeFileSync(inTheWay, "not a folder");
    const refused = await run(["skill", "install", "--dir", project, "--target", "claude"]);
    expect(refused.code).toBe(2);
    expect(refused.out).toMatch(/Left alone: .*check/u);
    expect(fs.readFileSync(inTheWay, "utf8")).toBe("not a folder");
    expect(fs.existsSync(path.join(project, ".claude", "skills", "new-pack", "SKILL.md"))).toBe(
      true,
    );
    const forced = await run([
      "skill",
      "install",
      "--dir",
      project,
      "--target",
      "claude",
      "--force",
    ]);
    expect(forced.code).toBe(0);
    expect(fs.existsSync(path.join(inTheWay, "SKILL.md"))).toBe(true);
  });

  it("installs for one kind of agent only when asked", async () => {
    const project = scratch();
    await run(["skill", "install", "--dir", project, "--target", "claude"]);
    expect(fs.existsSync(path.join(project, ".claude", "skills", "check", "SKILL.md"))).toBe(true);
    expect(fs.existsSync(path.join(project, ".agents"))).toBe(false);
  });

  it("never writes through a link, so it can never write outside the project", async () => {
    const project = scratch();
    const elsewhere = scratch();
    fs.mkdirSync(path.join(project, ".claude"));
    try {
      fs.symlinkSync(elsewhere, path.join(project, ".claude", "skills"), "dir");
    } catch {
      return; // links need a privilege on some Windows setups; the check is for the platforms that have them
    }
    const result = await run(["skill", "install", "--dir", project, "--target", "claude"]);
    expect(result.code).toBe(2);
    expect(fs.readdirSync(elsewhere)).toEqual([]);
  });

  it("cannot start without a project folder", async () => {
    const result = await run(["skill", "install", "--dir", path.join(scratch(), "missing")]);
    expect(result.code).toBe(2);
    expect(result.err).toMatch(/project folder does not exist/u);
  });
});

/** Reads a zip back by its central directory, with nothing but the standard library. */
function readZip(buffer: Buffer): Record<string, Buffer> {
  const end = buffer.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  const count = buffer.readUInt16LE(end + 10);
  let offset = buffer.readUInt32LE(end + 16);
  const files: Record<string, Buffer> = {};
  for (let index = 0; index < count; index += 1) {
    expect(buffer.readUInt32LE(offset)).toBe(0x02014b50);
    const method = buffer.readUInt16LE(offset + 10);
    const crc = buffer.readUInt32LE(offset + 16);
    const packed = buffer.readUInt32LE(offset + 20);
    const nameLength = buffer.readUInt16LE(offset + 28);
    const local = buffer.readUInt32LE(offset + 42);
    const name = buffer.subarray(offset + 46, offset + 46 + nameLength).toString("utf8");
    const dataStart =
      local + 30 + buffer.readUInt16LE(local + 26) + buffer.readUInt16LE(local + 28);
    const data = zlib.inflateRawSync(buffer.subarray(dataStart, dataStart + packed));
    expect(method).toBe(8);
    expect(zlib.crc32(data)).toBe(crc);
    files[name] = data;
    offset += 46 + nameLength + buffer.readUInt16LE(offset + 30) + buffer.readUInt16LE(offset + 32);
  }
  return files;
}

describe("meyar skill zip", () => {
  it("makes the zip claude.ai takes: the skill folder at the root, every file intact", () => {
    const files = readZip(zipSkill(path.join(SKILLS, "check"), "check"));
    expect(Object.keys(files).sort()).toEqual(
      filesUnder(path.join(SKILLS, "check")).map((f) => `check/${f}`),
    );
    expect(files["check/SKILL.md"]?.toString("utf8")).toBe(
      fs.readFileSync(path.join(SKILLS, "check", "SKILL.md"), "utf8"),
    );
    // Arabic in a file survives, and so would an Arabic file name: names are UTF-8.
    expect(files["check/references/map-format.md"]?.toString("utf8")).toContain("أضف إلى السلة");
  });

  it("carries the Android reference in the check skill, in the zip and in the install", async () => {
    expect(filesUnder(path.join(SKILLS, "check"))).toContain("references/android.md");
    const files = readZip(zipSkill(path.join(SKILLS, "check"), "check"));
    expect(files["check/references/android.md"]?.toString("utf8")).toContain(
      "UNTRUSTED APP CONTENT",
    );
    const project = scratch();
    expect((await run(["skill", "install", "--dir", project, "--target", "claude"])).code).toBe(0);
    expect(
      fs.readFileSync(
        path.join(project, ".claude", "skills", "check", "references", "android.md"),
        "utf8",
      ),
    ).toBe(fs.readFileSync(path.join(SKILLS, "check", "references", "android.md"), "utf8"));
  });

  it("makes the same bytes every time", () => {
    const first = zipSkill(path.join(SKILLS, "new-pack"), "new-pack");
    expect(zipSkill(path.join(SKILLS, "new-pack"), "new-pack").equals(first)).toBe(true);
  });

  it("writes the file the command is asked for, and refuses a skill that is not shipped", async () => {
    const out = path.join(scratch(), "nested", "check.zip");
    expect((await run(["skill", "zip", "check", "--out", out])).code).toBe(0);
    expect(
      Object.keys(readZip(fs.readFileSync(out))).some((name) => name === "check/SKILL.md"),
    ).toBe(true);
    const missing = await run(["skill", "zip", "nope", "--out", out]);
    expect(missing.code).toBe(2);
    expect(missing.err).toMatch(/no such skill \(shipped: check, new-pack, research, setup\)/u);
  });
});

describe("meyar skill instructions", () => {
  it("prints the text for a Claude Project and for a ChatGPT custom GPT", async () => {
    const project = await run(["skill", "instructions", "claude-project"]);
    expect(project.code).toBe(0);
    expect(project.out).toMatch(/You cannot run\s+Meyar/u);
    const gpt = await run(["skill", "instructions", "chatgpt"]);
    expect(gpt.code).toBe(0);
    // The custom GPT instructions field takes 8,000 characters.
    expect(gpt.out.length).toBeLessThan(8000);
  });
});

describe("meyar skill arguments", () => {
  it("know their actions, their names and their own options", () => {
    expect(parseCommand(["skill"])).toMatchObject({ command: "error" });
    expect(parseCommand(["skill", "remove"])).toMatchObject({ command: "error" });
    expect(parseCommand(["skill", "install", "check"])).toMatchObject({ command: "error" });
    expect(parseCommand(["skill", "install", "--target", "gemini"])).toMatchObject({
      command: "error",
    });
    expect(parseCommand(["skill", "zip"])).toMatchObject({ command: "error" });
    expect(parseCommand(["skill", "zip", "check", "--force"])).toMatchObject({ command: "error" });
    expect(parseCommand(["skill", "instructions", "bard"])).toMatchObject({ command: "error" });
    expect(parseCommand(["skill", "install", "--out", "x"])).toMatchObject({ command: "error" });
    expect(parseCommand(["skill", "install"])).toMatchObject({
      command: "skill",
      args: { action: "install", dir: ".", target: "all", force: false },
    });
  });
});
