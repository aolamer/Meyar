import fs from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { type RunningDemoStore, startDemoStore } from "../../../fixtures/demo-store/src/server.js";
import { watchProject } from "../../../tests/e2e/watch-helpers.js";
import { type Io, type MainDeps, main } from "../src/cli/main.js";
import { InterruptWatch } from "../src/cli/window.js";
import { markPlaced, readOrders, writeWritten } from "../src/orders/list.js";
import { allowInTerminal, type TerminalIo } from "../src/orders/permission.js";
import { CANNOT_HOLD_BACK } from "../src/report/text.js";
import { parseScenarios, scenarioHash } from "../src/run/scenario.js";

// Spec 010 (T125b, FR-077 to FR-083, O-S9): `meyar orders run --on live`, through main(). The live store is the demo store
// with no sandbox mark. The config's https rule stays: the test replaces the address after the config is read (MainDeps
// liveOrdersAddress), and the permission is given for that same block. Each refusal is checked with no request at the store.

const ACCOUNT_USER_NAME = "MEYAR_LIVE_USER";
const ACCOUNT_PASSWORD_NAME = "MEYAR_LIVE_PASSWORD";
const USER_VALUE = "live-tester@example.test";
const PASSWORD_VALUE = "invented-for-this-store";
const PRODUCT = "/product/dates-sukkari";
const DAY_MS = 86_400_000;
const CONFIG_ADDRESS = "https://live.example.test/";

/** The journeys: one ends with store credit (automatic), one with cash on delivery (a handover). */
const AUTO_JOURNEY = [
  "  - id: live-credit",
  "    title: Open a product, add it, and order by store credit with sign-in",
  "    steps:",
  `      - open: ${PRODUCT}`,
  "        page: product",
  "      - add_to_cart: true",
  "        page: cart",
  "      - open: /sandbox/sign-in",
  "        page: sign_in",
  "      - sign_in: test_account",
  "      - open: /cart",
  "        page: cart",
  "      - checkout",
  "      - place_order: store_credit",
].join("\n");
const HANDOVER_JOURNEY = [
  "  - id: live-handed",
  "    title: Open a product, add it, and order by cash on delivery with sign-in",
  "    steps:",
  `      - open: ${PRODUCT}`,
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
].join("\n");

/** The live block as the profile writes it; the limits are riyals. */
function liveBlock(options: { perOrder?: number; handover?: boolean } = {}): string {
  return [
    "orders:",
    "  live:",
    `    address: ${CONFIG_ADDRESS}`,
    `    handover: [${options.handover === false ? "" : "cash_on_delivery"}]`,
    "    automatic: [store_credit]",
    `    account: { user: ${ACCOUNT_USER_NAME}, password: ${ACCOUNT_PASSWORD_NAME} }`,
    `    products: [${PRODUCT}]`,
    `    limits: { per_order: ${options.perOrder ?? 500}, per_day: 1000, orders_per_day: 3 }`,
    "",
  ].join("\n");
}

/** The same block with its address replaced: what the permission and the run both see (MainDeps liveOrdersAddress). */
function blockAt(
  address: string,
  options: { perOrder?: number } = {},
): {
  address: string;
  handover: string[];
  automatic: string[];
  account: { user: string; password: string };
  products: string[];
  limits: { per_order: number; per_day: number; orders_per_day: number };
} {
  return {
    address,
    handover: ["cash_on_delivery"],
    automatic: ["store_credit"],
    account: { user: ACCOUNT_USER_NAME, password: ACCOUNT_PASSWORD_NAME },
    products: [PRODUCT],
    limits: { per_order: options.perOrder ?? 500, per_day: 1000, orders_per_day: 3 },
  };
}

const created: string[] = [];
const scratch: string[] = [];
const closers: (() => Promise<void>)[] = [];
const savedEnv: Record<string, string | undefined> = {};

beforeEach(() => {
  for (const name of [ACCOUNT_USER_NAME, ACCOUNT_PASSWORD_NAME, "CI"]) {
    savedEnv[name] = process.env[name];
  }
  // The tests themselves run in CI, where a live order is refused: each test is a person's terminal unless it says not.
  delete process.env.CI;
  process.env[ACCOUNT_USER_NAME] = USER_VALUE;
  process.env[ACCOUNT_PASSWORD_NAME] = PASSWORD_VALUE;
});

afterEach(async () => {
  for (const close of closers.splice(0)) await close();
  for (const [name, value] of Object.entries(savedEnv)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
});

afterAll(() => {
  for (const dir of [...created, ...scratch].splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

function folder(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  created.push(dir);
  return dir;
}

/** A plain server that counts every connection and request: the live store as a refusal must leave it. */
async function countingStore(): Promise<{ address: string; requests: () => number }> {
  let requests = 0;
  const server: Server = createServer((_request, response) => {
    requests += 1;
    response.end("live");
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  closers.push(() => new Promise<void>((resolve) => server.close(() => resolve())));
  const { port } = server.address() as AddressInfo;
  return { address: `http://127.0.0.1:${port}`, requests: () => requests };
}

/** The demo store as the live store: no mark, the test account, the products of the journeys. */
async function liveStore(traps: readonly string[] = []): Promise<RunningDemoStore> {
  const store = await startDemoStore({
    variants: ["lists", "sandbox"],
    traps: [...traps],
    sandbox: { mark: "none", account: { email: USER_VALUE, password: PASSWORD_VALUE } },
  });
  closers.push(() => store.close());
  return store;
}

/** The journeys, approved and unchanged: each item is one journey, as the file holds it. */
function journeyFile(dir: string, items: readonly string[]): string {
  const approved = items.map((item) => {
    const parsed = parseScenarios(
      "meyar.scenarios.yaml",
      ["version: 1", "scenarios:", item, ""].join("\n"),
      "web",
      true,
    );
    const scenario = parsed[0];
    if (scenario === undefined) throw new Error("a journey did not parse");
    const block = `    approved:\n      on: "2026-12-01"\n      hash: ${scenarioHash(scenario.id, scenario.steps, "web")}\n`;
    return item.replace("    steps:", `${block}    steps:`);
  });
  const file = path.join(dir, "live-journeys.yaml");
  fs.writeFileSync(file, ["version: 1", "scenarios:", ...approved, ""].join("\n"));
  return file;
}

interface Project {
  readonly config: string;
  readonly map: string;
  readonly journeys: string;
  readonly dir: string;
}

/** A project for the live run: the profile with the live block, the demo map, the tracking plan and the journeys. */
async function projectWith(
  block: string,
  items: readonly string[],
  target: string,
): Promise<Project> {
  const watch = await watchProject(target, scratch);
  fs.appendFileSync(watch.config, `\n${block}`);
  return {
    config: watch.config,
    map: watch.map,
    journeys: journeyFile(watch.dir, items),
    dir: watch.dir,
  };
}

interface Run {
  readonly code: number;
  readonly out: () => string;
  readonly err: () => string;
  readonly asked: string[];
}

/**
 * Runs `meyar orders run --on live` in the project. `answers` is what each question gets, in order; `terminal` says a person
 * types. `errHook` sees the standard error as it is written (the window's turn lines are read there).
 */
async function liveRun(
  project: Project,
  ordersDir: string,
  liveAddress: string,
  journeys: readonly string[],
  options: {
    readonly answers?: readonly (string | null)[];
    readonly terminal?: boolean;
    readonly json?: boolean;
    readonly maxMinutes?: string;
    readonly errHook?: (text: string) => void;
  } = {},
): Promise<Run> {
  let out = "";
  let err = "";
  const asked: string[] = [];
  const answers = [...(options.answers ?? [])];
  const io: Io = {
    out: (text) => {
      out += text;
    },
    err: (text) => {
      err += text;
      options.errHook?.(text);
    },
    ask: async (prompt) => {
      asked.push(prompt);
      return answers.shift() ?? null;
    },
  };
  const deps: MainDeps = {
    interactive: options.terminal ?? true,
    ordersDir,
    liveOrdersAddress: liveAddress,
    hasScreen: true,
    watchHeaded: false,
  };
  const argv = [
    "orders",
    "run",
    "--on",
    "live",
    "--config",
    project.config,
    "--map",
    project.map,
    "--scenarios",
    project.journeys,
    "--no-tracking",
    "--no-report",
    "--no-sandbox",
    ...journeys.flatMap((id) => ["--scenario", id]),
    ...(options.json === true ? ["--json"] : []),
    ...(options.maxMinutes === undefined ? [] : ["--max-minutes", options.maxMinutes]),
  ];
  const code = await main(argv, io, deps);
  return { code, out: () => out, err: () => err, asked };
}

/** Gives the permission for a block, as `meyar orders allow` does: the host typed. */
async function givePermission(
  dir: string,
  block: ReturnType<typeof blockAt>,
  at: Date = new Date(),
): Promise<void> {
  const terminal: TerminalIo = {
    stdin: { isTTY: true },
    stdout: { isTTY: true, write: () => true },
  };
  const host = new URL(block.address).host;
  const result = await allowInTerminal(block, terminal, {
    now: at,
    dir,
    version: "test",
    lang: "en",
    prompt: async () => host,
  });
  if (!result.ok) throw new Error(`the permission was not written: ${result.reason}`);
}

describe("meyar orders run --on live: refusals before anything is opened", () => {
  it("refuses with no terminal, and asks nothing, with no request at the store", async () => {
    const store = await countingStore();
    const project = await projectWith(liveBlock(), [AUTO_JOURNEY], store.address);
    const ordersDir = folder("meyar-live-dir-");
    await givePermission(ordersDir, blockAt(store.address));
    const run = await liveRun(project, ordersDir, store.address, ["live-credit"], {
      terminal: false,
      answers: ["1"],
    });
    expect(run.code).toBe(2);
    expect(run.err()).toContain("needs a terminal");
    expect(run.asked).toEqual([]);
    expect(store.requests()).toBe(0);
  });

  it("refuses in a CI job, also one with a terminal, and asks nothing", async () => {
    process.env.CI = "true";
    const store = await countingStore();
    const project = await projectWith(liveBlock(), [AUTO_JOURNEY], store.address);
    const ordersDir = folder("meyar-live-dir-");
    await givePermission(ordersDir, blockAt(store.address));
    const run = await liveRun(project, ordersDir, store.address, ["live-credit"], {
      answers: ["1"],
    });
    expect(run.code).toBe(2);
    expect(run.err()).toContain("CI job");
    expect(run.asked).toEqual([]);
    expect(store.requests()).toBe(0);
  });

  it("refuses an edited limit: the permission no longer holds, and nothing is asked", async () => {
    const store = await countingStore();
    const project = await projectWith(liveBlock({ perOrder: 400 }), [AUTO_JOURNEY], store.address);
    const ordersDir = folder("meyar-live-dir-");
    await givePermission(ordersDir, blockAt(store.address, { perOrder: 500 }));
    const run = await liveRun(project, ordersDir, store.address, ["live-credit"], {
      answers: ["1"],
    });
    expect(run.code).toBe(2);
    expect(run.err()).toContain("no longer holds");
    expect(run.asked).toEqual([]);
    expect(store.requests()).toBe(0);
  });

  it("refuses a lapsed date: the permission was given more than 30 days ago", async () => {
    const store = await countingStore();
    const project = await projectWith(liveBlock(), [AUTO_JOURNEY], store.address);
    const ordersDir = folder("meyar-live-dir-");
    await givePermission(ordersDir, blockAt(store.address), new Date(Date.now() - 40 * DAY_MS));
    const run = await liveRun(project, ordersDir, store.address, ["live-credit"], {
      answers: ["1"],
    });
    expect(run.code).toBe(2);
    expect(run.err()).toContain("has lapsed");
    expect(run.asked).toEqual([]);
    expect(store.requests()).toBe(0);
  });

  it("refuses another machine's key: the permission does not verify, and nothing is asked", async () => {
    const store = await countingStore();
    const project = await projectWith(liveBlock(), [AUTO_JOURNEY], store.address);
    const ours = folder("meyar-live-dir-");
    const theirs = folder("meyar-live-other-");
    await givePermission(ours, blockAt(store.address));
    await givePermission(theirs, blockAt(store.address));
    fs.copyFileSync(
      path.join(theirs, "orders-permission.key"),
      path.join(ours, "orders-permission.key"),
    );
    const run = await liveRun(project, ours, store.address, ["live-credit"], {
      answers: ["1"],
    });
    expect(run.code).toBe(2);
    expect(run.err()).toContain("does not verify");
    expect(run.asked).toEqual([]);
    expect(store.requests()).toBe(0);
  });

  it("refuses a count typed that is not a number, with no order", async () => {
    const store = await countingStore();
    const project = await projectWith(liveBlock(), [AUTO_JOURNEY], store.address);
    const ordersDir = folder("meyar-live-dir-");
    await givePermission(ordersDir, blockAt(store.address));
    const run = await liveRun(project, ordersDir, store.address, ["live-credit"], {
      answers: ["one"],
    });
    expect(run.code).toBe(2);
    expect(run.err()).toContain("Nothing was run");
    expect(run.asked).toHaveLength(1);
    expect(store.requests()).toBe(0);
  });

  it("refuses a count typed for another number, with no order", async () => {
    const store = await countingStore();
    const project = await projectWith(liveBlock(), [AUTO_JOURNEY], store.address);
    const ordersDir = folder("meyar-live-dir-");
    await givePermission(ordersDir, blockAt(store.address));
    const run = await liveRun(project, ordersDir, store.address, ["live-credit"], {
      answers: ["2"],
    });
    expect(run.code).toBe(2);
    expect(run.err()).toContain("Nothing was run");
    expect(store.requests()).toBe(0);
  });

  it("refuses an open order from yesterday: the day's room is not there, and nothing is asked", async () => {
    const store = await countingStore();
    const project = await projectWith(liveBlock(), [AUTO_JOURNEY], store.address);
    const ordersDir = folder("meyar-live-dir-");
    await givePermission(ordersDir, blockAt(store.address));
    const yesterday = new Date(Date.now() - DAY_MS).toISOString().slice(0, 10);
    const host = new URL(store.address).hostname.toLowerCase();
    expect(
      writeWritten(ordersDir, {
        id: "older-order",
        host,
        day: yesterday,
        journey: "live-credit",
        method: "store_credit",
        total: 1000,
        currency: "SAR",
      }),
    ).toEqual({ ok: true });
    expect(markPlaced(ordersDir, "older-order", "OLD-1")).toEqual({ ok: true });
    const run = await liveRun(project, ordersDir, store.address, ["live-credit"], {
      answers: ["1"],
    });
    expect(run.code).toBe(2);
    expect(run.asked).toEqual([]);
    expect(store.requests()).toBe(0);
  });

  it("says the most a run can cost as what is left of the day, and the press checks the real total", async () => {
    const store = await countingStore();
    const project = await projectWith(liveBlock(), [AUTO_JOURNEY], store.address);
    const ordersDir = folder("meyar-live-dir-");
    await givePermission(ordersDir, blockAt(store.address));
    const facts = {
      id: "earlier-today",
      host: "127.0.0.1",
      day: new Date().toISOString().slice(0, 10),
      journey: "live-credit",
      method: "store_credit",
      total: 80_000,
      currency: "SAR",
    };
    expect(writeWritten(ordersDir, facts)).toEqual({ ok: true });
    expect(markPlaced(ordersDir, "earlier-today", "DS-9")).toEqual({ ok: true });
    const run = await liveRun(project, ordersDir, store.address, ["live-credit"], {
      answers: ["no"],
    });
    expect(run.asked).toHaveLength(1);
    expect(run.out()).toContain("200");
    expect(run.code).toBe(2);
    expect(store.requests()).toBe(0);
  });

  it("refuses a handover run whose --max-minutes cannot hold its window, with no question", async () => {
    const store = await countingStore();
    const project = await projectWith(liveBlock(), [HANDOVER_JOURNEY], store.address);
    const run = await liveRun(project, folder("meyar-live-dir-"), store.address, ["live-handed"], {
      answers: ["yes"],
      maxMinutes: "10",
    });
    expect(run.code).toBe(2);
    expect(run.err()).toContain("cannot hold");
    expect(run.asked).toEqual([]);
    expect(store.requests()).toBe(0);
  });
});

describe("meyar orders run --on live: Ctrl+C", () => {
  /** Emits one Ctrl+C when the store is first asked for `path`. */
  function interruptAt(store: RunningDemoStore, path: string): void {
    const timer = setInterval(() => {
      if (
        Object.entries(store.state.requestCounts).some(([key, n]) => key.includes(path) && n > 0)
      ) {
        clearInterval(timer);
        process.emit("SIGINT");
      }
    }, 20);
    closers.push(async () => clearInterval(timer));
  }

  it.each([
    ["an automatic run", ["live-credit"], ["1"]],
    ["a run with a handover too", ["live-credit", "live-handed"], ["1", "yes"]],
  ] as const)(
    "%s ends for good before the press: no order then, and none after the command returned",
    async (_, journeys, answers) => {
      const store = await liveStore();
      const project = await projectWith(
        liveBlock(),
        [AUTO_JOURNEY, HANDOVER_JOURNEY],
        store.address,
      );
      const ordersDir = folder("meyar-live-dir-");
      await givePermission(ordersDir, blockAt(store.address));
      interruptAt(store, "/sandbox/sign-in");
      const run = await liveRun(project, ordersDir, store.address, journeys, { answers });
      expect(run.code).toBe(130);
      expect(run.err()).toContain("Stopped by Ctrl+C");
      const seen = JSON.stringify(store.state.requestCounts);
      await new Promise((resolve) => setTimeout(resolve, 4_000));
      expect(JSON.stringify(store.state.requestCounts)).toBe(seen);
      expect(store.state.sandbox.presses).toBe(0);
      expect(store.state.sandbox.orders).toEqual([]);
      expect(readOrders(ordersDir).orders).toEqual([]);
    },
    120_000,
  );
});

describe("meyar orders run --on live: Ctrl+C after the press and between windows", () => {
  it("keeps the number of an order that was already pressed, and opens nothing after it", async () => {
    const store = await liveStore(["order-slow"]);
    const project = await projectWith(liveBlock(), [AUTO_JOURNEY, HANDOVER_JOURNEY], store.address);
    const ordersDir = folder("meyar-live-dir-");
    await givePermission(ordersDir, blockAt(store.address));
    const timer = setInterval(() => {
      if (store.state.sandbox.presses > 0) {
        clearInterval(timer);
        process.emit("SIGINT");
      }
    }, 10);
    closers.push(async () => clearInterval(timer));
    const run = await liveRun(project, ordersDir, store.address, ["live-credit", "live-handed"], {
      answers: ["1", "yes"],
    });
    expect(run.code).toBe(130);
    expect(readOrders(ordersDir).orders).toMatchObject([
      { journey: "live-credit", state: "placed", order_number: "DS-000001" },
    ]);
    expect(run.out()).toContain("meyar orders settle DS-000001");
    expect(run.err()).not.toContain("It is your turn");
    expect(run.asked).toHaveLength(2);
  }, 120_000);

  it("ends the command when a window is over and the next journey is walked, not the old window", async () => {
    const watch = new InterruptWatch();
    closers.push(async () => watch.stop());
    const first = watch.forWindow();
    watch.windowOver();
    process.emit("SIGINT");
    expect(await watch.ended).toBe(130);
    expect(first.aborted).toBe(false);
  });
});

describe("meyar orders run --on live: the orders that go through", () => {
  it("places one automatic order by count, and prints it, with the list and the json alone on standard output", async () => {
    const store = await liveStore();
    const project = await projectWith(liveBlock(), [AUTO_JOURNEY], store.address);
    const ordersDir = folder("meyar-live-dir-");
    await givePermission(ordersDir, blockAt(store.address));
    // The journey is named twice: it is one order.
    const run = await liveRun(project, ordersDir, store.address, ["live-credit", "live-credit"], {
      answers: ["1"],
      json: true,
    });
    expect(run.asked).toHaveLength(1);
    expect(run.asked[0]).toContain("(1)");
    expect(() => JSON.parse(run.out()) as unknown).not.toThrow();
    const orders = readOrders(ordersDir).orders;
    expect(orders).toMatchObject([
      { journey: "live-credit", method: "store_credit", state: "placed" },
    ]);
    expect(run.code).toBe(0);
  });

  it("runs automatic journeys before the handover, whatever order they are named in, and asks the handover's question", async () => {
    const store = await liveStore();
    const project = await projectWith(liveBlock(), [AUTO_JOURNEY, HANDOVER_JOURNEY], store.address);
    const ordersDir = folder("meyar-live-dir-");
    await givePermission(ordersDir, blockAt(store.address));
    const run = await liveRun(project, ordersDir, store.address, ["live-handed", "live-credit"], {
      // The count, the handover's yes, then the store's confirmation at the window's end.
      answers: ["1", "yes", "yes"],
      // The window is handed over: a stand-in ends it shortly after its turn lines, instead of minutes later.
      errHook: (text) => {
        if (text.includes("It is your turn")) {
          setTimeout(() => process.emit("SIGINT"), 200);
        }
      },
    });
    expect(run.err()).toContain("on the live store");
    expect(run.err()).toMatch(
      /1 automatic order\(s\) first \(live-credit\), then 1 by handover \(live-handed\)/u,
    );
    const handoverQuestion = run.asked[1] ?? "";
    expect(handoverQuestion).toContain("This is a live store: the order you place is real.");
    expect(handoverQuestion).toContain(CANNOT_HOLD_BACK.en);
    expect(handoverQuestion).toContain(CANNOT_HOLD_BACK.ar);
    expect(handoverQuestion).toContain(new URL(store.address).host);
    // Meyar writes its own orders to the list; a person's order is in the report only.
    expect(readOrders(ordersDir).orders).toMatchObject([
      { journey: "live-credit", method: "store_credit", state: "placed" },
    ]);
    expect(run.out()).toContain("live-handed");
    expect(run.out()).toContain("placed by the person's word");
    // The automatic order is still open on the store: the run names it and the command that settles it.
    expect(run.out()).toContain(
      `meyar orders settle DS-000001 --store ${new URL(store.address).hostname}`,
    );
    expect(run.code).toBe(0);
  });
});
