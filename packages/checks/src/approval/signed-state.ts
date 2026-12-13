import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import * as path from "node:path";

/*
 * What the signed state files of Meyar share: a folder in the user's configuration directory, a key kept
 * beside the records, a signature over a text, and the day arithmetic that lapses a record. Nothing here
 * knows what a record holds; each caller names its own files and signs its own text.
 */

const DAY_SHAPE = /^\d{4}-\d{2}-\d{2}$/u;
const HEX_64 = /^[0-9a-f]{64}$/u;
const DIR_MODE = 0o700;
const FILE_MODE = 0o600;

/** A file that may be missing, a file that is there but cannot be read, or its text. */
export type StateRead =
  | { readonly kind: "missing" }
  | { readonly kind: "unreadable" }
  | { readonly kind: "text"; readonly text: string };

/** The UTC calendar day of a timestamp, as YYYY-MM-DD. */
export function utcDay(at: Date): string {
  return at.toISOString().slice(0, 10);
}

/** Midnight UTC of a YYYY-MM-DD day, or null when the text is not a real day. */
export function utcMidnight(day: string): Date | null {
  if (!DAY_SHAPE.test(day)) return null;
  const at = new Date(`${day}T00:00:00Z`);
  return Number.isNaN(at.getTime()) ? null : at;
}

/** The day `days` later, still YYYY-MM-DD in UTC, or null when `day` is not a real day. */
export function dayAfter(day: string, days: number): string | null {
  const at = utcMidnight(day);
  if (at === null) return null;
  at.setUTCDate(at.getUTCDate() + days);
  return utcDay(at);
}

/** Makes the folder, and any folder above it, with mode 0700 where the system enforces modes. */
export function ensureStateDir(dir: string): void {
  mkdirSync(dir, { recursive: true, mode: DIR_MODE });
}

/** Reads a state file. Never throws: a missing file and an unreadable one are told apart, not guessed. */
export function readStateFile(dir: string, file: string): StateRead {
  try {
    return { kind: "text", text: readFileSync(path.join(dir, file), "utf8") };
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT") {
      return { kind: "missing" };
    }
    return { kind: "unreadable" };
  }
}

/** Writes a state file with mode 0600. Not atomic: use writeStateFileAtomic where a crash must keep the old text. */
export function writeStateFile(dir: string, file: string, text: string): void {
  writeFileSync(path.join(dir, file), text, { mode: FILE_MODE });
}

/**
 * Writes a state file through a temporary file beside it, then renames it over the old one, so a crash
 * before the rename leaves the old file whole. The temporary file is named `${file}.tmp`.
 */
export function writeStateFileAtomic(dir: string, file: string, text: string): void {
  const target = path.join(dir, file);
  const temp = `${target}.tmp`;
  writeFileSync(temp, text, { mode: FILE_MODE });
  renameSync(temp, target);
}

/** The key's bytes when the key file holds 64 hex characters, else null. */
export function readKey(dir: string, keyFile: string): Buffer | null {
  const stored = readStateFile(dir, keyFile);
  if (stored.kind !== "text") return null;
  const hex = stored.text.trim();
  return HEX_64.test(hex) ? Buffer.from(hex, "hex") : null;
}

/** The stored key, or a fresh one written with mode 0600 when the file is missing or malformed. */
export function loadOrCreateKey(dir: string, keyFile: string): Buffer {
  const stored = readKey(dir, keyFile);
  if (stored !== null) return stored;
  const key = randomBytes(32);
  writeStateFile(dir, keyFile, key.toString("hex"));
  return key;
}

/** HMAC-SHA-256 of a text under a key, as lower-case hex. The caller decides what the text is. */
export function signText(key: Buffer, text: string): string {
  return createHmac("sha256", key).update(text).digest("hex");
}

/** Constant-time equality of two mac texts; lengths are compared first, as timingSafeEqual demands. */
export function sameMac(left: string, right: string): boolean {
  const a = Buffer.from(left, "utf8");
  const b = Buffer.from(right, "utf8");
  return a.length === b.length && timingSafeEqual(a, b);
}
