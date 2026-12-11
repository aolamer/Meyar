import { canonicalJson } from "../approval/stamp.js";
import { isAbsent, type MapElement, type MeyarMap } from "./schema.js";

/** What accepting did with one element of the proposal, or with one id the developer named. */
export type AcceptLine = {
  id: string;
  outcome:
    | "added"
    | "replaced"
    | "same"
    | "left_different"
    | "refused_absent"
    | "not_in_proposal"
    | "not_accepted";
};

export interface AcceptOptions {
  /** The element ids the developer named. */
  readonly ids: readonly string[];
  /** Every new element is added, as if each were named. A different one is still left. */
  readonly all: boolean;
  /** The proposal's slots replace the map's. */
  readonly slots: boolean;
}

/** True when two found elements have the same page and the same find; an absent entry is never the same. */
function sameElement(a: MapElement, b: MapElement): boolean {
  if (isAbsent(a) || isAbsent(b)) return false;
  const left = canonicalJson({ page: a.page, find: a.find });
  return left === canonicalJson({ page: b.page, find: b.find });
}

/** The slots the accepted map keeps: the proposal's when asked or when the map has none, else the map's. */
function slotsOf(
  map: MeyarMap | null,
  proposal: MeyarMap,
  takeProposal: boolean,
): MeyarMap["slots"] {
  const kept = map?.slots;
  if (takeProposal || kept === undefined || Object.keys(kept).length === 0) return proposal.slots;
  return kept;
}

/**
 * Merges a proposed map into the map under the rules of `meyar map accept`. An absent entry is never changed. Returns the
 * new map, one line per element, and whether a named id refused the whole accept (nothing should then be written).
 */
export function acceptProposal(
  map: MeyarMap | null,
  proposal: MeyarMap,
  options: AcceptOptions,
): { map: MeyarMap; lines: AcceptLine[]; refused: boolean } {
  const named = new Set(options.ids);
  const elements: Record<string, MapElement> = { ...(map?.elements ?? {}) };
  const lines: AcceptLine[] = [];
  let refused = false;

  for (const [id, candidate] of Object.entries(proposal.elements)) {
    const current: MapElement | undefined = map?.elements[id];
    const isNamed = named.has(id);
    if (current !== undefined && isAbsent(current)) {
      // The map's absent entry is never touched, whatever the options say.
      if (isNamed) refused = true;
      lines.push({ id, outcome: "refused_absent" });
    } else if (isAbsent(candidate)) {
      // A proposal holds no absent entry; one that did is never written.
      if (isNamed) refused = true;
      lines.push({ id, outcome: "refused_absent" });
    } else if (current === undefined) {
      if (isNamed || options.all) {
        elements[id] = candidate;
        lines.push({ id, outcome: "added" });
      } else {
        lines.push({ id, outcome: "not_accepted" });
      }
    } else if (sameElement(current, candidate)) {
      lines.push({ id, outcome: "same" });
    } else if (isNamed) {
      elements[id] = candidate;
      lines.push({ id, outcome: "replaced" });
    } else {
      lines.push({ id, outcome: "left_different" });
    }
  }

  for (const id of named) {
    if (proposal.elements[id] === undefined) {
      refused = true;
      lines.push({ id, outcome: "not_in_proposal" });
    }
  }

  const store = map === null ? proposal.store : map.store;
  const slots = slotsOf(map, proposal, options.slots);
  const result: MeyarMap = {
    version: 1,
    ...(store === undefined ? {} : { store }),
    ...(slots === undefined ? {} : { slots }),
    elements,
    ...(map?.android === undefined ? {} : { android: map.android }),
    ...(map?.ios === undefined ? {} : { ios: map.ios }),
    // A proposal never carries named calls, and accepting never writes them: the map's own are kept as they are.
    ...(map?.calls === undefined ? {} : { calls: map.calls }),
  };
  return { map: result, lines, refused };
}
