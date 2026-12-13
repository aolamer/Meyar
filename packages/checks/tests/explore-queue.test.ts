import path from "node:path";
import { describe, expect, it } from "vitest";
import type { ExploreHints, PageKind } from "../src/explore/hints.js";
import { nextIndex, type QueueEntry, type QueueState } from "../src/explore/queue.js";
import { loadPack } from "../src/pack/load.js";

const ROOT = path.resolve(import.meta.dirname, "../../..");
const PACK = loadPack(path.join(ROOT, "packs", "sa-commerce"));
const HINTS: ExploreHints = (() => {
  if (!PACK.exploreHints) throw new Error("the sa-commerce pack has no explore.yaml");
  return PACK.exploreHints;
})();

const START = "http://store.test/";
const PRODUCT = "http://store.test/product/arabic-coffee";
const SEARCH = "http://store.test/search";
const CATEGORY = "http://store.test/category/heavy-1";
const CATEGORY_TWO = "http://store.test/category/heavy-2";
const TELLS_NOTHING = "http://store.test/about";
const HELP_ONE = "http://store.test/help/returns";
const HELP_TWO = "http://store.test/help/shipping";

const NOTHING_OPENED: QueueState = { kindsFound: new Set(), shapesOpened: new Set() };

function pinned(address: string): QueueEntry {
  return { address, pinned: true };
}

function queued(address: string): QueueEntry {
  return { address, pinned: false };
}

function kinds(...found: PageKind[]): QueueState {
  return { kindsFound: new Set(found), shapesOpened: new Set() };
}

/** The order the addresses are opened in, with the state held still: each one taken, the next chosen from the rest. */
function openingOrder(queue: readonly QueueEntry[], state: QueueState): string[] {
  const left = [...queue];
  const order: string[] = [];
  while (left.length > 0) {
    const next = left.splice(nextIndex(left, HINTS, state), 1)[0];
    if (next === undefined) break;
    order.push(next.address);
  }
  return order;
}

describe("the queue of the explorer (spec 010, T039, research 18)", () => {
  it("opens a pinned address first, the named pages and the start address in their own order", () => {
    const queue = [queued(PRODUCT), pinned(SEARCH), pinned(START)];
    expect(openingOrder(queue, NOTHING_OPENED)).toEqual([SEARCH, START, PRODUCT]);
  });

  it("opens an address that looks like a kind with no page yet before one that tells nothing", () => {
    const queue = [queued(TELLS_NOTHING), queued(PRODUCT), queued(SEARCH)];
    expect(openingOrder(queue, NOTHING_OPENED)).toEqual([PRODUCT, SEARCH, TELLS_NOTHING]);
  });

  it("opens an address that tells nothing before one that looks like a kind already found", () => {
    const queue = [queued(CATEGORY), queued(TELLS_NOTHING)];
    expect(openingOrder(queue, kinds("category"))).toEqual([TELLS_NOTHING, CATEGORY]);
  });

  it("puts a kind already found after a kind with no page yet, whatever the queue order", () => {
    const queue = [queued(CATEGORY), queued(CATEGORY_TWO), queued(SEARCH)];
    expect(openingOrder(queue, kinds("category"))).toEqual([SEARCH, CATEGORY, CATEGORY_TWO]);
  });

  it("opens among addresses that tell nothing first those whose shape was not opened before", () => {
    const queue = [queued(HELP_ONE), queued(HELP_TWO), queued(TELLS_NOTHING)];
    const opened: QueueState = { kindsFound: new Set(), shapesOpened: new Set(["/help/*"]) };
    expect(openingOrder(queue, opened)).toEqual([TELLS_NOTHING, HELP_ONE, HELP_TWO]);
  });

  it("keeps the queue order among addresses of equal rank", () => {
    const queue = [queued(HELP_TWO), queued(HELP_ONE), queued(TELLS_NOTHING)];
    expect(openingOrder(queue, NOTHING_OPENED)).toEqual([HELP_TWO, HELP_ONE, TELLS_NOTHING]);
  });

  it("gives the same order every time for the same queue and state, and leaves the queue as it was", () => {
    const queue = [queued(CATEGORY), queued(TELLS_NOTHING), queued(PRODUCT), pinned(START)];
    const before = [...queue];
    const first = openingOrder(queue, kinds("category"));
    expect(openingOrder(queue, kinds("category"))).toEqual(first);
    expect(queue).toEqual(before);
  });

  it("returns -1 for an empty queue", () => {
    expect(nextIndex([], HINTS, NOTHING_OPENED)).toBe(-1);
  });
});
