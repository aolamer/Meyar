import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { PassThrough } from "node:stream";
import { afterEach, describe, expect, it } from "vitest";
import { createAsker } from "../src/cli/ask.js";
import { main } from "../src/cli/main.js";
import { QUESTIONS } from "../src/config/init.js";

/** Spec 010, FR-001 and FR-002: no profile holds an answer nobody gave (quickstart 1 and 2). */
const created: string[] = [];
afterEach(() => {
  for (const dir of created.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

/** Runs the command with this text on its standard input, read by the reader the command line uses. */
async function withInput(
  args: readonly string[],
  text: string,
  options: { app?: boolean; map?: boolean } = {},
) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-unanswered-"));
  created.push(dir);
  if (options.app === true) fs.mkdirSync(path.join(dir, "android"));
  if (options.map === true) fs.writeFileSync(path.join(dir, "meyar.map.json"), "{}");
  const input = new PassThrough();
  input.end(text);
  const asker = createAsker({ input, output: new PassThrough().resume(), person: false });
  let out = "";
  let err = "";
  const before = process.cwd();
  process.chdir(dir);
  try {
    const code = await main(args, {
      out: (line) => {
        out += line;
      },
      err: (line) => {
        err += line;
      },
      ask: asker.ask,
    });
    const file = path.join(dir, "meyar.config.yaml");
    return { code, out, err, config: fs.existsSync(file) ? fs.readFileSync(file, "utf8") : null };
  } finally {
    process.chdir(before);
    asker.close();
  }
}

describe("meyar init with nobody to answer", () => {
  it("writes nothing, exits 2 and lists every question with its option", async () => {
    const result = await withInput(["init"], "");
    expect(result.code).toBe(2);
    expect(result.config).toBeNull();
    expect(result.out).toBe("");
    for (const question of QUESTIONS) expect(result.err).toContain(question.option);
    expect(result.err).toContain("--defaults");
  });

  it("writes nothing when the input ends after two answers, and lists only what is open", async () => {
    const result = await withInput(["init"], "builder\nhttp://localhost:3000\n");
    expect(result.code).toBe(2);
    expect(result.config).toBeNull();
    expect(result.err).not.toContain("--mode <");
    expect(result.err).not.toContain("--url <");
    expect(result.err).toContain("--vat-registered <yes|no>");
  });

  it("does not list what an option answered", async () => {
    const result = await withInput(["init", "--vat-registered", "yes"], "");
    expect(result.code).toBe(2);
    expect(result.err).not.toContain("--vat-registered");
  });

  it("lists the app question when the project holds an app", async () => {
    const result = await withInput(["init"], "", { app: true });
    expect(result.err).toContain("--apps <test|read_only|full>");
  });

  it("stops the same way when the command has no way to ask", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-unanswered-"));
    created.push(dir);
    const out = path.join(dir, "meyar.config.yaml");
    const code = await main(["init", "--out", out], { out: () => {}, err: () => {} });
    expect(code).toBe(2);
    expect(fs.existsSync(out)).toBe(false);
  });
});

describe("meyar init with answers", () => {
  it("takes answers piped in all at once, and an empty line as the default shown", async () => {
    const answers = ["builder", "", "SA", "b2c", "ar en", "mada", "pre_launch", "yes", "all"];
    const result = await withInput(["init"], `${answers.join("\n")}\n`);
    expect(result.err).toBe("");
    expect(result.code).toBe(0);
    expect(result.config).toContain("vat_registered");
    expect(result.config).toContain("- mada");
  });

  it("takes the last answer when its line has no end", async () => {
    const answers = ["builder", "", "SA", "b2c", "ar", "mada", "pre_launch", "yes", "all"];
    expect((await withInput(["init"], answers.join("\n"))).config).toContain("vat_registered");
  });
});

describe("a person at a terminal", () => {
  it("never answers a question with a line typed before it was asked", async () => {
    const input = new PassThrough();
    const asker = createAsker({ input, output: new PassThrough().resume(), person: true });
    const first = asker.ask("first? ");
    input.write("one\nyes\n");
    expect(await first).toBe("one");
    const second = asker.ask("second? ");
    input.write("no\n");
    expect(await second).toBe("no");
    asker.close();
  });
});

describe("what meyar init prints as the next command (FR-008)", () => {
  const next = (text: string) => /^Next: (.+)$/mu.exec(text)?.[1];

  it("looks at the store first when the project has no map, since a run cannot start without one", async () => {
    const address = "http://localhost:3000";
    const result = await withInput(["init", "--defaults", "--url", address], "");
    expect(next(result.out)).toBe(`meyar explore ${address}`);
    const none = await withInput(["init", "--defaults"], "");
    expect(next(none.out)).toBe("meyar explore <address>");
  });

  it("quotes an address that a shell would cut", async () => {
    const result = await withInput(
      ["init", "--defaults", "--url", "http://localhost:3000/?a=1&b=2"],
      "",
    );
    expect(next(result.out)).toBe('meyar explore "http://localhost:3000/?a=1&b=2"');
  });

  it("runs when the project has a map", async () => {
    const result = await withInput(["init", "--defaults", "--url", "http://localhost:3000"], "", {
      map: true,
    });
    expect(next(result.out)).toBe("meyar run");
  });
});
