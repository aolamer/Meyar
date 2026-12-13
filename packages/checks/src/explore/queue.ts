import { addressShape, looksLikeKind } from "./classify.js";
import { type ExploreHints, PAGE_KINDS, type PageKind } from "./hints.js";

/** An address waiting to be opened. A named page or the start address is pinned: it is opened first, in its order. */
export interface QueueEntry {
  readonly address: string;
  readonly pinned: boolean;
}

/** What is known when the next address is chosen: the kinds with a page opened, and the address shapes opened. */
export interface QueueState {
  readonly kindsFound: ReadonlySet<PageKind>;
  readonly shapesOpened: ReadonlySet<string>;
}

/**
 * The rank of an address, lowest first (research 18). Pinned addresses come first (0). Then an address that looks like a
 * kind with no page yet (1). Then an address that tells nothing: one whose shape was not opened before (2), then one
 * whose shape was (3). Last, an address that looks like a kind already found (4).
 */
export function rankOf(
  entry: QueueEntry,
  hints: ExploreHints,
  state: QueueState,
): 0 | 1 | 2 | 3 | 4 {
  if (entry.pinned) return 0;
  const kind = PAGE_KINDS.find((candidate) => looksLikeKind(entry.address, candidate, hints));
  if (kind !== undefined) return state.kindsFound.has(kind) ? 4 : 1;
  const shape = addressShape(entry.address);
  return shape !== null && state.shapesOpened.has(shape) ? 3 : 2;
}

/**
 * The index of the address to open next: the lowest rank, and among equal ranks the one queued first. A pure function of
 * the queue and of what was opened, so two explorations of an unchanged store open the same pages in the same order.
 * Returns -1 for an empty queue.
 */
export function nextIndex(
  queue: readonly QueueEntry[],
  hints: ExploreHints,
  state: QueueState,
): number {
  let best = -1;
  let bestRank = Number.POSITIVE_INFINITY;
  queue.forEach((entry, index) => {
    const rank = rankOf(entry, hints, state);
    if (rank < bestRank) {
      best = index;
      bestRank = rank;
    }
  });
  return best;
}
