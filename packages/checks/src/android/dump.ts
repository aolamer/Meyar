/**
 * The strict, bounded parser of one `uiautomator dump`. It reads the XML the device prints and nothing else: no XML
 * library, no entities beyond the five named ones and numeric references, no DTD. Anything it does not accept is a
 * `DumpError` with a code and no text from the dump. The scan is iterative and linear in the input, so a deep or wide
 * document cannot overflow the stack or hang the run.
 * The contract is `specs/003-android-app-testing/data-model.md` section 7 and `spike.md` (the dump).
 */

import type { Bounds, ScreenNode, Snapshot } from "./types.js";

export const DUMP_LIMITS = { maxBytes: 5 * 1024 * 1024, maxNodes: 5000, maxDepth: 200 } as const;

/** Longest attribute value kept; a longer one is cut to this many characters after decoding. */
const MAX_VALUE_LENGTH = 10000;

export class DumpError extends Error {
  readonly kind: "oversize" | "too_many_nodes" | "too_deep" | "malformed" | "no_root";

  constructor(kind: "oversize" | "too_many_nodes" | "too_deep" | "malformed" | "no_root") {
    super(`dump rejected: ${kind}`);
    this.name = "DumpError";
    this.kind = kind;
  }
}

const NAME = /[A-Za-z_][A-Za-z0-9_.:-]*/y;
const ATTRIBUTE = /\s+([A-Za-z_][A-Za-z0-9_.:-]*)="([^"<]*)"/y;
const TAG_END = /\s*(\/?)>/y;
const CLOSING = /(node|hierarchy)\s*>/y;
const BOUNDS = /^\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]$/;
const ENTITY = /&(?:#x([0-9a-fA-F]+)|#([0-9]+)|(amp|lt|gt|quot|apos));/g;
const NAMED: Readonly<Record<string, string>> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
};

/** Decodes the references of one value in a single pass, then cuts it to the length limit. */
function decodeValue(raw: string): string {
  const decoded = raw.replace(
    ENTITY,
    (
      _whole: string,
      hex: string | undefined,
      dec: string | undefined,
      named: string | undefined,
    ) => {
      if (named !== undefined) return NAMED[named] ?? "";
      const code = hex !== undefined ? Number.parseInt(hex, 16) : Number.parseInt(dec ?? "", 10);
      if (!(code >= 1 && code <= 0x10ffff) || (code >= 0xd800 && code <= 0xdfff)) return "�";
      return String.fromCodePoint(code);
    },
  );
  return decoded.length > MAX_VALUE_LENGTH ? decoded.slice(0, MAX_VALUE_LENGTH) : decoded;
}

function isXmlWhitespace(xml: string, from: number, to: number): boolean {
  for (let i = from; i < to; i++) {
    const c = xml.charCodeAt(i);
    if (c !== 0x20 && c !== 0x09 && c !== 0x0a && c !== 0x0d) return false;
  }
  return true;
}

function toInteger(value: string | undefined): number {
  if (value === undefined || !/^-?\d+$/.test(value)) return 0;
  const n = Number(value);
  return Number.isSafeInteger(n) ? n : 0;
}

function text(attrs: ReadonlyMap<string, string>, key: string): string {
  return attrs.get(key) ?? "";
}

function flag(attrs: ReadonlyMap<string, string>, key: string): boolean {
  return attrs.get(key) === "true";
}

function readBounds(value: string | undefined): Bounds {
  const m = BOUNDS.exec(value ?? "");
  if (!m) throw new DumpError("malformed");
  return {
    left: Number(m[1]),
    top: Number(m[2]),
    right: Number(m[3]),
    bottom: Number(m[4]),
  };
}

interface OpenNode {
  readonly order: number;
  readonly children: number[];
}

/**
 * Reads one dump. `id` and `takenAt` are carried into the snapshot unchanged. Throws `DumpError` on anything the
 * format does not allow; it never returns a partial snapshot.
 */
export function parseDump(xml: string, id: number, takenAt: number): Snapshot {
  if (Buffer.byteLength(xml) > DUMP_LIMITS.maxBytes) throw new DumpError("oversize");
  if (xml.includes("<!")) throw new DumpError("malformed");
  if (!xml.includes("<hierarchy")) throw new DumpError("no_root");

  const nodes: ScreenNode[] = [];
  const open: OpenNode[] = [];
  let pos = 0;
  let sawHierarchy = false;
  let hierarchyOpen = false;
  let rootClosed = false;

  if (xml.startsWith("<?xml")) {
    const end = xml.indexOf("?>");
    if (end === -1) throw new DumpError("malformed");
    pos = end + 2;
  }

  while (pos < xml.length) {
    const lt = xml.indexOf("<", pos);
    const textEnd = lt === -1 ? xml.length : lt;
    if (textEnd > pos && !isXmlWhitespace(xml, pos, textEnd)) throw new DumpError("malformed");
    if (lt === -1) break;
    if (rootClosed) throw new DumpError("malformed");
    pos = lt;

    const next = xml.charCodeAt(pos + 1);
    if (next === 0x2f /* / */) {
      CLOSING.lastIndex = pos + 2;
      const closing = CLOSING.exec(xml);
      if (!closing) throw new DumpError("malformed");
      pos = CLOSING.lastIndex;
      if (closing[1] === "node") {
        if (open.length === 0) throw new DumpError("malformed");
        open.pop();
      } else {
        if (!hierarchyOpen || open.length > 0) throw new DumpError("malformed");
        hierarchyOpen = false;
        rootClosed = true;
      }
      continue;
    }

    NAME.lastIndex = pos + 1;
    const nameMatch = NAME.exec(xml);
    if (!nameMatch) throw new DumpError("malformed");
    const name = nameMatch[0];
    pos = NAME.lastIndex;

    const attrs = new Map<string, string>();
    for (;;) {
      ATTRIBUTE.lastIndex = pos;
      const a = ATTRIBUTE.exec(xml);
      if (!a) break;
      const key = a[1] ?? "";
      if (!attrs.has(key)) attrs.set(key, decodeValue(a[2] ?? ""));
      pos = ATTRIBUTE.lastIndex;
    }
    TAG_END.lastIndex = pos;
    const end = TAG_END.exec(xml);
    if (!end) throw new DumpError("malformed");
    pos = TAG_END.lastIndex;
    const selfClosing = end[1] === "/";

    if (name === "hierarchy") {
      if (sawHierarchy) throw new DumpError("malformed");
      sawHierarchy = true;
      if (selfClosing) rootClosed = true;
      else hierarchyOpen = true;
      continue;
    }

    if (name !== "node" || !hierarchyOpen) throw new DumpError("malformed");
    const order = nodes.length;
    if (order + 1 > DUMP_LIMITS.maxNodes) throw new DumpError("too_many_nodes");
    const depth = open.length;
    if (depth + 1 > DUMP_LIMITS.maxDepth) throw new DumpError("too_deep");

    const parent = open[depth - 1];
    const children: number[] = [];
    nodes.push({
      order,
      depth,
      parent: parent ? parent.order : null,
      children,
      text: text(attrs, "text"),
      resourceId: text(attrs, "resource-id"),
      className: text(attrs, "class"),
      package: text(attrs, "package"),
      contentDesc: text(attrs, "content-desc"),
      hint: text(attrs, "hint"),
      checkable: flag(attrs, "checkable"),
      checked: flag(attrs, "checked"),
      clickable: flag(attrs, "clickable"),
      enabled: flag(attrs, "enabled"),
      focusable: flag(attrs, "focusable"),
      focused: flag(attrs, "focused"),
      scrollable: flag(attrs, "scrollable"),
      longClickable: flag(attrs, "long-clickable"),
      password: flag(attrs, "password"),
      selected: flag(attrs, "selected"),
      bounds: readBounds(attrs.get("bounds")),
      drawingOrder: toInteger(attrs.get("drawing-order")),
    });
    if (parent) parent.children.push(order);
    if (!selfClosing) open.push({ order, children });
  }

  if (!rootClosed || open.length > 0) throw new DumpError("malformed");

  const first = nodes[0];
  return {
    id,
    takenAt,
    activePackage: first && first.package !== "" ? first.package : null,
    nodes,
  };
}

/** The node's own text, trimmed, with every run of whitespace collapsed to one space. */
export function nodeText(node: ScreenNode): string {
  return node.text.replace(/\s+/g, " ").trim();
}

/** The orders of all descendants of `order`, in document order. Descendants are contiguous after their parent. */
export function descendants(nodes: readonly ScreenNode[], order: number): number[] {
  const root = nodes[order];
  if (!root) return [];
  const out: number[] = [];
  for (let i = order + 1; i < nodes.length; i++) {
    const candidate = nodes[i];
    if (!candidate || candidate.depth <= root.depth) break;
    out.push(i);
  }
  return out;
}

/** The integer centre of a rectangle. */
export function centre(bounds: Bounds): { x: number; y: number } {
  return {
    x: Math.floor((bounds.left + bounds.right) / 2),
    y: Math.floor((bounds.top + bounds.bottom) / 2),
  };
}

/** True when the rectangle has a width and a height both above zero. */
export function hasArea(bounds: Bounds): boolean {
  return bounds.right - bounds.left > 0 && bounds.bottom - bounds.top > 0;
}
