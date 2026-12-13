import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { startDemoStore } from "../../fixtures/demo-store/src/server.js";
import type { ModelClient } from "../../packages/checks/src/ai/client/client.js";
import type { AiSettings } from "../../packages/checks/src/ai/types.js";
import { main } from "../../packages/checks/src/cli/main.js";
import { FakeSim } from "../../packages/checks/tests/support/fake-sim.js";
import { loadIosGraph } from "../../packages/checks/tests/support/ios-screens.js";
import { demoScenarios } from "./helpers.js";

/*
 * T053: a whole demo run with an enabled `ai` block sends nothing to a model. The run goes to the demo
 * store only, the key's value is in no request and no output, the report.json is the one the same run
 * writes without the block, and no ai/ folder appears. The golden test (golden-web.test.ts) is the
 * source of the normalisation below: generatedAt, tool.version, the store's loopback origin and the
 * scratch paths are replaced by the same placeholders, and nothing else is.
 */

const ROOT = path.resolve(import.meta.dirname, "../..");
const PACK = path.join(ROOT, "packs", "sa-commerce");
const DEMO_MAP = path.join(ROOT, "fixtures", "demo-store", "meyar.map.json");
const DEMO_CONFIG = path.join(ROOT, "fixtures", "demo-store", "meyar.config.yaml");
const JOURNEYS = [
  "product-to-checkout",
  "two-products-to-checkout",
  "checkout-contact-forms",
  "search-arabic-spelling",
  "sort-by-price",
  "arabic-pages",
];
/** The iOS journey fixture: its config is the journey's own, the map and journeys are the ones the iOS CLI test reads. */
const IOS_JOURNEY = path.join(ROOT, "packages", "checks", "tests", "fixtures", "ios", "journey");
const IOS_CONFIG = path.join(IOS_JOURNEY, "meyar.config.yaml");
const KEY_NAME = "MEYAR_TEST_RUN_KEY";
const KEY = "sk-test-RUN-SECRET-456";
const CLOSED_PORT = 9;
const MODEL_HOST = "api.anthropic.com";
const TIMEOUT = 300_000;

/** The block a developer adds to the demo's config to turn the layer on. */
const AI_BLOCK = [
  "ai:",
  "  enabled: true",
  "  interface: chat",
  "  model: llava:13b",
  "  where: local",
  `  base_url: http://127.0.0.1:${CLOSED_PORT}/v1`,
  `  key_env: ${KEY_NAME}`,
  "",
].join("\n");

interface SeenFetch {
  readonly url: string;
  readonly headers: string;
  readonly body: string;
}

interface Traffic {
  readonly fetches: SeenFetch[];
  /** Each TCP connection a node socket opened, as host:port. */
  readonly connects: string[];
}

const scratch: string[] = [];
let savedKey: string | undefined;

afterAll(() => {
  for (const dir of scratch) fs.rmSync(dir, { recursive: true, force: true });
});

afterEach(() => {
  if (savedKey === undefined) delete process.env[KEY_NAME];
  else process.env[KEY_NAME] = savedKey;
});

function scratchDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-no-model-"));
  scratch.push(dir);
  return dir;
}

function bodyText(body: unknown): string {
  if (body === undefined || body === null) return "";
  if (typeof body === "string") return body;
  if (body instanceof URLSearchParams) return body.toString();
  if (body instanceof ArrayBuffer) return Buffer.from(body).toString("utf8");
  if (ArrayBuffer.isView(body))
    return Buffer.from(body.buffer, body.byteOffset, body.byteLength).toString("utf8");
  return String(body);
}

function headersText(headers: HeadersInit | undefined): string {
  if (headers === undefined) return "";
  return JSON.stringify(Object.fromEntries(new Headers(headers).entries()));
}

/** The host and port a socket connect names, whichever form of the call the code used. */
function connectTarget(args: readonly unknown[]): string {
  const first = args[0];
  if (typeof first === "object" && first !== null && "port" in first) {
    const options = first as { port?: unknown; host?: unknown };
    return `${String(options.host ?? "localhost")}:${String(options.port)}`;
  }
  return `${String(args[1] ?? "localhost")}:${String(first)}`;
}

/** Runs `work` with every fetch and socket connect recorded; every request still goes through. */
async function withTraffic<T>(work: () => Promise<T>): Promise<{ value: T; traffic: Traffic }> {
  const traffic: Traffic = { fetches: [], connects: [] };
  const realFetch = globalThis.fetch;
  const realConnect = net.Socket.prototype.connect;
  globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    const headers = input instanceof Request ? input.headers : init?.headers;
    traffic.fetches.push({ url, headers: headersText(headers), body: bodyText(init?.body) });
    return realFetch(input, init);
  }) as typeof globalThis.fetch;
  net.Socket.prototype.connect = function recordingConnect(this: net.Socket, ...args: unknown[]) {
    traffic.connects.push(connectTarget(args));
    return (realConnect as (...rest: unknown[]) => net.Socket).apply(this, args);
  } as typeof realConnect;
  try {
    return { value: await work(), traffic };
  } finally {
    globalThis.fetch = realFetch;
    net.Socket.prototype.connect = realConnect;
  }
}

/** Runs one whole demo run with fetch and socket connects recorded; every request passes through. */
async function recordedRun(
  store: string,
  scenarios: string,
  config: string,
  deps: { makeAiClient: (settings: AiSettings, readKey: () => string | null) => ModelClient },
): Promise<{ code: number; report: string; dir: string; traffic: Traffic; out: string }> {
  const dir = scratchDir();
  let out = "";
  const { value: code, traffic } = await withTraffic(() =>
    main(
      [
        "run",
        store,
        "--config",
        config,
        "--pack",
        PACK,
        "--map",
        DEMO_MAP,
        "--scenarios",
        scenarios,
        "--report-dir",
        dir,
        "--no-sandbox",
      ],
      {
        out: (text) => {
          out += text;
        },
        err: (text) => {
          out += text;
        },
      },
      deps,
    ),
  );
  const report = fs.readFileSync(path.join(dir, "report.json"), "utf8");
  return { code, report, dir, traffic, out };
}

/** One whole iOS run over the fake Simulator with the given config, its report written to a scratch folder. */
async function recordedIosRun(
  config: string,
  deps: { makeAiClient: (settings: AiSettings, readKey: () => string | null) => ModelClient },
): Promise<{ code: number; report: string; dir: string; traffic: Traffic; out: string }> {
  const dir = scratchDir();
  let out = "";
  const { value: code, traffic } = await withTraffic(() =>
    main(
      [
        "run",
        "--platform",
        "ios",
        "--all",
        "--config",
        config,
        "--map",
        path.join(IOS_JOURNEY, "meyar.map.json"),
        "--scenarios",
        path.join(IOS_JOURNEY, "meyar.scenarios.yaml"),
        "--report-dir",
        dir,
      ],
      {
        out: (text) => {
          out += text;
        },
        err: (text) => {
          out += text;
        },
      },
      {
        ...deps,
        iosConnect: () => new FakeSim(loadIosGraph(path.join(IOS_JOURNEY, "clean"))),
        platform: "darwin",
      },
    ),
  );
  const report = fs.readFileSync(path.join(dir, "report.json"), "utf8");
  return { code, report, dir, traffic, out };
}

/** The rules golden-web.test.ts applies to a report before comparing it: the same placeholders, nothing more. */
function normalize(value: unknown, key = "", parentKey = ""): unknown {
  if (key === "generatedAt") return "<time>";
  if (key === "version" && parentKey === "tool") return "<version>";
  // The slowest store call of a step is the store's speed on this machine, not a result (spec 008).
  if (key === "slowestMs") return "<ms>";
  if (typeof value === "string") {
    const tmp = os.tmpdir().replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
    return value
      .replace(/https?:\/\/(?:127\.0\.0\.1|localhost):\d+/gu, "<url>")
      .replace(new RegExp(`${tmp}[^\\s"']*`, "gu"), "<path>");
  }
  if (Array.isArray(value)) return value.map((item) => normalize(item, "", key));
  if (value !== null && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [name, item] of Object.entries(value)) out[name] = normalize(item, name, key);
    return out;
  }
  return value;
}

describe("a demo run with an enabled ai block sends nothing to a model", () => {
  let store: Awaited<ReturnType<typeof startDemoStore>>;
  let scenarios: string;

  beforeAll(async () => {
    savedKey = process.env[KEY_NAME];
    process.env[KEY_NAME] = KEY;
    store = await startDemoStore({ bugs: [] });
    scenarios = await demoScenarios(JOURNEYS);
  }, TIMEOUT);

  afterAll(async () => {
    await store.close();
  });

  it("every request goes to the demo store, none to the model, and the key is in none", {
    timeout: TIMEOUT,
  }, async () => {
    const dir = scratchDir();
    const config = path.join(dir, "meyar.config.yaml");
    fs.writeFileSync(config, `${fs.readFileSync(DEMO_CONFIG, "utf8")}\n${AI_BLOCK}`);
    // The demo project's own rules and tracking endpoints sit beside its config: both runs read them.
    fs.cpSync(path.join(path.dirname(DEMO_CONFIG), "meyar-rules"), path.join(dir, "meyar-rules"), {
      recursive: true,
    });
    const calls = { makeAiClient: 0 };
    const deps = {
      makeAiClient: (): ModelClient => {
        calls.makeAiClient += 1;
        throw new Error("the run must not reach the model client");
      },
    };
    const withBlock = await recordedRun(store.address, scenarios, config, deps);
    const withoutBlock = await recordedRun(store.address, scenarios, DEMO_CONFIG, deps);

    const origin = new URL(store.address).origin;
    expect(withBlock.traffic.fetches.length).toBeGreaterThan(0);
    for (const request of withBlock.traffic.fetches) {
      expect(new URL(request.url).origin, request.url).toBe(origin);
    }
    for (const target of withBlock.traffic.connects) {
      expect(target.endsWith(`:${CLOSED_PORT}`), target).toBe(false);
      expect(target.startsWith(MODEL_HOST), target).toBe(false);
    }
    const everything = JSON.stringify(withBlock.traffic) + withBlock.report + withBlock.out;
    expect(everything).not.toContain(KEY);
    expect(calls.makeAiClient).toBe(0);
    // The clean demo store exits 0 (golden clean.json); a run that never reached the pages would not.
    expect(withoutBlock.code).toBe(0);
    expect(JSON.parse(withBlock.report).results.length).toBeGreaterThan(0);
    expect(withBlock.code).toBe(withoutBlock.code);

    expect(JSON.stringify(normalize(JSON.parse(withBlock.report)))).toBe(
      JSON.stringify(normalize(JSON.parse(withoutBlock.report))),
    );
    expect(fs.existsSync(path.join(withBlock.dir, "ai"))).toBe(false);
    expect(store.state.orders).toEqual([]);
    expect(store.otherSite.requests).toEqual([]);
  });
});

describe("an iOS run with an enabled ai block sends nothing to a model", () => {
  beforeAll(() => {
    savedKey = process.env[KEY_NAME];
    process.env[KEY_NAME] = KEY;
  }, TIMEOUT);

  it("makes no request and no socket connect to a model, and reads no key, and writes the same report", {
    timeout: TIMEOUT,
  }, async () => {
    const dir = scratchDir();
    const config = path.join(dir, "meyar.config.yaml");
    fs.writeFileSync(config, `${fs.readFileSync(IOS_CONFIG, "utf8")}\n${AI_BLOCK}`);
    const calls = { makeAiClient: 0 };
    const deps = {
      makeAiClient: (): ModelClient => {
        calls.makeAiClient += 1;
        throw new Error("the run must not reach the model client");
      },
    };
    const withBlock = await recordedIosRun(config, deps);
    const withoutBlock = await recordedIosRun(IOS_CONFIG, deps);

    // The iOS run talks to no host of its own: the fake Simulator is the only thing it drives.
    expect(withBlock.traffic.fetches).toEqual([]);
    for (const target of withBlock.traffic.connects) {
      expect(target.endsWith(`:${CLOSED_PORT}`), target).toBe(false);
      expect(target.startsWith(MODEL_HOST), target).toBe(false);
    }
    const everything = JSON.stringify(withBlock.traffic) + withBlock.report + withBlock.out;
    expect(everything).not.toContain(KEY);
    expect(calls.makeAiClient).toBe(0);
    expect(JSON.parse(withBlock.report).platform).toBe("ios");
    expect(withBlock.code).toBe(withoutBlock.code);
    expect(JSON.stringify(normalize(JSON.parse(withBlock.report)))).toBe(
      JSON.stringify(normalize(JSON.parse(withoutBlock.report))),
    );
    expect(fs.existsSync(path.join(withBlock.dir, "ai"))).toBe(false);
  });
});
