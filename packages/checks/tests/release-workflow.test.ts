import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";

/**
 * The release workflow (`.github/workflows/release.yml`) is the one place that publishes to npm. It holds promises a
 * later edit could break with no other test noticing: only a version tag can publish, only after the owner approves the
 * `npm` environment (the constitution's owner approval), only one job can get the OIDC token npm trusts, and a run by
 * hand is a dry run. The workflow is read as YAML, so these checks need no GitHub.
 */

const ROOT = path.resolve(import.meta.dirname, "../../..");
const WORKFLOWS = path.join(ROOT, ".github", "workflows");

interface Step {
  readonly name?: string;
  readonly run?: string;
  readonly if?: string;
  readonly uses?: string;
  readonly with?: Record<string, unknown>;
}

interface Job {
  readonly if?: string;
  readonly outputs?: Record<string, string>;
  readonly needs?: string | readonly string[];
  readonly uses?: string;
  readonly environment?: string | { readonly name: string };
  readonly permissions?: Record<string, string>;
  readonly steps?: readonly Step[];
}

interface Workflow {
  readonly on: Record<string, unknown>;
  readonly permissions: Record<string, string>;
  readonly jobs: Record<string, Job>;
}

const releaseText = fs.readFileSync(path.join(WORKFLOWS, "release.yml"), "utf8");
const release = parse(releaseText) as Workflow;

/** The commands of a job's steps, each step's `run` once. */
function commands(job: Job): string[] {
  return (job.steps ?? []).flatMap((step) => (step.run === undefined ? [] : [step.run]));
}

/** True when the command publishes for real: `npm publish` without `--dry-run`. */
function publishesForReal(command: string): boolean {
  return /\bnpm\s+publish\b/u.test(command) && !/--dry-run\b/u.test(command);
}

describe("the release workflow", () => {
  it("starts on a version tag or by hand, and on nothing else", () => {
    expect(Object.keys(release.on).sort()).toEqual(["push", "workflow_dispatch"]);
    expect(release.on.push).toEqual({ tags: ["v*.*.*"] });
    expect(release.permissions).toEqual({ contents: "read" });
  });

  it("publishes in one job, on a tag push, behind the npm environment, after every check", () => {
    const publishing = Object.entries(release.jobs).filter(([, job]) =>
      commands(job).some(publishesForReal),
    );
    expect(publishing.map(([name]) => name)).toEqual(["publish"]);

    const publish = release.jobs.publish as Job;
    // A patch release skips verify (its commit's own ci run is checked in preflight), so the condition names its result as
    // success or skipped; a failure stops the publish.
    expect(publish.if).toContain(
      "github.event_name == 'push' && startsWith(github.ref, 'refs/tags/v')",
    );
    expect(publish.if).toContain("needs.preflight.result == 'success'");
    expect(publish.if).toContain(
      "(needs.verify.result == 'success' || needs.verify.result == 'skipped')",
    );
    expect(publish.if).not.toContain("failure");
    expect(publish.environment).toMatchObject({ name: "npm" });
    expect(publish.needs).toEqual(["preflight", "verify"]);
    expect(publish.permissions).toEqual({ contents: "read", "id-token": "write" });
  });

  it("gives the OIDC token and reads a secret in the publishing job only", () => {
    for (const [name, job] of Object.entries(release.jobs)) {
      if (name === "publish") continue;
      expect(job.permissions?.["id-token"], name).toBeUndefined();
    }
    const secretLines = releaseText.split("\n").filter((line) => line.includes("secrets."));
    expect(secretLines.map((line) => line.trim())).toEqual([
      "FIRST_PUBLISH_TOKEN: ${{ secrets.NPM_FIRST_PUBLISH_TOKEN }}",
    ]);
  });

  it("writes no token into .npmrc through setup-node, and caches nothing into a publishing job", () => {
    for (const job of Object.values(release.jobs)) {
      for (const step of job.steps ?? []) {
        if (!step.uses?.startsWith("actions/setup-node")) continue;
        expect(step.with?.["registry-url"]).toBeUndefined();
        expect(step.with?.["package-manager-cache"]).toBe(false);
      }
    }
  });

  it("checks the tag, main, the commit's ci run and the full iOS proof, and runs the demo store verification, before publishing", () => {
    const preflight = (release.jobs.preflight?.steps ?? []).map((step) => step.name);
    expect(preflight).toEqual([
      undefined,
      "The tag names the package's version",
      "The kind of release",
      "The commit is on main",
      "The ci workflow passed on this commit",
      "The npm environment has a required reviewer",
      "The commit has a green full iOS proof on leg A",
    ]);
    expect(release.jobs.verify?.uses).toBe("./.github/workflows/ci.yml");
    const proof = (release.jobs.preflight?.steps ?? []).find((step) =>
      step.name?.includes("full iOS proof"),
    );
    expect(proof?.if).toBe("steps.kind.outputs.kind == 'full'");
    const ci = parse(fs.readFileSync(path.join(WORKFLOWS, "ci.yml"), "utf8")) as Workflow;
    expect(Object.keys(ci.on)).toContain("workflow_call");
  });

  it("asks for the full iOS proof for every version except a patch release", () => {
    const step = (release.jobs.preflight?.steps ?? []).find(
      (s) => s.name === "The kind of release",
    );
    const pattern = /grep -Eq '([^']+)'/u.exec(step?.run ?? "")?.[1];
    expect(pattern).toBeDefined();
    const patch = new RegExp(pattern ?? "", "u");
    for (const version of ["0.2.1", "0.2.10", "1.4.2"])
      expect(patch.test(version), version).toBe(true);
    // x.y.0, a pre-release, a leading zero and anything unreadable all keep the strict path.
    for (const version of [
      "0.2.0",
      "0.3.0",
      "1.0.0",
      "0.3.0-rc.1",
      "0.2.01",
      "0.2.1-rc.1",
      "latest",
      "",
    ]) {
      expect(patch.test(version), version).toBe(false);
    }
  });

  it("asks every release, a patch release included, for a green ci run on the tagged commit", () => {
    // 0.2.1 was tagged on a commit whose ci run was red (the Claude Desktop extension could not start): a patch release
    // skips the verification below, and nothing else looked. This step is the gate of a patch release.
    const step = (release.jobs.preflight?.steps ?? []).find(
      (s) => s.name === "The ci workflow passed on this commit",
    );
    expect(step).toBeDefined();
    // No `if`: it does not depend on the kind of release.
    expect(step?.if).toBeUndefined();
    const run = step?.run ?? "";
    expect(run).toContain("actions/workflows/ci.yml/runs?head_sha=$GITHUB_SHA");
    // No run at all stops it, and so does any run that is not finished and green.
    expect(run).toMatch(/if \[ -z "\$runs" \]; then[\s\S]*?exit 1/u);
    expect(run).toMatch(/grep -qv ' completed success\$'; then[\s\S]*?exit 1/u);
    // It reads the runs with the job's own token, which may only read.
    expect(release.jobs.preflight?.permissions).toEqual({ contents: "read", actions: "read" });
    // Before the publish job can start: publish needs preflight to have succeeded.
    expect(release.jobs.publish?.if).toContain("needs.preflight.result == 'success'");
  });

  it("stops a release when the npm environment has no required reviewer, or cannot be read", () => {
    // Until 2026-12-12 the environment had only its tag policy: the publish job started four seconds after the
    // preflight, with nobody asked. The owner's approval is the constitution's rule, so the rule is checked, not assumed.
    const step = (release.jobs.preflight?.steps ?? []).find(
      (s) => s.name === "The npm environment has a required reviewer",
    );
    expect(step).toBeDefined();
    expect(step?.if).toBeUndefined();
    const run = step?.run ?? "";
    expect(run).toContain('gh api "repos/$GITHUB_REPOSITORY/environments/npm"');
    // It is the environment the publishing job names, and no other.
    expect(release.jobs.publish?.environment).toMatchObject({ name: "npm" });
    // A failed read stops it, and so does a count below one.
    expect(run).toMatch(/if ! environment=\$\(gh api [^\n]+\); then[\s\S]*?exit 1/u);
    expect(run).toContain('select(.type == "required_reviewers") | .reviewers[]?] | length');
    expect(run).toMatch(/if \[ "\$reviewers" -lt 1 \]; then[\s\S]*?exit 1/u);
    // It comes before the publish job can start, in the job the publish job needs.
    expect(release.jobs.publish?.needs).toContain("preflight");
  });

  it("decides the ci step the way the shell does: only finished, green runs pass", () => {
    // The step's test, `grep -qv ' completed success$'`, finds a line that is NOT a finished green run.
    const notGreen = (runs: string): boolean =>
      runs.split("\n").some((line) => !/ completed success$/u.test(line));
    expect(notGreen("1 completed success")).toBe(false);
    expect(notGreen("1 completed success\n2 completed success")).toBe(false);
    expect(notGreen("1 completed success\n2 completed failure")).toBe(true);
    expect(notGreen("1 completed success\n2 in_progress null")).toBe(true);
    expect(notGreen("1 completed cancelled")).toBe(true);
    expect(notGreen("1 queued null")).toBe(true);
  });

  it("skips the demo store verification for a patch release only", () => {
    expect(release.jobs.verify?.if).toBe("needs.preflight.outputs.kind == 'full'");
    expect(release.jobs.preflight?.outputs?.kind).toContain("steps.kind.outputs.kind");
  });

  it("runs by hand as a dry run only", () => {
    const dryRun = release.jobs["dry-run"] as Job;
    expect(dryRun.if).toContain("github.event_name == 'workflow_dispatch'");
    expect(dryRun.if).not.toContain("push");
    expect(dryRun.environment).toBeUndefined();
    expect(commands(dryRun).filter((command) => /\bnpm\s+publish\b/u.test(command))).toEqual([
      "npm publish --workspace packages/checks --access public --dry-run",
    ]);
  });

  it("publishes a package whose repository is the one npm's trusted publisher names", () => {
    const manifest = JSON.parse(
      fs.readFileSync(path.join(ROOT, "packages", "checks", "package.json"), "utf8"),
    ) as { name: string; repository: unknown };
    expect(manifest.name).toBe("@aolamer/meyar");
    expect(manifest.repository).toEqual({
      type: "git",
      url: "git+https://github.com/aolamer/Meyar.git",
      directory: "packages/checks",
    });
  });
});
