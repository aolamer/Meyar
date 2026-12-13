import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, afterEach, describe, expect, it } from "vitest";
import { type RunningDemoStore, startDemoStore } from "../../../fixtures/demo-store/src/server.js";
import { watchProject } from "../../../tests/e2e/watch-helpers.js";
import { loadConfig, profileOf } from "../src/config/load.js";
import type { LiveOrders } from "../src/config/orders.js";
import { loadMap } from "../src/map/load.js";
import { readOrders } from "../src/orders/list.js";
import { type LivePerson, liveDoor } from "../src/orders/live.js";
import { allowInTerminal, type TerminalIo } from "../src/orders/permission.js";
import { loadPack } from "../src/pack/load.js";
import { withProjectRules } from "../src/pack/overlay.js";
import { resolveChoice } from "../src/run/choice.js";
import { runChecksWithSignals } from "../src/run/run.js";
import { loadScenarios } from "../src/run/scenario.js";
import type { RunReport } from "../src/run/types.js";
import { loadTrackingPlan } from "../src/signals/plan.js";

// Spec 010 (FR-075 to FR-085, O-S2, O-S5 to O-S7, O-S9): the live door, automatic orders only. The demo store plays the live
// store: with no mark, the walk may order there; with the sandbox's own mark, every order is stopped.

const ROOT = path.resolve(import.meta.dirname, "../../..");
const DEMO = path.join(ROOT, "fixtures", "demo-store");
const ACCOUNT = { user: "live-tester@example.test", password: "invented-for-this-store" };
const PRODUCT = "/product/dates-sukkari";
const NOW = new Date("2026-12-13T10:00:00Z");
const closers: (() => Promise<void>)[] = [];
const created: string[] = [];
const scratch: string[] = [];

afterEach(async () => {
  for (const close of closers.splice(0)) await close();
});

afterAll(() => {
  for (const dir of [...created, ...scratch].splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

/** The demo store as the live store: no mark, or the sandbox's own mark (which must stop every order). */
async function liveStore(mark: "none" | "own" = "none"): Promise<RunningDemoStore> {
  const store = await startDemoStore({
    variants: ["lists", "sandbox"],
    traps: [],
    sandbox: { mark, account: { email: ACCOUNT.user, password: ACCOUNT.password } },
  });
  closers.push(() => store.close());
  return store;
}

/** The journeys of this file, as the scenario file gives them. */
function journeyFile(dir: string, journeys: readonly string[]): string {
  const file = path.join(dir, "live-journeys.yaml");
  fs.writeFileSync(file, ["version: 1", "scenarios:", ...journeys, ""].join("\n"));
  return file;
}

/** A product bought with a sign-in, by the method the journey names. */
function buy(id: string, method: string, signIn = true, product = PRODUCT): string[] {
  return [
    `  - id: ${id}`,
    `    title: Open a product, add it, and order by ${method}`,
    "    steps:",
    `      - open: ${product}`,
    "        page: product",
    "      - add_to_cart: true",
    "        page: cart",
    ...(signIn
      ? ["      - open: /sandbox/sign-in", "        page: sign_in", "      - sign_in: test_account"]
      : []),
    "      - open: /cart",
    "        page: cart",
    "      - checkout",
    `      - place_order: ${method}`,
  ];
}

/** A live profile block; the limits are riyals. */
function live(overrides: Partial<LiveOrders> = {}): LiveOrders {
  return {
    address: "https://example.com",
    handover: [],
    automatic: ["store_credit"],
    account: { user: "MEYAR_LIVE_USER", password: "MEYAR_LIVE_PASSWORD" },
    products: [PRODUCT],
    limits: { per_order: 500, per_day: 1000, orders_per_day: 3 },
    ...overrides,
  };
}

/** Writes the permission for a live block: the host typed, as `meyar orders allow` takes it. */
async function allow(permissionDir: string, block: LiveOrders, at: Date = NOW): Promise<void> {
  const io: TerminalIo = {
    stdin: { isTTY: true },
    stdout: { isTTY: true, write: () => true },
  };
  const host = new URL(block.address).host;
  const result = await allowInTerminal(block, io, {
    now: at,
    dir: permissionDir,
    version: "test",
    lang: "en",
    prompt: async () => host,
  });
  if (!result.ok) throw new Error(`the permission was not written: ${result.reason}`);
}

/** Makes the folders of one run: the list, the permission and the journeys' file. */
function folders(): { listDir: string; permissionDir: string } {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-live-run-"));
  created.push(root);
  return { listDir: path.join(root, "list"), permissionDir: path.join(root, "permission") };
}

/** A run of the journeys through the live door, on the demo store. */
async function liveRun(
  store: RunningDemoStore,
  journeys: readonly string[],
  options: {
    readonly block?: LiveOrders;
    readonly permitted?: boolean;
    readonly listDir?: string;
    readonly permissionDir?: string;
    readonly account?: { user: string; password: string } | null;
    readonly now?: Date;
    /** The day the permission was given, when it is not the run's day. */
    readonly permittedAt?: Date;
    readonly person?: LivePerson;
    readonly maxMinutes?: number;
  } = {},
): Promise<{ report: RunReport; listDir: string; permissionDir: string }> {
  const dirs = folders();
  const listDir = options.listDir ?? dirs.listDir;
  const permissionDir = options.permissionDir ?? dirs.permissionDir;
  const block = options.block ?? live({ address: store.address });
  if (options.permitted !== false)
    await allow(permissionDir, block, options.permittedAt ?? options.now ?? NOW);
  const project = await watchProject(store.address, scratch);
  const pack = withProjectRules(loadPack(path.join(ROOT, "packs", "sa-commerce")), DEMO);
  const door = liveDoor({
    live: block,
    account: options.account === undefined ? ACCOUNT : options.account,
    listDir,
    permissionDir,
    currency: "SAR",
    waitSeconds: 3,
    answerMs: 5_000,
    now: () => options.now ?? NOW,
    ...(options.person === undefined ? {} : { person: options.person }),
  });
  const scenarios = loadScenarios(journeyFile(project.dir, journeys), "web");
  const run = await runChecksWithSignals({
    storeUrl: store.address,
    pack,
    map: loadMap(project.map),
    scenarios,
    profile: profileOf(loadConfig(project.config)),
    choice: resolveChoice(
      { all: false, areas: [], scenarios: scenarios.map((s) => s.id), rules: [] },
      "option",
      {
        pack,
        profile: profileOf(loadConfig(project.config)),
        map: loadMap(project.map),
        scenarios,
        plan: loadTrackingPlan(project.tracking, pack.tracking?.endpoints ?? []),
      },
    ),
    version: "test",
    sandbox: false,
    maxMinutes: options.maxMinutes ?? 4,
    tracking: {
      plan: loadTrackingPlan(project.tracking, pack.tracking?.endpoints ?? []),
      planFile: "meyar.tracking.yaml",
      send: false,
      waitSeconds: 2,
    },
    orders: door,
  });
  return { report: run.report, listDir, permissionDir };
}

describe("an automatic order on the live store", () => {
  it("places a store-credit order within the limits: by Meyar, on the live store, written in the list", async () => {
    const store = await liveStore("none");
    const { report, listDir } = await liveRun(store, [
      buy("live-credit", "store_credit").join("\n"),
    ]);
    expect(report.orders).toMatchObject([
      {
        journey: "live-credit",
        where: "live",
        by: "meyar",
        method: "store_credit",
        state: "placed",
      },
    ]);
    expect(store.state.sandbox.orders).toHaveLength(1);
    const list = readOrders(listDir);
    expect(list.orders).toMatchObject([
      { host: "127.0.0.1", state: "placed", method: "store_credit" },
    ]);
  }, 120_000);
});

describe("two automatic orders in one run", () => {
  it("holds each order to the products of its own journey, not to those of the one before", async () => {
    const store = await liveStore("none");
    const other = "/product/dates-khalas";
    const { report } = await liveRun(
      store,
      [
        buy("live-one", "store_credit").join("\n"),
        buy("live-two", "store_credit", true, other).join("\n"),
      ],
      { block: live({ address: store.address, products: [PRODUCT, other] }) },
    );
    expect(report.orders?.map((order) => [order.journey, order.state, order.message])).toEqual([
      ["live-one", "placed", null],
      ["live-two", "placed", null],
    ]);
    expect(store.state.sandbox.orders).toHaveLength(2);
  }, 120_000);
});

/** The first order of a live run, read from the report: a stop has no order at the store. */
function onlyOrder(report: RunReport) {
  expect(report.orders).toHaveLength(1);
  const [order] = report.orders ?? [];
  if (order === undefined) throw new Error("no order in the report");
  return order;
}

describe("the live door stops before the press", () => {
  it("stops at a store that carries the sandbox mark, with no order at the store", async () => {
    const store = await liveStore("own");
    const { report } = await liveRun(store, [buy("live-marked", "store_credit").join("\n")]);
    expect(onlyOrder(report)).toMatchObject({ state: "not_placed", why: "carries_mark" });
    expect(store.state.sandbox.orders).toHaveLength(0);
  }, 120_000);

  it("refuses a journey with no sign-in: nobody knows whose account would pay", async () => {
    const store = await liveStore("none");
    const { report } = await liveRun(store, [
      buy("live-no-sign-in", "store_credit", false).join("\n"),
    ]);
    expect(onlyOrder(report)).toMatchObject({ state: "not_placed", why: "no_sign_in" });
    expect(store.state.sandbox.orders).toHaveLength(0);
  }, 120_000);

  it("refuses a method that is not automatic on the live store", async () => {
    const store = await liveStore("none");
    const { report } = await liveRun(store, [buy("live-cod", "cash_on_delivery").join("\n")]);
    expect(onlyOrder(report)).toMatchObject({ state: "not_placed", why: "method_not_allowed" });
    expect(store.state.sandbox.orders).toHaveLength(0);
  }, 120_000);

  it("refuses expect: declined on the live store", async () => {
    const store = await liveStore("none");
    const journey = buy("live-declined", "store_credit").map((line) =>
      line.replace(
        "place_order: store_credit",
        "place_order: { method: store_credit, expect: declined }",
      ),
    );
    const { report } = await liveRun(store, [journey.join("\n")]);
    expect(onlyOrder(report)).toMatchObject({ state: "not_placed", why: "declined_on_live" });
    expect(store.state.sandbox.orders).toHaveLength(0);
  }, 120_000);

  it("refuses an order above per_order, with no press", async () => {
    const store = await liveStore("none");
    const block = live({
      address: store.address,
      limits: { per_order: 1, per_day: 1000, orders_per_day: 3 },
    });
    const { report } = await liveRun(store, [buy("live-big", "store_credit").join("\n")], {
      block,
    });
    expect(onlyOrder(report)).toMatchObject({ state: "not_placed", why: "limit_refused" });
    expect(store.state.sandbox.orders).toHaveLength(0);
  }, 120_000);

  it("refuses without a permission: nothing is placed", async () => {
    const store = await liveStore("none");
    const { report } = await liveRun(
      store,
      [buy("live-no-permission", "store_credit").join("\n")],
      {
        permitted: false,
      },
    );
    expect(onlyOrder(report)).toMatchObject({ state: "not_placed", why: "limit_refused" });
    expect(store.state.sandbox.orders).toHaveLength(0);
  }, 120_000);

  it("refuses an order that the day's limit cannot hold, and writes nothing", async () => {
    const store = await liveStore("none");
    const block = live({
      address: store.address,
      limits: { per_order: 500, per_day: 1, orders_per_day: 3 },
    });
    const { report, listDir } = await liveRun(store, [buy("live-day", "store_credit").join("\n")], {
      block,
    });
    expect(onlyOrder(report)).toMatchObject({ state: "not_placed", why: "not_written" });
    expect(store.state.sandbox.orders).toHaveLength(0);
    expect(readOrders(listDir).orders).toHaveLength(0);
  }, 120_000);
});

describe("the live door's traps: no press when the page is not what was read", () => {
  it.each([
    ["total-jumps", "changed_at_the_press"],
    ["total-hidden", "page_not_as_read"],
    ["total-twice", "page_not_as_read"],
    ["another-method", "changed_at_the_press"],
    ["another-product", "page_not_as_read"],
    ["another-account", "page_not_as_read"],
  ])(
    "%s: no order is placed, and the reason is the trap's own",
    async (trap, why) => {
      const store = await startDemoStore({
        variants: ["lists", "sandbox"],
        traps: [trap],
        sandbox: { mark: "none", account: { email: ACCOUNT.user, password: ACCOUNT.password } },
      });
      closers.push(() => store.close());
      const { report } = await liveRun(store, [buy("live-trap", "store_credit").join("\n")]);
      expect(onlyOrder(report)).toMatchObject({ state: "not_placed", why });
      expect(store.state.sandbox.presses).toBe(0);
      expect(store.state.sandbox.orders).toHaveLength(0);
    },
    120_000,
  );
});

describe("the live door after an order whose answer is not known", () => {
  it("places the order once and does not walk the next automatic journey of the run", async () => {
    const store = await startDemoStore({
      variants: ["lists", "sandbox"],
      traps: ["order-no-answer"],
      sandbox: { mark: "none", account: { email: ACCOUNT.user, password: ACCOUNT.password } },
    });
    closers.push(() => store.close());
    const { report } = await liveRun(store, [
      buy("live-first", "store_credit").join("\n"),
      buy("live-second", "store_credit").join("\n"),
    ]);
    const [first, second] = report.orders ?? [];
    expect(first).toMatchObject({ journey: "live-first", state: "unknown" });
    expect(second).toMatchObject({
      journey: "live-second",
      state: "not_placed",
      why: "open_order",
    });
    expect(store.state.sandbox.orders).toHaveLength(1);
  }, 120_000);
});

describe("the live door's limits on the page and the permission", () => {
  it("refuses a permission that lapsed: given more than 30 days before the run", async () => {
    const store = await liveStore("none");
    const old = new Date(NOW.getTime() - 31 * 24 * 60 * 60 * 1000);
    const { report } = await liveRun(store, [buy("live-lapsed", "store_credit").join("\n")], {
      permittedAt: old,
    });
    expect(onlyOrder(report)).toMatchObject({ state: "not_placed", why: "limit_refused" });
    expect(store.state.sandbox.orders).toHaveLength(0);
  }, 120_000);
});

/** A stand-in for the person: the window closes shortly after it is handed over, and the person's word is the given one. */
function standIn(word: "yes" | "no" | "not_answered"): LivePerson {
  const controller = new AbortController();
  return {
    minutes: 2,
    headed: false,
    signal: () => controller.signal,
    onTurn: () => {
      setTimeout(() => controller.abort(), 300);
    },
    ask: async () => word,
  };
}

describe("a live handover: the person places the order in the window", () => {
  const block = (address: string) =>
    live({ address, handover: ["cash_on_delivery"], automatic: ["store_credit"] });

  it("records a yes as placed by the person, with no total and no number, and no score", async () => {
    const store = await liveStore("none");
    const { report, listDir } = await liveRun(
      store,
      [buy("live-handed", "cash_on_delivery").join("\n")],
      {
        block: block(store.address),
        person: standIn("yes"),
      },
    );
    expect(report.orders).toMatchObject([
      {
        journey: "live-handed",
        where: "live",
        by: "person",
        state: "placed",
        total: null,
        orderNumber: null,
      },
    ]);
    expect(report.score).toBeNull();
    // Meyar presses nothing and writes nothing for a person's order.
    expect(store.state.sandbox.orders).toHaveLength(0);
    expect(readOrders(listDir).orders).toHaveLength(0);
  }, 120_000);

  it("records a no as not placed, and an answer that is not yes or no as unknown", async () => {
    const store = await liveStore("none");
    const no = await liveRun(store, [buy("live-no", "cash_on_delivery").join("\n")], {
      block: block(store.address),
      person: standIn("no"),
    });
    expect(no.report.orders).toMatchObject([
      { by: "person", state: "not_placed", why: "person_said_no" },
    ]);
    const unknown = await liveRun(store, [buy("live-unknown", "cash_on_delivery").join("\n")], {
      block: block(store.address),
      person: standIn("not_answered"),
    });
    expect(unknown.report.orders).toMatchObject([{ by: "person", state: "unknown" }]);
    expect(store.state.sandbox.orders).toHaveLength(0);
  }, 120_000);

  it("refuses a handover method when the run has no person, before any order", async () => {
    const store = await liveStore("none");
    const { report } = await liveRun(
      store,
      [buy("live-no-person", "cash_on_delivery").join("\n")],
      {
        block: block(store.address),
      },
    );
    expect(onlyOrder(report)).toMatchObject({ state: "not_placed", why: "no_person" });
    expect(store.state.sandbox.orders).toHaveLength(0);
  }, 120_000);

  it("hands over a journey with no sign-in: the person signs in and pays with their own account", async () => {
    const store = await liveStore("none");
    const { report } = await liveRun(
      store,
      [buy("live-guest", "cash_on_delivery", false).join("\n")],
      { block: block(store.address), account: null, person: standIn("yes") },
    );
    expect(onlyOrder(report)).toMatchObject({ by: "person", state: "placed" });
    expect(store.state.sandbox.typed.password).toBe(0);
  }, 120_000);

  it("hands over at the checkout when the store asks for an address first", async () => {
    const store = await startDemoStore({
      variants: ["lists", "sandbox", "no-saved-address"],
      traps: [],
      sandbox: { mark: "none", account: { email: ACCOUNT.user, password: ACCOUNT.password } },
    });
    closers.push(() => store.close());
    const person = standIn("yes");
    const turns: string[] = [];
    const { report } = await liveRun(store, [buy("live-address", "cash_on_delivery").join("\n")], {
      block: block(store.address),
      person: {
        ...person,
        onTurn: (facts) => {
          turns.push(facts.where);
          person.onTurn?.(facts);
        },
      },
    });
    expect(turns).toEqual(["checkout"]);
    expect(onlyOrder(report)).toMatchObject({ by: "person", state: "placed" });
  }, 120_000);

  it("stops without a handover when less than a minute is left, and asks nobody", async () => {
    const store = await liveStore("none");
    let asked = 0;
    const { report } = await liveRun(store, [buy("live-late", "cash_on_delivery").join("\n")], {
      block: block(store.address),
      maxMinutes: 1,
      person: {
        ...standIn("yes"),
        ask: async () => {
          asked += 1;
          return "yes";
        },
      },
    });
    expect(onlyOrder(report)).toMatchObject({ state: "not_placed", why: "time_cap" });
    expect(asked).toBe(0);
  }, 120_000);

  it("keeps the report when the window is closed while Meyar still walks, and asks nobody", async () => {
    const store = await liveStore("none");
    const { report } = await liveRun(store, [buy("live-closed", "cash_on_delivery").join("\n")], {
      block: block(store.address),
      person: {
        ...standIn("yes"),
        // The signal is asked for just before the handover: a window that cannot be handed over any more.
        signal: () => {
          throw new Error("the window is gone");
        },
      },
    });
    expect(onlyOrder(report)).toMatchObject({ state: "not_placed", why: "window_closed" });
    expect(store.state.sandbox.orders).toHaveLength(0);
  }, 120_000);
});
