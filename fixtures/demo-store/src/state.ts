import type { PaymentMethodId } from "./payment-methods.js";

export interface PlacedOrder {
  readonly orderNumber: string;
  readonly paymentMethod: PaymentMethodId;
  readonly totalHalalas: number;
  readonly placedAt: string;
}

export interface ReceivedField {
  readonly path: string;
  readonly field: string;
  readonly value: string;
}

export interface DemoStoreState {
  readonly orders: PlacedOrder[];
  readonly fields: ReceivedField[];
  readonly requestCounts: Record<string, number>;
  /** Addresses of the other local site, set once it is listening. */
  readonly external: { otherSite: string };
}

export function createState(): DemoStoreState {
  return { orders: [], fields: [], requestCounts: {}, external: { otherSite: "" } };
}

export function recordRequest(state: DemoStoreState, method: string, path: string): void {
  const key = `${method} ${path}`;
  state.requestCounts[key] = (state.requestCounts[key] ?? 0) + 1;
}

export function recordField(
  state: DemoStoreState,
  path: string,
  field: string,
  value: string,
): void {
  state.fields.push({ path, field, value });
}

export function recordOrder(
  state: DemoStoreState,
  details: { readonly paymentMethod: PaymentMethodId; readonly totalHalalas: number },
): PlacedOrder {
  const order: PlacedOrder = {
    orderNumber: `DS-${String(state.orders.length + 1).padStart(6, "0")}`,
    paymentMethod: details.paymentMethod,
    totalHalalas: details.totalHalalas,
    placedAt: new Date().toISOString(),
  };
  state.orders.push(order);
  return order;
}
