import path from "node:path";
import { describe, expect, it } from "vitest";
import type { ExploreHints } from "../src/explore/hints.js";
import { type ExploreSurface, type LookOptions, lookAround } from "../src/explore/look.js";
import type { OutlineItem } from "../src/map/inspect.js";
import { type LoadedPack, loadPack } from "../src/pack/load.js";
import type { Wall } from "../src/run/walls.js";
import { createSiteScope } from "../src/safety/scope.js";
import type { SafetyReading } from "../src/surface/surface.js";
import type { ExplorePageRead } from "../src/surface/web.js";

const ROOT = path.resolve(import.meta.dirname, "../../..");
const PACK: LoadedPack = loadPack(path.join(ROOT, "packs", "sa-commerce"));
const HINTS = PACK.exploreHints as ExploreHints;
const START = "http://store.test/";

interface Page {
  readonly links?: readonly string[];
  readonly wall?: Wall;
}

/** A made-up store that records what was opened. Any method it does not list throws, so a press or a typed value would fail a test. */
function surfaceOf(pages: Record<string, Page>): { surface: ExploreSurface; opened: string[] } {
  const opened: string[] = [];
  let current = START;
  const known = {
    async open(target: string) {
      opened.push(target);
      current = target;
      return pages[target] === undefined ? "failed" : "opened";
    },
    async checkSafety(): Promise<SafetyReading> {
      return {
        payment: { paymentControls: false, checkoutPage: false, findings: [] },
        wall: pages[current]?.wall ?? null,
        departure: null,
      };
    },
    async readForExplore(): Promise<ExplorePageRead> {
      return {
        address: current,
        language: "en",
        title: "A page",
        links: (pages[current]?.links ?? []).map((address) => ({ address, name: "link" })),
        repeated: { values: [], cards: [], texts: [] },
        unselectedChoice: false,
        declares: [],
      };
    },
    async outline(): Promise<OutlineItem[]> {
      return [];
    },
    async photo() {
      return null;
    },
    async screenPicture() {
      return null;
    },
    async candidates() {
      return { state: "not_found" as const };
    },
    async facts() {
      return null;
    },
  };
  const surface = new Proxy(known, {
    get(target, name) {
      if (name in target) return target[name as keyof typeof target];
      if (name === "platform") return "web";
      throw new Error(`${String(name)} was called`);
    },
  }) as unknown as ExploreSurface;
  return { surface, opened };
}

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
    deadline: Date.now() + 60_000,
    pauseMs: 0,
    screenSaver: null,
    photoSaver: null,
    ...overrides,
  };
}

const STORE: Record<string, Page> = {
  [START]: { links: ["http://store.test/a", "http://store.test/b", "http://store.test/c"] },
  "http://store.test/a": {},
  "http://store.test/b": {},
  "http://store.test/c": {},
};

describe("the guards seam of the crawl (spec 009, T005)", () => {
  it("with no guards the crawl is the explorer's own: every page opens", async () => {
    const { surface, opened } = surfaceOf(STORE);
    const looked = await lookAround(optionsFor(surface));
    expect(opened).toEqual([
      START,
      "http://store.test/a",
      "http://store.test/b",
      "http://store.test/c",
    ]);
    expect(looked.stoppedBy).toBe("done");
  });

  it("an address the guard refuses is not opened and is counted under the guard's reason", async () => {
    const { surface, opened } = surfaceOf(STORE);
    const looked = await lookAround(
      optionsFor(surface, {
        guards: {
          admit: async (address) => (address.endsWith("/b") ? "robots" : null),
        },
      }),
    );
    expect(opened).not.toContain("http://store.test/b");
    expect(opened).toContain("http://store.test/a");
    expect(looked.skipped.counts.robots).toBe(1);
  });

  it("the guard is asked about the start address too, before anything is opened", async () => {
    const { surface, opened } = surfaceOf(STORE);
    const asked: string[] = [];
    const looked = await lookAround(
      optionsFor(surface, {
        guards: {
          admit: async (address) => {
            asked.push(address);
            return "robots";
          },
        },
      }),
    );
    expect(asked[0]).toBe(START);
    expect(opened).toEqual([]);
    expect(looked.pages).toHaveLength(0);
  });

  it("a bot wall on a later page is recorded and the crawl goes on, up to the limit", async () => {
    const store: Record<string, Page> = {
      ...STORE,
      "http://store.test/a": { wall: "bot" },
    };
    const { surface, opened } = surfaceOf(store);
    const looked = await lookAround(optionsFor(surface, { guards: { botWallLimit: 3 } }));
    expect(opened).toContain("http://store.test/c");
    expect(looked.wall).toBe("bot");
    expect(looked.stoppedBy).toBe("done");
  });

  it("the limit's last bot wall ends the crawl, and a bot wall on the first page always does", async () => {
    const store: Record<string, Page> = {
      ...STORE,
      "http://store.test/a": { wall: "bot" },
    };
    const first = surfaceOf(store);
    const ended = await lookAround(optionsFor(first.surface, { guards: { botWallLimit: 1 } }));
    expect(first.opened).not.toContain("http://store.test/b");
    expect(ended.stoppedBy).toBe("wall");

    const onStart = surfaceOf({
      ...STORE,
      [START]: { wall: "bot", links: ["http://store.test/a"] },
    });
    const looked = await lookAround(optionsFor(onStart.surface, { guards: { botWallLimit: 5 } }));
    expect(onStart.opened).toEqual([START]);
    expect(looked.firstPage).toBe("wall");
  });
});
