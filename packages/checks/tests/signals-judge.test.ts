import { describe, expect, it } from "vitest";
import { normalizeProfile } from "../src/profile.js";
import type { RuleResult } from "../src/run/types.js";
import { type JudgeInput, judgeTracking, type MeasuredElement } from "../src/signals/judge.js";
import { parseTrackingPlan, type Reachability } from "../src/signals/plan.js";
import type { VisitRecord } from "../src/signals/recorder.js";
import type { TrackingEndpoint, TrackingEvent } from "../src/signals/types.js";

const GA4: TrackingEndpoint = {
  id: "ga4",
  platform: "ga4",
  hosts: ["*.google-analytics.com"],
  paths: ["/g/collect"],
  format: "ga4",
};

const STORE_LOG: TrackingEndpoint = {
  id: "store_log",
  platform: "store",
  hosts: ["self"],
  paths: ["/_log"],
  format: "json",
};

const SCENARIO = "buy";

function sentEvent(
  name: string,
  params: Record<string, string | number> = {},
  extra: Partial<TrackingEvent> = {},
): TrackingEvent {
  return {
    platform: "ga4",
    endpoint: "ga4",
    name,
    atMs: 1,
    consentSignal: null,
    delivered: false,
    params,
    identifying: [],
    otherNames: [],
    ...extra,
  };
}

function visitOf(overrides: Partial<VisitRecord> = {}): VisitRecord {
  return {
    scenario: SCENARIO,
    step: 1,
    page: null,
    openedAtMs: 0,
    consent: "not_asked",
    recordable: true,
    calls: [],
    consoleErrors: 0,
    tracking: [],
    unreadable: {},
    dropped: { calls: 0, tracking: 0 },
    ...overrides,
  };
}

const CART_PLAN = `
version: 1
events:
  - id: ga4-add-to-cart
    platform: ga4
    name: add_to_cart
    on: { step: add_to_cart }
    params:
      currency: SAR
      value: { equals: product.price, within: 0.01 }
`;

const PRICE: MeasuredElement = {
  scenario: SCENARIO,
  step: 0,
  element: "product.price",
  observation: { state: "found", value: 57.5, readings: {} },
};

function input(planText: string, overrides: Partial<JudgeInput> = {}): JudgeInput {
  const plan = parseTrackingPlan("meyar.tracking.yaml", planText);
  return {
    plan,
    profile: normalizeProfile({ countries: ["SA"] }),
    endpoints: [GA4, STORE_LOG],
    reachability: plan.events.map((event): Reachability => ({ id: event.id, state: "ok" })),
    visits: [],
    steps: [
      { scenario: SCENARIO, index: 0, kind: "open" },
      { scenario: SCENARIO, index: 1, kind: "add_to_cart" },
    ],
    pressed: [],
    measured: [PRICE],
    constants: new Map(),
    ...overrides,
  };
}

/** The visit of the add_to_cart step, which is where the plan event is judged. */
function cartVisit(overrides: Partial<VisitRecord> = {}): VisitRecord {
  return visitOf({ step: 1, page: "cart", ...overrides });
}

function only(results: readonly RuleResult[]): RuleResult {
  expect(results).toHaveLength(1);
  return results[0] as RuleResult;
}

describe("verdict pass", () => {
  it("passes when the event is sent with every planned parameter, and carries the measured value", () => {
    const result = only(
      judgeTracking(
        input(CART_PLAN, {
          visits: [
            cartVisit({ tracking: [sentEvent("add_to_cart", { currency: "SAR", value: 57.5 })] }),
          ],
        }),
      ).results,
    );
    expect(result.ruleId).toBe("tracking.ga4-add-to-cart");
    expect(result.status).toBe("pass");
    expect(result.measured).toEqual({
      element: "tracking.ga4-add-to-cart",
      value: 1,
      as: "matches",
    });
    expect(result.expected).toEqual({ comparison: "equals", value: 1, tolerance: 0 });
    expect(result.tracking).toEqual({
      platform: "ga4",
      name: "add_to_cart",
      verdict: "pass",
      param: null,
      occurrences: { judged: 1, passed: 1 },
      decidedBy: { scenario: SCENARIO, step: 1 },
    });
  });

  it("passes a number compared with an expression, and reads the number sent", () => {
    const plan = `
version: 1
events:
  - id: ga4-value
    platform: ga4
    name: add_to_cart
    on: { step: add_to_cart }
    params:
      value: { equals: product.price, within: 0.01 }
`;
    const result = only(
      judgeTracking(
        input(plan, {
          visits: [cartVisit({ tracking: [sentEvent("add_to_cart", { value: 57.5 })] })],
        }),
      ).results,
    );
    expect(result.status).toBe("pass");
    expect(result.measured).toEqual({ element: "tracking.ga4-value", value: 57.5, as: "value" });
    expect(result.expected).toEqual({ comparison: "equals", value: 57.5, tolerance: 0.01 });
  });

  it("passes a present-only event with a present measure", () => {
    const plan = `
version: 1
events:
  - id: ga4-view
    platform: ga4
    name: view_item
    on: { page: product }
    params:
      items: present
`;
    const result = only(
      judgeTracking(
        input(plan, {
          visits: [
            visitOf({
              page: "product",
              step: 0,
              tracking: [sentEvent("view_item", { items: 2 })],
            }),
          ],
        }),
      ).results,
    );
    expect(result.status).toBe("pass");
    expect(result.measured).toEqual({ element: "tracking.ga4-view", value: 1, as: "present" });
  });
});

describe("verdict fail_not_sent", () => {
  it("fails when the step reached its page, the visit was recordable, the endpoint was readable and consent was as planned", () => {
    const result = only(judgeTracking(input(CART_PLAN, { visits: [cartVisit()] })).results);
    expect(result.status).toBe("fail");
    expect(result.reason).toBeNull();
    expect(result.measured).toEqual({ element: "tracking.ga4-add-to-cart", value: 0, as: "times" });
    expect(result.expected).toEqual({ comparison: "at_least", value: 1, tolerance: 0 });
    expect(result.tracking?.verdict).toBe("fail_not_sent");
    expect(result.tracking?.decidedBy).toEqual({ scenario: SCENARIO, step: 1 });
  });

  it("is could-not-test network_latched when the visit was not recordable", () => {
    const result = only(
      judgeTracking(input(CART_PLAN, { visits: [cartVisit({ recordable: false })] })).results,
    );
    expect(result.status).toBe("could_not_test");
    expect(result.reason).toBe("network_latched");
    expect(result.measured).toBeNull();
  });

  it("is could-not-test endpoint_unreadable when the platform's endpoint read a request it could not parse", () => {
    const result = only(
      judgeTracking(input(CART_PLAN, { visits: [cartVisit({ unreadable: { ga4: 1 } })] })).results,
    );
    expect(result.status).toBe("could_not_test");
    expect(result.reason).toBe("endpoint_unreadable");
  });

  it("is could-not-test signals_capped when the visit dropped tracking requests past the cap", () => {
    const result = only(
      judgeTracking(
        input(CART_PLAN, { visits: [cartVisit({ dropped: { calls: 0, tracking: 3 } })] }),
      ).results,
    );
    expect(result.reason).toBe("signals_capped");
  });
});

describe("verdict fail_param", () => {
  it("fails on a number outside the expression, with the number sent as measured", () => {
    const result = only(
      judgeTracking(
        input(CART_PLAN, {
          visits: [
            cartVisit({ tracking: [sentEvent("add_to_cart", { currency: "SAR", value: 50 })] }),
          ],
        }),
      ).results,
    );
    expect(result.status).toBe("fail");
    expect(result.measured).toEqual({
      element: "tracking.ga4-add-to-cart",
      value: 50,
      as: "value",
    });
    expect(result.expected).toEqual({ comparison: "equals", value: 57.5, tolerance: 0.01 });
    expect(result.tracking?.verdict).toBe("fail_param");
    expect(result.tracking?.param).toBe("value");
  });

  it("fails on a text value without putting the text into the result, and keeps it for signals.json", () => {
    const judgedOutput = judgeTracking(
      input(CART_PLAN, {
        visits: [
          cartVisit({ tracking: [sentEvent("add_to_cart", { currency: "USD", value: 57.5 })] }),
        ],
      }),
    );
    const result = only(judgedOutput.results);
    expect(result.status).toBe("fail");
    expect(result.measured).toEqual({
      element: "tracking.ga4-add-to-cart",
      value: 0,
      as: "matches",
    });
    expect(result.tracking?.param).toBe("currency");
    expect(JSON.stringify(result)).not.toContain("USD");
    expect(judgedOutput.storeText).toEqual([
      {
        ruleId: "tracking.ga4-add-to-cart",
        param: { name: "currency", sent: "USD", expected: "SAR" },
      },
    ]);
  });

  it("fails with present 0 on a parameter the store did not send", () => {
    const result = only(
      judgeTracking(
        input(CART_PLAN, {
          visits: [cartVisit({ tracking: [sentEvent("add_to_cart", { value: 57.5 })] })],
        }),
      ).results,
    );
    expect(result.status).toBe("fail");
    expect(result.tracking?.param).toBe("currency");
    expect(result.measured).toEqual({
      element: "tracking.ga4-add-to-cart",
      value: 0,
      as: "present",
    });
  });

  it("fails on an identifying parameter that is missing, reading presence", () => {
    const plan = `
version: 1
events:
  - id: ga4-ud
    platform: ga4
    name: purchase_ids
    on: { step: add_to_cart }
    params:
      uid: present
`;
    const result = only(
      judgeTracking(
        input(plan, {
          visits: [cartVisit({ tracking: [sentEvent("purchase_ids", {})] })],
        }),
      ).results,
    );
    expect(result.status).toBe("fail");
    expect(result.measured).toEqual({ element: "tracking.ga4-ud", value: 0, as: "present" });
  });

  it("passes an identifying parameter that is present, without its value", () => {
    const plan = `
version: 1
events:
  - id: ga4-ud
    platform: ga4
    name: purchase_ids
    on: { step: add_to_cart }
    params:
      uid: present
`;
    const judgedOutput = judgeTracking(
      input(plan, {
        visits: [
          cartVisit({ tracking: [sentEvent("purchase_ids", {}, { identifying: ["uid"] })] }),
        ],
      }),
    );
    expect(only(judgedOutput.results).status).toBe("pass");
    expect(judgedOutput.storeText).toEqual([]);
  });

  it("fails on a pattern and a type, reading matches", () => {
    const plan = `
version: 1
events:
  - id: ga4-search
    platform: ga4
    name: search
    on: { step: add_to_cart }
    params:
      search_term: { pattern: "^\\\\S+$" }
      items: { type: list }
`;
    const result = only(
      judgeTracking(
        input(plan, {
          visits: [
            cartVisit({
              tracking: [sentEvent("search", { search_term: "two words" }, { otherNames: [] })],
            }),
          ],
        }),
      ).results,
    );
    expect(result.status).toBe("fail");
    expect(result.measured?.as).toBe("matches");
  });
});

describe("verdict fail_times", () => {
  it("fails when a once event is sent twice, with the count sent as measured", () => {
    const plan = CART_PLAN.replace("    params:", "    times: once\n    params:");
    const event = sentEvent("add_to_cart", { currency: "SAR", value: 57.5 });
    const result = only(
      judgeTracking(input(plan, { visits: [cartVisit({ tracking: [event, event] })] })).results,
    );
    expect(result.status).toBe("fail");
    expect(result.measured).toEqual({ element: "tracking.ga4-add-to-cart", value: 2, as: "times" });
    expect(result.expected).toEqual({ comparison: "equals", value: 1, tolerance: 0 });
    expect(result.tracking?.verdict).toBe("fail_times");
  });

  it("passes a once event sent exactly once", () => {
    const plan = CART_PLAN.replace("    params:", "    times: once\n    params:");
    const event = sentEvent("add_to_cart", { currency: "SAR", value: 57.5 });
    const result = only(
      judgeTracking(input(plan, { visits: [cartVisit({ tracking: [event] })] })).results,
    );
    expect(result.status).toBe("pass");
  });
});

describe("consent, consent: after", () => {
  const AFTER_PLAN = CART_PLAN.replace("    params:", "    consent: after\n    params:");
  const SENT = sentEvent("add_to_cart", { currency: "SAR", value: 57.5 });

  it("fails when the event is sent before consent in a journey whose later consent step pressed the banner", () => {
    const result = only(
      judgeTracking(
        input(AFTER_PLAN, {
          visits: [cartVisit({ consent: "not_asked", tracking: [SENT] })],
          pressed: [{ scenario: SCENARIO, step: 2 }],
        }),
      ).results,
    );
    expect(result.status).toBe("fail");
    expect(result.measured).toEqual({
      element: "tracking.ga4-add-to-cart",
      value: 1,
      as: "before_consent",
    });
    expect(result.expected).toEqual({ comparison: "equals", value: 0, tolerance: 0 });
    expect(result.tracking?.verdict).toBe("fail_before_consent");
  });

  it("passes when the event is not sent before consent in a journey that pressed the banner", () => {
    const result = only(
      judgeTracking(
        input(AFTER_PLAN, {
          visits: [cartVisit({ consent: "not_asked" })],
          pressed: [{ scenario: SCENARIO, step: 2 }],
        }),
      ).results,
    );
    expect(result.status).toBe("pass");
    expect(result.measured).toEqual({
      element: "tracking.ga4-add-to-cart",
      value: 0,
      as: "before_consent",
    });
  });

  it("judges on parameters only in a journey with no consent step", () => {
    const judgedOutput = judgeTracking(
      input(AFTER_PLAN, {
        visits: [cartVisit({ consent: "not_asked", tracking: [SENT] })],
        pressed: [],
      }),
    );
    const result = only(judgedOutput.results);
    expect(result.status).toBe("pass");
    expect(result.tracking?.verdict).toBe("pass");
  });

  it("judges on parameters only when the consent step found no banner, never a before-consent fail", () => {
    const result = only(
      judgeTracking(
        input(AFTER_PLAN, {
          visits: [cartVisit({ consent: "no_banner", tracking: [SENT] })],
          pressed: [],
        }),
      ).results,
    );
    expect(result.status).toBe("pass");
    expect(result.tracking?.verdict).toBe("pass");
  });

  it("is could-not-test consent_not_given when not sent in a journey with no pressed banner", () => {
    const result = only(
      judgeTracking(
        input(AFTER_PLAN, { visits: [cartVisit({ consent: "not_asked" })], pressed: [] }),
      ).results,
    );
    expect(result.status).toBe("could_not_test");
    expect(result.reason).toBe("consent_not_given");
  });

  it("judges a send on a visit that already has consent on its parameters, never as before consent", () => {
    const result = only(
      judgeTracking(
        input(AFTER_PLAN, {
          visits: [cartVisit({ consent: "given", tracking: [SENT] })],
          pressed: [{ scenario: SCENARIO, step: 0 }],
        }),
      ).results,
    );
    expect(result.status).toBe("pass");
    expect(result.tracking?.verdict).toBe("pass");
  });

  it("does not count a send on a visit after the press as before consent", () => {
    const PAGE_PLAN = AFTER_PLAN.replace("on: { step: add_to_cart }", "on: { page: cart }");
    const result = only(
      judgeTracking(
        input(PAGE_PLAN, {
          visits: [cartVisit({ consent: "not_asked", step: 3, tracking: [SENT] })],
          pressed: [{ scenario: SCENARIO, step: 2 }],
        }),
      ).results,
    );
    expect(result.status).toBe("pass");
    expect(result.tracking?.verdict).toBe("pass");
  });

  it("does not run the before-consent check when the reachability says consent is not checked", () => {
    const plan = parseTrackingPlan("meyar.tracking.yaml", AFTER_PLAN);
    const result = only(
      judgeTracking(
        input(AFTER_PLAN, {
          visits: [cartVisit({ consent: "not_asked", tracking: [SENT] })],
          pressed: [{ scenario: SCENARIO, step: 2 }],
          reachability: [{ id: plan.events[0]?.id ?? "", state: "ok", consentCheck: false }],
        }),
      ).results,
    );
    expect(result.status).toBe("pass");
  });
});

describe("occurrences and applicability", () => {
  it("is not applicable when applies_to excludes the profile", () => {
    const plan = CART_PLAN.replace(
      "    params:",
      "    applies_to: { countries: [AE] }\n    params:",
    );
    const result = only(judgeTracking(input(plan, { visits: [cartVisit()] })).results);
    expect(result.status).toBe("not_applicable");
    expect(result.reason).toBe("not_in_profile");
    expect(result.tracking?.occurrences).toEqual({ judged: 0, passed: 0 });
  });

  it("is could-not-test with the reachability reason when the event is out of reach", () => {
    const plan = parseTrackingPlan("meyar.tracking.yaml", CART_PLAN);
    const result = only(
      judgeTracking(
        input(CART_PLAN, {
          reachability: [
            { id: plan.events[0]?.id ?? "", state: "out_of_reach", reason: "server_side" },
          ],
          visits: [cartVisit()],
        }),
      ).results,
    );
    expect(result.status).toBe("could_not_test");
    expect(result.reason).toBe("server_side");
  });

  it("is could-not-test no_occurrence when no visit matches the event's on", () => {
    const result = only(
      judgeTracking(input(CART_PLAN, { visits: [visitOf({ step: 0, page: "home" })] })).results,
    );
    expect(result.status).toBe("could_not_test");
    expect(result.reason).toBe("no_occurrence");
  });

  it("matches on.page against the page of a visit", () => {
    const plan = `
version: 1
events:
  - id: ga4-view
    platform: ga4
    name: view_item
    on: { page: product }
`;
    const result = only(
      judgeTracking(
        input(plan, {
          visits: [visitOf({ step: 0, page: "product", tracking: [sentEvent("view_item")] })],
        }),
      ).results,
    );
    expect(result.status).toBe("pass");
  });

  it("a fail in one occurrence decides the result even when another occurrence passes", () => {
    const passing = sentEvent("add_to_cart", { currency: "SAR", value: 57.5 });
    const failing = sentEvent("add_to_cart", { currency: "SAR", value: 10 });
    const result = only(
      judgeTracking(
        input(CART_PLAN, {
          visits: [
            cartVisit({ scenario: "buy", tracking: [passing] }),
            cartVisit({ scenario: "gift", tracking: [failing] }),
          ],
          steps: [
            { scenario: "buy", index: 1, kind: "add_to_cart" },
            { scenario: "gift", index: 1, kind: "add_to_cart" },
          ],
          measured: [{ ...PRICE, scenario: "gift" }, PRICE],
        }),
      ).results,
    );
    expect(result.status).toBe("fail");
    expect(result.tracking?.occurrences).toEqual({ judged: 2, passed: 1 });
    expect(result.tracking?.decidedBy).toEqual({ scenario: "gift", step: 1 });
  });
});

describe("expressions over measured elements", () => {
  it("is map_stale when an expression's element is stale on the visit", () => {
    const result = only(
      judgeTracking(
        input(CART_PLAN, {
          visits: [
            cartVisit({ tracking: [sentEvent("add_to_cart", { currency: "SAR", value: 57.5 })] }),
          ],
          measured: [
            {
              scenario: SCENARIO,
              step: 0,
              element: "product.price",
              observation: { state: "stale", why: "element_not_found" },
            },
          ],
        }),
      ).results,
    );
    expect(result.status).toBe("map_stale");
    expect(result.reason).toBe("element_not_found");
    expect(result.elements).toEqual(["product.price"]);
  });

  it("uses a pack constant when no journey measured the name", () => {
    const plan = CART_PLAN.replace("product.price", "shipping.fee");
    const result = only(
      judgeTracking(
        input(plan, {
          visits: [
            cartVisit({ tracking: [sentEvent("add_to_cart", { currency: "SAR", value: 15 })] }),
          ],
          measured: [],
          constants: new Map([["shipping.fee", 15]]),
        }),
      ).results,
    );
    expect(result.status).toBe("pass");
  });

  it("is could-not-test page_not_reached when the element was not measured before the visit", () => {
    const result = only(
      judgeTracking(
        input(CART_PLAN, {
          visits: [
            cartVisit({ tracking: [sentEvent("add_to_cart", { currency: "SAR", value: 57.5 })] }),
          ],
          measured: [{ ...PRICE, step: 5 }],
        }),
      ).results,
    );
    expect(result.status).toBe("could_not_test");
    expect(result.reason).toBe("page_not_reached");
  });

  it("compares with at_least, reading the number sent", () => {
    const plan = `
version: 1
events:
  - id: ga4-cart-total
    platform: ga4
    name: add_to_cart
    on: { step: add_to_cart }
    params:
      value: { at_least: product.price }
`;
    const result = only(
      judgeTracking(
        input(plan, {
          visits: [cartVisit({ tracking: [sentEvent("add_to_cart", { value: 50 })] })],
        }),
      ).results,
    );
    expect(result.status).toBe("fail");
    expect(result.expected).toEqual({ comparison: "at_least", value: 57.5, tolerance: 0 });
    expect(result.measured).toEqual({ element: "tracking.ga4-cart-total", value: 50, as: "value" });
  });
});

describe("the result carries no store text", () => {
  it("keeps a planted search term out of the results and in signals only", () => {
    const plan = `
version: 1
events:
  - id: store-search
    endpoint: store_log
    name: search
    on: { step: add_to_cart }
    params:
      query: { pattern: "^\\\\d+$" }
`;
    const judgedOutput = judgeTracking(
      input(plan, {
        visits: [
          cartVisit({
            tracking: [
              sentEvent(
                "search",
                { query: "SECRET-TERM" },
                { endpoint: "store_log", platform: "store" },
              ),
            ],
          }),
        ],
      }),
    );
    expect(JSON.stringify(judgedOutput.results)).not.toContain("SECRET-TERM");
    expect(judgedOutput.storeText).toEqual([
      {
        ruleId: "tracking.store-search",
        param: { name: "query", sent: "SECRET-TERM", expected: "^\\d+$" },
      },
    ]);
  });
});

describe("a step that was not done (spec 010, FR-039)", () => {
  const STOPPED = [
    { reason: "not_mapped", element: "search.input" },
    { reason: "blocked_by_safety", element: "product.add_to_cart" },
    { reason: "step_failed", element: null },
    { reason: "blocked_by_wall", element: null },
    { reason: "time_cap", element: null },
  ] as const;

  for (const { reason, element } of STOPPED) {
    it(`is could-not-test, never not sent, when the step ended with ${reason}`, () => {
      const stoppedAt = { scenario: SCENARIO, step: 1, verb: "add_to_cart", element, reason };
      const result = only(
        judgeTracking(
          input(CART_PLAN, {
            // The visit opens before the step runs, so it is there with nothing in it.
            visits: [visitOf({ step: 1 })],
            steps: [
              { scenario: SCENARIO, index: 0, kind: "open", page: "product" },
              { scenario: SCENARIO, index: 1, kind: "add_to_cart", page: "cart", stoppedAt },
            ],
          }),
        ).results,
      );
      expect(result.status).toBe("could_not_test");
      expect(result.reason).toBe("step_not_reached");
      expect(result.measured).toBeNull();
      expect(result.elements).toEqual(element === null ? [] : [element]);
      expect(result.scenario).toBe(SCENARIO);
      expect(result.tracking?.stoppedAt).toEqual(stoppedAt);
    });
  }

  it("names the step that stopped the journey for an event on a later page", () => {
    const stoppedAt = {
      scenario: SCENARIO,
      step: 0,
      verb: "open",
      element: null,
      reason: "page_not_reached",
    } as const;
    const result = only(
      judgeTracking(
        input(CART_PLAN.replace("{ step: add_to_cart }", "{ page: cart }"), {
          visits: [visitOf({ step: 0 })],
          steps: [
            { scenario: SCENARIO, index: 0, kind: "open", page: "product", stoppedAt },
            { scenario: SCENARIO, index: 1, kind: "add_to_cart", page: "cart", stoppedAt },
          ],
        }),
      ).results,
    );
    expect(result.reason).toBe("step_not_reached");
    expect(result.tracking?.stoppedAt?.step).toBe(0);
  });

  it("leaves the verdict to a journey whose step was done", () => {
    const sent = sentEvent("add_to_cart", { currency: "SAR", value: 57.5 });
    const result = only(
      judgeTracking(
        input(CART_PLAN, {
          visits: [visitOf({ scenario: "other", step: 1 }), cartVisit({ tracking: [sent] })],
          steps: [
            {
              scenario: "other",
              index: 1,
              kind: "add_to_cart",
              stoppedAt: {
                scenario: "other",
                step: 1,
                verb: "add_to_cart",
                element: null,
                reason: "step_failed",
              },
            },
            { scenario: SCENARIO, index: 1, kind: "add_to_cart" },
          ],
        }),
      ).results,
    );
    expect(result.status).toBe("pass");
    expect(result.tracking?.occurrences).toEqual({ judged: 1, passed: 1 });
  });

  it("still fails a step that was done and sent nothing", () => {
    const result = only(judgeTracking(input(CART_PLAN, { visits: [cartVisit()] })).results);
    expect(result.tracking?.verdict).toBe("fail_not_sent");
  });
});

describe("an element of the plan that the map has no place for", () => {
  for (const reason of ["not_mapped", "confirmed_absent"] as const) {
    it(`is could-not-test ${reason}, with the element named`, () => {
      const sent = sentEvent("add_to_cart", { currency: "SAR", value: 57.5 });
      const result = only(
        judgeTracking(
          input(CART_PLAN, {
            visits: [cartVisit({ tracking: [sent] })],
            measured: [],
            unplaced: new Map([["product.price", reason]]),
          }),
        ).results,
      );
      expect([result.status, result.reason]).toEqual(["could_not_test", reason]);
      expect(result.elements).toEqual(["product.price"]);
    });
  }
});

// Spec 010, T035: an event that goes to two accounts is one send to each, not a double.
describe("verdict fail_times with two accounts (T035)", () => {
  const plan = CART_PLAN.replace("    params:", "    times: once\n    params:");
  const params = { currency: "SAR", value: 57.5 };

  it("passes a once event that each of two accounts received once", () => {
    const tracking = [
      sentEvent("add_to_cart", params, { account: "G-ACCOUNTA" }),
      sentEvent("add_to_cart", params, { account: "G-ACCOUNTB" }),
    ];
    const result = only(judgeTracking(input(plan, { visits: [cartVisit({ tracking })] })).results);
    expect(result.status).toBe("pass");
    expect(result.tracking?.verdict).toBe("pass");
  });

  it("fails when one account received the event twice, with that account's count as measured", () => {
    const tracking = [
      sentEvent("add_to_cart", params, { account: "G-ACCOUNTA" }),
      sentEvent("add_to_cart", params, { account: "G-ACCOUNTB" }),
      sentEvent("add_to_cart", params, { account: "G-ACCOUNTB" }),
    ];
    const result = only(judgeTracking(input(plan, { visits: [cartVisit({ tracking })] })).results);
    expect(result.status).toBe("fail");
    expect(result.tracking?.verdict).toBe("fail_times");
    expect(result.measured).toEqual({ element: "tracking.ga4-add-to-cart", value: 2, as: "times" });
  });

  it("counts events with no account as one nameless account, as before", () => {
    const tracking = [sentEvent("add_to_cart", params), sentEvent("add_to_cart", params)];
    const result = only(judgeTracking(input(plan, { visits: [cartVisit({ tracking })] })).results);
    expect(result.status).toBe("fail");
    expect(result.measured).toEqual({ element: "tracking.ga4-add-to-cart", value: 2, as: "times" });
  });

  it("does not let a second account's send make a once event fail when no account got two", () => {
    const tracking = [
      sentEvent("add_to_cart", params, { account: "G-ACCOUNTA" }),
      sentEvent("add_to_cart", params),
    ];
    const result = only(judgeTracking(input(plan, { visits: [cartVisit({ tracking })] })).results);
    expect(result.status).toBe("pass");
  });
});

// Spec 010, T036 (FR-041, FR-046): the number of accounts a deciding occurrence went to, and a page no journey opens.
describe("the number of accounts of the deciding occurrence (T036)", () => {
  const plan = CART_PLAN.replace("    params:", "    times: once\n    params:");
  const params = { currency: "SAR", value: 57.5 };

  it("says how many accounts received the event when more than one did, and never which", () => {
    const tracking = [
      sentEvent("add_to_cart", params, { account: "G-SECRETA" }),
      sentEvent("add_to_cart", params, { account: "G-SECRETB" }),
    ];
    const result = only(judgeTracking(input(plan, { visits: [cartVisit({ tracking })] })).results);
    expect(result.tracking?.accounts).toBe(2);
    expect(JSON.stringify(result)).not.toContain("G-SECRET");
  });

  it("counts a nameless account as one, and leaves the number out for one account", () => {
    const tracking = [sentEvent("add_to_cart", params, { account: "G-SECRETA" })];
    const result = only(judgeTracking(input(plan, { visits: [cartVisit({ tracking })] })).results);
    expect(result.tracking).not.toHaveProperty("accounts");
    const none = only(
      judgeTracking(
        input(plan, { visits: [cartVisit({ tracking: [sentEvent("add_to_cart", params)] })] }),
      ).results,
    );
    expect(none.tracking).not.toHaveProperty("accounts");
  });

  it("counts the accounts of the occurrence that decided the verdict", () => {
    const tracking = [
      sentEvent("add_to_cart", params, { account: "G-SECRETA" }),
      sentEvent("add_to_cart", params, { account: "G-SECRETB" }),
      sentEvent("add_to_cart", params, { account: "G-SECRETC" }),
    ];
    const result = only(judgeTracking(input(plan, { visits: [cartVisit({ tracking })] })).results);
    expect(result.status).toBe("pass");
    expect(result.tracking?.accounts).toBe(3);
  });
});

describe("a page the pack knows but no approved journey opens (T036, FR-046)", () => {
  const plan = `
version: 1
events:
  - id: ga4-checkout
    platform: ga4
    name: begin_checkout
    on: { page: checkout }
    params:
      currency: SAR
`;

  it("is could-not-test with no_occurrence, never a fail, even with a send on another page", () => {
    const sent = sentEvent("begin_checkout", { currency: "USD" });
    const result = only(
      judgeTracking(
        input(plan, {
          visits: [visitOf({ step: 1, page: "cart", tracking: [sent] })],
          reachability: [{ id: "ga4-checkout", state: "out_of_reach", reason: "no_occurrence" }],
        }),
      ).results,
    );
    expect([result.status, result.reason]).toEqual(["could_not_test", "no_occurrence"]);
    expect(result.tracking?.verdict).toBeNull();
  });
});

// Spec 010, T076: a product block judges every product of the event, or one with `any`, and names the place and the field.
const PRODUCT_PLAN = (extra: string) => `
version: 1
events:
  - id: ga4-add-to-cart
    platform: ga4
    name: add_to_cart
    on: { step: add_to_cart }
    params:
      items:
${extra}
`;

function judgeProducts(plan: string, items: readonly Record<string, string>[] | null) {
  const extra: Partial<TrackingEvent> = items === null ? {} : { params: { items } };
  return judgeTracking(
    input(plan, {
      visits: [cartVisit({ tracking: [sentEvent("add_to_cart", {}, extra)] })],
    }),
  );
}

function productsCheck(plan: string, items: readonly Record<string, string>[] | null): RuleResult {
  return only(judgeProducts(plan, items).results);
}

describe("a product block (T076)", () => {
  const EACH = `        each:
          item_id: present
          search_term: coffee`;

  it("passes when every product holds the planned fields, and a search word is judged in memory", () => {
    const result = productsCheck(PRODUCT_PLAN(EACH), [
      { item_id: "A", search_term: "coffee" },
      { item_id: "B", search_term: "coffee" },
    ]);
    expect(result.status).toBe("pass");
  });

  it("fails on the product's place and field, and never prints the value", () => {
    const result = productsCheck(PRODUCT_PLAN(EACH), [
      { item_id: "A", search_term: "coffee" },
      { item_id: "B", search_term: "secret-word" },
    ]);
    expect(result.status).toBe("fail");
    expect(result.tracking?.verdict).toBe("fail_param");
    expect(result.tracking?.param).toBe("items.2.search_term");
    expect(JSON.stringify(result)).not.toContain("secret-word");
  });

  it("puts the shopper's word in no finding either, since findings are written to signals.json", () => {
    const judged = judgeProducts(PRODUCT_PLAN(EACH), [
      { item_id: "A", search_term: "secret-word" },
    ]);
    expect(JSON.stringify(judged)).not.toContain("secret-word");
  });

  it("with any: true passes when one product holds the fields, and fails when none does", () => {
    const any = `        any: true\n${EACH}`;
    expect(
      productsCheck(PRODUCT_PLAN(any), [
        { item_id: "A", search_term: "tea" },
        { item_id: "B", search_term: "coffee" },
      ]).status,
    ).toBe("pass");
    const none = productsCheck(PRODUCT_PLAN(any), [
      { item_id: "A", search_term: "tea" },
      { item_id: "B", search_term: "milk" },
    ]);
    expect(none.status).toBe("fail");
    expect(none.tracking?.param).toBe("items.1.search_term");
  });

  it("fails when the event carries no products, as a missing items does", () => {
    const result = productsCheck(PRODUCT_PLAN(EACH), null);
    expect(result.status).toBe("fail");
    expect(result.tracking?.param).toBe("items");
  });

  it("counts an empty product field as absent, so present fails on it", () => {
    const result = productsCheck(
      PRODUCT_PLAN("        each:\n          item_id: present\n          user_id: present"),
      [{ item_id: "A", user_id: "" }],
    );
    expect(result.status).toBe("fail");
    expect(result.tracking?.param).toBe("items.1.user_id");
  });
});

describe("an event on a page and a step (T078)", () => {
  it("matches only the step of that kind that lands on the page", () => {
    const plan = parseTrackingPlan(
      "meyar.tracking.yaml",
      `version: 1\nevents:\n  - id: ga4-select-item\n    platform: ga4\n    name: select_item\n    on: { page: product, step: open_item }\n`,
    );
    const visits = [
      visitOf({
        scenario: SCENARIO,
        step: 1,
        page: "product",
        tracking: [sentEvent("select_item")],
      }),
      visitOf({ scenario: SCENARIO, step: 2, page: "product", tracking: [] }),
    ];
    const judged = judgeTracking({
      plan,
      profile: normalizeProfile({ countries: ["SA"] }),
      endpoints: [GA4, STORE_LOG],
      reachability: plan.events.map((event): Reachability => ({ id: event.id, state: "ok" })),
      visits,
      steps: [
        { scenario: SCENARIO, index: 1, kind: "open_item", page: "product" },
        { scenario: SCENARIO, index: 2, kind: "add_to_cart", page: "product" },
      ],
      pressed: [],
      measured: [],
      constants: new Map(),
    });
    const [result] = judged.results;
    expect(result?.status).toBe("pass");
    expect(result?.tracking?.occurrences).toEqual({ judged: 1, passed: 1 });
  });

  it("counts what the step's press sent from the page it left, as an event on the step alone does", () => {
    const plan = parseTrackingPlan(
      "meyar.tracking.yaml",
      `version: 1\nevents:\n  - id: ga4-add\n    platform: ga4\n    name: add_to_cart\n    on: { page: cart, step: add_to_cart }\n`,
    );
    // Pressed during step 1, so the request came from the product page that step 0 landed on.
    const pressed = { ...sentEvent("add_to_cart"), atMs: 25 };
    const visits = [
      visitOf({ step: 0, page: "product", openedAtMs: 10, tracking: [pressed] }),
      visitOf({ step: 1, page: "cart", openedAtMs: 20 }),
      visitOf({ step: 2, page: "checkout", openedAtMs: 30 }),
    ];
    const [result] = judgeTracking({
      plan,
      profile: normalizeProfile({ countries: ["SA"] }),
      endpoints: [GA4, STORE_LOG],
      reachability: plan.events.map((event): Reachability => ({ id: event.id, state: "ok" })),
      visits,
      steps: [
        { scenario: SCENARIO, index: 0, kind: "open", page: "product" },
        { scenario: SCENARIO, index: 1, kind: "add_to_cart", page: "cart" },
        { scenario: SCENARIO, index: 2, kind: "checkout", page: "checkout" },
      ],
      pressed: [],
      measured: [],
      constants: new Map(),
    }).results;
    expect(result).toMatchObject({ status: "pass", tracking: { verdict: "pass" } });
  });
});
