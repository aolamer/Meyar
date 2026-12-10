import { addToCart, MAX_QUANTITY, type PricedLine, priceCart } from "../cart.js";
import { findProduct } from "../catalogue.js";
import { type ApiContext, ApiError, readJsonBody, requireObject } from "./common.js";

/** The cart lines as the API shows them, with the store's own prices. */
export function cartLinesJson(lines: readonly PricedLine[]): unknown[] {
  return lines.map((line) => ({
    slug: line.product.slug,
    name: line.product.name,
    quantity: line.quantity,
    unitHalalas: line.product.priceHalalas,
    lineHalalas: line.lineHalalas,
  }));
}

function cartBody(context: ApiContext): unknown {
  const priced = priceCart(context.state.apiCart.lines);
  return { lines: cartLinesJson(priced.lines), itemsHalalas: priced.itemsHalalas };
}

export function getCart(context: ApiContext): unknown {
  return cartBody(context);
}

export async function postCart(context: ApiContext): Promise<unknown> {
  const body = requireObject(await readJsonBody(context.request));
  const { slug, quantity } = body;
  if (typeof slug !== "string" || findProduct(slug) === undefined) {
    throw new ApiError(400, "bad_request");
  }
  if (
    typeof quantity !== "number" ||
    !Number.isInteger(quantity) ||
    quantity < 1 ||
    quantity > MAX_QUANTITY
  ) {
    throw new ApiError(400, "bad_request");
  }
  context.state.apiCart.lines = addToCart(context.state.apiCart.lines, slug, quantity);
  return cartBody(context);
}

export function deleteCart(context: ApiContext): unknown {
  context.state.apiCart.lines = [];
  return { lines: [], itemsHalalas: 0 };
}
