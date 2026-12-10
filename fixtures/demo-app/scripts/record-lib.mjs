// Pure helpers for the spike recorder (research.md section 20). No device and no child process is used here, so
// `record.mjs --self-test` can exercise every function without an emulator.

import { accessSync, constants } from "node:fs";
import { delimiter, join } from "node:path";

const SERIAL_RE = /^emulator-\d+$/;

/** Only an emulator serial is accepted: `emulator-<digits>`. A network address or a physical serial is refused. */
export function isValidSerial(serial) {
  return typeof serial === "string" && SERIAL_RE.test(serial);
}

const PACKAGE_RE = /^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z][A-Za-z0-9_]*)+$/;

export function isValidPackage(name) {
  return typeof name === "string" && PACKAGE_RE.test(name);
}

export function isValidPort(value) {
  return Number.isInteger(value) && value >= 1 && value <= 65535;
}

/**
 * Quotes one argument for the device's remote shell. adb joins its `shell` arguments with spaces and the device shell
 * parses the joined string, so every argument that is not plain is wrapped in single quotes.
 */
export function quoteForDeviceShell(arg) {
  const text = String(arg);
  if (/^[A-Za-z0-9_./:=,+@%-]+$/.test(text)) {
    return text;
  }
  return `'${text.replace(/'/g, "'\\''")}'`;
}

/** A deep link is one URI with a scheme, no whitespace or control characters, and not intent:, javascript: or file:. */
export function isSafeUri(uri) {
  if (typeof uri !== "string" || uri.length > 300) {
    return false;
  }
  if (!/^[a-z][a-z0-9+.-]*:\/\/[^\s]{1,280}$/.test(uri)) {
    return false;
  }
  const scheme = uri.slice(0, uri.indexOf(":"));
  if (["intent", "javascript", "file"].includes(scheme)) {
    return false;
  }
  for (const ch of uri) {
    if (ch.charCodeAt(0) < 0x20) {
      return false;
    }
  }
  return true;
}

/** The only text the recorder ever types: digits and `+`, at most 20 characters. */
export function isTypeableText(text) {
  return typeof text === "string" && /^[0-9+]{1,20}$/.test(text);
}

const BOUNDS_RE = /^\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]$/;

/** `[100,200][300,400]` becomes `[100, 200, 300, 400]` (left, top, right, bottom); anything else is null. */
export function parseBounds(text) {
  const match = BOUNDS_RE.exec(String(text ?? ""));
  if (!match) {
    return null;
  }
  return [Number(match[1]), Number(match[2]), Number(match[3]), Number(match[4])];
}

export function centreOf([left, top, right, bottom]) {
  return [Math.floor((left + right) / 2), Math.floor((top + bottom) / 2)];
}

/** True when the first box's centre is left of the second box's centre. */
export function firstIsLeftOfSecond(first, second) {
  return centreOf(first)[0] < centreOf(second)[0];
}

const XML_ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

export function decodeXmlEntities(text) {
  return text.replace(/&(amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);/g, (all, name) => {
    if (name[0] !== "#") {
      return XML_ENTITIES[name];
    }
    const code = name[1] === "x" ? Number.parseInt(name.slice(2), 16) : Number(name.slice(1));
    return code <= 0x10ffff ? String.fromCodePoint(code) : all;
  });
}

const NODE_RE = /<node\b([^>]*?)\/?>/g;
const ATTR_RE = /([\w-]+)="([^"]*)"/g;

/** Every `<node>` of a uiautomator dump, as an attribute map, in document order. */
export function parseNodes(xml) {
  const nodes = [];
  for (const match of String(xml).matchAll(NODE_RE)) {
    const attrs = {};
    for (const attr of match[1].matchAll(ATTR_RE)) {
      attrs[attr[1]] = decodeXmlEntities(attr[2]);
    }
    nodes.push(attrs);
  }
  return nodes;
}

/** Nodes whose resource-id is the tag, bare (Compose testTagsAsResourceId) or `<package>:id/<tag>`. */
export function findNodes(xml, tag) {
  return parseNodes(xml).filter((node) => {
    const id = node["resource-id"] ?? "";
    return id === tag || id.endsWith(`:id/${tag}`);
  });
}

/** Removes the rotation attribute, which changes with the device orientation and not with the screen content. */
export function withoutRotation(xml) {
  return String(xml).replace(/\srotation="[^"]*"/g, "");
}

/** Two dumps taken at least 400 ms apart are settled when they are equal and both are real dumps. */
export function settled(first, second) {
  if (typeof first !== "string" || typeof second !== "string") {
    return false;
  }
  if (!first.includes("<hierarchy") || !second.includes("<hierarchy")) {
    return false;
  }
  return withoutRotation(first) === withoutRotation(second);
}

/** Min, median and max of a list of numbers; all null for an empty list. */
export function stats(values) {
  if (values.length === 0) {
    return { count: 0, min: null, median: null, max: null };
  }
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const median = sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  return { count: sorted.length, min: sorted[0], median, max: sorted[sorted.length - 1] };
}

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** Width and height from the IHDR chunk of a PNG buffer; null when the buffer is not a PNG. */
export function pngSize(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 24) {
    return null;
  }
  if (!PNG_SIGNATURE.every((byte, index) => buffer[index] === byte)) {
    return null;
  }
  if (buffer.toString("ascii", 12, 16) !== "IHDR") {
    return null;
  }
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}

/** The lines of `dumpsys window displays` that name the focused window and the focused app. */
export function focusLines(text) {
  return String(text)
    .split("\n")
    .filter((line) => /mCurrentFocus|mFocusedApp/.test(line))
    .map((line) => line.trim());
}

/** The state adb prints for a serial in `adb devices -l` (for example `device`), or null when it is not listed. */
export function deviceState(devicesText, serial) {
  for (const line of String(devicesText).split("\n")) {
    const parts = line.trim().split(/\s+/);
    if (parts[0] === serial) {
      return parts[1] ?? null;
    }
  }
  return null;
}

/** True when either QEMU property reads `1`. The recorder refuses to run otherwise. */
export function isQemu(props) {
  return props["ro.boot.qemu"] === "1" || props["ro.kernel.qemu"] === "1";
}

/** `adb version` prints the host path of the adb binary; that path is replaced before anything is saved. */
export function redactHostPaths(text) {
  return String(text).replace(/^Installed as .*$/m, "Installed as <redacted>");
}

/** Finds an executable by name on PATH without running a shell; null when it is not there. */
export function findOnPath(name, pathValue = process.env.PATH ?? "") {
  for (const dir of pathValue.split(delimiter)) {
    if (!dir) {
      continue;
    }
    try {
      accessSync(join(dir, name), constants.X_OK);
      return join(dir, name);
    } catch {
      // not in this directory; keep looking
    }
  }
  return null;
}
