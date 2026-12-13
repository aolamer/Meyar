import type { ScreenshotSaver } from "../browser/screenshot.js";
import type { Find } from "../map/schema.js";
import type { ElementDefinition } from "../pack/schema.js";
import { type Resolved, resolveElement } from "../run/resolve.js";
import type { Point, Surface } from "../surface/surface.js";
import type { WebSurface } from "../surface/web.js";
import { containsAny } from "../text/fold.js";
import type { LineCode } from "./proposal.js";

/** Two centres this close, in pixels, are the same place; a pixel of rounding is not a second element. */
const SAME_POINT_PX = 2;

/** The element as the page shows it now: resolved through the pack's definition, and the centre of it in the document. */
export interface Probed {
  readonly resolved: Resolved;
  readonly point: Point | null;
}

/** Resolves one element on the page the web surface has open, and where its centre is. Reads only. */
export async function probeElement(
  surface: WebSurface,
  page: string,
  find: Find,
  definition: ElementDefinition,
): Promise<Probed> {
  const resolved = await resolveElement(surface, { page, find }, definition);
  if (resolved.state !== "ok" || resolved.handle === null) return { resolved, point: null };
  return { resolved, point: await surface.centreOf(resolved.handle) };
}

/** A photo of a probed element with it outlined; null when it was not found. Called after every probe of the page. */
export async function photoOf(
  surface: Surface,
  resolved: Resolved,
  saver: ScreenshotSaver,
): Promise<string | null> {
  if (resolved.state !== "ok") return null;
  return surface.photo(resolved.handle, saver);
}

/** The code of a stale element. A failed guard is a look-alike only when a ruled-out word is on the page. */
export async function staleCode(
  surface: Surface,
  page: string,
  find: Find,
  definition: ElementDefinition,
  why: Extract<Resolved, { state: "stale" }>["why"],
): Promise<LineCode> {
  if (why === "element_not_found") return "nothing_matches";
  if (why === "element_ambiguous") return "not_one_match";
  if (why !== "guard_failed") return "wrong_kind";
  const words = definition.label_none;
  if (words === undefined) return "wrong_kind";
  const read = await surface.candidates({ page, find }, { label: true });
  if (read.state !== "ok") return "wrong_kind";
  const lookAlike = read.items.some(
    (item) => item.visible && containsAny(`${item.label} ${item.text}`, words),
  );
  return lookAlike ? "look_alike" : "wrong_kind";
}

/**
 * Whether two probed elements are one element: the same page address, centres at most 2 px apart, and the same value.
 * The value keeps a list and its first item apart: they share a centre but not a value.
 */
export function samePlace(
  a: { readonly href: string; readonly point: Point | null; readonly value: number | null },
  b: { readonly href: string; readonly point: Point | null; readonly value: number | null },
): boolean {
  if (a.href !== b.href || a.point === null || b.point === null) return false;
  if (a.value !== b.value) return false;
  return (
    Math.abs(a.point.x - b.point.x) <= SAME_POINT_PX &&
    Math.abs(a.point.y - b.point.y) <= SAME_POINT_PX
  );
}
