import type { ElementDefinition } from "./schema.js";

/**
 * The prefix of the ids a project names for its own elements in meyar-rules/elements.yaml. A pack
 * never defines one, so a project's id can never clash with a pack's.
 */
export const OWN_PREFIX = "own.";

/** A project names what it checks, not its whole store: more than this is refused, with the line. */
export const MAX_OWN_ELEMENTS = 60;

export interface OwnElement {
  readonly id: string;
  readonly definition: ElementDefinition;
}

/** True for an id the project owns. Only such ids may be pressed, chosen or opened by a journey. */
export function isOwnElement(id: string): boolean {
  return id.startsWith(OWN_PREFIX);
}

/**
 * The own elements of a pack, sorted by id. An element here is a reading aid only: an element never
 * grants a permission, and the safety gate does not read this list.
 */
export function ownElementsOf(pack: {
  readonly elements: ReadonlyMap<string, ElementDefinition>;
}): OwnElement[] {
  return [...pack.elements.entries()]
    .filter(([id]) => isOwnElement(id))
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([id, definition]) => ({ id, definition }));
}
