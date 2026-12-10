/**
 * The outline of one Android screen, for a developer (or the developer's coding agent) to build a map from. Pure: it
 * reads one snapshot and never touches a device. The rules are `specs/003-android-app-testing/contracts/map-android.md`
 * section 5; the web's cleaning and limit are in `browser/outline.ts`.
 */

import { ANDROID_OUTLINE_LIMIT, type OutlineItem } from "../map/inspect.js";
import type { AndroidFind } from "../map/schema.js";
import { blindOf, restsOnMoving } from "./apart.js";
import { labelBefore, nameOf, ownText, roleOf, visibleTextOf } from "./facts.js";
import { candidateOf, resolveFind } from "./find.js";
import { hasMovingPart } from "./moving.js";
import type { ScreenNode, Snapshot } from "./types.js";

export { ANDROID_OUTLINE_LIMIT } from "../map/inspect.js";

/** The text an item shows is cut to this many characters. */
const TEXT_LIMIT = 80;
/** A find's value is one that a map entry may hold: 1 to 200 characters. */
const FIND_LIMIT = 200;
/** More matches than the resolver counts is reported as this. */
const TOO_MANY = 101;

/** Direction and format marks that are removed from every string. U+200B to U+200F covers U+200B..U+200F. */
const MARKS = /[؜​-‏‪-‮⁦-⁩﻿]/gu;
/** The control characters that separate words become a space; the rest of them are removed. */
const SEPARATORS = /[\t\n\r\v\f]/gu;
const CONTROL = /\p{Cc}/gu;

/**
 * Removes control characters and direction marks, then collapses white space and trims. A tab or a line break
 * separates two words, so it becomes a space; every other control character is removed.
 */
export function cleanText(text: string): string {
  return text
    .replace(SEPARATORS, " ")
    .replace(CONTROL, "")
    .replace(MARKS, "")
    .replace(/\s+/gu, " ")
    .trim();
}

/** The first `limit` characters (code points), with no space left at the end. */
function cut(text: string, limit: number): string {
  return Array.from(text).slice(0, limit).join("").trimEnd();
}

/** The tag of a resource-id: the part after the last `/` or `:`, as in `dev.app:id/add_to_cart`. */
function tagOf(resourceId: string): string {
  return resourceId.slice(Math.max(resourceId.lastIndexOf("/"), resourceId.lastIndexOf(":")) + 1);
}

interface Pick {
  readonly find: AndroidFind;
  readonly matches: number;
}

/**
 * The finds that pick the node out, shortest first: by id, by role and name, by own text. A find is kept only when
 * it matches the node itself, and it is checked with the same resolver a run uses, on the cleaned value that is shown.
 */
function picksOf(snapshot: Snapshot, app: string, node: ScreenNode): Pick[] {
  const options: AndroidFind[] = [];
  const id = cleanText(tagOf(cleanText(node.resourceId)));
  if (id !== "" && id.length <= FIND_LIMIT) options.push({ id });
  const name = cleanText(nameOf(snapshot.nodes, node));
  if (name !== "" && name.length <= FIND_LIMIT) options.push({ role: roleOf(node), name });
  const text = cleanText(ownText(node));
  if (text !== "" && text.length <= FIND_LIMIT) options.push({ text });

  const picks: Pick[] = [];
  for (const find of options) {
    const found = resolveFind(snapshot, app, find);
    if (found.state === "too_many") {
      picks.push({ find, matches: TOO_MANY });
    } else if (found.orders.includes(node.order)) {
      picks.push({ find, matches: found.orders.length });
    }
  }
  return picks;
}

/** The shortest find that matches once, else the one with the fewest matches (ties keep the shorter). */
function shortestOf(picks: readonly Pick[]): Pick | undefined {
  const unique = picks.find((pick) => pick.matches === 1);
  if (unique !== undefined) return unique;
  let best: Pick | undefined;
  for (const pick of picks) {
    if (best === undefined || pick.matches < best.matches) best = pick;
  }
  return best;
}

/** The item of one node, or null when the node says nothing a map could use. */
function itemOf(snapshot: Snapshot, app: string, node: ScreenNode): OutlineItem | null {
  const role = roleOf(node);
  const text = cleanText(node.password ? "" : visibleTextOf(snapshot.nodes, node));
  // A container's own text only: a layout that merely holds texts is not an item, though its children are.
  const says =
    cleanText(ownText(node)) !== "" ||
    cleanText(node.contentDesc) !== "" ||
    cleanText(node.resourceId) !== "" ||
    node.clickable ||
    node.checkable ||
    node.focusable ||
    role === "textbox";
  if (!says) return null;

  const pick = shortestOf(picksOf(snapshot, app, node));
  return {
    tag: "android",
    role,
    text: cut(text, TEXT_LIMIT),
    label: cleanText(labelBefore(snapshot.nodes, node)),
    css: "",
    matches: pick?.matches ?? 0,
    ...(pick === undefined ? {} : { find: pick.find }),
  };
}

/**
 * The snapshot with the words of every node that is not a visible node of the app blanked. A label is found from the
 * texts around a node (`labelBefore` falls back to its siblings), so without this the words of another package, or
 * of a node that is off the display, could reach an item's label.
 */
function readable(snapshot: Snapshot, app: string): Snapshot {
  return {
    ...snapshot,
    nodes: snapshot.nodes.map((node) =>
      node.package === app && candidateOf(snapshot, node.order).visible
        ? node
        : { ...node, text: "", contentDesc: "", hint: "" },
    ),
  };
}

/**
 * The items of one screen: the visible nodes of the app's own package, in dump order, at most
 * `ANDROID_OUTLINE_LIMIT`. A node that says nothing is skipped. Nothing here reads coordinates or page source.
 */
export function buildOutline(snapshot: Snapshot, app: string): OutlineItem[] {
  const view = readable(snapshot, app);
  // On a screen with a part that keeps changing, an element whose words rest on that part is marked, as a run reads
  // nothing from it, and a label is given without the words that keep changing, as a run reads it.
  const blind = hasMovingPart(view) ? blindOf(view) : null;
  const items: OutlineItem[] = [];
  for (const node of view.nodes) {
    if (items.length >= ANDROID_OUTLINE_LIMIT) break;
    if (node.package !== app) continue;
    if (!candidateOf(view, node.order).visible) continue;
    const item = itemOf(view, app, node);
    if (item === null) continue;
    const blindNode = blind?.nodes[node.order];
    if (blind === null || blindNode === undefined) {
      items.push(item);
      continue;
    }
    items.push({
      ...item,
      label: cleanText(labelBefore(blind.nodes, blindNode)),
      ...(restsOnMoving(view, blind, node.order) ? { moving: true } : {}),
    });
  }
  return items;
}
