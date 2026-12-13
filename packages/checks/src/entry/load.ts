import fs from "node:fs";
import path from "node:path";
import { contentHash, type StampStatus, stampStatus } from "../approval/stamp.js";
import { FileError, parseStructured, validateFile } from "../files.js";
import type { Find } from "../map/schema.js";
import { type EntryAction, EntryFileSchema, type EntryKind } from "./schema.js";

/** The file of a project's entry steps, in the project folder. */
export const ENTRY_FILE = "meyar.entry.yaml";

/** A reviewer's approval of one entry step: the day, how it was given, and the hash of the content. */
export interface EntryApproval {
  /** YYYY-MM-DD */
  readonly on: string;
  readonly how: "chat" | "terminal";
  /** sha256:<64 lower-case hex> */
  readonly hash: string;
}

/** One entry step as loaded: its content, and its approval or null. */
export interface EntryStep {
  readonly id: string;
  readonly kind: EntryKind;
  /** What was chosen; null for a close step. */
  readonly value: string | null;
  /** The language the step serves; null when the step serves every language. */
  readonly language: string | null;
  readonly pages: "any" | readonly string[];
  readonly expect: Find;
  readonly do: readonly EntryAction[];
  readonly approval: EntryApproval | null;
}

export type { EntryAction } from "./schema.js";

/** The steps of a file's text, checked exactly as loadEntry checks a file; `file` only names it in a message. */
export function parseEntry(file: string, text: string): EntryStep[] {
  const parsed = parseStructured(file, text);
  const data = validateFile(file, parsed, EntryFileSchema);
  const seen = new Set<string>();
  data.steps.forEach((step, index) => {
    // Ids are the keys a reviewer approves by, so a repeated one is refused rather than guessed at.
    if (seen.has(step.id)) {
      throw new FileError({
        file,
        line: parsed.lineOf(["steps", index, "id"]),
        message: `The entry step ${step.id} appears twice`,
      });
    }
    seen.add(step.id);
  });
  return data.steps.map((step) => ({
    id: step.id,
    kind: step.kind,
    value: step.value ?? null,
    language: step.language ?? null,
    pages: step.pages,
    expect: step.expect,
    do: step.do,
    approval: step.approved ?? null,
  }));
}

/** The entry steps of a project's file. A missing file has none; an unreadable or invalid one is an error. */
export function loadEntry(file: string): readonly EntryStep[] {
  let text: string;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT") {
      return [];
    }
    throw new FileError({ file, line: 0, message: "The entry file cannot be read" });
  }
  return parseEntry(file, text);
}

/**
 * The fingerprint of what an approval covers: everything in the step except its approval, so the date and
 * the way of an approval can be edited by hand without a new hash. The order of keys does not matter;
 * the order of actions does.
 */
export function entryHash(step: EntryStep): string {
  return contentHash(step, ["approval"]);
}

/** Whether the step's approval still matches what it is now. */
export function entryStatus(step: EntryStep): StampStatus {
  return stampStatus(step.approval, entryHash(step));
}

/** The approved steps, in file order. Only these may act. */
export function approvedEntrySteps(steps: readonly EntryStep[]): EntryStep[] {
  return steps.filter((step) => entryStatus(step) === "approved");
}

/** The entry steps of a project: the file beside its map. A missing file has none; an invalid one throws. */
export function entryStepsBeside(mapFile: string): readonly EntryStep[] {
  return loadEntry(path.join(path.dirname(path.resolve(mapFile)), ENTRY_FILE));
}
