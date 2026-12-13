import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { closestNames, editDistance } from "../src/closest.js";
import { FileError } from "../src/files.js";
import { type LoadedPack, loadPack } from "../src/pack/load.js";
import type { Platform } from "../src/profile.js";
import {
  type RawStep,
  type Scenario,
  type Step,
  scenarioHash,
  type Verb,
} from "../src/run/scenario.js";
import {
  chainReachability,
  loadTrackingPlan,
  type PlannedEvent,
  parseTrackingPlan,
  type Reachability,
  reachability,
  validatePlan,
} from "../src/signals/plan.js";

const REAL_PACK = path.resolve(import.meta.dirname, "../../../packs/sa-commerce");
const MAP_PAGES: ReadonlySet<string> = new Set(["product", "cart"]);
const created: string[] = [];
let pack: LoadedPack;

function realPack(): LoadedPack {
  pack ??= loadPack(REAL_PACK);
  return pack;
}

afterEach(() => {
  for (const dir of created.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

/** The 1-based line of the nth occurrence of a text in a plan. */
function lineOf(text: string, needle: string, occurrence = 1): number {
  let index = -1;
  for (let found = 0; found < occurrence; found += 1) {
    index = text.indexOf(needle, index + 1);
    if (index < 0) throw new Error(`${needle} not in the plan`);
  }
  return text.slice(0, index).split("\n").length;
}

/** The error a plan's text is refused with; fails the test when it is accepted. */
function refusal(text: string): FileError {
  try {
    parseTrackingPlan("meyar.tracking.yaml", text);
  } catch (error) {
    expect(error).toBeInstanceOf(FileError);
    return error as FileError;
  }
  throw new Error("the plan was accepted");
}

function plan(events: string, endpoints = ""): string {
  return `version: 1\n${endpoints}events:\n${events}`;
}

function step(
  verb: Verb | "consent",
  page: string | null = null,
  target: string | null = null,
): Step {
  return { verb: verb as Verb, target, page, variant: null };
}

/** A made-up journey. Approved by default, with the hash the developer's approval would carry. */
function journey(
  id: string,
  steps: readonly Step[],
  options: { approved?: boolean; platform?: Platform } = {},
): Scenario {
  const platform = options.platform ?? "web";
  const approval =
    options.approved === false
      ? null
      : { on: "2026-12-01", hash: scenarioHash(id, steps as RawStep[], platform) };
  return { id, title: id, from: null, steps, approval, platform };
}

const SHOP: Scenario[] = [
  journey("browse", [
    step("open", "product", "/product/example"),
    step("add_to_cart", "cart"),
    step("checkout", "checkout"),
  ]),
];

function event(text: string): PlannedEvent {
  return parseTrackingPlan("meyar.tracking.yaml", plan(text)).events[0] as PlannedEvent;
}

function problemsOf(text: string, scenarios: readonly Scenario[] = SHOP) {
  const parsed = parseTrackingPlan("meyar.tracking.yaml", text);
  return validatePlan(parsed, realPack(), MAP_PAGES, scenarios);
}

function reach(
  text: string,
  platform: Platform = "web",
  scenarios: readonly Scenario[] = SHOP,
): Reachability[] {
  return reachability(
    parseTrackingPlan("meyar.tracking.yaml", text),
    realPack(),
    scenarios,
    platform,
  );
}

describe("the plan's schema refuses a bad plan with its line", () => {
  const good = plan(`  - id: ga4-view
    platform: ga4
    name: view_item
    on: { page: product }
`);

  it("accepts a plan of the contract's shape", () => {
    expect(
      event(`  - id: ga4-view
    platform: ga4
    name: view_item
    on: { page: product }
    params:
      currency: SAR
      value: { equals: checkout.total, within: 0.01 }
      items: present
      ud[em]: present
`),
    ).toMatchObject({
      id: "ga4-view",
      platform: "ga4",
      endpoint: null,
      consent: "any",
      times: null,
    });
  });

  it("refuses a duplicate event id at the second event", () => {
    const text = plan(`  - id: ga4-view
    platform: ga4
    name: view_item
    on: { page: product }
  - id: ga4-view
    platform: ga4
    name: view_item
    on: { page: product }
`);
    const error = refusal(text);
    expect(error.line).toBe(lineOf(text, "- id: ga4-view", 2));
    expect(error.message).toContain("ga4-view");
  });

  it("refuses an event with both platform and endpoint", () => {
    const text = plan(`  - id: both
    platform: ga4
    endpoint: store_log
    name: view_item
    on: { page: product }
`);
    expect(refusal(text).line).toBe(lineOf(text, "- id: both"));
  });

  it("refuses an event id that is not lower-case words joined by hyphens", () => {
    const text = plan(`  - id: Bad_ID
    platform: ga4
    name: view_item
    on: { page: product }
`);
    expect(refusal(text).line).toBe(lineOf(text, "- id: Bad_ID"));
  });

  it("refuses a key the schema does not know", () => {
    const text = plan(`  - id: ga4-view
    platform: ga4
    name: view_item
    on: { page: product }
    colour: red
`);
    expect(refusal(text).line).toBe(lineOf(text, "- id: ga4-view"));
  });

  it("refuses an expression that does not parse, at the parameter's line", () => {
    const text = plan(`  - id: ga4-view
    platform: ga4
    name: view_item
    on: { page: product }
    params:
      value: { equals: "round(", within: 0.01 }
`);
    expect(refusal(text).line).toBe(lineOf(text, "value:"));
  });

  it("refuses a pattern that is not a regular expression", () => {
    const text = plan(`  - id: store-search
    endpoint: store_log
    name: search
    on: { step: search }
    params:
      query: { pattern: "(" }
`);
    expect(refusal(text).line).toBe(lineOf(text, "query:"));
  });

  it("refuses times above ten", () => {
    const text = plan(`  - id: ga4-view
    platform: ga4
    name: view_item
    on: { page: product }
    times: 11
`);
    expect(refusal(text).line).toBe(lineOf(text, "times:"));
  });

  it("refuses a step kind the engine does not know", () => {
    const text = plan(`  - id: ga4-view
    platform: ga4
    name: view_item
    on: { step: buy }
`);
    expect(refusal(text).line).toBe(lineOf(text, "on: { step: buy }"));
  });

  it("refuses a plan endpoint whose id repeats", () => {
    const endpoints = `endpoints:
  - id: store_log
    platform: store
    hosts: [self]
    paths: [/_storefront/client-log]
    format: json
    event_field: event
    params_field: data
  - id: store_log
    platform: store
    hosts: [self]
    paths: [/_storefront/client-log]
    format: json
    event_field: event
    params_field: data
`;
    const text = plan(
      `  - id: ga4-view
    platform: ga4
    name: view_item
    on: { page: product }
`,
      endpoints,
    );
    expect(refusal(text).line).toBe(lineOf(text, "- id: store_log", 2));
  });

  it("names the line of an event in the loaded plan, and of each parameter", () => {
    const text = plan(`  - id: ga4-view
    platform: ga4
    name: view_item
    on: { page: product }
    params:
      currency: SAR
      items: present
`);
    const parsed = parseTrackingPlan("meyar.tracking.yaml", text);
    expect(parsed.events[0]?.line).toBe(lineOf(text, "- id: ga4-view"));
    expect(parsed.events[0]?.paramLines.items).toBe(lineOf(text, "items:"));
    expect(parsed.events[0]?.params.currency).toEqual({ kind: "text", value: "SAR" });
    expect(parsed.events[0]?.params.items).toEqual({ kind: "present" });
  });

  it("reads a file, and names a file that cannot be read with line 0", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-plan-"));
    created.push(dir);
    const file = path.join(dir, "meyar.tracking.yaml");
    fs.writeFileSync(file, good);
    expect(loadTrackingPlan(file, []).events).toHaveLength(1);
    try {
      loadTrackingPlan(path.join(dir, "missing.yaml"), []);
      throw new Error("a missing file was read");
    } catch (error) {
      expect(error).toBeInstanceOf(FileError);
      expect((error as FileError).line).toBe(0);
    }
  });
});

describe("validatePlan checks the plan against the pack and the journeys", () => {
  it("accepts a plan the pack and the map support", () => {
    const text = plan(`  - id: ga4-view
    platform: ga4
    name: view_item
    on: { page: product }
    params:
      currency: SAR
      value: { equals: checkout.total, within: 0.01 }
      items: present
      ud[em]: present
`);
    expect(problemsOf(text)).toEqual([]);
  });

  it("refuses a platform the pack does not know, at the event's line", () => {
    const text = plan(`  - id: store-view
    platform: store
    name: view_item
    on: { page: product }
`);
    const [problem] = problemsOf(text);
    expect(problem).toMatchObject({
      eventId: "store-view",
      line: lineOf(text, "- id: store-view"),
    });
  });

  it("accepts firebase, which the pack's endpoints may not name", () => {
    const text = plan(`  - id: fb-view
    platform: firebase
    name: view_item
    on: { page: product }
`);
    expect(problemsOf(text)).toEqual([]);
  });

  it("accepts an endpoint the pack declares, named by its id", () => {
    const text = plan(`  - id: ga4-view
    endpoint: ga4
    name: view_item
    on: { page: product }
`);
    expect(problemsOf(text)).toEqual([]);
  });

  it("refuses an endpoint neither the plan nor the pack declares", () => {
    const text = plan(`  - id: store-search
    endpoint: store_log
    name: search
    on: { step: search }
`);
    expect(problemsOf(text)[0]).toMatchObject({
      eventId: "store-search",
      line: lineOf(text, "- id: store-search"),
    });
  });

  it("refuses a plan endpoint that repeats a pack endpoint id, with no event", () => {
    const text = `version: 1
endpoints:
  - id: ga4
    platform: store
    hosts: [self]
    paths: [/x]
    format: json
    event_field: event
    params_field: data
events:
  - id: ga4-view
    platform: ga4
    name: view_item
    on: { page: product }
`;
    expect(problemsOf(text)).toContainEqual({
      line: lineOf(text, "- id: ga4"),
      eventId: null,
      message: expect.stringContaining("ga4"),
    });
  });

  it("refuses an identifying parameter named with anything but present, at the parameter's line", () => {
    const text = plan(`  - id: meta-add
    platform: meta
    name: AddToCart
    on: { step: add_to_cart }
    params:
      ud[em]: { type: string }
`);
    const [problem] = problemsOf(text);
    expect(problem).toMatchObject({ eventId: "meta-add", line: lineOf(text, "ud[em]") });
  });

  it("accepts an identifying parameter named present", () => {
    const text = plan(`  - id: meta-add
    platform: meta
    name: AddToCart
    on: { step: add_to_cart }
    params:
      ud[em]: present
`);
    expect(problemsOf(text)).toEqual([]);
  });

  it("refuses an expression that names nothing in the pack, at the parameter's line", () => {
    const text = plan(`  - id: ga4-view
    platform: ga4
    name: view_item
    on: { page: product }
    params:
      value: { equals: product.prise, within: 0.01 }
`);
    const [problem] = problemsOf(text);
    expect(problem).toMatchObject({ eventId: "ga4-view", line: lineOf(text, "value:") });
    expect(problem?.message).toContain("product.prise");
  });

  it("refuses a page that is neither on the map nor opened by an approved journey", () => {
    const text = plan(`  - id: ga4-view
    platform: ga4
    name: view_item
    on: { page: wishlist }
`);
    expect(problemsOf(text)[0]).toMatchObject({
      eventId: "ga4-view",
      line: lineOf(text, "- id: ga4-view"),
    });
  });

  it("accepts a page only an approved journey opens, and not one an unapproved journey opens", () => {
    const text = plan(`  - id: ga4-view
    platform: ga4
    name: view_item
    on: { page: basket }
`);
    const basket = journey("basket", [step("open", "basket", "/basket")]);
    expect(problemsOf(text, [basket])).toEqual([]);
    expect(problemsOf(text, [{ ...basket, approval: null }])).toHaveLength(1);
  });
});

describe("reachability says which events the run can reach", () => {
  it("gives each out-of-reach code its own reason", () => {
    const text = plan(`  - id: a
    platform: ga4
    name: purchase
    on: { step: checkout }
  - id: b
    platform: ga4
    name: generate_lead
    on: { step: add_to_cart }
  - id: c
    platform: ga4
    name: login
    on: { step: open }
  - id: d
    platform: ga4
    name: view_item
    on: { page: product }
    server_side: true
  - id: e
    platform: meta
    name: AddToCart
    on: { step: search }
  - id: f
    platform: ga4
    name: view_item
    on: { page: product }
`);
    const reasons = reach(text).map((result) =>
      result.state === "out_of_reach" ? result.reason : result.state,
    );
    expect(reasons).toEqual([
      "not_reachable_order",
      "not_reachable_form",
      "not_reachable_sign_in",
      "server_side",
      "no_occurrence",
      "ok",
    ]);
  });

  it("gives platform_not_on_surface for firebase on the web, and for any other platform on an app", () => {
    const text = plan(`  - id: fb
    platform: firebase
    name: view_item
    on: { step: open }
  - id: ga
    platform: ga4
    name: view_item
    on: { step: open }
`);
    expect(reach(text, "web")).toEqual([
      { id: "fb", state: "out_of_reach", reason: "platform_not_on_surface" },
      { id: "ga", state: "ok" },
    ]);
    const android = [journey("app", [step("open", "product", "/p")], { platform: "android" })];
    expect(reach(text, "android", android)).toEqual([
      { id: "fb", state: "ok" },
      { id: "ga", state: "out_of_reach", reason: "platform_not_on_surface" },
    ]);
  });

  it("gives no_occurrence when no approved journey has the step or the page", () => {
    const text = plan(
      `  - id: search-event
    endpoint: store_log
    name: search
    on: { step: search }
  - id: page-event
    platform: ga4
    name: view_item
    on: { page: cart }
  - id: cart-event
    platform: ga4
    name: view_item
    on: { page: product }
`,
      `endpoints:
  - id: store_log
    platform: store
    hosts: [self]
    paths: [/_storefront/client-log]
    format: json
    event_field: event
    params_field: data
`,
    );
    const unapproved = [journey("browse", SHOP[0]?.steps ?? [], { approved: false })];
    expect(reach(text, "web", unapproved)).toEqual([
      { id: "search-event", state: "out_of_reach", reason: "no_occurrence" },
      { id: "page-event", state: "out_of_reach", reason: "no_occurrence" },
      { id: "cart-event", state: "out_of_reach", reason: "no_occurrence" },
    ]);
    // In a run the journeys are the ones walked, already approved where the run began (T051: the Android proof adds
    // its server's port to a link, which changes the fingerprint and not the journey).
    const walked = reachability(
      parseTrackingPlan("meyar.tracking.yaml", text),
      realPack(),
      unapproved,
      "web",
      { walked: true },
    );
    expect(walked.map((result) => result.state)).toEqual(
      reach(text, "web", SHOP.slice(0, 1)).map((result) => result.state),
    );
    expect(walked.some((result) => result.state === "ok")).toBe(true);
    expect(reach(text, "web", SHOP).map((result) => result.state)).toEqual([
      "out_of_reach",
      "ok",
      "ok",
    ]);
  });

  it("warns on consent: after when no approved journey has a consent step after its first step", () => {
    const text = plan(`  - id: ga4-add
    platform: ga4
    name: add_to_cart
    on: { step: add_to_cart }
    consent: after
`);
    expect(reach(text)).toEqual([{ id: "ga4-add", state: "ok", consentCheck: false }]);
  });

  it("does not warn on consent: after when a journey has a consent step after its first step", () => {
    const text = plan(`  - id: ga4-add
    platform: ga4
    name: add_to_cart
    on: { step: add_to_cart }
    consent: after
`);
    const withConsent = [
      journey("consented", [
        step("open", "product", "/product/example"),
        step("consent"),
        step("add_to_cart", "cart"),
      ]),
    ];
    expect(reach(text, "web", withConsent)).toEqual([{ id: "ga4-add", state: "ok" }]);
  });

  it("does not warn on consent: after when the only consent step is the first step", () => {
    const text = plan(`  - id: ga4-add
    platform: ga4
    name: add_to_cart
    on: { step: add_to_cart }
    consent: after
`);
    const firstOnly = [journey("first", [step("consent", "product"), step("add_to_cart", "cart")])];
    expect(reach(text, "web", firstOnly)).toEqual([
      { id: "ga4-add", state: "ok", consentCheck: false },
    ]);
  });
});

// Spec 010, T036 (FR-048): a GA4 plan may write a parameter's short name or its documented name.
describe("a GA4 plan reads the documented names of parameters (T036)", () => {
  it("reads dl as page_location, at the line of dl", () => {
    const text = plan(`  - id: ga4-view
    platform: ga4
    name: page_view
    on: { page: product }
    params:
      dl: present
`);
    const [event] = parseTrackingPlan("meyar.tracking.yaml", text).events;
    expect(Object.keys(event?.params ?? {})).toEqual(["page_location"]);
    expect(event?.paramLines.page_location).toBe(lineOf(text, "dl: present"));
    expect(problemsOf(text)).toEqual([]);
  });

  it("reads an old plan's dl the same as page_location, with the same expectation", () => {
    const short = parseTrackingPlan(
      "meyar.tracking.yaml",
      plan(`  - id: ga4-view
    platform: ga4
    name: page_view
    on: { page: product }
    params:
      dl: { pattern: "^https://" }
`),
    );
    const long = parseTrackingPlan(
      "meyar.tracking.yaml",
      plan(`  - id: ga4-view
    platform: ga4
    name: page_view
    on: { page: product }
    params:
      page_location: { pattern: "^https://" }
`),
    );
    expect(short.events[0]?.params).toEqual(long.events[0]?.params);
  });

  it("reads the short names of an endpoint the pack declares, when the event is ga4", () => {
    const text = plan(`  - id: ga4-view
    endpoint: ga4
    name: page_view
    on: { page: product }
    params:
      sid: present
      _et: { at_least: "0" }
`);
    const pack = realPack();
    const parsed = parseTrackingPlan("meyar.tracking.yaml", text, pack.tracking?.endpoints ?? []);
    expect(Object.keys(parsed.events[0]?.params ?? {}).sort()).toEqual([
      "engagement_time_msec",
      "ga_session_id",
    ]);
  });

  it("leaves dl as it is on a platform other than ga4", () => {
    const text = plan(`  - id: meta-view
    platform: meta
    name: ViewContent
    on: { page: product }
    params:
      dl: present
`);
    const [event] = parseTrackingPlan("meyar.tracking.yaml", text).events;
    expect(Object.keys(event?.params ?? {})).toEqual(["dl"]);
  });

  it("refuses a ga4 event that names one parameter in both forms, at the second form's line", () => {
    const text = plan(`  - id: ga4-view
    platform: ga4
    name: page_view
    on: { page: product }
    params:
      dl: present
      page_location: present
`);
    const error = refusal(text);
    expect(error.line).toBe(lineOf(text, "page_location: present"));
    expect(error.message).toContain("page_location");
    expect(error.message).toContain("dl");
  });
});

// Spec 010, T036 (FR-046): a page the pack knows, which no approved journey opens, is out of reach.
describe("a page the pack knows is out of reach, not a mistake (T036)", () => {
  it("accepts a page kind of the pack that no journey or map opens", () => {
    const text = plan(`  - id: ga4-checkout
    platform: ga4
    name: begin_checkout
    on: { page: checkout }
`);
    expect(problemsOf(text, [])).toEqual([]);
    expect(reach(text, "web", [])).toEqual([
      { id: "ga4-checkout", state: "out_of_reach", reason: "no_occurrence" },
    ]);
  });

  it("still refuses a page nobody knows, and names the closest known page", () => {
    const text = plan(`  - id: ga4-checkout
    platform: ga4
    name: begin_checkout
    on: { page: chekout }
`);
    const [problem] = problemsOf(text, []);
    expect(problem).toMatchObject({
      eventId: "ga4-checkout",
      line: lineOf(text, "- id: ga4-checkout"),
    });
    expect(problem?.message).toContain("chekout");
    expect(problem?.message).toContain("checkout");
  });

  it("names no close page when nothing is close", () => {
    const text = plan(`  - id: ga4-x
    platform: ga4
    name: page_view
    on: { page: zzqqxxyy }
`);
    const [problem] = problemsOf(text, []);
    expect(problem?.message).not.toContain("Closest");
  });

  it("names the closest expression name for an element that is not in the pack", () => {
    const text = plan(`  - id: ga4-view
    platform: ga4
    name: view_item
    on: { page: product }
    params:
      value: { equals: checkout.totl, within: 0.01 }
`);
    const [problem] = problemsOf(text);
    expect(problem?.message).toContain("checkout.totl");
    expect(problem?.message).toContain("checkout.total");
  });
});

// Spec 010, T036: the closest-names helper, which the plan's refusals use (closest.ts).
describe("closestNames offers only the close names (T036)", () => {
  it("offers the names within a third of the longer name, and at least two edits", () => {
    expect(closestNames("prodct", ["product", "cart", "checkout"])).toEqual(["product"]);
    expect(closestNames("ab", ["ac"])).toEqual(["ac"]);
  });

  it("offers nothing when no name is close", () => {
    expect(closestNames("zzzzzz", ["checkout", "cart"])).toEqual([]);
    expect(closestNames("wishlist", ["checkout"])).toEqual([]);
  });

  it("offers at most three names, the closest first", () => {
    const known = ["cart1", "cart2", "cart3", "cart4", "cart"];
    expect(closestNames("cart", known)).toEqual(["cart", "cart1", "cart2"]);
  });

  it("counts edits as Levenshtein distance", () => {
    expect(editDistance("kitten", "sitting")).toBe(3);
    expect(editDistance("", "abc")).toBe(3);
    expect(editDistance("same", "same")).toBe(0);
  });
});

// Spec 010, T076: the products of an event, held by an `each` block under `items` (or `contents` for Meta).
describe("the products of an event (T076)", () => {
  const PRODUCTS = `  - id: ga4-view
    platform: ga4
    name: view_item
    on: { page: product }
    params:
      items:
        each:
          item_id: present
          item_list_id: search_results
`;

  it("accepts an each block, with or without any", () => {
    expect(event(PRODUCTS.trimEnd())).toMatchObject({ id: "ga4-view" });
    expect(
      event(PRODUCTS.replace("      items:\n", "      items:\n        any: true\n").trimEnd()),
    ).toMatchObject({ id: "ga4-view" });
  });

  it("refuses an each block with no fields or with more than 20, with its line", () => {
    const none = refusal(
      plan(
        PRODUCTS.replace(
          "          item_id: present\n          item_list_id: search_results\n",
          "          {}\n",
        ),
      ),
    );
    expect(none.line).toBeGreaterThan(0);
    const many = Array.from({ length: 21 }, (_, n) => `          f${n}: present`).join("\n");
    const tooMany = refusal(
      plan(PRODUCTS.replace(/ {8}each:\n[\s\S]*$/, `        each:\n${many}\n`)),
    );
    expect(tooMany.line).toBeGreaterThan(0);
  });

  it("refuses an unknown key beside each, and an equals inside each", () => {
    const unknown = refusal(
      plan(
        PRODUCTS.replace(
          "        each:\n",
          "        every:\n          item_id: present\n        each:\n",
        ),
      ),
    );
    expect(unknown.line).toBeGreaterThan(0);
    const equals = refusal(
      plan(
        PRODUCTS.replace(
          "          item_list_id: search_results\n",
          "          item_list_id: { equals: checkout.total, within: 0.01 }\n",
        ),
      ),
    );
    expect(equals.line).toBeGreaterThan(0);
  });

  it("refuses a product block on a parameter that is not the product list", () => {
    const refused = refusal(plan(PRODUCTS.replace("      items:\n", "      search:\n")));
    expect(refused.line).toBeGreaterThan(0);
  });

  it("names an identifying product field that is not only present, with the parameter's line", () => {
    const text = plan(
      PRODUCTS.replace("          item_list_id: search_results\n", "          user_id: 42\n"),
    );
    const found = problemsOf(text);
    expect(found).toEqual([
      expect.objectContaining({
        eventId: "ga4-view",
        line: lineOf(text, "        each:"),
        message: expect.stringContaining("user_id is an identifying product field"),
      }),
    ]);
  });

  it("refuses a Meta event that writes its products as items, and takes contents for Meta", () => {
    const meta = (key: string) =>
      plan(`  - id: meta-view
    platform: meta
    name: ViewContent
    on: { page: product }
    params:
      ${key}:
        each:
          id: present
`);
    expect(problemsOf(meta("items")).map((problem) => problem.message)).toEqual([
      expect.stringContaining("write contents"),
    ]);
    expect(problemsOf(meta("contents"))).toEqual([]);
  });
});

/** Two events of the plan, the two chains read below name. */
const CHAIN_EVENTS = `  - id: ga4-add-to-cart
    platform: ga4
    name: add_to_cart
    on: { step: add_to_cart }
  - id: ga4-purchase
    platform: ga4
    name: purchase
    on: { page: checkout }
`;

/** A plan with the given chains after its events. */
function withChains(chains: string, events = CHAIN_EVENTS): string {
  return `version: 1\nevents:\n${events}chains:\n${chains}`;
}

const SEARCH_CHAIN = `  - id: bought-from-search
    platform: ga4
    follows: { product: item_id }
    starts: { event: select_item, where: { items.item_list_id: search_results } }
    then: [add_to_cart, purchase]
    carries: [items.item_list_id, items.search_term]
    once: [purchase]
    severity: blocker
`;

const BANNER_CHAIN = `  - id: banner-to-cart
    platform: ga4
    follows: journey
    starts: { event: select_promotion }
    then: [add_to_cart]
    carries: [{ from: promotion_id, to: items.promotion_id }]
`;

describe("chains in the tracking plan (T078)", () => {
  it("reads a chain with its follow, where, details and once", () => {
    const parsed = parseTrackingPlan("meyar.tracking.yaml", withChains(SEARCH_CHAIN));
    const [chain] = parsed.chains;
    expect(parsed.chains).toHaveLength(1);
    expect(chain?.id).toBe("bought-from-search");
    expect(chain?.line).toBe(lineOf(withChains(SEARCH_CHAIN), "- id: bought-from-search"));
    expect(chain?.follows).toEqual({ kind: "product", field: "item_id" });
    expect(chain?.starts.where).toEqual([
      {
        ref: { product: true, name: "item_list_id" },
        expect: { kind: "text", value: "search_results" },
      },
    ]);
    expect(chain?.carries[0]).toEqual({
      from: { product: true, name: "item_list_id" },
      to: { product: true, name: "item_list_id" },
    });
    expect(chain?.once).toEqual(["purchase"]);
    expect(chain?.severity).toBe("blocker");
  });

  it("reads a journey chain whose product is only its later event's", () => {
    const [chain] = parseTrackingPlan("meyar.tracking.yaml", withChains(BANNER_CHAIN)).chains;
    expect(chain?.follows).toEqual({ kind: "journey" });
    expect(chain?.carries).toEqual([
      {
        from: { product: false, name: "promotion_id" },
        to: { product: true, name: "promotion_id" },
      },
    ]);
  });

  it("keeps an empty list of chains when the file names none", () => {
    expect(parseTrackingPlan("meyar.tracking.yaml", plan(CHAIN_EVENTS)).chains).toEqual([]);
  });

  it("refuses an unknown field with its line", () => {
    const text = withChains(
      SEARCH_CHAIN.replace("severity: blocker", "severity: blocker\n    colour: red"),
    );
    expect(refusal(text).line).toBe(lineOf(text, "colour: red"));
  });

  it("refuses items. in a chain that follows the journey, except as the later name", () => {
    const refused = [
      "    starts: { event: select_promotion, where: { items.promotion_id: present } }\n    then: [add_to_cart]\n    carries: [promotion_id]\n",
      "    starts: { event: select_promotion }\n    then: [add_to_cart]\n    carries: [items.promotion_id]\n",
      "    starts: { event: select_promotion }\n    then: [add_to_cart]\n    carries: [{ from: items.promotion_id, to: promotion_id }]\n",
    ];
    for (const body of refused) {
      const text = withChains(`  - id: banner\n    platform: ga4\n    follows: journey\n${body}`);
      expect(refusal(text).message).toContain("follows the journey");
    }
    const allowed = withChains(BANNER_CHAIN);
    expect(() => parseTrackingPlan("meyar.tracking.yaml", allowed)).not.toThrow();
  });

  it("names the right product list of the platform: contents for Meta, items for GA4", () => {
    const meta = withChains(`  - id: meta-chain
    platform: meta
    follows: { product: id }
    starts: { event: ViewContent }
    then: [Purchase]
    carries: [items.id]
`);
    expect(refusal(meta).message).toContain("write contents.id");
    const ga4 = withChains(
      SEARCH_CHAIN.replace(
        "carries: [items.item_list_id, items.search_term]",
        "carries: [contents.search_term]",
      ),
    );
    expect(refusal(ga4).message).toContain("write items.search_term");
  });

  it("refuses an identifying name as a detail or as the followed field", () => {
    const detail = withChains(
      SEARCH_CHAIN.replace("carries: [items.item_list_id, items.search_term]", "carries: [email]"),
    );
    expect(refusal(detail).message).toContain("identifying");
    const followed = withChains(
      SEARCH_CHAIN.replace("follows: { product: item_id }", "follows: { product: fbp }"),
    );
    expect(refusal(followed).message).toContain("identifying");
  });

  it("refuses a detail carried twice and a once that names an event outside then", () => {
    const twice = withChains(SEARCH_CHAIN.replace("items.search_term]", "items.item_list_id]"));
    expect(refusal(twice).message).toContain("carried twice");
    const once = withChains(SEARCH_CHAIN.replace("once: [purchase]", "once: [select_item]"));
    expect(refusal(once).message).toContain("once names events of then only");
  });

  it("refuses a product carried to the event's own name in a chain that follows products", () => {
    const text = withChains(`  - id: basket
    platform: ga4
    follows: { products: item_id }
    starts: { event: begin_checkout }
    then: [purchase]
    carries: [{ from: items.item_list_id, to: item_list_id }]
`);
    expect(refusal(text).message).toContain("carries a product to a product");
  });

  it("refuses an event that is listed twice in then", () => {
    const text = withChains(
      SEARCH_CHAIN.replace("then: [add_to_cart, purchase]", "then: [purchase, purchase]"),
    );
    expect(refusal(text).message).toContain("listed twice");
  });

  it("refuses more than 20 chains and a chain whose id is an event's", () => {
    const many = Array.from({ length: 21 }, (_, index) =>
      BANNER_CHAIN.replace("banner-to-cart", `banner-${index}`),
    ).join("");
    expect(refusal(withChains(many)).message).toContain("at most 20");
    const clash = withChains(BANNER_CHAIN.replace("banner-to-cart", "ga4-purchase"));
    expect(refusal(clash).message).toContain("need different ids");
  });

  it("accepts an on step that names the page it lands on", () => {
    const text = plan(`  - id: ga4-open-item
    platform: ga4
    name: select_item
    on: { step: open_item, page: product }
`);
    const [event] = parseTrackingPlan("meyar.tracking.yaml", text).events;
    expect(event?.on).toEqual({ page: "product", step: "open_item" });
  });

  it("gives a server-side link out of reach for that reason, and a first event out of reach to every link", () => {
    const events = `${CHAIN_EVENTS}  - id: ga4-newsletter\n    platform: ga4\n    name: newsletter_signup\n    on: { page: checkout }\n    server_side: true\n`;
    const text = withChains(
      `  - id: signup-after-cart\n    platform: ga4\n    follows: journey\n    starts: { event: add_to_cart }\n    then: [newsletter_signup, purchase]\n    carries: [currency]\n`,
      events,
    );
    const links = chainReachability(
      parseTrackingPlan("meyar.tracking.yaml", text),
      realPack(),
      "web",
    );
    expect(links).toEqual([
      {
        id: "tracking.signup-after-cart.newsletter_signup",
        state: "out_of_reach",
        reason: "server_side",
      },
      {
        id: "tracking.signup-after-cart.purchase",
        state: "out_of_reach",
        reason: "not_reachable_order",
      },
    ]);
    const first = withChains(
      `  - id: signup-first\n    platform: ga4\n    follows: journey\n    starts: { event: newsletter_signup }\n    then: [add_to_cart]\n    carries: [currency]\n`,
      events,
    );
    expect(
      chainReachability(parseTrackingPlan("meyar.tracking.yaml", first), realPack(), "web"),
    ).toEqual([
      { id: "tracking.signup-first.add_to_cart", state: "out_of_reach", reason: "server_side" },
    ]);
  });

  it("names a journey that is not approved, as the chain's journeys", () => {
    const text = withChains(
      SEARCH_CHAIN.replace("    severity: blocker", "    journeys: [buyy]\n    severity: blocker"),
    );
    const parsed = parseTrackingPlan("meyar.tracking.yaml", text);
    const problems = validatePlan(parsed, realPack(), MAP_PAGES, [journey("buy", [step("open")])]);
    expect(problems.map((problem) => problem.message).join("\n")).toContain(
      "journey buyy is not an approved journey",
    );
  });

  it("says that a chain's journey is there but not approved, and the command that approves it", () => {
    const text = withChains(
      SEARCH_CHAIN.replace("    severity: blocker", "    journeys: [buy]\n    severity: blocker"),
    );
    const parsed = parseTrackingPlan("meyar.tracking.yaml", text);
    const unapproved = journey("buy", [step("open")], { approved: false });
    const problems = validatePlan(parsed, realPack(), MAP_PAGES, [unapproved]);
    expect(problems.map((problem) => problem.message).join("\n")).toContain(
      "journey buy is not approved. Read it, then run: meyar scenarios approve buy",
    );
  });
});
