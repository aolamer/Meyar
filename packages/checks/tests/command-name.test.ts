import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";
import { COMMAND_OPTIONS, parseCommand } from "../src/cli/args.js";
import { COMMAND_WORDS, commandForm, commandName, withCommandName } from "../src/command-name.js";

const VERSION = "0.3.3";

function start(entry: string | undefined, cwd: string) {
  return { entry, cwd, version: VERSION };
}

describe("commandForm", () => {
  it("is global for a Linux global install", () => {
    const s = start("/usr/lib/node_modules/@aolamer/meyar/dist/cli/main.js", "/home/dev/shop");
    expect(commandForm(s)).toBe("global");
  });

  it("is global for a macOS Homebrew install", () => {
    const s = start(
      "/opt/homebrew/lib/node_modules/@aolamer/meyar/dist/cli/main.js",
      "/Users/dev/shop",
    );
    expect(commandForm(s)).toBe("global");
  });

  it("is global for an nvm install that links the bin folder", () => {
    const s = start("/home/dev/.nvm/versions/node/v22.12.0/bin/meyar", "/home/dev/shop");
    expect(commandForm(s)).toBe("global");
  });

  it("is global for a Windows global install", () => {
    const s = start(
      "C:\\Users\\dev\\AppData\\Roaming\\npm\\node_modules\\@aolamer\\meyar\\dist\\cli\\main.js",
      "C:\\Users\\dev\\shop",
    );
    expect(commandForm(s)).toBe("global");
  });

  it("is global when the entry is undefined", () => {
    expect(commandForm(start(undefined, "/home/dev/shop"))).toBe("global");
  });

  it("is global for a source checkout", () => {
    const s = start("/home/dev/Meyar/packages/checks/dist/cli/main.js", "/home/dev/Meyar");
    expect(commandForm(s)).toBe("global");
  });

  it("is project from the project root", () => {
    const s = start(
      "/home/dev/shop/node_modules/@aolamer/meyar/dist/cli/main.js",
      "/home/dev/shop",
    );
    expect(commandForm(s)).toBe("project");
  });

  it("is project from a subfolder of the project", () => {
    const s = start(
      "/home/dev/shop/node_modules/@aolamer/meyar/dist/cli/main.js",
      "/home/dev/shop/app/pages",
    );
    expect(commandForm(s)).toBe("project");
  });

  it("is project through node_modules/.bin/meyar", () => {
    const s = start("/home/dev/shop/node_modules/.bin/meyar", "/home/dev/shop");
    expect(commandForm(s)).toBe("project");
  });

  it("is project on Windows when the drive letter has another case", () => {
    const s = start(
      "c:\\Users\\dev\\shop\\node_modules\\@aolamer\\meyar\\dist\\cli\\main.js",
      "C:\\Users\\dev\\shop",
    );
    expect(commandForm(s)).toBe("project");
  });

  it("is not project when node_modules sits in a folder that is not cwd or above it", () => {
    const s = start("/home/dev/other/node_modules/.bin/meyar", "/home/dev");
    expect(commandForm(s)).toBe("global");
  });

  it("is one-off for an npx cache entry on Linux", () => {
    const s = start(
      "/home/dev/.npm/_npx/4f2a9c/node_modules/@aolamer/meyar/dist/cli/main.js",
      "/home/dev/shop",
    );
    expect(commandForm(s)).toBe("one-off");
  });

  it("is one-off for an npx cache entry on Windows", () => {
    const s = start(
      "C:\\Users\\dev\\AppData\\Local\\npm-cache\\_npx\\4f2a9c\\node_modules\\@aolamer\\meyar\\dist\\cli\\main.js",
      "C:\\Users\\dev\\shop",
    );
    expect(commandForm(s)).toBe("one-off");
  });

  it("is one-off even when cwd has the project installed", () => {
    const s = start(
      "/home/dev/.npm/_npx/4f2a9c/node_modules/@aolamer/meyar/dist/cli/main.js",
      "/home/dev/shop",
    );
    expect(commandForm(s)).toBe("one-off");
  });
});

describe("commandName", () => {
  it("is meyar for the global form", () => {
    const s = start("/usr/lib/node_modules/@aolamer/meyar/dist/cli/main.js", "/home/dev/shop");
    expect(commandName(s)).toBe("meyar");
  });

  it("is npx meyar for the project form", () => {
    const s = start("/home/dev/shop/node_modules/.bin/meyar", "/home/dev/shop");
    expect(commandName(s)).toBe("npx meyar");
  });

  it("is the scoped name with the version for the one-off form", () => {
    const s = start("/home/dev/.npm/_npx/4f2a9c/node_modules/@aolamer/meyar/dist/cli/main.js", "/");
    expect(commandName(s)).toBe("npx @aolamer/meyar@0.3.3");
  });
});

describe("withCommandName", () => {
  const PROJECT = "npx meyar";
  const ONE_OFF = "npx @aolamer/meyar@0.3.3";

  it("returns the text unchanged when the name is meyar", () => {
    expect(withCommandName("Run meyar run first.", "meyar")).toBe("Run meyar run first.");
  });

  it("replaces meyar before a command word and before a flag", () => {
    expect(withCommandName("Run meyar run first.", PROJECT)).toBe("Run npx meyar run first.");
    expect(withCommandName("Try meyar --help", PROJECT)).toBe("Try npx meyar --help");
    expect(withCommandName("meyar --version", PROJECT)).toBe("npx meyar --version");
    expect(withCommandName("meyar map-check --platform ios", PROJECT)).toBe(
      "npx meyar map-check --platform ios",
    );
  });

  it("replaces every command in one text", () => {
    const text = "First meyar init, then meyar map check, or meyar tracking check.";
    expect(withCommandName(text, PROJECT)).toBe(
      "First npx meyar init, then npx meyar map check, or npx meyar tracking check.",
    );
  });

  it("leaves a name that is not followed by a command word alone", () => {
    expect(withCommandName("meyar is a tool; meyar runs later", PROJECT)).toBe(
      "meyar is a tool; meyar runs later",
    );
  });

  it("leaves the scope, the path, the file name and the dashed name alone", () => {
    const text =
      "@aolamer/meyar run, /meyar:ai-review, node_modules/.bin/meyar run, " +
      "meyar.config.yaml, meyar-report";
    expect(withCommandName(text, PROJECT)).toBe(text);
  });

  it("does not replace a name already after npx", () => {
    expect(withCommandName("Use npx meyar run", PROJECT)).toBe("Use npx meyar run");
  });

  it("does not replace a name glued to a letter or digit", () => {
    expect(withCommandName("xmeyar run and 2meyar run", PROJECT)).toBe("xmeyar run and 2meyar run");
  });

  it("replaces the name inside Arabic text, and leaves it glued to Arabic letters alone", () => {
    expect(withCommandName("شغّل meyar run الآن", PROJECT)).toBe("شغّل npx meyar run الآن");
    expect(withCommandName("كلمةmeyar run", PROJECT)).toBe("كلمةmeyar run");
  });

  it("keeps text inside JSON valid", () => {
    const json = JSON.stringify({ hint: "Run meyar run and meyar --help" });
    const changed = withCommandName(json, ONE_OFF);
    expect(JSON.parse(changed)).toEqual({
      hint: "Run npx @aolamer/meyar@0.3.3 run and npx @aolamer/meyar@0.3.3 --help",
    });
  });

  it("uses the one-off form in full", () => {
    expect(withCommandName("Run meyar run", ONE_OFF)).toBe("Run npx @aolamer/meyar@0.3.3 run");
  });

  it("does not change a text that already went through once", () => {
    for (const name of [PROJECT, ONE_OFF]) {
      const once = withCommandName("Run meyar run, then meyar --help", name);
      expect(withCommandName(once, name)).toBe(once);
    }
  });
});

describe("COMMAND_WORDS", () => {
  it("names the first word of every command in COMMAND_OPTIONS", () => {
    for (const key of Object.keys(COMMAND_OPTIONS)) {
      const first = key.split(" ")[0] ?? "";
      expect(COMMAND_WORDS as readonly string[]).toContain(first);
    }
  });

  it("names a word the parser takes", () => {
    const examples: readonly (readonly string[])[] = [
      ["run"],
      ["inspect", "https://example.com"],
      ["init", "--defaults"],
      ["map", "check", "https://example.com", "--pack", "sa-commerce"],
      ["map-check", "--platform", "android"],
      ["scenarios", "status"],
      ["explore", "https://example.com"],
      ["watch"],
      ["orders", "list"],
      ["setup", "status"],
      ["research", "https://example.com"],
      ["ai", "suggest"],
      ["dashboard", "reports"],
      ["proposals", "list"],
      ["rules", "approve", "checkout.vat"],
      ["personas", "approve", "x"],
      ["tracking", "check"],
      ["pack", "check", "sa-commerce"],
      ["helper", "build"],
      ["skill", "install"],
      ["mcp"],
    ];
    for (const argv of examples) {
      expect(parseCommand(argv).command, argv.join(" ")).not.toBe("error");
    }
    expect(COMMAND_WORDS).toHaveLength(examples.length);
  });
});

describe("the program started for real", () => {
  // The entry runs from source through tsx, so no build is needed. It is linked the way npm
  // links a project's command.
  const ENTRY = path.resolve(import.meta.dirname, "..", "src", "cli", "main.ts");
  const TSX = pathToFileURL(createRequire(import.meta.url).resolve("tsx/esm")).href;

  it("prints the project form of the command when started from a project's node_modules", () => {
    const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "meyar-name-")));
    try {
      const bin = path.join(dir, "node_modules", ".bin");
      fs.mkdirSync(bin, { recursive: true });
      const link = path.join(bin, "meyar");
      try {
        fs.symlinkSync(ENTRY, link);
      } catch {
        return; // links need a privilege on some Windows setups
      }
      const out = execFileSync(process.execPath, ["--import", TSX, link, "--help"], {
        cwd: dir,
        encoding: "utf8",
      });
      expect(out).toContain("npx meyar init");
      expect(out).not.toMatch(/(?<![\p{L}\p{N}/@.\-_:])(?<!npx )meyar (init|run|inspect)/u);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }, 60_000);
});
