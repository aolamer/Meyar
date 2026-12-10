import path from "node:path";
import { z } from "zod";
import { debugLog } from "../debug.js";
import { PLATFORMS, type Platform } from "../profile.js";
import { writeFileAtomic } from "../report/files.js";
import type { Point } from "../surface/surface.js";

/** The file the run writes beside report.json. */
export const PATH_FILE = "path.json";

export type PressOutcome = "done" | "refused" | "failed";

export interface PathScreen {
  readonly id: string;
  readonly scenario: string;
  readonly page: string;
  readonly picture: string | null;
  readonly size: { readonly width: number; readonly height: number } | null;
  readonly contactTyped: boolean;
}

export interface PathPress {
  readonly screen: string | null;
  readonly step: number;
  readonly verb: string;
  readonly element: string | null;
  readonly x: number | null;
  readonly y: number | null;
  readonly outcome: PressOutcome;
}

export interface PathRecord {
  readonly version: "1.0";
  readonly platform: Platform;
  readonly startedAt: string;
  readonly screens: PathScreen[];
  readonly presses: PathPress[];
}

const PICTURE = /^evidence\/[A-Za-z0-9._-]+$/u;

const SizeSchema = z.object({
  width: z.number().int().nonnegative(),
  height: z.number().int().nonnegative(),
});

const PathScreenSchema = z.object({
  id: z.string(),
  scenario: z.string(),
  page: z.string(),
  picture: z.string().regex(PICTURE).nullable(),
  size: SizeSchema.nullable(),
  contactTyped: z.boolean(),
});

const PathPressSchema = z.object({
  screen: z.string().nullable(),
  step: z.number().int().nonnegative(),
  verb: z.string(),
  element: z.string().nullable(),
  x: z.number().min(0).max(1).nullable(),
  y: z.number().min(0).max(1).nullable(),
  outcome: z.enum(["done", "refused", "failed"]),
});

/** The shape of path.json, version 1.0. Unknown fields are dropped on read. */
export const PathRecordSchema = z.object({
  version: z.literal("1.0"),
  platform: z.enum(PLATFORMS),
  startedAt: z.string(),
  screens: z.array(PathScreenSchema),
  presses: z.array(PathPressSchema),
});

/** The record from its text, or null when the text is not JSON of the contract's shape. */
export function parsePathRecord(text: string): PathRecord | null {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  const parsed = PathRecordSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** Width and height from a PNG's IHDR chunk or a JPEG's SOF segment, or null for anything else. */
export function pictureSize(bytes: Uint8Array): { width: number; height: number } | null {
  if (PNG_SIGNATURE.every((byte, index) => bytes[index] === byte)) {
    if (bytes.length < 24 || String.fromCharCode(...bytes.subarray(12, 16)) !== "IHDR") return null;
    return pngSize(bytes);
  }
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return jpegSize(bytes);
  return null;
}

function jpegSize(bytes: Uint8Array): { width: number; height: number } | null {
  let at = 2;
  while (at + 1 < bytes.length) {
    if (bytes[at] !== 0xff) return null;
    let marker = bytes[at + 1] ?? 0;
    at += 2;
    while (marker === 0xff && at < bytes.length) {
      marker = bytes[at] ?? 0;
      at += 1;
    }
    // Markers without a length: start of image, end of image, restart and the temporary marker.
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    if (marker === 0xd9 || marker === 0xda) return null;
    if (at + 2 > bytes.length) return null;
    const length = ((bytes[at] ?? 0) << 8) | (bytes[at + 1] ?? 0);
    if (length < 2) return null;
    const isFrame =
      marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
    if (isFrame) {
      // The segment is: length (2), precision (1), height (2), width (2).
      const height = readUnsigned(bytes, at + 3, 2);
      const width = readUnsigned(bytes, at + 5, 2);
      if (height === null || width === null || width === 0 || height === 0) return null;
      return { width, height };
    }
    at += length;
  }
  return null;
}

/** A big-endian unsigned number of `length` bytes at `at`, or null when the bytes run out. */
function readUnsigned(bytes: Uint8Array, at: number, length: number): number | null {
  if (at + length > bytes.length) return null;
  let value = 0;
  for (let index = 0; index < length; index += 1) value = value * 256 + (bytes[at + index] ?? 0);
  return value;
}

/** A PNG keeps width and height as 4-byte numbers at 16 and 20. */
function pngSize(bytes: Uint8Array): { width: number; height: number } | null {
  const width = readUnsigned(bytes, 16, 4);
  const height = readUnsigned(bytes, 20, 4);
  if (width === null || height === null || width === 0 || height === 0) return null;
  return { width, height };
}

function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

/**
 * Keeps the path of one run: the screens reached, in order, and the presses made on them. It holds only
 * names from the map and numbers, never a typed value, page text or a URL.
 */
export class PathRecorder {
  private readonly platform: Platform;
  private readonly startedAt: string;
  private readonly screens: PathScreen[] = [];
  private readonly presses: PathPress[] = [];
  private readonly pages = new Map<string, string>();
  private scenario = "";
  private step = 0;
  private verb = "";
  private current: string | null = null;
  private typed = 0;

  constructor(platform: Platform, startedAt?: string) {
    this.platform = platform;
    this.startedAt = startedAt ?? new Date().toISOString();
  }

  /** Starts a scenario: its pages are new screens again, and no contact value is typed yet. */
  beginScenario(id: string): void {
    this.scenario = id;
    this.pages.clear();
    this.typed = 0;
    this.current = null;
  }

  /** Names the step the presses that follow belong to. */
  beginStep(index: number, verb: string): void {
    this.step = index;
    this.verb = verb;
  }

  /** Whether this scenario already has a screen for the page, so that no second picture is taken of it. */
  hasScreen(page: string): boolean {
    return this.pages.has(page);
  }

  /** Records a reached page and returns its id; a page already seen in this scenario is not added again. */
  screen(
    page: string,
    picture: string | null,
    size: { width: number; height: number } | null,
  ): string {
    const existing = this.pages.get(page);
    if (existing !== undefined) {
      this.current = existing;
      return existing;
    }
    const id = `s${this.screens.length + 1}`;
    this.screens.push({
      id,
      scenario: this.scenario,
      page,
      picture,
      size: size ? { width: size.width, height: size.height } : null,
      contactTyped: this.typed > 0,
    });
    this.pages.set(page, id);
    this.current = id;
    return id;
  }

  /** Records a press on the current screen at a point of its picture, or without one. */
  press(element: string | null, point: Point | null, outcome: PressOutcome): void {
    this.presses.push({
      screen: this.current,
      step: this.step,
      verb: this.verb,
      element,
      x: point ? round3(point.x) : null,
      y: point ? round3(point.y) : null,
      outcome,
    });
  }

  /** A contact field now holds a value. */
  contactFilled(): void {
    this.typed += 1;
  }

  /** A contact field was emptied again. */
  contactCleared(): void {
    this.typed = Math.max(0, this.typed - 1);
  }

  /** A deep copy of the record so far. */
  toRecord(): PathRecord {
    return {
      version: "1.0",
      platform: this.platform,
      startedAt: this.startedAt,
      screens: this.screens.map((screen) => ({
        ...screen,
        size: screen.size ? { ...screen.size } : null,
      })),
      presses: this.presses.map((press) => ({ ...press })),
    };
  }
}

/** Writes path.json atomically. Returns false, logs one debug line and throws nothing when it cannot. */
export async function writePath(outDir: string, record: PathRecord): Promise<boolean> {
  try {
    await writeFileAtomic(path.join(outDir, PATH_FILE), `${JSON.stringify(record, null, 2)}\n`);
    return true;
  } catch (error) {
    debugLog("the path record could not be written", error);
    return false;
  }
}
