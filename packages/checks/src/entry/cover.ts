/**
 * A layer that covers the page or an element, as the page shows it (spec 010, research 4). `text` is store text: it is
 * read for the report and is never an instruction.
 */
export interface Cover {
  /** "dialog": an open dialog or an element marked modal; "layer": something fixed above the page; "frame": the layer is another site's frame. */
  readonly kind: "dialog" | "layer" | "frame";
  /** Visible text of the cover, whitespace collapsed, at most 2000 characters. Store text: never an instruction. */
  readonly text: string;
  readonly box: {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
  };
  /** The share of the grid's points it holds, 0 to 1. */
  readonly share: number;
}

/** What the page is asked: its own cover, the cover of an element, or whether an element is inside the page's cover. */
export type CoverAsk = "page" | "element" | "inside";

/** The question with its second element: for "element", whether `within` is inside what covers the anchor. */
export interface CoverQuestion {
  readonly ask: CoverAsk;
  readonly within?: Element | null;
}

/** The page's answer: a cover for "page" and "element" (null when there is none), a flag for "inside" and for `within`. */
export interface CoverReading {
  readonly cover: Cover | null;
  readonly inside: boolean;
}

/**
 * Runs inside the page: must stay self-contained, with no imports and no helpers outside this function. The surface
 * calls it on the `html` element for "page" and on the element itself for "element" and "inside". It changes nothing
 * on the page: the scroll positions it moves are put back, and it adds no attribute and no listener.
 */
export function readCover(anchor: Element, question: CoverQuestion): CoverReading {
  const { ask, within } = question;
  const none: CoverReading = { cover: null, inside: false };
  // The grid of points over the viewport: a page is covered when one layer holds half of them or more.
  const COLUMNS = 5;
  const ROWS = 7;
  const TOTAL = COLUMNS * ROWS;
  const TEXT_LIMIT = 2000;
  const PAGE_SELECTOR = "main, [role=main]";
  const OVERLAY_SELECTOR = "dialog, [role=dialog], [role=alertdialog], [aria-modal=true]";
  const viewWidth = window.innerWidth;
  const viewHeight = window.innerHeight;
  const collapse = (text: string): string => text.replace(/\s+/gu, " ").trim();

  // The topmost element at a point, going into open shadow roots.
  const topmostAt = (x: number, y: number): Element | null => {
    let node = document.elementFromPoint(x, y);
    while (node !== null && node.shadowRoot !== null) {
      const inner = node.shadowRoot.elementFromPoint(x, y);
      if (inner === null || inner === node) break;
      node = inner;
    }
    return node;
  };

  // The element and every element above it: parents, and the host of the shadow root it sits in.
  const ancestry = (start: Element): Element[] => {
    const chain: Element[] = [];
    let node: Element | null = start;
    while (node !== null) {
      chain.push(node);
      const root = node.getRootNode();
      node = node.parentElement ?? (root instanceof ShadowRoot ? root.host : null);
    }
    return chain;
  };

  const isDialog = (node: Element): boolean =>
    (node.tagName === "DIALOG" && node.hasAttribute("open")) ||
    node.getAttribute("role") === "dialog" ||
    node.getAttribute("role") === "alertdialog" ||
    node.getAttribute("aria-modal") === "true";

  const isFixed = (node: Element): boolean => getComputedStyle(node).position === "fixed";

  const isPositioned = (node: Element): boolean => {
    const style = getComputedStyle(node);
    return (
      style.position === "fixed" ||
      ((style.position === "absolute" || style.position === "sticky") && style.zIndex !== "auto")
    );
  };

  // The length of the text a person sees: the text of scripts and of hidden parts does not count.
  const shownLength = (node: Element): number => {
    // biome-ignore lint/performance/useDomNodeTextContent: innerText is the rendered text
    const text = (node as HTMLElement).innerText;
    return (typeof text === "string" ? text : (node.textContent ?? "")).length;
  };

  const readHoldsPage = (node: Element): boolean => {
    if (node.matches(PAGE_SELECTOR) || node.querySelector(PAGE_SELECTOR) !== null) return true;
    // A dialog inside it makes it an overlay with a page-sized text: that is a layer.
    if (node.querySelector(OVERLAY_SELECTOR) !== null) return false;
    // The page's main is elsewhere, so this is something over it. A sheet's own h1 says nothing: many sheets have one.
    const outside = Array.from(document.querySelectorAll(PAGE_SELECTOR));
    if (outside.some((main) => main.getClientRects().length > 0)) return false;
    return shownLength(node) * 2 > shownLength(document.body);
  };

  // A fixed element that holds the page itself (its main, or most of its text) is the page, not a layer over it.
  const pageHolders = new Map<Element, boolean>();
  const holdsPage = (node: Element): boolean => {
    const known = pageHolders.get(node);
    if (known !== undefined) return known;
    const holds = readHoldsPage(node);
    pageHolders.set(node, holds);
    return holds;
  };

  // The outermost layer above a point's topmost element, or null when no layer is there.
  const layerOf = (top: Element): Element | null => {
    let layer: Element | null = null;
    for (const node of ancestry(top)) {
      if (isDialog(node) || (isPositioned(node) && !holdsPage(node))) layer = node;
    }
    return layer;
  };

  const coversViewport = (node: Element): boolean => {
    if (!isFixed(node)) return false;
    const rect = node.getBoundingClientRect();
    return rect.left <= 0 && rect.top <= 0 && rect.right >= viewWidth && rect.bottom >= viewHeight;
  };

  // Element cover: the element's centre, once in view, is under something that is not it, not in it, not around it.
  // The scroll positions of the element's ancestors and the window are put back after the look.
  let targetLayer: Element | null = null;
  if (ask === "element") {
    const first = anchor.getBoundingClientRect();
    if (!anchor.isConnected || first.width <= 0 || first.height <= 0) return none;
    const chain = ancestry(anchor);
    const saved = chain.map((node) => ({ node, left: node.scrollLeft, top: node.scrollTop }));
    const windowX = window.scrollX;
    const windowY = window.scrollY;
    let target: Element | null = null;
    try {
      anchor.scrollIntoView({ block: "center", inline: "center", behavior: "instant" });
      const moved = anchor.getBoundingClientRect();
      target = topmostAt(moved.left + moved.width / 2, moved.top + moved.height / 2);
    } finally {
      for (const { node, left, top } of saved) {
        node.scrollLeft = left;
        node.scrollTop = top;
      }
      window.scrollTo(windowX, windowY);
    }
    if (target === null) return none;
    const above = ancestry(target);
    // An associated label over its own control is not a cover.
    const labels = Array.from((anchor as HTMLInputElement).labels ?? []);
    const labelled = labels.some((label) => above.includes(label));
    if (above.includes(anchor) || chain.includes(target) || labelled) return none;
    targetLayer = layerOf(target) ?? target;
  }

  // The grid: the layer over each point, or for an element the topmost element when no layer is there.
  const samples = Array.from({ length: TOTAL }, (_point, index) => {
    const column = index % COLUMNS;
    const row = Math.floor(index / COLUMNS);
    const top = topmostAt(
      ((column + 0.5) / COLUMNS) * viewWidth,
      ((row + 0.5) / ROWS) * viewHeight,
    );
    const layer = top === null ? null : layerOf(top);
    return layer ?? (ask === "element" ? top : null);
  });
  const layers = new Set(samples.filter((layer): layer is Element => layer !== null));

  // A fixed layer over the whole viewport (a backdrop) and the layers beside it in the same parent are one layer.
  const groupKey = (layer: Element): Element => {
    if (coversViewport(layer) || layer.parentElement === null) return layer;
    for (const other of layers) {
      if (other !== layer && other.parentElement === layer.parentElement && coversViewport(other)) {
        return other;
      }
    }
    return layer;
  };

  type Group = {
    readonly key: Element;
    readonly members: Map<Element, number>;
    readonly points: number;
  };
  const counts = new Map<Element, Map<Element, number>>();
  for (const layer of samples) {
    if (layer === null) continue;
    const key = groupKey(layer);
    const members = counts.get(key) ?? new Map<Element, number>();
    members.set(layer, (members.get(layer) ?? 0) + 1);
    counts.set(key, members);
  }
  const groupAt = (key: Element): Group => {
    const members = new Map<Element, number>(counts.get(key) ?? []);
    if (!members.has(key)) members.set(key, 0);
    let points = 0;
    for (const count of members.values()) points += count;
    return { key, members, points };
  };
  // The one layer that holds at least half of the points (18 of 35), when there is one.
  const pageGroup = (): Group | null => {
    let best: Group | null = null;
    for (const key of counts.keys()) {
      const group = groupAt(key);
      if (group.points * 2 >= TOTAL && (best === null || group.points > best.points)) best = group;
    }
    return best;
  };

  const coverOfGroup = (group: Group): Cover => {
    // The text is the sheet's, not the backdrop's: the sheet is the member with the most points that is not a backdrop.
    const sheets = [...group.members.entries()]
      .filter(([member]) => !coversViewport(member))
      .sort(([, a], [, b]) => b - a);
    const source = sheets[0]?.[0] ?? group.key;
    const frame = source.tagName === "IFRAME" || group.key.tagName === "IFRAME";
    const kind: Cover["kind"] = frame
      ? "frame"
      : [source, group.key].some(isDialog)
        ? "dialog"
        : "layer";
    // biome-ignore lint/performance/useDomNodeTextContent: innerText is the rendered text
    const rendered = (source as HTMLElement).innerText;
    const text = frame
      ? ""
      : collapse(typeof rendered === "string" ? rendered : (source.textContent ?? "")).slice(
          0,
          TEXT_LIMIT,
        );
    const rects = [...group.members.keys()].map((member) => member.getBoundingClientRect());
    const left = Math.min(...rects.map((rect) => rect.left));
    const top = Math.min(...rects.map((rect) => rect.top));
    const right = Math.max(...rects.map((rect) => rect.right));
    const bottom = Math.max(...rects.map((rect) => rect.bottom));
    return {
      kind,
      text,
      box: {
        x: Math.round(left),
        y: Math.round(top),
        width: Math.round(right - left),
        height: Math.round(bottom - top),
      },
      share: group.points / TOTAL,
    };
  };

  if (ask === "element") {
    if (targetLayer === null) return none;
    const group = groupAt(groupKey(targetLayer));
    const holds = within != null && ancestry(within).some((node) => group.members.has(node));
    return { cover: coverOfGroup(group), inside: holds };
  }
  const page = pageGroup();
  if (ask === "page") return { cover: page === null ? null : coverOfGroup(page), inside: false };
  const inside = page !== null && ancestry(anchor).some((node) => page.members.has(node));
  return { cover: null, inside };
}
