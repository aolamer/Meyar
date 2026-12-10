import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { parseCommand } from "../src/cli/args.js";
import { type Io, main } from "../src/cli/main.js";
import type { Sim } from "../src/ios/types.js";

const HOST = "An iOS run needs a Mac with Xcode. Run it on one, or in a macOS CI job.";

let dir: string;
let before: string;

beforeEach(() => {
  // No config file in this folder: a host refusal must not read one.
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-cli-ios-smoke-"));
  before = process.cwd();
  process.chdir(dir);
});

afterEach(() => {
  process.chdir(before);
  fs.rmSync(dir, { recursive: true, force: true });
});

async function runCli(
  argv: readonly string[],
  deps: { platform?: string; iosConnect?: (udid: string | undefined) => Sim } = {},
): Promise<{ code: number; out: string; err: string }> {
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

describe("meyar run --platform ios: the command line", () => {
  it("stops on a host that is not macOS with the host message, before anything is read", async () => {
    const started = Date.now();
    const outcome = await runCli(["run", "--platform", "ios"], { platform: "linux" });
    expect(outcome).toEqual({ code: 2, out: "", err: `${HOST}\n` });
    expect(Date.now() - started).toBeLessThan(5000);
  });

  it("refuses an address with the exact message", () => {
    expect(parseCommand(["run", "https://store.example", "--platform", "ios"])).toEqual({
      command: "error",
      message: "An iOS run takes no address. The app is named by ios.app.",
    });
  });

  it("refuses --no-sandbox, --headed and --serial with a line that names the flag", async () => {
    const cases: [string[], string][] = [
      [["--no-sandbox"], "--no-sandbox does not apply to iOS."],
      [["--headed"], "--headed does not apply to iOS."],
      [
        ["--serial", "emulator-5554"],
        "--serial is the Android emulator flag and does not apply to iOS.",
      ],
    ];
    for (const [extra, message] of cases) {
      const outcome = await runCli(["run", "--platform", "ios", ...extra], { platform: "darwin" });
      expect(outcome.code, message).toBe(2);
      expect(outcome.err, message).toBe(`${message}\n`);
    }
  });

  it("refuses a --udid that is not an identifier of a Simulator", () => {
    const parsed = parseCommand(["run", "--platform", "ios", "--udid", "not-an-id"]);
    expect(parsed.command).toBe("error");
  });

  it("reads --udid into the run, and leaves --max-minutes to the iOS default", () => {
    const id = "5C2E8F0A-1B2C-4D3E-8F90-A1B2C3D4E5F6";
    const parsed = parseCommand(["run", "--platform", "ios", "--udid", id]);
    if (parsed.command !== "run") throw new Error(`parsed as ${parsed.command}`);
    expect(parsed.args.udid).toBe(id);
    expect(parsed.args.maxMinutes).toBeNull();
  });
});

describe("meyar helper build", () => {
  it("is a command of its own, and takes build and nothing else", () => {
    expect(parseCommand(["helper", "build"])).toEqual({ command: "helper-build" });
    expect(parseCommand(["helper"]).command).toBe("error");
    expect(parseCommand(["helper", "clean"]).command).toBe("error");
  });

  it("exits 2 with the host message off a Mac, starting nothing", async () => {
    const outcome = await runCli(["helper", "build"], { platform: "linux" });
    expect(outcome).toEqual({ code: 2, out: "", err: `${HOST}\n` });
  });

  it("says the helper is up to date when the cache already holds it", async () => {
    const sim = {
      toolsVersion: async () => ({ xcode: "26.6", build: "17F42" }),
      helperBuild: async () => ({ cached: true, xctestrun: "/cache/run.xctestrun" }),
    } as unknown as Sim;
    const outcome = await runCli(["helper", "build"], {
      platform: "darwin",
      iosConnect: () => sim,
    });
    expect(outcome.code).toBe(0);
    expect(outcome.out).toMatch(/^Xcode 26\.6 \(17F42\)\n/u);
    expect(outcome.out).toMatch(/Build log: .*helper-build\.log\n/u);
    expect(outcome.out).toMatch(/The helper is up to date\.\n$/u);
  });
});
