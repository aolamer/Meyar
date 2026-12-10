/**
 * The part of a screen that keeps changing while the rest holds still: a banner that turns over by itself, a ticker, a
 * clock. The contract is `specs/003-android-app-testing/contracts/surface-and-adb.md` invariant S5.
 *
 * A screen that never gives two equal dumps used to be `not_settled` as a whole, so a home page with a carousel could
 * not be read at all, whatever was asked of it. Now a screen whose nodes mostly hold still is read apart from the nodes
 * that do not: a value is used only if every node it was read from was identical in each of the dumps the check took.
 * A value that sits on the moving part is still never measured, and neither is an absence, because the part that
 * keeps changing might hold the thing that is not there. A screen with a moving part is swiped for an element once at
 * most: every swipe costs a whole settle (`MOVING_SCROLL_LIMIT`).
 */

import type { ScreenNode, Snapshot } from "./types.js";

/**
 * How many times a screen with a moving part is swiped to find an element. A swipe makes the next read settle again, and
 * a settle of a screen that keeps moving takes the time of at least four dumps (about 20 s when a dump takes 5 s), so
 * more swipes would run out the step's limit and turn a reading that is not possible into a failed step.
 */
export const MOVING_SCROLL_LIMIT = 1;

/** How many of the last dumps are compared when a screen never settles. */
export const PARTLY_SETTLED_WINDOW = 4;

/** Fewer dumps than this cannot tell a part that holds still from a part that has not changed yet. */
export const PARTLY_SETTLED_MIN_READS = 3;

/**
 * More than this share of the nodes changing is a screen that is still drawing, not a screen with a moving part: a
 * page that is loading, or a transition between two screens.
 */
export const MOVING_SHARE_LIMIT = 0.5;

/** What two dumps must agree on for a node to be the same node: the fields `sameScreen` compares. */
export function signatureOf(node: ScreenNode): string {
  return [
    node.className,
    node.package,
    node.resourceId,
    node.text,
    node.contentDesc,
    node.hint,
    node.bounds.left,
    node.bounds.top,
    node.bounds.right,
    node.bounds.bottom,
    node.checked,
    node.enabled,
    node.focused,
    node.scrollable,
    node.selected,
    node.password,
  ].join("\u0000");
}

/**
 * The last of `reads` with `moving` set to the nodes of it that were not identical, field for field, in every one of
 * the last dumps; or null when the screen cannot be called a settled screen with a moving part. Null when there are
 * too few dumps, when no node of the last dump changed (what differed is only what went away, and the screen has not
 * been seen holding still), or when most of the nodes changed.
 *
 * The last four dumps are compared, or, when most of the nodes changed over them, the last three: the first dump of a
 * check is often taken while the screen is still drawing (the app launching after a link, 17 nodes of a home page of 76
 * on the iBrand app, ledger R39), and a dump from before the screen was drawn says nothing of what moves on it. Three
 * dumps is the fewest that are ever judged, so the window is never shorter than a check of three dumps would be.
 *
 * A node is looked for by what it shows, not by where it sits in the tree, so a ticker that adds and drops nodes does
 * not make the nodes after it look new.
 */
export function partlySettled(reads: readonly Snapshot[]): Snapshot | null {
  return judge(reads).snapshot;
}

/** What `partlySettled` made of the dumps, in words, for `MEYAR_DEBUG=1`: the verdict, why, and which nodes moved. */
export function describePartlySettled(reads: readonly Snapshot[]): string {
  const verdict = judge(reads);
  const sample =
    verdict.sample.length === 0 ? "" : `; nodes that moved: ${verdict.sample.join(" | ")}`;
  return `${verdict.snapshot === null ? "not partly settled" : "partly settled"}: ${verdict.why}${sample}`;
}

interface Judgement {
  readonly snapshot: Snapshot | null;
  readonly why: string;
  readonly sample: readonly string[];
}

/** The nodes quoted in a description: the class, the id, the place and the first words, of at most this many. */
const SAMPLE_SIZE = 12;

function judge(reads: readonly Snapshot[]): Judgement {
  const full = reads.slice(-PARTLY_SETTLED_WINDOW);
  const first = judgeWindow(full);
  if (first.snapshot !== null || !first.mostMoved) return first;
  // Most of the screen moved over the window: leave out its first dumps, while three are left, in case they were taken
  // before the screen was drawn.
  for (let size = full.length - 1; size >= PARTLY_SETTLED_MIN_READS; size -= 1) {
    const shorter = judgeWindow(full.slice(-size));
    if (shorter.snapshot !== null) {
      const left = full.length - size;
      return {
        ...shorter,
        why: `${shorter.why}; the first ${left} of the last ${full.length} dumps ${left === 1 ? "was" : "were"} left out, as most of the screen differed from ${left === 1 ? "it" : "them"} (${first.why})`,
      };
    }
  }
  return first;
}

function judgeWindow(window: readonly Snapshot[]): Judgement & { readonly mostMoved: boolean } {
  const latest = window[window.length - 1];
  if (latest === undefined || window.length < PARTLY_SETTLED_MIN_READS) {
    return {
      snapshot: null,
      why: `only ${window.length} of the last dumps were read, ${PARTLY_SETTLED_MIN_READS} are needed`,
      sample: [],
      mostMoved: false,
    };
  }

  const earlier = window.slice(0, -1).map((read) => new Set(read.nodes.map(signatureOf)));
  const moving = new Set<number>();
  for (const node of latest.nodes) {
    const signature = signatureOf(node);
    if (earlier.some((seen) => !seen.has(signature))) moving.add(node.order);
  }
  const sample = latest.nodes
    .filter((node) => moving.has(node.order))
    .slice(0, SAMPLE_SIZE)
    .map(
      (node) =>
        `${node.className.split(".").pop() ?? ""} ${node.resourceId} [${node.bounds.left},${node.bounds.top}][${node.bounds.right},${node.bounds.bottom}] "${node.text.slice(0, 20)}"`,
    );
  const counts = `${moving.size} of ${latest.nodes.length} nodes moved over ${window.length} dumps (${window.map((read) => read.nodes.length).join(", ")} nodes each)`;
  if (moving.size === 0) {
    return {
      snapshot: null,
      why: `${counts}: only nodes that went away differed`,
      sample,
      mostMoved: false,
    };
  }
  if (moving.size > latest.nodes.length * MOVING_SHARE_LIMIT) {
    return { snapshot: null, why: `${counts}: more than half`, sample, mostMoved: true };
  }
  return {
    snapshot: { ...latest, moving, earlier: window.slice(0, -1) },
    why: counts,
    sample,
    mostMoved: false,
  };
}

/**
 * True when two screens show the same nodes apart from the ones that kept changing in either: a swipe that left the
 * stable part as it was did not move the screen.
 */
export function sameApartFromMoving(a: Snapshot, b: Snapshot): boolean {
  const stable = (snapshot: Snapshot): string[] =>
    snapshot.nodes
      .filter((node) => snapshot.moving?.has(node.order) !== true)
      .map(signatureOf)
      .sort();
  const x = stable(a);
  const y = stable(b);
  return x.length === y.length && x.every((signature, index) => signature === y[index]);
}

/** True when the screen of `snapshot` had a part that kept changing. */
export function hasMovingPart(snapshot: Snapshot): boolean {
  return snapshot.moving !== undefined && snapshot.moving.size > 0;
}

/** True when the node itself is one of the nodes that kept changing. */
export function isMoving(snapshot: Snapshot, order: number): boolean {
  return snapshot.moving?.has(order) === true;
}

/**
 * The nodes as the screen would read without the words of the moving ones: their text, description and hint blanked.
 * A reading that comes out the same from these nodes does not depend on anything that kept changing.
 */
export function withoutMovingWords(snapshot: Snapshot): readonly ScreenNode[] {
  const moving = snapshot.moving;
  if (moving === undefined || moving.size === 0) return snapshot.nodes;
  return snapshot.nodes.map((node) =>
    moving.has(node.order) ? { ...node, text: "", contentDesc: "", hint: "" } : node,
  );
}
