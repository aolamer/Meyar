import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type Io, type MainDeps, main } from "../src/cli/main.js";
import type { DashboardOptions, RunningDashboard } from "../src/dashboard/server.js";

const GOLDEN = path.resolve(
  import.meta.dirname,
  "..",
  "..",
  "..",
  "tests",
  "e2e",
  "golden",
  "clean.json",
);

let root: string;
let out: string;
let err: string;
let seen: DashboardOptions[];

const io: Io = {
  out: (text) => {
    out += text;
  },
  err: (text) => {
    err += text;
  },
};

/** A stand-in that records its options; it resolves `stopped` at once, or only when closed if `stopsAtOnce` is false. */
function standIn(stopsAtOnce = true): MainDeps["startDashboard"] {
  return async (options: DashboardOptions): Promise<RunningDashboard> => {
    seen.push(options);
    let finish: () => void = () => {};
    const stopped = new Promise<void>((resolve) => {
      finish = resolve;
    });
    if (stopsAtOnce) finish();
    return {
      port: options.port,
      address: `http://127.0.0.1:${options.port}/`,
      stopped,
      close: async () => finish(),
    };
  };
}

/** A report folder: report.json copied from the golden report. */
function reportFolder(parent: string, name: string): string {
  const dir = path.join(parent, name);
  fs.mkdirSync(dir, { recursive: true });
  fs.copyFileSync(GOLDEN, path.join(dir, "report.json"));
  return dir;
}

async function run(
  argv: string[],
  deps: MainDeps = { startDashboard: standIn() },
): Promise<number> {
  return main(["dashboard", ...argv], io, deps);
}

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "cli-dashboard-"));
  out = "";
  err = "";
  seen = [];
});

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

/** A port nothing listens on right now. */
async function freePort(): Promise<number> {
  const probe = net.createServer();
  await new Promise<void>((resolve) => probe.listen(0, "127.0.0.1", () => resolve()));
  const { port } = probe.address() as net.AddressInfo;
  await new Promise<void>((resolve) => probe.close(() => resolve()));
  return port;
}

describe("meyar dashboard: its options", () => {
  it("defaults to port 4180 with no time limit", async () => {
    const dir = reportFolder(root, "only");
    expect(await run([dir])).toBe(0);
    expect(seen[0]?.port).toBe(4180);
    expect(seen[0]?.forMinutes ?? null).toBeNull();
  });

  it("takes --port and --for, with fractions of a minute", async () => {
    const dir = reportFolder(root, "only");
    expect(await run([dir, "--port", "4181", "--for", "0.5"])).toBe(0);
    expect(seen[0]?.port).toBe(4181);
    expect(seen[0]?.forMinutes).toBe(0.5);
  });

  it.each(["0", "65536", "abc", "4180.5", "-1"])("refuses --port %s with exit 2", async (port) => {
    const dir = reportFolder(root, "only");
    expect(await run([dir, "--port", port])).toBe(2);
    expect(err.split("\n").filter((line) => line !== "")).toHaveLength(1);
    expect(seen).toHaveLength(0);
  });

  it("accepts the ends of the port range", async () => {
    const dir = reportFolder(root, "only");
    expect(await run([dir, "--port", "65535"])).toBe(0);
    expect(seen[0]?.port).toBe(65535);
  });

  it.each(["0", "1441", "abc", "-1", ".5"])("refuses --for %s with exit 2", async (minutes) => {
    const dir = reportFolder(root, "only");
    expect(await run([dir, "--for", minutes])).toBe(2);
    expect(err.split("\n").filter((line) => line !== "")).toHaveLength(1);
    expect(seen).toHaveLength(0);
  });

  it("accepts --for at 1440", async () => {
    const dir = reportFolder(root, "only");
    expect(await run([dir, "--for", "1440"])).toBe(0);
    expect(seen[0]?.forMinutes).toBe(1440);
  });

  it.each([
    ["--dry-run"],
    ["--model", "llava"],
    ["--ai"],
    ["--config", "meyar.config.yaml"],
    ["--json"],
    ["--max-minutes", "5"],
    ["--max-images", "3"],
    ["--report-dir", "out"],
    ["--platform", "web"],
    ["--no-sandbox"],
    ["--pack", "sa-commerce"],
    ["--dismissed", "x.yaml"],
  ])("refuses the option %s, which belongs to another command", async (...option) => {
    const dir = reportFolder(root, "only");
    expect(await run([dir, ...option])).toBe(2);
    expect(seen).toHaveLength(0);
  });

  it("refuses run's --port, which the run command has never had", async () => {
    expect(await main(["run", "https://store.example.test", "--port", "4180"], io, {})).toBe(2);
    expect(err).toContain("not known");
    expect(seen).toHaveLength(0);
  });

  it("refuses the port and time options on the other commands", async () => {
    expect(await main(["ai", "review", root, "--port", "4180"], io, {})).toBe(2);
    expect(await main(["inspect", "https://store.example.test", "--for", "1"], io, {})).toBe(2);
    expect(seen).toHaveLength(0);
  });

  it("needs at least one report folder", async () => {
    expect(await main(["dashboard"], io, { startDashboard: standIn() })).toBe(2);
    expect(err).toContain("report folder");
    expect(seen).toHaveLength(0);
  });
});

describe("meyar dashboard: what it prints and when it stops", () => {
  it("prints the address and the count of runs, and stops with 0 when the server stops", async () => {
    reportFolder(root, "first");
    reportFolder(root, "second");
    const sigint = process.listenerCount("SIGINT");
    const sigterm = process.listenerCount("SIGTERM");
    expect(await run([root, "--port", "4182"])).toBe(0);
    expect(out).toContain("Dashboard: http://127.0.0.1:4182/\n");
    expect(out).toContain("Reading 2 run(s). Stop with Ctrl+C.\n");
    expect(seen[0]?.runs.map((entry) => entry.name)).toEqual(["first", "second"]);
    expect(process.listenerCount("SIGINT")).toBe(sigint);
    expect(process.listenerCount("SIGTERM")).toBe(sigterm);
  });

  it("says how long it runs when --for is given", async () => {
    const dir = reportFolder(root, "only");
    expect(await run([dir, "--for", "0.5"])).toBe(0);
    expect(out).toContain("Reading 1 run(s). Stops by itself after 0.5 minutes.\n");
  });

  it("closes on SIGINT and exits 0, then removes its handlers", async () => {
    const dir = reportFolder(root, "only");
    const before = process.listenerCount("SIGINT");
    const running = run([dir], { startDashboard: standIn(false) });
    // Wait until the command has installed its handler (a slow runner needs more than a fixed 20 ms), then press Ctrl+C.
    for (
      let waited = 0;
      process.listenerCount("SIGINT") < before + 1 && waited < 5_000;
      waited += 10
    ) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    expect(process.listenerCount("SIGINT")).toBe(before + 1);
    process.emit("SIGINT");
    expect(await running).toBe(0);
    expect(process.listenerCount("SIGINT")).toBe(before);
  });
});

describe("meyar dashboard: the folders it refuses", () => {
  it("exits 2 for a folder that is neither a report nor holds reports", async () => {
    const plain = path.join(root, "plain");
    fs.mkdirSync(plain);
    fs.writeFileSync(path.join(plain, "notes.txt"), "not a run");
    expect(await run([plain])).toBe(2);
    expect(err).toContain("is not a report folder");
    expect(seen).toHaveLength(0);
  });

  it("exits 2 when the port is taken, with the one line that names it", async () => {
    const dir = reportFolder(root, "only");
    const other = http.createServer((_req, res) => res.end("other"));
    await new Promise<void>((resolve) => other.listen(0, "127.0.0.1", () => resolve()));
    try {
      const taken = (other.address() as net.AddressInfo).port;
      expect(await main(["dashboard", dir, "--port", String(taken)], io)).toBe(2);
      expect(err).toBe(
        `Port ${taken} is already in use or is not allowed. Choose another with --port.\n`,
      );
    } finally {
      await new Promise<void>((resolve) => other.close(() => resolve()));
    }
  });
});

describe("meyar dashboard: a real server with a time limit", () => {
  it("serves the runs on a free port, then stops by itself with 0", async () => {
    reportFolder(root, "only");
    const port = await freePort();
    const running = main(["dashboard", root, "--port", String(port), "--for", "0.02"], io);
    for (let waited = 0; !out.includes("Dashboard:") && waited < 5000; waited += 20) {
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    const answer = await fetch(`http://127.0.0.1:${port}/api/runs`);
    expect(answer.status).toBe(200);
    const body = (await answer.json()) as { folder: string }[];
    expect(body.map((entry) => entry.folder)).toEqual(["only"]);
    expect(await running).toBe(0);
    expect(out).toContain(`Dashboard: http://127.0.0.1:${port}/\n`);
    expect(out).toContain("Stops by itself after 0.02 minutes.\n");
  });
});
