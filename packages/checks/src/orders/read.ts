import type { Locator, Page } from "playwright";
import { normalizeText, parseAmount } from "../checks/amounts.js";
import { carriesPhrase, normalizeLabel, refusedWording } from "../safety/wordlists.js";

/*
 * Reads the payment page and the checkout page for the guided setup (spec 010, contracts/orders.md). Reads only: nothing
 * here presses, types or changes the page. "Visible" is what a shopper sees in the main frame: a box, and no hidden
 * attribute, display none, visibility hidden or opacity 0 on it or on any ancestor. Addresses of e-mail are read inside
 * the page and leave it only as two booleans.
 */

/** The total words of `checkout.total` in packs/sa-commerce/elements.yaml (`label_any`). A row with none of them is not the total. */
const TOTAL_WORDS: readonly string[] = ["الإجمالي", "المجموع", "total", "amount due"];
/** The words of `checkout.total`'s `label_none`: a row with one of them is the VAT, the subtotal or the like. */
const NOT_TOTAL_WORDS: readonly string[] = ["ضريبة", "VAT", "tax", "subtotal", "فرعي"];

/** The words of each payment method, folded the way `normalizeLabel` folds them. "card" alone is not one: a gift card is not. */
const METHOD_WORDS: Readonly<Record<string, readonly string[]>> = {
  card: ["بطاقة ائتمان", "بطاقة ائتمانية", "credit card", "debit card"],
  mada: ["مدى", "mada"],
  cash_on_delivery: ["الدفع عند الاستلام", "cash on delivery", "cod"],
  store_credit: ["رصيد المتجر", "store credit"],
  gift_card: ["بطاقة هدايا", "gift card"],
  apple_pay: ["apple pay", "ابل باي"],
  tabby: ["tabby", "تابي"],
  tamara: ["tamara", "تمارا"],
  bank_transfer: ["bank transfer", "تحويل بنكي"],
};

/** The submit controls of a form: what a shopper presses to send it. */
export const SUBMIT_SELECTOR =
  'button:not([type]), button[type="submit"], input[type="submit"], input[type="image"]';

/** A quantity: "× 2", "x2", "2 x", "الكمية: 2", "Qty 2". Run on the visible text of one element, or folded ("الكميه"). */
export const QUANTITY =
  /(?:^|\s)[x×]\s?\d+|\d+\s?[x×](?=\s|$)|الكمي[ةه]\s*[:：]?\s*\d+|\bqty\b\s*:?\s*\d+/iu;

export interface PaymentFacts {
  readonly options: readonly {
    readonly index: number;
    readonly label: string;
    readonly selected: boolean;
  }[];
  readonly total:
    | { readonly ok: true; readonly halalas: number }
    | { readonly ok: false; readonly why: "none" | "two" };
  readonly lines: readonly string[] | null;
  readonly otherAccount: boolean;
  readonly accountShown: boolean;
  readonly orderControl:
    | { readonly ok: true; readonly label: string }
    | { readonly ok: false; readonly why: "none" | "two" | "disabled" | "words" };
}

interface RawChoice {
  /** The place of the choice among all the nodes the selector matches, in page order. */
  readonly domIndex: number;
  readonly label: string;
  readonly selected: boolean;
  /** Whether the choice itself is shown; a hidden one is pressed through its label, shown beside it. */
  readonly inputShown: boolean;
  /** The place of the choice's label among all the labels of the page, or -1 when it has none. */
  readonly labelIndex: number;
}

interface RawSubmit {
  readonly domIndex: number;
  readonly label: string;
  readonly disabled: boolean;
}

interface RawText {
  /** The visible text of one small element, with e-mail addresses removed. */
  readonly text: string;
  /** The place of the nearest listed ancestor in `texts`, or -1. */
  readonly parent: number;
}

interface RawPage {
  readonly choiceSelector: string;
  readonly choices: readonly RawChoice[];
  readonly submits: readonly RawSubmit[];
  readonly texts: readonly RawText[];
  readonly accountShown: boolean;
  readonly otherAccount: boolean;
}

/**
 * Runs inside the page, so it must stay self-contained. Reads only. The radio inputs are the choices; a page with no radio
 * input at all uses the elements with role radio. Texts are listed for each small element a shopper can see, so that
 * a row, a line or a total can be told from the page around it.
 */
function readShownPage(input: { readonly user: string | null; readonly submit: string }): RawPage {
  const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
  const MAX_TEXT = 300;
  const shown = (element: Element): boolean => {
    for (let node: Element | null = element; node !== null; node = node.parentElement) {
      const style = getComputedStyle(node);
      const hidden = node instanceof HTMLElement && node.hidden;
      if (hidden || style.display === "none" || style.visibility === "hidden") return false;
      if (Number(style.opacity) === 0) return false;
    }
    const box = element.getBoundingClientRect();
    return element.getClientRects().length > 0 && box.width > 0 && box.height > 0;
  };
  const skipped = (element: Element): boolean =>
    element.closest('footer, a[href^="mailto:"]') !== null;
  // Text of what is shown, with a space around each element so two cells never run together.
  const spoken = (element: Element): string => {
    let out = "";
    for (const child of element.childNodes) {
      if (child instanceof Text) out += child.data;
      else if (child instanceof Element && shown(child) && !skipped(child)) {
        out += ` ${spoken(child)} `;
      }
    }
    return out;
  };
  const tidy = (text: string): string => text.replace(EMAIL, " ").replace(/\s+/g, " ").trim();
  const labelElement = (node: Element): Element | null =>
    node.closest("label") ??
    (node.id === ""
      ? null
      : ([...document.querySelectorAll("label")].find((label) => label.htmlFor === node.id) ??
        null));
  const labelOf = (node: Element): string => {
    const label = labelElement(node);
    if (label !== null) return spoken(label);
    return node.getAttribute("aria-label") ?? node.textContent ?? "";
  };
  // Many stores hide the radio input itself and draw its label: a shopper sees that option and presses the label.
  const offered = (node: Element): boolean => {
    if (shown(node)) return true;
    const label = labelElement(node);
    return label !== null && shown(label) && tidy(spoken(label)) !== "";
  };
  const checked = (node: Element): boolean =>
    (node instanceof HTMLInputElement && node.checked) ||
    node.getAttribute("aria-checked") === "true";
  const disabled = (node: Element): boolean =>
    (node instanceof HTMLButtonElement || node instanceof HTMLInputElement) && node.disabled;

  // The e-mail addresses of the page: compared with the account, never returned.
  const who = input.user?.toLowerCase() ?? null;
  const emails = spoken(document.body).match(EMAIL) ?? [];
  const accountShown = who !== null && emails.some((email) => email.toLowerCase() === who);
  const otherAccount = who !== null && emails.some((email) => email.toLowerCase() !== who);

  const choiceSelector =
    document.querySelector('input[type="radio"]') !== null
      ? 'input[type="radio"]'
      : '[role="radio"]';
  const choiceNodes = [...document.querySelectorAll(choiceSelector)];
  const labels: Element[] = [...document.querySelectorAll("label")];
  const choices: RawChoice[] = [];
  choiceNodes.forEach((node, domIndex) => {
    if (!offered(node)) return;
    const label = labelElement(node);
    choices.push({
      domIndex,
      label: tidy(labelOf(node)),
      selected: checked(node),
      inputShown: shown(node),
      labelIndex: label === null ? -1 : labels.indexOf(label),
    });
  });

  // The controls are read in the form of the first shown choice, or in the page when the choices are in no form.
  const choiceForm = choiceNodes.find((node) => offered(node))?.closest("form") ?? null;
  const submits: RawSubmit[] = [];
  [...document.querySelectorAll(input.submit)].forEach((node, domIndex) => {
    if (!shown(node)) return;
    if (choiceForm !== null && node.closest("form") !== choiceForm) return;
    const label = node instanceof HTMLInputElement ? node.value : (node.textContent ?? "");
    submits.push({ domIndex, label: tidy(label), disabled: disabled(node) });
  });

  // Every small element a shopper can see is listed once, parents before children.
  const listed = new Map<Element, number>();
  const texts: RawText[] = [];
  for (const element of document.body.querySelectorAll("*")) {
    if (skipped(element) || !shown(element)) continue;
    const text = tidy(spoken(element));
    if (text === "" || text.length > MAX_TEXT) continue;
    let ancestor: Element | null = element.parentElement;
    while (ancestor !== null && !listed.has(ancestor)) ancestor = ancestor.parentElement;
    listed.set(element, texts.length);
    texts.push({ text, parent: ancestor === null ? -1 : (listed.get(ancestor) ?? -1) });
  }
  return { choiceSelector, choices, submits, texts, accountShown, otherAccount };
}

/** The methods a label names, each once. An empty list when it names none. */
function methodsNamed(label: string): string[] {
  return Object.entries(METHOD_WORDS)
    .filter(([, words]) => carriesPhrase(label, words))
    .map(([method]) => method);
}

/** A label to a method name, or null when it fits none or more than one. */
export function methodOf(label: string): string | null {
  const named = methodsNamed(label);
  const [only] = named;
  return named.length === 1 && only !== undefined ? only : null;
}

/** The payment options: the shown choices whose label names a method, in page order. */
function optionsOf(raw: RawPage): RawChoice[] {
  return raw.choices.filter((choice) => methodsNamed(choice.label).length > 0);
}

function totalOf(texts: readonly RawText[]): PaymentFacts["total"] {
  const amounts = new Set<number>();
  for (const { text } of texts) {
    if (!carriesPhrase(text, TOTAL_WORDS) || carriesPhrase(text, NOT_TOTAL_WORDS)) continue;
    const parsed = parseAmount(text);
    if (parsed !== null) amounts.add(parsed.halalas);
  }
  const values = [...amounts];
  const [only] = values;
  if (values.length === 0) return { ok: false, why: "none" };
  if (values.length > 1 || only === undefined) return { ok: false, why: "two" };
  return { ok: true, halalas: only };
}

const QUANTITIES = new RegExp(QUANTITY.source, `${QUANTITY.flags}g`);
/** The riyal as a line writes it: a price beside a quantity names no product. */
const CURRENCY = /\b(?:SAR|SR)\b|ر\.?\s?س\.?|ريال/giu;

/** Whether the text says more than a number and a price: the name of a thing. */
function namesThing(text: string): boolean {
  return /\p{L}/u.test(text.replace(QUANTITIES, " ").replace(CURRENCY, " "));
}

/** One line, folded. The sign of a quantity is written as "x" first, because folding drops a "×" and the number would stand alone. */
function lineOf(text: string): string {
  return normalizeLabel(text.replace(QUANTITIES, (found) => ` ${found.replace("×", " x ")} `));
}

/**
 * The product lines: the smallest shown texts that name a thing and a number of it, folded and sorted. Where the number has
 * an element of its own ("Qty 1"), the nearest element around it that also names something is the line: without the name,
 * another product with the same quantity would read as the same line.
 */
function linesOf(shown: readonly RawText[]): string[] | null {
  const texts = shown.map((item) => ({ ...item, text: normalizeText(item.text) }));
  const hits = texts.map((item) => QUANTITY.test(item.text));
  // An element with a matching element inside it is not the smallest one, so its ancestors are marked.
  const enclosing = new Set<number>();
  texts.forEach((item, index) => {
    if (hits[index] !== true) return;
    for (let parent = item.parent; parent !== -1; parent = texts[parent]?.parent ?? -1) {
      enclosing.add(parent);
    }
  });
  const named = (index: number): number => {
    for (let at = index; at !== -1; at = texts[at]?.parent ?? -1) {
      if (namesThing(texts[at]?.text ?? "")) return at;
    }
    return index;
  };
  const places = texts.flatMap((_, index) =>
    hits[index] === true && !enclosing.has(index) ? [named(index)] : [],
  );
  const lines = places.map((place) => lineOf(texts[place]?.text ?? "")).sort();
  return lines.length === 0 ? null : lines;
}

type OrderPick =
  | { readonly ok: true; readonly label: string; readonly domIndex: number }
  | { readonly ok: false; readonly why: "none" | "two" | "disabled" | "words" };

/**
 * The one control that orders or pays. Exactly one, enabled. With one submit control that carries no such words, `words`:
 * the page's own button is not an order button, and Meyar does not guess.
 */
function orderPick(raw: RawPage): OrderPick {
  if (raw.submits.length === 0) return { ok: false, why: "none" };
  const carrying = raw.submits.filter((submit) =>
    refusedWording(submit.label).some((category) => category === "order" || category === "pay"),
  );
  if (carrying.length === 0) {
    return raw.submits.length === 1 ? { ok: false, why: "words" } : { ok: false, why: "none" };
  }
  const [only] = carrying;
  if (carrying.length > 1 || only === undefined) return { ok: false, why: "two" };
  if (only.disabled) return { ok: false, why: "disabled" };
  return { ok: true, label: only.label, domIndex: only.domIndex };
}

/** The reading of a payment page, or null when it could not be read. Reads only. */
export async function readPayment(
  page: Page,
  options: { readonly user: string | null },
): Promise<PaymentFacts | null> {
  try {
    const raw = await page.evaluate(readShownPage, {
      user: options.user,
      submit: SUBMIT_SELECTOR,
    });
    const pick = orderPick(raw);
    return {
      options: optionsOf(raw).map((choice, index) => ({
        index,
        label: choice.label,
        selected: choice.selected,
      })),
      total: totalOf(raw.texts),
      lines: linesOf(raw.texts),
      otherAccount: raw.otherAccount,
      accountShown: raw.accountShown,
      orderControl: pick.ok ? { ok: true, label: pick.label } : { ok: false, why: pick.why },
    };
  } catch {
    return null;
  }
}

/** The product lines of the page, the same as `readPayment` gives them; null when the page shows none or cannot be read. */
export async function readLines(page: Page): Promise<readonly string[] | null> {
  try {
    const raw = await page.evaluate(readShownPage, { user: null, submit: SUBMIT_SELECTOR });
    return linesOf(raw.texts);
  } catch {
    return null;
  }
}

/**
 * The locator to press for payment option `index`, as `readPayment` numbered it: the choice itself when it is shown, else
 * its label, which is what the shopper sees and presses. Null when there is no such option, or nothing shown to press.
 */
export async function optionAt(page: Page, index: number): Promise<Locator | null> {
  try {
    const raw = await page.evaluate(readShownPage, { user: null, submit: SUBMIT_SELECTOR });
    const choice = optionsOf(raw)[index];
    if (choice === undefined) return null;
    if (choice.inputShown) return page.locator(raw.choiceSelector).nth(choice.domIndex);
    return choice.labelIndex === -1 ? null : page.locator("label").nth(choice.labelIndex);
  } catch {
    return null;
  }
}

/** The locator of the order control `readPayment` found. Null unless exactly one enabled control carries the words. */
export async function orderControlOf(page: Page): Promise<Locator | null> {
  try {
    const raw = await page.evaluate(readShownPage, { user: null, submit: SUBMIT_SELECTOR });
    const pick = orderPick(raw);
    return pick.ok ? page.locator(SUBMIT_SELECTOR).nth(pick.domIndex) : null;
  } catch {
    return null;
  }
}
