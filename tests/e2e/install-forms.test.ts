import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/*
 * Spec 010, T090 (SC-007, FR-007, FR-008): the commands of the README's first page work as printed, for each way of
 * installing, and the next command each one prints is in that way's own form. The package is packed once, by the
 * repository's own pack step (prepack). Each install and each run then uses that tarball where the README names the
 * registry package, and nothing else is changed. HOME, the npm
 * cache and the global prefix are folders of this test, so nothing is installed outside them. npm fetches the
 * package's dependencies from the registry, as any install does; the package itself is not fetched.
 */

const ROOT = path.resolve(import.meta.dirname, "../..");
const PACKAGE = path.join(ROOT, "packages", "checks");
const README = path.join(ROOT, "README.md");
const PACKAGE_NAME = "@aolamer/meyar";
const DEMO_ADDRESS = "http://127.0.0.1:4155";
const FIRST_PAGE_END = "## Try it on the demo store";
const windows = process.platform === "win32";
const LONG = 900_000;

const { version } = JSON.parse(fs.readFileSync(path.join(PACKAGE, "package.json"), "utf8")) as {
  version: string;
};

/** The three ways to install, each with the start of its first command and the form of its next command. */
const FORMS = [
  { name: "a global install", start: "npm install -g", command: "meyar" },
  { name: "a project install", start: "npm install --save-dev", command: "npx meyar" },
  { name: "a one-off run", start: "npx --yes", command: `npx ${PACKAGE_NAME}@${version}` },
] as const;

/**
 * The page's `init` asks in a terminal, and this test has none: the command must then say which questions are open and write
 * nothing. The same command with the answers as options writes the profile, and prints what comes next.
 */
const ANSWERS =
  `--mode builder --url ${DEMO_ADDRESS} --country SA --language ar --payment mada --vat-registered yes --stage pre_launch --customer b2c --scope all`.split(
    " ",
  );

/** One command, as the words a reader types. */
type Command = string[];

/**
 * The bash blocks of the first page (the text before the demo section), each as its commands: one list of words per
 * line. Comment lines and blank lines are left out.
 */
function firstPageBlocks(): Command[][] {
  const text = fs.readFileSync(README, "utf8");
  const firstPage = text.slice(0, text.indexOf(FIRST_PAGE_END));
  return [...firstPage.matchAll(/^```bash\n([\s\S]*?)^```$/gmu)].map((block) =>
    (block[1] ?? "")
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line !== "" && !line.startsWith("#"))
      .map((line) => line.split(/\s+/u)),
  );
}

let root: string;
let home: string;
let cache: string;
let prefix: string;
let tarball: string;

/** The environment of one command: HOME, the cache and the global prefix are this test's folders. */
function envOf(binDir: string | null): NodeJS.ProcessEnv {
  const inherited = process.env.PATH ?? "";
  return {
    ...process.env,
    PATH: binDir === null ? inherited : [binDir, inherited].join(path.delimiter),
    HOME: home,
    USERPROFILE: home,
    npm_config_cache: cache,
    npm_config_prefix: prefix,
    npm_config_update_notifier: "false",
    npm_config_fund: "false",
    npm_config_audit: "false",
  };
}

/** The registry name of the package, with or without a version. */
const PACKAGE_SPEC = /^@aolamer\/meyar(@[\w.-]+)?$/u;

/** One word with the packed file in place of the registry name. */
function asPacked(word: string): string {
  return PACKAGE_SPEC.test(word) ? tarball : word;
}

/**
 * A command with the packed file where the registry name is. `npx --yes <name> ...` runs the package's command named
 * by the first word after it, which a tarball does not have, so it becomes `--package=<file> meyar`: the same package,
 * and the same command.
 */
function packed(words: readonly string[]): Command {
  const [first = "", second = "", third = "", ...rest] = words;
  if (first === "npx" && second === "--yes" && PACKAGE_SPEC.test(third)) {
    return [first, second, `--package=${tarball}`, "meyar", ...rest.map(asPacked)];
  }
  return words.map(asPacked);
}

function run(words: readonly string[], cwd: string, env: NodeJS.ProcessEnv) {
  const [command = "", ...args] = words;
  const file = windows && (command === "npm" || command === "npx") ? `${command}.cmd` : command;
  const result = spawnSync(file, args, {
    cwd,
    env,
    encoding: "utf8",
    shell: windows,
    timeout: LONG,
  });
  return { status: result.status, output: `${result.stdout ?? ""}${result.stderr ?? ""}` };
}

beforeAll(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-forms-"));
  home = path.join(root, "home");
  cache = path.join(root, "cache");
  prefix = path.join(root, "prefix");
  for (const dir of [home, cache, prefix]) fs.mkdirSync(dir, { recursive: true });
  // `npm pack` runs the package's prepack step, which builds it: this is the one pack of the test.
  const output = execFileSync(
    windows ? "npm.cmd" : "npm",
    ["pack", "--json", "--pack-destination", root],
    { cwd: PACKAGE, env: envOf(null), encoding: "utf8", shell: windows, timeout: LONG },
  );
  const [packedFile] = JSON.parse(output.slice(output.indexOf("["))) as { filename: string }[];
  tarball = path.join(root, packedFile?.filename ?? "");
}, LONG);

afterAll(() => {
  if (root !== undefined) fs.rmSync(root, { recursive: true, force: true });
});

describe("the first page's commands, as printed, for each way of installing", () => {
  it("has one block for each way of installing, starting with that way's install", () => {
    const blocks = firstPageBlocks();
    expect(blocks).toHaveLength(FORMS.length);
    FORMS.forEach((form, index) => {
      expect(blocks[index]?.[0]?.join(" ")).toMatch(new RegExp(`^${form.start}`, "u"));
    });
  });

  it.each(FORMS)(
    "works for $name, and prints its next command in its own form",
    (form) => {
      const block = firstPageBlocks().find((commands) =>
        (commands[0] ?? []).join(" ").startsWith(form.start),
      );
      expect(block, `a first-page block that starts with ${form.start}`).toBeDefined();
      const work = fs.mkdtempSync(path.join(root, "work-"));
      let cwd = work;
      let binDir: string | null = null;
      let nextLine = "";
      for (const words of block ?? []) {
        if (words[0] === "npm" && words[1] === "install" && words.includes("--save-dev")) {
          cwd = path.join(work, "shop");
          fs.mkdirSync(cwd);
          fs.writeFileSync(
            path.join(cwd, "package.json"),
            `${JSON.stringify({ name: "shop", version: "1.0.0", private: true })}\n`,
          );
        }
        if (words[0] === "npm" && words[1] === "install" && words.includes("-g")) {
          binDir = windows ? prefix : path.join(prefix, "bin");
        }
        const result = run(packed(words), cwd, envOf(binDir));
        if (words.at(-1) !== "init") {
          expect(result.status, `${words.join(" ")}\n${result.output}`).toBe(0);
          continue;
        }
        const profile = path.join(cwd, "meyar.config.yaml");
        expect(result.status, result.output).toBe(2);
        expect(result.output).toContain("--country");
        expect(fs.existsSync(profile)).toBe(false);
        const answered = run(packed([...words, ...ANSWERS]), cwd, envOf(binDir));
        expect(answered.status, answered.output).toBe(0);
        expect(fs.existsSync(profile)).toBe(true);
        nextLine = /^Next: (.+)$/mu.exec(answered.output)?.[1]?.trim() ?? "";
      }
      // A project with no map cannot run yet, so the next command looks at the store first.
      expect(nextLine).toBe(`${form.command} explore ${DEMO_ADDRESS}`);
    },
    LONG,
  );
});
