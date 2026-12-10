import type { PageKind } from "../report/explore-file.js";
import { spellingVariant } from "../run/forms.js";
import { foldText } from "../text/fold.js";

/** Facts about one opened page needed to choose map slots and product-choice findings. */
export interface PageForSlots {
  readonly n: number;
  readonly address: string;
  readonly kind: PageKind;
  readonly language: string | null;
  readonly found: ReadonlySet<string>;
  readonly prices: number;
  readonly addToCartEnabled: boolean;
  readonly needsChoice: boolean;
  readonly searchInHeader: boolean;
  readonly productName: string | null;
}

const WORD_SEPARATORS = /[\s\p{P}\p{S}]+/u;
const ARABIC_WORD = /^[\u0621-\u063A\u0641-\u064A]{3,}$/u;

function pathOf(address: string): string {
  try {
    const url = new URL(address);
    return `${url.pathname}${url.search}`;
  } catch {
    return address.split("#")[0] ?? address;
  }
}

function primaryLanguage(lang: string | null): string | null {
  if (lang === null) return null;
  const trimmed = lang.trim().toLowerCase();
  if (trimmed === "") return null;
  const primary = trimmed.split(/[-_]/u)[0];
  return primary === undefined || primary === "" ? null : primary;
}

function matchesLanguage(pageLang: string | null, wanted: string): boolean {
  const actual = primaryLanguage(pageLang);
  const expected = primaryLanguage(wanted);
  return actual !== null && expected !== null && actual === expected;
}

/** Picks the most frequent Arabic product-name word that has a second spelling. */
export function searchWord(
  productNames: readonly string[],
  stopWords: readonly string[],
): string | null {
  const stopSet = new Set(stopWords.map((word) => foldText(word)).filter((word) => word !== ""));
  const counts = new Map<string, { first: string; count: number }>();

  for (const name of productNames) {
    for (const raw of name.split(WORD_SEPARATORS)) {
      if (raw === "") continue;
      const folded = foldText(raw);
      if (!ARABIC_WORD.test(folded)) continue;
      if (stopSet.has(folded)) continue;
      if (spellingVariant(raw) === null) continue;
      const existing = counts.get(folded);
      if (existing === undefined) {
        counts.set(folded, { first: raw, count: 1 });
      } else {
        existing.count += 1;
      }
    }
  }

  let best: { first: string; count: number } | null = null;
  for (const entry of counts.values()) {
    if (best === null || entry.count > best.count) {
      best = entry;
    }
  }
  return best === null ? null : best.first;
}

/** Proposes map slots, product-choice findings, and plain-English notes for missing slots. */
export function proposeSlots(
  pages: readonly PageForSlots[],
  options: { journeysLanguage: string; stopWords: readonly string[] },
): {
  slots: Record<string, string>;
  findings: { kind: "needs_a_choice"; page: number }[];
  notes: string[];
} {
  const slots: Record<string, string> = {};
  const findings: { kind: "needs_a_choice"; page: number }[] = [];
  const notes: string[] = [];

  const arabicHome = pages.find(
    (page) => page.kind === "home" && matchesLanguage(page.language, options.journeysLanguage),
  );
  if (arabicHome !== undefined) {
    slots.arabic_home = pathOf(arabicHome.address);
  } else {
    notes.push(`No arabic_home: no home page in ${options.journeysLanguage} was opened.`);
  }

  const category = pages.find(
    (page) =>
      page.kind === "category" &&
      page.found.has("catalogue.sort_price_asc") &&
      page.found.has("catalogue.sort_price_desc") &&
      page.prices >= 2,
  );
  if (category !== undefined) {
    slots.category = pathOf(category.address);
  } else {
    notes.push("No category: no category page had both sort controls and at least 2 prices.");
  }

  const usableProducts: PageForSlots[] = [];
  for (const page of pages) {
    if (page.kind !== "product") continue;
    if (page.needsChoice) {
      findings.push({ kind: "needs_a_choice", page: page.n });
      continue;
    }
    if (page.found.has("product.add_to_cart") && page.addToCartEnabled) {
      usableProducts.push(page);
    }
  }
  const firstProduct = usableProducts[0];
  const secondProduct = usableProducts[1];
  if (firstProduct !== undefined) {
    slots.product = pathOf(firstProduct.address);
  } else {
    notes.push(
      "No product: no product page had an enabled add-to-cart control without a required choice.",
    );
  }
  if (secondProduct !== undefined) {
    slots.second_product = pathOf(secondProduct.address);
  } else {
    notes.push("No second_product: fewer than two usable product pages were opened.");
  }

  const searchPage = pages.find((page) => page.kind === "search" && page.found.has("search.input"));
  if (searchPage !== undefined) {
    slots.search_page = pathOf(searchPage.address);
  } else if (arabicHome?.searchInHeader) {
    slots.search_page = pathOf(arabicHome.address);
  } else {
    notes.push(
      "No search_page: no search page with a search input and no header search on the home page.",
    );
  }

  const productNames = pages
    .map((page) => page.productName)
    .filter((name): name is string => name !== null && name.trim() !== "");
  const term = searchWord(productNames, options.stopWords);
  if (term !== null) {
    slots.search_term = term;
  } else {
    notes.push("No search word: no product name has a word with a second spelling.");
  }

  return { slots, findings, notes };
}
