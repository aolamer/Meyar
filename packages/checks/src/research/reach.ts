export type Kind =
  | "home"
  | "category"
  | "product"
  | "search"
  | "cart"
  | "checkout"
  | "content"
  | "unknown";

export interface ObservedPage {
  readonly id: string;
  readonly kind: Kind;
  readonly links_to: readonly string[];
}

export interface Reach {
  readonly kind: Exclude<Kind, "unknown">;
  readonly reached: boolean;
  readonly first_page: string | null;
  readonly steps: number | null;
}

/** The kinds the report counts, in the order the report lists them; `unknown` is never counted. */
const REACHABLE_KINDS: readonly Exclude<Kind, "unknown">[] = [
  "home",
  "category",
  "product",
  "search",
  "cart",
  "checkout",
  "content",
];

/**
 * One entry per kind except "unknown", in this order: home, category, product, search, cart,
 * checkout, content. `pages[0]` is the start page. The least number of link steps from the start
 * page to the first page of each kind; among pages of equal distance the one that comes first in
 * `pages` order wins. Only opened pages are nodes: a link to a page that was never opened leads
 * nowhere, and a page that cannot be reached from the start is not reached even if it exists.
 */
export function reachOf(pages: readonly ObservedPage[]): Reach[] {
  const byId = new Map<string, ObservedPage>();
  for (const page of pages) if (!byId.has(page.id)) byId.set(page.id, page);

  // Breadth-first over opened pages; the steps map doubles as the visited set, so a cycle ends.
  const stepsOf = new Map<string, number>();
  const start = pages[0];
  if (start !== undefined) {
    stepsOf.set(start.id, 0);
    const queue: Array<{ page: ObservedPage; steps: number }> = [{ page: start, steps: 0 }];
    for (let head = 0; head < queue.length; head += 1) {
      const current = queue[head];
      if (current === undefined) continue;
      const next = current.steps + 1;
      for (const id of current.page.links_to) {
        const linked = byId.get(id);
        if (linked === undefined || stepsOf.has(linked.id)) continue;
        stepsOf.set(linked.id, next);
        queue.push({ page: linked, steps: next });
      }
    }
  }

  const first = new Map<Exclude<Kind, "unknown">, { page: string; steps: number }>();
  // Scanning the pages in the order they were opened keeps, among the pages of a kind at the least
  // distance, the one that was opened first.
  for (const page of pages) {
    if (page.kind === "unknown") continue;
    const steps = stepsOf.get(page.id);
    if (steps === undefined) continue;
    const known = first.get(page.kind);
    if (known === undefined || steps < known.steps) {
      first.set(page.kind, { page: page.id, steps });
    }
  }

  return REACHABLE_KINDS.map((kind) => {
    const found = first.get(kind);
    if (found === undefined) return { kind, reached: false, first_page: null, steps: null };
    return { kind, reached: true, first_page: found.page, steps: found.steps };
  });
}
