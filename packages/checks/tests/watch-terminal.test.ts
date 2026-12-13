import { type ChildProcess, execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { startDemoStore } from "../../../fixtures/demo-store/src/server.js";
import { freePort, poll, portAnswers, watchProject } from "../../../tests/e2e/watch-helpers.js";

// Spec 010 (US8, W-S3, W-S8, FR-062): `meyar watch` in a real pseudo-terminal. `script` gives the command a terminal, so that
// a person's Ctrl+C is a real SIGINT and the question is read from a terminal. The child is a small program of this test
// that calls main() as the bottom of cli/main.ts does, with the asker of cli/ask.ts.

const ROOT = path.resolve(import.meta.dirname, "../../..");
const TSX = pathToFileURL(createRequire(import.meta.url).resolve("tsx/esm")).href;
const HAS_SCRIPT = process.platform !== "win32" && hasCommand("script");
const TIMEOUT = 120_000;
/** A terminal escape sequence (colours, cursor moves), which the output reads back without. */
const ESCAPE = new RegExp(`${String.fromCharCode(27)}\\[[0-9;?]*[A-Za-z]`, "gu");
const scratch: string[] = [];
const children: ChildProcess[] = [];

function hasCommand(name: string): boolean {
  try {
    execFileSync("which", [name], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

afterAll(() => {
  for (const child of children.splice(0)) child.kill("SIGKILL");
  for (const dir of scratch.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

/** The child: main() with the terminal's asker, as the bottom of cli/main.ts builds it, and the test's screen and port. */
function childProgram(): string {
  const program = `import { createAsker } from ${JSON.stringify(path.join(ROOT, "packages/checks/src/cli/ask.ts"))};
import { main } from ${JSON.stringify(path.join(ROOT, "packages/checks/src/cli/main.ts"))};
const asker = createAsker({ input: process.stdin, output: process.stderr, person: process.stdin.isTTY === true });
const port = Number(process.env.WATCH_PORT);
const code = await main(process.argv.slice(2), {
  out: (text) => process.stdout.write(text),
  err: (text) => process.stderr.write(text),
  ask: (prompt) => asker.ask(prompt),
  release: () => asker.release(),
  interrupted: () => asker.interrupted(),
}, {
  interactive: process.stdin.isTTY === true,
  hasScreen: true,
  watchHeaded: false,
  watchLaunchArgs: [\`--remote-debugging-port=\${port}\`],
  today: "2026-12-13",
});
asker.close();
process.exitCode = code;
`;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-watch-pty-"));
  scratch.push(dir);
  const file = path.join(dir, "watch-child.mts");
  fs.writeFileSync(file, program);
  return file;
}

interface Terminal {
  readonly child: ChildProcess;
  output(): string;
  type(text: string): void;
  exit(): Promise<number | null>;
}

/** Runs the child in a pseudo-terminal under `script`; its output and its exit code are read back. */
function inTerminal(args: readonly string[], port: number, program: string): Terminal {
  let out = "";
  const quoted = [program, ...args].map((part) => `'${part.replaceAll("'", "'\\''")}'`).join(" ");
  const child = spawn("script", ["-qec", `node --import ${TSX} ${quoted}`, "/dev/null"], {
    cwd: ROOT,
    env: { ...process.env, WATCH_PORT: String(port) },
    stdio: ["pipe", "pipe", "pipe"],
  });
  children.push(child);
  child.stdout.on("data", (chunk: Buffer) => {
    out += chunk.toString("utf8");
  });
  child.stderr.on("data", (chunk: Buffer) => {
    out += chunk.toString("utf8");
  });
  const closed = new Promise<number | null>((resolve) =>
    child.on("close", (code) => resolve(code)),
  );
  return {
    child,
    output: () => out.replace(ESCAPE, ""),
    type: (text) => {
      child.stdin.write(text);
    },
    exit: () => closed,
  };
}

/** Waits until the terminal shows the text; the process must still be running. */
async function waitFor(terminal: Terminal, text: string): Promise<void> {
  await poll(async () => (terminal.output().includes(text) ? true : undefined), `"${text}"`);
}

describe.skipIf(!HAS_SCRIPT)("meyar watch in a real terminal", () => {
  it(
    "a person answers yes, presses Ctrl+C in the window, answers no; the report's code is the exit code",
    async () => {
      const store = await startDemoStore({ variants: ["lists"] });
      try {
        const port = await freePort();
        const project = await watchProject(store.address, scratch);
        const terminal = inTerminal(
          [
            "watch",
            "--config",
            project.config,
            "--map",
            project.map,
            "--scenarios",
            project.scenarios,
            "--no-sandbox",
            "--tracking",
            project.tracking,
            "--report-dir",
            path.join(project.dir, "watched"),
          ],
          port,
          childProgram(),
        );
        await waitFor(terminal, "Does this store take test orders only?");
        terminal.type("yes\r");
        await waitFor(terminal, "It is your turn");
        terminal.type("\x03");
        await waitFor(terminal, "Did the store confirm the order?");
        terminal.type("no\r");
        const code = await terminal.exit();
        const text = terminal.output();
        expect(code, text).toBe(0);
        expect(text).toContain("Report:");
        const json = JSON.parse(
          fs.readFileSync(path.join(project.dir, "watched", "watched.json"), "utf8"),
        ) as { order_completed_by_word: string };
        expect(json.order_completed_by_word).toBe("no");
        expect(await portAnswers(port)).toBe(false);
      } finally {
        await store.close();
      }
    },
    TIMEOUT,
  );

  it(
    "Ctrl+C at the first question exits 130 and opens no page",
    async () => {
      const store = await startDemoStore({ variants: ["lists"] });
      try {
        const port = await freePort();
        const project = await watchProject(store.address, scratch);
        const terminal = inTerminal(
          [
            "watch",
            "--config",
            project.config,
            "--map",
            project.map,
            "--scenarios",
            project.scenarios,
            "--no-sandbox",
            "--tracking",
            project.tracking,
            "--report-dir",
            path.join(project.dir, "watched"),
          ],
          port,
          childProgram(),
        );
        await waitFor(terminal, "Does this store take test orders only?");
        terminal.type("\x03");
        expect(await terminal.exit()).toBe(130);
        expect(terminal.output()).not.toContain("It is your turn");
        expect(Object.keys(store.state.requestCounts)).toEqual([]);
        expect(fs.existsSync(path.join(project.dir, "watched"))).toBe(false);
      } finally {
        await store.close();
      }
    },
    TIMEOUT,
  );

  it(
    "Ctrl+C while Meyar walks exits 130 with no report and no browser left",
    async () => {
      const store = await startDemoStore({ variants: ["lists"] });
      try {
        const port = await freePort();
        const project = await watchProject(store.address, scratch);
        const terminal = inTerminal(
          [
            "watch",
            "--scenario",
            "clicked-from-search",
            "--config",
            project.config,
            "--map",
            project.map,
            "--scenarios",
            project.scenarios,
            "--no-sandbox",
            "--tracking",
            project.tracking,
            "--report-dir",
            path.join(project.dir, "watched"),
          ],
          port,
          childProgram(),
        );
        await waitFor(terminal, "Does this store take test orders only?");
        terminal.type("yes\r");
        // Ctrl+C in the same instant as Enter can still be taken by the question's reader: wait for the walk itself.
        await poll(
          async () => (Object.keys(store.state.requestCounts).length > 0 ? true : undefined),
          "the walk to open the store",
        );
        terminal.type("\x03");
        const code = await terminal.exit();
        expect(code, terminal.output()).toBe(130);
        expect(terminal.output()).not.toContain("It is your turn");
        expect(fs.existsSync(path.join(project.dir, "watched"))).toBe(false);
        await poll(
          async () => ((await portAnswers(port)) ? undefined : true),
          "the browser to close",
        );
      } finally {
        await store.close();
      }
    },
    TIMEOUT,
  );
});
