import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { parseCommand, type RunArgs } from "../src/cli/args.js";
import { type Io, main } from "../src/cli/main.js";
import { DEFAULT_TRACKING_PLAN, resolveRun } from "../src/cli/resolve.js";
import { ConfigFileSchema } from "../src/config/schema.js";
import { RunError } from "../src/scan/errors.js";

const created: string[] = [];
afterEach(() => {
  for (const dir of created.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});
function scratch(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-tracking-"));
  created.push(dir);
  return dir;
}

/** A project folder whose config carries the given lines (indented under the tracking block, or none). */
function projectWith(extra: string, mode = "builder", stage = "pre_launch"): string {
  const dir = scratch();
  fs.writeFileSync(
    path.join(dir, "meyar.config.yaml"),
    `version: 1
mode: ${mode}
target: { url: "http://localhost:3000", environment: local }
countries: [SA]
stage: ${stage}
${extra}`,
  );
  return dir;
}

function runArgs(extra: string[]): RunArgs {
  const parsed = parseCommand(["run", ...extra]);
  if (parsed.command !== "run") throw new Error(`parsed as ${parsed.command}`);
  return parsed.args;
}

function parsedError(argv: string[]): string {
  const parsed = parseCommand(argv);
  if (parsed.command !== "error") throw new Error(`parsed as ${parsed.command}`);
  return parsed.message;
}

const BASE = { version: 1, mode: "builder", countries: ["SA"] };

describe("the tracking block in the config", () => {
  it("defaults to no sending, a 5 second wait and no plan when the block is absent", () => {
    const dir = projectWith("");
    const resolved = resolveRun(runArgs([]), dir);
    expect(resolved.tracking).toEqual({ send: false, waitSeconds: 5, plan: null, disabled: false });
  });

  it("fills the defaults when the block is present but empty", () => {
    const parsed = ConfigFileSchema.parse({ ...BASE, tracking: {} });
    expect(parsed.tracking).toEqual({ send: false, wait_seconds: 5 });
  });

  it("accepts a wait from 1 to 30 seconds, and refuses the rest", () => {
    for (const seconds of [1, 5, 30]) {
      expect(
        ConfigFileSchema.safeParse({ ...BASE, tracking: { wait_seconds: seconds } }).success,
      ).toBe(true);
    }
    for (const seconds of [0, -1, 31, 2.5, "5"]) {
      expect(
        ConfigFileSchema.safeParse({ ...BASE, tracking: { wait_seconds: seconds } }).success,
        String(seconds),
      ).toBe(false);
    }
  });

  it("takes a relative plan path and refuses an absolute one", () => {
    expect(
      ConfigFileSchema.safeParse({ ...BASE, tracking: { plan: "plans/meyar.tracking.yaml" } })
        .success,
    ).toBe(true);
    for (const plan of ["/etc/plan.yaml", "C:\\plans\\plan.yaml", "\\\\share\\plan.yaml"]) {
      expect(ConfigFileSchema.safeParse({ ...BASE, tracking: { plan } }).success, plan).toBe(false);
    }
  });

  it("refuses a key the block does not have", () => {
    expect(ConfigFileSchema.safeParse({ ...BASE, tracking: { sendd: true } }).success).toBe(false);
  });

  it("takes the plan from the config, relative to the config's folder", () => {
    const dir = projectWith("tracking: { plan: plans/events.yaml, wait_seconds: 12 }\n");
    const resolved = resolveRun(runArgs([]), dir);
    expect(resolved.tracking.plan).toBe(path.join(dir, "plans", "events.yaml"));
    expect(resolved.tracking.waitSeconds).toBe(12);
  });

  it("uses meyar.tracking.yaml beside the config when it exists and no plan is named", () => {
    const dir = projectWith("");
    expect(resolveRun(runArgs([]), dir).tracking.plan).toBeNull();
    fs.writeFileSync(path.join(dir, DEFAULT_TRACKING_PLAN), "version: 1\n");
    expect(resolveRun(runArgs([]), dir).tracking.plan).toBe(path.join(dir, DEFAULT_TRACKING_PLAN));
  });
});

describe("refusing send: true", () => {
  it("refuses on the live stage, with the contract's message, before any page", () => {
    const dir = projectWith("tracking: { send: true }\n", "builder", "live");
    expect(() => resolveRun(runArgs([]), dir)).toThrow(RunError);
    expect(() => resolveRun(runArgs([]), dir)).toThrow(
      "Tracking requests are always blocked on a live store. Remove `send: true`, or change the stage.",
    );
  });

  it("refuses when the live stage comes from the command line", () => {
    const dir = projectWith("tracking: { send: true }\n", "builder", "pre_launch");
    expect(() => resolveRun(runArgs(["--stage", "live"]), dir)).toThrow(/on a live store/u);
  });

  it("refuses in audit mode, naming the mode", () => {
    const dir = scratch();
    fs.writeFileSync(
      path.join(dir, "meyar.config.yaml"),
      `version: 1
mode: audit
target: { url: "http://localhost:3000", environment: local }
countries: [SA]
stage: prototype
tracking: { send: true }
`,
    );
    expect(() => resolveRun(runArgs([]), dir)).toThrow(RunError);
    expect(() => resolveRun(runArgs([]), dir)).toThrow(/blocked in audit mode/u);
  });

  it("allows send: true on a builder project that is not live", () => {
    const dir = projectWith("tracking: { send: true }\n", "builder", "prototype");
    expect(resolveRun(runArgs([]), dir).tracking.send).toBe(true);
  });

  it("refuses the run through the command, with exit 2 and no page opened", async () => {
    const dir = projectWith("tracking: { send: true }\n", "builder", "live");
    let err = "";
    const io: Io = {
      out: () => {},
      err: (text) => {
        err += text;
      },
      ask: async () => "",
    };
    const code = await main(
      ["run", "http://localhost:3000", "--config", path.join(dir, "meyar.config.yaml")],
      io,
    );
    expect(code).toBe(2);
    expect(err).toMatch(/Tracking requests are always blocked on a live store/u);
  });
});

describe("the tracking flags of meyar run", () => {
  it("reads --tracking and --no-tracking", () => {
    expect(runArgs([]).tracking).toBeNull();
    expect(runArgs([]).noTracking).toBe(false);
    expect(runArgs(["--tracking", "plan.yaml"]).tracking).toBe("plan.yaml");
    expect(runArgs(["--no-tracking"]).noTracking).toBe(true);
  });

  it("refuses the two together", () => {
    expect(parsedError(["run", "--tracking", "p.yaml", "--no-tracking"])).toMatch(
      /cannot be given together/u,
    );
  });

  it("refuses them on every other command", () => {
    for (const argv of [
      ["inspect", "http://x.test", "--tracking", "p.yaml"],
      ["explore", "http://x.test", "--no-tracking"],
      ["scenarios", "status", "--tracking", "p.yaml"],
    ]) {
      expect(parseCommand(argv).command, argv.join(" ")).toBe("error");
    }
  });

  it("makes --tracking win over the config's plan, and --no-tracking ignore it", () => {
    const dir = projectWith("tracking: { plan: plans/events.yaml }\n");
    const fromFlag = resolveRun(runArgs(["--tracking", "other.yaml"]), dir);
    expect(fromFlag.tracking).toMatchObject({
      plan: path.resolve(dir, "other.yaml"),
      disabled: false,
    });
    const ignored = resolveRun(runArgs(["--no-tracking"]), dir);
    expect(ignored.tracking).toMatchObject({ plan: null, disabled: true });
  });

  it("keeps send and the wait when --no-tracking is given", () => {
    const dir = projectWith("tracking: { send: true, wait_seconds: 9 }\n", "builder", "prototype");
    const resolved = resolveRun(runArgs(["--no-tracking"]), dir);
    expect(resolved.tracking).toEqual({ send: true, waitSeconds: 9, plan: null, disabled: true });
  });

  it("is listed in the help text", async () => {
    const { HELP_TEXT } = await import("../src/cli/args.js");
    expect(HELP_TEXT).toMatch(/--tracking <file>/u);
    expect(HELP_TEXT).toMatch(/--no-tracking/u);
  });
});
