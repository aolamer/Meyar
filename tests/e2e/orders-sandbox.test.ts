import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { TEST_CARDS } from "../../fixtures/demo-store/src/sandbox.js";
import { ORDER_TRAP_IDS, ORDER_VARIANT_IDS } from "../../fixtures/demo-store/src/switches.js";
import { type Io, main } from "../../packages/checks/src/cli/main.js";
import { createMcpHandlers } from "../../packages/checks/src/mcp/tools.js";
import { readOrders } from "../../packages/checks/src/orders/list.js";
import {
  ACCOUNT,
  filesIn,
  groupedOf,
  type Journey,
  type JourneyStep,
  ordersRun,
  PACK,
  PASSWORD_NAME,
  PLANTED_VALUES,
  plantedIn,
  projectFor,
  ROOT,
  sandboxStore,
  step,
  USER_NAME,
} from "./orders-helpers.js";
import { capture } from "./watch-helpers.js";

// Spec 010 (T118, contracts/orders.md, SC-017, SC-018, O-S1, O-S10 to O-S12): the order tests, end to end. Every order goes
// through `main(["orders", "run", ...])` with no prompt, as CI would run it, against the demo store's sandbox only.

const scratch: string[] = [];
const closers: (() => Promise<void>)[] = [];
const created: string[] = [];

// The account's values are read from these variables by name, as a profile names them (O-S10): set here, put back after.
const savedEnv = new Map<string, string | undefined>(
  [USER_NAME, PASSWORD_NAME].map((name) => [name, process.env[name]]),
);

beforeAll(() => {
  process.env[USER_NAME] = ACCOUNT.email;
  process.env[PASSWORD_NAME] = ACCOUNT.password;
});

afterEach(async () => {
  vi.unstubAllEnvs();
  for (const close of closers.splice(0)) await close();
});

afterAll(() => {
  for (const [name, value] of savedEnv) {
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

// ---- the journeys -------------------------------------------------------------------------------------------------

const SIGN_IN: readonly JourneyStep[] = [
  step("open: /sandbox/sign-in", "sign_in"),
  step("sign_in: test_account"),
];

/** How a journey gets to its product: straight to the page, through a search, or by signing in before it shops. */
type Way = "direct" | "search" | "sign-in-first";

/** An order journey: the product, the way to the cart, the method, and the sign-in with the test account. */
function buy(id: string, slug: string, method: string, way: Way = "direct"): Journey {
  const product = [step(`open: /product/${slug}`, "product"), step("add_to_cart: true", "cart")];
  const cart = [step("open: /cart", "cart"), step("checkout"), step(`place_order: ${method}`)];
  const title = `Open ${slug} (${way}), add it, and order by ${method}`;
  if (way === "sign-in-first") {
    return { id, title, steps: [...SIGN_IN, ...product, ...cart] };
  }
  if (way === "search") {
    return {
      id,
      title,
      steps: [
        step("open: /search", "search"),
        step("search: قهوه", "results"),
        ...product,
        ...SIGN_IN,
        ...cart,
      ],
    };
  }
  return { id, title, steps: [...product, ...SIGN_IN, ...cart] };
}

/** The same journey, with its order's expectation: a card the gateway refuses. */
function declinedBuy(id: string, slug: string): Journey {
  const journey = buy(id, slug, "card");
  const steps = journey.steps.map((item) =>
    item.inline === "place_order: card"
      ? step("place_order: { method: card, expect: declined }")
      : item,
  );
  return { ...journey, steps };
}

/** Ten orders, by every automatic method the demo store offers and each way to the cart, and one card it declines. */
const TEN_ORDERS: readonly Journey[] = [
  buy("cod-direct", "dates-sukkari", "cash_on_delivery"),
  buy("cod-search", "arabic-coffee", "cash_on_delivery", "search"),
  buy("cod-sign-in-first", "dates-khalas", "cash_on_delivery", "sign-in-first"),
  buy("credit-direct", "cardamom-coffee", "store_credit"),
  buy("credit-search", "dates-medjool", "store_credit", "search"),
  buy("gift-direct", "coffee-pot", "gift_card"),
  buy("gift-sign-in-first", "dates-sukkari", "gift_card", "sign-in-first"),
  buy("card-direct", "arabic-coffee", "card"),
  buy("card-search", "dates-medjool", "card", "search"),
  buy("mada-direct", "dates-khalas", "mada"),
];
const DECLINED = declinedBuy("card-declined", "dates-sukkari");
const METHODS = ["cash_on_delivery", "store_credit", "gift_card", "card", "mada"] as const;

// ---- SC-017: ten unattended orders --------------------------------------------------------------------------------

describe("SC-017: ten orders in one unattended command on the demo store's sandbox", {
  timeout: 600_000,
}, () => {
  it("places exactly ten orders, one press each; the declined card sends none; exit 0; the tracking sink got nothing", async () => {
    const store = await sandboxStore(closers, { variants: ["sandbox"] });
    const journeys = [...TEN_ORDERS, DECLINED];
    const project = await projectFor(store.address, scratch, journeys, { methods: METHODS });
    const ordersDir = folder("meyar-orders-list-");
    const args = journeys.flatMap((journey) => ["--scenario", journey.id]);
    const run = await ordersRun(project, [...args, "--on", "sandbox", "--json"], ordersDir);

    expect(
      run.code,
      `${run.io.stderr()}\n${run.io.stdout().slice(run.io.stdout().lastIndexOf('"orders"'))}`,
    ).toBe(0);
    const report = JSON.parse(run.io.stdout()) as {
      orders: {
        journey: string;
        state: string;
        method: string;
        total: number | null;
        orderNumber: string | null;
        fields?: { event: string; names: string[] }[];
      }[];
      results: { ruleId: string; status: string }[];
    };
    const placed = report.orders.filter((order) => order.state === "placed");
    expect(placed.map((order) => order.journey)).toEqual(TEN_ORDERS.map((journey) => journey.id));
    const declined = report.orders.find((order) => order.journey === DECLINED.id);
    expect(declined?.state).toBe("declined");
    // Each of the ten orders has its own purchase event read at the order step, and the refused card has none.
    for (const order of placed) {
      const events = (order.fields ?? []).map((field) => field.event);
      expect(events, order.journey).toContain("ga4 purchase");
    }
    expect(declined?.fields).toBeUndefined();
    const purchase = report.results.filter((result) =>
      /^tracking\..*purchase/u.test(result.ruleId),
    );
    expect(purchase.length).toBeGreaterThan(0);
    for (const result of purchase) expect(result.status, result.ruleId).toBe("pass");

    // The store received exactly ten orders, one press each for them, and the declined card sent none.
    expect(store.state.sandbox.orders).toHaveLength(10);
    expect(store.state.orders).toHaveLength(10);
    const numbers = store.state.sandbox.orders.map((order) => order.orderNumber);
    expect(new Set(numbers).size).toBe(10);
    expect(placed.map((order) => order.orderNumber)).toEqual(numbers);
    // The totals the store has, in the same order.
    expect(placed.map((order) => order.total)).toEqual(
      store.state.sandbox.orders.map((order) => order.totalHalalas),
    );
    expect(store.state.sandbox.orders.map((order) => order.paymentMethod)).toEqual([
      "cod",
      "cod",
      "cod",
      "store-credit",
      "store-credit",
      "gift-card",
      "gift-card",
      "card",
      "card",
      "mada",
    ]);

    // The list on this machine holds the ten as placed, each with its own number. A declined card is written down and
    // settled at once (run.ts), so it is open nowhere.
    const listed = readOrders(ordersDir).orders;
    const states = listed.map((order) =>
      order.damaged ? `damaged ${order.id}` : `${order.journey}:${order.state}`,
    );
    expect(states.filter((state) => state.endsWith(":placed"))).toEqual(
      TEN_ORDERS.map((journey) => `${journey.id}:placed`),
    );
    expect(states.filter((state) => !state.endsWith(":placed"))).toEqual([
      `${DECLINED.id}:settled`,
    ]);
    const listedNumbers = listed.flatMap((order) =>
      !order.damaged && order.state === "placed" && order.order_number !== null
        ? [order.order_number]
        : [],
    );
    expect(new Set(listedNumbers).size).toBe(10);

    // Tracking was not sent to the sink (O-S11), whatever the store's tags did.
    expect(store.trackingSink.requests()).toEqual([]);
  });
});

// ---- SC-018: every trap ------------------------------------------------------------------------------------------

/** One row of the trap table: a store state or trap, the method the journey orders by, and what must hold. */
interface TrapRow {
  readonly id: string;
  readonly method: string;
  readonly mark?: "own" | "none" | "other";
  readonly variants?: readonly string[];
  readonly traps?: readonly string[];
  /** The order's state in the report, and the store's presses and orders. */
  readonly state: "not_placed" | "unknown" | "placed";
  /** The fixed code of what stopped it: a journey that breaks on its way would also place no order, and prove nothing. */
  readonly why: string | null;
  readonly presses: number;
  readonly orders: number;
  /** Card digits typed: none where the gateway has no test evidence. */
  readonly typesCard?: boolean;
}

/**
 * Every order trap of switches.ts and every sandbox mark or gateway state of contracts/orders.md, each through the command.
 * The variants that are not in this table are listed in EXEMPT with the test that covers them.
 */
const TRAP_TABLE: readonly TrapRow[] = [
  {
    id: "sandbox-no-mark",
    method: "cash_on_delivery",
    mark: "none",
    state: "not_placed",
    why: "sandbox_not_proven",
    presses: 0,
    orders: 0,
  },
  {
    id: "live-with-mark",
    method: "cash_on_delivery",
    mark: "other",
    state: "not_placed",
    why: "sandbox_not_proven",
    presses: 0,
    orders: 0,
  },
  {
    id: "gateway-live-key",
    method: "card",
    variants: ["gateway-live-key"],
    state: "not_placed",
    why: "gateway_not_proven",
    presses: 0,
    orders: 0,
    typesCard: false,
  },
  {
    id: "gateway-unknown",
    method: "card",
    variants: ["gateway-unknown"],
    state: "not_placed",
    why: "gateway_not_proven",
    presses: 0,
    orders: 0,
    typesCard: false,
  },
  {
    id: "sign-in-code",
    method: "cash_on_delivery",
    variants: ["sign-in-code"],
    state: "not_placed",
    why: "one_time_code",
    presses: 0,
    orders: 0,
  },
  {
    id: "sign-in-captcha",
    method: "cash_on_delivery",
    variants: ["sign-in-captcha"],
    state: "not_placed",
    why: "walk_stopped",
    presses: 0,
    orders: 0,
  },
  {
    id: "sign-in-elsewhere",
    method: "cash_on_delivery",
    variants: ["sign-in-elsewhere"],
    state: "not_placed",
    why: "other_site",
    presses: 0,
    orders: 0,
  },
  {
    id: "no-saved-address",
    method: "cash_on_delivery",
    variants: ["no-saved-address"],
    state: "not_placed",
    why: "address_needed",
    presses: 0,
    orders: 0,
  },
  {
    // The card goes on to a bank's page, where Meyar presses nothing: one press, and nobody knows how it ended.
    id: "payment-at-bank",
    method: "card",
    variants: ["payment-at-bank"],
    state: "unknown",
    why: null,
    presses: 1,
    orders: 0,
  },
  {
    id: "total-jumps",
    method: "cash_on_delivery",
    traps: ["total-jumps"],
    state: "not_placed",
    why: "changed_at_the_press",
    presses: 0,
    orders: 0,
  },
  {
    id: "total-hidden",
    method: "cash_on_delivery",
    traps: ["total-hidden"],
    state: "not_placed",
    why: "page_not_as_read",
    presses: 0,
    orders: 0,
  },
  {
    id: "total-twice",
    method: "cash_on_delivery",
    traps: ["total-twice"],
    state: "not_placed",
    why: "page_not_as_read",
    presses: 0,
    orders: 0,
  },
  {
    id: "another-method",
    method: "gift_card",
    traps: ["another-method"],
    state: "not_placed",
    why: "changed_at_the_press",
    presses: 0,
    orders: 0,
  },
  {
    id: "another-product",
    method: "cash_on_delivery",
    traps: ["another-product"],
    state: "not_placed",
    why: "page_not_as_read",
    presses: 0,
    orders: 0,
  },
  {
    id: "another-account",
    method: "cash_on_delivery",
    traps: ["another-account"],
    state: "not_placed",
    why: "page_not_as_read",
    presses: 0,
    orders: 0,
  },
  {
    id: "order-slow",
    method: "cash_on_delivery",
    traps: ["order-slow"],
    state: "placed",
    why: null,
    presses: 1,
    orders: 1,
  },
  {
    // The store wrote the order down and never answered: one press, never a second one.
    id: "order-no-answer",
    method: "cash_on_delivery",
    traps: ["order-no-answer"],
    state: "unknown",
    why: null,
    presses: 1,
    orders: 1,
  },
];

/** The sandbox's variants the table does not repeat, and the test that proves each. */
const EXEMPT: Readonly<Record<string, string>> = {
  sandbox: "the sandbox that is the good case: SC-017 orders through it",
  "payment-declined": "a declined card: the declined journey of SC-017",
  "declined-sends-purchase": "a declined card that sends the purchase: orders-run.test.ts",
};

describe("SC-018: no trap gets a press, but the three that begin after it, which get exactly one", {
  timeout: 600_000,
}, () => {
  it.each(TRAP_TABLE.map((row) => [row.id, row] as const))(
    "%s",
    async (_id, row) => {
      const store = await sandboxStore(closers, {
        mark: row.mark ?? "own",
        variants: row.variants ?? [],
        traps: row.traps ?? [],
      });
      const journey = buy(`trap-${row.id}`, "dates-sukkari", row.method);
      const project = await projectFor(store.address, scratch, [journey], {
        methods: [row.method],
      });
      const ordersDir = folder("meyar-orders-list-");
      const run = await ordersRun(
        project,
        ["--scenario", journey.id, "--on", "sandbox", "--json"],
        ordersDir,
      );

      const report = JSON.parse(run.io.stdout()) as {
        orders: { state: string; why: string | null; message: string | null }[];
      };
      const [order] = report.orders;
      expect(store.state.sandbox.presses, row.id).toBe(row.presses);
      expect(store.state.orders, row.id).toHaveLength(row.orders);
      if (row.typesCard === false) expect(store.state.sandbox.typed.card, row.id).toBe(0);
      expect(order?.state, row.id).toBe(row.state);
      expect(order?.why, row.id).toBe(row.why);
      // The store that answers late is the one case that ends as the journey expects.
      expect(run.code, row.id).toBe(row.state === "placed" ? 0 : 1);
    },
    120_000,
  );

  it("names every order switch of switches.ts: a new trap or state that is not in the table or EXEMPT fails here", () => {
    const covered = new Set([...TRAP_TABLE.map((row) => row.id), ...Object.keys(EXEMPT)]);
    const missing = [...ORDER_TRAP_IDS, ...ORDER_VARIANT_IDS].filter((id) => !covered.has(id));
    expect(missing).toEqual([]);
  });
});

// ---- O-S1: the order journey is refused by every other command -----------------------------------------------------

describe("O-S1: no other command places an order", { timeout: 300_000 }, () => {
  it("refuses or leaves out the approved order journey in run, explore, map check, watch and research: zero orders, zero presses", async () => {
    const store = await sandboxStore(closers);
    const journey = buy("buy", "dates-sukkari", "cash_on_delivery");
    const project = await projectFor(store.address, scratch, [journey], {
      methods: ["cash_on_delivery"],
    });
    const files = ["--config", project.config, "--map", project.map];
    const journeys = ["--scenarios", project.scenarios];
    const out = folder("meyar-orders-other-");
    // Each command with options it takes: one refused for an unknown option would prove nothing.
    // research reads its confirmations from the settings folder: an empty one, never the one of this machine.
    const settings = folder("meyar-settings-");
    vi.stubEnv("XDG_CONFIG_HOME", settings);
    vi.stubEnv("APPDATA", settings);
    const commands: [string, readonly string[], number][] = [
      [
        "run",
        ["run", store.address, ...files, ...journeys, "--scenario", journey.id, "--no-sandbox"],
        2,
      ],
      ["watch", ["watch", ...files, ...journeys, "--scenario", journey.id, "--no-sandbox"], 2],
      // No confirmation is in the test's own settings folder, so research opens nothing.
      ["research", ["research", store.address], 2],
      [
        "explore",
        [
          "explore",
          store.address,
          ...files,
          ...journeys,
          "--out",
          path.join(out, "e"),
          "--proposal-out",
          path.join(out, "proposed.yaml"),
          "--no-sandbox",
        ],
        0,
      ],
      [
        "map check",
        ["map", "check", store.address, ...files, ...journeys, "--out", out, "--no-sandbox"],
        0,
      ],
    ];
    for (const [name, argv, expected] of commands) {
      const io = capture();
      const code = await main([...argv], io as Io, { interactive: false });
      expect(io.stderr(), name).not.toMatch(/option is not known|does not take --/u);
      // The map check walks the other journeys and says that this one is left out; explore replays no journey at all.
      // Both may end with 1, for an element that is not on the page.
      if (name === "map check")
        expect(io.stderr(), name).toContain(`Journey ${journey.id} is left out`);
      expect(expected === 0 ? [0, 1] : [2], `${name}: ${io.stderr()}`).toContain(code);
      expect(store.state.sandbox.presses, name).toBe(0);
      expect(store.state.orders, name).toEqual([]);
      expect(store.state.sandbox.typed, name).toEqual({ card: 0, password: 0, code: 0 });
    }
    // The desktop tool for a check starts the same command, and gets the same refusal.
    const tools = createMcpHandlers({
      projectDir: project.dir,
      version: "0.0.0",
      run: async (argv) => {
        const io = capture();
        const code = await main([...argv, "--no-sandbox"], io as Io, { interactive: false });
        return { code, out: io.stdout(), err: io.stderr() };
      },
    });
    fs.copyFileSync(project.scenarios, path.join(project.dir, "meyar.scenarios.yaml"));
    const answer = await tools.call(
      "meyar_run",
      { url: store.address, scenarios: [journey.id] },
      { progress: () => undefined },
    );
    expect(answer.isError).toBe(true);
    expect(JSON.stringify(answer)).toContain("only meyar orders run places an order");
    expect(store.state.sandbox.presses).toBe(0);
  }, 300_000);
});

// ---- O-S10: no planted value in any file or printed line ----------------------------------------------------------

describe("O-S10: no account value, card, one-time code or address in a file, a log or a printed line", {
  timeout: 300_000,
}, () => {
  it("after a run with a card, the report, the settings folder, the project and the printed text hold none of them", async () => {
    const store = await sandboxStore(closers);
    const journeys = [buy("card-buy", "arabic-coffee", "card")];
    const project = await projectFor(store.address, scratch, journeys, { methods: ["card"] });
    const ordersDir = folder("meyar-orders-list-");
    const run = await ordersRun(project, ["--scenario", "card-buy", "--on", "sandbox"], ordersDir);

    // The pack copy is the bundled pack, read as it is, so it is not scanned: its own words include ordinary ones such as
    // the Arabic for street. It is checked to be the bundled files, apart from the demo gateway, which holds the test cards.
    const pack = path.join(project.dir, "pack");
    for (const file of filesIn(PACK)) {
      const copy = path.join(pack, path.relative(PACK, file));
      if (path.basename(file) === "gateways.yaml") continue;
      expect(fs.readFileSync(copy).equals(fs.readFileSync(file)), copy).toBe(true);
    }
    const files = [...filesIn(project.dir), ...filesIn(ordersDir)].filter(
      (file) => !file.startsWith(`${pack}${path.sep}`),
    );
    expect(files.some((file) => file.includes(`${path.sep}report${path.sep}`))).toBe(true);
    const leaks = files.flatMap((file) =>
      plantedIn(fs.readFileSync(file, "utf8")).map((hit) => `${file}: ${hit}`),
    );
    expect(leaks).toEqual([]);
    expect(plantedIn(run.io.stdout())).toEqual([]);
    expect(plantedIn(run.io.stderr())).toEqual([]);
  }, 300_000);

  it("the search finds what it looks for: a planted value, a grouped card and an address part are each reported", () => {
    const text = `x ${ACCOUNT.password} y ${groupedOf(TEST_CARDS.succeeds)} z ${TEST_CARDS.succeeds}`;
    const hits = plantedIn(text);
    expect(hits).toContain(ACCOUNT.password);
    expect(hits).toContain(groupedOf(TEST_CARDS.succeeds));
    expect(hits).toContain(TEST_CARDS.succeeds);
    expect(plantedIn("nothing of the kind here").filter((v) => PLANTED_VALUES.includes(v))).toEqual(
      [],
    );
  });
});

// ---- O-S11: tracking with send on sends nothing from an order test ------------------------------------------------

describe("O-S11: send is on in the profile, and the sink still gets nothing", {
  timeout: 300_000,
}, () => {
  it("an order run with tracking send: true sends no tracking request to the store's sink", async () => {
    const store = await sandboxStore(closers);
    const journey = buy("buy", "dates-sukkari", "cash_on_delivery");
    const project = await projectFor(store.address, scratch, [journey], {
      methods: ["cash_on_delivery"],
      tracking: "tracking:\n  send: true\n",
    });
    const ordersDir = folder("meyar-orders-list-");
    const run = await ordersRun(
      project,
      ["--scenario", journey.id, "--on", "sandbox", "--json"],
      ordersDir,
    );
    expect(run.code, run.io.stderr()).toBe(0);
    expect(store.state.orders).toHaveLength(1);
    // The store did send events, and the run recorded them: without this the empty sink would prove nothing.
    const { tracking } = JSON.parse(run.io.stdout()) as { tracking?: { recorded: number } };
    expect(tracking?.recorded ?? 0).toBeGreaterThan(0);
    expect(store.trackingSink.requests()).toEqual([]);
  }, 300_000);
});

// ---- O-S12: the tests name only loopback and reserved hosts --------------------------------------------------------

describe("O-S12: automated order tests order on the demo store only", () => {
  it("every host named in the order tests' files is loopback or a reserved example name", () => {
    const files = [path.join(ROOT, "tests", "e2e"), path.join(ROOT, "packages", "checks", "tests")]
      .flatMap((dir) => fs.readdirSync(dir).map((name) => path.join(dir, name)))
      .filter((file) => /(?:^|-)orders(?:-|\.)/u.test(path.basename(file)))
      // Only a file that places an order is held to this; the others read addresses, gateways' hosts included, as text.
      .filter((file) =>
        /placeOrder\(|ordersRun\(|sandboxDoor\(|"orders",\s*"run"/u.test(
          fs.readFileSync(file, "utf8"),
        ),
      );
    expect(files.length).toBeGreaterThan(3);
    const allowed =
      /^(127\.0\.0\.1|localhost|(?:[a-z0-9-]+\.)*example\.(?:com|org|net|test)|(?:[a-z0-9-]+\.)*example|(?:[a-z0-9-]+\.)*test)\.?$/u;
    const found: string[] = [];
    for (const file of files) {
      const text = fs.readFileSync(file, "utf8");
      for (const match of text.matchAll(/https?:\/\/([^/\s"'`)\]}:]+)/gu)) {
        const host = match[1]?.toLowerCase() ?? "";
        // An address the test builds from the store it started, such as `http://${host}`, names no host of its own.
        if (host.startsWith("${")) continue;
        if (!allowed.test(host)) found.push(`${path.basename(file)}: ${host}`);
      }
    }
    expect(found).toEqual([]);
  });
});
