import type { Page } from "playwright";

/** The most declared types kept, and the longest one. Declared types are store text. */
export const DECLARED_LIMIT = 20;
const DECLARED_LENGTH = 60;

/**
 * Runs inside the page: must stay self-contained. Reads only; nothing on the page changes. The types a page declares
 * about itself, in lower case: the `@type` of its schema.org JSON-LD (a graph and a main entity included; a full
 * address such as `https://schema.org/Product` is cut to its last part) and its `og:type`.
 */
function readDeclared(limits: { count: number; length: number }): string[] {
  const declared = new Set<string>();
  const addType = (value: unknown): void => {
    for (const type of Array.isArray(value) ? value : [value]) {
      if (typeof type !== "string") continue;
      const short = (type.trim().split("/").pop() ?? "").trim();
      if (short !== "" && short.length <= limits.length) declared.add(short.toLowerCase());
    }
  };
  const walk = (node: unknown, depth: number): void => {
    if (depth > 4 || node === null || typeof node !== "object") return;
    if (Array.isArray(node)) {
      for (const item of node.slice(0, 50)) walk(item, depth + 1);
      return;
    }
    const record = node as Record<string, unknown>;
    addType(record["@type"]);
    walk(record["@graph"], depth + 1);
    walk(record.mainEntity, depth + 1);
  };
  for (const script of document.querySelectorAll('script[type="application/ld+json"]')) {
    try {
      walk(JSON.parse(script.textContent ?? ""), 0);
    } catch {
      // A script that is not JSON declares nothing.
    }
  }
  addType(document.querySelector('meta[property="og:type"]')?.getAttribute("content"));
  return [...declared].slice(0, limits.count);
}

/** The types the page declares about itself (schema.org JSON-LD and og:type), in lower case, for the explorer. */
export async function readDeclaredTypes(page: Page): Promise<string[]> {
  return page.evaluate(readDeclared, { count: DECLARED_LIMIT, length: DECLARED_LENGTH });
}
