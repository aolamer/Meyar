import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { PNG } from "pngjs";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { loadRuns } from "../src/dashboard/runs.js";
import { type RunningDashboard, startDashboard } from "../src/dashboard/server.js";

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
const SRC_DASHBOARD = path.resolve(import.meta.dirname, "..", "src", "dashboard");

const LOOPBACK = ["127.0.0.1", "::1", "localhost"];

type Connect = typeof net.Socket.prototype.connect;

const ASSETS = {
  indexHtml: '<!doctype html><html><body><main id="app"></main></body></html>',
  appJs: "/* page script */",
  appCss: "main { display: block; }",
};

const connectTargets: string[] = [];
const originalConnect: Connect = net.Socket.prototype.connect;

/** The host a connect call names: the options' host, or the second argument; localhost when none is given. */
function hostOf(first: unknown, second: unknown): string {
  if (typeof first === "object" && first !== null) {
    const host = (first as { host?: unknown }).host;
    return typeof host === "string" ? host : "localhost";
  }
  return typeof second === "string" ? second : "localhost";
}

/** Every connect the process makes is recorded, then made as usual. */
const recordingConnect = function (this: net.Socket, ...args: unknown[]): net.Socket {
  connectTargets.push(hostOf(args[0], args[1]));
  return (originalConnect as (...rest: unknown[]) => net.Socket).apply(this, args);
} as unknown as Connect;

let root: string;
let server: RunningDashboard;
let port: number;

function makeFolder(name: string): string {
  const dir = path.join(root, name);
  fs.mkdirSync(path.join(dir, "evidence"), { recursive: true });
  fs.copyFileSync(GOLDEN, path.join(dir, "report.json"));
  const image = new PNG({ width: 2, height: 2 });
  fs.writeFileSync(path.join(dir, "evidence", "screen-1.png"), PNG.sync.write(image));
  return dir;
}

function get(target: string, method = "GET"): Promise<number> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: "127.0.0.1",
        port,
        method,
        path: target,
        agent: false,
        headers: { host: `127.0.0.1:${port}` },
      },
      (res) => {
        res.resume();
        res.on("end", () => resolve(res.statusCode ?? 0));
      },
    );
    req.on("error", reject);
    req.end();
  });
}

beforeEach(async () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "dashboard-offline-"));
  connectTargets.length = 0;
  net.Socket.prototype.connect = recordingConnect;
  const runs = await loadRuns([makeFolder("first"), makeFolder("second")]);
  server = await startDashboard({ runs, port: 0, assets: ASSETS });
  port = Number(new URL(server.address).port);
});

afterEach(async () => {
  net.Socket.prototype.connect = originalConnect;
  await server.close();
  fs.rmSync(root, { recursive: true, force: true });
});

/** Every file of src/dashboard that is not the page script, which has its own check in a later task. */
function dashboardSources(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === "ui" ? [] : dashboardSources(full);
    return entry.name.endsWith(".ts") ? [full] : [];
  });
}

describe("the server makes no outgoing connection", () => {
  it("connects only to loopback while every route is served", async () => {
    const targets = [
      "/",
      "/app.js",
      "/app.css",
      "/api/runs",
      "/api/run/0",
      "/api/run/1",
      "/file/0/evidence/screen-1.png",
      "/api/diff?a=0&b=1",
      "/api/layout?runs=0",
      "/api/layout?runs=0,1",
      "/api/run/9",
    ];
    for (const target of targets) {
      expect(await get(target), target).toBeGreaterThan(0);
    }
    expect(await get("/file/0/evidence/screen-1.png", "HEAD")).toBe(200);
    expect(connectTargets.length).toBeGreaterThan(0);
    for (const host of connectTargets) {
      expect(LOOPBACK, host).toContain(host);
    }
  });
});

describe("the dashboard sources", () => {
  const files = dashboardSources(SRC_DASHBOARD);

  it("checks at least the server and the API files", () => {
    expect(files.map((file) => path.basename(file))).toEqual(
      expect.arrayContaining(["server.ts", "runs.ts", "api.ts", "layout.ts"]),
    );
  });

  it.each([
    ["fetch(", "a request to any address"],
    ["child_process", "a child process"],
    ["node:dgram", "UDP"],
    ["node:dns", "name lookup"],
    ["node:net", "a socket of its own"],
  ])("none of them contains %s (%s)", (token) => {
    for (const file of files) {
      expect(fs.readFileSync(file, "utf8"), file).not.toContain(token);
    }
  });

  it("names no absolute web address except http://127.0.0.1", () => {
    for (const file of files) {
      const text = fs.readFileSync(file, "utf8");
      for (const match of text.matchAll(/\b[a-z][a-z0-9+.-]*:\/\/[^\s"'`)<>]*/giu)) {
        expect(match[0].startsWith("http://127.0.0.1"), `${file}: ${match[0]}`).toBe(true);
      }
    }
  });
});
