import { createHash } from "node:crypto";

/** A reviewer's approval: the day it was given and the hash of the content it approves. */
export interface Stamp {
  /** YYYY-MM-DD */
  readonly on: string;
  /** sha256:<64 lower-case hex> */
  readonly hash: string;
}

export type StampStatus = "approved" | "unapproved" | "changed";

const DAY = /^\d{4}-\d{2}-\d{2}$/u;
const HASH = /^sha256:[0-9a-f]{64}$/u;

/** True for an object shaped like a stamp; the value of a stamp's hash is not checked against anything here. */
export function isStamp(value: unknown): value is Stamp {
  if (value === null || typeof value !== "object") return false;
  const { on, hash } = value as { on?: unknown; hash?: unknown };
  return typeof on === "string" && DAY.test(on) && typeof hash === "string" && HASH.test(hash);
}

/** Sorts object keys at every depth, drops undefined values as JSON does, and keeps the order of arrays. */
function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (value === null || typeof value !== "object") return value;
  const source = value as Record<string, unknown>;
  const sorted: Record<string, unknown> = {};
  for (const key of Object.keys(source).sort()) {
    const item = source[key];
    if (item !== undefined) sorted[key] = sortKeys(item);
  }
  return sorted;
}

/** The JSON text of a value with its object keys in a fixed order, so the same content always gives the same text. */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(sortKeys(value)) ?? "null";
}

function sha256Hex(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

/** The hash of a canonical value. The same method as the journey hash in run/scenario.ts, so the two stay comparable. */
export function sha256Of(canonical: unknown): string {
  return `sha256:${sha256Hex(JSON.stringify(canonical))}`;
}

/**
 * The hash of a value's content. Top-level keys named in `without` are left out, so an approval's
 * own fields (and metadata that may change without a new approval) are not part of what is approved.
 */
export function contentHash(value: unknown, without: readonly string[] = []): string {
  let content = value;
  if (value !== null && typeof value === "object" && !Array.isArray(value)) {
    const kept: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) {
      if (!without.includes(key)) kept[key] = item;
    }
    content = kept;
  }
  return `sha256:${sha256Hex(canonicalJson(content))}`;
}

/** Whether a stamp approves this content hash: no stamp, or one of another content, is not an approval. */
export function stampStatus(stamp: unknown, hash: string): StampStatus {
  if (!isStamp(stamp)) return "unapproved";
  return stamp.hash === hash ? "approved" : "changed";
}
