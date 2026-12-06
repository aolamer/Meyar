import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import type { Readable, Writable } from "node:stream";
import { createServer } from "../mcp/protocol.js";
import { createMcpHandlers, type RunCli } from "../mcp/tools.js";
import { RunError } from "../scan/errors.js";
import type { McpArgs } from "./args.js";

/**
 * `meyar mcp`: serves Meyar's tools to an agent that speaks the Model Context Protocol, over standard
 * input and output, for the project in `--dir`. For Claude Desktop, which has no terminal; the `.mcpb`
 * bundle starts it. Nothing is ever written to standard output but protocol messages.
 */
export async function serveMcp(
  args: McpArgs,
  deps: {
    readonly input: Readable;
    readonly output: Writable;
    readonly run: RunCli;
    readonly version: string;
  },
): Promise<number> {
  const dir = path.resolve(args.dir);
  if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) {
    throw new RunError("invalid_options", "The project folder does not exist");
  }
  // The folder is the project, for everything that looks for a file by its usual name in the current
  // folder. Put back when the server ends, so a program that embeds it is left where it was.
  const startedIn = process.cwd();
  process.chdir(dir);
  // A client that goes away while a run is going must not take the process down with a write error.
  deps.output.on("error", () => {});
  const send = (line: string): void => {
    deps.output.write(`${line}\n`);
  };
  const server = createServer(
    createMcpHandlers({ projectDir: dir, version: deps.version, run: deps.run }),
    send,
  );
  const lines = readline.createInterface({
    input: deps.input,
    crlfDelay: Number.POSITIVE_INFINITY,
  });
  const pending: Promise<unknown>[] = [];
  lines.on("line", (line) => {
    pending.push(
      server.receive(line).then((answer) => {
        if (answer !== null) send(answer);
      }),
    );
  });
  try {
    await new Promise<void>((resolve) => lines.once("close", resolve));
    await Promise.all(pending);
  } finally {
    process.chdir(startedIn);
  }
  return 0;
}
