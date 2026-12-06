import { describe, expect, it } from "vitest";
import { readDirection } from "../src/android/direction.js";
import type { Bounds, ScreenNode } from "../src/android/types.js";
import { readRecorded } from "./support/recorded.js";

/** Builds one node; every field the reader does not use takes an empty default. */
function node(order: number, fields: Partial<ScreenNode> & { bounds: Bounds }): ScreenNode {
  return {
    order,
    depth: 0,
    parent: null,
    children: [],
    text: "",
    resourceId: "",
    className: "",
    package: "",
    contentDesc: "",
    hint: "",
    checkable: false,
    checked: false,
    clickable: false,
    enabled: true,
    focusable: false,
    focused: false,
    scrollable: false,
    longClickable: false,
    password: false,
    selected: false,
    drawingOrder: order,
    ...fields,
  };
}

function box(left: number, top: number, right: number, bottom: number): Bounds {
  return { left, top, right, bottom };
}

/** A container (order 0) whose children are the given leaves, each labelled `text`, on the given boxes. */
function row(items: { text: string; bounds: Bounds }[]): ScreenNode[] {
  const leaves = items.map((item, index) =>
    node(index + 1, { text: item.text, bounds: item.bounds, depth: 1, parent: 0 }),
  );
  const container = node(0, {
    bounds: box(0, 0, 1080, 2400),
    children: leaves.map((leaf) => leaf.order),
    resourceId: "row",
  });
  return [container, ...leaves];
}

/** Parses the attributes of the dump's `<node>` tags into `ScreenNode`s. Test helper only, not the dump reader. */
function parseDumpForTest(xml: string): ScreenNode[] {
  const nodes: ScreenNode[] = [];
  const childLists: number[][] = [];
  const open: number[] = [];
  const tag = /<node\b([^>]*?)(\/?)>|<\/node>/gu;
  for (const match of xml.matchAll(tag)) {
    if (match[0] === "</node>") {
      open.pop();
      continue;
    }
    const attrs = new Map<string, string>();
    for (const pair of (match[1] ?? "").matchAll(/([\w-]+)="([^"]*)"/gu)) {
      attrs.set(pair[1] ?? "", decode(pair[2] ?? ""));
    }
    const order = nodes.length;
    const parent = open.at(-1) ?? null;
    const bounds = /\[(\d+),(\d+)\]\[(\d+),(\d+)\]/u.exec(attrs.get("bounds") ?? "");
    const [l, t, r, b] = [1, 2, 3, 4].map((i) => Number(bounds?.[i] ?? 0));
    const kids: number[] = [];
    childLists.push(kids);
    const made: ScreenNode = {
      order,
      depth: open.length,
      parent,
      children: kids,
      text: attrs.get("text") ?? "",
      resourceId: attrs.get("resource-id") ?? "",
      className: attrs.get("class") ?? "",
      package: attrs.get("package") ?? "",
      contentDesc: attrs.get("content-desc") ?? "",
      hint: attrs.get("hint") ?? "",
      checkable: false,
      checked: false,
      clickable: false,
      enabled: true,
      focusable: false,
      focused: false,
      scrollable: false,
      longClickable: false,
      password: false,
      selected: false,
      bounds: { left: l ?? 0, top: t ?? 0, right: r ?? 0, bottom: b ?? 0 },
      drawingOrder: Number(attrs.get("drawing-order") ?? order),
    };
    nodes.push(made);
    if (parent !== null) childLists[parent]?.push(order);
    if (match[2] !== "/") open.push(order);
  }
  return nodes;
}

function decode(value: string): string {
  return value
    .replace(/&quot;/gu, '"')
    .replace(/&apos;/gu, "'")
    .replace(/&lt;/gu, "<")
    .replace(/&gt;/gu, ">")
    .replace(/&amp;/gu, "&");
}

function orderOf(nodes: readonly ScreenNode[], resourceId: string): number {
  const found = nodes.find((candidate) => candidate.resourceId === resourceId);
  if (found === undefined) throw new Error(`no node tagged ${resourceId}`);
  return found.order;
}

describe("readDirection on the recorded dumps", () => {
  it("reads right-to-left from the app's own RTL layout", () => {
    const nodes = parseDumpForTest(readRecorded("08-direction/rtl-dump.txt"));
    expect(readDirection(nodes, orderOf(nodes, "row"))).toBe(1);
  });

  it("reads left-to-right when the app forces LTR", () => {
    const nodes = parseDumpForTest(readRecorded("08-direction/ltr-dump.txt"));
    expect(readDirection(nodes, orderOf(nodes, "row"))).toBe(0);
  });
});

describe("readDirection on hand-built nodes", () => {
  it("returns null for a column: no two leaves are side by side", () => {
    const nodes = row([
      { text: "one", bounds: box(0, 0, 200, 50) },
      { text: "two", bounds: box(0, 60, 200, 110) },
      { text: "three", bounds: box(0, 120, 200, 170) },
    ]);
    expect(readDirection(nodes, 0)).toBeNull();
  });

  it("returns null on a tie", () => {
    const nodes = row([
      { text: "a", bounds: box(500, 0, 600, 50) },
      { text: "b", bounds: box(400, 0, 450, 50) },
      { text: "c", bounds: box(0, 0, 100, 50) },
      { text: "d", bounds: box(200, 0, 300, 50) },
    ]);
    expect(readDirection(nodes, 0)).toBeNull();
  });

  it("reads 1 when two rows are right-to-left and one is left-to-right", () => {
    const nodes = row([
      { text: "a", bounds: box(500, 0, 600, 50) },
      { text: "b", bounds: box(400, 0, 450, 50) },
      { text: "c", bounds: box(0, 100, 100, 150) },
      { text: "d", bounds: box(200, 100, 300, 150) },
      { text: "e", bounds: box(700, 200, 800, 250) },
      { text: "f", bounds: box(600, 200, 650, 250) },
    ]);
    expect(readDirection(nodes, 0)).toBe(1);
  });

  it("does not pair leaves whose vertical overlap is below half the shorter height", () => {
    const nodes = row([
      { text: "a", bounds: box(500, 0, 600, 100) },
      { text: "b", bounds: box(0, 80, 100, 180) },
    ]);
    expect(readDirection(nodes, 0)).toBeNull();
  });

  it("does not pair leaves that overlap horizontally", () => {
    const nodes = row([
      { text: "a", bounds: box(500, 0, 600, 50) },
      { text: "b", bounds: box(550, 0, 650, 50) },
    ]);
    expect(readDirection(nodes, 0)).toBeNull();
  });

  it("returns null when the container does not exist", () => {
    const nodes = row([
      { text: "a", bounds: box(500, 0, 600, 50) },
      { text: "b", bounds: box(0, 0, 100, 50) },
    ]);
    expect(readDirection(nodes, 99)).toBeNull();
  });

  it("ignores a leaf with empty text and no description", () => {
    const nodes = row([
      { text: "a", bounds: box(500, 0, 600, 50) },
      { text: "   ", bounds: box(400, 0, 450, 50) },
      { text: "c", bounds: box(0, 0, 100, 50) },
    ]);
    // "a" pairs with "c" (not with the blank leaf): a is right of c, so right-to-left.
    expect(readDirection(nodes, 0)).toBe(1);
  });

  it("does not use a non-leaf that carries text", () => {
    // Node 1 has text and a child, so it is a container and must not count as a leaf. Its child is blank.
    const container = node(0, { bounds: box(0, 0, 1080, 2400), children: [1, 2] });
    const parentWithText = node(1, {
      text: "outer",
      bounds: box(500, 0, 600, 50),
      parent: 0,
      children: [3],
    });
    const plain = node(2, { text: "x", bounds: box(0, 0, 100, 50), parent: 0 });
    const blankChild = node(3, { bounds: box(500, 0, 600, 50), parent: 1 });
    expect(readDirection([container, parentWithText, plain, blankChild], 0)).toBeNull();
  });

  it("walks 5000 nested containers without recursion", () => {
    const depth = 5000;
    const nodes: ScreenNode[] = [];
    for (let i = 0; i < depth; i += 1) {
      nodes.push(
        node(i, {
          bounds: box(0, 0, 1080, 2400),
          children: [i + 1],
          parent: i === 0 ? null : i - 1,
        }),
      );
    }
    const deepest = node(depth, {
      bounds: box(0, 0, 1080, 2400),
      children: [depth + 1, depth + 2],
      parent: depth - 1,
    });
    // The first item is on the right, so the row reads right-to-left.
    const first = node(depth + 1, { text: "first", bounds: box(500, 0, 600, 50), parent: depth });
    const second = node(depth + 2, { text: "second", bounds: box(0, 0, 100, 50), parent: depth });
    nodes.push(deepest, first, second);
    const started = performance.now();
    expect(readDirection(nodes, 0)).toBe(1);
    expect(performance.now() - started).toBeLessThan(1000);
  });
});
