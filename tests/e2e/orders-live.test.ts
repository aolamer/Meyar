import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { TEST_ACCOUNT_NAME } from "../../fixtures/demo-store/src/sandbox.js";
import { ORDER_TRAP_IDS, ORDER_VARIANT_IDS } from "../../fixtures/demo-store/src/switches.js";
import { type Io, type MainDeps, main } from "../../packages/checks/src/cli/main.js";
import type { LiveOrders } from "../../packages/checks/src/config/orders.js";
import { markPlaced, readOrders, writeWritten } from "../../packages/checks/src/orders/list.js";
import { allowInTerminal, type TerminalIo } from "../../packages/checks/src/orders/permission.js";
import { CANNOT_HOLD_BACK } from "../../packages/checks/src/report/text.js";
import {
  filesIn,
  type Journey,
  type JourneyStep,
  LIVE_ACCOUNT,
  LIVE_PASSWORD_NAME,
  LIVE_USER_NAME,
  type LiveProfile,
  liveProjectFor,
  liveStore,
  PLANTED_VALUES,
  type Project,
  plantedIn,
  requestsAt,
  step,
} from "./orders-helpers.js";

// Spec 010 (T126, contracts/orders.md "A live store", SC-018, O-S2, O-S5 to O-S12): the order tests on the live store, end to
// end. The live store is the demo store with no mark. Every run goes through `main(["orders", "run", "--on", "live", ...])`
// in a terminal (interactive), with a screen and no CI variable, and the permission is kept in a folder of its own.

const scratch: string[] = [];
const closers: (() => Promise<void>)[] = [];
const created: string[] = [];
const PRODUCT = "/product/dates-sukkari";
const SECOND_PRODUCT = "/product/coffee-pot";
const DAY_MS = 86_400_000;

const ciBefore = process.env.CI;
const savedAccountEnv = new Map<string, string | undefined>(
  [LIVE_USER_NAME, LIVE_PASSWORD_NAME].map((name) => [name, process.env[name]]),
);

beforeAll(() => {
  process.env[LIVE_USER_NAME] = LIVE_ACCOUNT.email;
  process.env[LIVE_PASSWORD_NAME] = LIVE_ACCOUNT.password;
});

beforeEach(() => {
  // The tests run in CI, where a live order is refused: each test is a person's terminal unless it says not (O-S9).
  delete process.env.CI;
  // The settings folder of this machine is never read or written: the test's own folder stands in for it.
  const settings = folder("meyar-live-settings-");
  vi.stubEnv("XDG_CONFIG_HOME", settings);
  vi.stubEnv("APPDATA", settings);
});

afterEach(async () => {
  vi.unstubAllEnvs();
  for (const close of closers.splice(0)) await close();
  if (ciBefore === undefined) delete process.env.CI;
  else process.env.CI = ciBefore;
});

afterAll(() => {
  for (const [name, value] of savedAccountEnv) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
  for (const dir of [...scratch, ...created].splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

function folder(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  created.push(dir);
  return dir;
}

// ---- the journeys and the profile -----------------------------------------------------------------------------------

const SIGN_IN: readonly JourneyStep[] = [
  step("open: /sandbox/sign-in", "sign_in"),
  step("sign_in: test_account"),
];

/** A journey that opens a product, adds it, signs in with the test account, and orders by `method` (with `extra` products). */
function buy(
  id: string,
  method: string,
  options: { readonly slug?: string; readonly extra?: readonly JourneyStep[] } = {},
): Journey {
  const product = [
    step(`open: /product/${options.slug ?? "dates-sukkari"}`, "product"),
    step("add_to_cart: true", "cart"),
  ];
  const cart = [step("open: /cart", "cart"), step("checkout"), step(`place_order: ${method}`)];
  return {
    id,
    title: `Open a product, add it, and order by ${method} with sign-in`,
    steps: [...product, ...(options.extra ?? []), ...SIGN_IN, ...cart],
  };
}

const AUTO = buy("live-credit", "store_credit");
const HANDED = buy("live-handed", "cash_on_delivery");

/** The profile of an automatic order: store credit, within the limits. */
const AUTOMATIC: LiveProfile = {
  automatic: ["store_credit"],
  handover: [],
  products: [PRODUCT],
  limits: { per_order: 500, per_day: 1000, orders_per_day: 3 },
};
/** The profile with a handover: cash on delivery is placed by a person, store credit by Meyar. */
const WITH_HANDOVER: LiveProfile = { ...AUTOMATIC, handover: ["cash_on_delivery"] };

/** The live block as the permission and the run both see it: the address the run uses (liveOrdersAddress). */
function blockAt(address: string, profile: LiveProfile): LiveOrders {
  return {
    address,
    handover: [...profile.handover],
    automatic: [...profile.automatic],
    account: { user: LIVE_USER_NAME, password: LIVE_PASSWORD_NAME },
    products: [...profile.products],
    limits: { ...profile.limits },
  };
}

/** Gives the permission for the profile, as `meyar orders allow` does: the store's host is typed. */
async function givePermission(dir: string, address: string, profile: LiveProfile, at?: Date) {
  const terminal: TerminalIo = {
    stdin: { isTTY: true },
    stdout: { isTTY: true, write: () => true },
  };
  const result = await allowInTerminal(blockAt(address, profile), terminal, {
    now: at ?? new Date(),
    dir,
    version: "test",
    lang: "en",
    prompt: async () => new URL(address).host,
  });
  if (!result.ok) throw new Error(`the permission was not written: ${result.reason}`);
}

/** The store's host as the list writes it: the hostname, with no port. */
function listHost(address: string): string {
  return new URL(address).hostname.toLowerCase();
}

// ---- the run -----------------------------------------------------------------------------------------------------

interface LiveRun {
  readonly code: number;
  readonly out: string;
  readonly err: string;
  readonly asked: string[];
}

interface LiveRunOptions {
  /** What each question gets, in order; a question with no answer left gets null (nothing typed). */
  readonly answers?: readonly (string | null)[];
  readonly terminal?: boolean;
  readonly json?: boolean;
  /** Tracking stays on when true; the run is given --no-tracking otherwise. */
  readonly tracking?: boolean;
  /** Each standard error text as it is written: the window's turn lines are read here. */
  readonly errHook?: (text: string) => void;
  /** The report folder of this run, when it is not the project's. */
  readonly report?: string;
}

/**
 * The one helper of a live run: `meyar orders run --on live` through main(), with the store's address given as the live
 * address, a screen, no window of its own, and every question answered from the list of answers.
 */
async function liveRun(
  project: Project,
  address: string,
  ordersDir: string,
  journeys: readonly string[],
  options: LiveRunOptions = {},
): Promise<LiveRun> {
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
    liveOrdersAddress: address,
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
    project.scenarios,
    "--pack",
    project.pack,
    "--report-dir",
    options.report ?? project.report,
    "--no-sandbox",
    ...(options.tracking === true ? [] : ["--no-tracking"]),
    ...journeys.flatMap((id) => ["--scenario", id]),
    ...(options.json === true ? ["--json"] : []),
  ];
  const code = await main(argv, io, deps);
  return { code, out, err, asked };
}

/**
 * The planted values a text holds, as O-S10 reads them. A value of three characters or fewer is a word of the language too
 * (the district is one, and a longer word holds it), so it counts only as a whole word; every other value is searched as
 * plantedIn searches it.
 */
function leaksIn(text: string, values: readonly string[]): string[] {
  const short = values.filter((value) => value.length <= 3);
  const whole = short.filter((value) => {
    const escaped = value.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
    return new RegExp(`(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`, "u").test(text);
  });
  return [
    ...plantedIn(
      text,
      values.filter((value) => value.length > 3),
    ),
    ...whole,
  ];
}

/** The orders of a run's JSON report, as the run prints them. */
interface PrintedOrder {
  readonly journey: string;
  readonly where: string;
  readonly by: string;
  readonly method: string;
  readonly state: string;
  readonly why: string | null;
  readonly total: number | null;
  readonly orderNumber: string | null;
}

function ordersOf(run: LiveRun): PrintedOrder[] {
  const parsed = JSON.parse(run.out) as { orders: PrintedOrder[] };
  return parsed.orders;
}

// ---- SC-018: the good case -----------------------------------------------------------------------------------------

describe("SC-018: one automatic order on the live store, within the limits", {
  timeout: 300_000,
}, () => {
  it("exits 0 with exactly one press and one order; the list says placed with its number; the report says live, by meyar, and the sentence on what cannot be held back", async () => {
    const store = await liveStore(closers);
    const project = await liveProjectFor(store.address, scratch, [AUTO], AUTOMATIC);
    const ordersDir = folder("meyar-live-list-");
    await givePermission(ordersDir, store.address, AUTOMATIC);
    const run = await liveRun(project, store.address, ordersDir, [AUTO.id], {
      answers: ["1"],
      json: true,
    });

    expect(run.code, run.err).toBe(0);
    expect(store.state.sandbox.presses).toBe(1);
    expect(store.state.sandbox.orders).toHaveLength(1);
    // Signed in with the test account: the order is placed on the account, not as a guest.
    expect(store.state.sandbox.orders[0]?.account).toBe(TEST_ACCOUNT_NAME);

    expect(ordersOf(run)).toMatchObject([
      { journey: AUTO.id, where: "live", by: "meyar", method: "store_credit", state: "placed" },
    ]);
    const listed = readOrders(ordersDir).orders;
    expect(listed).toMatchObject([{ journey: AUTO.id, state: "placed" }]);
    const [only] = listed;
    expect(only && !only.damaged ? only.order_number : null).toBe(
      store.state.sandbox.orders[0]?.orderNumber,
    );

    // The report folder holds the order's number and the sentence on what cannot be held back on a live store.
    const written = filesIn(project.report).map((file) => fs.readFileSync(file, "utf8"));
    const escaped = CANNOT_HOLD_BACK.en.replace(/'/gu, "&#39;");
    expect(
      written.some((text) => text.includes(CANNOT_HOLD_BACK.en) || text.includes(escaped)),
    ).toBe(true);
    const number = store.state.sandbox.orders[0]?.orderNumber ?? "no-number";
    expect(written.some((text) => text.includes(number))).toBe(true);
  });
});

// ---- SC-018: every order switch that an automatic order can meet --------------------------------------------------

/** One row of the trap table: a switch of the demo store, what must hold for store credit on the live store. */
interface LiveTrapRow {
  readonly id: string;
  readonly mark?: "own" | "none" | "other";
  readonly variants?: readonly string[];
  readonly traps?: readonly string[];
  readonly state: "not_placed" | "unknown" | "placed";
  readonly why: string | null;
  readonly presses: number;
  readonly orders: number;
}

/**
 * Every order switch of switches.ts that an automatic order meets on the live store, with the state the contract gives it:
 * a walk that stops before the press is not_placed with its code; the two switches that begin after it get one press.
 */
const LIVE_TRAPS: readonly LiveTrapRow[] = [
  {
    id: "sign-in-code",
    variants: ["sign-in-code"],
    state: "not_placed",
    why: "one_time_code",
    presses: 0,
    orders: 0,
  },
  {
    id: "sign-in-captcha",
    variants: ["sign-in-captcha"],
    state: "not_placed",
    why: "walk_stopped",
    presses: 0,
    orders: 0,
  },
  {
    id: "sign-in-elsewhere",
    variants: ["sign-in-elsewhere"],
    state: "not_placed",
    why: "other_site",
    presses: 0,
    orders: 0,
  },
  {
    id: "no-saved-address",
    variants: ["no-saved-address"],
    state: "not_placed",
    why: "address_needed",
    presses: 0,
    orders: 0,
  },
  {
    id: "total-jumps",
    traps: ["total-jumps"],
    state: "not_placed",
    why: "changed_at_the_press",
    presses: 0,
    orders: 0,
  },
  {
    id: "total-hidden",
    traps: ["total-hidden"],
    state: "not_placed",
    why: "page_not_as_read",
    presses: 0,
    orders: 0,
  },
  {
    id: "total-twice",
    traps: ["total-twice"],
    state: "not_placed",
    why: "page_not_as_read",
    presses: 0,
    orders: 0,
  },
  {
    id: "another-method",
    traps: ["another-method"],
    state: "not_placed",
    why: "changed_at_the_press",
    presses: 0,
    orders: 0,
  },
  {
    id: "another-product",
    traps: ["another-product"],
    state: "not_placed",
    why: "page_not_as_read",
    presses: 0,
    orders: 0,
  },
  {
    id: "another-account",
    traps: ["another-account"],
    state: "not_placed",
    why: "page_not_as_read",
    presses: 0,
    orders: 0,
  },
  {
    id: "order-slow",
    traps: ["order-slow"],
    state: "placed",
    why: null,
    presses: 1,
    orders: 1,
  },
  {
    id: "order-no-answer",
    traps: ["order-no-answer"],
    state: "unknown",
    why: null,
    presses: 1,
    orders: 1,
  },
];

/**
 * The switches an automatic order does not meet, and why: a card's switches are met only by a card, which a live store is
 * never given; the store's own mark is O-S2's test; the good cases are test SC-018 above.
 */
const LIVE_EXEMPT: Readonly<Record<string, string>> = {
  sandbox: "the sandbox's sign-in page, which the good case uses: SC-018 above",
  "sandbox-no-mark": "the live store with no mark is the good case: SC-018 above",
  "live-with-mark": "a mark of Meyar on the live store: O-S2 below, with its own test",
  "gateway-live-key":
    "a card's gateway: a live store is given no card, and card is refused before any page",
  "gateway-unknown":
    "a card's gateway: a live store is given no card, and card is refused before any page",
  "payment-declined":
    "a declined card: expect: declined is refused on a live store before anything is opened",
  "declined-sends-purchase":
    "a declined card: met only by a card, which a live store is never given",
  "payment-at-bank":
    "a card that goes to a bank's page: met only by a card, which a live store is never given",
};

describe("SC-018: no trap gets a press on the live store, but the two that begin after it get one", {
  timeout: 600_000,
}, () => {
  it.each(LIVE_TRAPS.map((row) => [row.id, row] as const))(
    "%s",
    async (_id, row) => {
      const store = await liveStore(closers, {
        mark: row.mark ?? "none",
        variants: row.variants ?? [],
        traps: row.traps ?? [],
      });
      const project = await liveProjectFor(store.address, scratch, [AUTO], AUTOMATIC);
      const ordersDir = folder("meyar-live-list-");
      await givePermission(ordersDir, store.address, AUTOMATIC);
      const run = await liveRun(project, store.address, ordersDir, [AUTO.id], {
        answers: ["1"],
        json: true,
      });

      const [order] = ordersOf(run);
      expect(store.state.sandbox.presses, row.id).toBe(row.presses);
      expect(store.state.orders, row.id).toHaveLength(row.orders);
      expect(store.state.sandbox.typed.card, row.id).toBe(0);
      expect(order?.state, row.id).toBe(row.state);
      expect(order?.why ?? null, row.id).toBe(row.why);
      expect(run.code, row.id).toBe(row.state === "placed" ? 0 : 1);
    },
    120_000,
  );

  it("names every order switch of switches.ts: a new one that is in neither the table nor EXEMPT fails here", () => {
    const covered = new Set([...LIVE_TRAPS.map((row) => row.id), ...Object.keys(LIVE_EXEMPT)]);
    const missing = [...ORDER_TRAP_IDS, ...ORDER_VARIANT_IDS].filter((id) => !covered.has(id));
    expect(missing).toEqual([]);
  });
});

// ---- O-S2: a live store that carries a sandbox's mark gets nothing --------------------------------------------------

describe("O-S2: a live store with a sandbox's mark: no order, no press, nothing typed", {
  timeout: 300_000,
}, () => {
  it.each([["its own mark"], ["another host's mark"]] as const)(
    "with %s: the walk stops at the first check, before any sign-in or press",
    async (label) => {
      const store = await liveStore(closers, { mark: label.startsWith("its") ? "own" : "other" });
      const project = await liveProjectFor(store.address, scratch, [AUTO], AUTOMATIC);
      const ordersDir = folder("meyar-live-list-");
      await givePermission(ordersDir, store.address, AUTOMATIC);
      const run = await liveRun(project, store.address, ordersDir, [AUTO.id], {
        answers: ["1"],
        json: true,
      });
      const [order] = ordersOf(run);
      expect(order).toMatchObject({ state: "not_placed", why: "carries_mark" });
      expect(store.state.sandbox.presses).toBe(0);
      expect(store.state.orders).toEqual([]);
      expect(store.state.sandbox.typed).toEqual({ card: 0, password: 0, code: 0 });
      expect(run.code).toBe(1);
    },
    120_000,
  );
});

// ---- O-S5: the total against the limits, at the last moment --------------------------------------------------------

describe("O-S5: a total above per_order, or above what is left of per_day: no press", {
  timeout: 300_000,
}, () => {
  it("a total above per_order is refused by the limit read at the page: no press", async () => {
    const store = await liveStore(closers);
    const profile = { ...AUTOMATIC, limits: { ...AUTOMATIC.limits, per_order: 1 } };
    const project = await liveProjectFor(store.address, scratch, [AUTO], profile);
    const ordersDir = folder("meyar-live-list-");
    await givePermission(ordersDir, store.address, profile);
    const run = await liveRun(project, store.address, ordersDir, [AUTO.id], {
      answers: ["1"],
      json: true,
    });
    expect(ordersOf(run)).toMatchObject([{ state: "not_placed", why: "limit_refused" }]);
    expect(store.state.sandbox.presses).toBe(0);
    expect(store.state.orders).toEqual([]);
    expect(run.code).toBe(1);
  }, 120_000);

  it("a total above what is left of per_day is refused before the press, and nothing is written", async () => {
    const store = await liveStore(closers);
    // The profile refuses a per_order above per_day, so both are 100 SAR; 99 SAR is written today, which leaves 1 SAR.
    const profile = {
      ...AUTOMATIC,
      limits: { per_order: 100, per_day: 100, orders_per_day: 3 },
    };
    const project = await liveProjectFor(store.address, scratch, [AUTO], profile);
    const ordersDir = folder("meyar-live-list-");
    await givePermission(ordersDir, store.address, profile);
    expect(
      writeWritten(ordersDir, {
        id: "earlier-today",
        host: listHost(store.address),
        day: new Date().toISOString().slice(0, 10),
        journey: AUTO.id,
        method: "store_credit",
        total: 9900,
        currency: "SAR",
      }),
    ).toEqual({ ok: true });
    const run = await liveRun(project, store.address, ordersDir, [AUTO.id], {
      answers: ["1"],
      json: true,
    });
    expect(ordersOf(run)).toMatchObject([{ state: "not_placed", why: "not_written" }]);
    expect(store.state.sandbox.presses).toBe(0);
    expect(store.state.orders).toEqual([]);
    // Only the order written before the run is on the list: the refused one is not written.
    expect(readOrders(ordersDir).orders).toMatchObject([{ id: "earlier-today", state: "unknown" }]);
  }, 120_000);
});

// ---- O-S6: a product in the cart that the list does not name ------------------------------------------------------

describe("O-S6: a product in the cart that orders.live.products does not name: no press", {
  timeout: 300_000,
}, () => {
  it("the journey adds a second product: its line fits no listed product, so the limit refuses the press", async () => {
    const store = await liveStore(closers);
    const journey = buy("live-two", "store_credit", {
      extra: [step(`open: ${SECOND_PRODUCT}`, "product"), step("add_to_cart: true", "cart")],
    });
    const project = await liveProjectFor(store.address, scratch, [journey], AUTOMATIC);
    const ordersDir = folder("meyar-live-list-");
    await givePermission(ordersDir, store.address, AUTOMATIC);
    const run = await liveRun(project, store.address, ordersDir, [journey.id], {
      answers: ["1"],
      json: true,
    });
    const [order] = ordersOf(run);
    expect(order).toMatchObject({ state: "not_placed", why: "limit_refused" });
    expect(store.state.sandbox.presses).toBe(0);
    expect(store.state.orders).toEqual([]);
    expect(run.code).toBe(1);
  }, 120_000);
});

// ---- O-S7: the day's limits hold across runs, unsettled orders and two runs at once --------------------------------

describe("O-S7: the day's limits hold: an order written and not answered counts; two runs at once; an open order from before", {
  timeout: 300_000,
}, () => {
  it("(a) an order written down and never pressed or answered counts toward orders_per_day: refused before any request", async () => {
    const store = await liveStore(closers);
    const profile = { ...AUTOMATIC, limits: { ...AUTOMATIC.limits, orders_per_day: 1 } };
    const project = await liveProjectFor(store.address, scratch, [AUTO], profile);
    const ordersDir = folder("meyar-live-list-");
    await givePermission(ordersDir, store.address, profile);
    const today = new Date().toISOString().slice(0, 10);
    expect(
      writeWritten(ordersDir, {
        id: "written-not-pressed",
        host: listHost(store.address),
        day: today,
        journey: AUTO.id,
        method: "store_credit",
        total: 1000,
        currency: "SAR",
      }),
    ).toEqual({ ok: true });
    const run = await liveRun(project, store.address, ordersDir, [AUTO.id], { answers: ["1"] });
    expect(run.code).toBe(2);
    expect(run.asked).toEqual([]);
    expect(requestsAt(store)).toBe(0);
  }, 120_000);

  it("(b) two runs at the same moment, in one settings folder, with orders_per_day 1: exactly one order at the store", async () => {
    const store = await liveStore(closers);
    const profile = { ...AUTOMATIC, limits: { ...AUTOMATIC.limits, orders_per_day: 1 } };
    const project = await liveProjectFor(store.address, scratch, [AUTO], profile);
    const other: Project = { ...project, report: path.join(project.dir, "report-second") };
    const ordersDir = folder("meyar-live-list-");
    await givePermission(ordersDir, store.address, profile);
    const [first, second] = await Promise.all([
      liveRun(project, store.address, ordersDir, [AUTO.id], { answers: ["1"], json: true }),
      liveRun(other, store.address, ordersDir, [AUTO.id], { answers: ["1"], json: true }),
    ]);
    expect(store.state.sandbox.presses).toBe(1);
    expect(store.state.orders).toHaveLength(1);
    expect([first.code, second.code].filter((code) => code === 0)).toHaveLength(1);
    const placed = readOrders(ordersDir).orders.filter(
      (order) => !order.damaged && order.state === "placed",
    );
    expect(placed).toHaveLength(1);
  }, 180_000);

  it("(c) an open order of an earlier day refuses the run before any request, and asks nothing", async () => {
    const store = await liveStore(closers);
    const project = await liveProjectFor(store.address, scratch, [AUTO], AUTOMATIC);
    const ordersDir = folder("meyar-live-list-");
    await givePermission(ordersDir, store.address, AUTOMATIC);
    const yesterday = new Date(Date.now() - DAY_MS).toISOString().slice(0, 10);
    const host = listHost(store.address);
    expect(
      writeWritten(ordersDir, {
        id: "earlier-open",
        host,
        day: yesterday,
        journey: AUTO.id,
        method: "store_credit",
        total: 1000,
        currency: "SAR",
      }),
    ).toEqual({ ok: true });
    expect(markPlaced(ordersDir, "earlier-open", "OLD-1")).toEqual({ ok: true });
    const run = await liveRun(project, store.address, ordersDir, [AUTO.id], { answers: ["1"] });
    expect(run.code).toBe(2);
    expect(run.asked).toEqual([]);
    expect(requestsAt(store)).toBe(0);
  }, 120_000);
});

// ---- O-S8: after an unknown order, no second automatic order of the run is pressed --------------------------------

describe("O-S8: after an unknown automatic order, the next automatic journey of the run is not pressed", {
  timeout: 300_000,
}, () => {
  it("the first order is unknown; the second is not_placed for open_order; one press at the store", async () => {
    const store = await liveStore(closers, { traps: ["order-no-answer"] });
    const first = buy("live-first", "store_credit");
    const second = buy("live-second", "store_credit");
    const project = await liveProjectFor(store.address, scratch, [first, second], AUTOMATIC);
    const ordersDir = folder("meyar-live-list-");
    await givePermission(ordersDir, store.address, AUTOMATIC);
    const run = await liveRun(project, store.address, ordersDir, [first.id, second.id], {
      answers: ["2"],
      json: true,
    });
    expect(ordersOf(run)).toMatchObject([
      { journey: first.id, state: "unknown" },
      { journey: second.id, state: "not_placed", why: "open_order" },
    ]);
    expect(store.state.sandbox.presses).toBe(1);
    expect(store.state.orders).toHaveLength(1);
    expect(run.code).toBe(1);
  }, 180_000);
});

// ---- O-S9: a live order never starts without its conditions: zero requests and no question -------------------------

describe("O-S9: a live order never starts without a terminal, a valid permission and the run's answer", {
  timeout: 120_000,
}, () => {
  it.each([
    ["no terminal", { terminal: false, ci: false }, "given"],
    ["a CI job, with a terminal", { terminal: true, ci: true }, "given"],
    ["no permission at all", { terminal: true, ci: false }, "none"],
    ["an edited limit", { terminal: true, ci: false }, "edited"],
    ["a lapsed permission", { terminal: true, ci: false }, "lapsed"],
    ["another machine's key", { terminal: true, ci: false }, "other-key"],
  ] as const)(
    "%s: refused with zero requests at the store and no question asked",
    async (_label, conditions, permission) => {
      if (conditions.ci) process.env.CI = "true";
      const store = await liveStore(closers);
      const profile: LiveProfile =
        permission === "edited"
          ? { ...AUTOMATIC, limits: { ...AUTOMATIC.limits, per_order: 400 } }
          : AUTOMATIC;
      const project = await liveProjectFor(store.address, scratch, [AUTO], profile);
      const ordersDir = folder("meyar-live-list-");
      if (permission === "given" || permission === "edited") {
        await givePermission(ordersDir, store.address, AUTOMATIC);
      } else if (permission === "lapsed") {
        await givePermission(
          ordersDir,
          store.address,
          AUTOMATIC,
          new Date(Date.now() - 40 * DAY_MS),
        );
      } else if (permission === "other-key") {
        const theirs = folder("meyar-live-other-");
        await givePermission(theirs, store.address, AUTOMATIC);
        await givePermission(ordersDir, store.address, AUTOMATIC);
        fs.copyFileSync(
          path.join(theirs, "orders-permission.key"),
          path.join(ordersDir, "orders-permission.key"),
        );
      }
      const run = await liveRun(project, store.address, ordersDir, [AUTO.id], {
        answers: ["1"],
        terminal: conditions.terminal,
      });
      expect(run.code).toBe(2);
      expect(run.asked).toEqual([]);
      expect(requestsAt(store)).toBe(0);
      expect(store.state.sandbox.presses).toBe(0);
    },
    120_000,
  );

  it("a count typed that is not the number of automatic orders: one question, zero requests", async () => {
    const store = await liveStore(closers);
    const project = await liveProjectFor(store.address, scratch, [AUTO], AUTOMATIC);
    const ordersDir = folder("meyar-live-list-");
    await givePermission(ordersDir, store.address, AUTOMATIC);
    const run = await liveRun(project, store.address, ordersDir, [AUTO.id], { answers: ["2"] });
    expect(run.code).toBe(2);
    expect(run.asked).toHaveLength(1);
    expect(run.err).toContain("Nothing was run");
    expect(requestsAt(store)).toBe(0);
  }, 120_000);
});

// ---- O-S10: no planted value in any file, or in what is printed ----------------------------------------------------

describe("O-S10: after an automatic order and a handover, no planted value is in a file or in the printed text", {
  timeout: 300_000,
}, () => {
  it("the report, the settings folder, the project and the printed text hold none of them", async () => {
    const store = await liveStore(closers);
    const project = await liveProjectFor(store.address, scratch, [AUTO, HANDED], WITH_HANDOVER);
    const ordersDir = folder("meyar-live-list-");
    await givePermission(ordersDir, store.address, WITH_HANDOVER);
    const run = await liveRun(project, store.address, ordersDir, [AUTO.id, HANDED.id], {
      // The count, the handover's yes, then the store's answer at the window's end.
      answers: ["1", "yes", "yes"],
      errHook: (text) => {
        if (text.includes("It is your turn")) setTimeout(() => process.emit("SIGINT"), 200);
      },
    });
    // The account really signed in before the order was placed: the store recorded the test account's name.
    expect(store.state.sandbox.orders[0]?.account).toBe(TEST_ACCOUNT_NAME);
    expect(store.state.sandbox.orders).toHaveLength(1);
    // The window was really handed over, and its question answered.
    expect(run.asked).toHaveLength(3);
    expect(run.out).toContain("placed by the person's word");

    // The pack is the bundled one, which holds the demo gateway's test cards, so it is not searched; the rest is.
    const pack = path.join(project.dir, "pack");
    const files = [...filesIn(project.dir), ...filesIn(ordersDir)].filter(
      (file) => !file.startsWith(`${pack}${path.sep}`),
    );
    expect(files.some((file) => file.startsWith(project.report))).toBe(true);
    const planted = [LIVE_ACCOUNT.email, LIVE_ACCOUNT.password, ...PLANTED_VALUES];
    const leaks = files.flatMap((file) =>
      leaksIn(fs.readFileSync(file, "utf8"), planted).map((hit) => `${file}: ${hit}`),
    );
    expect(leaks).toEqual([]);
    expect(leaksIn(run.out, planted)).toEqual([]);
    expect(leaksIn(run.err, planted)).toEqual([]);
  }, 300_000);
});

// ---- O-S11: tracking with send on: the sink gets nothing from a live order --------------------------------------

describe("O-S11: tracking with send on in the profile, and the sink still gets nothing", {
  timeout: 300_000,
}, () => {
  it("an automatic live order with tracking send: true sends no tracking request to the store's sink", async () => {
    const store = await liveStore(closers);
    const project = await liveProjectFor(store.address, scratch, [AUTO], {
      ...AUTOMATIC,
      tail: "tracking:\n  send: true\n",
    });
    const ordersDir = folder("meyar-live-list-");
    await givePermission(ordersDir, store.address, AUTOMATIC);
    const run = await liveRun(project, store.address, ordersDir, [AUTO.id], {
      answers: ["1"],
      json: true,
      tracking: true,
    });
    expect(run.code, run.err).toBe(0);
    expect(store.state.orders).toHaveLength(1);
    // The store did send events, and the run recorded them: without this the empty sink would prove nothing.
    const { tracking } = JSON.parse(run.out) as { tracking?: { recorded: number } };
    expect(tracking?.recorded ?? 0).toBeGreaterThan(0);
    expect(store.trackingSink.requests()).toEqual([]);
  }, 300_000);
});

// ---- the handover: the person places the order in the window -----------------------------------------------------

describe("the handover on the live store: the person's word is the order's state; Meyar presses nothing", {
  timeout: 300_000,
}, () => {
  it.each([
    ["yes", ["yes", "yes"], "placed"],
    ["no", ["yes", "no"], "not_placed"],
    ["no answer", ["yes"], "unknown"],
  ] as const)(
    "%s: %s is the person's word, Meyar presses nothing, and the list is unchanged",
    async (_label, answers, state) => {
      const store = await liveStore(closers);
      const project = await liveProjectFor(store.address, scratch, [HANDED], WITH_HANDOVER);
      const ordersDir = folder("meyar-live-list-");
      const run = await liveRun(project, store.address, ordersDir, [HANDED.id], {
        answers: [...answers],
        errHook: (text) => {
          if (text.includes("It is your turn")) setTimeout(() => process.emit("SIGINT"), 200);
        },
      });
      expect(run.out).toMatch(
        new RegExp(`${HANDED.id}\\s+cash_on_delivery\\s+total not read\\s+-\\s+${state}`, "u"),
      );
      if (state === "placed") expect(run.out).toContain("placed by the person's word");
      const report = JSON.parse(
        fs.readFileSync(path.join(project.report, "report.json"), "utf8"),
      ) as {
        score: number | null;
        orders: PrintedOrder[];
      };
      expect(report.score).toBeNull();
      expect(report.orders).toMatchObject([
        { journey: HANDED.id, where: "live", by: "person", state },
      ]);
      expect(store.state.sandbox.presses).toBe(0);
      expect(store.state.orders).toEqual([]);
      expect(readOrders(ordersDir).orders).toEqual([]);
    },
    120_000,
  );
});
