// Says whether a commit's gate passed, job by job, from GitHub's public API: every run of a workflow on the commit,
// and every job of each run. It exists because a run's page was once read as green when one of its jobs was red, and
// a version was tagged on that commit. Read the gate with this before a branch lands and before a release is tagged.
//
//   node scripts/ci-status.mjs [<commit>] [--workflow ci.yml] [--repo owner/name]
//   node scripts/ci-status.mjs --from-file runs.json        (a saved answer; opens no connection)
//
// The commit is HEAD when none is given. It exits with:
//   0  green: at least one run, and every run is finished with every job passed (a skipped job counts as passed);
//   1  red: a run or a job failed, was cancelled or timed out;
//   2  not yet: no run on the commit, or a run still queued or going;
//   3  the answer could not be read (the network, the API's hourly limit, a commit git does not know).
//
// It needs no token. GITHUB_TOKEN or GH_TOKEN, when set, is sent to raise the hourly limit, and is never printed.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { fileURLToPath } from "node:url";

const API = "https://api.github.com";
const PASSED = new Set(["success", "skipped"]);

/**
 * The verdict for the runs of one workflow on one commit.
 * `runs` is `[{ id, status, conclusion, jobs: [{ name, status, conclusion }] }]`.
 * A job decides before its run does: a run GitHub calls green with a job that is not is red here.
 */
export function verdict(runs) {
  const lines = [];
  if (runs.length === 0) {
    return { state: "none", lines: ["no run on this commit"] };
  }
  let red = false;
  let pending = false;
  for (const run of runs) {
    lines.push(`run ${run.id}: ${run.status}${run.conclusion ? `, ${run.conclusion}` : ""}`);
    if (run.status !== "completed") pending = true;
    else if (run.conclusion !== "success") red = true;
    if (run.jobs.length === 0 && run.status === "completed") red = true;
    for (const job of run.jobs) {
      const done = job.status === "completed";
      const ok = done && PASSED.has(job.conclusion);
      const mark = ok ? "ok  " : done ? "FAIL" : "... ";
      lines.push(`  ${mark} ${job.name}: ${done ? job.conclusion : job.status}`);
      if (!done) pending = true;
      else if (!ok) red = true;
    }
  }
  // A red job is the answer even while another run is still going: nothing can turn it green.
  const state = red ? "red" : pending ? "pending" : "green";
  return { state, lines };
}

const EXIT = { green: 0, red: 1, pending: 2, none: 2 };

function parseArgs(argv) {
  const options = { commit: undefined, workflow: "ci.yml", repo: undefined, fromFile: undefined };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--workflow" || arg === "--repo" || arg === "--from-file") {
      const value = argv[i + 1];
      if (value === undefined) throw new Error(`${arg} needs a value`);
      if (arg === "--workflow") options.workflow = value;
      else if (arg === "--repo") options.repo = value;
      else options.fromFile = value;
      i += 1;
    } else if (arg.startsWith("--")) {
      throw new Error(`unknown option ${arg}`);
    } else if (options.commit === undefined) {
      options.commit = arg;
    } else {
      throw new Error("one commit at most");
    }
  }
  return options;
}

function git(...args) {
  return execFileSync("git", args, {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  }).trim();
}

/** `owner/name` from the origin remote: `git@github.com:owner/name.git` or `https://github.com/owner/name(.git)`. */
export function repoOf(remote) {
  const match = /github\.com[:/]([^/\s]+)\/([^/\s]+?)(?:\.git)?\/?$/u.exec(remote.trim());
  if (!match) throw new Error(`the origin remote is not a GitHub address: ${remote}`);
  return `${match[1]}/${match[2]}`;
}

async function read(url) {
  const token = process.env.GITHUB_TOKEN ?? process.env.GH_TOKEN;
  const headers = { Accept: "application/vnd.github+json", "User-Agent": "ci-status" };
  if (token) headers.Authorization = `Bearer ${token}`;
  const response = await fetch(url, { headers });
  if (!response.ok) {
    const left = response.headers.get("x-ratelimit-remaining");
    const why =
      left === "0" ? " (the API's hourly limit is used up; wait, or set GITHUB_TOKEN)" : "";
    throw new Error(`GitHub answered ${response.status} for ${new URL(url).pathname}${why}`);
  }
  return response.json();
}

async function runsFromApi(repo, workflow, sha) {
  const list = await read(
    `${API}/repos/${repo}/actions/workflows/${encodeURIComponent(workflow)}/runs?head_sha=${sha}&per_page=100`,
  );
  const runs = [];
  for (const run of list.workflow_runs ?? []) {
    const jobs = await read(`${API}/repos/${repo}/actions/runs/${run.id}/jobs?per_page=100`);
    runs.push({
      id: run.id,
      status: run.status,
      conclusion: run.conclusion,
      jobs: (jobs.jobs ?? []).map((job) => ({
        name: job.name,
        status: job.status,
        conclusion: job.conclusion,
      })),
    });
  }
  return runs;
}

async function main(argv) {
  const options = parseArgs(argv);
  let runs;
  let title;
  if (options.fromFile !== undefined) {
    runs = JSON.parse(fs.readFileSync(options.fromFile, "utf8"));
    if (!Array.isArray(runs)) throw new Error("the file must hold a list of runs");
    title = `${options.workflow}, from ${options.fromFile}`;
  } else {
    const sha = git("rev-parse", "--verify", `${options.commit ?? "HEAD"}^{commit}`);
    const repo = options.repo ?? repoOf(git("remote", "get-url", "origin"));
    runs = await runsFromApi(repo, options.workflow, sha);
    title = `${options.workflow} on ${sha.slice(0, 7)} (${repo})`;
  }
  const { state, lines } = verdict(runs);
  console.log(title);
  for (const line of lines) console.log(line);
  const words = {
    green: "GREEN: every run is finished and every job passed.",
    red: "RED: a run or a job did not pass. Do not land or tag this commit.",
    pending: "NOT YET: a run is still queued or going. Wait, then read it again.",
    none: "NOT YET: the workflow has not run on this commit.",
  };
  console.log(words[state]);
  return EXIT[state];
}

if (process.argv[1] && fileURLToPath(import.meta.url) === fs.realpathSync(process.argv[1])) {
  main(process.argv.slice(2)).then(
    (code) => {
      process.exitCode = code;
    },
    (error) => {
      console.error(`ci-status: ${error instanceof Error ? error.message : String(error)}`);
      process.exitCode = 3;
    },
  );
}
