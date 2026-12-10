/**
 * What may be read from a screen with a part that keeps changing, shared by the Android and the iOS surface: both read
 * their screens into the same `Snapshot`, and both must set the moving part aside in the same way (contract S5,
 * `moving.ts`). Nothing here reads the device: it decides on snapshots that were read.
 */

import type { AndroidFind } from "../map/schema.js";
import type { Candidate, CandidatesOptions } from "../surface/surface.js";
import { readDirection } from "./direction.js";
import { toFacts } from "./facts.js";
import { candidateOf, resolveFind } from "./find.js";
import {
  hasMovingPart,
  isMoving,
  MOVING_SCROLL_LIMIT,
  sameApartFromMoving,
  withoutMovingWords,
} from "./moving.js";
import { sameScreen } from "./screen.js";
import type { Snapshot } from "./types.js";

/**
 * The candidates of a screen that has a part that keeps changing, as they may be read, or null when the answer rests
 * on that part: nothing was found (the thing may be on it), or a match is on it, or what a match says (its text, its
 * name, what the gate reads of it) would be different without the words of the moving nodes, or a count or a sum had
 * another number of matches a moment ago, or a label the caller uses is made of moving words. Only a reading of the
 * page's layout takes a match that holds the moving part, and then only if rows of it hold still (`readDirection`).
 * The label of a match, the text before it, is otherwise read without the moving words. A screen that held still gets
 * its items back as they were.
 */
export function apartFromMoving(
  snapshot: Snapshot,
  app: string,
  find: AndroidFind,
  orders: readonly number[],
  items: Candidate[],
  options: CandidatesOptions | undefined,
): Candidate[] | null {
  if (!hasMovingPart(snapshot)) return items;
  if (orders.length === 0) return null;
  if (options?.layout === true) {
    const readable = orders.every(
      (order) => readDirection(snapshot.nodes, order, snapshot.moving) !== null,
    );
    return readable ? items : null;
  }
  // A count or a sum is of every match: one that was on the screen a moment ago and is gone changes the answer.
  if (options?.all === true && matchesLeft(snapshot, app, find, orders.length)) return null;
  const blind = blindOf(snapshot);
  const apart: Candidate[] = [];
  for (const [index, order] of orders.entries()) {
    const item = items[index];
    if (item === undefined || restsOnMoving(snapshot, blind, order)) return null;
    const without = candidateOf(blind, order);
    // A label that the caller uses is a value too: it must not depend on the words that keep changing.
    if (options?.label === true && item.label !== without.label) return null;
    apart.push({ ...item, label: without.label });
  }
  return apart;
}

/** The snapshot with the words of its moving nodes blanked (`withoutMovingWords`): what holds still of it. */
export function blindOf(snapshot: Snapshot): Snapshot {
  return { ...snapshot, nodes: withoutMovingWords(snapshot) };
}

/**
 * True when what a node says rests on the part of the screen that keeps changing: the node is on that part, or its text,
 * its name or what the gate reads of it would be different without the words of the moving nodes (`blind` is
 * `blindOf(snapshot)`). Nothing is read from such a node, and an outline marks it.
 */
export function restsOnMoving(snapshot: Snapshot, blind: Snapshot, order: number): boolean {
  const node = snapshot.nodes[order];
  const blindNode = blind.nodes[order];
  if (node === undefined || blindNode === undefined || isMoving(snapshot, order)) return true;
  const facts = JSON.stringify([candidateOf(snapshot, order).text, toFacts(snapshot.nodes, node)]);
  const without = JSON.stringify([candidateOf(blind, order).text, toFacts(blind.nodes, blindNode)]);
  return facts !== without;
}

/** True when an earlier dump of the check had another number of matches of the find than the screen has. */
function matchesLeft(snapshot: Snapshot, app: string, find: AndroidFind, count: number): boolean {
  return (snapshot.earlier ?? []).some((read) => {
    const found = resolveFind(read, app, find);
    return found.state === "too_many" || found.orders.length !== count;
  });
}

/**
 * True when a swipe moved nothing, so the search for an element stops. On a screen with a moving part the moving nodes
 * differ between any two reads, so the screens are compared without them.
 */
export function swipeMovedNothing(before: Snapshot, current: Snapshot): boolean {
  return hasMovingPart(current) || hasMovingPart(before)
    ? sameApartFromMoving(before, current)
    : sameScreen(before, current);
}

/** How many swipes may look for an element on this screen: the surface's own limit, or one on a screen that moves. */
export function scrollLimitOn(snapshot: Snapshot, limit: number): number {
  return hasMovingPart(snapshot) ? Math.min(limit, MOVING_SCROLL_LIMIT) : limit;
}
