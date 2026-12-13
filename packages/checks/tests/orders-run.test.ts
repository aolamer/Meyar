import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, afterEach, describe, expect, it } from "vitest";
import {
  DECLINED_CARD,
  SAVED_ADDRESS,
  TEST_CARDS,
} from "../../../fixtures/demo-store/src/sandbox.js";
import { type RunningDemoStore, startDemoStore } from "../../../fixtures/demo-store/src/server.js";
import { watchProject } from "../../../tests/e2e/watch-helpers.js";
import { loadConfig, profileOf } from "../src/config/load.js";
import { loadMap } from "../src/map/load.js";
import { readOrders } from "../src/orders/list.js";
import { sandboxDoor } from "../src/orders/run.js";
import { loadPack } from "../src/pack/load.js";
import { withProjectRules } from "../src/pack/overlay.js";
import type { GatewayFile } from "../src/pack/schema.js";
import { GatewaysFileSchema } from "../src/pack/schema.js";
import type { SignalsFile } from "../src/report/signals-file.js";
import { resolveChoice } from "../src/run/choice.js";
import { runChecksWithSignals } from "../src/run/run.js";
import {
  type JourneyStep,
  loadScenarios,
  orderParts,
  type Scenario,
  type Step,
} from "../src/run/scenario.js";
import type { RunReport } from "../src/run/types.js";
import { RunError } from "../src/scan/errors.js";
import { loadTrackingPlan } from "../src/signals/plan.js";

// Spec 010 (FR-074 to FR-085, O-S1, O-S2, O-S8, O-S10, O-S11): an order test is a run with a door. These walk the demo store's
// sandbox through runChecksWithSignals, with the examples' plan and a purchase event, and count what reached the store.

const ROOT = path.resolve(import.meta.dirname, "../../..");
const DEMO = path.join(ROOT, "fixtures", "demo-store");
const DOCS = "https://docs.example.com/test-cards";
const READ = "2026-12-13";
const ACCOUNT = { user: "tester@example.test", password: "invented-for-this-store" };
const created: string[] = [];
/** The folders of the examples' project, which the watch helper makes and its caller removes. */
const scratch: string[] = [];
const closers: (() => Promise<void>)[] = [];

/** Every value that must be in no report, no order list and no signals file (O-S10). */
const PLANTED = [
  ACCOUNT.password,
  ACCOUNT.user,
  TEST_CARDS.succeeds,
  DECLINED_CARD,
  SAVED_ADDRESS.street,
  SAVED_ADDRESS.buildingNumber,
];

afterEach(async () => {
  for (const close of closers.splice(0)) await close();
});

afterAll(() => {
  for (const dir of [...created, ...scratch].splice(0))
    fs.rmSync(dir, { recursive: true, force: true });
});

// ---- the split of a journey ---------------------------------------------------------------------------------------------

function regular(verb: Step["verb"], target: string | null = null): Step {
  return { verb, target, page: null, variant: null };
}

function signIn(): JourneyStep {
  return { verb: "sign_in", target: "test_account", page: null, variant: null };
}

function place(method: string, expect?: "declined"): JourneyStep {
  return {
    verb: "place_order",
    target: method,
    page: null,
    variant: null,
    ...(expect === undefined ? {} : { expect }),
  };
}

function journey(steps: readonly JourneyStep[], id = "buy"): Scenario {
  return { id, title: "Buy", from: null, steps, approval: null, platform: "web" };
}

describe("orderParts: the split of an order journey", () => {
  it("splits at the sign-in, with the journey's own offset for the steps after it", () => {
    const parts = orderParts(
      journey([
        regular("open", "/"),
        regular("add_to_cart"),
        regular("checkout"),
        signIn(),
        regular("open", "/account"),
        regular("checkout"),
        place("card"),
      ]),
    );
    if (typeof parts === "string") throw new Error(parts);
    expect(parts.before.steps.map((step) => step.verb)).toEqual([
      "open",
      "add_to_cart",
      "checkout",
    ]);
    expect(parts.signIn).toBe(3);
    expect(parts.afterOffset).toBe(4);
    expect(parts.after.steps.map((step) => step.verb)).toEqual(["open", "checkout"]);
    expect(parts.place).toEqual({ index: 6, method: "card" });
  });

  it("holds everything before the order and nothing after it when there is no sign-in", () => {
    const parts = orderParts(
      journey([regular("open", "/"), regular("checkout"), place("cash_on_delivery")]),
    );
    if (typeof parts === "string") throw new Error(parts);
    expect(parts.signIn).toBeNull();
    expect(parts.before.steps.map((step) => step.verb)).toEqual(["open", "checkout"]);
    expect(parts.after.steps).toEqual([]);
    expect(parts.place).toEqual({ index: 2, method: "cash_on_delivery" });
  });

  it("keeps the expectation of a declined card", () => {
    const parts = orderParts(
      journey([regular("open", "/"), regular("checkout"), place("card", "declined")]),
    );
    if (typeof parts === "string") throw new Error(parts);
    expect(parts.place).toEqual({ index: 2, method: "card", expect: "declined" });
  });

  it("refuses a journey with two orders, one in the middle, or none", () => {
    const twice = orderParts(
      journey([regular("open", "/"), regular("checkout"), place("card"), place("card")]),
    );
    expect(twice).toMatch(/exactly one order/u);
    const none = orderParts(journey([regular("open", "/"), regular("checkout")]));
    expect(none).toMatch(/exactly one order/u);
    const middle = orderParts(journey([regular("open", "/"), place("card"), regular("checkout")]));
    expect(middle).toMatch(/last step/u);
  });

  it("refuses two sign-ins, and a journey whose first step is an order or a sign-in", () => {
    const twoSigns = orderParts(
      journey([regular("open", "/"), signIn(), regular("checkout"), signIn(), place("card")]),
    );
    expect(twoSigns).toMatch(/signs in once/u);
    const signFirst = orderParts(journey([signIn(), regular("checkout"), place("card")]));
    expect(signFirst).toMatch(/first step/u);
    const orderFirst = orderParts(journey([place("card")]));
    expect(orderFirst).toMatch(/first step/u);
  });
});

describe("the door's refusals before any browser starts", () => {
  const config = loadConfig(path.join(DEMO, "meyar.config.yaml"));
  const listDir = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-orders-run-"));
  created.push(listDir);
  const door = sandboxDoor({
    sandbox: { address: "http://127.0.0.1:9", methods: ["card"] },
    liveAddress: null,
    gateways: [],
    account: null,
    currency: "SAR",
    listDir,
    waitSeconds: 0,
  });

  it("refuses an evidence folder: an order test takes no pictures", async () => {
    const run = runChecksWithSignals({
      storeUrl: "http://127.0.0.1:9",
      pack: loadPack(path.join(ROOT, "packs", "sa-commerce")),
      map: loadMap(path.join(DEMO, "meyar.map.json")),
      scenarios: [],
      profile: profileOf(config),
      version: "test",
      orders: door,
      evidenceDir: path.join(os.tmpdir(), "meyar-orders-evidence"),
    });
    await expect(run).rejects.toBeInstanceOf(RunError);
    await expect(run).rejects.toMatchObject({ code: "invalid_options" });
  });
});

// ---- the walk on the demo store's sandbox -------------------------------------------------------------------------------

/** A card the gateway publishes: the demo store's two invented cards, with check digits that pass. */
const SUCCEEDING_CARD = {
  number: TEST_CARDS.succeeds,
  result: "succeeds",
  three_d_secure: "no",
  brand: "visa",
  published: true,
  source: DOCS,
  read: READ,
};
const DECLINING_CARD = { ...SUCCEEDING_CARD, number: DECLINED_CARD, result: "declined" };
const GATEWAYS: GatewayFile[] = GatewaysFileSchema.parse({
  version: 1,
  gateways: [
    {
      id: "demo",
      name: "demo",
      handover_only: false,
      evidence: {
        hosts: ["127.0.0.1"],
        test_key: { prefix: "pk_test_", length: 31 },
        live_key: { prefix: "pk_live_", least_length: 9 },
        frame: null,
        source: DOCS,
        read: READ,
      },
      sources: [{ url: DOCS, read: READ }],
      cards: [SUCCEEDING_CARD, DECLINING_CARD],
      codes: [],
    },
  ],
}).gateways;

/** A sandbox on the demo store, with its own mark (or none, or another host's) and the test account. */
async function sandboxStore(
  options: { mark?: "own" | "none" | "other"; variants?: string[]; traps?: string[] } = {},
): Promise<RunningDemoStore> {
  const store = await startDemoStore({
    variants: ["lists", "sandbox", ...(options.variants ?? [])],
    traps: options.traps ?? [],
    sandbox: {
      mark: options.mark ?? "own",
      account: { email: ACCOUNT.user, password: ACCOUNT.password },
    },
  });
  closers.push(() => store.close());
  return store;
}

/** The journeys of this file, as the scenario file gives them: a search journey, a product journey, and a declined card. */
function journeysFile(dir: string, journeys: readonly string[]): string {
  const file = path.join(dir, "journeys.yaml");
  fs.writeFileSync(file, ["version: 1", "scenarios:", ...journeys, ""].join("\n"));
  return file;
}

const SEARCH_BUY = [
  "  - id: clicked-from-search",
  "    title: Search, open the first product, add it, and order with sign-in",
  "    steps:",
  "      - open: /search",
  "        page: search",
  "      - search: قهوه",
  "        page: results",
  "      - open_item: { list: catalogue.items, place: 1 }",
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
];

const PRODUCT_BUY = [
  "  - id: product-to-order",
  "    title: Open a product, add it, and order with sign-in",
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
];

/** A contact is typed before the sign-in: on a store with no mark, the first page stops the walk before it (FR-075). */
const CONTACT_FIRST = [
  "  - id: contact-before-sign-in",
  "    title: Fill the contact on the checkout form, then sign in and order",
  "    steps:",
  "      - open: /product/dates-sukkari",
  "        page: product",
  "      - add_to_cart: true",
  "        page: cart",
  "      - open: /checkout",
  "        page: checkout",
  "      - fill_contact: address",
  "        page: checkout",
  "      - open: /sandbox/sign-in",
  "        page: sign_in",
  "      - sign_in: test_account",
  "      - open: /cart",
  "        page: cart",
  "      - checkout",
  "      - place_order: cash_on_delivery",
];

const CARD_DECLINED = [
  "  - id: clicked-from-search-card",
  "    title: Search, add a product, and pay by a card the gateway refuses",
  "    steps:",
  "      - open: /search",
  "        page: search",
  "      - search: قهوه",
  "        page: results",
  "      - open_item: { list: catalogue.items, place: 1 }",
  "        page: product",
  "      - add_to_cart: true",
  "        page: cart",
  "      - open: /sandbox/sign-in",
  "        page: sign_in",
  "      - sign_in: test_account",
  "      - open: /cart",
  "        page: cart",
  "      - checkout",
  "      - place_order: { method: card, expect: declined }",
];

interface Project {
  readonly map: string;
  readonly tracking: string;
  readonly config: string;
  readonly dir: string;
}

/** The examples' project with a purchase event, as the watch tests build it. */
async function projectFor(store: RunningDemoStore): Promise<Project> {
  return watchProject(store.address, scratch);
}

/** A run of the journeys through the door, on the demo store's sandbox. */
async function orderRun(
  store: RunningDemoStore,
  project: Project,
  journeys: readonly string[],
  options: {
    readonly methods?: readonly string[];
    readonly gateways?: GatewayFile[];
    readonly send?: boolean;
    readonly listDir?: string;
    /** The journeys named with `--scenario`: the run then judges what they touch. */
    readonly choose?: readonly string[];
  } = {},
): Promise<{ report: RunReport; signals: SignalsFile | null; listDir: string }> {
  const listDir = options.listDir ?? fs.mkdtempSync(path.join(os.tmpdir(), "meyar-orders-list-"));
  created.push(listDir);
  // The demo project's own rules add its sink and first-party endpoints to the pack's (as run-tracking.test.ts does).
  const pack = withProjectRules(loadPack(path.join(ROOT, "packs", "sa-commerce")), DEMO);
  const door = sandboxDoor({
    sandbox: { address: store.address, methods: options.methods ?? ["cash_on_delivery"] },
    liveAddress: null,
    gateways: options.gateways ?? GATEWAYS,
    account: ACCOUNT,
    currency: "SAR",
    listDir,
    // The order's event may arrive after the answer: the door waits this long for it.
    waitSeconds: 3,
    answerMs: 5_000,
  });
  const scenarioFile = journeysFile(project.dir, journeys);
  const map = loadMap(project.map);
  const scenarios = loadScenarios(scenarioFile, "web");
  const profile = profileOf(loadConfig(project.config));
  const plan = loadTrackingPlan(project.tracking, pack.tracking?.endpoints ?? []);
  const run = await runChecksWithSignals({
    storeUrl: store.address,
    pack,
    map,
    scenarios,
    profile,
    ...(options.choose === undefined
      ? {}
      : {
          choice: resolveChoice(
            { all: false, areas: [], scenarios: options.choose, rules: [] },
            "option",
            { pack, profile, map, scenarios, plan },
          ),
        }),
    version: "test",
    sandbox: false,
    maxMinutes: 4,
    tracking: {
      plan,
      planFile: "meyar.tracking.yaml",
      // Asked to send: an order test sends nothing, whatever the profile says (FR-085).
      send: options.send ?? true,
      waitSeconds: 2,
    },
    orders: door,
  });
  return { report: run.report, signals: run.signals, listDir };
}

function resultOf(report: RunReport, ruleId: string) {
  return report.results.find((result) => result.ruleId === ruleId);
}

describe("an order test on the demo store's sandbox", () => {
  it("orders cash on delivery from a search with a sign-in: placed, the chain and purchase pass, the checkout is judged", async () => {
    const store = await sandboxStore();
    const project = await projectFor(store);
    const { report, listDir } = await orderRun(store, project, SEARCH_BUY);

    // One order, placed by Meyar in the sandbox, and the store received it once.
    expect(report.orders).toMatchObject([
      { journey: "clicked-from-search", where: "sandbox", by: "meyar", state: "placed" },
    ]);
    // The store names cash on delivery `cod` in its own orders.
    expect(store.state.sandbox.orders.map((order) => order.paymentMethod)).toEqual(["cod"]);
    expect(store.state.orders).toHaveLength(1);
    expect(store.state.sandbox.presses).toBe(1);
    expect(store.state.sandbox.typed.password).toBe(1);

    // The journey's own step indexes: the sign-in is step 5, the cart reopened 6, the checkout 7, the order 8.
    const byIndex = new Map(report.steps.map((step) => [step.index, step]));
    expect(byIndex.get(5)).toMatchObject({ verb: "sign_in", outcome: "done" });
    expect(byIndex.get(7)).toMatchObject({ verb: "checkout", outcome: "done" });
    expect(byIndex.get(8)).toMatchObject({ verb: "place_order", outcome: "done" });

    // The events and the chain are judged through the door: the purchase arrived, once, and the chain holds.
    expect(resultOf(report, "tracking.ga4-purchase")?.status).toBe("pass");
    expect(resultOf(report, "tracking.bought-from-search.purchase")?.status).toBe("pass");
    // The checkout's rules are judged on the page they read.
    expect(resultOf(report, "checkout.vat")?.status).not.toBe("could_not_test");

    // Tracking was asked to send, and nothing reached the store's sink (O-S11).
    expect(store.trackingSink.requests()).toEqual([]);
    expect(readOrders(listDir).orders).toHaveLength(1);
  }, 120_000);

  it("a declined card: declined, and no purchase is sent, so the purchase passes; with a store that sends it anyway, it fails", async () => {
    const store = await sandboxStore();
    const project = await projectFor(store);
    const { report } = await orderRun(store, project, CARD_DECLINED, { methods: ["card"] });
    expect(report.orders).toMatchObject([
      { journey: "clicked-from-search-card", state: "declined" },
    ]);
    expect(store.state.orders).toEqual([]);
    expect(resultOf(report, "tracking.ga4-purchase")?.status).toBe("pass");
    expect(store.trackingSink.requests()).toEqual([]);
  }, 120_000);

  it("a declined card on a store that sends the purchase anyway: the purchase fails", async () => {
    const store = await sandboxStore({ variants: ["declined-sends-purchase"] });
    const project = await projectFor(store);
    const { report } = await orderRun(store, project, CARD_DECLINED, { methods: ["card"] });
    expect(report.orders).toMatchObject([{ state: "declined" }]);
    expect(resultOf(report, "tracking.ga4-purchase")?.status).toBe("fail");
  }, 120_000);

  it("a sandbox with no mark: stopped on its first page, before the password is typed or the sign-in page is reached", async () => {
    const store = await sandboxStore({ mark: "none" });
    const project = await projectFor(store);
    const { report } = await orderRun(store, project, SEARCH_BUY);
    expect(report.orders).toMatchObject([{ state: "not_placed", why: "sandbox_not_proven" }]);
    expect(store.state.sandbox.typed.password).toBe(0);
    expect(store.state.orders).toEqual([]);
    expect(Object.keys(store.state.requestCounts)).not.toContain("GET /sandbox/sign-in");
  }, 120_000);

  it("a contact typed before the sign-in on a store with no mark: nothing is typed, and no later page is asked for", async () => {
    const store = await sandboxStore({ mark: "none" });
    const project = await projectFor(store);
    const { report } = await orderRun(store, project, CONTACT_FIRST);
    expect(report.orders).toMatchObject([{ state: "not_placed", why: "sandbox_not_proven" }]);
    expect(store.state.sandbox.typed).toEqual({ card: 0, password: 0, code: 0 });
    expect(store.state.fields).toEqual([]);
    const asked = Object.keys(store.state.requestCounts);
    expect(asked).not.toContain("GET /sandbox/sign-in");
    expect(asked.some((key) => key.includes("/checkout") || key.includes("/payment"))).toBe(false);
    expect(store.state.orders).toEqual([]);
  }, 120_000);

  it("a blocked step: no order, and the later steps are skipped", async () => {
    const store = await sandboxStore();
    const project = await projectFor(store);
    // A search with no product in it: the first product the journey opens is not there, so the step fails.
    const blocked = SEARCH_BUY.map((line) => line.replace("search: قهوه", "search: zzqqxxnothing"));
    const { report } = await orderRun(store, project, blocked);
    expect(report.orders).toMatchObject([{ state: "not_placed", why: "walk_stopped" }]);
    expect(store.state.orders).toEqual([]);
    const later = report.steps.filter((step) => step.index > 2);
    expect(later.length).toBeGreaterThan(0);
    expect(later.every((step) => step.outcome === "skipped")).toBe(true);
  }, 120_000);

  it("two journeys in one run: two orders, the list holds both with their states, and each event has one result", async () => {
    const store = await sandboxStore();
    const project = await projectFor(store);
    const { report, listDir } = await orderRun(store, project, [...SEARCH_BUY, ...PRODUCT_BUY]);
    expect(report.orders?.map((order) => [order.journey, order.state])).toEqual([
      ["clicked-from-search", "placed"],
      ["product-to-order", "placed"],
    ]);
    expect(store.state.sandbox.orders).toHaveLength(2);
    const ids = report.results.map((result) => result.ruleId);
    expect(new Set(ids).size).toBe(ids.length);
    expect(
      readOrders(listDir).orders.map((order) => (order.damaged ? "damaged" : order.state)),
    ).toEqual(["placed", "placed"]);
  }, 180_000);

  it("with the journey named, its order's event and its chain are in the report, and another journey's are not", async () => {
    const store = await sandboxStore();
    const project = await projectFor(store);
    const { report } = await orderRun(store, project, [...SEARCH_BUY, ...PRODUCT_BUY], {
      choose: ["clicked-from-search"],
    });
    expect(report.orders?.map((order) => order.journey)).toEqual(["clicked-from-search"]);
    expect(resultOf(report, "tracking.ga4-purchase")?.status).toBe("pass");
    expect(resultOf(report, "tracking.bought-from-search.purchase")?.status).toBe("pass");
    expect(report.notChosen ?? []).not.toContain("tracking.ga4-purchase");
  }, 120_000);

  it("no planted value is in the report, the order list or the signals file", async () => {
    const store = await sandboxStore();
    const project = await projectFor(store);
    const { report, signals, listDir } = await orderRun(store, project, SEARCH_BUY);
    const texts = [
      JSON.stringify(report),
      JSON.stringify(signals),
      ...fs.readdirSync(listDir).map((name) => fs.readFileSync(path.join(listDir, name), "utf8")),
    ];
    for (const text of texts) {
      for (const value of PLANTED) expect(text).not.toContain(value);
    }
  }, 120_000);
});

describe("the fields of two journeys that differ only in the payment method (FR-085)", () => {
  const CARD_BUY = PRODUCT_BUY.map((line) =>
    line.replace("product-to-order", "product-to-order-card"),
  ).map((line) => line.replace("place_order: cash_on_delivery", "place_order: card"));

  it("cash on delivery and a card that succeeds: both placed, and each order's event names are read from the store's events", async () => {
    const store = await sandboxStore({ variants: [] });
    const project = await projectFor(store);
    const { report, signals } = await orderRun(store, project, [...PRODUCT_BUY, ...CARD_BUY], {
      methods: ["cash_on_delivery", "card"],
    });
    expect(report.orders?.map((order) => [order.journey, order.method, order.state])).toEqual([
      ["product-to-order", "cash_on_delivery", "placed"],
      ["product-to-order-card", "card", "placed"],
    ]);
    // Names only: every listed name is a parameter name the store sent at the order step, sorted; never a value.
    for (const order of report.orders ?? []) {
      expect(order.fields).toBeDefined();
      for (const field of order.fields ?? []) {
        expect([...field.names]).toEqual([...field.names].sort());
        for (const name of field.names) expect(PLANTED).not.toContain(name);
      }
    }
    // The demo store sends the same names with both methods, so no difference is reported (only where they differ).
    expect(report.orderFields).toBeUndefined();
    expect(report.orders?.[0]?.fields?.map((field) => field.event)).toContain("ga4 purchase");
    expect(JSON.stringify(signals)).not.toContain(TEST_CARDS.succeeds);
  }, 180_000);
});
