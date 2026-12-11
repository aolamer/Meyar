import { describe, expect, it } from "vitest";
import { DEFAULT_REPORT_DIR, parseCommand } from "../src/cli/args.js";

function runArgs(extra: string[], withAddress = true) {
  const parsed = parseCommand(["run", ...(withAddress ? ["https://shop.test"] : []), ...extra]);
  if (parsed.command !== "run")
    throw new Error(`parsed as ${parsed.command}: ${JSON.stringify(parsed)}`);
  return parsed.args;
}

// A run leaves a report by default (the owner's decision, 2026-12-11); --no-report is the opt-out.
describe("meyar run: the report folder", () => {
  it("writes to meyar-report when no folder is named", () => {
    expect(DEFAULT_REPORT_DIR).toBe("meyar-report");
    expect(runArgs([]).reportDir).toBe("meyar-report");
    expect(runArgs(["--platform", "android"], false).reportDir).toBe("meyar-report");
    expect(runArgs(["--platform", "ios"], false).reportDir).toBe("meyar-report");
  });

  it("writes to the folder --report-dir names", () => {
    expect(runArgs(["--report-dir", "out/run-1"]).reportDir).toBe("out/run-1");
  });

  it("writes nothing with --no-report", () => {
    expect(runArgs(["--no-report"]).reportDir).toBeNull();
  });

  it("refuses --no-report together with --report-dir", () => {
    const parsed = parseCommand(["run", "https://shop.test", "--no-report", "--report-dir", "x"]);
    expect(parsed.command).toBe("error");
    expect(JSON.stringify(parsed)).toContain(
      "--report-dir and --no-report cannot be given together",
    );
  });

  it("refuses --no-report on every other command", () => {
    for (const argv of [
      ["inspect", "https://shop.test", "--no-report"],
      ["scenarios", "status", "--no-report"],
      ["explore", "https://shop.test", "--no-report"],
    ]) {
      expect(parseCommand(argv).command, argv.join(" ")).toBe("error");
    }
  });
});
