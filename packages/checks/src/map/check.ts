import type { ScreenshotSaver } from "../browser/screenshot.js";
import type { LoadedPack } from "../pack/load.js";
import { resolveElement } from "../run/resolve.js";
import type { FoundMapElement, Surface } from "../surface/surface.js";
import { isAbsent, type MeyarMap } from "./schema.js";

/**
 * One line per named call of the map, for `map check`. A call is not photographed: it is checked by a run, on the page
 * it is made from, whenever the run reaches that page. The line says so, so nobody reads it as a checked element.
 */
export function callChecks(map: MeyarMap): ElementCheck[] {
  return Object.entries(map.calls ?? {}).map(([call, named]) => ({
    element: call,
    page: named.page,
    status: "when_reached",
    why: null,
    value: null,
    screenshot: null,
  }));
}

export interface ElementCheck {
  readonly element: string;
  readonly page: string;
  /** `when_reached`: a named call, listed and not photographed; a run checks it on its page. */
  readonly status: "ok" | "stale" | "absent" | "not_reached" | "when_reached";
  readonly why: string | null;
  /** For a money element, the amount read from it, in riyals. */
  readonly value: number | null;
  /** The screenshot with the element outlined, relative to the output folder. */
  readonly screenshot: string | null;
}

/**
 * Adds the checks of one more page. Journeys reach different pages under one name (two products are both `product`), and an
 * element may be on one and not on another: the first page that has it decides, so it is stale only when none had it.
 */
export function keepBest(checks: ElementCheck[], found: readonly ElementCheck[]): void {
  for (const check of found) {
    const index = checks.findIndex((kept) => kept.element === check.element);
    if (index === -1) checks.push(check);
    else if (check.status === "ok" && checks[index]?.status !== "ok") checks[index] = check;
  }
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
    const definition = pack.elements.get(element);
    // An entry the pack does not define is a marker of its page: a run reads nothing from it, it only tells that the
    // screen is that page (`runner.ts`, the page check), and so does a check of it, as the run looks: at once.
    if (definition === undefined && !isAbsent(mapped)) {
      checks.push(await checkMarker(surface, element, page, mapped as FoundMapElement, saver));
      continue;
    }
    const resolved = await resolveElement(surface, mapped, definition);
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

/** The check of a marker: on the screen as it is, by its find, with a photo of it outlined; nothing is read from it. */
async function checkMarker(
  surface: Surface,
  element: string,
  page: string,
  mapped: FoundMapElement,
  saver: ScreenshotSaver,
): Promise<ElementCheck> {
  const result = await surface.candidates(mapped, { glance: true });
  if (result.state === "ok" && result.items.length > 0) {
    const screenshot = await surface.photo(result.handleOf(0), saver);
    return { element, page, status: "ok", why: null, value: null, screenshot };
  }
  if (result.state === "not_settled" || result.state === "unreadable") {
    return {
      element,
      page,
      status: "not_reached",
      why: "not_settled",
      value: null,
      screenshot: null,
    };
  }
  return {
    element,
    page,
    status: "stale",
    why: result.state === "too_many" ? "element_ambiguous" : "element_not_found",
    value: null,
    screenshot: null,
  };
}
