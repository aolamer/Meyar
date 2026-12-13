import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { SAVED_ADDRESS } from "../../../fixtures/demo-store/src/sandbox.js";
import { type RunningDemoStore, startDemoStore } from "../../../fixtures/demo-store/src/server.js";
import { type Io, type MainDeps, main } from "../src/cli/main.js";
import { readOrders } from "../src/orders/list.js";
import { parseScenarios, scenarioHash } from "../src/run/scenario.js";

// Spec 010 (T116d, FR-074 to FR-085, O-S1, O-S2, O-S8, O-S10): `meyar orders run --on sandbox`, through main() with the demo
// store as the sandbox. Every refusal is checked with no request at the store; the good path places one order by cash on
// delivery. Nothing touches the real Meyar folder: each test names its own folders.

const ROOT = path.resolve(import.meta.dirname, "../../..");
const DEMO = path.join(ROOT, "fixtures", "demo-store");
const USER_NAME = "MEYAR_TEST_USER";
const PASSWORD_NAME = "MEYAR_TEST_PASSWORD";
const USER_VALUE = "tester@example.test";
const PASSWORD_VALUE = "invented-for-this-store";
const ACCOUNT = { email: USER_VALUE, password: PASSWORD_VALUE };
const JOURNEY = [
  "version: 1",
  "scenarios:",
  "  - id: buy",
  "    title: Open a product, add it, and order by cash on delivery with sign-in",
  "    steps:",
  "      - open: /product/dates-sukkari",
  "        page: product",
  "      - add_to_cart: true",
  "        page: cart",
  "      - open: /sandbox/sign-in",
  "        page: sign_in",
  "      - sign_in: test_account",
  "      - open: /cart",
  "        page: cart",
  "      - checkout",
  "      - place_order: cash_on_delivery",
  "",
].join("\n");
const NO_ORDER_JOURNEY = [
  "version: 1",
  "scenarios:",
  "  - id: browse",
  "    title: Browse",
  "    steps:",
  "      - open: /",
  "        page: home",
  "",
].join("\n");

const created: string[] = [];
const savedEnv: Record<string, string | undefined> = {};
const running: RunningDemoStore[] = [];

beforeEach(() => {
  for (const name of [USER_NAME, PASSWORD_NAME]) savedEnv[name] = process.env[name];
  process.env[USER_NAME] = USER_VALUE;
  process.env[PASSWORD_NAME] = PASSWORD_VALUE;
});

afterEach(async () => {
  for (const store of running.splice(0)) await store.close();
  for (const [name, value] of Object.entries(savedEnv)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
  for (const dir of created.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

/** The demo store as the sandbox, with its mark (or none) and the test account; closed after the test. */
async function sandboxStore(
  options: { mark?: "own" | "none"; traps?: string[] } = {},
): Promise<RunningDemoStore> {
  const store = await startDemoStore({
    variants: ["sandbox"],
    traps: options.traps ?? [],
    sandbox: { mark: options.mark ?? "own", account: ACCOUNT },
  });
  running.push(store);
  return store;
}

function folder(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  created.push(dir);
  return dir;
}

/** The demo store's profile with an orders block appended. */
function profile(block: string): string {
  return `${fs.readFileSync(path.join(DEMO, "meyar.config.yaml"), "utf8")}\n${block}`;
}

function sandboxBlock(store: RunningDemoStore, methods: readonly string[] = ["cash_on_delivery"]) {
  return [
    "orders:",
    "  sandbox:",
    `    address: ${store.address}/`,
    `    methods: [${methods.join(", ")}]`,
    `    account: { user: ${USER_NAME}, password: ${PASSWORD_NAME} }`,
  ].join("\n");
}

/** A folder holding the profile, the demo map and the journeys, which are approved unless `approve` is false. */
function project(block: string, journeys: string, approve = true): string {
  const dir = folder("meyar-orders-run-");
  fs.writeFileSync(path.join(dir, "meyar.config.yaml"), profile(block));
  fs.copyFileSync(path.join(DEMO, "meyar.map.json"), path.join(dir, "meyar.map.json"));
  const parsed = parseScenarios("meyar.scenarios.yaml", journeys, "web", true);
  const approval = approve
    ? parsed
        .map(
          (scenario) =>
            `    approved:\n      on: "2026-12-01"\n      hash: ${scenarioHash(scenario.id, scenario.steps, "web")}\n`,
        )
        .join("")
    : "";
  const text = approval === "" ? journeys : journeys.replace("    steps:", `${approval}    steps:`);
  fs.writeFileSync(path.join(dir, "meyar.scenarios.yaml"), text);
  return dir;
}

function capture(): Io & { stdout: () => string; stderr: () => string } {
  let out = "";
  let err = "";
  return {
    out: (text) => {
      out += text;
    },
    err: (text) => {
      err += text;
    },
    stdout: () => out,
    stderr: () => err,
  };
}

interface Run {
  readonly code: number;
  readonly io: ReturnType<typeof capture>;
}

/** Runs `meyar orders run` in a folder; `argv` are the options given, the profile and the map are the folder's. */
async function ordersRun(
  dir: string,
  argv: readonly string[],
  options: {
    readonly ordersDir: string;
    readonly config?: string | null;
    readonly map?: boolean;
  } = {
    ordersDir: "",
  },
): Promise<Run> {
  const io = capture();
  const deps: MainDeps = { interactive: false, ordersDir: options.ordersDir };
  const config = options.config === null ? [] : ["--config", path.join(dir, "meyar.config.yaml")];
  const map = options.map === false ? [] : ["--map", path.join(dir, "meyar.map.json")];
  const code = await main(
    [
      "orders",
      "run",
      ...config,
      ...map,
      "--scenarios",
      path.join(dir, "meyar.scenarios.yaml"),
      "--report-dir",
      path.join(dir, "report"),
      // The browser of the test runs without its own sandbox, as the other CLI tests do.
      "--no-sandbox",
      ...argv,
    ],
    io,
    deps,
  );
  return { code, io };
}

/** The requests the store has received, in all: a refusal must leave this at zero. */
function requestsAt(store: RunningDemoStore): number {
  return Object.values(store.state.requestCounts).reduce((sum, count) => sum + count, 0);
}

describe("meyar orders run on the demo store's sandbox", { timeout: 120_000 }, () => {
  it("orders one journey by cash on delivery: exit 0, one order placed, the live store not opened", async () => {
    const store = await sandboxStore();
    const dir = project(sandboxBlock(store), JOURNEY);
    const ordersDir = folder("meyar-orders-list-");
    const run = await ordersRun(dir, ["--scenario", "buy", "--on", "sandbox"], { ordersDir });
    expect(run.io.stderr()).toContain("The live store is not opened.");
    expect(run.io.stdout()).toContain("cash_on_delivery");
    expect(run.io.stdout()).toContain("placed");
    expect(run.code).toBe(0);
    expect(store.state.sandbox.presses).toBe(1);
    expect(readOrders(ordersDir).orders).toMatchObject([{ journey: "buy", state: "placed" }]);
  });

  it("ends with a report when the store never answers the order: unknown, exit 1, one press, open in the list", async () => {
    const store = await sandboxStore({ traps: ["order-no-answer"] });
    const dir = project(sandboxBlock(store), JOURNEY);
    const ordersDir = folder("meyar-orders-list-");
    const run = await ordersRun(dir, ["--scenario", "buy", "--on", "sandbox"], { ordersDir });
    expect(run.code).toBe(1);
    expect(run.io.stdout()).toContain("meyar orders settle");
    expect(store.state.sandbox.presses).toBe(1);
    expect(readOrders(ordersDir).orders).toMatchObject([{ journey: "buy", state: "unknown" }]);
    expect(fs.existsSync(path.join(dir, "report", "report.json"))).toBe(true);
  }, 120_000);

  it("prints only the report as JSON with --json", async () => {
    const store = await sandboxStore();
    const dir = project(sandboxBlock(store), JOURNEY);
    const ordersDir = folder("meyar-orders-list-");
    const run = await ordersRun(dir, ["--scenario", "buy", "--on", "sandbox", "--json"], {
      ordersDir,
    });
    expect(run.code).toBe(0);
    const report = JSON.parse(run.io.stdout()) as { orders: { state: string }[] };
    expect(report.orders.map((order) => order.state)).toEqual(["placed"]);
  });

  it("places no order when the store carries no mark, and exit 1", async () => {
    const store = await sandboxStore({ mark: "none" });
    const dir = project(sandboxBlock(store), JOURNEY);
    const ordersDir = folder("meyar-orders-list-");
    const run = await ordersRun(dir, ["--scenario", "buy", "--on", "sandbox"], { ordersDir });
    expect(run.code).toBe(1);
    expect(store.state.sandbox.presses).toBe(0);
    expect(readOrders(ordersDir).orders).toEqual([]);
  });

  it("refuses each request it cannot honour before any page opens, with no request at the store", async () => {
    const store = await sandboxStore();
    const dir = project(sandboxBlock(store), JOURNEY);
    const other = project(sandboxBlock(store), NO_ORDER_JOURNEY);
    const ordersDir = folder("meyar-orders-list-");
    const cases: [string, readonly string[], string | undefined][] = [
      ["no --on", ["--scenario", "buy"], "needs --on sandbox"],
      ["--on live with no terminal", ["--scenario", "buy", "--on", "live"], "needs a terminal"],
      ["no --scenario", ["--on", "sandbox"], "needs --scenario"],
      [
        "a journey with no order",
        ["--scenario", "browse", "--on", "sandbox"],
        "place exactly one order",
      ],
      ["an unknown journey", ["--scenario", "nope", "--on", "sandbox"], undefined],
    ];
    for (const [name, argv, message] of cases) {
      const target = name === "a journey with no order" ? other : dir;
      const run = await ordersRun(target, argv, { ordersDir });
      expect(run.code, name).toBe(2);
      if (message !== undefined) expect(run.io.stderr(), name).toContain(message);
    }
    expect(requestsAt(store)).toBe(0);
    expect(store.state.sandbox.presses).toBe(0);
  });

  it("refuses a journey that is not approved, with no request at the store", async () => {
    const store = await sandboxStore();
    const dir = project(sandboxBlock(store), JOURNEY, false);
    const run = await ordersRun(dir, ["--scenario", "buy", "--on", "sandbox"], {
      ordersDir: folder("meyar-orders-list-"),
    });
    expect(run.code).toBe(2);
    expect(requestsAt(store)).toBe(0);
  });

  it("refuses a method the sandbox does not name, and a sign-in whose variable is not set (by name)", async () => {
    const store = await sandboxStore();
    const dir = project(sandboxBlock(store, ["card"]), JOURNEY);
    const ordersDir = folder("meyar-orders-list-");
    const method = await ordersRun(dir, ["--scenario", "buy", "--on", "sandbox"], { ordersDir });
    expect(method.code).toBe(2);
    delete process.env[PASSWORD_NAME];
    const block = sandboxBlock(store);
    const unset = await ordersRun(
      project(block, JOURNEY),
      ["--scenario", "buy", "--on", "sandbox"],
      {
        ordersDir,
      },
    );
    expect(unset.code).toBe(2);
    expect(unset.io.stderr()).toContain(PASSWORD_NAME);
    expect(unset.io.stderr()).not.toContain(USER_VALUE);
    expect(requestsAt(store)).toBe(0);
    expect(store.state.sandbox.presses).toBe(0);
  });

  it("does not let meyar run take the same journey: it is still refused", async () => {
    const store = await sandboxStore();
    const dir = project(sandboxBlock(store), JOURNEY);
    const io = capture();
    const code = await main(
      [
        "run",
        store.address,
        "--config",
        path.join(dir, "meyar.config.yaml"),
        "--map",
        path.join(dir, "meyar.map.json"),
        "--scenarios",
        path.join(dir, "meyar.scenarios.yaml"),
        "--scenario",
        "buy",
        "--no-report",
      ],
      io,
      { interactive: false },
    );
    expect(code).toBe(2);
    expect(io.stderr()).toContain("orders run");
    expect(store.state.sandbox.presses).toBe(0);
  });

  it("writes no value of the account or its address into the output, the list or a report file", async () => {
    const store = await sandboxStore();
    const dir = project(sandboxBlock(store), JOURNEY);
    const ordersDir = folder("meyar-orders-list-");
    const run = await ordersRun(dir, ["--scenario", "buy", "--on", "sandbox"], { ordersDir });
    const listed = fs.readFileSync(path.join(ordersDir, "orders.json"), "utf8");
    const names = fs.readdirSync(path.join(dir, "report"));
    expect(names).toContain("report.html");
    const texts = [
      run.io.stdout(),
      run.io.stderr(),
      listed,
      ...names.map((name) => fs.readFileSync(path.join(dir, "report", name), "utf8")),
    ];
    for (const planted of [USER_VALUE, PASSWORD_VALUE, SAVED_ADDRESS.street]) {
      for (const text of texts) expect(text).not.toContain(planted);
    }
  });
});
