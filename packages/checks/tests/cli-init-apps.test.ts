import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { parseCommand } from "../src/cli/args.js";
import { type Io, main } from "../src/cli/main.js";

/**
 * `meyar init --apps <test|read_only|full>` of contract production-runs.md section 7: it presets
 * the app question's answer (never asked), any other word is refused, and every other command
 * refuses the option as an unknown option.
 */

const UNKNOWN_OPTION = "An option is not known or is missing its value. See meyar --help.";

const created: string[] = [];
afterEach(() => {
  for (const dir of created.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});
function scratch(withApp: boolean): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-cli-apps-"));
  created.push(dir);
  if (withApp) fs.mkdirSync(path.join(dir, "android"));
  return dir;
}

async function cli(args: string[], cwd: string, answers: string[] = []) {
  let out = "";
  let err = "";
  const asked: string[] = [];
  const io: Io = {
    out: (text) => {
      out += text;
    },
    err: (text) => {
      err += text;
    },
    ask: async (prompt) => {
      asked.push(prompt);
      return answers.shift() ?? "";
    },
  };
  const before = process.cwd();
  process.chdir(cwd);
  try {
    const code = await main(args, io);
    return { code, out, err, asked };
  } finally {
    process.chdir(before);
  }
}

/** Presets every other question, so the only thing left to ask about is apps. */
const EVERY_OTHER_PRESET = [
  "--mode",
  "builder",
  "--url",
  "http://localhost:3000",
  "--country",
  "SA",
  "--customer",
  "b2c",
  "--language",
  "en",
  "--payment",
  "mada",
  "--stage",
  "live",
  "--vat-registered",
  "no",
  "--scope",
  "all",
];

describe("meyar init --apps", () => {
  it("takes each of the three words as the preset", () => {
    for (const word of ["test", "read_only", "full"] as const) {
      const parsed = parseCommand(["init", "--apps", word]);
      expect(parsed, word).toMatchObject({ command: "init", args: { apps: word } });
    }
  });

  it("refuses a word that is not one of the three", () => {
    for (const word of ["everything", "readonly", "READ_ONLY", "none", ""]) {
      expect(parseCommand(["init", "--apps", word]), word).toEqual({
        command: "error",
        message: "--apps takes test, read_only or full.",
      });
    }
  });

  it("is refused by every other command as an unknown option", () => {
    const refusals: readonly (readonly string[])[] = [
      ["run", "https://shop.example.test", "--apps", "test"],
      ["run", "--platform", "android", "--apps", "read_only"],
      ["run", "--platform", "ios", "--apps", "full"],
      ["inspect", "--platform", "android", "--apps", "test"],
      ["map-check", "--platform", "ios", "--apps", "full"],
      ["scenarios", "status", "--apps", "test"],
      ["helper", "build", "--apps", "test"],
      ["mcp", "--apps", "test"],
    ];
    for (const argv of refusals) {
      expect(parseCommand(argv), argv.join(" ")).toEqual({
        command: "error",
        message: UNKNOWN_OPTION,
      });
    }
    expect(parseCommand(["ai", "review", "x", "--apps", "test"])).toEqual({
      command: "error",
      message: "meyar ai review does not take --apps. See meyar --help.",
    });
  });

  it("presets the answer: the question is never asked, with or without an app detected", async () => {
    for (const withApp of [true, false]) {
      const dir = scratch(withApp);
      const result = await cli(["init", ...EVERY_OTHER_PRESET, "--apps", "read_only"], dir);
      expect(result.code, String(withApp)).toBe(0);
      expect(result.asked, String(withApp)).toEqual([]);
      const text = fs.readFileSync(path.join(dir, "meyar.config.yaml"), "utf8");
      expect(text).toMatch(/apps:\n {2}production: read_only\n/u);
    }
  });

  it("without --apps and without an app, nothing about apps is asked or written", async () => {
    const dir = scratch(false);
    const result = await cli(["init", ...EVERY_OTHER_PRESET], dir);
    expect(result.code).toBe(0);
    expect(result.asked).toEqual([]);
    const text = fs.readFileSync(path.join(dir, "meyar.config.yaml"), "utf8");
    expect(text).not.toMatch(/^apps:/mu);
  });

  it("without --apps, an app project is asked once and its answer is written", async () => {
    const dir = scratch(true);
    const result = await cli(["init", ...EVERY_OTHER_PRESET], dir, ["full"]);
    expect(result.code).toBe(0);
    expect(result.asked).toHaveLength(1);
    const text = fs.readFileSync(path.join(dir, "meyar.config.yaml"), "utf8");
    expect(text).toMatch(/apps:\n {2}production: full\n/u);
  });
});
