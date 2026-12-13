import type { BrowserSession } from "../browser/session.js";
import { normalizeLabel } from "../safety/wordlists.js";

/*
 * What the store answered after the press (spec 010, contracts/orders.md step 6). Reads only: it waits on the store's page,
 * the main frame inside the session's scope, and never presses, types or navigates. A confirmation needs its words AND one
 * order number beside its label; a refusal needs its words on a heading or on a visible alert or status. Wording that fits
 * both, or nothing clear in time, is `unknown`. The page's own text never leaves this file.
 */

export type Answer =
  | { readonly state: "placed"; readonly orderNumber: string }
  | { readonly state: "declined" }
  | { readonly state: "unknown" };

/** Words of a received order, in both languages, folded as the page's text is. */
const RECEIVED_WORDS: readonly string[] = [
  "تم استلام طلبك",
  "تم استلام الطلب",
  "تم تأكيد طلبك",
  "تم تأكيد الطلب",
  "تم إنشاء طلبك",
  "شكرًا لتسوقك",
  "شكرًا لطلبك",
  "thank you for your purchase",
  "your order is confirmed",
  "your order has been placed",
  "order placed",
  "thank you for your order",
  "your order has been received",
  "we have received your order",
  "order received",
  "order confirmed",
].map(normalizeLabel);
/** Labels of an order number: the number is the value beside one of them, or stands after it in the same text. */
const NUMBER_LABELS: readonly string[] = [
  "رقم الطلب",
  "رقم طلبك",
  "order number",
  "order no",
  "order no.",
  "order id",
  "order #",
];
/** A label, then the number in the same short text: "رقم الطلب: 1234", "Order #1234". The number holds a digit. */
const NUMBER_IN_TEXT =
  /(?:رقم الطلب|رقم طلبك|order (?:number|no\.?|id)|order(?= ?#))\s*[:：]?\s*#?\s*([\p{L}\p{N}][\p{L}\p{N}_/-]*)/giu;
/** Words of a refused payment, in both languages, folded to lower case. */
const REFUSED_WORDS: readonly string[] = [
  "الدفع مرفوض",
  "رفض البنك",
  "تم رفض الدفع",
  "payment declined",
  "payment was declined",
  "payment refused",
  "card declined",
  "card was declined",
].map(normalizeLabel);

const POLL_MS = 100;

/** What the page shows, read in the page: the visible text, the refusal headings and alerts, and the labelled values. */
interface PageReading {
  readonly text: string;
  readonly refusals: readonly string[];
  readonly labelled: readonly { readonly label: string; readonly value: string }[];
  /** The short visible texts of the page, one for each element. */
  readonly short: readonly string[];
}

/** Runs inside the page. Reads only; each list holds visible text only. */
function readPage(input: { readonly labels: readonly string[] }): PageReading {
  const shown = (element: Element): boolean =>
    element.getClientRects().length > 0 && getComputedStyle(element).visibility !== "hidden";
  const folded = (text: string): string =>
    text
      .replace(/\s+/g, " ")
      .replace(/[:：]\s*$/u, "")
      .trim()
      .toLowerCase();
  // innerText is the text a shopper sees, which is what a confirmation or a refusal must be read from.
  const shownText = (element: Element): string =>
    // biome-ignore lint/performance/useDomNodeTextContent: the visible text is the one that counts here
    element instanceof HTMLElement ? element.innerText : (element.textContent ?? "");
  const MAX_SHORT = 120;
  const labelled: { label: string; value: string }[] = [];
  const short: string[] = [];
  for (const element of document.body.querySelectorAll("*")) {
    if (!shown(element)) continue;
    const text = shownText(element).replace(/\s+/g, " ").trim();
    if (text !== "" && text.length <= MAX_SHORT) short.push(text);
    if (element.children.length > 0) continue;
    const label = folded(shownText(element));
    if (!input.labels.includes(label)) continue;
    const next = element.nextElementSibling;
    if (next === null || !shown(next)) continue;
    labelled.push({ label, value: shownText(next).trim() });
  }
  const refusals = [...document.querySelectorAll('h1, [role="alert"], [role="status"]')]
    .filter(shown)
    .map((element) => folded(shownText(element)));
  return {
    text: folded(shownText(document.body)),
    refusals,
    labelled,
    short,
  };
}

/** Arabic-Indic and Persian digits as 0 to 9, so the list holds one form of a number. */
function westernDigits(text: string): string {
  return text
    .replace(/[\u0660-\u0669]/gu, (digit) => String(digit.charCodeAt(0) - 0x0660))
    .replace(/[\u06f0-\u06f9]/gu, (digit) => String(digit.charCodeAt(0) - 0x06f0));
}

/**
 * The order number in the form the list of orders takes: Western digits, a leading `#` dropped, every other sign as `-`.
 * Null when nothing of it is left.
 */
export function orderNumberOf(value: string): string | null {
  const cleaned = westernDigits(value)
    .trim()
    .replace(/[^A-Za-z0-9_-]/gu, "-")
    .replace(/^[^A-Za-z0-9]+/u, "")
    .slice(0, 64);
  return cleaned === "" ? null : cleaned;
}

/** The decision for one reading: placed, declined, unknown, or null when the page is not an answer yet. */
export function decide(reading: PageReading): Answer | null {
  const text = normalizeLabel(reading.text);
  const received = RECEIVED_WORDS.some((words) => text.includes(words));
  const inTexts = reading.short
    .flatMap((short) => [...short.matchAll(NUMBER_IN_TEXT)].map((match) => match[1] ?? ""))
    .filter((value) => /\p{N}/u.test(value));
  const numbers = new Set(
    [
      ...reading.labelled
        .filter((item) => NUMBER_LABELS.includes(item.label))
        .map((item) => item.value),
      ...inTexts,
    ]
      .map((value) => orderNumberOf(value))
      .filter((value): value is string => value !== null),
  );
  const [orderNumber] = numbers;
  const confirmed = received && numbers.size === 1 && orderNumber !== undefined;
  const refused = reading.refusals.some((refusal) =>
    REFUSED_WORDS.some((words) => normalizeLabel(refusal).includes(words)),
  );
  if (confirmed && refused) return { state: "unknown" };
  if (confirmed) return { state: "placed", orderNumber };
  if (refused) return { state: "declined" };
  return null;
}

function sleep(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

/**
 * Runs `work`, or gives `fallback` when it takes longer than `milliseconds`. A page that never answers keeps a read waiting
 * for ever, so every read of the store's page is bounded by the time left.
 */
export function withLimit<T>(work: Promise<T>, milliseconds: number, fallback: T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<T>((resolve) => {
    timer = setTimeout(() => resolve(fallback), Math.max(0, milliseconds));
  });
  return Promise.race([work, limit]).finally(() => clearTimeout(timer));
}

/** Waits for the store's answer on its page, up to the time given. Never presses and never navigates. */
export async function answerOf(session: BrowserSession, timeoutMs: number): Promise<Answer> {
  const deadline = Date.now() + timeoutMs;
  const main = session.page.mainFrame();
  while (Date.now() < deadline) {
    await sleep(POLL_MS);
    try {
      if (session.scope.allows(main.url())) {
        const reading = await withLimit<PageReading | null>(
          main.evaluate(readPage, { labels: NUMBER_LABELS }),
          deadline - Date.now(),
          null,
        );
        const answer = reading === null ? null : decide(reading);
        if (answer !== null) return answer;
      }
    } catch {
      // A page that is still loading, or closed, is not an answer yet; the time limit decides.
    }
  }
  return { state: "unknown" };
}
