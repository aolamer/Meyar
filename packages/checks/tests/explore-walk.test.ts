import path from "node:path";
import { describe, expect, it } from "vitest";
import type { ExploreHints } from "../src/explore/hints.js";
import type { ElementState, ExploreSurface } from "../src/explore/look.js";
import { NO_PRESSES, type WalkInput, walkApproved } from "../src/explore/walk.js";
import type { OutlineItem } from "../src/map/inspect.js";
import type { Find, MeyarMap } from "../src/map/schema.js";
import { type LoadedPack, loadPack } from "../src/pack/load.js";
import type { RunnerInput, ScenarioOutcome } from "../src/run/runner.js";
import { type Scenario, type Step, scenarioHash, type Verb } from "../src/run/scenario.js";
import type { Reason, StepRecord } from "../src/run/types.js";
import type { ElementFacts } from "../src/safety/gate.js";
import { PhaseController } from "../src/safety/phases.js";
import { createSiteScope } from "../src/safety/scope.js";
import type { CandidatesResult, FoundMapElement, Handle } from "../src/surface/surface.js";
import type { ExplorePageRead } from "../src/surface/web.js";

const ROOT = path.resolve(import.meta.dirname, "../../..");
const PACK: LoadedPack = loadPack(path.join(ROOT, "packs", "sa-commerce"));

/** The pack's explore hints. The sa-commerce pack ships them, so a missing file is a broken pack. */
function hintsOf(pack: LoadedPack): ExploreHints {
  if (!pack.exploreHints) throw new Error("the sa-commerce pack has no explore.yaml");
  return pack.exploreHints;
}

const HINTS: ExploreHints = hintsOf(PACK);
const STORE_URL = "https://store.test/";
const CART_PAGE = "https://store.test/cart";
const LONG_DEADLINE_MS = 60_000;
/** The accepted map of a test that gives none: the walk must never change it. */
const NO_MAP: MeyarMap = { version: 1, elements: {} };

/** What the fake runner does with one step: its outcome, and the reason when it did not work. */
type Outcome = readonly [StepRecord["outcome"], Reason | null];
type Runner = (input: RunnerInput) => Promise<ScenarioOutcome>;

/** A link or button on the made-up cart page, as the outline and the live page both name it. */
interface FakeNode {
  readonly role: string;
  readonly css: string;
  readonly text: string;
}

/** A checkout link, worded so the pack's cart.checkout rule accepts it. */
function checkoutLink(css: string): FakeNode {
  return { role: "link", css, text: "Go to checkout" };
}

/** The outline item of a node: one match for its selector, unless the test says otherwise. */
function outlineOf(node: FakeNode, matches = 1): OutlineItem {
  return { tag: "a", role: node.role, text: node.text, label: "", css: node.css, matches };
}

/**
 * A made-up cart page behind the explorer's surface. The reads answer with the outline and the nodes it was given, and
 * a candidate read finds the nodes its find names. Every method the walk never calls records its name in `forbidden`
 * and throws, so a walk that presses or types fails. `closes` counts the surfaces the walk closed.
 */
class FakeSurface implements ExploreSurface {
  readonly platform = "web" as const;
  readonly phaseController = new PhaseController();
  readonly scope = createSiteScope(STORE_URL);
  /** The methods the walk called that it must not (a press, a type): empty when it kept to its reads. */
  readonly forbidden: string[] = [];
  /** How many times the walk closed this surface: once per journey it opened. */
  closes = 0;
  readonly #nodes: readonly FakeNode[];
  readonly #outline: readonly OutlineItem[];

  constructor(nodes: readonly FakeNode[], outline: readonly OutlineItem[]) {
    this.#nodes = nodes;
    this.#outline = outline;
  }

  /** The error a method the walk must not call throws, after its name is recorded. */
  #refuse(name: string): Error {
    this.forbidden.push(name);
    return new Error(`S1: ${name} was called by the walk`);
  }

  async readForExplore(): Promise<ExplorePageRead> {
    return {
      address: CART_PAGE,
      language: "ar",
      title: "Cart",
      links: [],
      repeated: { values: [], cards: [], texts: [] },
      unselectedChoice: false,
      declares: [],
    };
  }

  async outline(): Promise<OutlineItem[]> {
    return [...this.#outline];
  }

  async candidates(mapped: FoundMapElement): Promise<CandidatesResult> {
    const find = mapped.find as Find;
    const matching = this.#nodes.filter((node) =>
      find.css !== undefined
        ? node.css === find.css
        : node.role === find.role && (find.name === undefined || node.text === find.name),
    );
    return {
      state: "ok",
      items: matching.map((node) => ({ visible: true, text: node.text, label: "" })),
      handleOf: (index: number) => matching[index],
    };
  }

  async facts(handle: Handle): Promise<ElementFacts | null> {
    const node = handle as FakeNode;
    return {
      role: node.role,
      name: node.text,
      visibleText: node.text,
      value: "",
      tag: "a",
      inputType: null,
      submits: false,
      formMethod: null,
      formAction: null,
      formFields: [],
      fieldKind: null,
      linkTarget: null,
    };
  }

  async close(): Promise<void> {
    this.closes += 1;
  }

  async begin(): Promise<never> {
    throw this.#refuse("begin");
  }

  async open(): Promise<never> {
    throw this.#refuse("open");
  }

  async readLayout(): Promise<never> {
    throw this.#refuse("readLayout");
  }

  async press(): Promise<never> {
    throw this.#refuse("press");
  }

  async fill(): Promise<never> {
    throw this.#refuse("fill");
  }

  async enter(): Promise<never> {
    throw this.#refuse("enter");
  }

  async clear(): Promise<never> {
    throw this.#refuse("clear");
  }

  async leaveField(): Promise<never> {
    throw this.#refuse("leaveField");
  }

  async rejects(): Promise<never> {
    throw this.#refuse("rejects");
  }

  async settle(): Promise<never> {
    throw this.#refuse("settle");
  }

  async listIsPartial(): Promise<never> {
    throw this.#refuse("listIsPartial");
  }

  async checkSafety(): Promise<never> {
    throw this.#refuse("checkSafety");
  }

  async photo(): Promise<never> {
    throw this.#refuse("photo");
  }

  async screenPicture(): Promise<never> {
    throw this.#refuse("screenPicture");
  }

  async pressPoint(): Promise<never> {
    throw this.#refuse("pressPoint");
  }

  async environment(): Promise<never> {
    throw this.#refuse("environment");
  }
}

/** A surface factory: each call makes a fresh surface with these nodes, and keeps it for the test to count. */
function surfaces(nodes: readonly FakeNode[] = [], outline: readonly OutlineItem[] = []) {
  const made: FakeSurface[] = [];
  return {
    made,
    open: async (): Promise<ExploreSurface> => {
      const surface = new FakeSurface(nodes, outline);
      made.push(surface);
      return surface;
    },
  };
}

/** Gives "c1", "c2", ... in turn, as the exploration gives candidate ids. */
function idGiver(): () => string {
  let last = 0;
  return () => {
    last += 1;
    return `c${last}`;
  };
}

/** The walk's input with the defaults the tests share: the real pack, no cart, no contact, a deadline far away. */
function inputFor(
  open: () => Promise<ExploreSurface>,
  scenarios: readonly Scenario[],
  overrides: Partial<WalkInput> = {},
): WalkInput {
  return {
    open,
    scenarios,
    pack: PACK,
    hints: HINTS,
    map: NO_MAP,
    cartAllowed: false,
    contact: null,
    storeUrl: new URL(STORE_URL),
    deadline: Date.now() + LONG_DEADLINE_MS,
    lookFor: new Set<string>(),
    states: new Map<string, ElementState>(),
    firstPage: 1,
    nextId: idGiver(),
    screenSaver: null,
    photoSaver: null,
    recorder: null,
    evidenceDir: null,
    ...overrides,
  };
}

/** A state of an element nothing has decided yet. */
function freshState(): ElementState {
  return { decided: null, chosen: null, others: [], lookedOn: [], photos: 0 };
}

/** A step of a journey: its verb, what it acts on, and the page it leaves the shopper on. */
function step(verb: Verb, page: string | null, target: string | null = null): Step {
  return { verb, target, page, variant: null };
}

/** A journey of the made-up scenarios file: approved with the hash of its steps, or not approved at all. */
function journey(id: string, steps: Step[], approved = true): Scenario {
  return {
    id,
    title: `Journey ${id}`,
    from: null,
    steps,
    approval: approved ? { on: "2026-12-01", hash: scenarioHash(id, steps, "web") } : null,
    platform: "web",
  };
}

/** The record of the step at `index` of a journey, as the runner writes it. */
function recordAt(
  scenario: Scenario,
  index: number,
  outcome: StepRecord["outcome"],
  reason: Reason | null,
): StepRecord {
  return {
    scenario: scenario.id,
    index,
    verb: scenario.steps[index]?.verb ?? "open",
    outcome,
    element: null,
    reason,
  };
}

/**
 * A stand-in for the runner. It records each journey it is asked to run, calls `during` (which may call afterPage as
 * the real runner does), and reports the steps of `plans`, or every step done when a journey has no plan.
 */
function fakeRunner(
  options: {
    plans?: Partial<Record<string, readonly Outcome[]>>;
    during?: (input: RunnerInput) => Promise<void>;
  } = {},
): { readonly ran: string[]; readonly run: Runner } {
  const ran: string[] = [];
  const run: Runner = async (input) => {
    ran.push(input.scenario.id);
    await options.during?.(input);
    const plan =
      options.plans?.[input.scenario.id] ?? input.scenario.steps.map((): Outcome => ["done", null]);
    return {
      steps: plan.map(([outcome, reason], index) =>
        recordAt(input.scenario, index, outcome, reason),
      ),
      observations: new Map(),
      blocking: null,
      leftApp: [],
      entry: [],
      covers: [],
    };
  };
  return { ran, run };
}

describe("walking the approved journeys through a fake surface", () => {
  it("walks each approved journey once, in the order given, and never an unapproved one", async () => {
    const first = journey("first", [step("open", "home", "/")]);
    const unapproved = journey("unapproved", [step("open", "home", "/")], false);
    const third = journey("third", [
      step("open", "home", "/"),
      step("sort", "sorted", "price_asc"),
    ]);
    const fake = fakeRunner();
    const surfaceSet = surfaces();

    const walked = await walkApproved(
      inputFor(surfaceSet.open, [first, unapproved, third], { runScenario: fake.run }),
    );

    expect(fake.ran).toEqual(["first", "third"]);
    expect(walked.walks).toEqual([
      expect.objectContaining({ journey: "first", walked: true, why_not: null }),
      {
        journey: "unapproved",
        walked: false,
        why_not: "not_approved",
        steps: [],
        stopped_at: null,
        used_proposed: [],
      },
      expect.objectContaining({ journey: "third", walked: true, why_not: null }),
    ]);
    expect(surfaceSet.made.map((surface) => surface.closes)).toEqual([1, 1]);
  });

  it("never walks a journey with an order step, approved or not, and says which command takes it", async () => {
    const fake = fakeRunner();
    const surfaceSet = surfaces();
    const order = journey("order", [
      step("checkout", "checkout"),
      { verb: "place_order", target: "card", page: null, variant: null } as never,
    ]);
    const walked = await walkApproved(
      inputFor(surfaceSet.open, [order], { runScenario: fake.run }),
    );
    expect(fake.ran).toEqual([]);
    expect(surfaceSet.made).toEqual([]);
    expect(walked.walks).toEqual([
      expect.objectContaining({ journey: "order", walked: false, why_not: "places_order" }),
    ]);
  });

  it("does not walk a journey that adds to the cart unless the cart is allowed", async () => {
    const buy = journey("buy-one", [
      step("open", "home", "/"),
      step("add_to_cart", "product"),
      step("checkout", "checkout"),
    ]);
    const browse = journey("browse", [
      step("open", "home", "/"),
      step("sort", "sorted", "price_asc"),
    ]);

    const refusing = fakeRunner();
    const refused = await walkApproved(
      inputFor(surfaces().open, [buy, browse], { cartAllowed: false, runScenario: refusing.run }),
    );
    expect(refusing.ran).toEqual(["browse"]);
    expect(refused.walks).toMatchObject([
      { journey: "buy-one", walked: false, why_not: "cart_not_allowed", steps: [] },
      { journey: "browse", walked: true, why_not: null },
    ]);

    const allowing = fakeRunner();
    const allowed = await walkApproved(
      inputFor(surfaces().open, [buy, browse], { cartAllowed: true, runScenario: allowing.run }),
    );
    expect(allowing.ran).toEqual(["buy-one", "browse"]);
    expect(allowed.walks.map((walk) => walk.walked)).toEqual([true, true]);
  });

  it("does not walk a journey that fills in the contact when there is no contact", async () => {
    const paying = journey("pay-contact", [
      step("open", "checkout", "/checkout"),
      step("fill_contact", "checkout_phone", "phone"),
    ]);

    const without = fakeRunner();
    const none = await walkApproved(
      inputFor(surfaces().open, [paying], { contact: null, runScenario: without.run }),
    );
    expect(without.ran).toEqual([]);
    expect(none.walks).toMatchObject([{ walked: false, why_not: "no_contact", steps: [] }]);

    const withContact = fakeRunner();
    const given = await walkApproved(
      inputFor(surfaces().open, [paying], {
        contact: { phone: "0512345678" },
        runScenario: withContact.run,
      }),
    );
    expect(withContact.ran).toEqual(["pay-contact"]);
    expect(given.walks.map((walk) => walk.walked)).toEqual([true]);
  });

  it("walks nothing once the deadline has passed, and says the time ran out", async () => {
    const first = journey("first", [step("open", "home", "/")]);
    const second = journey("second", [step("open", "home", "/")]);
    const late = fakeRunner();
    const surfaceSet = surfaces();

    const walked = await walkApproved(
      inputFor(surfaceSet.open, [first, second], {
        deadline: Date.now() - 1_000,
        runScenario: late.run,
      }),
    );

    expect(late.ran).toEqual([]);
    expect(surfaceSet.made).toEqual([]);
    expect(walked.walks).toMatchObject([
      { journey: "first", walked: false, why_not: "time_cap", steps: [], stopped_at: null },
      { journey: "second", walked: false, why_not: "time_cap", steps: [] },
    ]);
    expect(walked.timedOut).toBe(true);
  });

  it("counts the presses by verb from the steps that were done, open included", async () => {
    const buy = journey("buy", [
      step("open", "home", "/"),
      step("search", "results", "shoe"),
      step("sort", "sorted", "price_asc"),
      step("add_to_cart", "product"),
      step("checkout", "checkout"),
      step("fill_contact", "checkout_phone", "phone"),
    ]);
    const fake = fakeRunner({
      plans: {
        buy: [
          ["done", null],
          ["failed", "step_failed"],
          ["done", null],
          ["done", null],
          ["done", null],
          ["done", null],
        ],
      },
    });

    const walked = await walkApproved(
      inputFor(surfaces().open, [buy], {
        cartAllowed: true,
        contact: { phone: "0512345678" },
        runScenario: fake.run,
      }),
    );

    expect(walked.presses).toEqual({
      ...NO_PRESSES,
      open: 1,
      sort: 1,
      add_to_cart: 1,
      checkout: 1,
      fill_contact: 1,
    });
  });

  it("lets the live map hold a candidate found on a later page, and lists it as used", async () => {
    const buy = journey("buy-one", [step("open", "cart", "/cart"), step("checkout", "checkout")]);
    const accepted: MeyarMap = { version: 1, elements: {} };
    const seen: { element: unknown } = { element: undefined };
    const fake = fakeRunner({
      during: async (input) => {
        await input.afterPage?.("cart");
        seen.element = input.map.elements["cart.checkout"];
      },
    });
    const checkout = checkoutLink("a.checkout");
    const surfaceSet = surfaces([checkout], [outlineOf(checkout)]);
    const states = new Map<string, ElementState>([["cart.checkout", freshState()]]);

    const walked = await walkApproved(
      inputFor(surfaceSet.open, [buy], {
        map: accepted,
        lookFor: new Set(["cart.checkout"]),
        states,
        runScenario: fake.run,
      }),
    );

    expect(seen.element).toEqual({ page: "cart", find: { role: "link", name: "Go to checkout" } });
    expect(walked.walks).toMatchObject([
      { journey: "buy-one", walked: true, used_proposed: ["cart.checkout"] },
    ]);
    expect(states.get("cart.checkout")).toMatchObject({
      decided: "proposed",
      chosen: { page_name: "cart", verdict: "chosen" },
    });
    expect(walked.reached).toEqual(new Set(["cart"]));
    expect(accepted.elements).toEqual({});
    expect(surfaceSet.made.map((surface) => surface.forbidden)).toEqual([[]]);
  });

  it("never replaces an element the accepted map already holds", async () => {
    const buy = journey("buy-one", [step("open", "cart", "/cart")]);
    const existing = { page: "cart", find: { role: "button", name: "Existing checkout" } };
    const accepted: MeyarMap = { version: 1, elements: { "cart.checkout": existing } };
    const seen: { element: unknown } = { element: undefined };
    const fake = fakeRunner({
      during: async (input) => {
        await input.afterPage?.("cart");
        seen.element = input.map.elements["cart.checkout"];
      },
    });
    const checkout = checkoutLink("a.checkout");
    const surfaceSet = surfaces([checkout], [outlineOf(checkout)]);

    const walked = await walkApproved(
      inputFor(surfaceSet.open, [buy], {
        map: accepted,
        lookFor: new Set(["cart.checkout"]),
        states: new Map<string, ElementState>([["cart.checkout", freshState()]]),
        runScenario: fake.run,
      }),
    );

    expect(seen.element).toEqual(existing);
    expect(walked.walks).toMatchObject([{ walked: true, used_proposed: [] }]);
    expect(accepted.elements).toEqual({ "cart.checkout": existing });
  });

  it("leaves a tied element out of the live map and of the journey's proposals", async () => {
    const buy = journey("buy-one", [step("open", "cart", "/cart")]);
    const seen: { element: unknown } = { element: undefined };
    const fake = fakeRunner({
      during: async (input) => {
        await input.afterPage?.("cart");
        seen.element = input.map.elements["cart.checkout"];
      },
    });
    // Two links with the same words: the name matches both, so only the two selectors can be chosen, and they tie.
    const top = checkoutLink("a.checkout-top");
    const bottom = checkoutLink("a.checkout-bottom");
    const surfaceSet = surfaces([top, bottom], [outlineOf(top), outlineOf(bottom)]);
    const states = new Map<string, ElementState>([["cart.checkout", freshState()]]);

    const walked = await walkApproved(
      inputFor(surfaceSet.open, [buy], {
        lookFor: new Set(["cart.checkout"]),
        states,
        runScenario: fake.run,
      }),
    );

    expect(seen.element).toBeUndefined();
    expect(walked.walks).toMatchObject([{ walked: true, used_proposed: [] }]);
    expect(states.get("cart.checkout")).toMatchObject({ decided: "tie", chosen: null });
  });

  it("numbers each page found from the first number, with the kind of its step page", async () => {
    const browse = journey("browse-all", [step("open", "home", "/")]);
    const fake = fakeRunner({
      during: async (input) => {
        for (const page of ["results", "results_variant", "sorted", "checkout_phone", "cart"]) {
          await input.afterPage?.(page);
        }
      },
    });

    const walked = await walkApproved(
      inputFor(surfaces().open, [browse], { firstPage: 4, runScenario: fake.run }),
    );

    expect(walked.pages.map((page) => [page.n, page.kind])).toEqual([
      [4, "search"],
      [5, "search"],
      [6, "category"],
      [7, "checkout"],
      [8, "cart"],
    ]);
    expect([...walked.reached]).toEqual([
      "results",
      "results_variant",
      "sorted",
      "checkout_phone",
      "cart",
    ]);
  });

  it("stops a walk's record at its first step that is neither done nor skipped", async () => {
    const finished = journey("finished", [
      step("open", "home", "/"),
      step("sort", "sorted", "price_asc"),
    ]);
    const stale = journey("stale", [
      step("open", "home", "/"),
      step("sort", "sorted", "price_asc"),
      step("checkout", "checkout"),
    ]);
    const refused = journey("refused", [
      step("open", "home", "/"),
      step("search", "results", "shoe"),
      step("sort", "sorted", "price_asc"),
    ]);
    const unknown = journey("unknown", [
      step("open", "home", "/"),
      step("sort", "sorted", "price_asc"),
    ]);
    const fake = fakeRunner({
      plans: {
        finished: [
          ["done", null],
          ["done", null],
        ],
        stale: [
          ["done", null],
          ["stale", "element_not_found"],
          ["skipped", null],
        ],
        refused: [
          ["done", null],
          ["refused", "blocked_by_safety"],
          ["skipped", null],
        ],
        unknown: [
          ["done", null],
          ["failed", null],
        ],
      },
    });

    const walked = await walkApproved(
      inputFor(surfaces().open, [finished, stale, refused, unknown], { runScenario: fake.run }),
    );

    expect(walked.walks.map((walk) => walk.stopped_at)).toEqual([
      null,
      { step: 1, reason: "element_not_found" },
      { step: 1, reason: "blocked_by_safety" },
      { step: 1, reason: "step_failed" },
    ]);
  });
});
