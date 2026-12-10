/**
 * The handle an element is named by, and the pure lookups a surface makes on a snapshot's nodes and on the helper's raw
 * elements. A handle is valid only in the epoch and the snapshot it was resolved in (invariant S2); nothing here reads
 * the device or sends anything.
 */

import { labelBefore, roleOf } from "../android/facts.js";
import type { Adb, Bounds, ScreenNode, Snapshot } from "../android/types.js";
import type { Point } from "../surface/surface.js";
import type { ScreenInfo } from "./source.js";
import { type ExpectedElement, type HelperElement, type Sim, validateExpected } from "./types.js";

/**
 * A node the surface named. `key` identifies the node across snapshots (identifier, class and the label before it); the
 * rest is what a field is found again by.
 */
export class NodeHandle {
  readonly epoch: number;
  readonly snapshotId: number;
  readonly order: number;
  readonly key: string;
  readonly resourceId: string;
  readonly className: string;
  readonly bounds: Bounds;

  constructor(init: {
    readonly epoch: number;
    readonly snapshotId: number;
    readonly order: number;
    readonly key: string;
    readonly resourceId: string;
    readonly className: string;
    readonly bounds: Bounds;
  }) {
    this.epoch = init.epoch;
    this.snapshotId = init.snapshotId;
    this.order = init.order;
    this.key = init.key;
    this.resourceId = init.resourceId;
    this.className = init.className;
    this.bounds = init.bounds;
  }
}

/** The handle of one node of a snapshot, valid in the epoch and the snapshot it is resolved in. */
export function handleAt(epoch: number, snapshot: Snapshot, node: ScreenNode): NodeHandle {
  return new NodeHandle({
    epoch,
    snapshotId: snapshot.id,
    order: node.order,
    key: keyOf(snapshot, node),
    resourceId: node.resourceId,
    className: node.className,
    bounds: node.bounds,
  });
}

export function keyOf(snapshot: Snapshot, node: ScreenNode): string {
  return `${node.resourceId}|${node.className}|${labelBefore(snapshot.nodes, node)}`;
}

function distance(a: Bounds, b: Bounds): number {
  return (
    Math.abs(a.left - b.left) +
    Math.abs(a.top - b.top) +
    Math.abs(a.right - b.right) +
    Math.abs(a.bottom - b.bottom)
  );
}

/** The node whose bounds are nearest; on a tie the earlier node in the snapshot wins. */
export function nearest(nodes: readonly ScreenNode[], bounds: Bounds): ScreenNode | undefined {
  let best: ScreenNode | undefined;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const node of nodes) {
    const d = distance(node.bounds, bounds);
    if (d < bestDistance) {
      best = node;
      bestDistance = d;
    }
  }
  return best;
}

/** The nearest ancestor of a node (itself excluded) that is a scrollable node of the app, or null. */
export function nearestScrollable(
  snapshot: Snapshot,
  node: ScreenNode,
  app: string,
): number | null {
  let parent = node.parent;
  while (parent !== null) {
    const ancestor = snapshot.nodes[parent];
    if (ancestor === undefined) return null;
    if (ancestor.scrollable && ancestor.package === app) return ancestor.order;
    parent = ancestor.parent;
  }
  return null;
}

/** The screen in pixels: the bounds the adapted nodes are in. */
export function pixelsOf(screen: ScreenInfo): Bounds {
  return {
    left: 0,
    top: 0,
    right: Math.round(screen.width * screen.scale),
    bottom: Math.round(screen.height * screen.scale),
  };
}

/**
 * The field a handle names, found again in a snapshot by its identifier, class and the nearest frame. Refused when it is
 * gone, not the app's, a password, or not a text field: nothing is typed into any of them.
 */
export function fieldIn(
  snapshot: Snapshot,
  target: { readonly resourceId: string; readonly className: string; readonly bounds: Bounds },
  app: string,
): ScreenNode {
  const matches = snapshot.nodes.filter(
    (node) => node.resourceId === target.resourceId && node.className === target.className,
  );
  const node = nearest(matches, target.bounds);
  if (node === undefined) throw new Error("the field is not on the screen");
  if (node.package !== app) throw new Error("the field is not in the app");
  if (node.password) throw new Error("a password field is never typed into");
  if (roleOf(node) !== "textbox") throw new Error("the node is not a text field");
  return node;
}

/**
 * Where a tap goes for one raw element: the centre of its frame in points, and the element the tap names (type,
 * identifier and label, cleaned as the sink cleans them). Refused when the frame has no area or is not wholly on the
 * screen, or when the element cannot be named.
 */
export function tapAimOf(
  raw: HelperElement,
  screen: ScreenInfo,
): { readonly x: number; readonly y: number; readonly expect: ExpectedElement } {
  const { frame } = raw;
  const onScreen =
    frame.width > 0 &&
    frame.height > 0 &&
    frame.x >= 0 &&
    frame.y >= 0 &&
    frame.x + frame.width <= screen.width &&
    frame.y + frame.height <= screen.height;
  if (!onScreen) throw new Error("the node is not on the display");
  const expect = validateExpected({ type: raw.type, identifier: raw.identifier, label: raw.label });
  if (expect === null) throw new Error("the element cannot be named");
  return { x: frame.x + frame.width / 2, y: frame.y + frame.height / 2, expect };
}

/** The element types that take a press: a static text inside one of them is its label, never a safe place to tap. */
const TAPPABLE_TYPES: ReadonlySet<string> = new Set([
  "button",
  "link",
  "cell",
  "switch",
  "toggle",
  "checkBox",
  "radioButton",
  "segmentedControl",
  "tab",
  "menu",
  "menuItem",
]);

/** Whether an element sits inside a button, link, cell, switch or the like (its ancestors, up to the root). */
export function tappableAround(elements: readonly HelperElement[], raw: HelperElement): boolean {
  let parent = raw.parent;
  for (let steps = 0; parent !== null && steps < 200; steps += 1) {
    const up = elements[parent];
    if (up === undefined) return false;
    if (TAPPABLE_TYPES.has(up.type)) return true;
    parent = up.parent;
  }
  return false;
}

/** Whether `above` is on the chain of parents of `raw` (it holds `raw`, at any depth). */
function holds(elements: readonly HelperElement[], above: number, raw: HelperElement): boolean {
  let parent = raw.parent;
  for (let steps = 0; parent !== null && steps < 200; steps += 1) {
    if (parent === above) return true;
    parent = elements[parent]?.parent ?? null;
  }
  return false;
}

/** How far past an element's frame another still counts as lying over it, in points: a bar's edge is not exact. */
const COVER_MARGIN = 8;

/**
 * Whether another element lies over the centre of this one: one that neither holds it nor is held by it, such as the
 * navigation bar a screen scrolls under (the text is in the snapshot, with a frame on the display, but the bar is what a
 * press there reaches, and the helper refuses it as another element). A frame that fills more than half of the display is
 * a container around the content, not a cover.
 */
export function coveredByOther(
  elements: readonly HelperElement[],
  raw: HelperElement,
  screen: ScreenInfo,
): boolean {
  const x = raw.frame.x + raw.frame.width / 2;
  const y = raw.frame.y + raw.frame.height / 2;
  return elements.some((other) => {
    if (other.order === raw.order || other.frame.width <= 0 || other.frame.height <= 0)
      return false;
    if (other.frame.width * other.frame.height > (screen.width * screen.height) / 2) return false;
    if (holds(elements, other.order, raw) || holds(elements, raw.order, other)) return false;
    return (
      x >= other.frame.x - COVER_MARGIN &&
      x <= other.frame.x + other.frame.width + COVER_MARGIN &&
      y >= other.frame.y - COVER_MARGIN &&
      y <= other.frame.y + other.frame.height + COVER_MARGIN
    );
  });
}

/** The centre of a raw element as a fraction of the screen, to three decimals; null when it lies outside. */
export function pointOf(raw: HelperElement, screen: ScreenInfo): Point | null {
  if (screen.width <= 0 || screen.height <= 0 || raw.frame.width <= 0 || raw.frame.height <= 0) {
    return null;
  }
  const x = (raw.frame.x + raw.frame.width / 2) / screen.width;
  const y = (raw.frame.y + raw.frame.height / 2) / screen.height;
  if (!(x >= 0 && x <= 1 && y >= 0 && y <= 1)) return null;
  return { x: Math.round(x * 1000) / 1000, y: Math.round(y * 1000) / 1000 };
}

/**
 * The swipe the Android scroll helpers make, in pixels, sent to the sink in points. `sent` runs after every swipe, so the
 * caller can count it as an input whether or not the sink answered.
 */
export function pointsSwiper(
  sim: Pick<Sim, "swipe">,
  scale: number,
  sent: () => void,
): Pick<Adb, "swipe"> {
  return {
    swipe: async (x1: number, y1: number, x2: number, y2: number): Promise<void> => {
      try {
        await sim.swipe(x1 / scale, y1 / scale, x2 / scale, y2 / scale);
      } finally {
        sent();
      }
    },
  };
}
