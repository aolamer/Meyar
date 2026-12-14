import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type ParsedCommand, parseCommand } from "../src/cli/args.js";
import { runResearchCommand } from "../src/cli/research.js";
import { createMcpHandlers } from "../src/mcp/tools.js";
import { createPublicAddressPolicy } from "../src/research/address-policy.js";
import { writeConfirmationForTests } from "../src/research/confirmation.js";
import type { ResearchDeps } from "../src/research/deps.js";
import type { ResearchOptions, ResearchOutcome } from "../src/research/visit.js";
import { runResearch } from "../src/research/visit.js";

/*
 * There is no way round the egress point from outside (spec 011, T026; D1): neither the command line, the visit's
 * options nor the tool's arguments hold a field that skips or replaces it, and a visit built from them starts one.
 */

const ADDRESS = "https://shop.example.test/";
/** What would name such a field. */
const WAY_ROUND = /egress|proxy|direct|session|launch|connect|bypass|load/iu;

let folder: string;

beforeAll(() => {
  folder = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-reach-"));
  writeConfirmationForTests("example.test", new Date(), { dir: folder }, "0.0.0");
});

afterAll(() => fs.rmSync(folder, { recursive: true, force: true }));

/** What the command hands the visit, taken at the seam. */
async function built(
  command: ParsedCommand,
): Promise<{ options: ResearchOptions; deps: ResearchDeps }> {
  if (command.command !== "research") throw new Error(`parsed ${command.command}`);
  let taken: { options: ResearchOptions; deps: ResearchDeps } | null = null;
  await runResearchCommand(
    { ...command.args, reportDir: path.join(folder, "out") },
    { out: () => {}, err: () => {} },
    {
      version: "0.0.0",
      stateDir: { dir: folder },
      policy: createPublicAddressPolicy({ resolve: async () => ["93.184.216.34"] }),
      run: async (options, deps): Promise<ResearchOutcome> => {
        taken = { options, deps };
        return { kind: "refused", code: "egress_unavailable" };
      },
    },
  );
  if (taken === null) throw new Error("the command built no visit");
  return taken;
}

const every = [
  "research",
  ADDRESS,
  "--max-pages",
  "3",
  "--max-minutes",
  "2",
  "--read-posts",
  "1",
  "--read-posts-per-visit",
  "2",
  "--keep-pictures",
  "--stories",
  "--lang",
  "en",
  "--json",
];

describe("no option, command or tool reaches past the egress point", () => {
  it("the parsed command line holds no such field, and there is no such option", () => {
    const parsed = parseCommand(every);
    if (parsed.command !== "research") throw new Error(`parsed ${parsed.command}`);
    expect(Object.keys(parsed.args).filter((key) => WAY_ROUND.test(key))).toEqual([]);
    for (const option of ["--no-egress", "--proxy", "--direct", "--no-proxy-server"]) {
      expect(parseCommand(["research", ADDRESS, option]).command, option).toBe("error");
    }
  });

  it("the visit built from the command has no such option and starts the egress point", async () => {
    const { options, deps } = await built(parseCommand(every));
    expect(Object.keys(options).filter((key) => WAY_ROUND.test(key))).toEqual([]);
    // The seams that could replace a part of the visit are the tests' alone: the command sets none.
    expect(deps.openSession).toBeUndefined();
    expect(deps.load).toBeUndefined();
    expect(deps.startEgress).toBeUndefined();
    // With none set, a visit starts the real egress point before its first request: one that fails to start refuses it.
    const outcome = await runResearch(
      { ...options, outDir: path.join(folder, "out") },
      {
        ...deps,
        startEgress: async () => {
          throw new Error("asked to start");
        },
      },
    );
    expect(outcome).toMatchObject({ kind: "refused", code: "egress_unavailable" });
  });

  it("the tool's input holds no such field and takes no other", () => {
    const tool = createMcpHandlers({
      projectDir: folder,
      version: "0.0.0",
      run: async () => ({ code: 0, out: "", err: "" }),
    }).tools.find((entry) => entry.name === "meyar_research");
    const schema = tool?.inputSchema as {
      properties: Record<string, unknown>;
      additionalProperties: boolean;
    };
    expect(schema.additionalProperties).toBe(false);
    expect(Object.keys(schema.properties).filter((key) => WAY_ROUND.test(key))).toEqual([]);
  });
});
