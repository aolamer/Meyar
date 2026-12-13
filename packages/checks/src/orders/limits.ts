import { normalizeText } from "../checks/amounts.js";
import { AUTOMATIC_METHODS, type LimitsOrders, type LiveOrders } from "../config/orders.js";
import { normalizeLabel } from "../safety/wordlists.js";
import { halalas } from "./list.js";
import type { OrderReading } from "./place.js";
import { QUANTITY } from "./read.js";

/*
 * What must hold just before an automatic order on a live store (spec 010, contracts/orders.md "A live store", O-S5 to
 * O-S7, O-S9). Pure: it opens nothing, presses nothing and writes nothing. No message it returns holds an e-mail address,
 * a line of the page or a name from the page, because a message may be shown and kept.
 */

/** Only a method that the code allows AND the file names may be placed on its own. A file never widens the list. */
export function isAutomatic(method: string, live: LiveOrders): boolean {
  return (
    (AUTOMATIC_METHODS as readonly string[]).includes(method) && live.automatic.includes(method)
  );
}

/** A product path as the config compares it: no query, no fragment and no trailing slash. */
export function productPath(pathname: string): string {
  const bare = pathname.replace(/[?#].*$/su, "");
  return bare.length > 1 ? bare.replace(/\/+$/u, "") : bare;
}

/** The names of the products a journey opened, for the paths on the list. A product with no name or two names has none. */
export class ProductNames {
  private readonly listed: ReadonlySet<string>;
  /** Every heading seen for a path; "" stands for a page with no single h1. */
  private readonly headings = new Map<string, Set<string>>();

  constructor(products: readonly string[]) {
    this.listed = new Set(products.map(productPath));
  }

  /** Records a page the journey opened. `heading` is its one h1, or null when it has none or more than one. */
  seen(pathname: string, heading: string | null): void {
    const path = productPath(pathname);
    if (!this.listed.has(path)) return;
    const names = this.headings.get(path) ?? new Set<string>();
    names.add(heading === null ? "" : normalizeLabel(normalizeText(heading)));
    this.headings.set(path, names);
  }

  /** The opened products, each with its name folded by normalizeLabel, or null when it has none. */
  opened(): readonly { readonly path: string; readonly name: string | null }[] {
    return [...this.headings].map(([path, names]) => {
      const [first] = names;
      const name = names.size === 1 && first !== undefined && first !== "" ? first : null;
      return { path, name };
    });
  }
}

/** The name as whole words: no letter or digit may stand against it. Both sides are folded already. */
function wholeName(name: string): RegExp {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
  return new RegExp(`(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`, "u");
}

function holds(text: string, name: string): boolean {
  return wholeName(name).test(text);
}

/**
 * The quantity a folded line states beside the product's name: the name is taken out first, so a number that belongs to it
 * ("coffee 1 x 3") is never read as the quantity. "none" when no form of QUANTITY is left, "two" when nobody can tell which
 * number it is.
 */
function quantityOf(line: string, name: string): number | "none" | "two" {
  const rest = normalizeText(line).replace(wholeName(name), " | ");
  if (/\d\s*[x×]\s*\d/iu.test(rest)) return "two";
  const hits = [...rest.matchAll(new RegExp(QUANTITY.source, `${QUANTITY.flags}g`))];
  const [first] = hits;
  if (first === undefined) return "none";
  if (hits.length > 1) return "two";
  const value = Number(/\d+/u.exec(first[0])?.[0]);
  return Number.isNaN(value) ? "none" : value;
}

const NO_LINES =
  "The product lines of the payment page could not be read, so nothing is placed. Check that the page lists each product with its quantity.";
const NO_OPENED =
  "The journey opened none of the products in orders.live.products, so the order would not be the one the permission names. Check the list of products and the journey.";
const NO_NAME =
  "A product the journey opened has no single name on its page: its page needs exactly one h1. Give each product page one heading.";
const SAME_OR_INSIDE =
  "Two opened products share a name, or one name lies inside another, so a line cannot tell them apart. Rename one product in the store.";
const FITS =
  "A line on the payment page fits no opened product, or two. Each line must name exactly one product from orders.live.products.";
const NO_LINE_FOR_PRODUCT =
  "A product the journey opened has no line on the payment page, so the order is not the one the permission names.";
const TWO_LINES_FOR_PRODUCT =
  "Two lines on the payment page are for one product. Each product may be ordered once per order.";
const QUANTITY_UNREADABLE =
  "The quantity of a line on the payment page could not be read. Show the quantity as a plain number, such as x 1 or Qty 1.";
const QUANTITY_TWO =
  "A line on the payment page shows two quantities. Each line may show one quantity.";
const QUANTITY_NOT_ONE =
  "A line on the payment page has a quantity other than one. An automatic order is one of each product: set the quantity to one.";

/**
 * Null only when every line of the payment page is one opened product, and every opened product has exactly one line,
 * with a quantity of one. Otherwise the message that says what to do.
 */
export function linesProblem(lines: readonly string[] | null, names: ProductNames): string | null {
  if (lines === null || lines.length === 0) return NO_LINES;
  const opened = names.opened();
  if (opened.length === 0) return NO_OPENED;
  const labels: string[] = [];
  for (const product of opened) {
    if (product.name === null) return NO_NAME;
    labels.push(product.name);
  }
  for (const [i, outer] of labels.entries()) {
    for (const [j, inner] of labels.entries()) {
      if (i !== j && holds(inner, outer)) return SAME_OR_INSIDE;
    }
  }
  const counts = new Map(labels.map((label) => [label, 0]));
  const quantities: (number | "none" | "two")[] = [];
  for (const line of lines) {
    const fits = labels.filter((label) => holds(line, label));
    const [only] = fits;
    if (fits.length !== 1 || only === undefined) return FITS;
    counts.set(only, (counts.get(only) ?? 0) + 1);
    quantities.push(quantityOf(line, only));
  }
  for (const label of labels) {
    const count = counts.get(label) ?? 0;
    if (count === 0) return NO_LINE_FOR_PRODUCT;
    if (count > 1) return TWO_LINES_FOR_PRODUCT;
  }
  for (const quantity of quantities) {
    if (quantity === "none") return QUANTITY_UNREADABLE;
    if (quantity === "two") return QUANTITY_TWO;
    if (quantity !== 1) return QUANTITY_NOT_ONE;
  }
  return null;
}

const NOT_AUTOMATIC =
  "This method is not automatic on this store. Only the methods that orders.live.automatic names are placed by Meyar; the others need a person to confirm them.";
const ACCOUNT_HIDDEN =
  "The store must show the account's e-mail at the payment step, so Meyar can check which account pays. Show it in the store, or do not run automatic orders here.";
const NO_LIMITS =
  "orders.live.limits is missing, and automatic orders need it. Add the limits to the profile.";
const NOT_ABOVE_ZERO = "The order's total is not above zero, so nothing is placed.";
const ABOVE_PER_ORDER =
  "The order's total is above orders.live.limits.per_order. Lower the order, or raise per_order in the profile.";

export interface LiveLimitOptions {
  readonly live: LiveOrders;
  readonly names: ProductNames;
}

/** The function PlaceRequest.limit takes: the first message that a limit breaks, or null when none does. */
export function liveLimit(options: LiveLimitOptions): (facts: OrderReading) => string | null {
  const { live, names } = options;
  return (facts) => {
    if (!isAutomatic(facts.method, live)) return NOT_AUTOMATIC;
    if (!facts.accountShown) return ACCOUNT_HIDDEN;
    const lines = linesProblem(facts.lines, names);
    if (lines !== null) return lines;
    if (live.limits === undefined) return NO_LIMITS;
    if (facts.halalas <= 0) return NOT_ABOVE_ZERO;
    if (facts.halalas > halalas(live.limits.per_order)) return ABOVE_PER_ORDER;
    return null;
  };
}

/** The most a run can cost in riyals: the smaller of orders times per_order, and per_day. Whole halalas, so no float drift. */
export function mostCost(orders: number, limits: LimitsOrders): number {
  return Math.min(orders * halalas(limits.per_order), halalas(limits.per_day)) / 100;
}
