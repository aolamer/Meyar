/**
 * From one dump node to the facts the safety gate decides on (`ElementFacts`), and the label a candidate carries.
 * The rules are `specs/003-android-app-testing/research.md` section 5, with the Compose merging recorded in `spike.md`.
 *
 * A password is never read as text: its own `text` is the typed secret, so every reading of a node skips it, and a
 * password's name is its content description only. Field kinds come from the words around a field, never from what
 * was typed into it.
 */

import type { ElementFacts, FieldKind } from "../safety/gate.js";
import { descendants } from "./dump.js";
import {
  ADDRESS_PHRASES,
  CARD_NAMES,
  CARD_PHRASES,
  EMAIL_PHRASES,
  matchesAny,
  NAME_PHRASES,
  PHONE_PHRASES,
  SEARCH_NAMES,
  SEARCH_PHRASES,
} from "./field-words.js";
import type { ScreenNode } from "./types.js";

export type AndroidRole = "textbox" | "checkbox" | "radio" | "switch" | "button" | "generic";

const collapse = (text: string): string => text.replace(/\s+/gu, " ").trim();

/** The node's own text, collapsed. Empty for a password: the text of a password field is never read. */
export function ownText(node: ScreenNode): string {
  return node.password ? "" : collapse(node.text);
}

/** The own texts of every descendant, in dump order, joined with one space. */
function descendantTexts(nodes: readonly ScreenNode[], node: ScreenNode): string {
  return descendants(nodes, node.order)
    .map((order) => nodes[order])
    .filter((child): child is ScreenNode => child !== undefined)
    .map(ownText)
    .filter((text) => text !== "")
    .join(" ");
}

/** The class's last segment, lower-cased. Never `input`: that tag is the web's, and the gate reads it. */
function tagOf(className: string): string {
  const last = (className.split(".").pop() ?? "").toLowerCase();
  return last === "input" ? "view" : last;
}

export function roleOf(node: ScreenNode): AndroidRole {
  const cls = node.className;
  if (node.password || cls.endsWith("EditText") || cls.endsWith("AutoCompleteTextView")) {
    return "textbox";
  }
  if (cls.endsWith("RadioButton")) return "radio";
  if (cls.endsWith("CheckBox")) return "checkbox";
  if (cls.endsWith("Switch") || cls.endsWith("SwitchCompat") || cls.endsWith("ToggleButton")) {
    return "switch";
  }
  if (node.checkable) return "checkbox";
  if (cls.endsWith("Button") || cls.endsWith("ImageButton") || node.clickable) return "button";
  return "generic";
}

/**
 * The name a node is found and read by: its content description; else its text; else, for a clickable or checkable
 * node with neither, the texts of its descendants (a tagged Compose button keeps its label in a child). A text box
 * with none of these is named by the label drawn before it, as the web names a field by its `<label>`: a recorded
 * Compose field has no text, description or hint at all, and a field with no name is one the gate cannot tell from
 * any other, so it would never be typed into.
 */
export function nameOf(nodes: readonly ScreenNode[], node: ScreenNode): string {
  const description = collapse(node.contentDesc);
  if (description !== "") return description;
  if (node.password) return "";
  const own = ownText(node);
  if (own !== "") return own;
  const inside = node.clickable || node.checkable ? descendantTexts(nodes, node) : "";
  if (inside !== "") return inside;
  return roleOf(node) === "textbox" ? collapse(labelBefore(nodes, node)) : "";
}

/** The text a node shows: its own text, else the joined descendant texts. Never its content description. */
export function visibleTextOf(nodes: readonly ScreenNode[], node: ScreenNode): string {
  const own = ownText(node);
  return own !== "" ? own : descendantTexts(nodes, node);
}

/** True for a text box and for anything drawn inside one (a field's own label is not another field's label). */
function insideTextbox(nodes: readonly ScreenNode[], node: ScreenNode): boolean {
  let current: ScreenNode | undefined = node;
  while (current !== undefined) {
    if (roleOf(current) === "textbox") return true;
    current = current.parent === null ? undefined : nodes[current.parent];
  }
  return false;
}

/**
 * The text of the node before this one among its siblings when that has any; otherwise the other texts of the
 * parent, which is how a label drawn beside a field is found when the field has no sibling before it.
 */
export function labelBefore(nodes: readonly ScreenNode[], node: ScreenNode): string {
  if (node.parent === null) return "";
  const parent = nodes[node.parent];
  if (parent === undefined) return "";
  const index = parent.children.indexOf(node.order);
  const previousOrder = index > 0 ? parent.children[index - 1] : undefined;
  const previous = previousOrder === undefined ? undefined : nodes[previousOrder];
  if (previous !== undefined && roleOf(previous) !== "textbox") {
    const text = visibleTextOf(nodes, previous);
    if (text !== "") return text;
  }
  const own = new Set<number>([node.order, ...descendants(nodes, node.order)]);
  return descendants(nodes, parent.order)
    .filter((order) => !own.has(order))
    .map((order) => nodes[order])
    .filter((other): other is ScreenNode => other !== undefined && !insideTextbox(nodes, other))
    .map(ownText)
    .filter((text) => text !== "")
    .join(" ");
}

/** The resource-id's tag: the part after the last `/` or `:`, so the package name never reads as a word. */
function tagOfResourceId(resourceId: string): string {
  return resourceId.slice(Math.max(resourceId.lastIndexOf("/"), resourceId.lastIndexOf(":")) + 1);
}

const stripSeparators = (text: string): string => text.replace(/[\s_-]/gu, "").toLowerCase();

const CARD_NAME_KEYS = new Set(CARD_NAMES.map(stripSeparators));
const SEARCH_NAME_KEYS = new Set(SEARCH_NAMES.map(stripSeparators));

/**
 * The kind of a text box, by the web's precedence: card, search, email, phone, address, name, else other. The words
 * are the label (a child of the field when the app draws it as a `label`, else the text before it), its hint, its content description and its resource-id tag. Typed text is never read.
 */
export function fieldKindOf(nodes: readonly ScreenNode[], node: ScreenNode): FieldKind {
  if (node.password) return "password";
  const tag = tagOfResourceId(node.resourceId);
  const ownLabel = descendantTexts(nodes, node);
  const words = [
    ownLabel !== "" ? ownLabel : labelBefore(nodes, node),
    node.hint,
    node.contentDesc,
    tag.replace(/[_-]/gu, " "),
  ].join(" ");
  const key = stripSeparators(tag);
  if (matchesAny(words, CARD_PHRASES) || CARD_NAME_KEYS.has(key)) return "card";
  if (SEARCH_NAME_KEYS.has(key) || matchesAny(words, SEARCH_PHRASES)) return "search";
  if (matchesAny(words, EMAIL_PHRASES)) return "email";
  if (matchesAny(words, PHONE_PHRASES)) return "phone";
  if (matchesAny(words, ADDRESS_PHRASES)) return "address";
  if (matchesAny(words, NAME_PHRASES)) return "name";
  return "other";
}

export function toFacts(nodes: readonly ScreenNode[], node: ScreenNode): ElementFacts {
  const role = roleOf(node);
  const textbox = role === "textbox";
  return {
    role,
    name: nameOf(nodes, node),
    visibleText: visibleTextOf(nodes, node),
    value: textbox && !node.password ? node.text : "",
    tag: tagOf(node.className),
    inputType: null,
    submits: false,
    formMethod: null,
    formAction: null,
    formFields: [],
    fieldKind: textbox ? fieldKindOf(nodes, node) : null,
    linkTarget: null,
  };
}
