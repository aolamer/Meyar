import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createBrowserSession } from "../src/browser/session.js";
import { formatReport } from "../src/cli/format.js";
import type { MeyarMap } from "../src/map/schema.js";
import { type LoadedPack, type LoadedRule, loadPack } from "../src/pack/load.js";
import type { ElementDefinition } from "../src/pack/schema.js";
import { normalizeProfile } from "../src/profile.js";
import { renderHtml } from "../src/report/html.js";
import { NOTHING_CHECKED_TEXT } from "../src/report/text.js";
import {
  type ChoiceInput,
  journeysNothingJudges,
  type ResolvedChoice,
  resolveChoice,
} from "../src/run/choice.js";
import { type RunnerInput, runScenario, type ScenarioOutcome } from "../src/run/runner.js";
import {
  type RunnableScenario,
  type Scenario,
  type Step,
  scenarioHash,
} from "../src/run/scenario.js";
import {
  countResults,
  REPORT_VERSION,
  type RuleResult,
  type RunReport,
  scoreOf,
} from "../src/run/types.js";
import { createSiteScope } from "../src/safety/scope.js";
import type { PlannedChain, PlannedEvent, TrackingPlan } from "../src/signals/plan.js";
import { WebSurface } from "../src/surface/web.js";
import { html, type Site, startSite } from "./test-servers.js";

/**
 * Spec 010, US7: what a report says about the project's journeys. The step records carry a list, a place and a page;
 * a journey with nothing to judge is said so; and no record holds a coupon code, an option's text or a typed word.
 */

const PACK_DIR = path.resolve(import.meta.dirname, "../../../packs/sa-commerce");
const base = loadPack(PACK_DIR);

function ruleNamed(id: string) {
  const rule = base.rules.find((candidate) => candidate.id === id);
  if (rule === undefined) throw new Error(`the bundled pack has no rule ${id}`);
  return rule;
}

// catalogue.sort reads a page (category); trust.returns reads the served page alone and reads no journey.
const SORT = ruleNamed("catalogue.sort");
const RETURNS = ruleNamed("trust.returns");
const pack: LoadedPack = { ...base, rules: [SORT, RETURNS] };

const map: MeyarMap = {
  version: 1,
  elements: { "catalogue.prices": { page: "category", find: { css: "main" } } },
};

function step(verb: Step["verb"], page: string | null, extra: Partial<Step> = {}): Step {
  return { verb, target: null, page, variant: null, ...extra };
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

/** A journey that presses the second item of a category list: the step that lands on the category page with open_item. */
const browse: Scenario = {
  id: "browse",
  title: "Browse",
  from: null,
  steps: [
    step("open", "home"),
    step("open_item", "category", { target: "catalogue.item", place: 2 }),
  ],
  approval: null,
  platform: "web",
};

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

const APPLIES = {
  countries: null,
  stages: null,
  flags: null,
  businessTypes: null,
  customerTypes: null,
  languages: null,
  paymentMethods: null,
  platforms: ["web"],
} as const;

function plannedEvent(id: string, name: string, on: PlannedEvent["on"]): PlannedEvent {
  return {
    id,
    line: 1,
    platform: "ga4",
    endpoint: "analytics",
    name,
    on,
    params: {},
    paramLines: {},
    times: null,
    consent: "any",
    serverSide: false,
    severity: "advice",
    appliesTo: APPLIES,
    title: null,
  };
}

function plannedChain(overrides: Partial<PlannedChain>): PlannedChain {
  return {
    id: "cart",
    line: 1,
    platform: "ga4",
    endpoint: "analytics",
    list: "items",
    journeys: null,
    follows: { kind: "journey" },
    starts: { event: "page_view", where: [] },
    // biome-ignore lint/suspicious/noThenProperty: the plan's chain field is named then, as in the file format
    then: [],
    carries: [],
    once: [],
    severity: "advice",
    appliesTo: APPLIES,
    title: null,
    ...overrides,
  };
}

/** The events of the plan: one on a page, one on the step that lands on the page with open_item. */
const PAGE_VIEW = plannedEvent("page-view", "page_view", { page: "category" });
const PAIRED = plannedEvent("paired", "paired", { page: "category", step: "open_item" });
const PLAN: TrackingPlan = {
  file: "tracking.yaml",
  endpoints: [],
  endpointLines: [],
  events: [PAGE_VIEW, PAIRED],
  chains: [],
};

const WEB = normalizeProfile({ countries: ["SA"] });
const SCENARIOS = [approved(buy), approved(checkout), approved(browse)];

function input(over: Partial<ChoiceInput> = {}): ChoiceInput {
  return { pack, profile: WEB, map, scenarios: SCENARIOS, plan: PLAN, ...over };
}

const request = (over: Partial<Parameters<typeof resolveChoice>[0]> = {}) => ({
  areas: [],
  scenarios: [],
  rules: [],
  all: false,
  ...over,
});

/** A resolved choice built by hand: the walk, the kind of the choice, and the rules and events it judges. */
function resolved(
  walk: readonly Scenario[],
  kind: "all" | "part",
  judges: { readonly rules?: readonly string[]; readonly events?: readonly string[] } = {},
): ResolvedChoice {
  return {
    choice: { kind, areas: [], scenarios: [], rules: [], source: "option" },
    rules: new Set(judges.rules ?? []),
    events: new Set(judges.events ?? []),
    links: new Set(),
    walk,
    notChosen: [],
  };
}

describe("an event on a page and a step is judged by the step that does both", () => {
  it("a pair walks only the journey whose step lands on the page with the verb", () => {
    const choice = resolveChoice(request({ rules: ["tracking.paired"] }), "option", input());
    expect(choice.walk.map((scenario) => scenario.id)).toEqual(["browse"]);
  });

  it("a page alone still walks every journey that lands on it", () => {
    const choice = resolveChoice(request({ rules: ["tracking.page-view"] }), "option", input());
    expect(choice.walk.map((scenario) => scenario.id)).toEqual(["buy", "browse"]);
  });

  it("a pair with no step of the journey on the page judges nothing in it", () => {
    const nothing = journeysNothingJudges(
      input(),
      [approved(buy)],
      resolved([approved(buy)], "part", { events: ["paired"] }),
    );
    expect(nothing).toEqual(["buy"]);
  });
});

describe("journeys nothing judges", () => {
  it("a journey walked for a rule with no page is said to have nothing to judge", () => {
    // Named, the checkout adds no rule of its own (no page of it is read by one), so only the chosen rule remains.
    const choice = resolveChoice(
      request({ scenarios: ["checkout-journey"], rules: ["trust.returns"] }),
      "option",
      input(),
    );
    expect(choice.walk.map((scenario) => scenario.id)).toEqual(["checkout-journey"]);
    expect(journeysNothingJudges(input(), choice.walk, choice)).toEqual(["checkout-journey"]);
  });

  it("a rule that reads a page of the journey judges it", () => {
    const choice = resolveChoice(request({ rules: ["catalogue.sort"] }), "option", input());
    expect(choice.walk.map((scenario) => scenario.id)).toEqual(["buy", "browse"]);
    expect(journeysNothingJudges(input(), choice.walk, choice)).toEqual([]);
  });

  it("an event on a page of the journey judges it", () => {
    const choice = resolveChoice(request({ rules: ["tracking.page-view"] }), "option", input());
    expect(journeysNothingJudges(input(), choice.walk, choice)).toEqual([]);
  });

  it("a pair judges the journey whose step does both, and no other", () => {
    const nothing = journeysNothingJudges(
      input(),
      [approved(buy), approved(browse)],
      resolved([approved(buy), approved(browse)], "part", { events: ["paired"] }),
    );
    expect(nothing).toEqual(["buy"]);
  });

  it("a chain that names the journey judges it, in a run that judges the whole plan", () => {
    const plan: TrackingPlan = {
      ...PLAN,
      events: [],
      chains: [plannedChain({ journeys: ["checkout-journey"] })],
    };
    const walk = [approved(checkout)];
    expect(journeysNothingJudges(input({ plan }), walk, resolved(walk, "all"))).toEqual([]);
  });

  it("a part judges no chain, so a chain that names the journey does not count there", () => {
    const plan: TrackingPlan = {
      ...PLAN,
      events: [],
      chains: [plannedChain({ journeys: ["checkout-journey"] })],
    };
    const walk = [approved(checkout)];
    expect(journeysNothingJudges(input({ plan }), walk, resolved(walk, "part"))).toEqual([
      "checkout-journey",
    ]);
  });

  it("a chain judges the journeys its first event is on, when it names none", () => {
    const plan: TrackingPlan = {
      ...PLAN,
      events: [PAGE_VIEW],
      chains: [plannedChain({ journeys: null, starts: { event: "page_view", where: [] } })],
    };
    const walk = [approved(buy), approved(checkout)];
    expect(journeysNothingJudges(input({ plan }), walk, resolved(walk, "all"))).toEqual([
      "checkout-journey",
    ]);
  });

  it("a rule the profile does not apply to judges nothing", () => {
    // A copy of the sort rule that applies to the web only, chosen for a profile that is an Android app.
    const webOnly: LoadedRule = {
      ...SORT,
      appliesTo: { ...SORT.appliesTo, platforms: ["web"] },
    };
    const android = normalizeProfile({ countries: ["SA"], platform: "android" });
    const walk = [approved(buy)];
    const judged = journeysNothingJudges(
      input({ pack: { ...pack, rules: [webOnly, RETURNS] }, profile: android }),
      walk,
      resolved(walk, "part", { rules: ["catalogue.sort"] }),
    );
    expect(judged).toEqual(["buy"]);
  });
});

describe("the journeys of a report", () => {
  const RETURNS_PASS: RuleResult = {
    ruleId: "trust.returns",
    title: { ar: "سياسة الإرجاع", en: "A returns policy" },
    severity: "advice",
    status: "pass",
    reason: null,
    measured: null,
    expected: null,
    elements: [],
    scenario: null,
    legal: false,
    source: null,
  };

  const STEP = {
    scenario: "browse",
    index: 1,
    verb: "open_item",
    outcome: "done" as const,
    element: null,
    reason: null,
    list: "own.results",
    place: 2,
    page: "product",
    note: "the list had three lines",
  };

  function report(extra: Partial<RunReport> = {}): RunReport {
    const results = [RETURNS_PASS];
    return {
      reportVersion: REPORT_VERSION,
      generatedAt: "2026-12-13T10:30:00.000Z",
      tool: { name: "meyar", version: "0.1.0" },
      pack: { id: "sa-commerce", version: "0.1.0", currency: "SAR" },
      store: "http://127.0.0.1:3000",
      profile: WEB,
      results,
      steps: [],
      blockedNavigations: [],
      counts: countResults(results),
      score: scoreOf(results),
      timedOut: false,
      evidence: [],
      ...extra,
    };
  }

  const NO_PHOTOS = new Map<string, Uint8Array>();
  const htmlOf = (run: RunReport): string =>
    renderHtml(run, { evidence: NO_PHOTOS, diff: null, signals: null });

  it("a step shows its place in the list, its page and its note, in both languages", () => {
    const page = htmlOf(report({ steps: [STEP] }));
    expect(page).toContain("place 2 of own.results");
    expect(page).toContain("المكان 2 من own.results");
    expect(page).toContain("<bdi>product</bdi>");
    expect(page).toContain("the list had three lines");
  });

  it("a step's list, page and note are escaped as the neighbouring values are", () => {
    const hostile = '<img src=x onerror="alert(1)">';
    const page = htmlOf(report({ steps: [{ ...STEP, page: hostile, note: hostile }] }));
    expect(page).not.toContain(hostile);
    expect(page).toContain("&lt;img src=x");
  });

  it("a journey with nothing to judge says so beside it, in both languages", () => {
    const page = htmlOf(report({ steps: [STEP], nothingChecked: ["browse"] }));
    expect(page).toContain("Nothing was checked in this journey.");
    expect(page).toContain("لم يُفحص شيء في هذه الرحلة.");
    expect(page).toContain(NOTHING_CHECKED_TEXT.sentence.en);
  });

  it("the terminal summary prints one line per journey with nothing to judge", () => {
    const text = formatReport(report({ nothingChecked: ["browse", "buy"] }), null);
    expect(text).toContain(
      "journey browse: nothing was checked. Add a rule, an event or a chain that judges it.",
    );
    expect(text).toContain("journey buy: nothing was checked.");
  });

  it("a journey that stopped before its end is named beside the score, once, whatever the score is (T133)", () => {
    const at = (scenario: string, index: number, outcome: "done" | "stale" | "skipped") => ({
      scenario,
      index,
      verb: "open_item",
      outcome,
      element: outcome === "stale" ? "catalogue.items" : null,
      reason: outcome === "stale" ? ("element_not_found" as const) : null,
    });
    const walked = report({
      steps: [
        at("whole", 0, "done"),
        at("half", 0, "done"),
        at("half", 1, "stale"),
        at("half", 2, "skipped"),
      ],
    });
    const line =
      "the journey half stopped at step 2 (open_item): the mapped element is not on the page (catalogue.items)";
    const text = formatReport(walked, null);
    expect(text).toContain("Journeys not walked to the end: 1.");
    expect(text.split(line)).toHaveLength(2);
    expect(text).not.toContain("the journey whole stopped");
    const page = htmlOf(walked);
    expect(page).toContain(line);
    expect(page).toContain("رحلات لم تصل إلى نهايتها: 1.");
    // Beside the score, so before the results and the list of steps.
    expect(page.indexOf(line)).toBeLessThan(page.indexOf('class="filters"'));

    const whole = report({ steps: [at("whole", 0, "done")] });
    expect(formatReport(whole, null)).not.toContain("not walked to the end");
    expect(htmlOf(whole)).not.toContain("not walked to the end");
  });

  it("a report with no new field renders as it did before", () => {
    const before = report({ steps: [] });
    expect(htmlOf(report({ steps: [], nothingChecked: [] }))).toBe(htmlOf(before));
    expect(formatReport(report({ nothingChecked: [] }), null)).toBe(formatReport(before, null));
    expect(htmlOf(before)).not.toContain("Nothing was checked");
    expect(formatReport(before, null)).not.toContain("nothing was checked");
  });
});

// The browser run: a coupon code, an option's text and a search word never reach a record (FR-072, US7).
const openSites: Site[] = [];
const openSessions: { close(): Promise<void> }[] = [];

afterEach(async () => {
  for (const session of openSessions.splice(0)) await session.close();
  for (const site of openSites.splice(0)) await site.close();
});

const OWN: Record<string, ElementDefinition> = {
  "own.results": { type: "count" },
  "own.size": { type: "field" },
};
const RUN_PACK: LoadedPack = {
  ...base,
  elements: new Map([...base.elements, ...Object.entries(OWN)]),
};

const RUN_MAP = {
  elements: {
    "own.results": { page: "results", find: { css: ".card" } },
    "own.size": { page: "product", find: { css: "#size" } },
    "cart.coupon_field": { page: "cart", find: { css: "#code" } },
    "cart.coupon_apply": { page: "cart", find: { css: ".apply" } },
  },
} as unknown as MeyarMap;

/** Runs one journey's steps on a small page at the site's root and returns the outcome. */
async function runOn(body: string, steps: readonly Step[]): Promise<ScenarioOutcome> {
  const site = await startSite((req, res) => {
    if (req.url === "/") html(res, `<main>${body}</main>`);
    else html(res, `<main><h1>Product ${req.url ?? ""}</h1></main>`);
  });
  openSites.push(site);
  const session = await createBrowserSession({
    scope: createSiteScope(site.origin),
    startUrl: `${site.origin}/`,
    productName: "sell-ready-test",
    productVersion: "1.2.3",
    sandbox: false,
    settleMs: 100,
  });
  openSessions.push(session);
  await session.page.setViewportSize({ width: 1000, height: 844 });
  await session.goto(`${site.origin}/`);
  const surface = new WebSurface(session);
  const scenario: RunnableScenario = {
    id: "records-journey",
    title: "A journey",
    from: null,
    steps,
    approval: null,
    platform: "web",
  };
  const runInput: RunnerInput = {
    surface,
    scenario,
    pack: RUN_PACK,
    map: RUN_MAP,
    needsByPage: new Map(),
    storeUrl: new URL(site.origin),
    deadline: Date.now() + 25_000,
  };
  return runScenario(runInput);
}

describe("what a step record holds", () => {
  it("apply_coupon keeps the code out of every record and names the page it landed on", async () => {
    const body = `<form><label for="code">كوبون</label><input id="code" name="code">
      <button type="button" class="apply">تطبيق</button></form>`;
    const outcome = await runOn(body, [step("apply_coupon", "cart", { target: "MEYAR10" })]);
    expect(outcome.steps[0]?.outcome).toBe("done");
    expect(outcome.steps[0]?.page).toBe("cart");
    expect(JSON.stringify(outcome.steps)).not.toContain("MEYAR10");
  });

  it("choose keeps the option's text out of every record", async () => {
    const body = `<select id="size"><option>كبير</option><option>صغير</option></select>`;
    const outcome = await runOn(body, [
      step("choose", "product", { target: "own.size", option: "كبير" }),
    ]);
    expect(outcome.steps[0]?.outcome).toBe("done");
    expect(JSON.stringify(outcome.steps)).not.toContain("كبير");
  });

  it("an open_item step records the list, the place and the page it landed on", async () => {
    const body = `<ul><li class="card"><a href="/p/a">A</a></li><li class="card"><a href="/p/b">B</a></li></ul>`;
    const outcome = await runOn(body, [
      step("open_item", "product", { target: "own.results", place: 2 }),
    ]);
    const first = outcome.steps[0];
    expect(first?.outcome).toBe("done");
    expect(first?.list).toBe("own.results");
    expect(first?.place).toBe(2);
    expect(first?.page).toBe("product");
  });
});
