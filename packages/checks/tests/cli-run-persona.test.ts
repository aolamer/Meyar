import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parseCommand, type RunArgs } from "../src/cli/args.js";
import { type Io, main } from "../src/cli/main.js";
import { approvePersonas } from "../src/personas/approve.js";
import { PERSONAS_FILE } from "../src/personas/schema.js";

// The run is faked: no browser, no store. The fake records the options the run would have started with.
const runChecks = vi.hoisted(() => vi.fn());
// The web run asks for signals.json's content beside the report (spec 008); the mock gives none.
vi.mock("../src/run/run.js", () => ({
  runChecks,
  runChecksWithSignals: async (options: unknown) => ({
    report: await runChecks(options),
    signals: null,
  }),
}));

const ADDRESS = "https://store.example.test";
const TODAY = "2026-12-07";
const PERSONA_FILE_TEXT = `version: 1
personas:
  - id: small-phone
    title: Small phone
    screen: phone-small
    language: ar
    text_size: largest
    dark_mode: true
  - id: plain-phone
    title: Plain phone
    screen: phone
    language: en
    text_size: small
    dark_mode: false
`;

const MAP = {
  version: 1,
  slots: { product: "/product/dates" },
  elements: {
    "product.add_to_cart": { page: "product", find: { role: "button", name: "Add" } },
  },
};

const created: string[] = [];
let before: string;
let root: string;

beforeEach(() => {
  runChecks.mockReset();
  runChecks.mockResolvedValue({ counts: { fail: 0 } });
  before = process.cwd();
  root = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-run-persona-"));
  created.push(root);
  process.chdir(root);
  fs.writeFileSync("meyar.map.json", JSON.stringify(MAP, null, 2));
  fs.writeFileSync("meyar.scenarios.yaml", "version: 1\nscenarios: []\n");
  fs.writeFileSync(PERSONAS_FILE, PERSONA_FILE_TEXT);
});

afterEach(() => {
  process.chdir(before);
  for (const dir of created.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

interface Run {
  readonly code: number;
  readonly out: string;
  readonly err: string;
}

async function run(argv: readonly string[]): Promise<Run> {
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
  // These tests check what reaches the run; the faked result has no report to write.
  const code = await main(argv[0] === "run" ? [...argv, "--no-report", "--all"] : argv, io);
  return { code, out, err };
}

function runArgs(extra: string[]): RunArgs {
  const parsed = parseCommand(["run", ...extra]);
  if (parsed.command !== "run") throw new Error(`parsed as ${parsed.command}`);
  return parsed.args;
}

/** The options the fake run was started with. */
function startedWith(): Record<string, unknown> {
  const call = runChecks.mock.calls[0];
  if (call === undefined) throw new Error("runChecks was not called");
  return call[0] as Record<string, unknown>;
}

describe("parsing meyar run --persona", () => {
  it("takes a persona id for a web run", () => {
    expect(runArgs([ADDRESS, "--persona", "small-phone"]).persona).toBe("small-phone");
  });

  it("is null when the flag is absent", () => {
    expect(runArgs([ADDRESS]).persona).toBeNull();
  });

  it("refuses an id that is not in the id format", () => {
    const parsed = parseCommand(["run", ADDRESS, "--persona", "Small_Phone"]);
    expect(parsed).toEqual({
      command: "error",
      message: "A persona id is lower-case words joined by hyphens, at most 60 characters.",
    });
  });

  it("takes a persona id for an Android run", () => {
    expect(runArgs(["--platform", "android", "--persona", "small-phone"]).persona).toBe(
      "small-phone",
    );
  });

  it("refuses --persona on the commands that do not take it", () => {
    for (const command of [
      ["inspect", ADDRESS],
      ["map", "check", ADDRESS, "--pack", "x"],
    ]) {
      const parsed = parseCommand([...command, "--persona", "small-phone"]);
      expect(parsed.command, command.join(" ")).toBe("error");
    }
  });
});

describe("meyar run --persona stops before anything starts", () => {
  it("refuses an id the personas file does not have, naming the fix", async () => {
    const result = await run([
      "run",
      ADDRESS,
      "--pack",
      "sa-commerce",
      "--persona",
      "ghost",
      "--json",
    ]);
    expect(result.code).toBe(2);
    expect(result.err).toContain("no persona ghost");
    expect(runChecks).not.toHaveBeenCalled();
  });

  it("refuses an unapproved persona, and names meyar personas approve", async () => {
    const result = await run([
      "run",
      ADDRESS,
      "--pack",
      "sa-commerce",
      "--persona",
      "small-phone",
      "--json",
    ]);
    expect(result.code).toBe(2);
    expect(result.err).toContain("persona small-phone is not approved");
    expect(result.err).toContain("meyar personas approve small-phone");
    expect(runChecks).not.toHaveBeenCalled();
  });

  it("refuses a persona changed after its approval, and names meyar personas approve", async () => {
    await approvePersonas(PERSONAS_FILE, ["small-phone"], TODAY);
    fs.writeFileSync(
      PERSONAS_FILE,
      fs.readFileSync(PERSONAS_FILE, "utf8").replace("text_size: largest", "text_size: large"),
    );
    const result = await run([
      "run",
      ADDRESS,
      "--pack",
      "sa-commerce",
      "--persona",
      "small-phone",
      "--json",
    ]);
    expect(result.code).toBe(2);
    expect(result.err).toContain("was changed after it was approved");
    expect(result.err).toContain("meyar personas approve small-phone");
    expect(runChecks).not.toHaveBeenCalled();
  });
});

describe("an approved persona reaches the run as the web persona", () => {
  it.each([
    ["small", 14],
    ["normal", 16],
    ["large", 18],
    ["largest", 21],
  ] as const)("gives text size %s the default of %i CSS pixels", async (textSize, px) => {
    const id = `size-${textSize}`;
    fs.writeFileSync(
      PERSONAS_FILE,
      `version: 1\npersonas:\n  - id: ${id}\n    title: Size\n    screen: tablet\n    language: en\n    text_size: ${textSize}\n    dark_mode: false\n`,
    );
    await approvePersonas(PERSONAS_FILE, [id], TODAY);
    const result = await run(["run", ADDRESS, "--pack", "sa-commerce", "--persona", id, "--json"]);
    expect(result.code).toBe(0);
    expect(startedWith().persona).toEqual({
      id,
      screen: { width: 800, height: 1280, scale: 2 },
      language: "en",
      textSize,
      defaultFontPx: px,
      darkMode: false,
    });
  });

  it("maps the screen, the language and the dark mode of an approved Arabic persona", async () => {
    await approvePersonas(PERSONAS_FILE, ["small-phone"], TODAY);
    const result = await run([
      "run",
      ADDRESS,
      "--pack",
      "sa-commerce",
      "--persona",
      "small-phone",
      "--json",
    ]);
    expect(result.code).toBe(0);
    expect(startedWith().persona).toEqual({
      id: "small-phone",
      screen: { width: 360, height: 640, scale: 2 },
      language: "ar",
      textSize: "largest",
      defaultFontPx: 21,
      darkMode: true,
    });
  });

  it("passes no persona key at all when the run has no --persona", async () => {
    const result = await run(["run", ADDRESS, "--pack", "sa-commerce", "--json"]);
    expect(result.code).toBe(0);
    expect(Object.keys(startedWith())).not.toContain("persona");
  });
});
