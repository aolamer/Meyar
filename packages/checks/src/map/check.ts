import type { ScreenshotSaver } from "../browser/screenshot.js";
import type { LoadedPack } from "../pack/load.js";
import { resolveElement } from "../run/resolve.js";
import type { Surface } from "../surface/surface.js";
import type { MeyarMap } from "./schema.js";

export interface ElementCheck {
  readonly element: string;
  readonly page: string;
  readonly status: "ok" | "stale" | "absent" | "not_reached";
  readonly why: string | null;
  /** For a money element, the amount read from it, in riyals. */
  readonly value: number | null;
  /** The screenshot with the element outlined, relative to the output folder. */
  readonly screenshot: string | null;
}

/**
 * Resolves every element the map holds for a page the scenario reached and photographs each one
 * found with an outline round it, so a person can see whether the map points where it should.
 * The outline is drawn and removed in the throwaway browser; the store is not changed.
 */
export async function checkPageElements(
  surface: Surface,
  page: string,
  map: MeyarMap,
  pack: LoadedPack,
  saver: ScreenshotSaver,
): Promise<ElementCheck[]> {
  const checks: ElementCheck[] = [];
  for (const [element, mapped] of Object.entries(map.elements)) {
    if (mapped.page !== page) continue;
    const resolved = await resolveElement(surface, mapped, pack.elements.get(element));
    if (resolved.state === "absent") {
      checks.push({ element, page, status: "absent", why: null, value: null, screenshot: null });
    } else if (resolved.state === "blocked") {
      // The screen never settled, or the list is longer than the screen: nothing was read, so the map is not blamed.
      checks.push({
        element,
        page,
        status: "not_reached",
        why: resolved.why,
        value: null,
        screenshot: null,
      });
    } else if (resolved.state === "stale" || resolved.state === "not_mapped") {
      checks.push({
        element,
        page,
        status: "stale",
        why: resolved.state === "stale" ? resolved.why : "not_mapped",
        value: null,
        screenshot: null,
      });
    } else {
      // A count that found nothing has no node to outline: the photo shows the page as it is.
      const screenshot = await surface.photo(resolved.handle, saver);
      checks.push({ element, page, status: "ok", why: null, value: resolved.value, screenshot });
    }
  }
  return checks;
}
