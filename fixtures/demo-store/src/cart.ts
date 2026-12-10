import { findProduct, type Product } from "./catalogue.js";
import { FREE_SHIPPING_FROM_HALALAS, SHIPPING_HALALAS, vatIncludedHalalas } from "./money.js";
import type { VariantId } from "./switches.js";

export const CART_COOKIE = "cart";
export const MAX_QUANTITY = 20;

export interface CartLine {
  readonly slug: string;
  readonly quantity: number;
}

export interface PricedLine {
  readonly product: Product;
  readonly quantity: number;
  readonly lineHalalas: number;
}

export interface PricedCart {
  readonly lines: readonly PricedLine[];
  readonly itemsHalalas: number;
  readonly shippingHalalas: number;
  readonly totalHalalas: number;
  readonly vatHalalas: number;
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
    if (findProduct(slug, variants) === undefined || lines.some((line) => line.slug === slug)) {
      continue;
    }
    lines.push({ slug, quantity });
  }
  return lines;
}

export function serializeCart(lines: readonly CartLine[]): string {
  return encodeURIComponent(JSON.stringify(lines));
}

export function addToCart(lines: readonly CartLine[], slug: string, quantity: number): CartLine[] {
  const existing = lines.find((line) => line.slug === slug);
  if (existing === undefined) {
    return [...lines, { slug, quantity: clampQuantity(quantity) }];
  }
  return lines.map((line) =>
    line.slug === slug ? { slug, quantity: clampQuantity(line.quantity + quantity) } : line,
  );
}

export function setQuantity(
  lines: readonly CartLine[],
  slug: string,
  quantity: number,
): CartLine[] {
  return lines.map((line) =>
    line.slug === slug ? { slug, quantity: clampQuantity(quantity) } : line,
  );
}

export function removeFromCart(lines: readonly CartLine[], slug: string): CartLine[] {
  return lines.filter((line) => line.slug !== slug);
}

export function priceCart(
  lines: readonly CartLine[],
  variants: readonly VariantId[] = [],
): PricedCart {
  const priced: PricedLine[] = [];
  for (const line of lines) {
    const product = findProduct(line.slug, variants);
    if (product !== undefined) {
      priced.push({
        product,
        quantity: line.quantity,
        lineHalalas: product.priceHalalas * line.quantity,
      });
    }
  }
  const itemsHalalas = priced.reduce((sum, line) => sum + line.lineHalalas, 0);
  const shippingHalalas =
    itemsHalalas === 0 || itemsHalalas >= FREE_SHIPPING_FROM_HALALAS ? 0 : SHIPPING_HALALAS;
  const totalHalalas = itemsHalalas + shippingHalalas;
  return {
    lines: priced,
    itemsHalalas,
    shippingHalalas,
    totalHalalas,
    vatHalalas: vatIncludedHalalas(totalHalalas),
  };
}

export function cartItemCount(lines: readonly CartLine[]): number {
  return lines.reduce((sum, line) => sum + line.quantity, 0);
}

function clampQuantity(quantity: number): number {
  return Math.min(MAX_QUANTITY, Math.max(1, quantity));
}
