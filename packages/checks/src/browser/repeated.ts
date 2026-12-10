import type { Page } from "playwright";

/** At most this many values and this many cards are read from one page. */
export const REPEATED_LIMIT = 400;

/** A short visible text that may be a price, with a selector that picks out every item like it. */
export interface ValueItem {
  /** The text as shown, cut to 40 characters. */
  readonly text: string;
  /** The item's tag and classes, under the nearest container that the page holds once. */
  readonly css: string;
  /** How many visible elements the selector matches. */
  readonly matches: number;
  /** The text of the element just before it in its row (a `dt` before a `dd`), cut to 40 characters; "" when none. */
  readonly label: string;
}

/** A short visible text that the page repeats in a list (a payment method's name), with its selector. */
export interface TextItem {
  readonly text: string;
  readonly css: string;
  readonly matches: number;
}

/** A repeated block that holds a link (a product card, a result), with the link's address. */
export interface CardItem {
  readonly css: string;
  readonly matches: number;
  /** The address the link inside the card leads to, as the page resolves it. */
  readonly address: string;
}

export interface Repeated {
  readonly values: readonly ValueItem[];
  readonly cards: readonly CardItem[];
  readonly texts: readonly TextItem[];
}

/**
 * Runs inside the page: must stay self-contained. Reads only; nothing on the page changes. The outline lists
 * controls, headings and table cells; prices and product cards are often plain blocks, so they are read here.
 */
function readRepeated(limit: number): Repeated {
  const visible = (element: Element): boolean => {
    const style = getComputedStyle(element);
    return (
      element.getClientRects().length > 0 &&
      style.visibility !== "hidden" &&
      style.display !== "none"
    );
  };
  const simple = (element: Element): string => {
    const classes = [...element.classList]
      .filter((name) => /^[A-Za-z][\w-]*$/u.test(name))
      .slice(0, 2);
    return `${element.tagName.toLowerCase()}${classes.map((name) => `.${name}`).join("")}`;
  };
  const count = (css: string): number => {
    try {
      return [...document.querySelectorAll(css)].filter(visible).length;
    } catch {
      return 0;
    }
  };
  /** The nearest ancestor with a class whose own selector the page holds once: the list's container. */
  const containerOf = (element: Element): string | null => {
    let node = element.parentElement;
    for (let depth = 0; node !== null && depth < 8; depth += 1) {
      if (node.classList.length > 0 && count(simple(node)) === 1) return simple(node);
      if (node.tagName === "MAIN" || node.tagName === "BODY") return node.tagName.toLowerCase();
      node = node.parentElement;
    }
    return null;
  };
  const scoped = (element: Element): string => {
    const container = containerOf(element);
    return container === null ? simple(element) : `${container} ${simple(element)}`;
  };
  const clean = (text: string): string =>
    text
      // biome-ignore lint/suspicious/noControlCharactersInRegex: control and direction marks are removed
      .replace(/[\u0000-\u001F\u007F​-‏‪-‮⁦-⁩﻿]/gu, " ")
      .replace(/\s+/gu, " ")
      .trim();
  const INLINE = new Set([
    "SPAN",
    "SMALL",
    "BDI",
    "B",
    "STRONG",
    "DEL",
    "INS",
    "SUP",
    "SUB",
    "EM",
    "I",
  ]);

  /** The text of the element's previous sibling, for a value set in a labelled row. */
  const labelOf = (element: Element): string => {
    const before = element.previousElementSibling;
    if (before === null) return "";
    // biome-ignore lint/performance/useDomNodeTextContent: innerText is the rendered text
    const rendered = (before as HTMLElement).innerText;
    return clean(typeof rendered === "string" ? rendered : (before.textContent ?? "")).slice(0, 40);
  };
  /** A value with no class of its own, told apart by its row's classes: `dl.summary div.summary-row.line-item dd`. */
  const rowScoped = (element: Element): string | null => {
    const parent = element.parentElement;
    if (simple(element) !== element.tagName.toLowerCase() || parent === null) return null;
    if (simple(parent) === parent.tagName.toLowerCase()) return null;
    // A row the page holds once is already the value's container: its selector names the row.
    if (containerOf(element) === simple(parent)) return null;
    return `${scoped(parent)} ${element.tagName.toLowerCase()}`;
  };

  const values: ValueItem[] = [];
  const texts: TextItem[] = [];
  const seenValues = new Map<string, number>();
  for (const element of document.body.querySelectorAll("*")) {
    if (values.length >= limit) break;
    if ([...element.children].some((child) => !INLINE.has(child.tagName))) continue;
    if (INLINE.has(element.tagName) && element.parentElement !== null) {
      // An inline part of a larger text is read with its parent, unless it has a class of its own: a row such as
      // <li><span>VAT</span><strong class="amount">12.75</strong></li> holds its amount apart from its label.
      const parent = element.parentElement;
      const ownClass = simple(element) !== element.tagName.toLowerCase();
      if (!ownClass && ![...parent.children].some((child) => !INLINE.has(child.tagName))) continue;
    }
    if (!visible(element)) continue;
    // biome-ignore lint/performance/useDomNodeTextContent: innerText is the rendered text
    const rendered = (element as HTMLElement).innerText;
    const text = clean(typeof rendered === "string" ? rendered : (element.textContent ?? ""));
    if (text === "" || text.length > 40) continue;
    const css = scoped(element);
    const matches = seenValues.get(css) ?? count(css);
    seenValues.set(css, matches);
    if (!/[0-9٠-٩]/u.test(text)) {
      if (matches >= 2 && texts.length < limit) texts.push({ text, css, matches });
      continue;
    }
    const label = labelOf(element);
    values.push({ text, css, matches, label });
    const row = rowScoped(element);
    if (row !== null && row !== css) {
      const rowMatches = seenValues.get(row) ?? count(row);
      seenValues.set(row, rowMatches);
      values.push({ text, css: row, matches: rowMatches, label });
    }
  }

  const cards: CardItem[] = [];
  const seenCards = new Map<string, number>();
  for (const anchor of document.querySelectorAll("a[href]")) {
    if (cards.length >= limit) break;
    if (!(anchor instanceof HTMLAnchorElement) || !visible(anchor)) continue;
    // The outermost ancestor whose own selector repeats, below the first one that the page holds once.
    let card: Element | null = null;
    let node = anchor.parentElement;
    for (let depth = 0; node !== null && depth < 6; depth += 1) {
      if (node.tagName === "MAIN" || node.tagName === "BODY") break;
      const repeats =
        node.classList.length > 0 || node.tagName === "LI" || node.tagName === "ARTICLE";
      if (repeats && count(simple(node)) >= 2) card = node;
      else if (card !== null) break;
      node = node.parentElement;
    }
    if (card === null) continue;
    const css = scoped(card);
    const matches = seenCards.get(css) ?? count(css);
    seenCards.set(css, matches);
    cards.push({ css, matches, address: anchor.href });
  }
  return { values, cards, texts };
}

/** Reads the page's short texts that may be prices, its repeated blocks that hold a link, and its repeated short texts. */
export async function readRepeatedValues(page: Page): Promise<Repeated> {
  return page.evaluate(readRepeated, REPEATED_LIMIT);
}
