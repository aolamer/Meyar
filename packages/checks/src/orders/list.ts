import {
  ensureStateDir,
  loadOrCreateKey,
  readKey,
  readStateFile,
  sameMac,
  signText,
  utcMidnight,
  writeStateFileAtomic,
} from "../approval/signed-state.js";

/*
 * The orders this machine placed, or was about to place, kept in the user's configuration folder beside the
 * remembered confirmations. Each order is counted before its press, so a crash between the two leaves it
 * `unknown` rather than uncounted. Only the fields below are stored: no account, address, card or page text.
 * Every function takes the folder and the day as inputs and never reads the clock or the environment.
 */

export const ORDERS_FILE = "orders.json";
export const ORDERS_KEY_FILE = "orders.key";
const LIST_VERSION = 1;

/** Stored states. `written` is shown as `unknown` when read: the machine stopped before it pressed. */
export type OrderState = "written" | "placed" | "unknown" | "settled";

/** A state never goes back: a later state has a higher rank, and a settled order stays settled. */
const RANK: Readonly<Record<OrderState, number>> = {
  written: 0,
  unknown: 1,
  placed: 2,
  settled: 3,
};

export interface OrderFacts {
  readonly id: string;
  /** The store's host, lower-case, with no port or path. */
  readonly host: string;
  /** The calendar day the order was counted, YYYY-MM-DD in UTC. */
  readonly day: string;
  /** The journey's id, lower-case words joined by hyphens or underscores. */
  readonly journey: string;
  /** The payment method's id, such as `store_credit`. */
  readonly method: string;
  /** The total in the currency's minor units, a whole number. */
  readonly total: number;
  /** An ISO 4217 code in capitals, such as `SAR`. */
  readonly currency: string;
}

/** A readable record. The state is never `written`: that is shown as `unknown`. */
export interface OrderRecord extends OrderFacts {
  readonly damaged: false;
  readonly order_number: string | null;
  readonly state: Exclude<OrderState, "written">;
}

/** A record whose signature fails, or whose fields are not the ones the tool writes. Never dropped silently. */
export interface DamagedOrder {
  readonly damaged: true;
  readonly id: string | null;
  readonly reason: "bad_mac" | "malformed";
}

export interface OrderList {
  /** False when the file is there and cannot be read: its orders are not known, so it is not empty. */
  readonly readable: boolean;
  readonly orders: readonly (OrderRecord | DamagedOrder)[];
}

export type OrderRefusal =
  | "damaged"
  | "bad_facts"
  | "bad_number"
  | "duplicate_id"
  | "unknown_id"
  | "unknown_number"
  | "backwards"
  | "ambiguous_number"
  | "number_taken";

export interface Refused {
  readonly ok: false;
  readonly reason: OrderRefusal;
  /** For a developer: what is wrong and what to do. */
  readonly message: string;
}

export type OrderChange = { readonly ok: true } | Refused;

/** A record as stored, before its signature is written. */
interface StoredOrder extends OrderFacts {
  readonly order_number: string | null;
  readonly state: OrderState;
}

interface SignedOrder {
  readonly damaged: false;
  readonly order: StoredOrder;
}

interface Loaded {
  readonly readable: boolean;
  readonly entries: readonly (SignedOrder | DamagedOrder)[];
}

type Edit = { readonly ok: true; readonly orders: readonly StoredOrder[] } | Refused;

const ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/u;
const HOST =
  /^(?=.{1,253}$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*$/u;
const JOURNEY = /^[a-z][a-z0-9_-]{0,63}$/u;
const METHOD = /^[a-z][a-z_]{0,39}$/u;
const CURRENCY = /^[A-Z]{3}$/u;
const NUMBER = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/u;

/** The fields in the order they are written, and the order their names sort to, for an exact-keys check. */
const FIELDS = [
  "currency",
  "day",
  "host",
  "id",
  "journey",
  "mac",
  "method",
  "order_number",
  "state",
  "total",
];

/** The text a record's signature covers: a JSON array, so no two records can give the same text. */
function signedText(order: StoredOrder): string {
  return JSON.stringify([
    order.id,
    order.host,
    order.day,
    order.journey,
    order.method,
    order.total,
    order.currency,
    order.order_number,
    order.state,
  ]);
}

/** The reason the facts cannot be stored, or null when they can. */
function factsProblem(facts: OrderFacts): string | null {
  if (!ID.test(facts.id)) {
    return `The order id "${facts.id}" must be 1 to 64 letters, digits, hyphens or underscores.`;
  }
  if (!HOST.test(facts.host)) {
    return `The host "${facts.host}" must be a lower-case host name, with no port, path or capital.`;
  }
  if (utcMidnight(facts.day) === null) {
    return `The day "${facts.day}" must be a real day, written YYYY-MM-DD.`;
  }
  if (!JOURNEY.test(facts.journey)) {
    return `The journey id "${facts.journey}" must be lower-case words joined by hyphens.`;
  }
  if (!METHOD.test(facts.method)) {
    return `The method "${facts.method}" must be lower-case words joined by underscores.`;
  }
  if (!Number.isSafeInteger(facts.total) || facts.total < 0) {
    return `The total ${facts.total} must be a whole number of minor units, zero or more.`;
  }
  if (!CURRENCY.test(facts.currency)) {
    return `The currency "${facts.currency}" must be three capital letters, such as SAR.`;
  }
  return null;
}

function isState(text: string): text is OrderState {
  return text === "written" || text === "placed" || text === "unknown" || text === "settled";
}

/** The stored order and its mac from a parsed entry, or null when any field is not the tool's shape. */
function parseFields(fields: Record<string, unknown>): { order: StoredOrder; mac: string } | null {
  const keys = Object.keys(fields).sort();
  if (keys.length !== FIELDS.length || keys.some((key, i) => key !== FIELDS[i])) return null;
  const { id, host, day, journey, method, total, currency, order_number, state, mac } = fields;
  if (
    typeof id !== "string" ||
    typeof host !== "string" ||
    typeof day !== "string" ||
    typeof journey !== "string" ||
    typeof method !== "string" ||
    typeof total !== "number" ||
    typeof currency !== "string" ||
    typeof state !== "string" ||
    typeof mac !== "string" ||
    !isState(state)
  ) {
    return null;
  }
  if (order_number !== null && (typeof order_number !== "string" || !NUMBER.test(order_number))) {
    return null;
  }
  // A placed order has its number; a written or unknown one has none yet.
  if ((state === "placed") !== (order_number !== null) && state !== "settled") return null;
  const facts: OrderFacts = { id, host, day, journey, method, total, currency };
  if (factsProblem(facts) !== null) return null;
  return { order: { ...facts, order_number, state }, mac };
}

/** The file's entries as text, or null when the file is not a list this version wrote. */
function parseFile(text: string): unknown[] | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text) as unknown;
  } catch {
    return null;
  }
  if (typeof parsed !== "object" || parsed === null) return null;
  const file = parsed as { version?: unknown; orders?: unknown };
  if (file.version !== LIST_VERSION || !Array.isArray(file.orders)) return null;
  return file.orders as unknown[];
}

/** One entry of the file: its order when the signature holds, else damaged. */
function signedEntry(entry: unknown, key: Buffer | null): SignedOrder | DamagedOrder {
  if (typeof entry !== "object" || entry === null || Array.isArray(entry)) {
    return { damaged: true, id: null, reason: "malformed" };
  }
  const fields = entry as Record<string, unknown>;
  const id = typeof fields.id === "string" ? fields.id : null;
  const parsed = parseFields(fields);
  if (parsed === null) return { damaged: true, id, reason: "malformed" };
  if (key === null || !sameMac(parsed.mac, signText(key, signedText(parsed.order)))) {
    return { damaged: true, id, reason: "bad_mac" };
  }
  return { damaged: false, order: parsed.order };
}

/**
 * Reads the file. No file and no key is an empty list. A file that cannot be read is not, and neither is a key with no
 * list: the two are made together, so the list was removed, and the day's limits would start again. Never throws.
 */
function loadStored(dir: string): Loaded {
  const read = readStateFile(dir, ORDERS_FILE);
  if (read.kind === "missing") {
    const key = readStateFile(dir, ORDERS_KEY_FILE);
    return { readable: key.kind === "missing", entries: [] };
  }
  if (read.kind === "unreadable") return { readable: false, entries: [] };
  const entries = parseFile(read.text);
  if (entries === null) return { readable: false, entries: [] };
  const key = readKey(dir, ORDERS_KEY_FILE);
  return { readable: true, entries: entries.map((entry) => signedEntry(entry, key)) };
}

/** What a caller may see of an order: a written one is `unknown`, and the mac is not shown. */
function viewOf(order: StoredOrder): OrderRecord {
  return {
    damaged: false,
    id: order.id,
    host: order.host,
    day: order.day,
    journey: order.journey,
    method: order.method,
    total: order.total,
    currency: order.currency,
    order_number: order.order_number,
    state: order.state === "written" ? "unknown" : order.state,
  };
}

/** The list as a caller may read it. Check listIsSound before going on with any order. */
export function readOrders(dir: string): OrderList {
  const loaded = loadStored(dir);
  return {
    readable: loaded.readable,
    orders: loaded.entries.map((entry) => (entry.damaged ? entry : viewOf(entry.order))),
  };
}

/** True only when the file is readable and every record verifies: the caller may go on. */
export function listIsSound(list: OrderList): boolean {
  return list.readable && list.orders.every((order) => !order.damaged);
}

function refused(reason: OrderRefusal, message: string): Refused {
  return { ok: false, reason, message };
}

const DAMAGED = refused(
  "damaged",
  "The list of orders is damaged or was removed, so nothing was written. Look at orders.json and the orders.key beside it.",
);

/** Signs every record with the key and replaces the file through a temporary file beside it. */
function commit(dir: string, orders: readonly StoredOrder[]): void {
  ensureStateDir(dir);
  const key = loadOrCreateKey(dir, ORDERS_KEY_FILE);
  const records = orders.map((order) => ({
    id: order.id,
    host: order.host,
    day: order.day,
    journey: order.journey,
    method: order.method,
    total: order.total,
    currency: order.currency,
    order_number: order.order_number,
    state: order.state,
    mac: signText(key, signedText(order)),
  }));
  const text = `${JSON.stringify({ version: LIST_VERSION, orders: records }, null, 2)}\n`;
  writeStateFileAtomic(dir, ORDERS_FILE, text);
}

/** Reads the list, applies the edit when the list is sound, and writes the result. Refuses on damage. */
function mutate(dir: string, edit: (orders: readonly StoredOrder[]) => Edit): OrderChange {
  const loaded = loadStored(dir);
  if (!loaded.readable) return DAMAGED;
  const orders: StoredOrder[] = [];
  for (const entry of loaded.entries) {
    if (entry.damaged) return DAMAGED;
    orders.push(entry.order);
  }
  const next = edit(orders);
  if (!next.ok) return next;
  commit(dir, next.orders);
  return { ok: true };
}

function replaceAt(
  orders: readonly StoredOrder[],
  index: number,
  order: StoredOrder,
): readonly StoredOrder[] {
  return orders.map((current, i) => (i === index ? order : current));
}

/** Moves an order to `unknown` or `placed` when the state allows it; the same state again is a no-op. */
function moveTo(
  orders: readonly StoredOrder[],
  id: string,
  to: "unknown" | "placed",
  number: string | null,
): Edit {
  const index = orders.findIndex((order) => order.id === id);
  if (index === -1) return refused("unknown_id", `No order with the id "${id}" is on the list.`);
  const current = orders[index];
  if (current === undefined)
    return refused("unknown_id", `No order with the id "${id}" is on the list.`);
  if (RANK[to] < RANK[current.state]) {
    return refused("backwards", `Order "${id}" is ${current.state}; it cannot go back to ${to}.`);
  }
  if (RANK[to] === RANK[current.state]) {
    if (to === "placed" && current.order_number !== number) {
      return refused("backwards", `Order "${id}" is already placed with another number.`);
    }
    return { ok: true, orders };
  }
  // Two stores may give the same number; one store never gives it twice.
  const taken = orders.some(
    (order, i) => i !== index && order.host === current.host && order.order_number === number,
  );
  if (to === "placed" && taken) {
    return refused(
      "number_taken",
      `Another order on ${current.host} already has the number "${number ?? ""}".`,
    );
  }
  return {
    ok: true,
    orders: replaceAt(orders, index, { ...current, state: to, order_number: number }),
  };
}

/** Settles the order at an index; a settled order is left as it is. */
function settleAt(orders: readonly StoredOrder[], index: number): Edit {
  const current = orders[index];
  if (current === undefined) return refused("unknown_id", "No order is at that place on the list.");
  if (current.state === "settled") return { ok: true, orders };
  return { ok: true, orders: replaceAt(orders, index, { ...current, state: "settled" }) };
}

/** Writes an order down before its press: it is `written` until the press is known. */
export function writeWritten(dir: string, facts: OrderFacts): OrderChange {
  const problem = factsProblem(facts);
  if (problem !== null) return refused("bad_facts", problem);
  return mutate(dir, (orders) => {
    if (orders.some((order) => order.id === facts.id)) {
      return refused("duplicate_id", `An order with the id "${facts.id}" is already on the list.`);
    }
    // Only the listed fields are copied, so nothing else a caller passes is stored.
    const written: StoredOrder = {
      id: facts.id,
      host: facts.host,
      day: facts.day,
      journey: facts.journey,
      method: facts.method,
      total: facts.total,
      currency: facts.currency,
      order_number: null,
      state: "written",
    };
    return { ok: true, orders: [...orders, written] };
  });
}

/** The press ended without a known answer: the order is `unknown` until its number is known. */
export function markUnknown(dir: string, id: string): OrderChange {
  return mutate(dir, (orders) => moveTo(orders, id, "unknown", null));
}

/** The store gave its order number: the order is `placed` with it. */
export function markPlaced(dir: string, id: string, orderNumber: string): OrderChange {
  if (!NUMBER.test(orderNumber)) {
    return refused(
      "bad_number",
      `The order number "${orderNumber}" must be letters, digits, hyphens or underscores.`,
    );
  }
  return mutate(dir, (orders) => moveTo(orders, id, "placed", orderNumber));
}

/** The developer's word, by the id, that the order was cancelled or closed. */
export function settleById(dir: string, id: string): OrderChange {
  return mutate(dir, (orders) => {
    const index = orders.findIndex((order) => order.id === id);
    if (index === -1) return refused("unknown_id", `No order with the id "${id}" is on the list.`);
    return settleAt(orders, index);
  });
}

/** The developer's word, by the store's number, that the order was cancelled or closed. Two stores need the host too. */
export function settleByNumber(dir: string, orderNumber: string, host?: string): OrderChange {
  return mutate(dir, (orders) => {
    const matches = (order: StoredOrder): boolean =>
      order.order_number === orderNumber && (host === undefined || order.host === host);
    const index = orders.findIndex(matches);
    if (index === -1) {
      return refused("unknown_number", `No order has the number "${orderNumber}" on this machine.`);
    }
    if (orders.filter(matches).length > 1) {
      return refused(
        "ambiguous_number",
        `Two stores gave the number "${orderNumber}". Name the store too.`,
      );
    }
    return settleAt(orders, index);
  });
}
