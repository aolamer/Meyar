import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import { TrackingPlanSchema } from "../src/signals/plan.js";
import {
  proposalYaml,
  proposePlan,
  seenFromSignals,
  type TrackingSeenFile,
} from "../src/signals/propose.js";

type SeenStep = TrackingSeenFile["steps"][number];

/** A made-up seen file: two steps on the product page, and one at the checkout step. */
const SEEN: TrackingSeenFile = {
  steps: [
    {
      scenario: "browse",
      step: 0,
      page: "product",
      kind: "open",
      events: [
        {
          platform: "ga4",
          endpoint: "ga4",
          name: "view_item",
          paramNames: ["currency", "value", "cid"],
          identifying: ["cid"],
        },
      ],
    },
    {
      scenario: "buy",
      step: 0,
      page: "product",
      kind: "open",
      events: [
        {
          platform: "ga4",
          endpoint: "ga4",
          name: "view_item",
          paramNames: ["value", "items", "em"],
          identifying: ["em"],
        },
      ],
    },
    {
      scenario: "buy",
      step: 2,
      page: null,
      kind: "checkout",
      events: [
        {
          platform: "ga4",
          endpoint: "ga4",
          name: "begin_checkout",
          paramNames: ["currency"],
          identifying: [],
        },
        {
          platform: "meta",
          endpoint: "meta",
          name: "Purchase",
          paramNames: ["value", "fbp"],
          identifying: ["fbp"],
        },
      ],
    },
  ],
};

describe("proposePlan: grouping", () => {
  it("makes one planned event per distinct platform, name and on, merging the parameter names seen", () => {
    const plan = proposePlan(SEEN);
    const viewItem = plan.events.find((event) => event.name === "view_item");
    expect(plan.events.filter((event) => event.name === "view_item")).toHaveLength(1);
    expect(viewItem?.params).toEqual({ currency: "present", items: "present", value: "present" });
  });

  it("gives each event a distinct page or step, and keeps the events the same name on different pages apart", () => {
    const seen: TrackingSeenFile = {
      steps: [
        { ...(SEEN.steps[0] as SeenStep), page: "product" },
        { ...(SEEN.steps[0] as SeenStep), step: 1, page: "cart", kind: "add_to_cart" },
      ],
    };
    const plan = proposePlan(seen);
    expect(plan.events.map((event) => event.on)).toEqual([{ page: "cart" }, { page: "product" }]);
  });
});

describe("proposePlan: on", () => {
  it("names the page of a visit that has one", () => {
    const plan = proposePlan(SEEN);
    const viewItem = plan.events.find((event) => event.name === "view_item");
    expect(viewItem?.on).toEqual({ page: "product" });
  });

  it("names the step kind of a visit with no page", () => {
    const plan = proposePlan(SEEN);
    const begin = plan.events.find((event) => event.name === "begin_checkout");
    expect(begin?.on).toEqual({ step: "checkout" });
  });

  it("leaves out a step whose page and kind both fit no plan rule", () => {
    const seen: TrackingSeenFile = {
      steps: [{ ...(SEEN.steps[2] as SeenStep), page: null, kind: "tap_map" }],
    };
    expect(proposePlan(seen).events).toEqual([]);
  });
});

describe("proposePlan: parameters and identifying names", () => {
  it("writes every non-identifying parameter name as present and no value", () => {
    const plan = proposePlan(SEEN);
    const purchase = plan.events.find((event) => event.name === "Purchase");
    expect(purchase?.params).toEqual({ value: "present" });
  });

  it("leaves out every identifying name, whether the event names it as identifying or the built-in list does", () => {
    const text = proposalYaml(proposePlan(SEEN));
    expect(text).not.toContain("cid");
    expect(text).not.toContain("em:");
    expect(text).not.toContain("fbp");
  });

  it("never carries a value from a signals file: its parameter values are dropped when it is read", () => {
    const signals = {
      steps: [
        {
          scenario: "buy",
          step: 0,
          calls: [],
          tracking: [
            {
              platform: "ga4",
              endpoint: "ga4",
              name: "purchase",
              params: { value: "SECRET-VALUE-123", currency: "SAR" },
              identifying: ["cid"],
              otherNames: ["items"],
              consent: null,
              delivered: false,
            },
          ],
          unreadable: [],
        },
      ],
      notice: "x",
      results: [],
    };
    const report = { steps: [{ scenario: "buy", index: 0, verb: "checkout" }] };
    const text = proposalYaml(proposePlan(seenFromSignals(signals, report)));
    expect(text).not.toContain("SECRET-VALUE-123");
    expect(text).not.toContain("SAR");
    expect(text).toContain("currency: present");
    expect(text).toContain("items: present");
  });
});

describe("proposePlan: ids", () => {
  it("makes each id lower-case and hyphenated from the platform and the name", () => {
    const plan = proposePlan(SEEN);
    const ids = plan.events.map((event) => event.id);
    expect(ids).toContain("ga4-view-item");
    expect(ids).toContain("meta-purchase");
    for (const id of ids) expect(id).toMatch(/^[a-z][a-z0-9-]*$/u);
  });

  it("makes ids unique in a stable order when two events would share one", () => {
    const seen: TrackingSeenFile = {
      steps: [
        { ...(SEEN.steps[0] as SeenStep), page: "product" },
        { ...(SEEN.steps[0] as SeenStep), step: 1, page: "cart", kind: "add_to_cart" },
      ],
    };
    const plan = proposePlan(seen);
    expect(plan.events.map((event) => event.id)).toEqual(["ga4-view-item", "ga4-view-item-2"]);
  });
});

describe("proposePlan: the output", () => {
  it("loads with the plan schema", () => {
    const text = proposalYaml(proposePlan(SEEN));
    expect(() => TrackingPlanSchema.parse(parse(text))).not.toThrow();
  });

  it("writes each event's on in full, with no YAML anchor or alias, even when events share it (T050)", () => {
    const plan = proposePlan(SEEN);
    const ons = plan.events.map((event) => event.on);
    // The precondition: two events hold the same on object, which YAML would otherwise write as &a1 and *a1.
    expect(ons.some((on, index) => ons.indexOf(on) !== index)).toBe(true);
    const text = proposalYaml(plan);
    expect(text).not.toMatch(/[&*]a\d/u);
    const events = (parse(text) as { events: { on: unknown }[] }).events;
    expect(events.every((event) => typeof event.on === "object" && event.on !== null)).toBe(true);
  });

  it("gives the same bytes on a second call", () => {
    const first = proposalYaml(proposePlan(SEEN));
    const second = proposalYaml(proposePlan(SEEN));
    expect(second).toBe(first);
  });

  it("opens with a header that says it is a proposal for the developer to edit and approve", () => {
    const text = proposalYaml(proposePlan(SEEN));
    expect(text.startsWith("# Proposed by `meyar tracking propose`")).toBe(true);
    expect(text).toContain("a proposal for you to edit and approve");
  });
});

// Spec 010, T036 (FR-048): a proposal writes a GA4 parameter under its documented name, even when a signals file
// written before the parser changed still holds the short one.
describe("proposePlan writes the documented names of GA4 parameters (T036)", () => {
  function seenWith(platform: string, paramNames: string[]): TrackingSeenFile {
    return {
      steps: [
        {
          scenario: "browse",
          step: 0,
          page: "product",
          kind: "open",
          events: [
            { platform, endpoint: platform, name: "page_view", paramNames, identifying: [] },
          ],
        },
      ],
    };
  }

  it("writes a short name of a ga4 event under its documented name", () => {
    const plan = proposePlan(seenWith("ga4", ["dl", "dt", "sid", "_et", "ul", "sct", "sr", "dr"]));
    expect(plan.events[0]?.params).toEqual({
      engagement_time_msec: "present",
      ga_session_id: "present",
      ga_session_number: "present",
      language: "present",
      page_location: "present",
      page_referrer: "present",
      page_title: "present",
      screen_resolution: "present",
    });
  });

  it("writes one entry when the same parameter is seen under both its forms", () => {
    const plan = proposePlan(seenWith("ga4", ["dl", "page_location"]));
    expect(plan.events[0]?.params).toEqual({ page_location: "present" });
  });

  it("keeps dl as it is on a platform other than ga4", () => {
    const plan = proposePlan(seenWith("meta", ["dl"]));
    expect(plan.events[0]?.params).toEqual({ dl: "present" });
  });

  it("still leaves out a name that is identifying, under either form", () => {
    const plan = proposePlan({
      steps: [
        {
          scenario: "browse",
          step: 0,
          page: "product",
          kind: "open",
          events: [
            {
              platform: "ga4",
              endpoint: "ga4",
              name: "page_view",
              paramNames: ["cid", "value"],
              identifying: ["cid"],
            },
          ],
        },
      ],
    });
    expect(plan.events[0]?.params).toEqual({ value: "present" });
  });
});
