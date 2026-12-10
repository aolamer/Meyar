import type { Bounds, ScreenNode } from "./types.js";

/**
 * Reads the layout direction of a mapped container from the geometry the dump does carry (research.md section 10).
 *
 * Among the container's descendants, the leaves with a visible label (non-empty trimmed text or content description)
 * and an area are taken in document order. Consecutive pairs of them that sit side by side on one line are the
 * rows. In a row whose first item is to the right of the next, the reading is right-to-left; otherwise
 * left-to-right. The result is 1 when strictly more rows read right-to-left, 0 when strictly more read
 * left-to-right, and null when there is no such row or the counts tie.
 *
 * Each leaf belongs to at most one pair: pairs are taken greedily in document order. The walk is iterative, so a
 * deep dump cannot overflow the stack.
 *
 * `skip` names leaves that are not read: the nodes of a banner or a ticker that kept changing while the screen was read
 * (`moving.ts`). The direction of a page is the same wherever on it it is read, so the rows that held still say it.
 */
export function readDirection(
  nodes: readonly ScreenNode[],
  container: number,
  skip?: ReadonlySet<number>,
): 0 | 1 | null {
  const byOrder = new Map<number, ScreenNode>();
  for (const node of nodes) byOrder.set(node.order, node);
  const start = byOrder.get(container);
  if (start === undefined) return null;

  const leaves = labelledLeaves(byOrder, start, skip);
  let rightToLeft = 0;
  let leftToRight = 0;
  let index = 0;
  while (index + 1 < leaves.length) {
    const first = leaves[index];
    const second = leaves[index + 1];
    if (first !== undefined && second !== undefined && sideBySide(first.bounds, second.bounds)) {
      if (first.bounds.left > second.bounds.left) rightToLeft += 1;
      else leftToRight += 1;
      index += 2;
    } else {
      index += 1;
    }
  }
  if (rightToLeft === leftToRight) return null;
  return rightToLeft > leftToRight ? 1 : 0;
}

/** The descendants of `start` that are labelled leaves with an area, in document (pre-)order. */
function labelledLeaves(
  byOrder: ReadonlyMap<number, ScreenNode>,
  start: ScreenNode,
  skip: ReadonlySet<number> | undefined,
): ScreenNode[] {
  const leaves: ScreenNode[] = [];
  const pending: number[] = [...start.children].reverse();
  while (pending.length > 0) {
    const order = pending.pop();
    if (order === undefined) break;
    const node = byOrder.get(order);
    if (node === undefined) continue;
    if (node.children.length === 0) {
      if (isLabelled(node) && hasArea(node.bounds) && skip?.has(order) !== true) leaves.push(node);
    } else {
      for (const child of [...node.children].reverse()) pending.push(child);
    }
  }
  return leaves;
}

function isLabelled(node: ScreenNode): boolean {
  return node.text.trim() !== "" || node.contentDesc.trim() !== "";
}

function hasArea(bounds: Bounds): boolean {
  return bounds.right > bounds.left && bounds.bottom > bounds.top;
}

/** Vertical extents overlap by at least half of the shorter height, and the horizontal extents do not overlap. */
function sideBySide(p: Bounds, q: Bounds): boolean {
  const shorter = Math.min(p.bottom - p.top, q.bottom - q.top);
  const overlapVertical = Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top);
  const apart = p.right <= q.left || q.right <= p.left;
  return overlapVertical * 2 >= shorter && apart;
}
