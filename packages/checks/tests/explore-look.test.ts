import path from "node:path";
import { describe, expect, it } from "vitest";
import type { Repeated } from "../src/browser/repeated.js";
import type { Cover } from "../src/entry/cover.js";
import { type EntryStep, entryHash } from "../src/entry/load.js";
import type { EntryPlan } from "../src/entry/plan.js";
import { EXPLORE_PAUSE_MS } from "../src/explore/explore.js";
import type { ExploreHints } from "../src/explore/hints.js";
import {
  type ExploreSurface,
  kindsNotReached,
  type LookOptions,
  lookAround,
} from "../src/explore/look.js";
import { kindsNotReachedLine } from "../src/explore/text.js";
import type { OutlineItem } from "../src/map/inspect.js";
import { type LoadedPack, loadPack } from "../src/pack/load.js";
import type { Wall } from "../src/run/walls.js";
import type { ElementFacts } from "../src/safety/gate.js";
import type { DetectionResult } from "../src/safety/payment-detect.js";
import { PhaseController } from "../src/safety/phases.js";
import { createSiteScope } from "../src/safety/scope.js";
import type {
  CandidatesResult,
  FoundMapElement,
  Handle,
  SafetyReading,
} from "../src/surface/surface.js";
import type { ExplorePageRead } from "../src/surface/web.js";

const ROOT = path.resolve(import.meta.dirname, "../../..");
const PACK: LoadedPack = loadPack(path.join(ROOT, "packs", "sa-commerce"));

/** The pack's explore hints. The sa-commerce pack ships them, so a missing file is a broken pack. */
function hintsOf(pack: LoadedPack): ExploreHints {
  if (!pack.exploreHints) throw new Error("the sa-commerce pack has no explore.yaml");
  return pack.exploreHints;
}

const HINTS: ExploreHints = hintsOf(PACK);
const START = "http://store.test/";
const PAGE_A = "http://store.test/a";
const PAGE_B = "http://store.test/b";
const PAGE_E = "http://store.test/e";
const LONG_DEADLINE_MS = 60_000;
const NOTHING_FOUND: DetectionResult = {
  paymentControls: false,
  checkoutPage: false,
  findings: [],
};
const ADD_TO_CART: OutlineItem = {
  tag: "button",
  role: "button",
  text: "Add to cart",
  label: "",
  css: "button.add-to-cart",
  matches: 1,
};

interface Link {
  readonly address: string;
  readonly name: string;
}

/** One made-up page of the fake store. `wall` is the wall the page shows, when it shows one. */
interface FakePage {
  readonly language: string;
  readonly title: string;
  readonly links: readonly Link[];
  readonly outline: OutlineItem[];
  readonly repeated: Repeated;
  readonly unselectedChoice: boolean;
  readonly wall?: Wall;
  /** The types the page declares about itself (schema.org, og:type), in lower case. */
  readonly declares?: readonly string[];
  /** The address the page redirects to when it is opened; that address must be a page of the store too. */
  readonly redirectTo?: string;
}

/** A made-up page with nothing on it, unless the test gives it something. */
function makePage(overrides: Partial<FakePage> = {}): FakePage {
  return {
    language: "en",
    title: "Made-up page",
    links: [],
    outline: [],
    repeated: { values: [], cards: [], texts: [] },
    unselectedChoice: false,
    ...overrides,
  };
}

/**
 * A made-up store behind the explorer's surface. It answers the reads for the page last opened. Every other method
 * records its name in `forbidden` and throws, so a looking-around run that presses or types fails (S1).
 */
class FakeSurface implements ExploreSurface {
  readonly platform = "web" as const;
  readonly phaseController = new PhaseController();
  readonly scope = createSiteScope(START);
  /** Every address the explorer asked to open, in order. */
  readonly opened: string[] = [];
  /** The methods that must not be called, by name. Empty when the explorer kept to its reads. */
  readonly forbidden: string[] = [];
  /** How many times the explorer asked for candidates: the test reached the element search. */
  candidateCalls = 0;
  readonly #pages: ReadonlyMap<string, FakePage>;
  #current: string | null = null;

  constructor(pages: ReadonlyMap<string, FakePage>) {
    this.#pages = pages;
  }

  /** The error a forbidden method throws, after its name is recorded. */
  #violation(name: string): Error {
    this.forbidden.push(name);
    return new Error(`S1: ${name} was called`);
  }

  /** The address and the page last opened; the reads answer for them. */
  #last(): { address: string; page: FakePage } {
    const address = this.#current;
    const page = address === null ? undefined : this.#pages.get(address);
    if (address === null || page === undefined) throw new Error("no page is open");
    return { address, page };
  }

  async open(target: string): Promise<"opened" | "refused" | "failed"> {
    this.opened.push(target);
    const page = this.#pages.get(target);
    this.#current = page === undefined ? null : (page.redirectTo ?? target);
    return this.#current === null ? "failed" : "opened";
  }

  async candidates(): Promise<CandidatesResult> {
    this.candidateCalls += 1;
    return { state: "not_found" };
  }

  async facts(): Promise<null> {
    return null;
  }

  async checkSafety(): Promise<SafetyReading> {
    const { page } = this.#last();
    return { payment: NOTHING_FOUND, wall: page.wall ?? null, departure: null };
  }

  async readForExplore(): Promise<ExplorePageRead> {
    const { address, page } = this.#last();
    return {
      address,
      language: page.language,
      title: page.title,
      links: page.links,
      repeated: page.repeated,
      unselectedChoice: page.unselectedChoice,
      declares: page.declares ?? [],
    };
  }

  async outline(): Promise<OutlineItem[]> {
    return this.#last().page.outline;
  }

  async photo(): Promise<string | null> {
    return null;
  }

  async screenPicture(): Promise<string | null> {
    return null;
  }

  async begin(): Promise<never> {
    throw this.#violation("begin");
  }

  async readLayout(): Promise<never> {
    throw this.#violation("readLayout");
  }

  async press(): Promise<never> {
    throw this.#violation("press");
  }

  async fill(): Promise<never> {
    throw this.#violation("fill");
  }

  async enter(): Promise<never> {
    throw this.#violation("enter");
  }

  async clear(): Promise<never> {
    throw this.#violation("clear");
  }

  async leaveField(): Promise<never> {
    throw this.#violation("leaveField");
  }

  async rejects(): Promise<never> {
    throw this.#violation("rejects");
  }

  async settle(): Promise<never> {
    throw this.#violation("settle");
  }

  async listIsPartial(): Promise<never> {
    throw this.#violation("listIsPartial");
  }

  async pressPoint(): Promise<never> {
    throw this.#violation("pressPoint");
  }

  async environment(): Promise<never> {
    throw this.#violation("environment");
  }

  async close(): Promise<never> {
    throw this.#violation("close");
  }
}

/** The options of one run: the real pack, the start address, and the defaults the tests share. */
function optionsFor(surface: ExploreSurface, overrides: Partial<LookOptions> = {}): LookOptions {
  return {
    surface,
    pack: PACK,
    hints: HINTS,
    start: START,
    scope: createSiteScope(START),
    robotsAllows: () => true,
    pages: 50,
    perKind: 3,
    first: [],
    never: [],
    languages: [],
    lookFor: new Set<string>(),
    deadline: Date.now() + LONG_DEADLINE_MS,
    pauseMs: 0,
    screenSaver: null,
    photoSaver: null,
    ...overrides,
  };
}

/** A small store: the start page links to /a, then to /e. Both are plain pages with no links. */
function linkedStore(): Map<string, FakePage> {
  return new Map<string, FakePage>([
    [
      START,
      makePage({
        links: [
          { address: PAGE_A, name: "First" },
          { address: PAGE_E, name: "Third" },
        ],
      }),
    ],
    [PAGE_A, makePage({ title: "Page A" })],
    [PAGE_B, makePage({ title: "Page B" })],
    [PAGE_E, makePage({ title: "Page C" })],
  ]);
}

describe("looking around through a fake surface", () => {
  it("presses and types nothing: only the reads are called (S1)", async () => {
    const surface = new FakeSurface(
      new Map<string, FakePage>([
        [
          START,
          makePage({
            links: [{ address: "http://store.test/product/one", name: "Product one" }],
          }),
        ],
        [
          "http://store.test/product/one",
          makePage({ title: "Product one", outline: [ADD_TO_CART] }),
        ],
      ]),
    );

    const looked = await lookAround(
      optionsFor(surface, { lookFor: new Set(HINTS.elements.keys()) }),
    );

    expect(surface.forbidden).toEqual([]);
    expect(surface.candidateCalls).toBeGreaterThan(0);
    expect(surface.opened).toEqual([START, "http://store.test/product/one"]);
    expect(looked.stoppedBy).toBe("done");
  });

  it("opens one page at a time, with the command's pause of at least one second between loads (FR-004)", async () => {
    expect(EXPLORE_PAUSE_MS).toBeGreaterThanOrEqual(1000);
    const surface = new FakeSurface(linkedStore());
    const events: string[] = [];
    const open = surface.open.bind(surface);
    surface.open = async (address: string) => {
      events.push(`open ${address}`);
      return open(address);
    };
    await lookAround(
      optionsFor(surface, {
        pauseMs: EXPLORE_PAUSE_MS,
        sleep: async (ms: number) => {
          events.push(`pause ${ms}`);
        },
      }),
    );
    const opens = events.filter((event) => event.startsWith("open "));
    expect(opens.length).toBeGreaterThan(1);
    // No pause before the first load, one before every later load, and no two loads without a pause between them.
    expect(events[0]).toMatch(/^open /u);
    for (let index = 1; index < events.length; index++) {
      if (events[index]?.startsWith("open "))
        expect(events[index - 1]).toBe(`pause ${EXPLORE_PAUSE_MS}`);
    }
  });

  it("opens named pages first, then the start, then links in page order", async () => {
    const surface = new FakeSurface(linkedStore());

    const looked = await lookAround(optionsFor(surface, { first: ["/b"] }));

    expect(surface.opened).toEqual([PAGE_B, START, PAGE_A, PAGE_E]);
    expect(looked.pages.map((page) => page.address)).toEqual([PAGE_B, START, PAGE_A, PAGE_E]);
    expect(looked.stoppedBy).toBe("done");
  });

  it("opens a page once when the start redirects to it and a link names it too (W1)", async () => {
    // The W1 store: / redirects to /ar, and a page named first links to /ar, so /ar was queued twice and opened twice.
    const home = "http://store.test/ar";
    const named = "http://store.test/ar/search";
    const surface = new FakeSurface(
      new Map<string, FakePage>([
        [named, makePage({ title: "Search", links: [{ address: home, name: "Home" }] })],
        [START, makePage({ redirectTo: home })],
        [home, makePage({ title: "Home", links: [{ address: PAGE_A, name: "First" }] })],
        [PAGE_A, makePage({ title: "Page A" })],
      ]),
    );

    const looked = await lookAround(optionsFor(surface, { first: ["/ar/search"], pages: 3 }));

    // The queued /ar is not opened again, so the budget of three reaches /a.
    expect(surface.opened).toEqual([named, START, PAGE_A]);
    expect(looked.pages.map((page) => page.address)).toEqual([named, home, PAGE_A]);
    expect(looked.pages.map((page) => page.n)).toEqual([1, 2, 3]);
  });

  it("adds no page when a redirect ends on a page already opened", async () => {
    const surface = new FakeSurface(
      new Map<string, FakePage>([
        [
          START,
          makePage({
            links: [
              { address: PAGE_A, name: "Old" },
              { address: PAGE_E, name: "C" },
            ],
          }),
        ],
        [PAGE_A, makePage({ redirectTo: START })],
        [PAGE_E, makePage({ title: "Page C" })],
      ]),
    );

    const looked = await lookAround(optionsFor(surface));

    expect(surface.opened).toEqual([START, PAGE_A, PAGE_E]);
    expect(looked.pages.map((page) => page.address)).toEqual([START, PAGE_E]);
    expect(looked.pages.map((page) => page.n)).toEqual([1, 2]);
  });

  it("counts an address shaped like a page read by its contents against that kind's limit (W1)", async () => {
    // The W1 store's products are /ar/<name>/p<digits>, which no path of the pack matches.
    const product = (n: number): string => `http://store.test/ar/item-${n}/p10${n}00`;
    const productPage = (): FakePage => makePage({ outline: [ADD_TO_CART], declares: ["product"] });
    const surface = new FakeSurface(
      new Map<string, FakePage>([
        [
          START,
          makePage({
            links: [
              { address: product(1), name: "One" },
              { address: product(2), name: "Two" },
              { address: product(3), name: "Three" },
              { address: PAGE_A, name: "First" },
            ],
          }),
        ],
        [product(1), productPage()],
        [product(2), productPage()],
        [product(3), productPage()],
        [PAGE_A, makePage({ title: "Page A" })],
      ]),
    );

    const looked = await lookAround(optionsFor(surface, { perKind: 1 }));

    expect(looked.pages.map((page) => [page.address, page.kind])).toEqual([
      [START, "home"],
      [product(1), "product"],
      [PAGE_A, "other"],
    ]);
    expect(looked.skipped.counts.kind_full).toBe(2);
  });

  it("stops at the page budget and counts the unopened addresses as budget skips", async () => {
    const surface = new FakeSurface(linkedStore());

    const looked = await lookAround(optionsFor(surface, { pages: 2 }));

    expect(surface.opened).toEqual([START, PAGE_A]);
    expect(looked.pages).toHaveLength(2);
    expect(looked.stoppedBy).toBe("budget");
    expect(looked.skipped.counts.budget).toBe(1);
    expect(looked.skipped.first).toContainEqual({ address: PAGE_E, reason: "budget" });
  });

  it("stops at the deadline after the first page, and counts the rest as time_cap", async () => {
    const deadline = 1_000;
    const surface = new FakeSurface(linkedStore());

    const looked = await lookAround(
      optionsFor(surface, {
        deadline,
        now: () => (surface.opened.length === 0 ? 0 : deadline + 1),
      }),
    );

    expect(surface.opened).toEqual([START]);
    expect(looked.pages).toHaveLength(1);
    expect(looked.stoppedBy).toBe("time_cap");
    expect(looked.skipped.counts.time_cap).toBe(2);
  });

  it("never opens an off-site or action link, and counts each by its reason", async () => {
    const surface = new FakeSurface(
      new Map<string, FakePage>([
        [
          START,
          makePage({
            links: [
              { address: "http://elsewhere.test/x", name: "Elsewhere" },
              { address: "http://store.test/cart", name: "Basket" },
              { address: "http://store.test/help", name: "تسجيل الخروج" },
            ],
          }),
        ],
      ]),
    );

    const looked = await lookAround(optionsFor(surface));

    expect(surface.opened).toEqual([START]);
    expect(looked.skipped.counts.off_site).toBe(1);
    expect(looked.skipped.counts.action).toBe(2);
    expect(looked.stoppedBy).toBe("done");
  });

  it("reports a failed first page as failed, with nothing read", async () => {
    const surface = new FakeSurface(new Map<string, FakePage>());

    const looked = await lookAround(optionsFor(surface));

    expect(surface.opened).toEqual([START]);
    expect(looked.firstPage).toBe("failed");
    expect(looked.stoppedBy).toBe("error");
    expect(looked.pages).toEqual([]);
  });

  it("stops at a bot wall on the first page, and opens no second page", async () => {
    const surface = new FakeSurface(
      new Map<string, FakePage>([
        [START, makePage({ wall: "bot", links: [{ address: PAGE_A, name: "First" }] })],
        [PAGE_A, makePage({ title: "Page A" })],
      ]),
    );

    const looked = await lookAround(optionsFor(surface));

    expect(surface.opened).toEqual([START]);
    expect(looked.firstPage).toBe("wall");
    expect(looked.stoppedBy).toBe("wall");
    expect(looked.wall).toBe("bot");
    expect(looked.pages).toHaveLength(1);
  });
});

describe("the kinds not reached (spec 010, T039)", () => {
  it("lists the kinds the pack knows that no page opened was of, in page-kind order", () => {
    const pages = [{ kind: "home" as const }, { kind: "category" as const }];
    const missing = kindsNotReached(pages, HINTS);
    expect(missing).toContain("product");
    expect(missing).toContain("search");
    expect(missing).not.toContain("home");
    expect(missing).not.toContain("category");
    expect(missing).not.toContain("other");
  });

  it("says in one line which kinds were not reached and how to name one, and nothing when there are none", () => {
    expect(kindsNotReachedLine(["product", "search"])).toBe(
      "Kinds not reached: product, search. To reach one, name a page of that kind with --first <path or link> and explore again.",
    );
    expect(kindsNotReachedLine([])).toBeNull();
    expect(kindsNotReachedLine(undefined)).toBeNull();
  });
});

describe("the order of links (spec 010, research 18)", () => {
  it("opens a link that looks like a kind not found yet before earlier links that tell nothing", async () => {
    const product = "http://store.test/product/arabic-coffee";
    const surface = new FakeSurface(
      new Map<string, FakePage>([
        [
          START,
          makePage({
            links: [
              { address: PAGE_A, name: "First" },
              { address: product, name: "Product" },
            ],
          }),
        ],
        [PAGE_A, makePage({ title: "Page A" })],
        [product, makePage({ title: "Product" })],
      ]),
    );

    await lookAround(optionsFor(surface));

    expect(surface.opened).toEqual([START, product, PAGE_A]);
  });
});

/** A sheet over a page: what it says, and the box it covers. */
function sheet(text: string): Cover {
  return { kind: "dialog", text, box: { x: 0, y: 0, width: 300, height: 200 }, share: 0.8 };
}

const SHEET_TEXT = "Choose a language";
const CLOSE_NAME = "Close";
const SHEET_HANDLE = { css: ".sheet" };
const CLOSE_HANDLE = { css: ".close", name: CLOSE_NAME };
const PAGE_P = "http://store.test/product/dates";

/**
 * A store whose pages may carry a sheet (spec 010). The sheet shows once the page has been read `after` times (a late
 * sheet has a larger number) and closes when its control is pressed. It logs the presses, the settles and the reads in
 * turn, so a test can check the order. Every other method refuses, as FakeSurface's do (S1).
 */
class SheetStore implements ExploreSurface {
  readonly platform = "web" as const;
  readonly phaseController = new PhaseController();
  readonly scope = createSiteScope(START);
  readonly opened: string[] = [];
  readonly pressed: string[] = [];
  readonly events: string[] = [];
  coverCalls = 0;
  readonly #pages: ReadonlyMap<string, FakePage>;
  readonly #sheets: ReadonlyMap<string, number>;
  readonly #closed = new Set<string>();
  #current: string | null = null;
  #reads = 0;

  constructor(pages: ReadonlyMap<string, FakePage>, sheets: ReadonlyMap<string, number>) {
    this.#pages = pages;
    this.#sheets = sheets;
  }

  #shown(): boolean {
    const address = this.#current;
    if (address === null || this.#closed.has(address)) return false;
    const after = this.#sheets.get(address);
    return after !== undefined && this.#reads >= after;
  }

  #last(): { address: string; page: FakePage } {
    const address = this.#current;
    const page = address === null ? undefined : this.#pages.get(address);
    if (address === null || page === undefined) throw new Error("no page is open");
    return { address, page };
  }

  async open(target: string): Promise<"opened" | "refused" | "failed"> {
    this.opened.push(target);
    this.#current = this.#pages.has(target) ? target : null;
    this.#reads = 0;
    return this.#current === null ? "failed" : "opened";
  }

  async cover(): Promise<Cover | null> {
    this.coverCalls += 1;
    this.#reads += 1;
    return this.#shown() ? sheet(SHEET_TEXT) : null;
  }

  async insideCover(): Promise<boolean> {
    return this.#shown();
  }

  async candidates(mapped: FoundMapElement): Promise<CandidatesResult> {
    const css = (mapped.find as { css?: string }).css;
    if (!this.#shown()) return { state: "not_found" };
    if (css === ".sheet") {
      return {
        state: "ok",
        items: [{ visible: true, text: SHEET_TEXT, label: "" }],
        handleOf: () => SHEET_HANDLE,
      };
    }
    if (css === ".close") {
      return {
        state: "ok",
        items: [{ visible: true, text: CLOSE_NAME, label: "" }],
        handleOf: () => CLOSE_HANDLE,
      };
    }
    return { state: "not_found" };
  }

  async facts(handle: Handle): Promise<ElementFacts | null> {
    if (handle !== CLOSE_HANDLE) return null;
    return {
      role: "button",
      name: CLOSE_NAME,
      visibleText: CLOSE_NAME,
      value: "",
      tag: "button",
      inputType: null,
      submits: false,
      formMethod: null,
      formAction: null,
      formFields: [],
      fieldKind: null,
      linkTarget: null,
    };
  }

  async press(handle: Handle): Promise<void> {
    if (handle !== CLOSE_HANDLE) throw new Error("S1: only the sheet's close control is pressed");
    this.events.push("press");
    this.pressed.push(CLOSE_NAME);
    if (this.#current !== null) this.#closed.add(this.#current);
  }

  async settle(): Promise<"settled"> {
    this.events.push("settle");
    return "settled";
  }

  async checkSafety(): Promise<SafetyReading> {
    const { page } = this.#last();
    return { payment: NOTHING_FOUND, wall: page.wall ?? null, departure: null };
  }

  async readForExplore(): Promise<ExplorePageRead> {
    this.events.push("read");
    const { address, page } = this.#last();
    return {
      address,
      language: page.language,
      title: page.title,
      links: page.links,
      repeated: page.repeated,
      unselectedChoice: page.unselectedChoice,
      declares: page.declares ?? [],
    };
  }

  async outline(): Promise<OutlineItem[]> {
    return this.#last().page.outline;
  }

  async photo(): Promise<string | null> {
    return null;
  }

  async screenPicture(): Promise<string | null> {
    return null;
  }

  async environment(): Promise<null> {
    return null;
  }

  async close(): Promise<void> {}

  async begin(): Promise<never> {
    throw new Error("S1: begin was called");
  }

  async readLayout(): Promise<never> {
    throw new Error("S1: readLayout was called");
  }

  async fill(): Promise<never> {
    throw new Error("S1: fill was called");
  }

  async enter(): Promise<never> {
    throw new Error("S1: enter was called");
  }

  async clear(): Promise<never> {
    throw new Error("S1: clear was called");
  }

  async leaveField(): Promise<never> {
    throw new Error("S1: leaveField was called");
  }

  async rejects(): Promise<never> {
    throw new Error("S1: rejects was called");
  }

  async listIsPartial(): Promise<never> {
    throw new Error("S1: listIsPartial was called");
  }

  async pressPoint(): Promise<never> {
    throw new Error("S1: pressPoint was called");
  }
}

/** A step of the sheet's control: a close step over the sheet, unless the test says otherwise. */
function entryStep(overrides: Partial<EntryStep> & { readonly id: string }): EntryStep {
  return {
    kind: "close",
    value: null,
    language: null,
    pages: "any",
    expect: SHEET_HANDLE,
    do: [{ press: { css: ".close" } }],
    approval: null,
    ...overrides,
  };
}

/** The step with an approval whose hash matches what it says now (spec 010, FR-026). */
function approvedStep(step: EntryStep): EntryStep {
  return {
    ...step,
    approval: { on: "2026-12-13", how: "chat", hash: entryHash({ ...step, approval: null }) },
  };
}

function planOf(steps: readonly EntryStep[]): EntryPlan {
  return { steps, language: "en", photo: async () => null };
}

/** The pages of a store where the start page links to a product page, and the product page is plain. */
function productStore(): Map<string, FakePage> {
  return new Map<string, FakePage>([
    [START, makePage({ links: [{ address: PAGE_P, name: "Dates" }] })],
    [PAGE_P, makePage({ title: "Dates" })],
  ]);
}

describe("looking around with the entry steps (spec 010, T050)", () => {
  it("with no plan, no cover is asked for and nothing is recorded", async () => {
    const store = new SheetStore(linkedStore(), new Map([[START, 1]]));
    const looked = await lookAround(optionsFor(store, { pages: 2 }));
    expect(store.coverCalls).toBe(0);
    expect(store.pressed).toEqual([]);
    expect(looked.entry).toEqual([]);
    expect(looked.covers).toEqual([]);
    expect(looked.pages[0]?.covered).toBeUndefined();
  });

  it("an approved step acts once, and the page is read after the press and its settle", async () => {
    const store = new SheetStore(linkedStore(), new Map([[START, 1]]));
    const plan = planOf([approvedStep(entryStep({ id: "close-sheet" }))]);
    const looked = await lookAround(optionsFor(store, { entry: plan, pages: 1 }));
    expect(store.pressed).toEqual([CLOSE_NAME]);
    expect(looked.entry.map((record) => [record.id, record.outcome])).toEqual([
      ["close-sheet", "done"],
    ]);
    expect(store.events).toEqual(["press", "settle", "read"]);
    expect(looked.pages[0]?.covered).toBeUndefined();
    expect(looked.covers).toEqual([
      expect.objectContaining({ n: 1, page: "home", step: null, handledBy: "close-sheet" }),
    ]);
  });

  it("an unapproved step is not pressed: the page is marked covered and the visit finds its links", async () => {
    const store = new SheetStore(linkedStore(), new Map([[START, 1]]));
    const plan = planOf([entryStep({ id: "close-sheet" })]);
    const looked = await lookAround(optionsFor(store, { entry: plan, pages: 2 }));
    expect(store.pressed).toEqual([]);
    expect(looked.pages[0]?.covered).toBe(true);
    expect(looked.entry.map((record) => record.outcome)).toEqual(["not_approved"]);
    expect(looked.covers).toEqual([expect.objectContaining({ n: 1, handledBy: null })]);
    expect(store.opened).toContain(PAGE_A);
  });

  it("the first page alone waits for a late sheet of an approved step", async () => {
    const store = new SheetStore(linkedStore(), new Map([[START, 3]]));
    const plan = planOf([approvedStep(entryStep({ id: "close-sheet" }))]);
    const looked = await lookAround(optionsFor(store, { entry: plan, pages: 1 }));
    expect(store.pressed).toEqual([CLOSE_NAME]);
    expect(looked.entry.map((record) => record.outcome)).toEqual(["done"]);
  });

  it("a later page does not wait for a late sheet", async () => {
    const store = new SheetStore(linkedStore(), new Map([[PAGE_A, 3]]));
    const plan = planOf([approvedStep(entryStep({ id: "close-sheet" }))]);
    const looked = await lookAround(optionsFor(store, { entry: plan, pages: 2 }));
    expect(store.pressed).toEqual([]);
    // The start page has no sheet, so the first page alone waits for it and records that it was not shown.
    expect(looked.entry.map((record) => [record.page, record.outcome])).toEqual([
      ["home", "not_shown"],
    ]);
    expect(looked.covers).toEqual([]);
  });

  it("a step for pages: [product] acts on a page whose address looks like a product, and not on another", async () => {
    const store = new SheetStore(
      productStore(),
      new Map([
        [START, 1],
        [PAGE_P, 1],
      ]),
    );
    const plan = planOf([approvedStep(entryStep({ id: "close-sheet", pages: ["product"] }))]);
    const looked = await lookAround(optionsFor(store, { entry: plan, pages: 2 }));
    expect(store.pressed).toEqual([CLOSE_NAME]);
    expect(looked.covers.filter((cover) => cover.handledBy !== null)).toEqual([
      expect.objectContaining({ n: 2, page: "product", handledBy: "close-sheet" }),
    ]);
    expect(looked.covers.find((cover) => cover.n === 1)?.handledBy).toBeNull();
  });

  it("the budget of pages is the same with and without a sheet", async () => {
    const plain = new SheetStore(linkedStore(), new Map());
    const withoutPlan = await lookAround(optionsFor(plain, { pages: 3 }));
    const covered = new SheetStore(linkedStore(), new Map([[START, 1]]));
    const plan = planOf([approvedStep(entryStep({ id: "close-sheet" }))]);
    const withPlan = await lookAround(optionsFor(covered, { pages: 3, entry: plan }));
    expect(withPlan.pages.length).toBe(withoutPlan.pages.length);
    expect(covered.opened.length).toBe(plain.opened.length);
    expect(withPlan.stoppedBy).toBe(withoutPlan.stoppedBy);
  });
});
