import { describe, expect, it } from "vitest";
import type { ScreenNode } from "../src/android/types.js";
import { adaptSnapshot, TREE_LIMITS, type TreeContext, TreeError } from "../src/ios/tree.js";

const CONTEXT: TreeContext = {
  id: 7,
  takenAt: 1234,
  scale: 3,
  bundleId: "com.example.demo",
  foreground: true,
};

interface Overrides {
  readonly order?: number;
  readonly depth?: number;
  readonly parent?: number | null;
  readonly children?: number[];
  readonly type?: string;
  readonly identifier?: string;
  readonly label?: string;
  readonly value?: string | null;
  readonly placeholder?: string | null;
  readonly frame?: { x: number; y: number; width: number; height: number };
  readonly enabled?: boolean;
  readonly selected?: boolean;
  readonly focused?: boolean;
  readonly secure?: boolean;
  readonly hittable?: boolean;
}

/** One helper element with sensible defaults; a test changes only what it is about. */
function element(overrides: Overrides = {}): Record<string, unknown> {
  return {
    order: 0,
    depth: 0,
    parent: null,
    children: [],
    type: "other",
    identifier: "",
    label: "",
    value: null,
    placeholder: null,
    frame: { x: 0, y: 0, width: 10, height: 10 },
    enabled: true,
    selected: false,
    focused: false,
    secure: false,
    ...overrides,
  };
}

/** A snapshot of the given elements (already numbered by the caller), not truncated unless said. */
function snapshot(elements: Record<string, unknown>[], truncated = false): unknown {
  return { elements, truncated };
}

/** The node of a one-element snapshot. */
function single(overrides: Overrides = {}): ScreenNode {
  const [node] = adaptSnapshot(snapshot([element(overrides)]), CONTEXT).nodes;
  if (!node) throw new Error("the snapshot had no node");
  return node;
}

/** The kind of the refusal `run` raises, or `accepted` when it raises nothing. */
function refusal(run: () => unknown): string {
  try {
    run();
  } catch (error) {
    return error instanceof TreeError ? error.kind : `not a refusal: ${String(error)}`;
  }
  return "accepted";
}

describe("the snapshot as a whole", () => {
  it("keeps the id and the time, and the bundle identifier as the active package when the app is in front", () => {
    const result = adaptSnapshot(snapshot([element()]), CONTEXT);
    expect(result.id).toBe(7);
    expect(result.takenAt).toBe(1234);
    expect(result.activePackage).toBe("com.example.demo");
    expect(result.nodes[0]?.package).toBe("com.example.demo");
  });

  it("reports no active package when the app is not in front, but still reads the tree", () => {
    const result = adaptSnapshot(snapshot([element()]), { ...CONTEXT, foreground: false });
    expect(result.activePackage).toBeNull();
    expect(result.nodes).toHaveLength(1);
  });

  it("reports no active package for an empty tree", () => {
    const result = adaptSnapshot(snapshot([]), CONTEXT);
    expect(result.activePackage).toBeNull();
    expect(result.nodes).toEqual([]);
  });

  it("keeps the order, depth, parent and children of a tree in reading order", () => {
    const result = adaptSnapshot(
      snapshot([
        element({ order: 0, depth: 0, parent: null, children: [1, 2] }),
        element({ order: 1, depth: 1, parent: 0, children: [] }),
        element({ order: 2, depth: 1, parent: 0, children: [3] }),
        element({ order: 3, depth: 2, parent: 2, children: [] }),
      ]),
      CONTEXT,
    );
    expect(result.nodes.map((node) => [node.order, node.depth, node.parent])).toEqual([
      [0, 0, null],
      [1, 1, 0],
      [2, 1, 0],
      [3, 2, 2],
    ]);
    expect(result.nodes[0]?.children).toEqual([1, 2]);
    expect(result.nodes[2]?.children).toEqual([3]);
  });

  it("turns a frame in points into pixel bounds, rounding each edge", () => {
    const node = single({ frame: { x: 10.2, y: 20.5, width: 100.4, height: 50 } });
    expect(node.bounds).toEqual({ left: 31, top: 62, right: 332, bottom: 212 });
  });
});

// One test per row of the element-type table of research.md section 5.
describe("the element types", () => {
  const rows: [string, string, Overrides, Partial<ScreenNode>][] = [
    ["textField", "android.widget.EditText", { value: "typed" }, { text: "typed" }],
    ["searchField", "android.widget.EditText", { value: "query" }, { text: "query" }],
    ["textView", "android.widget.EditText", { value: "long text" }, { text: "long text" }],
    [
      "secureTextField",
      "android.widget.EditText",
      { secure: true, label: "Password", value: null },
      { password: true, text: "Password" },
    ],
    [
      "button",
      "android.widget.Button",
      { label: "Save" },
      { clickable: true, contentDesc: "Save" },
    ],
    ["link", "android.widget.Button", { label: "Terms" }, { clickable: true }],
    ["switch", "android.widget.Switch", { value: "1" }, { checkable: true, checked: true }],
    ["toggle", "android.widget.Switch", { value: "on" }, { checkable: true, checked: true }],
    ["checkBox", "android.widget.CheckBox", { value: "0" }, { checkable: true, checked: false }],
    [
      "radioButton",
      "android.widget.RadioButton",
      { value: "1" },
      { checkable: true, checked: true },
    ],
    ["staticText", "android.widget.TextView", { label: "Total" }, { text: "Total" }],
    ["image", "android.widget.ImageView", { label: "Logo" }, { contentDesc: "Logo" }],
    ["scrollView", "android.widget.ScrollView", {}, { scrollable: true }],
    ["table", "android.widget.ScrollView", {}, { scrollable: true }],
    ["collectionView", "android.widget.ScrollView", {}, { scrollable: true }],
    ["cell", "android.view.View", { label: "Row" }, { clickable: true }],
    ["segmentedControl", "android.view.View", { label: "Tabs" }, { clickable: true }],
    ["window", "android.view.View", {}, { clickable: false, scrollable: false }],
  ];

  it.each(rows)("maps %s to its class and flags", (type, className, overrides, expected) => {
    const node = single({ type, ...overrides });
    expect(node.className).toBe(className);
    expect(node).toMatchObject(expected);
  });

  it("maps an unknown type to a plain View, including names that are inherited object properties", () => {
    expect(single({ type: "constructor" }).className).toBe("android.view.View");
    expect(single({ type: "__proto__" }).className).toBe("android.view.View");
  });
});

describe("the field mapping", () => {
  it("sends the identifier to resourceId and the label to contentDesc", () => {
    const node = single({ identifier: "save-button", label: "Save", type: "button" });
    expect(node.resourceId).toBe("save-button");
    expect(node.contentDesc).toBe("Save");
  });

  it("sends the placeholder to hint", () => {
    const node = single({ type: "textField", placeholder: "Enter amount", value: "" });
    expect(node.hint).toBe("Enter amount");
  });

  it("never shows a secure field's value: the label is the text", () => {
    const node = single({ type: "secureTextField", secure: true, label: "PIN", value: null });
    expect(node.text).toBe("PIN");
    expect(node.password).toBe(true);
  });

  it("carries the element's own enabled, selected and focused flags", () => {
    const node = single({ enabled: false, selected: true, focused: true });
    expect(node).toMatchObject({ enabled: false, selected: true, focused: true });
  });

  it("gives an input or a control the focusable flag, and not a plain text", () => {
    expect(single({ type: "textField" }).focusable).toBe(true);
    expect(single({ type: "button" }).focusable).toBe(true);
    expect(single({ type: "staticText" }).focusable).toBe(false);
  });

  it("gives drawingOrder the element's order, since the helper sends no z-order", () => {
    const result = adaptSnapshot(
      snapshot([element({ order: 0, children: [1] }), element({ order: 1, depth: 1, parent: 0 })]),
      CONTEXT,
    );
    expect(result.nodes[1]?.drawingOrder).toBe(1);
  });
});

describe("a hostile tree", () => {
  it("refuses a snapshot the helper says it cut short", () => {
    expect(refusal(() => adaptSnapshot(snapshot([element()], true), CONTEXT))).toBe("truncated");
  });

  it("refuses more elements than the helper may send", () => {
    const many = Array.from({ length: TREE_LIMITS.maxElements + 1 }, (_, order) =>
      element({ order, depth: order === 0 ? 0 : 1, parent: order === 0 ? null : 0 }),
    );
    expect(refusal(() => adaptSnapshot(snapshot(many), CONTEXT))).toBe("too_many_nodes");
  });

  it("refuses a snapshot larger than the byte limit", () => {
    const huge = "x".repeat(1_000_000);
    const big = Array.from({ length: 5 }, (_, order) =>
      element({ order, depth: order === 0 ? 0 : 1, parent: order === 0 ? null : 0, label: huge }),
    );
    expect(refusal(() => adaptSnapshot(snapshot(big), CONTEXT))).toBe("oversize");
  });

  it("refuses an element deeper than the helper's depth cap", () => {
    const last = TREE_LIMITS.maxDepth + 1;
    const chain = Array.from({ length: last + 1 }, (_, order) =>
      element({
        order,
        depth: order,
        parent: order === 0 ? null : order - 1,
        children: order === last ? [] : [order + 1],
      }),
    );
    expect(refusal(() => adaptSnapshot(snapshot(chain), CONTEXT))).toBe("too_deep");
  });

  it("refuses a repeated order, which would name two elements by one number", () => {
    const repeated = [
      element({ order: 0, children: [1] }),
      element({ order: 0, depth: 1, parent: 0 }),
    ];
    expect(refusal(() => adaptSnapshot(snapshot(repeated), CONTEXT))).toBe("malformed");
  });

  it("refuses a child that does not name its parent", () => {
    const broken = [
      element({ order: 0, children: [1] }),
      element({ order: 1, depth: 0, parent: null }),
    ];
    expect(refusal(() => adaptSnapshot(snapshot(broken), CONTEXT))).toBe("malformed");
  });

  it("refuses a frame that is not finite or has a negative size", () => {
    const nan = snapshot([element({ frame: { x: Number.NaN, y: 0, width: 1, height: 1 } })]);
    const negative = snapshot([element({ frame: { x: 0, y: 0, width: -1, height: 1 } })]);
    expect(refusal(() => adaptSnapshot(nan, CONTEXT))).toBe("malformed");
    expect(refusal(() => adaptSnapshot(negative, CONTEXT))).toBe("malformed");
  });

  it("refuses a field of the wrong kind", () => {
    const wrong = snapshot([element({ label: 5 as unknown as string })]);
    expect(refusal(() => adaptSnapshot(wrong, CONTEXT))).toBe("malformed");
  });

  it("refuses a scale that is not a positive number", () => {
    expect(refusal(() => adaptSnapshot(snapshot([element()]), { ...CONTEXT, scale: 0 }))).toBe(
      "bad_scale",
    );
  });

  it("cleans control characters and direction marks out of a label, and collapses its white space", () => {
    const node = single({ label: "Pay\u0000now‮\tand\n  go‏" });
    expect(node.contentDesc).toBe("Paynow and go");
  });

  it("cuts a text that is longer than the limit, counted in characters", () => {
    const node = single({ type: "staticText", label: "a".repeat(TREE_LIMITS.maxText + 50) });
    expect(node.text).toHaveLength(TREE_LIMITS.maxText);
  });

  it("does not check a plain text just because its value is 1", () => {
    expect(single({ type: "staticText", value: "1" }).checked).toBe(false);
  });
});
