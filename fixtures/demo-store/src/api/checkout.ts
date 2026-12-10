import { priceCart } from "../cart.js";
import { checkoutView } from "../checkout-view.js";
import { acceptedMethods } from "../payment-methods.js";
import { cartLinesJson } from "./cart.js";
import type { ApiContext } from "./common.js";

/** The figures the checkout page shows, from the same view the web checkout uses. */
export function getCheckout(context: ApiContext): unknown {
  const priced = priceCart(context.state.apiCart.lines);
  const view = checkoutView(priced, context.switches);
  return {
    lines: cartLinesJson(view.priced.lines),
    itemsHalalas: view.priced.itemsHalalas,
    shippingHalalas: view.priced.shippingHalalas,
    vatHalalas: view.vat,
    totalHalalas: view.priced.totalHalalas,
    acceptedPayments: acceptedMethods(context.switches.bugs).map((method) => ({
      id: method.id,
      label: method.label,
    })),
  };
}
