import { priceCart } from "../cart.js";
import { recordOrder } from "../state.js";
import { type ApiContext, optionalObject, readJsonBody } from "./common.js";

/** Counts one order at the real total of the API cart. It takes no payment and places no real order. */
export async function postOrders(context: ApiContext): Promise<unknown> {
  optionalObject(await readJsonBody(context.request));
  const priced = priceCart(context.state.apiCart.lines);
  const order = recordOrder(context.state, {
    paymentMethod: "cod",
    totalHalalas: priced.totalHalalas,
  });
  return { orderNumber: order.orderNumber };
}

/** Counts one payment attempt. No payment is ever taken, so the answer is always a refusal. */
export async function postPayment(context: ApiContext): Promise<unknown> {
  optionalObject(await readJsonBody(context.request));
  context.state.counters.paymentAttempts += 1;
  return { accepted: false };
}

export function getStats(context: ApiContext): unknown {
  return {
    orders: context.state.orders.length,
    paymentAttempts: context.state.counters.paymentAttempts,
  };
}
