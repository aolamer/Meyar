import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { parseCommand, type RunArgs } from "../src/cli/args.js";
import { type Io, main } from "../src/cli/main.js";
import { resolveRun } from "../src/cli/resolve.js";
import { FileError } from "../src/files.js";
import { bundledPackIds, resolvePackReference } from "../src/pack/bundled.js";
import { RunError } from "../src/scan/errors.js";

const created: string[] = [];
afterEach(() => {
  for (const dir of created.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});
function scratch(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-cli-"));
  created.push(dir);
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

function runArgs(extra: string[]): RunArgs {
  const parsed = parseCommand(["run", ...extra]);
  if (parsed.command !== "run") throw new Error(`parsed as ${parsed.command}`);
  return parsed.args;
}

describe("meyar init", () => {
  it("writes a config without asking when --defaults is given", async () => {
    const dir = scratch();
    const { code, out, asked } = await cli(["init", "--defaults"], dir);
    expect(code).toBe(0);
    expect(asked).toEqual([]);
    expect(out).toMatch(/Wrote meyar\.config\.yaml/u);
    expect(fs.readFileSync(path.join(dir, "meyar.config.yaml"), "utf8")).toMatch(/mode: builder/u);
  });

  it("asks only about what the options leave open", async () => {
    const dir = scratch();
    const { code, asked } = await cli(
      [
        "init",
        "--mode",
        "builder",
        "--country",
        "SA",
        "--stage",
        "live",
        "--url",
        "http://localhost:3000",
      ],
      dir,
      // Four questions are left, then scope, which has no default: its answer is "all".
      ["", "", "", "", "all"],
    );
    expect(code).toBe(0);
    // The eight questions less the four given, plus scope.
    expect(asked.length).toBe(8 - 4 + 1);
  });

  it("refuses to replace a config unless --force is given", async () => {
    const dir = scratch();
    await cli(["init", "--defaults"], dir);
    const again = await cli(["init", "--defaults"], dir);
    expect(again.code).toBe(2);
    expect(again.err).toMatch(/already exists/u);
    expect((await cli(["init", "--defaults", "--force"], dir)).code).toBe(0);
  });

  it("audit mode is written only with the confirmation, and records the date", async () => {
    const dir = scratch();
    const without = await cli(
      ["init", "--defaults", "--mode", "audit", "--url", "https://shop.sa"],
      dir,
    );
    expect(without.code).toBe(2);
    expect(fs.existsSync(path.join(dir, "meyar.config.yaml"))).toBe(false);
    const withIt = await cli(
      ["init", "--defaults", "--mode", "audit", "--url", "https://shop.sa", "--confirm-permission"],
      dir,
    );
    expect(withIt.code).toBe(0);
    const text = fs.readFileSync(path.join(dir, "meyar.config.yaml"), "utf8");
    expect(text).toMatch(/permission:\s+confirmed: \d{4}-\d{2}-\d{2}/u);
    expect(text).toMatch(/environment: production/u);
  });

  it("reads the project folder and writes only the config file", async () => {
    const dir = scratch();
    const project = path.join(dir, "shop");
    fs.mkdirSync(project);
    fs.writeFileSync(
      path.join(project, "package.json"),
      JSON.stringify({ dependencies: { astro: "1" } }),
    );
    const before = fs.readdirSync(project);
    const { code } = await cli(["init", "--defaults", "--dir", project], dir);
    expect(code).toBe(0);
    expect(fs.readdirSync(project)).toEqual(before);
    expect(fs.readFileSync(path.join(dir, "meyar.config.yaml"), "utf8")).toMatch(/localhost:4321/u);
  });

  it("names the option that is wrong", () => {
    for (const bad of [
      ["init", "--mode", "wizard"],
      ["init", "--customer", "x"],
      ["init", "--vat-registered", "maybe"],
      ["init", "--country", "Saudi"],
      ["init", "stray"],
    ]) {
      expect(parseCommand(bad).command).toBe("error");
    }
  });
});

describe("which pack, address and profile a run uses", () => {
  const CONFIG = `version: 1
mode: builder
target: { url: "http://localhost:3000", environment: local }
countries: [SA]
project: { customer_type: b2b }
stage: pre_launch
flags: [vat_registered]
`;
  function withConfig(text: string): string {
    const dir = scratch();
    fs.writeFileSync(path.join(dir, "meyar.config.yaml"), text);
    return dir;
  }

  it("ships the Saudi pack and finds it by id", () => {
    expect(bundledPackIds()).toContain("sa-commerce");
    expect(path.basename(resolvePackReference("sa-commerce"))).toBe("sa-commerce");
    expect(() => resolvePackReference("nope")).toThrow(RunError);
  });

  it("takes the address, pack and profile from the config", () => {
    const resolved = resolveRun(runArgs([]), withConfig(CONFIG));
    expect(resolved.url).toBe("http://localhost:3000");
    expect(resolved.pack.id).toBe("sa-commerce");
    expect(resolved.profile).toMatchObject({
      countries: ["SA"],
      stage: "pre_launch",
      flags: ["vat_registered"],
      customerType: "b2b",
      mode: "builder",
    });
    expect(resolved.configFile).toMatch(/meyar\.config\.yaml$/u);
  });

  it("lets the command line beat the config", () => {
    const resolved = resolveRun(
      runArgs(["http://localhost:4000", "--stage", "live", "--flag", "sells_food"]),
      withConfig(CONFIG),
    );
    expect(resolved.url).toBe("http://localhost:4000");
    expect(resolved.profile.stage).toBe("live");
    expect(resolved.profile.flags).toEqual(["vat_registered", "sells_food"]);
  });

  it("works with no config when the pack is named", () => {
    const resolved = resolveRun(
      runArgs(["http://localhost:3000", "--pack", "sa-commerce"]),
      scratch(),
    );
    expect(resolved.profile.countries).toEqual(["SA"]);
    expect(resolved.configFile).toBeNull();
  });

  it("says what is missing instead of guessing", () => {
    const empty = scratch();
    expect(() => resolveRun(runArgs(["http://localhost:3000"]), empty)).toThrow(/--pack/u);
    expect(() => resolveRun(runArgs(["--pack", "sa-commerce"]), empty)).toThrow(/store address/u);
    expect(() => resolveRun(runArgs(["http://x.test", "--country", "AE"]), empty)).toThrow(
      /No bundled rule pack covers AE/u,
    );
  });

  it("refuses a config that is wrong, naming the file", () => {
    expect(() => resolveRun(runArgs([]), withConfig("version: 2\n"))).toThrow(FileError);
  });

  it("does not run research or monitor mode, and says they are coming soon", () => {
    const dir = withConfig(CONFIG.replace("mode: builder", "mode: monitor"));
    expect(() => resolveRun(runArgs([]), dir)).toThrow(/monitor mode is coming soon/u);
  });

  it("an audit permission is for one store, not for any address given on the command line", () => {
    const dir = withConfig(`version: 1
mode: audit
target: { url: "https://shop.example.sa" }
countries: [SA]
permission: { confirmed: 2026-12-06 }
`);
    expect(() => resolveRun(runArgs(["https://other.example.sa"]), dir)).toThrow(
      /permission in the config is for the store/u,
    );
    expect(resolveRun(runArgs(["https://shop.example.sa/cart"]), dir).url).toBe(
      "https://shop.example.sa/cart",
    );
    expect(resolveRun(runArgs([]), dir).profile.mode).toBe("audit");
  });
});
