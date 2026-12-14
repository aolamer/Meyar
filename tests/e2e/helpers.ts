import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { expect } from "vitest";
import type {
  ForeignRobots,
  ReceivedForeignRequest,
} from "../../fixtures/demo-store/src/foreign.js";
import { startDemoStore } from "../../fixtures/demo-store/src/server.js";
import type { ModelClient } from "../../packages/checks/src/ai/client/client.js";
import type { AiSettings } from "../../packages/checks/src/ai/types.js";
import { parseCommand } from "../../packages/checks/src/cli/args.js";
import { type MainDeps, main } from "../../packages/checks/src/cli/main.js";
import {
  createPublicAddressPolicy,
  type PublicAddressPolicy,
  type Resolver,
} from "../../packages/checks/src/research/address-policy.js";
import {
  type ConfirmationState,
  siteOf,
  writeConfirmationForTests,
} from "../../packages/checks/src/research/confirmation.js";
import { type StartEgress, startEgress } from "../../packages/checks/src/research/egress.js";
import {
  RESEARCH_FILE,
  type ResearchFile,
  ResearchFileSchema,
} from "../../packages/checks/src/research/schema.js";
import type { RuleResult, RunReport } from "../../packages/checks/src/run/types.js";

/** The result of one rule of the run, by id; the sa-commerce pack has several rules now. */
export function resultOf(
  report: RunReport | null | undefined,
  ruleId = "checkout.vat",
): RuleResult | undefined {
  return report?.results.find((result) => result.ruleId === ruleId);
}

/**
 * After an e2e file, the demo store's counters must show that nothing left Meyar's hands: no request
 * reached the tracking sink (T-S1), and Meyar's own code made no request but the static layer's reads
 * of store pages (T-S2). The static layer has read pages without a browser since 0.2.0, naming itself
 * in its user agent; spec 008 adds no request (FR-001), so a call, a tag or a POST from Node fails.
 * A test that switches `send` on passes the number of sink hits it expects; every other test expects 0.
 */
export async function expectNoTrackingTraffic(
  storeAddress: string,
  options: { readonly sinkHits?: number } = {},
): Promise<void> {
  const sinkHits = (await readDemoReport(storeAddress, "/__demo/sink-count")).count;
  const foreign = (await readDemoReport(storeAddress, "/__demo/foreign-requests")).requests ?? [];
  expect(sinkHits, "tracking sink hits").toBe(options.sinkHits ?? 0);
  const notStaticReads = foreign.filter(
    (request) => !request.startsWith("GET ") || request.startsWith("GET /api/"),
  );
  expect(notStaticReads, "requests from Meyar's own code (T-S2)").toEqual([]);
}

async function readDemoReport(
  storeAddress: string,
  reportPath: string,
): Promise<{ count: number; requests?: string[] }> {
  const response = await fetch(`${storeAddress}${reportPath}`);
  return (await response.json()) as { count: number; requests?: string[] };
}

/** Approves every scenario of a hand-written scenarios file, the way a developer would with --yes. */
export async function approveAll(file: string): Promise<void> {
  const { main } = await import("../../packages/checks/src/cli/main.js");
  const code = await main(["scenarios", "approve", "--scenarios", file, "--yes"], {
    out: () => {},
    err: () => {},
  });
  if (code !== 0) throw new Error(`Approving ${file} stopped with exit code ${code}`);
}

const ROOT = path.resolve(import.meta.dirname, "../..");
export const PACK_DIR = path.join(ROOT, "packs", "sa-commerce");
export const DEMO_MAP_FILE = path.join(ROOT, "fixtures", "demo-store", "meyar.map.json");
/** The demo store's profile and the contact details its steps type into the checkout form. */
export const DEMO_CONFIG_FILE = path.join(ROOT, "fixtures", "demo-store", "meyar.config.yaml");

const scratchDirs: string[] = [];
process.on("exit", () => {
  for (const dir of scratchDirs) fs.rmSync(dir, { recursive: true, force: true });
});

/**
 * A scenarios file holding just these scenarios of the pack, filled from the demo map and approved
 * the way a developer would. Every scenario is a browser session, so a test asks for what it needs.
 */
export async function demoScenarios(ids: readonly string[]): Promise<string> {
  const { main } = await import("../../packages/checks/src/cli/main.js");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-scenarios-"));
  scratchDirs.push(dir);
  const file = path.join(dir, "meyar.scenarios.yaml");
  const proposed = path.join(dir, "meyar.scenarios.proposed.yaml");
  const quiet = { out: () => {}, err: () => {} };
  const steps = [
    [
      "scenarios",
      "propose",
      "--pack",
      PACK_DIR,
      "--map",
      DEMO_MAP_FILE,
      "--scenarios",
      file,
      "--out",
      proposed,
    ],
    ["scenarios", "approve", ...ids, "--from", proposed, "--scenarios", file, "--yes"],
  ];
  for (const args of steps) {
    const code = await main(args, quiet);
    if (code !== 0)
      throw new Error(`meyar ${args.slice(0, 2).join(" ")} stopped with exit code ${code}`);
  }
  return file;
}

/** Runs `meyar run` on a demo store with the sa-commerce pack and the demo map; the report comes back as data. */
export async function runDemo(
  address: string,
  scenarios: string,
  extra: readonly string[] = [],
  map: string = DEMO_MAP_FILE,
): Promise<{ code: number; report: RunReport; out: string }> {
  const { main } = await import("../../packages/checks/src/cli/main.js");
  let out = "";
  const code = await main(
    [
      "run",
      address,
      "--all",
      "--pack",
      PACK_DIR,
      "--map",
      map,
      "--scenarios",
      scenarios,
      "--no-sandbox",
      "--json",
      // A run writes meyar-report to the working folder by default; these tests read the report as data.
      ...(extra.includes("--report-dir") ? [] : ["--no-report"]),
      ...extra,
    ],
    {
      out: (text) => {
        out += text;
      },
      err: () => {},
    },
  );
  return { code, report: JSON.parse(out) as RunReport, out };
}

/** The demo map with some elements marked absent, the way a developer confirms what the page does not show. */
export function demoMapWithAbsent(ids: readonly string[]): string {
  const map = JSON.parse(fs.readFileSync(DEMO_MAP_FILE, "utf8")) as {
    elements: Record<string, { page: string }>;
  };
  for (const id of ids) {
    // A static element has no entry in the demo map; its absence is confirmed on the home page.
    const page = map.elements[id]?.page ?? "home";
    map.elements[id] = { page, state: "absent", confirmed: "2026-12-06" } as never;
  }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-map-"));
  scratchDirs.push(dir);
  const file = path.join(dir, "meyar.map.json");
  fs.writeFileSync(file, JSON.stringify(map));
  return file;
}

/*
 * The harness of a research visit (spec 009, T018). The demo store is served as another party's
 * public site under fixture host names, and nothing here touches a real site: the fixture names
 * answer only for the local server, the policy runs on a fake resolver, and the confirmation is
 * written under a temporary user state directory.
 */

/** The fixture host the visit starts from; the other names answer on the same server. */
const FOREIGN_HOST = "shop.example.test";

/** Every name the fixture server answers, and the only names the harness's resolver resolves. */
const FIXTURE_NAMES: ReadonlySet<string> = new Set([
  "shop.example.test",
  "www.shop.example.test",
  "blog.shop.example.test",
  "elsewhere.test",
  "a.myshopify.com",
  "b.myshopify.com",
  "fixture-dsn.algolia.net",
]);

/** The public answer the fake resolver gives for the fixture names, so the policy judges them public. */
const FIXTURE_PUBLIC_ADDRESS = "93.184.216.34";

/** The demo store as another party's public site (spec 009 T017), with its request log. */
export interface ForeignSite {
  /** The host the visit starts from: `shop.example.test` (port 80 in its address). */
  readonly host: string;
  /** The visit's start address, `http://shop.example.test/`. */
  readonly address: string;
  /** The loopback port the server really listens on. */
  readonly port: number;
  /** The foreign request log: method, host, url, user agent and cookie of every request received. */
  readonly requests: readonly ReceivedForeignRequest[];
  /** How many requests the store's tracking sink received: a research visit must leave it at 0. */
  trackingHits(): number;
  close(): Promise<void>;
}

/**
 * Serves the demo store as a foreign site. A visit reaches it through its egress point, which the
 * harness leads to the loopback. This also rewires Node's own TCP connects to the fixture names, for
 * the requests a test sends the fixture itself. The `Host` header keeps the fixture name, and that
 * is what the foreign listener routes by.
 */
export async function startForeignSite(
  options: { readonly robots?: ForeignRobots } = {},
): Promise<ForeignSite> {
  const store = await startDemoStore({
    foreign: options.robots === undefined ? {} : { robots: options.robots },
  });
  const port = Number(new URL(store.address).port);
  const restore = mapFixtureNamesToLoopback(port);
  return {
    host: FOREIGN_HOST,
    address: `http://${FOREIGN_HOST}/`,
    port,
    requests: store.foreignRequests ?? [],
    trackingHits: () => store.trackingSink.hits(),
    async close() {
      restore();
      await store.close();
    },
  };
}

/** The shape the patch sees of Node's overloaded connect: any argument list, one socket back. */
type SocketConnect = (this: net.Socket, ...args: unknown[]) => net.Socket;

/**
 * While a foreign site is open, a TCP connect to a fixture name on a default port is rewired to the
 * site's loopback port. Returned function restores the original connect.
 */
function mapFixtureNamesToLoopback(port: number): () => void {
  const original = net.Socket.prototype.connect as unknown as SocketConnect;
  const redirect = (options: unknown): unknown => {
    if (options === null || typeof options !== "object") return options;
    const { host, port: target } = options as { host?: unknown; port?: unknown };
    if (typeof host !== "string" || !FIXTURE_NAMES.has(host)) return options;
    if (target !== undefined && target !== 80) return options;
    return { ...options, host: "127.0.0.1", port };
  };
  const patched = function (this: net.Socket, ...args: unknown[]) {
    const first = args[0];
    if (Array.isArray(first)) {
      // Node's net.connect hands the socket one already-normalised [options, callback] array;
      // its options object is replaced in place so the array keeps its normalisation mark.
      const mapped = redirect(first[0]);
      if (mapped !== first[0]) first[0] = mapped;
    } else {
      const mapped = redirect(first);
      if (mapped !== first) args = [mapped, ...args.slice(1)];
    }
    return original.apply(this, args);
  };
  net.Socket.prototype.connect = patched as unknown as typeof net.Socket.prototype.connect;
  return () => {
    net.Socket.prototype.connect = original as unknown as typeof net.Socket.prototype.connect;
  };
}

/** The checks package's version, as `main` reports it; the visit announces itself as `Meyar/<version>`. */
export function checksVersion(): string {
  const data = JSON.parse(
    fs.readFileSync(path.join(ROOT, "packages", "checks", "package.json"), "utf8"),
  ) as {
    version?: unknown;
  };
  return typeof data.version === "string" ? data.version : "0.0.0";
}

/** What one `meyar research` command printed and exited with, and the visit folder it wrote. */
export interface ResearchVisit {
  readonly code: number;
  readonly out: string;
  readonly err: string;
  /** The dated visit folder under the harness's report directory; null when none was written. */
  readonly folder: string | null;
}

/** The stories seams of a visit: the project's config file and a stand-in model client. */
export interface StoriesVisitDeps {
  /** The config the AI layer's settings are read from; null means the project has none. */
  readonly configFile: string | null;
  /** Builds the model client; a test passes a stand-in. Absent: `createModelClient`. */
  readonly makeAiClient?: (settings: AiSettings, readKey: () => string | null) => ModelClient;
}

/** The harness of one visit: the real policy over a fake resolver, a temporary state, the CLI in process. */
export interface ResearchHarness {
  /** The real `createPublicAddressPolicy`, with the fixture names resolved and 127.0.0.1 responses accepted. */
  readonly policy: PublicAddressPolicy;
  /** The temporary user-level state directory; never the real user's. */
  readonly stateDir: ConfirmationState;
  /** The Chromium launch arguments: the sandbox stays off as in every e2e test. */
  readonly launchArgs: readonly string[];
  /** The visit's egress point, with the fixture's addresses leading to the local server. */
  readonly startEgress: StartEgress;
  /** Writes a valid confirmation for the site (its registrable domain is the one remembered). */
  confirm(site: string): void;
  /** Runs `meyar research` in process with the harness's seams; `--report-dir` is the harness's own. */
  visit(args: readonly string[]): Promise<ResearchVisit>;
  /**
   * The same visit with the stories seams: the parsed command line still goes through the
   * research command, but the project's config file and the model client come from the test,
   * because a stories visit must name its model without a real one ever being contacted.
   */
  visitStories(args: readonly string[], deps: StoriesVisitDeps): Promise<ResearchVisit>;
  /** Removes the temporary directories. The site's own close is the caller's. */
  close(): Promise<void>;
}

/** Builds the harness around one foreign site: policy, state, launch arguments and the `visit` helper. */
export function createResearchHarness(site: ForeignSite): ResearchHarness {
  const stateDir: ConfirmationState = { dir: newScratchDir("meyar-research-state-") };
  const reportDir = newScratchDir("meyar-research-report-");
  const fixtureResolver: Resolver = async (host) => {
    if (FIXTURE_NAMES.has(host)) return [FIXTURE_PUBLIC_ADDRESS];
    throw new Error(`the harness resolves no host outside the fixtures: ${host}`);
  };
  const real = createPublicAddressPolicy({ resolve: fixtureResolver });
  const policy: PublicAddressPolicy = {
    checkShape: (address) => real.checkShape(address),
    checkAddress: (address) => real.checkAddress(address),
    checkHost: (host) => real.checkHost(host),
    addresses: (host) => real.addresses(host),
    checkIp: (ip) => real.checkIp(ip),
  };
  const launchArgs = ["--no-sandbox"];
  // The visit's egress point connects to the address the policy checked. The fixture's addresses are public-looking and
  // lead to the local server; nothing here connects anywhere else.
  const fixtureEgress: StartEgress = (options) =>
    startEgress({
      ...options,
      connect: (_address, port) => net.connect(port === 80 ? site.port : 1, "127.0.0.1"),
    });
  return {
    policy,
    stateDir,
    launchArgs,
    startEgress: fixtureEgress,
    confirm(site: string): void {
      writeConfirmationForTests(siteOf(site) ?? site, new Date(), stateDir, checksVersion());
    },
    async visit(args: readonly string[]): Promise<ResearchVisit> {
      const before = fs.existsSync(reportDir) ? folderNames(reportDir) : [];
      let out = "";
      let err = "";
      const code = await main(
        ["research", ...args, "--report-dir", reportDir],
        {
          out: (text) => {
            out += text;
          },
          err: (text) => {
            err += text;
          },
        },
        {
          researchPolicy: policy,
          researchPauseMs: 0,
          researchStateDir: stateDir,
          researchLaunchArgs: launchArgs,
          researchStartEgress: fixtureEgress,
        } satisfies MainDeps,
      );
      return { code, out, err, folder: newFolder(reportDir, before) };
    },
    async visitStories(args: readonly string[], deps: StoriesVisitDeps): Promise<ResearchVisit> {
      const before = fs.existsSync(reportDir) ? folderNames(reportDir) : [];
      let out = "";
      let err = "";
      const parsed = parseCommand(["research", ...args, "--report-dir", reportDir]);
      if (parsed.command !== "research") {
        throw new Error(`the stories harness parsed no research command: ${parsed.command}`);
      }
      const { runResearchCommand } = await import("../../packages/checks/src/cli/research.js");
      const code = await runResearchCommand(
        parsed.args,
        {
          out: (text) => {
            out += text;
          },
          err: (text) => {
            err += text;
          },
        },
        {
          version: checksVersion(),
          policy,
          pauseMs: 0,
          stateDir,
          launchArgs,
          startEgress: fixtureEgress,
          configFile: deps.configFile,
          ...(deps.makeAiClient === undefined ? {} : { makeAiClient: deps.makeAiClient }),
        },
      );
      return { code, out, err, folder: newFolder(reportDir, before) };
    },
    async close() {
      fs.rmSync(stateDir.dir, { recursive: true, force: true });
      fs.rmSync(reportDir, { recursive: true, force: true });
    },
  };
}

function newScratchDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  scratchDirs.push(dir);
  return dir;
}

/** The folders of a report directory, by name. */
function folderNames(base: string): string[] {
  return fs
    .readdirSync(base, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
}

/**
 * The visit folder a visit wrote: the one that was not there before it, or null when it wrote none
 * (a refusal, say). A report directory may hold several visits, of different hosts.
 */
function newFolder(base: string, before: readonly string[]): string | null {
  const name = folderNames(base).find((candidate) => !before.includes(candidate));
  return name === undefined ? null : path.join(base, name);
}

/** Reads the research.json of a visit folder through the strict schema; a refused file throws. */
export function readResearchRecord(folder: string): ResearchFile {
  const text = fs.readFileSync(path.join(folder, RESEARCH_FILE), "utf8");
  return ResearchFileSchema.parse(JSON.parse(text) as unknown);
}
