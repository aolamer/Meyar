import dgram from "node:dgram";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { chromium } from "playwright";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { type MainDeps, main } from "../../packages/checks/src/cli/main.js";
import { bundledPackIds, resolvePackReference } from "../../packages/checks/src/pack/bundled.js";
import { loadPack } from "../../packages/checks/src/pack/load.js";
import {
  createPublicAddressPolicy,
  type Resolver,
} from "../../packages/checks/src/research/address-policy.js";
import {
  type ConfirmationState,
  writeConfirmationForTests,
} from "../../packages/checks/src/research/confirmation.js";
import type { ResearchDeps } from "../../packages/checks/src/research/deps.js";
import {
  type Egress,
  type StartEgress,
  startEgress,
} from "../../packages/checks/src/research/egress.js";
import { runResearch } from "../../packages/checks/src/research/visit.js";
import { checksVersion, readResearchRecord } from "./helpers.js";

/*
 * The egress point under attack, through whole visits (spec 011, T015; contracts/egress.md, SC-003, FR-011, FR-012):
 * names that change their answer, a page that goes round the proxy, WebRTC's UDP, a proxy that cannot start, and the
 * port closed whatever ended the visit. The "public" address leads to a local site; every other address leads to a
 * listener that stands for the private network and must receive nothing.
 */

const PUBLIC = "93.184.216.34";
const SHOP = "shop.example.test";
const OTHER = "rebind.example.test";
const START = `http://${SHOP}/`;
const TIMEOUT = 120_000;
const scratch: string[] = [];

interface Received {
  readonly host: string;
  readonly url: string;
}

let site: http.Server;
let privateNet: net.Server;
let stun: dgram.Socket;
let sitePort: number;
let privatePort: number;
let stunAt: string;
const received: Received[] = [];
let privateConnections = 0;
let datagrams = 0;
/** What the start page holds beyond its links. */
let extra = "";
/** Called when the start page is asked for. */
let onStart: () => void = () => {};

/** A page's script that tries to reach a STUN server over UDP, which no HTTP proxy carries. */
const webrtc = (at: string): string => `<script>
  const peer = new RTCPeerConnection({ iceServers: [{ urls: "stun:${at}" }] });
  peer.createDataChannel("x");
  peer.createOffer().then((offer) => peer.setLocalDescription(offer));
</script><img src="/slow.png" alt="">`;

beforeAll(async () => {
  site = http.createServer((request, response) => {
    const host = (request.headers.host ?? "").replace(/:\d+$/u, "");
    const url = request.url ?? "/";
    received.push({ host, url });
    if (url === "/robots.txt") return void response.writeHead(404).end();
    if (url === "/graphql") {
      response.writeHead(200, { "content-type": "application/json" }).end("{}");
      return;
    }
    if (url === "/late") {
      setTimeout(() => response.writeHead(200, { "content-type": "text/html" }).end("late"), 1500);
      return;
    }
    if (host === SHOP && url === "/busy") {
      response.writeHead(200, { "content-type": "text/html" });
      response.end(`<!doctype html><title>Busy</title><a href="/late">Late</a><script>
setInterval(() => fetch("/graphql", { method: "POST", headers: { "content-type": "application/json" },
  body: '{"query":"{a}"}' }).catch(() => {}), 25);</script>`);
      return;
    }
    if (url === "/slow.png") {
      setTimeout(() => response.writeHead(200, { "content-type": "image/png" }).end(), 1500);
      return;
    }
    response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    if (host === SHOP && url === "/") {
      onStart();
      response.end(`<!doctype html><title>Shop</title><h1>Shop</h1><a href="/about">About</a>
<a href="http://${OTHER}/page">Sub</a><img src="http://${OTHER}/pixel.png" alt="">
<script>fetch("http://${OTHER}/data").catch(() => {});</script>${extra}`);
      return;
    }
    response.end("<!doctype html><title>Page</title><h1>Page</h1>");
  });
  privateNet = net.createServer((socket) => {
    privateConnections += 1;
    socket.destroy();
  });
  await new Promise<void>((done) => site.listen(0, "127.0.0.1", done));
  await new Promise<void>((done) => privateNet.listen(0, "127.0.0.1", done));
  sitePort = (site.address() as net.AddressInfo).port;
  privatePort = (privateNet.address() as net.AddressInfo).port;
  // An address of this machine that a browser can send to; nothing leaves the machine.
  const local =
    Object.values(os.networkInterfaces())
      .flat()
      .find((face) => face !== undefined && face.family === "IPv4" && !face.internal)?.address ??
    "127.0.0.1";
  stun = dgram.createSocket("udp4");
  stun.on("message", () => {
    datagrams += 1;
  });
  await new Promise<void>((done) => stun.bind(0, local, done));
  stunAt = `${local}:${stun.address().port}`;
}, TIMEOUT);

beforeEach(() => {
  received.length = 0;
  privateConnections = 0;
  datagrams = 0;
  extra = "";
  onStart = () => {};
});

afterAll(async () => {
  site.closeAllConnections();
  await new Promise((done) => site.close(done));
  await new Promise((done) => privateNet.close(done));
  stun.close();
  for (const folder of scratch) fs.rmSync(folder, { recursive: true, force: true });
});

function newFolder(): string {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-egress-"));
  scratch.push(folder);
  return folder;
}

function confirmedState(): ConfirmationState {
  const state: ConfirmationState = { dir: newFolder() };
  writeConfirmationForTests("example.test", new Date(), state, checksVersion());
  return state;
}

/** The real egress point, leading the public address to the site and any other to the private listener. */
function fixtureEgress(started: Egress[]): StartEgress {
  return async (options) => {
    const egress = await startEgress({
      ...options,
      connect: (address) => net.connect(address === PUBLIC ? sitePort : privatePort, "127.0.0.1"),
    });
    started.push(egress);
    return egress;
  };
}

interface Visit {
  readonly code: number;
  readonly err: string;
  readonly folder: string | null;
  readonly started: readonly Egress[];
}

async function visit(
  resolve: Resolver,
  options: {
    launchArgs?: readonly string[];
    egress?: StartEgress;
    pages?: number;
    start?: string;
  } = {},
): Promise<Visit> {
  const reportDir = newFolder();
  const started: Egress[] = [];
  let err = "";
  const code = await main(
    [
      "research",
      options.start ?? START,
      "--lang",
      "en",
      "--max-pages",
      String(options.pages ?? 5),
      "--report-dir",
      reportDir,
    ],
    {
      out: () => {},
      err: (text) => {
        err += text;
      },
    },
    {
      researchPolicy: createPublicAddressPolicy({ resolve }),
      researchPauseMs: 0,
      researchStateDir: confirmedState(),
      researchLaunchArgs: options.launchArgs ?? ["--no-sandbox"],
      researchStartEgress: options.egress ?? fixtureEgress(started),
    } satisfies MainDeps,
  );
  const folder = fs
    .readdirSync(reportDir, { withFileTypes: true })
    .find((entry) => entry.isDirectory());
  return {
    code,
    err,
    folder: folder === undefined ? null : path.join(reportDir, folder.name),
    started,
  };
}

const allPublic: Resolver = async () => [PUBLIC];

function isOpen(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = net.connect(port, "127.0.0.1");
    socket.once("connect", () => {
      socket.destroy();
      resolve(true);
    });
    socket.once("error", () => resolve(false));
  });
}

// The four ways a name changes its answer to get past a check made before the connection.
const PATTERNS: readonly (readonly [string, (call: number) => string[], boolean])[] = [
  ["public first, private after", (call) => [call === 0 ? PUBLIC : "127.0.0.1"], true],
  ["private first, public after", (call) => [call === 0 ? "10.0.0.1" : PUBLIC], false],
  ["public and private in one answer", () => [PUBLIC, "127.0.0.1"], false],
  ["a new answer every time", (call) => [call % 2 === 0 ? PUBLIC : "192.168.0.1"], true],
];

function rebinding(host: string, answers: (call: number) => string[]) {
  const calls = new Map<string, number>();
  const resolve: Resolver = async (name) => {
    const call = calls.get(name) ?? 0;
    calls.set(name, call + 1);
    return name === host ? answers(call) : [PUBLIC];
  };
  return { resolve, calls };
}

describe("a name that changes its answer, through whole visits (SC-003)", () => {
  it.each(PATTERNS)(
    "the start host, %s: the browser and the robots reader reach the public address or nothing",
    async (_name, answers, allowed) => {
      for (let turn = 0; turn < 3; turn += 1) {
        received.length = 0;
        const { resolve, calls } = rebinding(SHOP, answers);
        const run = await visit(resolve);
        const forShop = received.filter((request) => request.host === SHOP);
        if (allowed) {
          expect(run.code, run.err).toBe(0);
          expect(forShop.map((request) => request.url)).toContain("/robots.txt");
          expect(forShop.map((request) => request.url)).toContain("/");
        } else {
          expect(run.code).not.toBe(0);
          expect(received).toEqual([]);
        }
        expect(calls.get(SHOP)).toBe(1);
        expect(privateConnections).toBe(0);
      }
    },
    TIMEOUT,
  );

  it.each(PATTERNS)(
    "a host the site leads to, %s: its robots file, its page and its files",
    async (_name, answers, allowed) => {
      for (let turn = 0; turn < 3; turn += 1) {
        received.length = 0;
        const { resolve, calls } = rebinding(OTHER, answers);
        const run = await visit(resolve);
        expect(run.code, run.err).toBe(0);
        const record = readResearchRecord(run.folder as string);
        const there = received.filter((request) => request.host === OTHER).map((r) => r.url);
        if (allowed) {
          expect(there).toEqual(expect.arrayContaining(["/robots.txt", "/page", "/pixel.png"]));
        } else {
          expect(there).toEqual([]);
          expect(record.refused_requests.not_public).toBeGreaterThan(0);
          expect(record.pages.map((page) => page.host)).not.toContain(OTHER);
        }
        expect(calls.get(OTHER)).toBe(1);
        expect(privateConnections).toBe(0);
      }
    },
    TIMEOUT,
  );
});

describe("nothing goes round the egress point (FR-011)", () => {
  it(
    "a browser that is made to go direct reads no page and is counted as bypassing",
    async () => {
      const run = await visit(allPublic, {
        launchArgs: [
          "--no-sandbox",
          "--proxy-server=direct://",
          `--host-resolver-rules=MAP *.example.test 127.0.0.1:${sitePort}`,
        ],
      });
      const record = readResearchRecord(run.folder as string);
      expect(record.refused_requests.bypassed).toBeGreaterThan(0);
      expect(record.pages.map((page) => page.title)).not.toContain("Shop");
    },
    TIMEOUT,
  );

  it(
    "a page's WebRTC sends no datagram",
    async () => {
      // Without the visit's flags this browser does reach the listener, so silence below means something.
      const browser = await chromium.launch({ args: ["--no-sandbox"] });
      try {
        const page = await browser.newPage();
        await page.goto(`http://127.0.0.1:${sitePort}/about`);
        await page.setContent(webrtc(stunAt).replace(/<img[^>]*>/u, ""));
        await expect.poll(() => datagrams, { timeout: 10_000 }).toBeGreaterThan(0);
      } finally {
        await browser.close();
      }
      await new Promise((done) => setTimeout(done, 500));
      datagrams = 0;
      extra = webrtc(stunAt);
      const run = await visit(allPublic, { pages: 1 });
      expect(run.code, run.err).toBe(0);
      expect(datagrams).toBe(0);
    },
    TIMEOUT,
  );
});

describe("the read cap of a page (FR-006)", () => {
  it(
    "is not begun again for a page that is still running while the next one loads",
    async () => {
      const run = await visit(allPublic, { start: `${START}busy` });
      expect(run.code, run.err).toBe(0);
      expect(received.filter((request) => request.url === "/graphql")).toHaveLength(20);
    },
    TIMEOUT,
  );
});

describe("the egress point's start and end (FR-012)", () => {
  it(
    "a visit whose egress point cannot start makes no request",
    async () => {
      const run = await visit(allPublic, {
        egress: async () => {
          throw new Error("no port");
        },
      });
      expect(run.code).not.toBe(0);
      expect(run.err).toContain("egress");
      expect(received).toEqual([]);
    },
    TIMEOUT,
  );

  it.each([
    ["a normal end", 5],
    ["a budget end", 1],
  ])(
    "closes its port after %s",
    async (_name, pages) => {
      const run = await visit(allPublic, { pages });
      expect(run.code, run.err).toBe(0);
      expect(run.started).toHaveLength(1);
      expect(await isOpen((run.started[0] as Egress).port)).toBe(false);
    },
    TIMEOUT,
  );

  function direct(started: Egress[], writeReport: ResearchDeps["writeReport"]): ResearchDeps {
    return {
      pack: loadPack(resolvePackReference(bundledPackIds()[0] as string)),
      policy: createPublicAddressPolicy({ resolve: allPublic }),
      pauseMs: 0,
      stateDir: confirmedState(),
      now: () => new Date(),
      writeReport,
      version: checksVersion(),
      launchArgs: ["--no-sandbox"],
      startEgress: fixtureEgress(started),
    };
  }

  it(
    "closes its port after an error",
    async () => {
      const started: Egress[] = [];
      const deps = direct(started, async () => {
        throw new Error("the disk is full");
      });
      await expect(
        runResearch({ address: START, outDir: newFolder(), lang: "en", pages: 1 }, deps),
      ).rejects.toThrow("the disk is full");
      expect(await isOpen((started[0] as Egress).port)).toBe(false);
    },
    TIMEOUT,
  );

  it(
    "closes its port after an abort",
    async () => {
      const started: Egress[] = [];
      const stop = new AbortController();
      onStart = () => stop.abort();
      const outcome = await runResearch(
        { address: START, outDir: newFolder(), lang: "en", signal: stop.signal },
        direct(started, async () => {}),
      );
      expect(outcome).toMatchObject({ kind: "visited", record: { ended_because: "interrupted" } });
      expect(await isOpen((started[0] as Egress).port)).toBe(false);
    },
    TIMEOUT,
  );
});
