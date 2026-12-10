import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { ModelClient } from "../src/ai/client/client.js";
import type { AiSettings } from "../src/ai/types.js";
import { parseCommand } from "../src/cli/args.js";
import { type Io, type MainDeps, main } from "../src/cli/main.js";
import type { AdbFactory } from "../src/run/android.js";

/*
 * T054: no command of the run, the scenarios, the inspect or the map check starts the AI layer, and
 * no option or key of the layer is accepted by them. The recording dependencies below must never be
 * called by a refused command; the one command that runs without a browser is checked for the same.
 */

const UNKNOWN_OPTION = "An option is not known or is missing its value. See meyar --help.";
const STORE = "https://store.example.test";

/** The options `meyar run` accepts: the parser's OPTIONS table as it stood when T054 was written. */
const RUN_OPTIONS = [
  "pack",
  "config",
  "dir",
  "defaults",
  "force",
  "from",
  "report-dir",
  "previous",
  "yes",
  "confirm-permission",
  "mode",
  "url",
  "customer",
  "target",
  "language",
  "payment",
  "vat-registered",
  "map",
  "scenarios",
  "scenario",
  "platform",
  "steps",
  "out",
  "country",
  "stage",
  "flag",
  "json",
  "max-minutes",
  "no-sandbox",
  "headed",
  "help",
  "version",
] as const;

/** Options the table knows that `meyar run` refuses: the AI-only ones, and the Android-only ones on the web. */
const KNOWN_BUT_REFUSED_FOR_RUN = ["dry-run", "max-images", "dismissed", "open", "serial"] as const;

/** Names the layer would use. None may be accepted by any command. */
const AI_NAMES = [
  "ai",
  "enable-ai",
  "with-ai",
  "model",
  "base-url",
  "key-env",
  "interface",
] as const;

/**
 * Flags that must be refused by every command below. `--max-minutes` is not here: `meyar run`, inspect
 * and map check take it as their own time cap, so it is not an AI option for them.
 */
const REFUSED_FLAGS: readonly (readonly string[])[] = [
  ["--ai"],
  ["--ai=on"],
  ["--model", "llava:13b"],
  ["--base-url", "http://127.0.0.1:9/v1"],
  ["--key-env", "MEYAR_AI_KEY"],
  ["--interface", "chat"],
  ["--enable-ai"],
  ["--with-ai"],
  ["--dry-run"],
  ["--max-images", "3"],
  ["--dismissed", "meyar.dismissed.yaml"],
];

/** Every command the parser gives a browser run to, with the options each one is typed with. */
const BROWSER_COMMANDS: readonly (readonly string[])[] = [
  ["run", STORE],
  ["run"],
  ["scenarios", "status"],
  ["scenarios", "propose"],
  ["scenarios", "approve", "product-to-checkout"],
  ["inspect", STORE],
  ["map", "check", STORE, "--pack", "sa-commerce"],
  ["map-check", STORE, "--pack", "sa-commerce"],
  ["map"],
];

/** Accepted by the parser in at least one of the two forms: alone, or followed by a value. */
function parserAccepts(name: string): boolean {
  return [[`--${name}`], [`--${name}`, "x"]].some((flags) => {
    const parsed = parseCommand(["run", STORE, ...flags]);
    return !(parsed.command === "error" && parsed.message === UNKNOWN_OPTION);
  });
}

interface Recording {
  readonly deps: MainDeps;
  readonly calls: { connect: number; makeAiClient: number };
}

/** Dependencies that count every call and fail the test loudly if a refused command reaches one. */
function recordingDeps(): Recording {
  const calls = { connect: 0, makeAiClient: 0 };
  const connect: AdbFactory = () => {
    calls.connect += 1;
    throw new Error("a refused command must not reach the Android sink");
  };
  const makeAiClient = (_settings: AiSettings, _readKey: () => string | null): ModelClient => {
    calls.makeAiClient += 1;
    throw new Error("a refused command must not reach the model client");
  };
  return { deps: { connect, makeAiClient }, calls };
}

interface Captured {
  readonly io: Io;
  readonly out: string[];
  readonly err: string[];
}

function captured(): Captured {
  const out: string[] = [];
  const err: string[] = [];
  return {
    out,
    err,
    io: {
      out: (text) => {
        out.push(text);
      },
      err: (text) => {
        err.push(text);
      },
    },
  };
}

let scratch: string;

beforeEach(() => {
  scratch = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-no-ai-"));
});

afterEach(() => {
  fs.rmSync(scratch, { recursive: true, force: true });
});

describe("the run's option table is the expected list", () => {
  it("accepts exactly the run options written in the test", () => {
    const universe = [...RUN_OPTIONS, ...KNOWN_BUT_REFUSED_FOR_RUN, ...AI_NAMES];
    const accepted = universe.filter((name) => parserAccepts(name));
    expect(accepted.sort()).toEqual([...RUN_OPTIONS].sort());
  });

  it("refuses the known-but-refused and the AI names for run", () => {
    for (const name of [...KNOWN_BUT_REFUSED_FOR_RUN, ...AI_NAMES]) {
      expect(parserAccepts(name), `--${name}`).toBe(false);
    }
  });
});

describe("no command accepts an AI option", () => {
  for (const command of BROWSER_COMMANDS) {
    for (const flags of REFUSED_FLAGS) {
      it(`refuses ${[...command, ...flags].join(" ")} with exit 2, one line, and nothing run`, async () => {
        const { deps, calls } = recordingDeps();
        const capture = captured();
        const code = await main([...command, ...flags], capture.io, deps);
        expect(code).toBe(2);
        expect(capture.out).toEqual([]);
        expect(capture.err).toHaveLength(1);
        expect(capture.err[0]?.split("\n")).toHaveLength(2);
        expect(calls).toEqual({ connect: 0, makeAiClient: 0 });
      });
    }
  }
});

describe("the commands that run without a browser never reach the layer", () => {
  it("scenarios status and pack check run, with an enabled ai block beside them, and make no model client", async () => {
    const config = path.join(scratch, "meyar.config.yaml");
    fs.writeFileSync(
      config,
      [
        "languages: [en]",
        "ai:",
        "  enabled: true",
        "  interface: chat",
        "  model: llava:13b",
        "  where: local",
        "  base_url: http://127.0.0.1:9/v1",
        "  key_env: MEYAR_TEST_NO_AI_KEY",
        "",
      ].join("\n"),
    );
    const scenarios = path.resolve(
      import.meta.dirname,
      "../../../fixtures/demo-store/meyar.scenarios.yaml",
    );

    const status = recordingDeps();
    const statusOut = captured();
    expect(
      await main(
        ["scenarios", "status", "--scenarios", scenarios, "--config", config],
        statusOut.io,
        status.deps,
      ),
    ).toBe(0);
    expect(statusOut.out.join("")).toContain("product-to-checkout");
    expect(status.calls).toEqual({ connect: 0, makeAiClient: 0 });

    const pack = recordingDeps();
    const packOut = captured();
    await main(["pack", "check", "sa-commerce", "--config", config], packOut.io, pack.deps);
    expect(pack.calls).toEqual({ connect: 0, makeAiClient: 0 });
    expect(packOut.err).toEqual([]);
  });
});
