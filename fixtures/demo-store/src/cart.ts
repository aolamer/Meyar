import { findProduct, type Product } from "./catalogue.js";
import { FREE_SHIPPING_FROM_HALALAS, SHIPPING_HALALAS, vatIncludedHalalas } from "./money.js";
import type { VariantId } from "./switches.js";

export const CART_COOKIE = "cart";
export const MAX_QUANTITY = 20;
/** The coupon the shopper applied (T065): its own cookie, apart from the cart. */
export const COUPON_COOKIE = "coupon";

interface Coupon {
  /** The share of the items the code takes off, in per cent. Zero for a code that takes off the shipping instead. */
  readonly percent: number;
  readonly freeShipping: boolean;
}

/** The codes the store knows. Any other code is refused, and a cookie holds only one of these. */
const COUPONS: ReadonlyMap<string, Coupon> = new Map([
  ["MEYAR10", { percent: 10, freeShipping: false }],
  ["FREESHIP", { percent: 0, freeShipping: true }],
]);

export interface CartLine {
  readonly slug: string;
  readonly quantity: number;
  /** The size chosen under the `lists` variant (T064). Absent for a product with no size, and for every older cookie. */
  readonly size?: string;
}

export interface PricedLine {
  readonly product: Product;
  readonly quantity: number;
  readonly lineHalalas: number;
  readonly size?: string;
}

/**
 * The size a cart line may keep (T064): only under the `lists` variant, and only one the catalogue lists for
 * that product. Anything else is ignored, so the line is the plain product, as before.
 */
export function checkedSize(
  slug: string,
  size: string | undefined,
  variants: readonly VariantId[] = [],
): string | undefined {
  if (size === undefined || !variants.includes("lists")) {
    return undefined;
  }
  const product = findProduct(slug, variants);
  return product?.sizes?.includes(size) === true ? size : undefined;
}

export interface PricedCart {
  readonly lines: readonly PricedLine[];
  readonly itemsHalalas: number;
  readonly shippingHalalas: number;
  /** What the applied code takes off the items and shipping together (T065). Zero without a code. */
  readonly discountHalalas: number;
  readonly totalHalalas: number;
  readonly vatHalalas: number;
}

/** The code the cookie holds, when it is one the store knows and the `lists` variant is on (T065). */
export function readCoupon(
  raw: string | undefined,
  variants: readonly VariantId[] = [],
): string | undefined {
  if (raw === undefined || !variants.includes("lists")) {
    return undefined;
  }
  return COUPONS.has(raw) ? raw : undefined;
}

export function isKnownCoupon(code: string): boolean {
  return COUPONS.has(code);
}

export function parseCart(
  raw: string | undefined,
  variants: readonly VariantId[] = [],
): CartLine[] {
  if (raw === undefined || raw === "") {
    return [];
  }
  let decoded: unknown;
  try {
    decoded = JSON.parse(decodeURIComponent(raw));
  } catch {
    return [];
  }
  if (!Array.isArray(decoded)) {
    return [];
  }

  const lines: CartLine[] = [];
  for (const item of decoded) {
    if (typeof item !== "object" || item === null || !("slug" in item) || !("quantity" in item)) {
      continue;
    }
    const { slug, quantity } = item;
    if (typeof slug !== "string" || typeof quantity !== "number") {
      continue;
    }
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_QUANTITY) {
      continue;
    }
    if (findProduct(slug, variants) === undefined) {
      continue;
    }
    const rawSize = "size" in item ? item.size : undefined;
    const size = typeof rawSize === "string" ? checkedSize(slug, rawSize, variants) : undefined;
    if (lines.some((line) => sameLine(line, slug, size))) {
      continue;
    }
    lines.push(lineOf(slug, quantity, size));
  }
  return lines;
}

export function serializeCart(lines: readonly CartLine[]): string {
  return encodeURIComponent(JSON.stringify(lines));
}

// A size is passed already checked (see checkedSize). The same product in two sizes is two lines.
export function addToCart(
  lines: readonly CartLine[],
  slug: string,
  quantity: number,
  size?: string,
): CartLine[] {
  const existing = lines.find((line) => sameLine(line, slug, size));
  if (existing === undefined) {
    return [...lines, lineOf(slug, clampQuantity(quantity), size)];
  }
  return lines.map((line) =>
    sameLine(line, slug, size) ? lineOf(slug, clampQuantity(line.quantity + quantity), size) : line,
  );
}

export function setQuantity(
  lines: readonly CartLine[],
  slug: string,
  quantity: number,
  size?: string,
): CartLine[] {
  return lines.map((line) =>
    sameLine(line, slug, size) ? lineOf(slug, clampQuantity(quantity), size) : line,
  );
}

export function removeFromCart(
  lines: readonly CartLine[],
  slug: string,
  size?: string,
): CartLine[] {
  return lines.filter((line) => !sameLine(line, slug, size));
}

export function priceCart(
  lines: readonly CartLine[],
  variants: readonly VariantId[] = [],
  coupon?: string,
): PricedCart {
  const priced: PricedLine[] = [];
  for (const line of lines) {
    const product = findProduct(line.slug, variants);
    if (product !== undefined) {
      priced.push({
        product,
        quantity: line.quantity,
        lineHalalas: product.priceHalalas * line.quantity,
        size: line.size,
      });
    }
  }
  const itemsHalalas = priced.reduce((sum, line) => sum + line.lineHalalas, 0);
  const shippingHalalas =
    itemsHalalas === 0 || itemsHalalas >= FREE_SHIPPING_FROM_HALALAS ? 0 : SHIPPING_HALALAS;
  // The discount comes off the gross prices, and the VAT is taken out of the total that remains.
  const discountHalalas = discountFor(coupon, itemsHalalas, shippingHalalas);
  const totalHalalas = itemsHalalas + shippingHalalas - discountHalalas;
  return {
    lines: priced,
    itemsHalalas,
    shippingHalalas,
    discountHalalas,
    totalHalalas,
    vatHalalas: vatIncludedHalalas(totalHalalas),
  };
}

export function cartItemCount(lines: readonly CartLine[]): number {
  return lines.reduce((sum, line) => sum + line.quantity, 0);
}

/** What a code takes off: a share of the items, or the whole shipping charge. Nothing for an empty cart. */
function discountFor(
  code: string | undefined,
  itemsHalalas: number,
  shippingHalalas: number,
): number {
  const coupon = code === undefined ? undefined : COUPONS.get(code);
  if (coupon === undefined || itemsHalalas === 0) {
    return 0;
  }
  if (coupon.freeShipping) {
    return shippingHalalas;
  }
  return Math.round((itemsHalalas * coupon.percent) / 100);
}

function sameLine(line: CartLine, slug: string, size: string | undefined): boolean {
  return line.slug === slug && line.size === size;
}

/** A line with its keys in the order the cookie has always had them: an unsized line keeps no `size` key. */
function lineOf(slug: string, quantity: number, size: string | undefined): CartLine {
  return size === undefined ? { slug, quantity } : { slug, quantity, size };
}

function clampQuantity(quantity: number): number {
  return Math.min(MAX_QUANTITY, Math.max(1, quantity));
}
