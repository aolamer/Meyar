import type { ScreenshotSaver } from "../browser/screenshot.js";
import type { BrowserSession } from "../browser/session.js";
import type { LoadedPack } from "../pack/load.js";
import { resolveElement } from "../run/resolve.js";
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
  session: BrowserSession,
  page: string,
  map: MeyarMap,
  pack: LoadedPack,
  saver: ScreenshotSaver,
): Promise<ElementCheck[]> {
  const checks: ElementCheck[] = [];
  for (const [element, mapped] of Object.entries(map.elements)) {
    if (mapped.page !== page) continue;
    const resolved = await resolveElement(session.page, mapped, pack.elements.get(element));
    if (resolved.state === "absent") {
      checks.push({ element, page, status: "absent", why: null, value: null, screenshot: null });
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
      const { locator } = resolved;
      await locator?.evaluate((node) => {
        const target = node as HTMLElement;
        target.dataset.meyarOutline = target.style.outline;
        target.style.outline = "4px solid #d6001c";
        target.style.outlineOffset = "3px";
        target.scrollIntoView({ block: "center" });
      });
      const screenshot = await saver.take(session.page);
      await locator?.evaluate((node) => {
        const target = node as HTMLElement;
        target.style.outline = target.dataset.meyarOutline ?? "";
        delete target.dataset.meyarOutline;
      });
      checks.push({ element, page, status: "ok", why: null, value: resolved.value, screenshot });
    }
  }
  return checks;
}
