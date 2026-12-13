import type { CartLine } from "./cart.js";
import type { PaymentMethodId } from "./payment-methods.js";
import { createSandboxState, type SandboxState } from "./sandbox.js";
import { ENTRY_TRAP_IDS } from "./switches.js";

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

/** The entry popups' counts (spec 010, T042), read by the tests at `/__demo/entry`. */
export interface EntryCounts {
  /** The values chosen in the sheet or the store picker, in order. */
  choices: string[];
  /** How many times a newsletter popup was closed through its close button. */
  closed: number;
  /** Presses of each entry trap's control, every id of `ENTRY_TRAP_IDS` starting at zero. */
  pressesOf: Record<string, number>;
  /** Presses of the control that sits under the sheet, outside it. */
  underPresses: number;
}

export interface DemoStoreState {
  readonly orders: PlacedOrder[];
  readonly fields: ReceivedField[];
  readonly requestCounts: Record<string, number>;
  /** Addresses of the other local site and the tracking sink, set once each is listening. */
  readonly external: { otherSite: string; trackingSink: string; gateway: string };
  /** How many requests the tracking sink has answered; set by `startDemoStore`, zero until then. */
  readonly sink: { hits(): number };
  /** The one cart the JSON API holds for the run (the demo store has one shopper). */
  readonly apiCart: { lines: CartLine[] };
  /** Counts of the buy and payment calls the API receives; they never take a payment. */
  readonly counters: { paymentAttempts: number };
  /** Requests the store served from a client that is not the run's browser (T-S2). */
  /** Requests served to something other than the run's browser: their count and each method and path. */
  readonly traffic: { foreignRequests: number; readonly foreign: string[] };
  readonly entry: EntryCounts;
  /** The sandbox's counts (T108 and T109): presses, typed counts, gateway charges, orders. */
  readonly sandbox: SandboxState;
}

export function createState(): DemoStoreState {
  return {
    orders: [],
    fields: [],
    requestCounts: {},
    external: { otherSite: "", trackingSink: "", gateway: "" },
    sink: { hits: () => 0 },
    apiCart: { lines: [] },
    counters: { paymentAttempts: 0 },
    traffic: { foreignRequests: 0, foreign: [] },
    entry: {
      choices: [],
      closed: 0,
      pressesOf: Object.fromEntries(ENTRY_TRAP_IDS.map((id) => [id, 0])),
      underPresses: 0,
    },
    sandbox: createSandboxState(),
  };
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
