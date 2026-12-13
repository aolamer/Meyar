import path from "node:path";
import { describe, expect, it } from "vitest";
import { loadPack } from "../src/pack/load.js";
import { normalizeProfile } from "../src/profile.js";
import { parseScenarios, type Scenario } from "../src/run/scenario.js";
import type { RuleResult } from "../src/run/types.js";
import type { JourneyStepKind } from "../src/signals/judge.js";
import { parseTrackingRequest } from "../src/signals/parsers/index.js";
import { parseTrackingPlan, reachability, type TrackingPlan } from "../src/signals/plan.js";
import { SignalRecorder } from "../src/signals/recorder.js";
import type { TrackingEndpoint, TrackingRequestInput } from "../src/signals/types.js";
import {
  judgeWatched,
  type OrderOutcome,
  type WatchJudgement,
  watchedNames,
} from "../src/watch/judge.js";

/**
 * Spec 010, US8 (T099): what a watched window recorded is judged as a run judges it, with the order's event and its
 * chain links judged at the handover. The visits are recorded through the real recorder and parsers.
 */
const ROOT = path.resolve(import.meta.dirname, "../../..");
const PACK = loadPack(path.join(ROOT, "packs", "sa-commerce"));
const PROFILE = normalizeProfile({ countries: ["SA"] });

const GA4: TrackingEndpoint = {
  id: "ga4",
  platform: "ga4",
  hosts: ["*.google-analytics.com"],
  paths: ["/g/collect"],
  format: "ga4",
};
const META: TrackingEndpoint = {
  id: "meta",
  platform: "meta",
  hosts: ["www.facebook.com"],
  paths: ["/tr"],
  format: "meta",
};

/** The walked journey: a page, a cart, the checkout, then the place-order step the handover leaves to a person. */
const JOURNEY_TEXT = `version: 1
scenarios:
  - id: buy
    title: Buy
    steps:
      - open: /
        page: home
      - add_to_cart: true
        page: product
      - checkout: true
        page: checkout
      - place_order: card
`;

function journey(): Scenario {
  const [scenario] = parseScenarios("meyar.scenarios.yaml", JOURNEY_TEXT, "web", true);
  if (scenario === undefined) throw new Error("the journey file names no journey");
  return scenario;
}

const WALKED: readonly JourneyStepKind[] = [
  { scenario: "buy", index: 0, kind: "open", page: "home" },
  { scenario: "buy", index: 1, kind: "add_to_cart", page: "product" },
  { scenario: "buy", index: 2, kind: "checkout", page: "checkout" },
];
const ORDER_STEP = 3;

interface Request {
  readonly endpoint: TrackingEndpoint;
  readonly request: TrackingRequestInput;
}

/** One visit as the window recorded it: `page` is null for the handover visit. */
interface Spec {
  readonly step: number;
  readonly page: string | null;
  readonly atMs: number;
  readonly requests: readonly Request[];
}

function ga4(name: string, currency = "SAR", extra = "", account = "G-TEST0001"): Request {
  const url = `https://www.google-analytics.com/g/collect?v=2&tid=${account}&en=${name}&cu=${currency}${extra}`;
  return { endpoint: GA4, request: { url, method: "GET", body: null, contentType: null } };
}

function meta(event: string, currency = "SAR", orderId = "ORDER-1"): Request {
  const url = `https://www.facebook.com/tr/?id=900000000000001&ev=${event}&cd[currency]=${currency}&cd[order_id]=${orderId}`;
  return { endpoint: META, request: { url, method: "GET", body: null, contentType: null } };
}

/** The walk: the cart is added to on its product page. */
const WALK: readonly Spec[] = [
  { step: 0, page: "home", atMs: 1, requests: [] },
  { step: 1, page: "product", atMs: 10, requests: [ga4("add_to_cart")] },
  { step: 2, page: "checkout", atMs: 20, requests: [] },
];

/** The handover visit: what the store sent after the walk, while the person placed the order. */
function order(requests: readonly Request[]): Spec {
  return { step: ORDER_STEP, page: null, atMs: 30, requests };
}

function plannedNames(plan: TrackingPlan, _platform: string, name: string): string[] {
  return plan.events
    .filter((event) => event.name === name)
    .flatMap((event) => Object.keys(event.params));
}

/** Plays the visits through the real recorder and parsers, keeping what the watch keeps in memory. */
function record(plan: TrackingPlan, specs: readonly Spec[]) {
  const recorder = new SignalRecorder({
    identifying: [],
    plannedParams: (platform, name) => plannedNames(plan, platform, name),
    followedParams: (platform, name) => watchedNames(plan, PACK, platform, name),
    send: false,
  });
  for (const spec of specs) {
    recorder.openVisit({
      scenario: "buy",
      step: spec.step,
      page: spec.page,
      atMs: spec.atMs,
      documentId: null,
    });
    for (const [index, req] of spec.requests.entries()) {
      recorder.trackingRequest({
        documentId: null,
        atMs: spec.atMs + 1 + index,
        endpoint: req.endpoint,
        events: parseTrackingRequest(req.request, req.endpoint),
        delivered: true,
      });
    }
  }
  return recorder.visits();
}

function judge(planText: string, specs: readonly Spec[], outcome: OrderOutcome): WatchJudgement {
  const plan = parseTrackingPlan("meyar.tracking.yaml", planText, PACK.tracking?.endpoints ?? []);
  return judgeWatched({
    plan,
    pack: PACK,
    profile: PROFILE,
    journey: journey(),
    scenario: "buy",
    visits: record(plan, specs),
    steps: WALKED,
    orderStep: ORDER_STEP,
    pressed: [],
    measured: [],
    outcome,
  });
}

function resultOf(judgement: WatchJudgement, id: string): RuleResult {
  const found = judgement.results.find((result) => result.ruleId === id);
  if (found === undefined) throw new Error(`no result ${id}`);
  return found;
}

const PURCHASE_PLAN = `version: 1
events:
  - id: ga4-purchase
    platform: ga4
    name: purchase
    on: { step: place_order }
    params:
      currency: SAR
`;

/** Deep-freezes a value, so a judge that changed its input would throw. */
function deepFreeze<T>(value: T): T {
  if (typeof value === "object" && value !== null) {
    for (const item of Object.values(value)) deepFreeze(item);
    Object.freeze(value);
  }
  return value;
}

describe("an order's event at the handover", () => {
  it("passes when a confirmed order sent the event with its details", () => {
    const result = resultOf(
      judge(
        PURCHASE_PLAN,
        [...WALK, order([ga4("purchase", "SAR", "&ep.transaction_id=T-100")])],
        "confirmed",
      ),
      "tracking.ga4-purchase",
    );
    expect(result.status).toBe("pass");
    expect(result.tracking?.decidedBy).toEqual({ scenario: "buy", step: ORDER_STEP });
  });

  it("fails as not sent when the store confirmed an order that sent no event", () => {
    const result = resultOf(
      judge(PURCHASE_PLAN, [...WALK, order([])], "confirmed"),
      "tracking.ga4-purchase",
    );
    expect(result.status).toBe("fail");
    expect(result.tracking?.verdict).toBe("fail_not_sent");
  });

  it("could not test when nobody said the order was taken and no event was sent", () => {
    const result = resultOf(
      judge(PURCHASE_PLAN, [...WALK, order([])], "not_known"),
      "tracking.ga4-purchase",
    );
    expect(result.status).toBe("could_not_test");
    expect(result.reason).toBe("order_not_confirmed");
  });

  it("judges the details of an event sent when nobody said the order was taken", () => {
    const result = resultOf(
      judge(
        PURCHASE_PLAN,
        [...WALK, order([ga4("purchase", "SAR", "&ep.transaction_id=T-1")])],
        "not_known",
      ),
      "tracking.ga4-purchase",
    );
    expect(result.status).toBe("pass");
  });

  it("fails with fail_sent_without_order when a declined payment sent the event", () => {
    const result = resultOf(
      judge(
        PURCHASE_PLAN,
        [...WALK, order([ga4("purchase", "SAR", "&ep.transaction_id=T-2")])],
        "declined",
      ),
      "tracking.ga4-purchase",
    );
    expect(result.status).toBe("fail");
    expect(result.tracking?.verdict).toBe("fail_sent_without_order");
  });

  it("passes when a declined payment sent no event", () => {
    const result = resultOf(
      judge(PURCHASE_PLAN, [...WALK, order([])], "declined"),
      "tracking.ga4-purchase",
    );
    expect(result.status).toBe("pass");
  });

  it("judges every order of the same name, not only the first", () => {
    const result = resultOf(
      judge(
        PURCHASE_PLAN,
        [
          ...WALK,
          order([
            ga4("purchase", "SAR", "&ep.transaction_id=T-1"),
            ga4("purchase", "EUR", "&ep.transaction_id=T-2"),
          ]),
        ],
        "confirmed",
      ),
      "tracking.ga4-purchase",
    );
    expect(result.status).toBe("fail");
    expect(result.tracking?.verdict).toBe("fail_param");
  });

  it("fails fail_times when one account got the same order number twice, with no times in the plan", () => {
    const result = resultOf(
      judge(
        PURCHASE_PLAN,
        [
          ...WALK,
          order([
            ga4("purchase", "SAR", "&ep.transaction_id=T-7"),
            ga4("purchase", "SAR", "&ep.transaction_id=T-7"),
          ]),
        ],
        "confirmed",
      ),
      "tracking.ga4-purchase",
    );
    expect(result.status).toBe("fail");
    expect(result.tracking?.verdict).toBe("fail_times");
  });

  it("does not call two different order numbers a repeat, even when the plan says once", () => {
    const plan = PURCHASE_PLAN.replace("    on:", "    times: once\n    on:");
    const result = resultOf(
      judge(
        plan,
        [
          ...WALK,
          order([
            ga4("purchase", "SAR", "&ep.transaction_id=T-1"),
            ga4("purchase", "SAR", "&ep.transaction_id=T-2"),
          ]),
        ],
        "confirmed",
      ),
      "tracking.ga4-purchase",
    );
    expect(result.status).toBe("pass");
  });

  it("judges each account on its own: one order each to two accounts is no repeat", () => {
    const result = resultOf(
      judge(
        PURCHASE_PLAN,
        [
          ...WALK,
          order([
            ga4("purchase", "SAR", "&ep.transaction_id=T-9", "G-ACCOUNT-A"),
            ga4("purchase", "SAR", "&ep.transaction_id=T-9", "G-ACCOUNT-B"),
          ]),
        ],
        "confirmed",
      ),
      "tracking.ga4-purchase",
    );
    expect(result.status).toBe("pass");
  });

  it("gives Meta's Purchase the same rules: a declined payment that sent it fails", () => {
    const plan = `version: 1
events:
  - id: meta-purchase
    platform: meta
    name: Purchase
    on: { step: place_order }
    params:
      currency: SAR
`;
    const result = resultOf(
      judge(plan, [...WALK, order([meta("Purchase")])], "declined"),
      "tracking.meta-purchase",
    );
    expect(result.status).toBe("fail");
    expect(result.tracking?.verdict).toBe("fail_sent_without_order");
  });

  it("gives an event that is marked server_side no result of its own: it stays out of reach", () => {
    const plan = PURCHASE_PLAN.replace("    on:", "    server_side: true\n    on:");
    const result = resultOf(
      judge(plan, [...WALK, order([])], "confirmed"),
      "tracking.ga4-purchase",
    );
    expect(result.status).toBe("could_not_test");
    expect(result.reason).toBe("server_side");
  });

  it("keeps refund out of reach with its reason as today", () => {
    const plan = PURCHASE_PLAN.replace("name: purchase", "name: refund");
    const result = resultOf(
      judge(plan, [...WALK, order([ga4("refund")])], "confirmed"),
      "tracking.ga4-purchase",
    );
    expect(result.status).toBe("could_not_test");
    expect(result.reason).toBe("not_reachable_order");
  });
});

describe("the other events of the plan", () => {
  it("judges an event of a walked step in its visit, as a run does", () => {
    const plan = `version: 1
events:
  - id: ga4-add-to-cart
    platform: ga4
    name: add_to_cart
    on: { step: add_to_cart }
    params:
      currency: SAR
`;
    const result = resultOf(
      judge(plan, [...WALK, order([])], "not_known"),
      "tracking.ga4-add-to-cart",
    );
    expect(result.status).toBe("pass");
  });

  it("judges an event sent after the handover on its details only: times and consent do not count", () => {
    const plan = `version: 1
events:
  - id: ga4-order-page
    platform: ga4
    name: begin_checkout
    on: { page: order_confirmation }
    times: 1
    consent: after
    params:
      currency: SAR
`;
    const result = resultOf(
      judge(plan, [...WALK, order([ga4("begin_checkout"), ga4("begin_checkout")])], "not_known"),
      "tracking.ga4-order-page",
    );
    expect(result.status).toBe("pass");
  });

  it("leaves out of the results an event with no occurrence and nothing sent after the handover", () => {
    const plan = `version: 1
events:
  - id: ga4-view-cart
    platform: ga4
    name: view_cart
    on: { page: cart }
    params:
      currency: SAR
`;
    const judgement = judge(plan, [...WALK, order([])], "confirmed");
    expect(judgement.results.some((result) => result.ruleId === "tracking.ga4-view-cart")).toBe(
      false,
    );
    expect(judgement.notInJourney).toBe(1);
  });
});

describe("the chains of the plan", () => {
  const CHAIN_PLAN = `${PURCHASE_PLAN}chains:
  - id: cart-to-order
    platform: ga4
    follows: journey
    starts: { event: add_to_cart }
    then: [purchase]
    carries: [currency]
    once: []
    severity: advice
`;

  it("counts a chain that names another journey, and judges no link of it", () => {
    const plan = CHAIN_PLAN.replace(
      "    severity: advice",
      "    journeys: [elsewhere]\n    severity: advice",
    );
    const judgement = judge(plan, [...WALK, order([])], "confirmed");
    expect(
      judgement.results.some((result) => result.ruleId.startsWith("tracking.cart-to-order")),
    ).toBe(false);
    expect(judgement.notInJourney).toBeGreaterThanOrEqual(1);
  });

  it("fails a link to the order's event when a declined payment sent it", () => {
    const result = resultOf(
      judge(
        CHAIN_PLAN,
        [...WALK, order([ga4("purchase", "SAR", "&ep.transaction_id=T-5")])],
        "declined",
      ),
      "tracking.cart-to-order.purchase",
    );
    expect(result.status).toBe("fail");
    expect(result.tracking?.verdict).toBe("fail_sent_without_order");
  });

  it("could not test a link to the order's event when nobody confirmed it and nothing was sent", () => {
    const result = resultOf(
      judge(CHAIN_PLAN, [...WALK, order([])], "not_known"),
      "tracking.cart-to-order.purchase",
    );
    expect(result.status).toBe("could_not_test");
    expect(result.reason).toBe("order_not_confirmed");
  });

  it("passes a link to the order's event when a declined payment sent nothing", () => {
    const result = resultOf(
      judge(CHAIN_PLAN, [...WALK, order([])], "declined"),
      "tracking.cart-to-order.purchase",
    );
    expect(result.status).toBe("pass");
  });
});

describe("the plan's place_order step", () => {
  it("gives the same results whether the plan says on: step place_order or on: page order_confirmation", () => {
    const byPage = PURCHASE_PLAN.replace("{ step: place_order }", "{ page: order_confirmation }");
    const specs = [...WALK, order([ga4("purchase", "SAR", "&ep.transaction_id=T-3")])];
    expect(judge(byPage, specs, "confirmed")).toEqual(judge(PURCHASE_PLAN, specs, "confirmed"));
  });

  it("keeps the order's event out of reach in a plain run, as not_reachable_order", () => {
    const plan = parseTrackingPlan("meyar.tracking.yaml", PURCHASE_PLAN);
    const reach = reachability(plan, PACK, [journey()], "web", { walked: true });
    expect(reach).toEqual([
      { id: "ga4-purchase", state: "out_of_reach", reason: "not_reachable_order" },
    ]);
  });

  it("names the order number and nothing else for the recorder to keep", () => {
    const plan = parseTrackingPlan("meyar.tracking.yaml", PURCHASE_PLAN);
    expect(watchedNames(plan, PACK, "ga4", "purchase")).toEqual(
      expect.arrayContaining(["order_id", "transaction_id"]),
    );
    expect(watchedNames(plan, PACK, "ga4", "add_to_cart")).not.toContain("order_id");
  });
});

describe("what the judge keeps and changes", () => {
  it("never writes an order number or an account into a result", () => {
    const planted = [
      ga4("purchase", "SAR", "&ep.transaction_id=PLANTED-ORDER-7431", "G-PLANTED-ACCOUNT"),
      ga4("purchase", "SAR", "&ep.transaction_id=PLANTED-ORDER-7432", "G-PLANTED-ACCOUNT"),
    ];
    const judgement = judge(PURCHASE_PLAN, [...WALK, order(planted)], "confirmed");
    const text = JSON.stringify(judgement);
    expect(text).not.toContain("PLANTED-ORDER-7431");
    expect(text).not.toContain("PLANTED-ORDER-7432");
    expect(text).not.toContain("G-PLANTED-ACCOUNT");
  });

  it("does not change its input", () => {
    const plan = parseTrackingPlan("meyar.tracking.yaml", PURCHASE_PLAN);
    const visits = deepFreeze(
      record(plan, [...WALK, order([ga4("purchase", "SAR", "&ep.transaction_id=T-4")])]),
    );
    const steps = deepFreeze([...WALKED]);
    const frozenPlan = deepFreeze(plan);
    expect(() =>
      judgeWatched({
        plan: frozenPlan,
        pack: PACK,
        profile: PROFILE,
        journey: journey(),
        scenario: "buy",
        visits,
        steps,
        orderStep: ORDER_STEP,
        pressed: [],
        measured: [],
        outcome: "declined",
      }),
    ).not.toThrow();
  });
});
