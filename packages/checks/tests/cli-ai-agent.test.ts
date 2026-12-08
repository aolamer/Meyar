import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { ModelClient } from "../src/ai/client/client.js";
import { type Io, type MainDeps, main } from "../src/cli/main.js";

const AGENT_CONFIG = [
  "languages: [en]",
  "ai:",
  "  enabled: true",
  "  interface: agent",
  "  model: claude-code",
  "  where: hosted",
  "",
].join("\n");

let root: string;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-cli-ai-agent-"));
});

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

function configFile(): string {
  const file = path.join(root, "meyar.config.yaml");
  fs.writeFileSync(file, AGENT_CONFIG);
  return file;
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
  /** How many times the command made a model client. */
  made: number;
}

/** Deps whose client would be the stand-in; a refusal must never make one. */
function depsWith(probe: Probe): MainDeps {
  return {
    makeAiClient: (_settings, readKey) => {
      probe.made += 1;
      const client: ModelClient = {
        interface: "chat",
        async ask() {
          readKey();
          return { ok: false, why: "unreachable" };
        },
      };
      return client;
    },
  };
}

const refusal = (action: string): string =>
  `meyar ai ${action} needs a model over HTTP: set interface to chat or messages (the agent route covers meyar ai review only)\n`;

describe("meyar ai commands that need a model over HTTP refuse the agent route", () => {
  it("meyar ai suggest exits 2 with the contract's message, and makes no client", async () => {
    const probe: Probe = { made: 0 };
    const result = await cli(["ai", "suggest", "--config", configFile()], depsWith(probe));
    expect(result.code).toBe(2);
    expect(result.err).toBe(refusal("suggest"));
    expect(result.out).toBe("");
    expect(probe.made).toBe(0);
  });

  it("meyar ai regress exits 2 with the contract's message, and makes no client", async () => {
    const probe: Probe = { made: 0 };
    const result = await cli(
      [
        "ai",
        "regress",
        path.join(root, "run"),
        "--note",
        "The delivery fee is in English only.",
        "--config",
        configFile(),
      ],
      depsWith(probe),
    );
    expect(result.code).toBe(2);
    expect(result.err).toBe(refusal("regress"));
    expect(result.out).toBe("");
    expect(probe.made).toBe(0);
  });

  it("meyar ai measure exits 2 with the contract's message, and makes no client", async () => {
    const probe: Probe = { made: 0 };
    const result = await cli(
      ["ai", "measure", "--cases", path.join(root, "cases"), "--config", configFile()],
      depsWith(probe),
    );
    expect(result.code).toBe(2);
    expect(result.err).toBe(refusal("measure"));
    expect(result.out).toBe("");
    expect(probe.made).toBe(0);
  });
});
