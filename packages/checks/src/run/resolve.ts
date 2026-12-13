import { parseAmount } from "../checks/amounts.js";
import { debugLog } from "../debug.js";
import { isAbsent, type MapElement } from "../map/schema.js";
import { type Measure, orderOf } from "../measure.js";
import type { ElementDefinition } from "../pack/schema.js";
import type { ElementFacts } from "../safety/gate.js";
import {
  type Candidate,
  type FoundMapElement,
  type Handle,
  isAppPlatform,
  type Surface,
} from "../surface/surface.js";
import { containsAny } from "../text/fold.js";
import type { StaleWhy } from "./types.js";

export type Readings = Readonly<Partial<Record<Measure, number>>>;

export type Resolved =
  | {
      readonly state: "ok";
      /** Null only for a count that found nothing: there is no node to point at. */
      readonly handle: Handle | null;
      /** The text the element shows, as the store wrote it. */
      readonly text: string;
      /** An amount in riyals, a count, or null for an element that has no number of its own. */
      readonly value: number | null;
      /** The other readings of the element, by name. */
      readonly readings: Readings;
      /** Present for an action: the live facts the action gate decides on. */
      readonly facts: ElementFacts | null;
    }
  | { readonly state: "absent" }
  | { readonly state: "not_mapped" }
  | { readonly state: "stale"; readonly why: StaleWhy }
  /** Android only: the screen never settled, or a list that has to be read in full holds more than the screen shows. */
  | { readonly state: "blocked"; readonly why: "not_settled" | "partial_list" };

/** More nodes than this under one selector is an ambiguous map, whatever they say. */
export const MAX_CANDIDATES = 100;

/** The result of reading the handles of a count element: the counted nodes in document order, or what stopped the read. */
export type CountedHandles =
  | { readonly state: "ok"; readonly handles: readonly Handle[] }
  | Exclude<Resolved, { readonly state: "ok" }>;

/** One candidate the selector matched that is visible and passes `after`, with its place among the candidates. */
interface MatchedNode {
  readonly info: Candidate;
  readonly index: number;
}

/**
 * The visible nodes of a mapped element that pass its `after` text, or the result that says why there are none to read.
 * The one reading shared by `resolveElement` and `countedHandles`, so both see the same nodes.
 */
async function matchedNodes(
  surface: Surface,
  mapped: FoundMapElement,
  definition: ElementDefinition,
): Promise<
  | {
      readonly state: "ok";
      readonly matching: readonly MatchedNode[];
      readonly handleOf: (i: number) => Handle;
    }
  | Exclude<Resolved, { readonly state: "ok" }>
> {
  const candidates = await surface.candidates(mapped, {
    layout: definition.type === "layout",
    label:
      mapped.find.after !== undefined ||
      definition.label_any !== undefined ||
      definition.label_none !== undefined,
    all:
      definition.type === "count" ||
      (definition.many === true && (definition.type === "money" || definition.type === "text")),
  });
  if (candidates.state === "too_many") return { state: "stale", why: "element_ambiguous" };
  if (candidates.state === "not_settled") return { state: "blocked", why: "not_settled" };
  if (candidates.state !== "ok") return { state: "stale", why: "element_not_found" };
  const { items: infos, handleOf } = candidates;
  const after = mapped.find.after;
  const matching = infos.flatMap((info, index) =>
    info.visible && (after === undefined || containsAny(info.label, [after]))
      ? [{ info, index }]
      : [],
  );
  return { state: "ok", matching, handleOf };
}

/**
 * The nodes a count element counts: those the guards let through. Null when some node matches and every one of them
 * fails the guards, which means the locator points at the wrong thing.
 */
function countedNodes(
  definition: ElementDefinition,
  matching: readonly MatchedNode[],
): readonly MatchedNode[] | null {
  const counted = matching.filter(
    ({ info }) => guardFailure(definition, `${info.label} ${info.text}`) === null,
  );
  return matching.length > 0 && counted.length === 0 ? null : counted;
}

/**
 * The handles of the nodes a count element counts, in document order (spec 010, T072): an item of a list is pressed by
 * its place among them. Only a count element has them; any other is stale. Nothing is clicked or typed.
 */
export async function countedHandles(
  surface: Surface,
  mapped: MapElement | undefined,
  definition: ElementDefinition | undefined,
): Promise<CountedHandles> {
  if (mapped === undefined || definition === undefined) return { state: "not_mapped" };
  if (isAbsent(mapped)) return { state: "absent" };
  if (definition.type !== "count") return { state: "stale", why: "guard_failed" };
  const read = await matchedNodes(surface, mapped, definition);
  if (read.state !== "ok") return read;
  const counted = countedNodes(definition, read.matching);
  if (counted === null) return { state: "stale", why: "guard_failed" };
  return { state: "ok", handles: counted.map(({ index }) => read.handleOf(index)) };
}

/** The label guards of the pack: a node must carry one accepted word and none of the ruled-out ones. */
function guardFailure(definition: ElementDefinition, labelled: string): "guard_failed" | null {
  if (definition.label_any !== undefined && !containsAny(labelled, definition.label_any)) {
    return "guard_failed";
  }
  if (definition.label_none !== undefined && containsAny(labelled, definition.label_none)) {
    return "guard_failed";
  }
  return null;
}

/**
 * Finds one mapped element on the live screen. It must be exactly one visible node, must read as
 * its type and must carry a label the pack accepts; otherwise the map is stale. Nothing here
 * clicks or types: the surface does the reading, this function decides.
 */
export async function resolveElement(
  surface: Surface,
  mapped: MapElement | undefined,
  definition: ElementDefinition | undefined,
): Promise<Resolved> {
  if (mapped === undefined || definition === undefined) return { state: "not_mapped" };
  if (isAbsent(mapped)) return { state: "absent" };

  const read = await matchedNodes(surface, mapped, definition);
  if (read.state !== "ok") return read;
  const { matching, handleOf } = read;

  if (definition.type === "count") {
    // Nothing found is a reading of zero, not a stale map. Nodes the guards rule out are not counted,
    // and nodes that all fail them mean the locator points at the wrong thing.
    const counted = countedNodes(definition, matching);
    if (counted === null) return { state: "stale", why: "guard_failed" };
    const first = counted[0];
    return {
      state: "ok",
      handle: first === undefined ? null : handleOf(first.index),
      text: "",
      value: counted.length,
      readings: { count: counted.length },
      facts: null,
    };
  }

  const only = matching[0];
  if (only === undefined) return { state: "stale", why: "element_not_found" };
  const many =
    definition.many === true && (definition.type === "money" || definition.type === "text");
  if (!many && matching.length > 1) return { state: "stale", why: "element_ambiguous" };

  if (many) {
    // A list that has to be read in full is never summed from a screen that shows only part of it.
    const lines = matching.map(({ index }) => handleOf(index));
    const partial = await surface.listIsPartial(handleOf(only.index), lines);
    if (partial === true) return { state: "blocked", why: "partial_list" };
    // A list that could not be read to its ends is not summed either: the screen would not settle for the swipe.
    if (partial === null) return { state: "blocked", why: "not_settled" };
    // Every node must pass the guards and read; a money element is the sum of its nodes.
    let halalas = 0;
    const amounts: number[] = [];
    for (const { info } of matching) {
      const why = guardFailure(definition, `${info.label} ${info.text}`);
      if (why !== null) return { state: "stale", why };
      if (definition.type === "money") {
        const amount = parseAmount(info.text);
        if (amount === null) return { state: "stale", why: "unreadable_value" };
        halalas += amount.halalas;
        amounts.push(amount.halalas / 100);
      }
    }
    const order = orderOf(amounts);
    return {
      state: "ok",
      handle: handleOf(only.index),
      text: matching.map(({ info }) => info.text).join(" "),
      value: definition.type === "money" ? halalas / 100 : null,
      readings: order === null ? {} : { order },
      facts: null,
    };
  }

  const handle = handleOf(only.index);
  const labelled = `${only.info.label} ${only.info.text}`;

  if (definition.type === "action") {
    const facts = await surface.facts(handle);
    if (facts === null) return { state: "stale", why: "element_not_found" };
    if (definition.roles !== undefined && !definition.roles.includes(facts.role)) {
      debugLog(`guard: the role ${facts.role} is not one of ${definition.roles.join(",")}`);
      return { state: "stale", why: "guard_failed" };
    }
    const wording = `${facts.name} ${facts.visibleText}`;
    if (definition.label_any !== undefined && !containsAny(wording, definition.label_any)) {
      debugLog(
        `guard: the node reads ${wording.trim().length} characters and none of the accepted words is among them`,
      );
      return { state: "stale", why: "guard_failed" };
    }
    if (definition.label_none !== undefined && containsAny(wording, definition.label_none)) {
      return { state: "stale", why: "guard_failed" };
    }
    return { state: "ok", handle, text: facts.visibleText, value: null, readings: {}, facts };
  }

  const labelWhy = guardFailure(definition, labelled);
  if (labelWhy !== null) return { state: "stale", why: labelWhy };
  if (definition.type === "money") {
    const amount = parseAmount(only.info.text);
    if (amount === null) return { state: "stale", why: "unreadable_value" };
    return {
      state: "ok",
      handle,
      text: only.info.text,
      value: amount.halalas / 100,
      readings: {},
      facts: null,
    };
  }
  if (definition.type === "layout") {
    const layout = await surface.readLayout(handle);
    if (layout === null) {
      // On a native app a direction that cannot be read from the screen is a map that points at the wrong place.
      return {
        state: "stale",
        why: isAppPlatform(surface.platform) ? "unreadable_value" : "element_not_found",
      };
    }
    return { state: "ok", handle, text: "", value: null, readings: layout, facts: null };
  }
  if (definition.type === "field") {
    // Typed into by a step; its own reading comes from that step, and the gate decides on these facts.
    const facts = await surface.facts(handle);
    if (facts === null) return { state: "stale", why: "element_not_found" };
    return { state: "ok", handle, text: "", value: null, readings: {}, facts };
  }
  return { state: "ok", handle, text: only.info.text, value: null, readings: {}, facts: null };
}
