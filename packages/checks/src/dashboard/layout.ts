import type { PathPress, PathRecord, PathScreen } from "../run/path.js";

/** One page of the map: the page name, with what reached it over all runs. */
export interface Card {
  /** The page name; a card is identified by its page. */
  key: string;
  page: string;
  scenarios: string[];
  pictures: string[];
  size: { width: number; height: number } | null;
  contactTyped: boolean;
}

export interface RunLine {
  run: number;
  cards: number[];
}

export interface HeatPoint {
  x: number;
  y: number;
  weight: number;
}

export interface Heat {
  points: HeatPoint[];
  unlocated: number;
  refused: number;
  failed: number;
}

export interface GridSlot {
  column: number;
  row: number;
}

/** Presses closer than this on both axes are drawn as one point. */
const MERGE_DISTANCE = 0.02;
/** Slack for float error, so that a distance of exactly MERGE_DISTANCE still merges. */
const MERGE_EPSILON = 1e-9;

/** The screens of a record, or none when the record does not hold a list. */
function screensOf(record: PathRecord): readonly PathScreen[] {
  return Array.isArray(record.screens) ? record.screens : [];
}

/** The presses of a record, or none when the record does not hold a list. */
function pressesOf(record: PathRecord): readonly PathPress[] {
  return Array.isArray(record.presses) ? record.presses : [];
}

/** A position clamped to 0..1, or null when it is not a number (NaN counts as no position). */
function position(value: number | null): number | null {
  if (typeof value !== "number" || Number.isNaN(value)) return null;
  return Math.min(1, Math.max(0, value));
}

/** The cards of the map in order: pages by first appearance over the runs in order, one card per page name. */
export function cardOrder(records: readonly (PathRecord | null)[]): Card[] {
  const cards: Card[] = [];
  const byPage = new Map<string, Card>();
  const scenarioSeen = new Map<string, Set<string>>();
  const pictureSeen = new Map<string, Set<string>>();

  for (const record of records) {
    if (record === null) continue;
    for (const screen of screensOf(record)) {
      let card = byPage.get(screen.page);
      if (card === undefined) {
        card = {
          key: screen.page,
          page: screen.page,
          scenarios: [],
          pictures: [],
          size: null,
          contactTyped: false,
        };
        byPage.set(screen.page, card);
        cards.push(card);
        scenarioSeen.set(screen.page, new Set());
        pictureSeen.set(screen.page, new Set());
      }
      const scenarios = scenarioSeen.get(screen.page);
      if (scenarios !== undefined && !scenarios.has(screen.scenario)) {
        scenarios.add(screen.scenario);
        card.scenarios.push(screen.scenario);
      }
      const pictures = pictureSeen.get(screen.page);
      if (pictures !== undefined && screen.picture !== null && !pictures.has(screen.picture)) {
        pictures.add(screen.picture);
        card.pictures.push(screen.picture);
      }
      if (card.size === null && screen.size !== null) {
        card.size = { width: screen.size.width, height: screen.size.height };
      }
      if (screen.contactTyped) card.contactTyped = true;
    }
  }
  return cards;
}

/** For each run, the cards it passed through in order; a repeat of the card just before is one stop. */
export function runLines(
  records: readonly (PathRecord | null)[],
  cards: readonly Card[],
): RunLine[] {
  const indexOf = new Map<string, number>();
  cards.forEach((card, index) => {
    if (!indexOf.has(card.page)) indexOf.set(card.page, index);
  });
  return records.map((record, run) => {
    const stops: number[] = [];
    if (record !== null) {
      for (const screen of screensOf(record)) {
        const index = indexOf.get(screen.page);
        if (index === undefined) continue;
        if (stops[stops.length - 1] !== index) stops.push(index);
      }
    }
    return { run, cards: stops };
  });
}

/**
 * The presses on one card's screens: a point for each located press, merged with earlier points within
 * MERGE_DISTANCE, and the refused and failed counts over all of the card's presses.
 */
export function heatFor(card: Card, records: readonly (PathRecord | null)[]): Heat {
  const points: HeatPoint[] = [];
  // Points are bucketed by a grid whose cells are as wide as the merge distance, so a press is compared
  // with the points in its own cell and the eight around it, not with every point.
  const cells = new Map<string, number[]>();
  let unlocated = 0;
  let refused = 0;
  let failed = 0;

  for (const record of records) {
    if (record === null) continue;
    const onCard = new Set(
      screensOf(record)
        .filter((screen) => screen.page === card.page)
        .map((screen) => screen.id),
    );
    for (const press of pressesOf(record)) {
      if (press.screen === null || !onCard.has(press.screen)) continue;
      if (press.outcome === "refused") refused += 1;
      if (press.outcome === "failed") failed += 1;
      const x = position(press.x);
      const y = position(press.y);
      if (x === null || y === null) {
        unlocated += 1;
        continue;
      }
      const cx = Math.floor(x / MERGE_DISTANCE);
      const cy = Math.floor(y / MERGE_DISTANCE);
      let match = -1;
      for (let dx = -1; dx <= 1; dx += 1) {
        for (let dy = -1; dy <= 1; dy += 1) {
          for (const index of cells.get(`${cx + dx}:${cy + dy}`) ?? []) {
            const point = points[index];
            if (point === undefined) continue;
            const near =
              Math.abs(point.x - x) <= MERGE_DISTANCE + MERGE_EPSILON &&
              Math.abs(point.y - y) <= MERGE_DISTANCE + MERGE_EPSILON;
            if (near && (match === -1 || index < match)) match = index;
          }
        }
      }
      if (match !== -1) {
        const point = points[match];
        if (point !== undefined) point.weight += 1;
        continue;
      }
      points.push({ x, y, weight: 1 });
      const key = `${cx}:${cy}`;
      const bucket = cells.get(key);
      if (bucket === undefined) cells.set(key, [points.length - 1]);
      else bucket.push(points.length - 1);
    }
  }
  return { points, unlocated, refused, failed };
}

/** The slot of the nth card in a grid of `columns` per row; fewer than one column is one column. */
export function gridSlot(index: number, columns: number): GridSlot {
  const perRow = Number.isFinite(columns) && columns >= 1 ? Math.floor(columns) : 1;
  const at = Number.isFinite(index) && index > 0 ? Math.floor(index) : 0;
  return { column: at % perRow, row: Math.floor(at / perRow) };
}

/** How many map columns suit a page of this width in CSS pixels; a width that is not finite gives one. */
export function suggestedColumns(width: number): number {
  if (!Number.isFinite(width) || width < 600) return 1;
  if (width < 900) return 2;
  if (width < 1300) return 3;
  return 4;
}

/**
 * Run colours from the Okabe-Ito palette (Okabe and Ito, 2008), which is built to stay apart under the
 * common colour-vision deficiencies. Yellow is left out because it is faint on white. Contrast on white,
 * by the WCAG formula: blue 5.2, vermillion 3.9, bluish green 3.4, reddish purple 3.1, black 21, and orange
 * 2.3, the weakest of the six. No colour-blindness simulator was run on these values.
 */
export const RUN_COLOURS: readonly string[] = [
  "#0072B2",
  "#D55E00",
  "#009E73",
  "#CC79A7",
  "#000000",
  "#E69F00",
];
