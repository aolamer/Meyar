/**
 * Finds the nodes a map's `find` names on one dump, and builds the candidates the shared resolver reads. The rules are
 * `specs/003-android-app-testing/contracts/map-android.md` sections 2 and 3. `after` is not applied here: the shared
 * resolver applies it through the candidate's `label`.
 */

import type { AndroidFind } from "../map/schema.js";
import type { Candidate } from "../surface/surface.js";
import { containsAny } from "../text/fold.js";
import { hasArea } from "./dump.js";
import { labelBefore, nameOf, ownText, roleOf, visibleTextOf } from "./facts.js";
import type { Bounds, ScreenNode, Snapshot } from "./types.js";

/** More matches than this under one find is an ambiguous map, whatever they are. */
export const MAX_MATCHES = 100;

export type Found =
  | { readonly state: "ok"; readonly orders: number[] }
  | { readonly state: "too_many" };

const collapse = (text: string): string => text.replace(/\s+/gu, " ").trim();

function matchesId(node: ScreenNode, id: string): boolean {
  return node.resourceId === id || node.resourceId.endsWith(`:id/${id}`);
}

/** The node's OWN text only: a clickable container shows its child's text, and matching both would be ambiguous. */
function matchesText(node: ScreenNode, text: string): boolean {
  const own = ownText(node);
  return own !== "" && own === collapse(text);
}

function matchesFind(nodes: readonly ScreenNode[], node: ScreenNode, find: AndroidFind): boolean {
  if (find.id !== undefined) return matchesId(node, find.id);
  if (find.text !== undefined) return matchesText(node, find.text);
  if (find.role !== undefined) {
    if (roleOf(node) !== find.role) return false;
    return find.name === undefined || containsAny(nameOf(nodes, node), [find.name]);
  }
  return false;
}

/**
 * The nodes of the app's own package that the find names, in document order. Nodes of any other package never match,
 * whatever their id or text. More than `MAX_MATCHES` is `too_many`.
 */
export function resolveFind(snapshot: Snapshot, app: string, find: AndroidFind): Found {
  const orders: number[] = [];
  for (const node of snapshot.nodes) {
    if (node.package !== app) continue;
    if (!matchesFind(snapshot.nodes, node, find)) continue;
    orders.push(node.order);
    if (orders.length > MAX_MATCHES) return { state: "too_many" };
  }
  return { state: "ok", orders };
}

/** True when the two rectangles share an area. */
function overlaps(a: Bounds, b: Bounds): boolean {
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
}

/**
 * True for a clickable or checkable node that is visible, has neither a name nor a visible text, and reaches the bottom edge of
 * the display. A tagged Compose button keeps its label in a child, and a child that lies wholly below the edge is not in the
 * dump: cut off there the button reads as having no name, and the guard of an action would call the map stale. The surface
 * swipes once more to see it whole.
 */
export function labelCutOffBelow(snapshot: Snapshot, order: number, display: Bounds): boolean {
  const nodes = snapshot.nodes;
  const node = nodes[order];
  if (node === undefined || !(node.clickable || node.checkable)) return false;
  if (!hasArea(node.bounds) || node.bounds.bottom < display.bottom) return false;
  return nameOf(nodes, node) === "" && visibleTextOf(nodes, node) === "";
}

/**
 * The candidate of one node: visible when it has an area and overlaps the display (the root node's bounds), with its
 * visible text and the label before it.
 */
export function candidateOf(snapshot: Snapshot, order: number): Candidate {
  const nodes = snapshot.nodes;
  const node = nodes[order];
  const root = nodes[0];
  if (node === undefined) return { visible: false, text: "", label: "" };
  const onDisplay = root === undefined || overlaps(node.bounds, root.bounds);
  return {
    visible: hasArea(node.bounds) && onDisplay,
    text: visibleTextOf(nodes, node),
    label: labelBefore(nodes, node),
  };
}
