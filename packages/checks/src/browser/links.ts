import type { Page } from "playwright";

export const LINK_LIMIT = 500;

/**
 * Runs inside the page: must stay self-contained. Reads only; nothing on the page changes. The cleaning
 * and the visibility test are outline.ts's, copied because the page runs this function alone.
 */
function readPageLinks(limit: number): { address: string; name: string }[] {
  const clean = (text: string, max: number): string =>
    text
      // biome-ignore lint/suspicious/noControlCharactersInRegex: control and direction marks are removed
      .replace(/[\u0000-\u001F\u007F​-‏‪-‮⁦-⁩﻿]/gu, " ")
      .replace(/\s+/gu, " ")
      .trim()
      .slice(0, max);
  const visible = (element: Element): boolean => {
    const style = getComputedStyle(element);
    return (
      element.getClientRects().length > 0 &&
      style.visibility !== "hidden" &&
      style.display !== "none"
    );
  };
  const links: { address: string; name: string }[] = [];
  for (const element of document.querySelectorAll("a[href]")) {
    if (links.length >= limit) break;
    if (!(element instanceof HTMLAnchorElement)) continue;
    if (!visible(element)) continue;
    if ((element.getAttribute("href") ?? "").trim() === "") continue;
    const scheme = element.protocol;
    if (scheme === "javascript:" || scheme === "data:" || scheme === "vbscript:") continue;
    if (scheme === "mailto:" || scheme === "tel:") continue;
    // biome-ignore lint/performance/useDomNodeTextContent: innerText is the rendered text
    const rendered = element.innerText;
    const text = clean(typeof rendered === "string" ? rendered : (element.textContent ?? ""), 80);
    const name =
      [
        text,
        clean(element.getAttribute("aria-label") ?? "", 80),
        clean(element.getAttribute("title") ?? "", 80),
      ].find((candidate) => candidate !== "") ?? "";
    links.push({ address: element.href, name });
  }
  return links;
}

/** The visible links of the page, in document order, at most 500; the address is the one the page resolves. */
export async function readLinks(page: Page): Promise<{ address: string; name: string }[]> {
  return page.evaluate(readPageLinks, LINK_LIMIT);
}
