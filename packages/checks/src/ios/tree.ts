/**
 * Translates the iOS helper's snapshot into the node model the Android modules already read (research.md section 5).
 * The helper's answer is untrusted input: its shape, its counts, its depth and its frames are checked before anything
 * is kept; text is cleaned of control and direction characters and cut to a fixed length, the way the Android dump
 * cuts it; and a tree the helper says it cut short is refused, because a smaller tree would read as a passing screen.
 */

import type { Bounds, ScreenNode, Snapshot } from "../android/types.js";
import type { HelperElement } from "./types.js";

/**
 * The helper's own caps (helper-ios Snapshot.swift, contracts/helper-protocol.md): 5 000 elements, 4 MB of JSON and 40
 * levels of depth. An answer over any of them is not something the helper sends, so it is refused.
 */
export const TREE_LIMITS = {
  maxElements: 5_000,
  maxBytes: 4_000_000,
  maxDepth: 40,
  /** Longest text kept, in characters: the same cut the Android dump makes after decoding. */
  maxText: 10_000,
} as const;

export type TreeErrorKind =
  | "truncated"
  | "too_many_nodes"
  | "oversize"
  | "too_deep"
  | "malformed"
  | "bad_scale";

/** A snapshot that is refused. The sink turns it into a screen that could not be read, never into a smaller tree. */
export class TreeError extends Error {
  readonly kind: TreeErrorKind;
  constructor(kind: TreeErrorKind, message: string) {
    super(message);
    this.name = "TreeError";
    this.kind = kind;
  }
}

/** What the snapshot is read against: the state the helper reported and the snapshot's own id and time. */
export interface TreeContext {
  readonly id: number;
  readonly takenAt: number;
  /** Pixels per point, from `/state`. Frames are multiplied by it. */
  readonly scale: number;
  /** The app's bundle identifier, from the configured `ios.app`. */
  readonly bundleId: string;
  /** True when `/state` reported the app in front. Only then is it the active package. */
  readonly foreground: boolean;
}

// The Android-style class name for each helper element type (research.md section 5). A type not listed is a View.
const CLASS_NAMES: ReadonlyMap<string, string> = new Map([
  ["textField", "android.widget.EditText"],
  ["secureTextField", "android.widget.EditText"],
  ["searchField", "android.widget.EditText"],
  ["textView", "android.widget.EditText"],
  ["button", "android.widget.Button"],
  ["link", "android.widget.Button"],
  ["switch", "android.widget.Switch"],
  ["toggle", "android.widget.Switch"],
  ["checkBox", "android.widget.CheckBox"],
  ["radioButton", "android.widget.RadioButton"],
  ["staticText", "android.widget.TextView"],
  ["image", "android.widget.ImageView"],
  ["scrollView", "android.widget.ScrollView"],
  ["table", "android.widget.ScrollView"],
  ["collectionView", "android.widget.ScrollView"],
]);
const VIEW_CLASS = "android.view.View";

const CLICKABLE = new Set([
  "button",
  "link",
  "cell",
  "switch",
  "toggle",
  "checkBox",
  "radioButton",
  "segmentedControl",
]);
const CHECKABLE = new Set(["switch", "toggle", "checkBox", "radioButton"]);
/** Fields whose text is the value the user typed; every other element shows its label. */
const TEXT_FIELDS = new Set(["textField", "searchField", "textView"]);
const SCROLLABLE = new Set(["scrollView", "table", "collectionView"]);

// Direction and format marks, and the separators and control characters that are cleaned out of every string. The
// same set the tap's `expect` is cleaned with (ios/types.ts), so the two always agree on a name.
const MARKS = /[؜​-‏‪-‮⁦-⁩﻿]/gu;
const SEPARATORS = /[\t\n\r\v\f]/gu;
const CONTROL = /\p{Cc}/gu;

/**
 * Translates the helper's answer into a `Snapshot`. `input` is what the helper sent, parsed from JSON and not trusted:
 * anything that is not the expected shape, or that breaks a bound, throws a `TreeError`.
 */
export function adaptSnapshot(input: unknown, context: TreeContext): Snapshot {
  if (!Number.isFinite(context.scale) || context.scale <= 0) {
    throw new TreeError("bad_scale", "The screen scale is not a positive number.");
  }
  if (!isRecord(input) || !Array.isArray(input.elements) || typeof input.truncated !== "boolean") {
    throw new TreeError("malformed", "The snapshot is not an object with elements and truncated.");
  }
  if (input.truncated) {
    throw new TreeError("truncated", "The helper cut the tree short; the screen cannot be read.");
  }
  const raws: readonly unknown[] = input.elements;
  if (raws.length > TREE_LIMITS.maxElements) {
    throw new TreeError(
      "too_many_nodes",
      "The snapshot has more elements than the helper may send.",
    );
  }
  if (Buffer.byteLength(JSON.stringify(input)) > TREE_LIMITS.maxBytes) {
    throw new TreeError("oversize", "The snapshot is larger than the helper may send.");
  }

  const elements: HelperElement[] = [];
  for (let index = 0; index < raws.length; index++) {
    const element = readElement(raws[index]);
    if (element.order !== index) {
      throw new TreeError("malformed", "The elements are not in order, or an order repeats.");
    }
    if (element.depth > TREE_LIMITS.maxDepth) {
      throw new TreeError("too_deep", "The snapshot is deeper than the helper may send.");
    }
    if (element.parent === null) {
      if (element.depth !== 0)
        throw new TreeError("malformed", "A root element is not at depth 0.");
    } else {
      // A parent is always earlier in the order, so the tree has no cycle.
      const parent = elements[element.parent];
      if (element.parent >= index || !parent || element.depth !== parent.depth + 1) {
        throw new TreeError("malformed", "An element's parent and depth do not agree.");
      }
    }
    elements.push(element);
  }
  for (const element of elements) {
    for (const child of element.children) {
      if (
        child <= element.order ||
        child >= elements.length ||
        elements[child]?.parent !== element.order
      ) {
        throw new TreeError("malformed", "An element's children do not name it as their parent.");
      }
    }
  }

  const nodes = elements.map((element) => toNode(element, context));
  return {
    id: context.id,
    takenAt: context.takenAt,
    activePackage: context.foreground && nodes.length > 0 ? context.bundleId : null,
    nodes,
  };
}

function toNode(element: HelperElement, context: TreeContext): ScreenNode {
  const { type } = element;
  const checkable = CHECKABLE.has(type);
  return {
    order: element.order,
    depth: element.depth,
    parent: element.parent,
    children: element.children,
    text: clean(TEXT_FIELDS.has(type) ? (element.value ?? "") : element.label),
    resourceId: clean(element.identifier),
    className: CLASS_NAMES.get(type) ?? VIEW_CLASS,
    package: context.bundleId,
    contentDesc: clean(element.label),
    hint: clean(element.placeholder ?? ""),
    checkable,
    checked: checkable && (element.value === "1" || element.value === "on"),
    clickable: CLICKABLE.has(type),
    enabled: element.enabled,
    focusable: CLICKABLE.has(type) || checkable || TEXT_FIELDS.has(type) || element.secure,
    focused: element.focused,
    scrollable: SCROLLABLE.has(type),
    longClickable: false,
    password: element.secure,
    selected: element.selected,
    bounds: toPixels(element.frame, context.scale),
    drawingOrder: element.order,
  };
}

/** The frame in points, times the scale, rounded to whole pixels: the edges are rounded, not the size. */
function toPixels(frame: HelperElement["frame"], scale: number): Bounds {
  return {
    left: Math.round(frame.x * scale),
    top: Math.round(frame.y * scale),
    right: Math.round((frame.x + frame.width) * scale),
    bottom: Math.round((frame.y + frame.height) * scale),
  };
}

/** Removes separators (as spaces), control characters and direction marks, collapses white space, cuts the length. */
function clean(text: string): string {
  const scrubbed = text
    .replace(SEPARATORS, " ")
    .replace(CONTROL, "")
    .replace(MARKS, "")
    .replace(/\s+/gu, " ")
    .trim();
  return Array.from(scrubbed).slice(0, TREE_LIMITS.maxText).join("");
}

/** Checks one element's shape. Returns it typed as the helper's element once every field has the right kind. */
function readElement(raw: unknown): HelperElement {
  if (!isRecord(raw)) throw new TreeError("malformed", "An element is not an object.");
  const { order, depth, parent, children, type, identifier, label, value, placeholder, frame } =
    raw;
  if (!isIndex(order) || !isIndex(depth)) {
    throw new TreeError("malformed", "An element's order or depth is not a whole number.");
  }
  if (parent !== null && !isIndex(parent)) {
    throw new TreeError("malformed", "An element's parent is neither null nor a whole number.");
  }
  if (!Array.isArray(children) || !children.every(isIndex)) {
    throw new TreeError("malformed", "An element's children are not a list of whole numbers.");
  }
  if (typeof type !== "string" || typeof identifier !== "string" || typeof label !== "string") {
    throw new TreeError("malformed", "An element's type, identifier or label is not a string.");
  }
  if (
    (value !== null && typeof value !== "string") ||
    (placeholder !== null && typeof placeholder !== "string")
  ) {
    throw new TreeError("malformed", "An element's value or placeholder is not a string or null.");
  }
  if (
    !isRecord(frame) ||
    !isFiniteNumber(frame.x) ||
    !isFiniteNumber(frame.y) ||
    !isFiniteNumber(frame.width) ||
    !isFiniteNumber(frame.height) ||
    frame.width < 0 ||
    frame.height < 0
  ) {
    throw new TreeError("malformed", "An element's frame is not four finite numbers.");
  }
  const flags = [raw.enabled, raw.selected, raw.focused, raw.secure];
  if (!flags.every((flag) => typeof flag === "boolean")) {
    throw new TreeError(
      "malformed",
      "An element's enabled, selected, focused or secure is not a boolean.",
    );
  }
  if (raw.hittable !== undefined && typeof raw.hittable !== "boolean") {
    throw new TreeError("malformed", "An element's hittable is not a boolean.");
  }
  return raw as unknown as HelperElement;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isIndex(value: unknown): value is number {
  return Number.isInteger(value) && (value as number) >= 0;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}
