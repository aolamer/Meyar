import { describe, expect, it } from "vitest";
import { parseDump } from "../src/android/dump.js";
import { candidateOf, MAX_MATCHES, resolveFind } from "../src/android/find.js";
import type { ScreenNode, Snapshot } from "../src/android/types.js";
import { readRecorded } from "./support/recorded.js";

const APP = "dev.meyar.demo.store";
const OTHER = "com.example.other";
const EDIT = "android.widget.EditText";
const TEXT = "android.widget.TextView";
const VIEW = "android.view.View";

interface Spec {
  readonly cls: string;
  readonly text?: string;
  readonly id?: string;
  readonly desc?: string;
  readonly pkg?: string;
  readonly clickable?: boolean;
  readonly bounds?: readonly [number, number, number, number];
  readonly children?: readonly Spec[];
}

/** Dump-shaped nodes from a small tree; `order` is the index and children follow their parent. */
function build(root: Spec): ScreenNode[] {
  const nodes: ScreenNode[] = [];
  const add = (spec: Spec, depth: number, parent: number | null): void => {
    const order = nodes.length;
    const childOrders: number[] = [];
    const [left, top, right, bottom] = spec.bounds ?? [0, 0, 100, 100];
    nodes.push({
      order,
      depth,
      parent,
      children: childOrders,
      text: spec.text ?? "",
      resourceId: spec.id ?? "",
      className: spec.cls,
      package: spec.pkg ?? APP,
      contentDesc: spec.desc ?? "",
      hint: "",
      checkable: false,
      checked: false,
      clickable: spec.clickable ?? false,
      enabled: true,
      focusable: false,
      focused: false,
      scrollable: false,
      longClickable: false,
      password: false,
      selected: false,
      bounds: { left, top, right, bottom },
      drawingOrder: 0,
    });
    for (const child of spec.children ?? []) {
      childOrders.push(nodes.length);
      add(child, depth + 1, order);
    }
  };
  add(root, 0, null);
  return nodes;
}

function snapshotOf(nodes: ScreenNode[]): Snapshot {
  return { id: 1, takenAt: 0, activePackage: APP, nodes };
}

function at(nodes: readonly ScreenNode[], order: number): ScreenNode {
  const node = nodes[order];
  if (node === undefined) throw new Error(`no node ${order}`);
  return node;
}

/** The recorded `03-tags` dump, parsed as the adb layer parses it. */
function recorded(): Snapshot {
  const text = readRecorded("03-tags/dump.txt");
  const xml = text.slice(0, text.lastIndexOf("</hierarchy>") + "</hierarchy>".length);
  return parseDump(xml, 1, 0);
}

function idOf(snapshot: Snapshot, orders: readonly number[]): string[] {
  return orders.map((order) => at(snapshot.nodes, order).resourceId);
}

describe("finds on the recorded dump", () => {
  const snapshot = recorded();

  it("finds a tagged node by its id", () => {
    const found = resolveFind(snapshot, APP, { id: "btn_ok" });
    expect(found).toEqual({ state: "ok", orders: expect.any(Array) });
    if (found.state !== "ok") throw new Error("expected ok");
    expect(idOf(snapshot, found.orders)).toEqual(["btn_ok"]);
  });

  it("finds a field by its role and a name in Arabic", () => {
    const found = resolveFind(snapshot, APP, { role: "textbox", name: "الجوال" });
    expect(found).toEqual({ state: "ok", orders: expect.any(Array) });
    if (found.state !== "ok") throw new Error("expected ok");
    expect(idOf(snapshot, found.orders)).toEqual(["field_mobile"]);
  });

  it("finds a button by its role and its label", () => {
    const found = resolveFind(snapshot, APP, { role: "button", name: "موافق" });
    if (found.state !== "ok") throw new Error("expected ok");
    expect(idOf(snapshot, found.orders)).toEqual(["btn_ok"]);
  });

  it("finds a text by the node's own text only, never its clickable container", () => {
    const found = resolveFind(snapshot, APP, { text: "موافق" });
    if (found.state !== "ok") throw new Error("expected ok");
    // The tagged button shows its child's text, so only the label itself matches: one node, no ambiguity.
    expect(found.orders.map((order) => at(snapshot.nodes, order).className)).toEqual([TEXT]);
  });

  it("returns ok with no orders when nothing matches", () => {
    expect(resolveFind(snapshot, APP, { id: "no_such_tag" })).toEqual({ state: "ok", orders: [] });
  });
});

describe("the package rule and the id suffix", () => {
  it("never returns a node of another package, whatever its id", () => {
    const nodes = build({
      cls: VIEW,
      children: [
        { cls: VIEW, id: "btn_ok", pkg: OTHER, clickable: true },
        { cls: VIEW, id: "btn_ok", clickable: true },
      ],
    });
    const found = resolveFind(snapshotOf(nodes), APP, { id: "btn_ok" });
    expect(found).toEqual({ state: "ok", orders: [2] });
  });

  it("never returns another package's text", () => {
    const nodes = build({
      cls: VIEW,
      children: [{ cls: TEXT, text: "Order", pkg: OTHER }],
    });
    const found = resolveFind(snapshotOf(nodes), APP, { text: "Order" });
    expect(found.state === "ok" ? found.orders : []).not.toContain(1);
  });

  it("matches an id given as the suffix after :id/", () => {
    const nodes = build({
      cls: VIEW,
      children: [{ cls: VIEW, id: "dev.meyar.demo.store:id/btn_ok", clickable: true }],
    });
    expect(resolveFind(snapshotOf(nodes), APP, { id: "btn_ok" })).toEqual({
      state: "ok",
      orders: [1],
    });
  });
});

describe("role and name", () => {
  it("folds Arabic when matching a name: إتمام against اتمام", () => {
    const nodes = build({
      cls: VIEW,
      children: [{ cls: VIEW, clickable: true, children: [{ cls: TEXT, text: "اتمام الطلب" }] }],
    });
    expect(resolveFind(snapshotOf(nodes), APP, { role: "button", name: "إتمام" })).toEqual({
      state: "ok",
      orders: [1],
    });
  });

  it("does not match a role other than the one asked for", () => {
    const nodes = build({ cls: EDIT });
    expect(resolveFind(snapshotOf(nodes), APP, { role: "button" })).toEqual({
      state: "ok",
      orders: [],
    });
  });
});

describe("the match limit", () => {
  function many(count: number): ScreenNode[] {
    return build({
      cls: VIEW,
      children: Array.from({ length: count }, () => ({ cls: TEXT, id: "row" })),
    });
  }

  it("is too many at 101 matches and ok at 100", () => {
    expect(MAX_MATCHES).toBe(100);
    expect(resolveFind(snapshotOf(many(101)), APP, { id: "row" })).toEqual({ state: "too_many" });
    const ok = resolveFind(snapshotOf(many(100)), APP, { id: "row" });
    expect(ok.state === "ok" ? ok.orders.length : -1).toBe(100);
  });
});

describe("candidates", () => {
  it("is not visible when it is off screen, and not visible when it has no area", () => {
    const nodes = build({
      cls: VIEW,
      bounds: [0, 0, 1080, 2400],
      children: [
        { cls: TEXT, text: "Off", bounds: [0, 3000, 100, 3100] },
        { cls: TEXT, text: "Flat", bounds: [10, 10, 10, 50] },
        { cls: TEXT, text: "On", bounds: [10, 10, 200, 50] },
      ],
    });
    const snapshot = snapshotOf(nodes);
    expect(candidateOf(snapshot, 1).visible).toBe(false);
    expect(candidateOf(snapshot, 2).visible).toBe(false);
    expect(candidateOf(snapshot, 3).visible).toBe(true);
  });

  it("takes the label from the previous sibling, then from the parent's other texts", () => {
    const nodes = build({
      cls: VIEW,
      children: [
        { cls: TEXT, text: "Email" },
        { cls: EDIT },
        { cls: VIEW, children: [{ cls: EDIT }, { cls: TEXT, text: "Name" }] },
      ],
    });
    const snapshot = snapshotOf(nodes);
    expect(candidateOf(snapshot, 2).label).toBe("Email");
    // The first child of its parent has no sibling before it: the parent's other texts are the label.
    expect(candidateOf(snapshot, 4).label).toBe("Name");
  });

  it("gives a text-less container the joined texts of its children", () => {
    const nodes = build({
      cls: VIEW,
      children: [{ cls: VIEW, clickable: true, children: [{ cls: TEXT, text: "موافق" }] }],
    });
    expect(candidateOf(snapshotOf(nodes), 1).text).toBe("موافق");
  });
});
