import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type Io, type MainDeps, main } from "../src/cli/main.js";
import { parseWorklistFile } from "../src/report/ai-files.js";
import { CASES_DIR } from "./support/ai-cases.js";

/** The agent route's settings: no address and no key, so nothing in this file can reach the network. */
const AGENT_CONFIG = [
  "languages: [en]",
  "ai:",
  "  enabled: true",
  "  interface: agent",
  "  model: claude-code",
  "  where: hosted",
  "",
].join("\n");

const VENDOR_WARNING = "Your agent may send these pictures to its vendor; Meyar cannot see where.";

const NEXT_STEP = (dir: string): string =>
  `Nothing was sent by Meyar. In your agent run /meyar:ai-review ${dir}, then run: meyar ai import ${dir}`;

let root: string;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-cli-agent-review-"));
});

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

function configFile(where: "local" | "hosted" = "hosted"): string {
  const file = path.join(root, "meyar.config.yaml");
  fs.writeFileSync(file, AGENT_CONFIG.replace("where: hosted", `where: ${where}`));
  return file;
}

/** A copy of the web-clean case as a report folder under the temporary root. */
function reportFolder(name = "run"): string {
  const dir = path.join(root, name);
  fs.cpSync(path.join(CASES_DIR, "web-clean"), dir, { recursive: true });
  return dir;
}

interface Result {
  readonly code: number;
  readonly out: string;
  readonly err: string;
}

async function cli(argv: readonly string[], deps: MainDeps = {}): Promise<Result> {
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
  const code = await main(argv, io, deps);
  return { code, out, err };
}

interface Probe {
  /** How many times the command made a model client, or read a key. */
  made: number;
}

/** Deps whose client maker throws: the agent route must never call it. */
function throwingDeps(probe: Probe): MainDeps {
  return {
    makeAiClient: () => {
      probe.made += 1;
      throw new Error("the agent route must not make a client");
    },
  };
}

/** Every file under `dir` with the sha256 of its bytes, keyed by the path relative to `dir`. */
function snapshot(dir: string): Map<string, string> {
  const out = new Map<string, string>();
  const walk = (folder: string): void => {
    for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
      const full = path.join(folder, entry.name);
      if (entry.isDirectory()) walk(full);
      else {
        const hash = crypto.createHash("sha256").update(fs.readFileSync(full)).digest("hex");
        out.set(path.relative(dir, full), hash);
      }
    }
  };
  walk(dir);
  return out;
}

function readWorklist(dir: string) {
  const parsed = parseWorklistFile(fs.readFileSync(path.join(dir, "ai", "worklist.json"), "utf8"));
  if (parsed === null) throw new Error("the worklist does not parse");
  return parsed;
}

describe("meyar ai review with interface agent: the worklist", () => {
  it("writes ai/worklist.json, prints the counts and the next step, and exits 0", async () => {
    const dir = reportFolder();
    const probe: Probe = { made: 0 };
    const result = await cli(["ai", "review", dir, "--config", configFile()], throwingDeps(probe));
    expect(result.code).toBe(0);
    expect(result.err).toBe("");
    const worklist = readWorklist(dir);
    const lines = result.out.split("\n");
    expect(lines[0]).toBe("Model: claude-code (agent, elsewhere)");
    expect(lines[1]).toBe(VENDOR_WARNING);
    expect(lines[2]).toBe(
      `Pictures listed for the agent: ${worklist.pictures.length}, left out: ${worklist.notListed.length}`,
    );
    expect(lines[3]).toBe(`Written: ${path.join(dir, "ai", "worklist.json")}`);
    expect(lines[4]).toBe(NEXT_STEP(dir));
    expect(worklist.pictures.length).toBeGreaterThan(0);
    expect(probe.made).toBe(0);
  });

  it("prints no vendor warning when the agent is declared local, in a real run and in a dry run", async () => {
    const dir = reportFolder();
    const config = configFile("local");
    const real = await cli(["ai", "review", dir, "--config", config]);
    expect(real.code).toBe(0);
    expect(real.out).not.toContain(VENDOR_WARNING);
    expect(real.out.split("\n")[0]).toBe("Model: claude-code (agent, on this machine)");
    const dry = await cli(["ai", "review", dir, "--config", config, "--dry-run"]);
    expect(dry.code).toBe(0);
    expect(dry.out).not.toContain(VENDOR_WARNING);
  });

  it("writes no ai/findings.json, no ai/disclosure.json and no other file under ai/", async () => {
    const dir = reportFolder();
    const probe: Probe = { made: 0 };
    await cli(["ai", "review", dir, "--config", configFile()], throwingDeps(probe));
    expect(fs.existsSync(path.join(dir, "ai", "findings.json"))).toBe(false);
    expect(fs.existsSync(path.join(dir, "ai", "disclosure.json"))).toBe(false);
    expect(fs.readdirSync(path.join(dir, "ai"))).toEqual(["worklist.json"]);
  });

  it("honours --max-images: the listed count is the cap and the rest are left out as cap", async () => {
    const dir = reportFolder();
    const probe: Probe = { made: 0 };
    const result = await cli(
      ["ai", "review", dir, "--config", configFile(), "--max-images", "1"],
      throwingDeps(probe),
    );
    expect(result.code).toBe(0);
    expect(result.out).toContain("Pictures listed for the agent: 1, left out: ");
    const worklist = readWorklist(dir);
    expect(worklist.capReached).toBe("images");
    expect(worklist.notListed.every((item) => item.why === "cap")).toBe(true);
  });

  it("accepts --max-minutes and ignores it", async () => {
    const dir = reportFolder();
    const probe: Probe = { made: 0 };
    const result = await cli(
      ["ai", "review", dir, "--config", configFile(), "--max-minutes", "1"],
      throwingDeps(probe),
    );
    expect(result.code).toBe(0);
    expect(readWorklist(dir).capReached).toBeNull();
  });
});

describe("meyar ai review with interface agent: --dry-run and the refusals", () => {
  it("--dry-run prints the plan and writes nothing at all", async () => {
    const dir = reportFolder();
    const before = snapshot(dir);
    const probe: Probe = { made: 0 };
    const result = await cli(
      ["ai", "review", dir, "--config", configFile(), "--dry-run"],
      throwingDeps(probe),
    );
    expect(result.code).toBe(0);
    expect(result.err).toBe("");
    expect(result.out.split("\n")[0]).toBe("Model: claude-code (agent, elsewhere)");
    expect(result.out.split("\n")[1]).toBe(VENDOR_WARNING);
    expect(result.out).toContain("Would list ");
    expect(result.out).toContain(" pictures for the agent:\n");
    expect(result.out).toContain("sha256 ");
    expect(result.out.endsWith("Nothing was written. Nothing was sent.\n")).toBe(true);
    expect(snapshot(dir)).toEqual(before);
    expect(fs.existsSync(path.join(dir, "ai"))).toBe(false);
    expect(probe.made).toBe(0);
  });

  it("exits 2 with the same message as today for a folder that is not a report", async () => {
    const dir = path.join(root, "not-a-report");
    fs.mkdirSync(dir);
    const probe: Probe = { made: 0 };
    const result = await cli(["ai", "review", dir, "--config", configFile()], throwingDeps(probe));
    expect(result.code).toBe(2);
    expect(result.err).toBe(
      "The folder is not a report: report.json is missing or cannot be read.\n",
    );
    expect(result.out).toBe("");
    expect(fs.existsSync(path.join(dir, "ai"))).toBe(false);
    expect(probe.made).toBe(0);
  });

  it("exits 0 and writes nothing when no picture can be listed", async () => {
    const dir = reportFolder();
    fs.rmSync(path.join(dir, "evidence"), { recursive: true, force: true });
    fs.rmSync(path.join(dir, "path.json"), { force: true });
    const before = snapshot(dir);
    const probe: Probe = { made: 0 };
    const result = await cli(["ai", "review", dir, "--config", configFile()], throwingDeps(probe));
    expect(result.code).toBe(0);
    expect(result.err).toBe("");
    expect(result.out).toContain("No picture can be listed for the agent: ");
    expect(result.out).toContain(" left out\n");
    expect(result.out).not.toContain("Written:");
    expect(snapshot(dir)).toEqual(before);
    expect(fs.existsSync(path.join(dir, "ai"))).toBe(false);
    expect(probe.made).toBe(0);
  });

  it("never makes a model client, even when the client maker would throw", async () => {
    const dir = reportFolder();
    const probe: Probe = { made: 0 };
    await cli(["ai", "review", dir, "--config", configFile()], throwingDeps(probe));
    await cli(["ai", "review", dir, "--config", configFile(), "--dry-run"], throwingDeps(probe));
    expect(probe.made).toBe(0);
  });
});
