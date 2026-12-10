import { FINDING_CATEGORIES } from "../report/ai-files.js";
import { MAX_FINDINGS_PER_PICTURE, MAX_NOTE_CHARS, MAX_NOTE_CHARS_NON_OTHER } from "./schema.js";
import type { CleanedFinding, CleanResult, FindingCategory, Region } from "./types.js";

// Only the first entries are inspected, so a huge answer costs a bounded amount of work.
const MAX_INSPECTED = 200;
// A note longer than this is cut before cleaning, so a huge string is never copied whole more than once.
const MAX_RAW_NOTE_UNITS = 4000;
const REGION_TOLERANCE = 1e-9;
const INVISIBLE = /[\u061C\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/gu;
const WHITESPACE = /\s+/gu;

/** Steps 1 to 7 of the contract for one parsed answer. Never throws, whatever it is given. */
export function cleanReview(json: unknown): CleanResult {
  try {
    return reviewOf(json);
  } catch {
    return { usable: false };
  }
}

/** Step 4 alone: removes control and direction-override characters, folds whitespace, cuts at the limit for the category. */
export function cleanNote(note: string, category: FindingCategory): string {
  const raw =
    note.length > MAX_RAW_NOTE_UNITS
      ? dropLoneHighSurrogate(note.slice(0, MAX_RAW_NOTE_UNITS))
      : note;
  const cleaned = stripControls(raw.replace(INVISIBLE, "").replace(WHITESPACE, " ")).trim();
  const limit = category === "other" ? MAX_NOTE_CHARS : MAX_NOTE_CHARS_NON_OTHER;
  return firstCodePoints(cleaned, limit);
}

function reviewOf(json: unknown): CleanResult {
  if (!isRecord(json) || typeof json.nothing_wrong !== "boolean" || !Array.isArray(json.findings)) {
    return { usable: false };
  }
  const list: readonly unknown[] = json.findings;
  const inspected = Math.min(list.length, MAX_INSPECTED);

  let droppedCategory = 0;
  const valid: CleanedFinding[] = [];
  for (let i = 0; i < inspected; i++) {
    const item = list[i];
    if (!isRecord(item)) return { usable: false };
    const hasRegion = item.has_region;
    const note = item.note;
    if (typeof hasRegion !== "boolean" || typeof note !== "string") return { usable: false };
    if (!isNumber(item.x) || !isNumber(item.y) || !isNumber(item.w) || !isNumber(item.h)) {
      return { usable: false };
    }
    const category = item.category;
    if (!isCategory(category)) {
      droppedCategory++;
      continue;
    }
    valid.push({
      category,
      region: regionOf(hasRegion, item.x, item.y, item.w, item.h),
      note,
    });
  }

  const kept = valid
    .slice(0, MAX_FINDINGS_PER_PICTURE)
    .map((f) => ({ ...f, note: cleanNote(f.note, f.category) }));
  const droppedExtra = valid.length - kept.length;
  return {
    usable: true,
    answer: {
      findings: kept,
      reportedNothing: kept.length === 0 && droppedCategory === 0 && droppedExtra === 0,
      droppedCategory,
      droppedExtra,
    },
  };
}

function regionOf(hasRegion: boolean, x: number, y: number, w: number, h: number): Region | null {
  if (!hasRegion) return null;
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(w) || !Number.isFinite(h))
    return null;
  if (x < 0 || y < 0 || w <= 0 || h <= 0) return null;
  if (x + w > 1 + REGION_TOLERANCE || y + h > 1 + REGION_TOLERANCE) return null;
  const region = { x: round3(x), y: round3(y), w: round3(w), h: round3(h) };
  // Rounding a sliver can leave it with no area, or push an edge past the picture: such a region is not kept.
  if (region.w <= 0 || region.h <= 0) return null;
  if (region.x + region.w > 1 + REGION_TOLERANCE || region.y + region.h > 1 + REGION_TOLERANCE) {
    return null;
  }
  return region;
}

function round3(value: number): number {
  return Math.round(value * 1000) / 1000 + 0;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNumber(value: unknown): value is number {
  return typeof value === "number";
}

function isCategory(value: unknown): value is FindingCategory {
  return typeof value === "string" && (FINDING_CATEGORIES as readonly string[]).includes(value);
}

/** Removes the C0 and C1 control characters by code, so no control character needs to appear in a pattern. */
function stripControls(text: string): string {
  let out = "";
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0;
    const isControl = code <= 0x1f || (code >= 0x7f && code <= 0x9f);
    if (!isControl) out += ch;
  }
  return out;
}

/** The first `limit` code points of the text, so a surrogate pair is never split. */
function firstCodePoints(text: string, limit: number): string {
  let out = "";
  let count = 0;
  for (const ch of text) {
    if (count === limit) break;
    out += ch;
    count++;
  }
  return out;
}

function dropLoneHighSurrogate(text: string): string {
  const last = text.charCodeAt(text.length - 1);
  return last >= 0xd800 && last <= 0xdbff ? text.slice(0, -1) : text;
}
