import fs from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type RunningDemoStore, startDemoStore } from "../../../fixtures/demo-store/src/server.js";
import { utcDay } from "../src/approval/signed-state.js";
import { parseCommand } from "../src/cli/args.js";
import { type Io, type MainDeps, main } from "../src/cli/main.js";
import { markPlaced, type OrderFacts, readOrders, writeWritten } from "../src/orders/list.js";
import { markFor } from "../src/orders/proof.js";
import { parseScenarios, scenarioHash } from "../src/run/scenario.js";

// Spec 010 (US9, US10, FR-074, FR-075, FR-080, FR-081, FR-083): `meyar orders`, through main() with the demo store as the
// sandbox. Every command's good path and refusal is here. Nothing touches the real Meyar folder: each test names its own
// folder, or sets XDG_CONFIG_HOME to one of its own. No test types or presses on a store but the demo store's own tests.

const ROOT = path.resolve(import.meta.dirname, "../../..");
const DEMO = path.join(ROOT, "fixtures", "demo-store");
const USER_NAME = "MEYAR_TEST_USER";
const PASSWORD_NAME = "MEYAR_TEST_PASSWORD";
// The live account has names of its own: the config refuses two accounts that share one.
const LIVE_USER_NAME = "MEYAR_LIVE_USER";
const LIVE_PASSWORD_NAME = "MEYAR_LIVE_PASSWORD";
const USER_VALUE = "value-of-the-user-xyz";
const PASSWORD_VALUE = "value-of-the-password-xyz";
const JOURNEY = [
  "version: 1",
  "scenarios:",
  "  - id: buy",
  "    title: Buy",
  "    steps:",
  "      - open: /sandbox/sign-in",
  "        page: sign_in",
  "      - sign_in: test_account",
  "      - open: /",
  "        page: home",
  "      - add_to_cart: true",
  "        page: product",
  "      - checkout: true",
  "        page: checkout",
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
let store: RunningDemoStore;
let running = false;
let live: Server;
let liveConnections = 0;
let liveAddress = "";

beforeEach(async () => {
  for (const name of [
    USER_NAME,
    PASSWORD_NAME,
    LIVE_USER_NAME,
    LIVE_PASSWORD_NAME,
    "XDG_CONFIG_HOME",
    "APPDATA",
  ])
    savedEnv[name] = process.env[name];
  process.env[USER_NAME] = USER_VALUE;
  process.env[PASSWORD_NAME] = PASSWORD_VALUE;
  process.env[LIVE_USER_NAME] = USER_VALUE;
  process.env[LIVE_PASSWORD_NAME] = PASSWORD_VALUE;
  liveConnections = 0;
  live = createServer((_request, response) => {
    response.end("live");
  });
  live.on("connection", () => {
    liveConnections += 1;
  });
  await new Promise<void>((resolve) => live.listen(0, "127.0.0.1", resolve));
  // The config compares hosts by name, so the live store gets a name of its own; nothing ever connects to it.
  liveAddress = `https://localhost:${(live.address() as AddressInfo).port}`;
});

afterEach(async () => {
  if (running) await store.close();
  running = false;
  await new Promise<void>((resolve) => live.close(() => resolve()));
  for (const [name, value] of Object.entries(savedEnv)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
  for (const dir of created.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

/** The demo store, started for one test; afterEach closes it, so a test that starts none closes none. */
async function startStore(
  options: Parameters<typeof startDemoStore>[0],
): Promise<RunningDemoStore> {
  running = true;
  return startDemoStore(options);
}

function folder(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  created.push(dir);
  return dir;
}

/** The demo store's profile with an orders block appended; the sandbox is the running demo store. */
function profile(block: string): string {
  return `${fs.readFileSync(path.join(DEMO, "meyar.config.yaml"), "utf8")}\n${block}`;
}

function sandboxBlock(methods: readonly string[] = ["cash_on_delivery"], extra = ""): string {
  return [
    "orders:",
    "  sandbox:",
    `    address: ${store.address}/`,
    `    methods: [${methods.join(", ")}]`,
    `    account: { user: ${USER_NAME}, password: ${PASSWORD_NAME} }`,
    extra,
  ].join("\n");
}

/** A folder holding the profile, the demo map and the journeys given (approved when `approve` is true). */
function project(block: string, journeys: string, approve = true): string {
  const dir = folder("meyar-orders-");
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
  readonly asked: string[];
}

/** Runs `meyar orders ...` in a folder. `answer` is what the terminal's question gets; `terminal` says a person types. */
async function orders(
  dir: string,
  argv: readonly string[],
  options: {
    readonly answer?: string | null;
    readonly terminal?: boolean;
    readonly ordersDir?: string;
    readonly withConfig?: boolean;
  } = {},
): Promise<Run> {
  const io = capture();
  const asked: string[] = [];
  const answer = options.answer === undefined ? "yes" : options.answer;
  const withAsk: Io & { stdout: () => string; stderr: () => string } = {
    ...io,
    ask: async (prompt) => {
      asked.push(prompt);
      return answer;
    },
  };
  const scope =
    options.withConfig === false
      ? []
      : [
          "--config",
          path.join(dir, "meyar.config.yaml"),
          // Each action takes its own options: --scenarios belongs to check alone.
          ...(argv[0] === "check" ? ["--scenarios", path.join(dir, "meyar.scenarios.yaml")] : []),
        ];
  const deps: MainDeps = {
    interactive: options.terminal ?? true,
    ...(options.ordersDir === undefined ? {} : { ordersDir: options.ordersDir }),
  };
  const code = await main(["orders", ...argv, ...scope], withAsk, deps);
  return { code, io: withAsk, asked };
}

/** The run of `meyar orders check --json`, read back. */
async function checkJson(dir: string): Promise<{
  code: number;
  ready: boolean;
  points: { id: string; ok: boolean; message: string }[];
}> {
  const run = await orders(dir, ["check", "--json", "--no-sandbox"]);
  const parsed = JSON.parse(run.io.stdout()) as {
    ready: boolean;
    points: { id: string; ok: boolean; message: string }[];
  };
  return { code: run.code, ready: parsed.ready, points: parsed.points };
}

function pointOf(points: { id: string; ok: boolean; message: string }[], id: string) {
  const found = points.find((point) => point.id === id);
  if (found === undefined) throw new Error(`no point ${id}`);
  return found;
}

describe("meyar orders mark", () => {
  it("prints the warning, the host and the tag, and writes nothing", async () => {
    store = await startStore({ variants: ["sandbox"] });
    const dir = project(sandboxBlock(), JOURNEY);
    const before = fs.readdirSync(dir).sort();
    const run = await orders(dir, ["mark"]);
    expect(run.code).toBe(0);
    const out = run.io.stdout();
    expect(out.indexOf("never on the live store")).toBeLessThan(out.indexOf("Sandbox host:"));
    const host = new URL(store.address).host;
    expect(out).toContain(`Sandbox host: ${host}`);
    expect(out).toContain(`<meta name="meyar-sandbox" content="${markFor(host)}">`);
    expect(fs.readdirSync(dir).sort()).toEqual(before);
  });

  it("refuses a profile with no sandbox block, with exit 2", async () => {
    const dir = project("", JOURNEY);
    const run = await orders(dir, ["mark"]);
    expect(run.code).toBe(2);
    expect(run.io.stderr()).toContain("no orders.sandbox block");
  });

  it("refuses an option that belongs to another command, by name", async () => {
    const dir = project(sandboxBlock(), JOURNEY);
    const run = await orders(dir, ["mark", "--json"]);
    expect(run.code).toBe(2);
    expect(run.io.stderr()).toContain("--json has no effect on meyar orders mark");
  });
});

describe("meyar orders check", () => {
  it("is ready on the marked sandbox, and presses and types nothing", async () => {
    store = await startStore({ variants: ["sandbox"] });
    const dir = project(sandboxBlock(), JOURNEY);
    const result = await checkJson(dir);
    expect(result.code).toBe(0);
    expect(result.ready).toBe(true);
    expect(result.points.every((point) => point.ok)).toBe(true);
    expect(store.state.sandbox.presses).toBe(0);
    expect(store.state.sandbox.typed).toEqual({ card: 0, password: 0, code: 0 });
  });

  it("names the store's missing mark when it has none", async () => {
    store = await startStore({ variants: ["sandbox", "sandbox-no-mark"] });
    const dir = project(sandboxBlock(), JOURNEY);
    const result = await checkJson(dir);
    expect(result.code).toBe(1);
    expect(pointOf(result.points, "mark").ok).toBe(false);
    expect(pointOf(result.points, "mark").message).toContain("no sandbox mark");
  });

  it("refuses the mark of another host", async () => {
    store = await startStore({ variants: ["sandbox", "live-with-mark"] });
    const dir = project(sandboxBlock(), JOURNEY);
    const result = await checkJson(dir);
    expect(result.code).toBe(1);
    expect(pointOf(result.points, "mark").message).toContain("another host");
  });

  it("names the variables that are not set, by name only", async () => {
    store = await startStore({ variants: ["sandbox"] });
    delete process.env[PASSWORD_NAME];
    const dir = project(sandboxBlock(), JOURNEY);
    const run = await orders(dir, ["check", "--no-sandbox"]);
    expect(run.code).toBe(1);
    const out = run.io.stdout();
    expect(out).toContain(PASSWORD_NAME);
    expect(out).not.toContain(USER_VALUE);
    expect(out).not.toContain(PASSWORD_VALUE);
  });

  it("says a method that needs a person is not ready", async () => {
    store = await startStore({ variants: ["sandbox"] });
    const dir = project(sandboxBlock(["cash_on_delivery", "tabby"]), JOURNEY);
    const result = await checkJson(dir);
    expect(result.code).toBe(1);
    expect(pointOf(result.points, "method:tabby").ok).toBe(false);
    expect(pointOf(result.points, "method:tabby").message).toContain("needs a person");
    expect(pointOf(result.points, "method:cash_on_delivery").ok).toBe(true);
  });

  it("accepts a card method, since the pack publishes test cards for one", async () => {
    store = await startStore({ variants: ["sandbox"] });
    const dir = project(sandboxBlock(["mada"]), JOURNEY);
    const result = await checkJson(dir);
    expect(pointOf(result.points, "method:mada").ok).toBe(true);
  });

  it("says no approved journey ends with place_order", async () => {
    store = await startStore({ variants: ["sandbox"] });
    const dir = project(sandboxBlock(), JOURNEY, false);
    const result = await checkJson(dir);
    expect(result.code).toBe(1);
    expect(pointOf(result.points, "journey").ok).toBe(false);
  });

  it("says no approved journey when the only approved one does not order", async () => {
    store = await startStore({ variants: ["sandbox"] });
    const dir = project(sandboxBlock(), NO_ORDER_JOURNEY);
    const result = await checkJson(dir);
    expect(pointOf(result.points, "journey").ok).toBe(false);
  });

  it("refuses the same host in both blocks, before anything is opened", async () => {
    store = await startStore({ variants: ["sandbox"] });
    const block = `${sandboxBlock()}\n  live:\n    address: https://${new URL(store.address).host}/\n    handover: [cash_on_delivery]\n`;
    const dir = project(block, JOURNEY);
    const run = await orders(dir, ["check", "--no-sandbox"]);
    expect(run.code).toBe(2);
    expect(run.io.stderr()).toContain("same host");
  });

  it("never opens the live store, which counts zero connections", async () => {
    store = await startStore({ variants: ["sandbox"] });
    const block = `${sandboxBlock()}\n  live:\n    address: ${liveAddress}/\n    handover: [cash_on_delivery]\n`;
    const dir = project(block, JOURNEY);
    const result = await checkJson(dir);
    expect(result.ready).toBe(true);
    expect(pointOf(result.points, "hosts").ok).toBe(true);
    expect(liveConnections).toBe(0);
  });

  it("says the hosts were not compared when there is no live block", async () => {
    store = await startStore({ variants: ["sandbox"] });
    const result = await checkJson(project(sandboxBlock(), JOURNEY));
    expect(pointOf(result.points, "hosts").message).toBe("not compared: there is no live block");
  });
});

describe("meyar orders allow", () => {
  /** The live block, read when a test runs: the live server's address is set before each test. */
  const liveBlock = (): string =>
    `  live:\n    address: ${liveAddress}/\n    handover: [cash_on_delivery]\n    automatic: [store_credit]\n    account: { user: ${LIVE_USER_NAME}, password: ${LIVE_PASSWORD_NAME} }\n    products: [/product/meyar-test]\n    limits: { per_order: 5, per_day: 20, orders_per_day: 3 }\n`;

  it("refuses with no terminal, before anything is read or written", async () => {
    const dir = project(`${sandboxBlock()}\n${liveBlock()}`, JOURNEY);
    const ordersDir = folder("meyar-orders-dir-");
    const run = await orders(dir, ["allow"], { terminal: false, ordersDir });
    expect(run.code).toBe(2);
    expect(run.io.stderr()).toContain("needs a terminal");
    expect(run.asked).toEqual([]);
    expect(fs.readdirSync(ordersDir)).toEqual([]);
  });

  it("gives the permission when the store's host is typed, and prints no account value", async () => {
    store = await startStore({ variants: ["sandbox"] });
    const dir = project(`${sandboxBlock()}\n${liveBlock()}`, JOURNEY);
    const ordersDir = folder("meyar-orders-dir-");
    const host = new URL(liveAddress).host;
    const run = await orders(dir, ["allow"], { answer: host, ordersDir });
    expect(run.io.stderr()).toBe("");
    expect(run.code).toBe(0);
    // The profile lists Arabic first, so the words are Arabic.
    expect(run.io.stdout()).toContain("تم إعطاء الإذن");
    expect(fs.existsSync(path.join(ordersDir, "orders-permission.json"))).toBe(true);
    expect(run.io.stdout()).not.toContain(USER_VALUE);
    expect(run.io.stdout()).not.toContain(PASSWORD_VALUE);
  });

  it("gives no permission for another host typed", async () => {
    store = await startStore({ variants: ["sandbox"] });
    const dir = project(`${sandboxBlock()}\n${liveBlock()}`, JOURNEY);
    const ordersDir = folder("meyar-orders-dir-");
    const run = await orders(dir, ["allow"], { answer: "example.org", ordersDir });
    expect(run.code).toBe(2);
    expect(fs.existsSync(path.join(ordersDir, "orders-permission.json"))).toBe(false);
  });

  it("refuses a profile with no live block", async () => {
    const dir = project(sandboxBlock(), JOURNEY);
    const run = await orders(dir, ["allow"], { ordersDir: folder("meyar-orders-dir-") });
    expect(run.code).toBe(2);
    expect(run.io.stderr()).toContain("no orders.live block");
  });
});

describe("meyar orders list and settle", () => {
  const FACTS: OrderFacts = {
    id: "order-one",
    host: "shop.example.test",
    day: utcDay(new Date()),
    journey: "buy",
    method: "cash_on_delivery",
    total: 12345,
    currency: "SAR",
  };

  it("lists nothing on an empty folder, and reads only", async () => {
    const ordersDir = folder("meyar-orders-dir-");
    const run = await orders(folder("meyar-orders-"), ["list"], { ordersDir, withConfig: false });
    expect(run.code).toBe(0);
    expect(run.io.stdout()).toContain("No orders are on the list");
    expect(fs.readdirSync(ordersDir)).toEqual([]);
  });

  it("lists an order with its number and state, and shows a damaged record as damaged, never dropped", async () => {
    const ordersDir = folder("meyar-orders-dir-");
    expect(writeWritten(ordersDir, FACTS)).toEqual({ ok: true });
    expect(writeWritten(ordersDir, { ...FACTS, id: "order-two", total: 500 })).toEqual({
      ok: true,
    });
    expect(markPlaced(ordersDir, "order-two", "A-77")).toEqual({ ok: true });
    const file = path.join(ordersDir, "orders.json");
    const text = JSON.parse(fs.readFileSync(file, "utf8")) as {
      orders: { id: string; total: number }[];
    };
    const first = text.orders.find((order) => order.id === "order-one");
    if (first === undefined) throw new Error("the order was not written");
    first.total = 1;
    fs.writeFileSync(file, JSON.stringify(text));
    const run = await orders(folder("meyar-orders-"), ["list"], { ordersDir, withConfig: false });
    expect(run.code).toBe(1);
    const out = run.io.stdout();
    expect(out).toContain("A-77");
    expect(out).toContain("placed");
    expect(out).toContain("damaged  order-one");
    expect(out).toContain("Open orders: not known while a record is damaged.");
  });

  it("reads the folder of the research confirmation when no folder is named", async () => {
    const home = folder("meyar-orders-home-");
    // Windows keeps it under APPDATA, the others under XDG_CONFIG_HOME: never the real folder.
    process.env.XDG_CONFIG_HOME = home;
    process.env.APPDATA = home;
    writeWritten(path.join(home, "meyar"), FACTS);
    const run = await orders(folder("meyar-orders-"), ["list"], { withConfig: false });
    expect(run.code).toBe(0);
    expect(run.io.stdout()).toContain("shop.example.test");
  });

  it("settles an order by its number when a person says yes", async () => {
    const ordersDir = folder("meyar-orders-dir-");
    writeWritten(ordersDir, FACTS);
    markPlaced(ordersDir, "order-one", "B-42");
    const run = await orders(folder("meyar-orders-"), ["settle", "B-42"], {
      ordersDir,
      withConfig: false,
      answer: "نعم",
    });
    expect(run.code).toBe(0);
    expect(readOrders(ordersDir).orders[0]).toMatchObject({ state: "settled" });
  });

  it("settles nothing when the answer is no, and refuses an unknown number", async () => {
    const ordersDir = folder("meyar-orders-dir-");
    writeWritten(ordersDir, FACTS);
    markPlaced(ordersDir, "order-one", "C-9");
    const no = await orders(folder("meyar-orders-"), ["settle", "C-9"], {
      ordersDir,
      withConfig: false,
      answer: "no",
    });
    expect(no.code).toBe(2);
    expect(readOrders(ordersDir).orders[0]).toMatchObject({ state: "placed" });
    const unknown = await orders(folder("meyar-orders-"), ["settle", "Z-1"], {
      ordersDir,
      withConfig: false,
    });
    expect(unknown.code).toBe(2);
    expect(unknown.io.stderr()).toContain("No order has the number Z-1");
  });

  it("settles by id when the order has no number, with a piped refusal before anything is read", async () => {
    const ordersDir = folder("meyar-orders-dir-");
    writeWritten(ordersDir, FACTS);
    const piped = await orders(folder("meyar-orders-"), ["settle", "--id", "order-one"], {
      ordersDir,
      withConfig: false,
      terminal: false,
    });
    expect(piped.code).toBe(2);
    expect(piped.asked).toEqual([]);
    expect(readOrders(ordersDir).orders[0]).toMatchObject({ state: "unknown" });
    const typed = await orders(folder("meyar-orders-"), ["settle", "--id", "order-one"], {
      ordersDir,
      withConfig: false,
    });
    expect(typed.code).toBe(0);
    expect(readOrders(ordersDir).orders[0]).toMatchObject({ state: "settled" });
  });
});

describe("meyar orders refusals and run", () => {
  it("refuses a run that names no store, in one line, with exit 2: --on has no default", async () => {
    const run = await orders(folder("meyar-orders-"), ["run"], { withConfig: false });
    expect(run.code).toBe(2);
    expect(run.io.stderr().trim().split("\n")).toHaveLength(1);
    expect(run.io.stderr()).toContain("--on sandbox");
  });

  it("refuses an unknown action, and a settle with no number", () => {
    expect(parseCommand(["orders", "publish"]).command).toBe("error");
    expect(parseCommand(["orders", "settle"]).command).toBe("error");
    expect(parseCommand(["orders", "list", "extra"]).command).toBe("error");
  });

  it("refuses an option another command takes, by name", () => {
    const parsed = parseCommand(["orders", "list", "--scenario", "buy"]);
    expect(parsed.command).toBe("error");
    expect(parseCommand(["orders", "settle", "A-1", "--json"])).toMatchObject({ command: "error" });
  });
});
