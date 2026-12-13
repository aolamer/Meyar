import path from "node:path";
import { describe, expect, it } from "vitest";
import type { Repeated } from "../src/browser/repeated.js";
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
import type { DetectionResult } from "../src/safety/payment-detect.js";
import { PhaseController } from "../src/safety/phases.js";
import { createSiteScope } from "../src/safety/scope.js";
import type { CandidatesResult, SafetyReading } from "../src/surface/surface.js";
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
