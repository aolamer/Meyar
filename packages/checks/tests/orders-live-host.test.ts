import fs from "node:fs";
import type { AddressInfo } from "node:net";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { afterAll, afterEach, describe, expect, it } from "vitest";
import { type Io, main } from "../src/cli/main.js";
import { loadConfig, profileOf } from "../src/config/load.js";
import { loadMap } from "../src/map/load.js";
import { liveHostsOf, liveLaunchArgs, withoutLive } from "../src/orders/live-host.js";
import { markFor } from "../src/orders/proof.js";
import { sandboxDoor } from "../src/orders/run.js";
import { loadPack } from "../src/pack/load.js";
import { runChecksWithSignals } from "../src/run/run.js";
import type { JourneyStep, Scenario } from "../src/run/scenario.js";
import { createSiteScope } from "../src/safety/scope.js";
import { RunError } from "../src/scan/errors.js";
import { readStaticElements } from "../src/static/read.js";
import { type Site, startSite } from "./test-servers.js";

// Spec 010 (FR-075, O-S11, O-S12): the live store is never opened in a sandbox test. The scope refuses its hosts, the browser
// is told that they do not resolve, and a route aborts whatever is left. Each browser test below puts the live store on
// `localhost` and the sandbox on `127.0.0.1`, and proves that the counting server on `localhost` got nothing.

const ROOT = path.resolve(import.meta.dirname, "../../..");
const DEMO = path.join(ROOT, "fixtures", "demo-store");
const HTML = { "content-type": "text/html; charset=utf-8" };
const created: string[] = [];
const closers: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of closers.splice(0)) await close();
});

afterAll(() => {
  for (const dir of created.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

// ---- the helpers, as plain functions ------------------------------------------------------------------------------------

describe("the live hosts and the scope that refuses them", () => {
  it("names the live host with and without www., in lower case and with no trailing dot", () => {
    expect([...liveHostsOf("https://Example.com./")].sort()).toEqual([
      "example.com",
      "www.example.com",
    ]);
    expect([...liveHostsOf("https://www.example.com")].sort()).toEqual([
      "example.com",
      "www.example.com",
    ]);
    expect(liveHostsOf(null).size).toBe(0);
  });

  it("gives the browser one resolver rule that maps each live host to a name that does not resolve", () => {
    expect(liveLaunchArgs(new Set())).toEqual([]);
    expect(liveLaunchArgs(new Set(["example.com", "www.example.com"]))).toEqual([
      "--host-resolver-rules=MAP example.com ~NOTFOUND , MAP www.example.com ~NOTFOUND",
    ]);
  });

  it("allows the sandbox's own host, which shares the registrable domain with the live store", () => {
    const sandbox = createSiteScope("https://uat.example.com");
    // Without the guard the live store is in the same site: the scope alone would allow it.
    expect(sandbox.allows("https://example.com/")).toBe(true);
    const scope = withoutLive(sandbox, liveHostsOf("https://example.com"));
    expect(scope.allows("https://example.com/")).toBe(false);
    expect(scope.allows("https://www.example.com/cart")).toBe(false);
    expect(scope.allows("https://EXAMPLE.com./")).toBe(false);
    expect(scope.allows("https://uat.example.com/")).toBe(true);
    expect(scope.allows("https://other.example.com/")).toBe(true);
    expect(scope.allows("not an address")).toBe(false);
  });
});

// ---- the browser: a sandbox that reaches for the live store --------------------------------------------------------------

/**
 * The live store's counting server: it counts every TCP connection, so a request of any kind (a picture, a socket, a
 * TLS handshake) is seen, and it answers none of them. Listens on 127.0.0.1; the test names it as localhost.
 */
interface LiveCounter {
  readonly port: number;
  connections(): number;
}

async function liveStore(): Promise<LiveCounter> {
  let count = 0;
  const server = net.createServer((socket) => {
    count += 1;
    socket.on("error", () => undefined);
    socket.destroy();
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  closers.push(() => new Promise<void>((resolve) => server.close(() => resolve())));
  const { port } = server.address() as AddressInfo;
  return { port, connections: () => count };
}

/** The live store's address as the test names it: localhost, a different host from the sandbox's 127.0.0.1. */
function liveAddressOf(live: LiveCounter, scheme = "http"): string {
  return `${scheme}://localhost:${live.port}`;
}

/** The sandbox on 127.0.0.1, with the mark of its own host. Its pages reach for the live store in each way a page can. */
async function sandboxStore(liveOrigin: string): Promise<Site> {
  const sandbox: Site = await startSite((req, res) => {
    const url = req.url ?? "/";
    const mark = `<meta name="meyar-sandbox" content="${markFor(sandboxHost(sandbox))}">`;
    if (url === "/to-live.png") {
      res.writeHead(302, { location: `${liveOrigin}/pic.png` });
      res.end();
      return;
    }
    if (url === "/redirect") {
      res.writeHead(302, { location: `${liveOrigin}/` });
      res.end();
      return;
    }
    if (url === "/picture") {
      res.writeHead(200, HTML);
      res.end(
        `<!doctype html><html><head>${mark}</head><body><img src="/to-live.png"></body></html>`,
      );
      return;
    }
    res.writeHead(200, HTML);
    res.end(
      [
        "<!doctype html><html><head>",
        mark,
        "</head><body>",
        `<img src="${liveOrigin}/pic.png">`,
        `<iframe src="${liveOrigin}/frame.html"></iframe>`,
        `<script>fetch("${liveOrigin}/api.json").catch(() => undefined);`,
        `new WebSocket("${liveOrigin.replace("http:", "ws:")}/ws");</script>`,
        `<a href="${liveOrigin}/">the live store</a>`,
        "</body></html>",
      ].join(""),
    );
  });
  closers.push(() => sandbox.close());
  return sandbox;
}

/** The sandbox's host and port, as the browser shows them, read from its origin. */
function sandboxHost(sandbox: Site): string {
  return new URL(sandbox.origin).host;
}

/** A journey of one page and the order: the walk reaches the page, and the order stops at the payment options. */
function journeyAt(page: string): Scenario {
  const open: JourneyStep = { verb: "open", target: page, page: null, variant: null };
  const order: JourneyStep = {
    verb: "place_order",
    target: "cash_on_delivery",
    page: null,
    variant: null,
  };
  return {
    id: "look",
    title: "Look",
    from: null,
    steps: [open, order],
    approval: null,
    platform: "web",
  };
}

function listDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-live-host-"));
  created.push(dir);
  return dir;
}

/** Walks the journey through the door on the sandbox, with the live store named as the live address. */
async function walkThrough(sandbox: Site, live: string, page: string) {
  const door = sandboxDoor({
    sandbox: { address: sandbox.origin, methods: ["cash_on_delivery"] },
    liveAddress: live,
    gateways: [],
    account: null,
    currency: "SAR",
    listDir: listDir(),
    waitSeconds: 0,
    answerMs: 1_000,
  });
  const config = loadConfig(path.join(DEMO, "meyar.config.yaml"));
  const report = await runChecksWithSignals({
    storeUrl: sandbox.origin,
    pack: loadPack(path.join(ROOT, "packs", "sa-commerce")),
    map: loadMap(path.join(DEMO, "meyar.map.json")),
    scenarios: [journeyAt(page)],
    profile: profileOf(config),
    version: "test",
    sandbox: false,
    maxMinutes: 2,
    orders: door,
  });
  return report.report;
}

describe("the live store, in a browser walked through the door", () => {
  it("is never reached from a page with a picture, a frame, a fetch, a socket and a link to it", async () => {
    const live = await liveStore();
    const liveAddress = liveAddressOf(live);
    const sandbox = await sandboxStore(liveAddress);
    await walkThrough(sandbox, liveAddress, "/");
    expect(sandbox.hits.map((hit) => hit.path)).toContain("/");
    expect(live.connections()).toBe(0);
  }, 60_000);

  it("is never reached from a picture on the sandbox that redirects to it", async () => {
    const live = await liveStore();
    const liveAddress = liveAddressOf(live);
    const sandbox = await sandboxStore(liveAddress);
    await walkThrough(sandbox, liveAddress, "/picture");
    expect(sandbox.hits.map((hit) => hit.path)).toContain("/picture");
    expect(live.connections()).toBe(0);
  }, 60_000);

  it("is never reached from a page that redirects to it, which the run reports as blocked", async () => {
    const live = await liveStore();
    const liveAddress = liveAddressOf(live);
    const sandbox = await sandboxStore(liveAddress);
    const report = await walkThrough(sandbox, liveAddress, "/redirect");
    expect(sandbox.hits.map((hit) => hit.path)).toContain("/redirect");
    expect(live.connections()).toBe(0);
    expect(report.blockedNavigations.map((blocked) => blocked.url)).toContain(`${liveAddress}/`);
  }, 60_000);

  it("is never read by the static layer when the first page redirects to it", async () => {
    const live = await liveStore();
    const liveAddress = liveAddressOf(live);
    const sandbox = await sandboxStore(liveAddress);
    const door = sandboxDoor({
      sandbox: { address: sandbox.origin, methods: ["cash_on_delivery"] },
      liveAddress,
      gateways: [],
      account: null,
      currency: "SAR",
      listDir: listDir(),
      waitSeconds: 0,
    });
    const read = await readStaticElements({
      storeUrl: new URL(`${sandbox.origin}/redirect`),
      scope: door.scope(new URL(sandbox.origin)),
      pack: loadPack(path.join(ROOT, "packs", "sa-commerce")),
      ids: ["static.element"],
      userAgent: "meyar-test",
      deadline: Date.now() + 10_000,
    });
    expect(read.size).toBe(1);
    expect(sandbox.hits.map((hit) => hit.path)).toContain("/redirect");
    expect(live.connections()).toBe(0);
  }, 60_000);

  it("is never opened by orders check, which says what it checked", async () => {
    const live = await liveStore();
    const liveAddress = liveAddressOf(live);
    const sandbox = await sandboxStore(liveAddress);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-check-live-"));
    created.push(dir);
    const profile = fs.readFileSync(path.join(DEMO, "meyar.config.yaml"), "utf8");
    const config = path.join(dir, "meyar.config.yaml");
    fs.writeFileSync(
      config,
      [
        profile,
        "orders:",
        "  sandbox:",
        `    address: ${sandbox.origin}/`,
        "    methods: [cash_on_delivery]",
        "  live:",
        `    address: ${liveAddressOf(live, "https")}/`,
        "    handover: [cash_on_delivery]",
        "",
      ].join("\n"),
    );
    const scenarios = path.join(dir, "meyar.scenarios.yaml");
    fs.writeFileSync(scenarios, "version: 1\nscenarios: []\n");
    const out: string[] = [];
    const errs: string[] = [];
    const io: Io = { out: (text) => out.push(text), err: (text) => errs.push(text) };
    const code = await main(
      ["orders", "check", "--config", config, "--scenarios", scenarios, "--no-sandbox"],
      io,
    );
    expect(errs.join("")).toBe("");
    expect(code).toBe(1);
    expect(out.join("")).toContain("carries its mark");
    expect(sandbox.hits.map((hit) => hit.path)).toContain("/");
    expect(live.connections()).toBe(0);
  }, 60_000);

  it("gives the door a scope that refuses the live store when the two share a registrable domain", () => {
    const door = sandboxDoor({
      sandbox: { address: "https://uat.example.com", methods: ["cash_on_delivery"] },
      liveAddress: "https://example.com",
      gateways: [],
      account: null,
      currency: "SAR",
      listDir: listDir(),
      waitSeconds: 0,
    });
    const scope = door.scope(new URL("https://uat.example.com"));
    expect(scope.allows("https://uat.example.com/checkout")).toBe(true);
    expect(scope.allows("https://example.com/")).toBe(false);
    expect(scope.allows("https://www.example.com/")).toBe(false);
  });

  it("refuses a store on another host than orders.sandbox.address, before any page", () => {
    const door = sandboxDoor({
      sandbox: { address: "http://127.0.0.1:9", methods: ["card"] },
      liveAddress: null,
      gateways: [],
      account: null,
      currency: "SAR",
      listDir: listDir(),
      waitSeconds: 0,
    });
    expect(() => door.scope(new URL("http://127.0.0.1:10"))).toThrow(RunError);
    expect(() => door.scope(new URL("http://127.0.0.1:10"))).toThrow(/orders.sandbox.address/u);
  });
});
