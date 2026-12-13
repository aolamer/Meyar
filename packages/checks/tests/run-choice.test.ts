import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { MeyarMap } from "../src/map/schema.js";
import type { Area } from "../src/pack/areas.js";
import { type LoadedPack, type LoadedRule, loadPack } from "../src/pack/load.js";
import { normalizeProfile } from "../src/profile.js";
import {
  type ChoiceInput,
  choiceFromScope,
  choosable,
  isEmptyChoice,
  journeysNothingJudges,
  resolveChoice,
  watchedEvents,
} from "../src/run/choice.js";
import { runChecksWithSignals } from "../src/run/run.js";
import { type Scenario, scenarioHash } from "../src/run/scenario.js";
import { RunError } from "../src/scan/errors.js";
import type { PlannedChain, PlannedEvent, TrackingPlan } from "../src/signals/plan.js";
import { type Site, send, startSite } from "./test-servers.js";

/**
 * The choice (spec 010, T026): which rules are decided, which events judged and which journeys walked. A
 * small pack, map and journeys are built here from three real rules of the bundled pack, so each rule's
 * needs are the real ones.
 */

const PACK_DIR = path.resolve(import.meta.dirname, "../../../packs/sa-commerce");
const base = loadPack(PACK_DIR);

function ruleNamed(id: string): LoadedRule {
  const rule = base.rules.find((candidate) => candidate.id === id);
  if (rule === undefined) throw new Error(`the bundled pack has no rule ${id}`);
  return rule;
}

// catalogue.sort reads a browser element on the category page; signals.console-errors reads all traffic;
// trust.returns is read from the served page.
const SORT = ruleNamed("catalogue.sort");
const CONSOLE = ruleNamed("signals.console-errors");
const RETURNS = ruleNamed("trust.returns");

const AREAS: Area[] = [
  { id: "shop", title: { ar: "المتجر", en: "Shop" }, rules: ["catalogue"] },
  { id: "policy", title: { ar: "السياسات", en: "Policy" }, rules: ["trust"] },
];

const pack: LoadedPack = { ...base, rules: [SORT, CONSOLE, RETURNS], areas: AREAS };

const map: MeyarMap = {
  version: 1,
  elements: { "catalogue.prices": { page: "category", find: { css: "main" } } },
};

function step(
  verb: Scenario["steps"][number]["verb"],
  page: string | null,
): Scenario["steps"][number] {
  return { verb, target: null, page, variant: null };
}

const buy: Scenario = {
  id: "buy",
  title: "Buy",
  from: null,
  steps: [step("open", "category")],
  approval: null,
  platform: "web",
};

const checkout: Scenario = {
  id: "checkout-journey",
  title: "Checkout",
  from: null,
  steps: [step("open", "home"), step("checkout", "checkout")],
  approval: null,
  platform: "web",
};

const phoneOnly: Scenario = {
  id: "phone-only",
  title: "Phone",
  from: null,
  steps: [step("open", "category")],
  approval: null,
  platform: "android",
};

const unapproved: Scenario = { ...checkout, id: "unapproved", approval: null };

/** A journey with the approval its steps earn: the hash the approval writes for these steps. */
function approved(scenario: Scenario): Scenario {
  const hash = scenarioHash(
    scenario.id,
    scenario.steps,
    scenario.platform,
    scenario.language ?? null,
  );
  return { ...scenario, approval: { on: "2026-12-01", hash } };
}

const SCENARIOS = [approved(buy), approved(checkout), approved(phoneOnly), unapproved];

function plannedEvent(id: string, on: PlannedEvent["on"]): PlannedEvent {
  return {
    id,
    line: 1,
    platform: "ga4",
    endpoint: "analytics",
    name: id,
    on,
    params: {},
    paramLines: {},
    times: null,
    consent: "any",
    serverSide: false,
    severity: "advice",
    appliesTo: {
      countries: null,
      stages: null,
      flags: null,
      businessTypes: null,
      customerTypes: null,
      languages: null,
      paymentMethods: null,
      platforms: ["web"],
    },
    title: null,
  };
}

const PLAN: TrackingPlan = {
  file: "tracking.yaml",
  endpoints: [],
  endpointLines: [],
  events: [plannedEvent("page-view", { page: "category" })],
  chains: [],
};

const WEB = normalizeProfile({ countries: ["SA"] });
const ANDROID = normalizeProfile({ countries: ["SA"], platform: "android" });

function input(over: Partial<ChoiceInput> = {}): ChoiceInput {
  return { pack, profile: WEB, map, scenarios: SCENARIOS, plan: null, ...over };
}

const request = (over: Partial<Parameters<typeof resolveChoice>[0]> = {}) => ({
  areas: [],
  scenarios: [],
  rules: [],
  all: false,
  ...over,
});

const walkIds = (choice: ReturnType<typeof resolveChoice>) => choice.walk.map((s) => s.id);

describe("a choice of areas, journeys and rules", () => {
  it("an area decides the rules it holds and walks the journeys that reach their pages", () => {
    const resolved = resolveChoice(request({ areas: ["shop"] }), "option", input());
    expect([...resolved.rules]).toEqual(["catalogue.sort"]);
    expect(walkIds(resolved)).toEqual(["buy"]);
  });

  it("choices add up: the union of an area, a rule and a journey", () => {
    const resolved = resolveChoice(
      request({ areas: ["policy"], rules: ["catalogue.sort"], scenarios: ["checkout-journey"] }),
      "option",
      input(),
    );
    expect([...resolved.rules].sort()).toEqual([
      "catalogue.sort",
      "signals.console-errors",
      "trust.returns",
    ]);
    expect(walkIds(resolved)).toEqual(["buy", "checkout-journey"]);
  });

  it("a journey chosen by name walks only itself, and adds the rules it can decide", () => {
    const resolved = resolveChoice(request({ scenarios: ["checkout-journey"] }), "option", input());
    expect([...resolved.rules]).toEqual(["signals.console-errors"]);
    expect(resolved.notChosen).not.toContain("signals.console-errors");
    expect(walkIds(resolved)).toEqual(["checkout-journey"]);
  });

  it("a signal rule chosen directly walks every journey, the unapproved one included", () => {
    const resolved = resolveChoice(
      request({ rules: ["signals.console-errors"] }),
      "option",
      input(),
    );
    expect(walkIds(resolved)).toEqual(["buy", "checkout-journey", "unapproved"]);
  });

  it("a rule read from the served page alone takes no journey", () => {
    const resolved = resolveChoice(request({ rules: ["trust.returns"] }), "option", input());
    expect([...resolved.rules]).toEqual(["trust.returns"]);
    expect(resolved.walk).toEqual([]);
  });

  it("a rule the profile does not apply to stays chosen, and is not in notChosen", () => {
    // signals.console-errors applies to the web only.
    const resolved = resolveChoice(
      request({ rules: ["signals.console-errors"] }),
      "option",
      input({ profile: ANDROID }),
    );
    expect(resolved.rules.has("signals.console-errors")).toBe(true);
    expect(resolved.notChosen).not.toContain("signals.console-errors");
  });

  it("names the rules and events that apply and were not chosen", () => {
    const resolved = resolveChoice(request({ areas: ["policy"] }), "option", input());
    expect(resolved.notChosen).toEqual(["catalogue.sort", "signals.console-errors"]);
  });

  it("says what the choice was, by its source", () => {
    const resolved = resolveChoice(request({ areas: ["policy"] }), "profile", input());
    expect(resolved.choice).toEqual({
      kind: "part",
      areas: ["policy"],
      scenarios: [],
      rules: [],
      source: "profile",
    });
  });

  it("refuses an empty choice", () => {
    expect(isEmptyChoice(request())).toBe(true);
    expect(() => resolveChoice(request(), "option", input())).toThrow(RunError);
  });
});

describe("the tracking plan in a choice", () => {
  it("a plan is an area of its own, holding all its events, walked through the page they fire on", () => {
    const resolved = resolveChoice(
      request({ areas: ["tracking"] }),
      "option",
      input({ plan: PLAN }),
    );
    expect([...resolved.events]).toEqual(["page-view"]);
    expect(walkIds(resolved)).toEqual(["buy"]);
  });

  it("one event by its tracking name walks the journeys that have its page", () => {
    const resolved = resolveChoice(
      request({ rules: ["tracking.page-view"] }),
      "option",
      input({ plan: PLAN }),
    );
    expect([...resolved.events]).toEqual(["page-view"]);
    expect(resolved.rules.size).toBe(0);
    expect(walkIds(resolved)).toEqual(["buy"]);
  });

  it("an event that fires on a step walks the journeys with that step", () => {
    const onStep = { ...PLAN, events: [plannedEvent("begin", { step: "checkout" })] };
    const resolved = resolveChoice(
      request({ rules: ["tracking.begin"] }),
      "option",
      input({ plan: onStep }),
    );
    expect(walkIds(resolved)).toEqual(["checkout-journey", "unapproved"]);
  });

  it("lists the tracking area only when there is a plan", () => {
    const withPlan = choosable(input({ plan: PLAN })).areas.map((area) => area.id);
    const without = choosable(input()).areas.map((area) => area.id);
    expect(withPlan).toContain("tracking");
    expect(without).not.toContain("tracking");
  });
});

/** A chain that starts with `first` and then holds the events in `then`; it carries nothing (T080). */
function plannedChain(id: string, first: string, then: readonly string[]): PlannedChain {
  return {
    id,
    line: 1,
    platform: "ga4",
    endpoint: null,
    list: "items",
    journeys: null,
    follows: { kind: "product", field: "item_id" },
    starts: { event: first, where: [] },
    // biome-ignore lint/suspicious/noThenProperty: the plan's chain field is named then, as in the file format
    then: [...then],
    carries: [],
    once: [],
    severity: "advice",
    appliesTo: plannedEvent("probe", { page: "category" }).appliesTo,
    title: null,
  };
}

/** A plan whose chain starts on the category page, where `buy` lands, and reaches the checkout (T080). */
const CHAINED: TrackingPlan = {
  ...PLAN,
  events: [
    plannedEvent("page-view", { page: "category" }),
    plannedEvent("add_to_cart", { page: "category" }),
    plannedEvent("begin_checkout", { page: "checkout" }),
  ],
  chains: [plannedChain("bought", "page-view", ["add_to_cart", "begin_checkout"])],
};

describe("the chains of a plan in a choice (T080)", () => {
  const linksOf = (resolved: ReturnType<typeof resolveChoice>) => [...resolved.links].sort();

  it("an area named tracking, or all, takes the links of every chain", () => {
    const area = resolveChoice(
      request({ areas: ["tracking"] }),
      "option",
      input({ plan: CHAINED }),
    );
    expect(linksOf(area)).toEqual([
      "tracking.bought.add_to_cart",
      "tracking.bought.begin_checkout",
    ]);
    const all = resolveChoice(request({ all: true }), "option", input({ plan: CHAINED }));
    expect(linksOf(all)).toEqual(["tracking.bought.add_to_cart", "tracking.bought.begin_checkout"]);
  });

  it("a link named by its tracking name takes that link alone, and walks the journeys its chain judges", () => {
    const resolved = resolveChoice(
      request({ rules: ["tracking.bought.add_to_cart"] }),
      "option",
      input({ plan: CHAINED }),
    );
    expect(linksOf(resolved)).toEqual(["tracking.bought.add_to_cart"]);
    expect(resolved.notChosen).toContain("tracking.bought.begin_checkout");
    expect(walkIds(resolved)).toEqual(["buy"]);
  });

  it("a named journey takes the links of each chain that judges it", () => {
    const judged = resolveChoice(
      request({ scenarios: ["buy"] }),
      "option",
      input({ plan: CHAINED }),
    );
    expect(linksOf(judged)).toEqual([
      "tracking.bought.add_to_cart",
      "tracking.bought.begin_checkout",
    ]);
    const other = resolveChoice(
      request({ scenarios: ["checkout-journey"] }),
      "option",
      input({ plan: CHAINED }),
    );
    expect(linksOf(other)).toEqual([]);
  });

  it("an unknown link name lists the links among the closest names", () => {
    expect(() =>
      resolveChoice(
        request({ rules: ["tracking.bought.add_to_cat"] }),
        "option",
        input({ plan: CHAINED }),
      ),
    ).toThrow(/tracking\.bought\.add_to_cart/u);
  });

  it("a run that judges one link still waits for every event of its chain, and for no other", () => {
    const plan = {
      ...CHAINED,
      events: [...CHAINED.events, plannedEvent("view_cart", { page: "cart" })],
    };
    const resolved = resolveChoice(
      request({ rules: ["tracking.bought.begin_checkout"] }),
      "option",
      input({ plan }),
    );
    expect([...resolved.events]).toEqual([]);
    expect(watchedEvents(plan, resolved).map((event) => event.name)).toEqual([
      "page-view",
      "add_to_cart",
      "begin_checkout",
    ]);
    expect(watchedEvents(plan, undefined)).toEqual(plan.events);
  });

  it("counts the links in the tracking area with its events", () => {
    const area = choosable(input({ plan: CHAINED })).areas.find((item) => item.id === "tracking");
    expect(area?.rules).toBe(3 + 2);
  });

  it("a part whose chosen link judges the journey it walks leaves that journey unjudged out", () => {
    const resolved = resolveChoice(
      request({ rules: ["tracking.bought.add_to_cart"] }),
      "option",
      input({ plan: CHAINED }),
    );
    expect(journeysNothingJudges(input({ plan: CHAINED }), resolved.walk, resolved)).toEqual([]);
  });
});

describe("names that are not known", () => {
  it("an unknown area names the closest ones and lists all of them", () => {
    const error = catchError(() => resolveChoice(request({ areas: ["shp"] }), "option", input()));
    expect(error).toBeInstanceOf(RunError);
    expect(error?.message).toContain('Unknown area "shp"');
    expect(error?.message).toContain("shop");
    expect(error?.message).toContain("Known areas: shop, policy, signals");
  });

  it("an unknown rule names its kind and the closest rule", () => {
    const error = catchError(() =>
      resolveChoice(request({ rules: ["catalog.sort"] }), "option", input()),
    );
    expect(error?.message).toContain('Unknown rule "catalog.sort"');
    expect(error?.message).toContain("catalogue.sort");
  });

  it("an unknown journey names its kind and the closest journey", () => {
    const error = catchError(() =>
      resolveChoice(request({ scenarios: ["buyy"] }), "option", input()),
    );
    expect(error?.message).toContain('Unknown journey "buyy"');
    expect(error?.message).toContain("buy");
  });
});

describe("a choice from the profile's saved scope", () => {
  it("an area id wins over a prefix of the same name", () => {
    const request2 = choiceFromScope(["shop"], input());
    expect(request2?.areas).toEqual(["shop"]);
    expect(request2?.rules).toEqual([]);
  });

  it("a rule prefix that is no area id means the rules with that prefix", () => {
    const request2 = choiceFromScope(["catalogue", "trust"], input());
    expect(request2?.areas).toEqual([]);
    expect(request2?.rules).toEqual(["catalogue.sort", "trust.returns"]);
  });

  it("all means everything, and no saved scope means none", () => {
    expect(choiceFromScope("all", input())).toMatchObject({ all: true });
    expect(choiceFromScope(undefined, input())).toBeNull();
  });
});

describe("all", () => {
  it("checks every rule and event, and walks every journey of the platform", () => {
    const resolved = resolveChoice(request({ all: true }), "option", input({ plan: PLAN }));
    expect([...resolved.rules].sort()).toEqual([
      "catalogue.sort",
      "signals.console-errors",
      "trust.returns",
    ]);
    expect([...resolved.events]).toEqual(["page-view"]);
    expect(walkIds(resolved)).toEqual(["buy", "checkout-journey", "unapproved"]);
    expect(resolved.choice.kind).toBe("all");
  });

  it("goes alone", () => {
    const error = catchError(() =>
      resolveChoice(request({ all: true, areas: ["shop"] }), "option", input()),
    );
    expect(error?.message).toMatch(/^--all goes alone/u);
  });
});

describe("journeys of another platform", () => {
  it("are refused when named, and never walked by all", () => {
    expect(() => resolveChoice(request({ scenarios: ["phone-only"] }), "option", input())).toThrow(
      "The journey phone-only is for android; this run is for the web.",
    );
    const everything = resolveChoice(request({ all: true }), "option", input());
    expect(walkIds(everything)).not.toContain("phone-only");
  });
});

describe("a rule over two pages, decided by the named journeys together", () => {
  const need = (element: string) => SORT.needs.map((item) => ({ ...item, element }));
  const COMPARE: LoadedRule = {
    ...SORT,
    id: "catalogue.compare",
    needs: [...need("catalogue.prices"), ...need("checkout.total")],
  };
  const comparePack: LoadedPack = { ...pack, rules: [SORT, CONSOLE, RETURNS, COMPARE] };
  const compareMap: MeyarMap = {
    ...map,
    elements: {
      ...map.elements,
      "checkout.total": { page: "checkout", find: { css: "main" } },
    },
  };
  const bothPages = approved({
    id: "both-pages",
    title: "Both",
    from: null,
    steps: [step("open", "category"), step("checkout", "checkout")],
    approval: null,
    platform: "web",
  });
  const scenarios = [approved(buy), approved(checkout), bothPages];
  const compareInput = (): ChoiceInput => ({
    ...input(),
    pack: comparePack,
    map: compareMap,
    scenarios,
  });

  it("is not decided by a journey that reaches one of its pages", () => {
    const onlyCategory = resolveChoice(request({ scenarios: ["buy"] }), "option", compareInput());
    const onlyCheckout = resolveChoice(
      request({ scenarios: ["checkout-journey"] }),
      "option",
      compareInput(),
    );
    expect(onlyCategory.rules.has("catalogue.compare")).toBe(false);
    expect(onlyCategory.notChosen).toContain("catalogue.compare");
    expect(onlyCheckout.rules.has("catalogue.compare")).toBe(false);
    expect(walkIds(onlyCategory)).toEqual(["buy"]);
  });

  it("is decided by one journey that reaches both pages", () => {
    const resolved = resolveChoice(
      request({ scenarios: ["both-pages"] }),
      "option",
      compareInput(),
    );
    expect(resolved.rules.has("catalogue.compare")).toBe(true);
    expect(walkIds(resolved)).toEqual(["both-pages"]);
  });

  it("is decided by two named journeys that reach the pages together, and walks only them", () => {
    const resolved = resolveChoice(
      request({ scenarios: ["buy", "checkout-journey"] }),
      "option",
      compareInput(),
    );
    expect(resolved.rules.has("catalogue.compare")).toBe(true);
    expect(walkIds(resolved)).toEqual(["buy", "checkout-journey"]);
  });

  it("chosen directly, walks every journey that reaches one of its pages", () => {
    const resolved = resolveChoice(
      request({ rules: ["catalogue.compare"] }),
      "option",
      compareInput(),
    );
    expect(walkIds(resolved)).toEqual(["buy", "checkout-journey", "both-pages"]);
  });
});

describe("the choosable list", () => {
  it("counts a journey as approved only when its steps still match the approval", () => {
    const edited: Scenario = {
      ...approved({ ...checkout, id: "edited" }),
      steps: [step("open", "category")],
    };
    const list = choosable(input({ scenarios: [approved(buy), edited] }));
    expect(list.scenarios).toEqual([
      { id: "buy", title: "Buy", approved: true },
      { id: "edited", title: "Checkout", approved: false },
    ]);
  });

  it("states the journeys an area walks, and that a signal rule takes every journey", () => {
    const list = choosable(input());
    const shop = list.areas.find((area) => area.id === "shop");
    const signals = list.areas.find((area) => area.id === "signals");
    expect(shop).toMatchObject({ journeys: ["buy"], everyJourney: false, rules: 1 });
    expect(signals).toMatchObject({
      everyJourney: true,
      journeys: ["buy", "checkout-journey", "unapproved"],
    });
    expect(list.scenarios).toEqual([
      { id: "buy", title: "Buy", approved: true },
      { id: "checkout-journey", title: "Checkout", approved: true },
      { id: "unapproved", title: "Checkout", approved: false },
    ]);
  });
});

describe("determinism", () => {
  it("the same input gives the same output", () => {
    const first = resolveChoice(
      request({ areas: ["policy"], scenarios: ["buy"] }),
      "asked",
      input(),
    );
    const second = resolveChoice(
      request({ areas: ["policy"], scenarios: ["buy"] }),
      "asked",
      input(),
    );
    expect(second).toEqual(first);
  });
});

describe("a run with a choice", () => {
  const sites: Site[] = [];
  afterEach(async () => {
    await Promise.all(sites.splice(0).map((site) => site.close()));
  });

  it("decides only the chosen rules and opens no browser when no journey is walked", async () => {
    const page = `<!doctype html><html lang="ar"><body><main><p>${"متجر ".repeat(30)}</p></main><footer><a href="/policies/returns">سياسة الاسترجاع</a></footer></body></html>`;
    const store = await startSite((_req, res) =>
      send(res, 200, { "content-type": "text/html; charset=utf-8" }, page),
    );
    sites.push(store);
    const resolved = resolveChoice(request({ rules: ["trust.returns"] }), "option", input());
    const output = await runChecksWithSignals({
      storeUrl: `${store.origin}/`,
      pack,
      map,
      scenarios: SCENARIOS,
      profile: { countries: ["SA"] },
      version: "test",
      sandbox: false,
      choice: resolved,
    });
    expect(output.report.results.map((result) => result.ruleId)).toEqual(["trust.returns"]);
    expect(output.report.steps).toEqual([]);
    expect(output.report.choice).toMatchObject({ kind: "part", rules: ["trust.returns"] });
    expect(output.report.notChosen).toEqual(["catalogue.sort", "signals.console-errors"]);
  });

  it("walks a journey named by the developer, though no rule reads it", async () => {
    const store = await startSite((_req, res) =>
      send(res, 200, { "content-type": "text/html; charset=utf-8" }, "<main><p>متجر</p></main>"),
    );
    sites.push(store);
    const scenario = approved({ ...checkout, id: "home-only", steps: [step("open", "home")] });
    const none = { ...pack, rules: [] };
    const output = await runChecksWithSignals({
      storeUrl: `${store.origin}/`,
      pack: none,
      map,
      scenarios: [scenario],
      profile: { countries: ["SA"] },
      version: "test",
      sandbox: false,
      choice: resolveChoice(
        request({ scenarios: ["home-only"] }),
        "option",
        input({ pack: none, scenarios: [scenario] }),
      ),
    });
    expect(output.report.steps.map((step) => [step.scenario, step.outcome])).toEqual([
      ["home-only", "done"],
    ]);
    expect(output.report.nothingChecked).toEqual(["home-only"]);
  });
});

function catchError(run: () => unknown): RunError | undefined {
  try {
    run();
  } catch (error) {
    return error instanceof RunError ? error : undefined;
  }
  return undefined;
}
