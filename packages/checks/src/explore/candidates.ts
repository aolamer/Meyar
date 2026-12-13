import type { Repeated } from "../browser/repeated.js";
import { parseAmount } from "../checks/amounts.js";
import type { OutlineItem } from "../map/inspect.js";
import type { Find } from "../map/schema.js";
import type { ElementDefinition } from "../pack/schema.js";
import { isSortControl } from "../safety/wordlists.js";
import { containsAny } from "../text/fold.js";

/** One way to name an element on a page, with the outline item it was formed from (research 8). */
export interface CandidateDraft {
  readonly find: Find;
  /** The order the find is tried in: role and name first, then after, then css. */
  readonly order: "role" | "after" | "css";
  /** The item's text, at most 80 characters. Untrusted page content. */
  readonly text: string;
  /** The item's index in the outline, which is page order. */
  readonly index: number;
  /** True when the item matches the element's label_none; it is kept and marked, not dropped. */
  readonly lookAlike: boolean;
}

/** The most drafts one element is given. */
const MAX_DRAFTS = 10;
const TEXT_MAX = 80;
const ORDER_RANK: Record<CandidateDraft["order"], number> = { role: 0, after: 1, css: 2 };
/** A role the map can name: one lower-case word. */
const ROLE_WORD = /^[a-z]+$/u;
/** A selector that names an input by its name attribute, as the outline writes it. */
const NAMED_INPUT = /(?:^|\s)input\[name=/u;
/** A selector that looks like a card or a product, which a repeated count prefers. */
const CARD_LIKE = /card|product/iu;

/** A name that ends or starts with a count, as "Cart (2)" does: it changes when the shopper adds a product. */
const COUNTED_NAME =
  /(?:^\s*[([]?\s*[0-9٠-٩۰-۹]{1,3}\s*[)\]]?\s)|(?:\s[([]?\s*[0-9٠-٩۰-۹]{1,3}\+?\s*[)\]]?\s*$)/u;

type Words = readonly string[];

/** The outline item as a draft; the text is cut to 80 characters, the find keeps the whole name. */
function draft(
  find: Find,
  order: CandidateDraft["order"],
  item: OutlineItem,
  index: number,
  lookAlike: boolean,
): CandidateDraft {
  return { find, order, text: item.text.slice(0, TEXT_MAX), index, lookAlike };
}

/** True when the item's text or label matches one of the element's look-alike words. */
function isLookAlike(item: OutlineItem, labelNone: Words): boolean {
  return containsAny(item.text, labelNone) || containsAny(item.label, labelNone);
}

/** True when the item has a role the map can name. The outline's "generic" stands for no role. */
function hasRole(item: OutlineItem): boolean {
  return ROLE_WORD.test(item.role) && item.role !== "generic";
}

/** The first of the words that the text contains, as written in the list. */
function firstWordIn(text: string, words: Words): string | undefined {
  return words.find((word) => containsAny(text, [word]));
}

/** A word as a double-quoted CSS string, with its quotes and backslashes escaped. */
function cssString(word: string): string {
  return `"${word.replace(/["\\]/gu, "\\$&")}"`;
}

/** Orders drafts by the find's order, then by page order. */
function byOrder(a: CandidateDraft, b: CandidateDraft): number {
  return ORDER_RANK[a.order] - ORDER_RANK[b.order] || a.index - b.index;
}

/**
 * An action: an item of one of the roles whose text matches the words. A sort control (sortDirection given) must pass
 * isSortControl and contain a direction word. A name that appears twice also gets the item's css when that is unique. A
 * name with a count in it gets the css alone, or its place in the header or footer, when that is unique: the name would
 * stop matching at the next product.
 */
function actionDrafts(
  outline: readonly OutlineItem[],
  roles: Words,
  words: Words,
  labelNone: Words,
  sortDirection: Words | null,
): CandidateDraft[] {
  const keyOf = (item: OutlineItem): string => `${item.role}\n${item.text}`;
  const counts = new Map<string, number>();
  for (const item of outline) counts.set(keyOf(item), (counts.get(keyOf(item)) ?? 0) + 1);

  const drafts: CandidateDraft[] = [];
  const named = new Set<string>();
  for (const [index, item] of outline.entries()) {
    if (!roles.includes(item.role)) continue;
    const wanted =
      sortDirection === null
        ? containsAny(item.text, words)
        : isSortControl(item.text) && containsAny(item.text, sortDirection);
    if (!wanted) continue;
    const lookAlike = isLookAlike(item, labelNone);
    const key = keyOf(item);
    const steady = item.matches === 1 ? item.css : item.place;
    if (COUNTED_NAME.test(item.text) && steady !== undefined) {
      drafts.push(draft({ css: steady }, "css", item, index, lookAlike));
      continue;
    }
    if (!named.has(key)) {
      named.add(key);
      drafts.push(draft({ role: item.role, name: item.text }, "role", item, index, lookAlike));
    }
    if ((counts.get(key) ?? 0) > 1 && item.matches === 1) {
      drafts.push(draft({ css: item.css }, "css", item, index, lookAlike));
    }
  }
  return drafts;
}

/** A money element with one value: a label that matches the words, and a value beside it that reads as money. */
function moneyDrafts(
  outline: readonly OutlineItem[],
  words: Words,
  labelNone: Words,
): CandidateDraft[] {
  const drafts: CandidateDraft[] = [];
  for (const [index, item] of outline.entries()) {
    if (!containsAny(item.label, words) || parseAmount(item.text) === null) continue;
    const find: Find = hasRole(item)
      ? { role: item.role, after: item.label }
      : { css: item.css, after: item.label };
    drafts.push(draft(find, "after", item, index, isLookAlike(item, labelNone)));
  }
  return drafts;
}

/**
 * One css draft for each distinct selector among the given items, in the order the selectors first appear. A
 * selector is a look-alike when any of its items is.
 */
function oncePerCss(
  entries: readonly (readonly [number, OutlineItem])[],
  labelNone: Words,
): CandidateDraft[] {
  const firstAt = new Map<string, { index: number; item: OutlineItem; lookAlike: boolean }>();
  for (const [index, item] of entries) {
    const lookAlike = isLookAlike(item, labelNone);
    const seen = firstAt.get(item.css);
    if (seen === undefined) firstAt.set(item.css, { index, item, lookAlike });
    else seen.lookAlike = seen.lookAlike || lookAlike;
  }
  return [...firstAt.values()].map(({ index, item, lookAlike }) =>
    draft({ css: item.css }, "css", item, index, lookAlike),
  );
}

/** One amount that the pack gives no words for, such as a product's price: each selector that matches one amount only. */
function unlabelledMoneyDrafts(
  outline: readonly OutlineItem[],
  labelNone: Words,
): CandidateDraft[] {
  const single = [...outline.entries()].filter(
    ([, item]) => item.matches === 1 && parseAmount(item.text) !== null,
  );
  return oncePerCss(single, labelNone);
}

/** Money with many values: the selectors that match two or more items reading as money, each once. */
function manyMoneyDrafts(outline: readonly OutlineItem[], labelNone: Words): CandidateDraft[] {
  const values = [...outline.entries()].filter(
    ([, item]) => item.matches >= 2 && parseAmount(item.text) !== null,
  );
  return oncePerCss(values, labelNone);
}

/** A count: repeated items with text, each selector once. Card-like items are preferred when any exist. */
function countDrafts(outline: readonly OutlineItem[], labelNone: Words): CandidateDraft[] {
  const repeated = [...outline.entries()].filter(
    ([, item]) => item.matches >= 2 && item.text !== "",
  );
  const cards = repeated.filter(
    ([, item]) => item.tag === "article" || item.tag === "li" || CARD_LIKE.test(item.css),
  );
  return oncePerCss(cards.length > 0 ? cards : repeated, labelNone);
}

/** The tags a shopper fills in: their outline text is the field's name, never text the page shows. */
const FORM_FIELD_TAGS = new Set(["input", "textarea", "select"]);

/**
 * A text element: an item whose text matches the words; the word is added when the selector matches several. A form
 * field is never one: a field named «المدينة» is not the text «مدى», though the folded words overlap (W1).
 */
function textDrafts(
  outline: readonly OutlineItem[],
  words: Words,
  labelNone: Words,
): CandidateDraft[] {
  const drafts: CandidateDraft[] = [];
  for (const [index, item] of outline.entries()) {
    if (FORM_FIELD_TAGS.has(item.tag)) continue;
    if (!containsAny(item.text, words)) continue;
    const word = firstWordIn(item.text, words);
    const css =
      item.matches > 1 && word !== undefined
        ? `${item.css}:has-text(${cssString(word)})`
        : item.css;
    drafts.push(draft({ css }, "css", item, index, isLookAlike(item, labelNone)));
  }
  return drafts;
}

/** A field: a search box, a text box or an input whose text or label matches the words. */
function fieldDrafts(
  outline: readonly OutlineItem[],
  words: Words,
  labelNone: Words,
): CandidateDraft[] {
  const drafts: CandidateDraft[] = [];
  for (const [index, item] of outline.entries()) {
    const fieldRole = item.role === "searchbox" || item.role === "textbox" || item.tag === "input";
    if (!fieldRole) continue;
    const byText = containsAny(item.text, words);
    if (!byText && !containsAny(item.label, words)) continue;
    const lookAlike = isLookAlike(item, labelNone);
    if (NAMED_INPUT.test(item.css)) {
      drafts.push(draft({ css: item.css }, "css", item, index, lookAlike));
    } else if (ROLE_WORD.test(item.role)) {
      const name = byText ? item.text : item.label;
      drafts.push(draft({ role: item.role, name }, "role", item, index, lookAlike));
    }
  }
  return drafts;
}

/** The drafts for one element, before ordering and the limit. */
function draftsOf(
  elementId: string,
  outline: readonly OutlineItem[],
  definition: ElementDefinition,
  hint: { readonly words?: Words } | undefined,
): CandidateDraft[] {
  const direction: Words = hint?.words ?? [];
  const words: Words = [...(definition.label_any ?? []), ...direction];
  const labelNone: Words = definition.label_none ?? [];
  switch (definition.type) {
    case "action":
      return actionDrafts(
        outline,
        definition.roles ?? ["button", "link"],
        words,
        labelNone,
        elementId.includes("sort") ? direction : null,
      );
    case "money":
      return definition.many === true
        ? manyMoneyDrafts(outline, labelNone)
        : words.length === 0
          ? unlabelledMoneyDrafts(outline, labelNone)
          : moneyDrafts(outline, words, labelNone);
    case "count":
      return countDrafts(outline, labelNone);
    case "text":
      return textDrafts(outline, words, labelNone);
    case "field":
      return fieldDrafts(outline, words, labelNone);
    case "layout":
      return [{ find: { css: "html" }, order: "css", text: "", index: 0, lookAlike: false }];
    case "link":
      return [];
    case "signal":
      // A signal is read from the store's requests and console, not from a page element: nothing to find.
      return [];
  }
}

/**
 * The candidates for one element, from the outline of its page, by the rule of its type (research 8). Pure: no page
 * is opened. Look-alikes are returned marked, not dropped. Ordered by find, then page order; at most ten.
 */
export function candidatesFor(
  elementId: string,
  outline: readonly OutlineItem[],
  definition: ElementDefinition,
  hint: { readonly words?: readonly string[] } | undefined,
): CandidateDraft[] {
  return draftsOf(elementId, outline, definition, hint).sort(byOrder).slice(0, MAX_DRAFTS);
}

/** The currency words and marks a bare amount may carry beside its digits. */
const CURRENCY_WORDS = /ر\s*[.٫]\s*س|ريال|SAR|SR|﷼/giu;

/** True when the text is an amount and nothing else: no label or product name merged into it. */
function isBareAmount(text: string): boolean {
  return text.replace(CURRENCY_WORDS, "").replace(/[\d٠-٩.,٫٬\s\u00A0+-]/gu, "") === "";
}

/** Drafts from repeated values come after every outline draft in page order. */
const REPEATED_INDEX = 10_000;

/**
 * Drafts for the elements the outline cannot show: a list of prices (money, many), a count of repeated cards (count)
 * and a name in a list (text). They are plain blocks, so they come from the page's repeated values
 * (browser/repeated.ts).
 * - A price list is a selector matching two or more prices that carry a riyal mark. When the element names look-alike
 *   labels (label_none), it may also be the values of one kind of labelled row, such as a checkout's item lines, which
 *   can be a single row; a group whose text or label holds a look-alike word is marked so.
 * - A count is a selector matching two or more cards whose links lead to product pages.
 * - A text is an item of a repeated list whose text holds one of the element's words.
 */
export function repeatedDrafts(
  definition: ElementDefinition,
  repeated: Repeated,
  isProductAddress: (address: string) => boolean,
): CandidateDraft[] {
  const labelNone = definition.label_none ?? [];
  if (definition.type === "money" && definition.many === true) {
    const groups = new Map<string, { texts: string[]; labels: string[]; matches: number }>();
    for (const value of repeated.values) {
      if (parseAmount(value.text)?.marked !== true) continue;
      const group = groups.get(value.css) ?? { texts: [], labels: [], matches: value.matches };
      group.texts.push(value.text);
      group.labels.push(value.label);
      groups.set(value.css, group);
    }
    const labelledRows = (group: { labels: string[]; texts: string[] }): boolean =>
      labelNone.length > 0 &&
      group.labels.every((label) => label !== "") &&
      group.texts.every(isBareAmount);
    return [...groups]
      .filter(
        ([, group]) =>
          (group.matches >= 2 && group.texts.length >= 2) ||
          (labelledRows(group) && group.matches === group.texts.length),
      )
      .map(([css, group], index) => ({
        find: { css },
        order: "css" as const,
        text: (group.texts[0] ?? "").slice(0, 80),
        index: REPEATED_INDEX + index,
        lookAlike: [...group.texts, ...group.labels].some((text) => containsAny(text, labelNone)),
      }))
      .slice(0, MAX_DRAFTS);
  }
  if (definition.type === "money") {
    // One amount, told by the label just before it, where the outline has no definition list to read.
    const words = definition.label_any ?? [];
    const seen = new Set<string>();
    const drafts: CandidateDraft[] = [];
    for (const value of repeated.values) {
      if (value.matches !== 1 || seen.has(value.css)) continue;
      if (!containsAny(value.label, words) || !isBareAmount(value.text)) continue;
      if (parseAmount(value.text) === null) continue;
      seen.add(value.css);
      drafts.push({
        find: { css: value.css },
        order: "css",
        text: value.text.slice(0, TEXT_MAX),
        index: REPEATED_INDEX + drafts.length,
        lookAlike: containsAny(value.label, labelNone) || containsAny(value.text, labelNone),
      });
    }
    return drafts.slice(0, MAX_DRAFTS);
  }
  if (definition.type === "text") {
    const words = definition.label_any ?? [];
    const seen = new Set<string>();
    const drafts: CandidateDraft[] = [];
    for (const item of repeated.texts) {
      const word = firstWordIn(item.text, words);
      if (word === undefined) continue;
      const css = item.matches > 1 ? `${item.css}:has-text(${cssString(word)})` : item.css;
      if (seen.has(css)) continue;
      seen.add(css);
      drafts.push({
        find: { css },
        order: "css",
        text: item.text.slice(0, TEXT_MAX),
        index: REPEATED_INDEX + drafts.length,
        lookAlike: containsAny(item.text, labelNone),
      });
    }
    return drafts.slice(0, MAX_DRAFTS);
  }
  if (definition.type === "count") {
    const groups = new Map<string, Set<string>>();
    for (const card of repeated.cards) {
      if (card.matches < 2 || !isProductAddress(card.address)) continue;
      const addresses = groups.get(card.css) ?? new Set<string>();
      addresses.add(card.address);
      groups.set(card.css, addresses);
    }
    return [...groups]
      .filter(([, addresses]) => addresses.size >= 2)
      .map(([css], index) => ({
        find: { css },
        order: "css" as const,
        text: "",
        index: REPEATED_INDEX + index,
        lookAlike: false,
      }))
      .slice(0, MAX_DRAFTS);
  }
  return [];
}
