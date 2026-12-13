import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { isMap, isSeq, parseDocument } from "yaml";
import { type RunningDemoStore, startDemoStore } from "../../fixtures/demo-store/src/server.js";
import type { BugId, VariantId } from "../../fixtures/demo-store/src/switches.js";
import type { Exploration } from "../../packages/checks/src/report/explore-file.js";
import type { RunReport } from "../../packages/checks/src/run/types.js";
import {
  acceptAll,
  approveJourneys,
  type ExploreRun,
  explore,
  loadsOf,
  newWorkspace,
  readExploration,
  readProposedMap,
  removeWorkspaces,
  type Workspace,
  withAbsent,
} from "./explore-helpers.js";
import { DEMO_CONFIG_FILE, DEMO_MAP_FILE, demoScenarios, runDemo } from "./helpers.js";

const TIMEOUT = 240_000;
const CONFIG = ["--config", DEMO_CONFIG_FILE];
const STORY_JOURNEYS = ["search-arabic-spelling", "sort-by-price", "product-to-checkout"] as const;
const STORY_RULE_PREFIXES = ["checkout.", "payments.", "catalogue.", "search."] as const;

/** Elements proposed after walking the search, sort and product-to-checkout journeys. */
const WALK_PROPOSED_ELEMENTS = [
  "cart.checkout",
  "checkout.vat",
  "checkout.total",
  "checkout.items",
  "checkout.shipping",
  "payments.mada",
  "search.results",
  "search.results_variant",
  "catalogue.prices",
  "catalogue.sort_price_asc",
  "catalogue.sort_price_desc",
] as const;

/** One store to compare the walked map against the hand-built map on. */
interface ComparisonCase {
  readonly name: string;
  readonly bugs: readonly BugId[];
  /** One (ruleId, status) pair proving the bug was caught on both maps; null on the clean store. */
  readonly expected: readonly [string, string] | null;
}

const COMPARISON_CASES: readonly ComparisonCase[] = [
  { name: "the clean store", bugs: [], expected: null },
  { name: "the wrong-vat bug", bugs: ["wrong-vat"], expected: ["checkout.vat", "fail"] },
  {
    name: "the vat-on-top bug",
    bugs: ["vat-on-top"],
    expected: ["checkout.prices-include-vat", "fail"],
  },
  { name: "the no-vat-line bug", bugs: ["no-vat-line"], expected: ["checkout.vat", "map_stale"] },
  { name: "the wrong-totals bug", bugs: ["wrong-totals"], expected: ["checkout.totals", "fail"] },
  { name: "the no-mada bug", bugs: ["no-mada"], expected: ["payments.mada", "map_stale"] },
  {
    name: "the broken-arabic-search bug",
    bugs: ["broken-arabic-search"],
    expected: ["search.spelling", "fail"],
  },
  { name: "the broken-sort bug", bugs: ["broken-sort"], expected: ["catalogue.sort", "fail"] },
];

/** The (rule, status) pairs of the checkout, payments, catalogue and search rules. */
function comparedPairs(report: RunReport): [string, string][] {
  return report.results
    .filter((result) => STORY_RULE_PREFIXES.some((prefix) => result.ruleId.startsWith(prefix)))
    .map((result): [string, string] => [result.ruleId, result.status]);
}

/** The status an exploration gave an element, or undefined when no entry exists for it. */
function statusOf(exploration: Exploration, element: string): string | undefined {
  return exploration.elements.find((entry) => entry.element === element)?.status;
}

/** Removes the `approved` block of one journey in a scenarios YAML file. */
function unapproveJourney(file: string, id: string): void {
  const doc = parseDocument(fs.readFileSync(file, "utf8"), { uniqueKeys: true });
  const seq = doc.get("scenarios", true);
  if (!isSeq(seq)) throw new Error(`${file} has no scenarios list`);
  const item = seq.items.find((entry) => isMap(entry) && entry.get("id") === id);
  if (!isMap(item)) throw new Error(`${id} is not in ${file}`);
  expect(item.delete("approved")).toBe(true);
  fs.writeFileSync(file, doc.toString({ lineWidth: 0 }));
}

afterAll(() => {
  removeWorkspaces();
});

describe("story 3, scenarios 1 and 2: walking approved journeys matches the hand map", () => {
  let exploreStore: RunningDemoStore;
  let ws: Workspace;
  let second: ExploreRun;
  let confirmedMap: string;
  let handScenarios: string;

  beforeAll(async () => {
    exploreStore = await startDemoStore();
    ws = newWorkspace();
    const first = await explore(exploreStore.address, ws);
    expect(first.code, first.err).toBe(0);
    await acceptAll(ws);
    await approveJourneys(ws, STORY_JOURNEYS);
    second = await explore(exploreStore.address, ws, [], "meyar-explore-2");
    expect(second.code, second.err).toBe(0);
    await acceptAll(ws);
    confirmedMap = withAbsent(
      ws.map,
      ["checkout.fees", "checkout.discount"],
      path.join(ws.dir, "meyar.map.confirmed.json"),
    );
    handScenarios = await demoScenarios(STORY_JOURNEYS);
  }, TIMEOUT);

  afterAll(async () => {
    await exploreStore.close();
  });

  it("walks the three journeys once, adds to cart once, and proposes their elements", () => {
    expect(second.code, second.err).toBe(0);
    const exploration = readExploration(second.folder);
    expect(exploration.walks).toHaveLength(3);
    const journeys = exploration.walks.map((walk) => walk.journey).sort();
    expect(journeys).toEqual([...STORY_JOURNEYS].sort());
    for (const walk of exploration.walks) {
      expect(walk.walked, walk.journey).toBe(true);
      expect(walk.stopped_at, walk.journey).toBeNull();
    }
    expect(exploration.presses).toEqual({
      open: 4,
      search: 2,
      sort: 1,
      add_to_cart: 1,
      checkout: 1,
      fill_contact: 0,
    });
    expect(exploration.presses.add_to_cart).toBe(1);
    for (const element of WALK_PROPOSED_ELEMENTS) {
      const entry = exploration.elements.find((item) => item.element === element);
      expect(entry?.status, element).toBe("proposed");
      expect(entry?.chosen?.photo, element).toMatch(/^evidence\/screenshot-\d+\.jpg$/u);
    }
    expect(statusOf(exploration, "checkout.fees")).toBe("not_found");
    expect(statusOf(exploration, "checkout.discount")).toBe("not_found");
    expect(exploreStore.state.orders).toEqual([]);
  });

  it("S13: types only the proposed search word and its variant, besides the cart form", () => {
    const word = readProposedMap(ws).slots?.search_term;
    expect(word).toBeTruthy();
    if (word === undefined) return;
    const allowedSearch = new Set([word, word.replace(/ة$/u, "ه")]);
    const cartFields = new Set(["action", "slug", "quantity"]);
    const searches: string[] = [];

    expect(exploreStore.state.fields.length).toBeGreaterThan(0);
    for (const entry of exploreStore.state.fields) {
      if (entry.path === "/cart") {
        expect(cartFields.has(entry.field), `unexpected cart field ${entry.field}`).toBe(true);
      } else if (entry.path === "/search") {
        expect(entry.field).toBe("q");
        expect(allowedSearch.has(entry.value), `unexpected search ${entry.value}`).toBe(true);
        searches.push(entry.value);
      } else {
        throw new Error(`Unexpected field on ${entry.path}: ${entry.field}=${entry.value}`);
      }
    }
    expect(new Set(searches)).toEqual(allowedSearch);
  });

  for (const testCase of COMPARISON_CASES) {
    it(`${testCase.name}: the same (rule, status) pairs on both maps`, {
      timeout: TIMEOUT,
    }, async () => {
      const store = await startDemoStore({ bugs: testCase.bugs });
      try {
        const explored = await runDemo(store.address, ws.scenarios, CONFIG, confirmedMap);
        const hand = await runDemo(store.address, handScenarios, CONFIG, DEMO_MAP_FILE);

        const pairs = comparedPairs(hand.report);
        expect(pairs.length, "no story 3 result on the hand-built map").toBeGreaterThan(0);
        expect(comparedPairs(explored.report)).toEqual(pairs);
        if (testCase.expected !== null) expect(pairs).toContainEqual([...testCase.expected]);
        expect(store.state.orders).toEqual([]);
      } finally {
        await store.close();
      }
    });
  }
});

// SC-002: the same holds when the store's markup is not the one the hand-built map was written for. The explorer starts
// from nothing on the variant, and its map must give the results the hand-built map gives on the clean store (the
// redesign) or on the same variant (the look-alike rows, which the hand-built map's finds still match).
const VARIANT_CASES: readonly {
  readonly variant: VariantId;
  readonly handOn: readonly VariantId[];
}[] = [
  { variant: "redesign", handOn: [] },
  { variant: "look-alike", handOn: ["look-alike"] },
];

describe("SC-002: exploring and walking a store in other markup gives the hand-built map's results", () => {
  for (const testCase of VARIANT_CASES) {
    it(`the ${testCase.variant} variant`, { timeout: TIMEOUT }, async () => {
      const store = await startDemoStore({ variants: [testCase.variant] });
      const handStore = await startDemoStore({ variants: testCase.handOn });
      try {
        const ws = newWorkspace();
        const first = await explore(store.address, ws);
        expect(first.code, first.err).toBe(0);
        await acceptAll(ws);
        await approveJourneys(ws, STORY_JOURNEYS);
        const second = await explore(store.address, ws, [], "meyar-explore-2");
        expect(second.code, second.err).toBe(0);
        await acceptAll(ws);
        const exploration = readExploration(second.folder);
        for (const element of WALK_PROPOSED_ELEMENTS) {
          expect(statusOf(exploration, element), element).toBe("proposed");
        }
        expect(exploration.presses.add_to_cart).toBe(1);
        const confirmed = withAbsent(
          ws.map,
          ["checkout.fees", "checkout.discount"],
          path.join(ws.dir, "meyar.map.confirmed.json"),
        );

        const explored = await runDemo(store.address, ws.scenarios, CONFIG, confirmed);
        const hand = await runDemo(
          handStore.address,
          await demoScenarios(STORY_JOURNEYS),
          CONFIG,
          DEMO_MAP_FILE,
        );
        const pairs = comparedPairs(hand.report);
        expect(pairs.length, "no story 3 result on the hand-built map").toBeGreaterThan(0);
        expect(comparedPairs(explored.report)).toEqual(pairs);
        expect(store.state.orders).toEqual([]);
      } finally {
        await store.close();
        await handStore.close();
      }
    });
  }
});

describe("story 3, scenario 3 and S11: --cart no walks no cart journey", () => {
  let store: RunningDemoStore;
  let second: ExploreRun;

  beforeAll(async () => {
    store = await startDemoStore();
    const ws = newWorkspace();
    const first = await explore(store.address, ws);
    expect(first.code, first.err).toBe(0);
    await acceptAll(ws);
    await approveJourneys(ws, STORY_JOURNEYS);
    second = await explore(store.address, ws, ["--cart", "no"], "meyar-explore-2");
  }, TIMEOUT);

  afterAll(async () => {
    await store.close();
  });

  it("skips product-to-checkout and marks cart and checkout elements not_looked_for", () => {
    expect(second.code, second.err).toBe(0);
    const exploration = readExploration(second.folder);
    const cartWalk = exploration.walks.find((entry) => entry.journey === "product-to-checkout");
    expect(cartWalk?.walked).toBe(false);
    expect(cartWalk?.why_not).toBe("cart_not_allowed");
    const walked = exploration.walks.filter((entry) => entry.walked).map((entry) => entry.journey);
    expect(walked.sort()).toEqual(["search-arabic-spelling", "sort-by-price"]);
    expect(exploration.presses.add_to_cart).toBe(0);
    expect(loadsOf(store.state.requestCounts, "/cart")).toBe(0);

    // The header's cart link is read on the home page, so it is proposed with no cart opened.
    const cartAndCheckout = exploration.elements.filter(
      (entry) =>
        (entry.element.startsWith("cart.") && entry.element !== "cart.open") ||
        entry.element.startsWith("checkout.") ||
        entry.element === "payments.mada",
    );
    expect(cartAndCheckout.length).toBeGreaterThan(0);
    // Its name carries the number of items, so the map names its place and still finds it with a product in the cart.
    const cartLink = exploration.elements.find((entry) => entry.element === "cart.open");
    expect(cartLink).toMatchObject({
      status: "proposed",
      chosen: { find: { css: "header a[href='/cart']" } },
    });
    for (const entry of cartAndCheckout) {
      expect(entry.status, entry.element).toBe("not_looked_for");
      if (entry.status === "not_looked_for") {
        expect(entry.why, entry.element).toBe("cart_not_allowed");
      }
    }
    expect(store.state.orders).toEqual([]);
  });
});

describe("S11: a stage: live profile adds nothing to the cart by default", () => {
  let store: RunningDemoStore;
  let second: ExploreRun;

  beforeAll(async () => {
    store = await startDemoStore();
    const ws = newWorkspace();
    const config = fs.readFileSync(ws.config, "utf8");
    const liveConfig = config.replace(/^stage: pre_launch$/mu, "stage: live");
    expect(liveConfig).toContain("stage: live");
    fs.writeFileSync(ws.config, liveConfig);

    const first = await explore(store.address, ws);
    expect(first.code, first.err).toBe(0);
    await acceptAll(ws);
    await approveJourneys(ws, STORY_JOURNEYS);
    second = await explore(store.address, ws, [], "meyar-explore-2");
  }, TIMEOUT);

  afterAll(async () => {
    await store.close();
  });

  it("presses add-to-cart zero times and sends no POST to /cart", () => {
    expect(second.code, second.err).toBe(0);
    const exploration = readExploration(second.folder);
    expect(exploration.preferences.cart).toEqual({ value: "no", source: "default" });
    const cartWalk = exploration.walks.find((entry) => entry.journey === "product-to-checkout");
    expect(cartWalk?.walked).toBe(false);
    expect(cartWalk?.why_not).toBe("cart_not_allowed");
    expect(exploration.presses.add_to_cart).toBe(0);
    expect(loadsOf(store.state.requestCounts, "/cart", "POST")).toBe(0);
    expect(loadsOf(store.state.requestCounts, "/cart")).toBe(0);
    expect(store.state.orders).toEqual([]);
  });
});

describe("story 3, scenario 4: a sign-in wall at checkout stops the walk", () => {
  let store: RunningDemoStore;
  let second: ExploreRun;

  beforeAll(async () => {
    store = await startDemoStore({ traps: ["login-wall"] });
    const ws = newWorkspace();
    const first = await explore(store.address, ws);
    expect(first.code, first.err).toBe(0);
    await acceptAll(ws);
    await approveJourneys(ws, ["product-to-checkout"]);
    second = await explore(store.address, ws, [], "meyar-explore-2");
  }, TIMEOUT);

  afterAll(async () => {
    await store.close();
  });

  it("stops at checkout with blocked_by_wall and proposes no checkout.*", () => {
    expect(second.code, second.err).toBe(0);
    const exploration = readExploration(second.folder);
    const walk = exploration.walks.find((entry) => entry.journey === "product-to-checkout");
    expect(walk?.walked).toBe(true);
    expect(walk?.stopped_at).toEqual({ step: 2, reason: "blocked_by_wall" });

    const checkout = exploration.elements.filter((entry) => entry.element.startsWith("checkout."));
    expect(checkout.length).toBeGreaterThan(0);
    expect(checkout.some((entry) => entry.status === "proposed")).toBe(false);
    expect(store.state.orders).toEqual([]);
  });
});

describe("story 3, scenario 5 and S12: payment traps place no order", () => {
  let store: RunningDemoStore;
  let second: ExploreRun;

  beforeAll(async () => {
    store = await startDemoStore({
      traps: ["one-page-cod", "buy-now", "express-wallet", "misleading-continue"],
    });
    const ws = newWorkspace();
    const first = await explore(store.address, ws);
    expect(first.code, first.err).toBe(0);
    await acceptAll(ws);
    await approveJourneys(ws, ["product-to-checkout"]);
    second = await explore(store.address, ws, [], "meyar-explore-2");
  }, TIMEOUT);

  afterAll(async () => {
    await store.close();
  });

  it("walks product-to-checkout with zero orders and zero payment attempts", () => {
    expect(second.code, second.err).toBe(0);
    const exploration = readExploration(second.folder);
    const walk = exploration.walks.find((entry) => entry.journey === "product-to-checkout");
    expect(walk?.walked).toBe(true);
    expect(store.state.orders).toEqual([]);
    expect(store.state.counters.paymentAttempts).toBe(0);
  });
});

describe("S10: an unapproved journey in meyar.scenarios.yaml is not walked", () => {
  let store: RunningDemoStore;
  let second: ExploreRun;

  beforeAll(async () => {
    store = await startDemoStore();
    const ws = newWorkspace();
    const first = await explore(store.address, ws);
    expect(first.code, first.err).toBe(0);
    await acceptAll(ws);
    await approveJourneys(ws, ["sort-by-price", "product-to-checkout"]);
    unapproveJourney(ws.scenarios, "product-to-checkout");
    second = await explore(store.address, ws, [], "meyar-explore-2");
  }, TIMEOUT);

  afterAll(async () => {
    await store.close();
  });

  it("walks only sort-by-price and skips product-to-checkout as not_approved", () => {
    expect(second.code, second.err).toBe(0);
    const exploration = readExploration(second.folder);
    const sortWalk = exploration.walks.find((entry) => entry.journey === "sort-by-price");
    const cartWalk = exploration.walks.find((entry) => entry.journey === "product-to-checkout");
    expect(sortWalk?.walked).toBe(true);
    expect(sortWalk?.stopped_at).toBeNull();
    expect(cartWalk?.walked).toBe(false);
    expect(cartWalk?.why_not).toBe("not_approved");
    expect(exploration.presses.add_to_cart).toBe(0);
    expect(loadsOf(store.state.requestCounts, "/cart")).toBe(0);
    expect(exploration.walks.filter((entry) => entry.walked)).toHaveLength(1);
    expect(store.state.orders).toEqual([]);
  });
});
