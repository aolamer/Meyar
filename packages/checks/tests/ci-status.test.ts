import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/**
 * `scripts/ci-status.mjs` reads a commit's gate job by job. It was written after a run was recorded as green from its
 * page while its Windows job was red, and a version was tagged on that commit. These tests give it saved answers
 * (`--from-file`), so they open no connection; what they pin is the verdict and the exit code a landing or a tag
 * script reads.
 */

const ROOT = path.resolve(import.meta.dirname, "../../..");
const SCRIPT = path.join(ROOT, "scripts", "ci-status.mjs");

interface Job {
  readonly name: string;
  readonly status: string;
  readonly conclusion: string | null;
}
interface Run {
  readonly id: number;
  readonly status: string;
  readonly conclusion: string | null;
  readonly jobs: readonly Job[];
}

const job = (name: string, conclusion: string | null, status = "completed"): Job => ({
  name,
  status,
  conclusion,
});

const GREEN_JOBS = [
  job("Typecheck, lint and test (ubuntu-latest)", "success"),
  job("Typecheck, lint and test (windows-latest)", "success"),
  job("Claude Desktop extension (ubuntu-latest)", "success"),
  job("Claude Desktop extension (windows-latest)", "success"),
];

let folder: string;

beforeAll(() => {
  folder = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-ci-status-"));
});

afterAll(() => {
  fs.rmSync(folder, { recursive: true, force: true });
});

let counter = 0;

function ask(runs: unknown, ...more: string[]): { code: number | null; out: string; err: string } {
  counter += 1;
  const file = path.join(folder, `runs-${counter}.json`);
  fs.writeFileSync(file, JSON.stringify(runs));
  const result = spawnSync(process.execPath, [SCRIPT, "--from-file", file, ...more], {
    encoding: "utf8",
    // No token reaches the script, and it must not need one.
    env: { ...process.env, GITHUB_TOKEN: "", GH_TOKEN: "" },
  });
  return { code: result.status, out: result.stdout, err: result.stderr };
}

describe("ci-status", () => {
  it("says green, and exits 0, only when every run is finished and every job passed", () => {
    const runs: Run[] = [{ id: 1, status: "completed", conclusion: "success", jobs: GREEN_JOBS }];
    const answer = ask(runs);
    expect(answer.code).toBe(0);
    expect(answer.out).toContain("GREEN");
    expect(answer.out).toContain("ok   Typecheck, lint and test (windows-latest): success");
    expect(answer.err).toBe("");
  });

  it("says red, and exits 1, when one job failed, naming the job", () => {
    // The shape of run 48948891174: three green jobs, the Windows tests red.
    const runs: Run[] = [
      {
        id: 48948891174,
        status: "completed",
        conclusion: "failure",
        jobs: [
          GREEN_JOBS[0] as Job,
          job("Typecheck, lint and test (windows-latest)", "failure"),
          GREEN_JOBS[2] as Job,
          GREEN_JOBS[3] as Job,
        ],
      },
    ];
    const answer = ask(runs);
    expect(answer.code).toBe(1);
    expect(answer.out).toContain("FAIL Typecheck, lint and test (windows-latest): failure");
    expect(answer.out).toContain("RED");
    expect(answer.out).not.toContain("GREEN");
  });

  it("lets a job decide before its run: a run called green with a red job is red", () => {
    const runs: Run[] = [
      {
        id: 2,
        status: "completed",
        conclusion: "success",
        jobs: [GREEN_JOBS[0] as Job, job("Claude Desktop extension (ubuntu-latest)", "failure")],
      },
    ];
    expect(ask(runs).code).toBe(1);
  });

  it("says red for a cancelled or timed-out job, and for a finished run with no job", () => {
    for (const conclusion of ["cancelled", "timed_out", "action_required", null]) {
      const runs: Run[] = [
        { id: 3, status: "completed", conclusion: "success", jobs: [job("a job", conclusion)] },
      ];
      expect(ask(runs).code, String(conclusion)).toBe(1);
    }
    expect(ask([{ id: 4, status: "completed", conclusion: "success", jobs: [] }]).code).toBe(1);
  });

  it("counts a skipped job as passed", () => {
    const runs: Run[] = [
      {
        id: 5,
        status: "completed",
        conclusion: "success",
        jobs: [GREEN_JOBS[0] as Job, job("Publish, dry run", "skipped")],
      },
    ];
    expect(ask(runs).code).toBe(0);
  });

  it("says not yet, and exits 2, when there is no run or a run is still going", () => {
    const none = ask([]);
    expect(none.code).toBe(2);
    expect(none.out).toContain("NOT YET: the workflow has not run on this commit.");

    const going = ask([
      {
        id: 6,
        status: "in_progress",
        conclusion: null,
        jobs: [
          GREEN_JOBS[0] as Job,
          job("Typecheck, lint and test (windows-latest)", null, "in_progress"),
        ],
      },
    ]);
    expect(going.code).toBe(2);
    expect(going.out).toContain("...  Typecheck, lint and test (windows-latest): in_progress");
    expect(going.out).toContain("NOT YET: a run is still queued or going.");
  });

  it("reads every run of the commit: one red run among green ones is red, and red wins over a run still going", () => {
    const green: Run = { id: 7, status: "completed", conclusion: "success", jobs: GREEN_JOBS };
    const red: Run = {
      id: 8,
      status: "completed",
      conclusion: "failure",
      jobs: [job("Typecheck, lint and test (windows-latest)", "failure")],
    };
    const going: Run = {
      id: 9,
      status: "queued",
      conclusion: null,
      jobs: [job("Typecheck, lint and test (ubuntu-latest)", null, "queued")],
    };
    expect(ask([green, red]).code).toBe(1);
    expect(ask([going, red]).code).toBe(1);
    expect(ask([green, going]).code).toBe(2);
    expect(ask([green, green]).code).toBe(0);
  });

  it("exits 3 with one line on standard error for an answer it cannot read or an option it does not know", () => {
    const notAList = ask({ workflow_runs: [] });
    expect(notAList.code).toBe(3);
    expect(notAList.err).toContain("ci-status: the file must hold a list of runs");
    expect(notAList.out).toBe("");

    const unknown = ask([], "--force");
    expect(unknown.code).toBe(3);
    expect(unknown.err).toContain("ci-status: unknown option --force");
  });

  it("is the script the root package names, with no option that turns a red answer green", () => {
    const scripts = (
      JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8")) as {
        scripts: Record<string, string>;
      }
    ).scripts;
    expect(scripts["ci:status"]).toBe("node scripts/ci-status.mjs");
    const text = fs.readFileSync(SCRIPT, "utf8");
    for (const word of ["--force", "--ignore", "--allow-failure", "--skip"]) {
      expect(text, word).not.toContain(word);
    }
  });
});
