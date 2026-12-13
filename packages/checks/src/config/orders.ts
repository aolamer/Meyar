import { normalizeText } from "../checks/amounts.js";
import type { Mode } from "../profile.js";

/**
 * The orders block (spec 010, contracts/orders.md): the journeys that end with an order, and the limits a live store
 * places them under. Nothing reads it yet, and nothing here places an order or reads an environment variable.
 */

/** The only methods a file may place on its own. The store limits them to a balance; the list is in code, not in a file. */
export const AUTOMATIC_METHODS = ["store_credit", "gift_card"] as const;

export interface AccountNames {
  readonly user: string;
  readonly password: string;
}

export interface SandboxOrders {
  readonly address: string;
  readonly methods: readonly string[];
  /** The one other host a sandbox test may reach, for 3-D Secure, as a browser compares it. */
  readonly checkout_site?: string;
  readonly account?: AccountNames;
}

export interface LimitsOrders {
  readonly per_order: number;
  readonly per_day: number;
  readonly orders_per_day: number;
}

export interface LiveOrders {
  readonly address: string;
  readonly handover: readonly string[];
  readonly automatic: readonly string[];
  /** These three are there whenever `automatic` names a method. A person who pays after a handover needs none of them. */
  readonly account?: AccountNames;
  readonly products?: readonly string[];
  readonly limits?: LimitsOrders;
}

export interface OrdersConfig {
  readonly sandbox?: SandboxOrders;
  readonly live?: LiveOrders;
}

/** A refusal: the path inside the block (no `orders` segment) and a message that never repeats a value. */
export interface OrdersIssue {
  readonly path: readonly string[];
  readonly message: string;
}

export type OrdersResult =
  | { readonly ok: true; readonly value: OrdersConfig }
  | { readonly ok: false; readonly issue: OrdersIssue };

/** Why the block may not be used in this mode, or null when it may. Live is allowed: the block is for a live store. */
export function ordersRefusal(config: { readonly mode: Mode }): "audit" | "research" | null {
  return config.mode === "audit" || config.mode === "research" ? config.mode : null;
}

export const ORDERS_REFUSALS = {
  audit: "the orders block is refused in audit mode, so remove the block",
  research:
    "the orders block is refused in research mode: research presses nothing, so remove the block",
} as const;

const SANDBOX_FIELDS = ["address", "methods", "checkout_site", "account"] as const;
const SANDBOX_REQUIRED = ["address", "methods"] as const;
const LIVE_FIELDS = ["address", "handover", "automatic", "account", "products", "limits"] as const;
/** What an order that Meyar places itself needs beside its address. */
const AUTOMATIC_NEEDS = ["account", "products", "limits"] as const;
const ACCOUNT_FIELDS = ["user", "password"] as const;
const LIMIT_FIELDS = ["per_order", "per_day", "orders_per_day"] as const;
const TOP_FIELDS = ["sandbox", "live"] as const;

/** A name such as store_credit: lower case, digits and underscores. A card number or a password does not fit it. */
export const METHOD_NAME = /^[a-z][a-z0-9_]{0,39}$/u;
/** The name of an environment variable such as MEYAR_UAT_USER. */
const ENV_NAME = /^[A-Z][A-Z0-9_]*$/u;
/** A field name as the block spells it. Only a name of this form is shown back in a message. */
const FIELD_NAME = /^[a-z][a-z_]{0,39}$/u;
/** Twelve to nineteen digits in a row, with spaces or dashes allowed between them, in any script. */
const CARD_RUN = /\p{Nd}(?:[\s‐-―-]*\p{Nd}){11,18}/u;
/** A number this large is a card number, not a limit. */
const CARD_NUMBER_FLOOR = 1e11;
const MAX_PATH = 300;

/** Thrown inside the checks and turned into an issue at the top, so each rule can stop at its own field. */
class Refusal extends Error {
  readonly path: readonly string[];

  constructor(path: readonly string[], message: string) {
    super(message);
    this.path = path;
  }
}

function refuse(path: readonly string[], message: string): never {
  throw new Refusal(path, message);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The key as a path may show it: a key that is not a field name shows as a placeholder. */
function shown(key: string): string {
  return FIELD_NAME.test(key) ? key : "(unknown)";
}

/** Whether a run of digits passes the check digit that every card number has (Luhn). */
function passesCardCheck(digits: string): boolean {
  let sum = 0;
  for (const [index, digit] of [...digits].reverse().entries()) {
    const value = Number(digit) * (index % 2 === 1 ? 2 : 1);
    sum += value > 9 ? value - 9 : value;
  }
  return sum % 10 === 0;
}

/**
 * Whether a text holds what may be a card number. In a product's path only a number that a card could have counts,
 * since many stores write the barcode, 13 digits, in the address.
 */
function looksLikeCard(text: string, path: readonly string[]): boolean {
  const run = CARD_RUN.exec(normalizeText(text))?.[0];
  if (run === undefined) return false;
  return path[1] !== "products" || passesCardCheck(run.replace(/\D/gu, ""));
}

/** Finds the first value or field name in the raw block that looks like a card number. Runs before any other rule. */
function cardIssue(value: unknown, path: readonly string[]): OrdersIssue | null {
  const message = "looks like a card number: a card is never written in this file, so remove it";
  if (typeof value === "string") {
    return looksLikeCard(value, path) ? { path, message } : null;
  }
  if (typeof value === "number") {
    return Math.abs(value) >= CARD_NUMBER_FLOOR ? { path, message } : null;
  }
  if (Array.isArray(value)) {
    for (const [index, item] of value.entries()) {
      const found = cardIssue(item, [...path, String(index)]);
      if (found !== null) return found;
    }
    return null;
  }
  if (isRecord(value)) {
    for (const [key, item] of Object.entries(value)) {
      if (CARD_RUN.test(key)) {
        return { path, message: "a field name looks like a card number: remove it" };
      }
      const found = cardIssue(item, [...path, shown(key)]);
      if (found !== null) return found;
    }
  }
  return null;
}

/** The fields of a block: none unknown, and each required one present. Names every missing one together. */
function fieldsOf(
  value: unknown,
  path: readonly string[],
  known: readonly string[],
  required: readonly string[],
): Record<string, unknown> {
  if (!isRecord(value)) {
    refuse(path, `must be a block with these fields: ${known.join(", ")}`);
  }
  const present = Object.keys(value);
  for (const key of present) {
    if (!known.includes(key)) {
      const name = FIELD_NAME.test(key) ? `"${key}"` : "a name that is not a field name";
      refuse(path, `unknown field ${name}; the fields are ${known.join(", ")}`);
    }
  }
  const missing = required.filter((key) => !present.includes(key));
  if (missing.length > 0) refuse(path, `needs these fields: ${missing.join(", ")}`);
  return value;
}

function parseUrl(value: unknown): URL | null {
  if (typeof value !== "string") return null;
  try {
    return new URL(value);
  } catch {
    return null;
  }
}

/** The host as a browser compares it: lower case and punycode already, with a trailing dot taken off. */
function hostOf(address: string): string {
  return new URL(address).hostname.replace(/\.+$/u, "");
}

/** An address in the form a browser opens, or a refusal. Credentials and other schemes are refused. */
function parseAddress(
  value: unknown,
  path: readonly string[],
  protocols: readonly string[],
  kind: string,
): string {
  const url = parseUrl(value);
  if (
    url === null ||
    !protocols.includes(url.protocol) ||
    url.username !== "" ||
    url.password !== ""
  ) {
    refuse(path, `must be ${kind}, such as https://uat.example.com, with no user name or password`);
  }
  return url.href;
}

/** One host name: no scheme, path, port, list or wildcard. Returned in the form a browser compares. */
function parseCheckoutSite(value: unknown, path: readonly string[]): string {
  const message =
    "must be one host name such as api.example-gateway.com: no scheme, path, port, list or wildcard";
  if (typeof value !== "string" || value === "" || /[\s/\\?#@:*,;[\]]/u.test(value)) {
    refuse(path, message);
  }
  const url = parseUrl(`https://${value}`);
  if (url === null || hostOf(url.href) === "") refuse(path, message);
  return hostOf(url.href);
}

/** A list of method names, each once. The caller decides whether an empty list is allowed. */
function parseMethodList(value: unknown, path: readonly string[]): string[] {
  const message =
    "must be a list of payment method names such as mada, lower case with underscores";
  if (!Array.isArray(value)) refuse(path, message);
  const names: string[] = [];
  for (const item of value) {
    if (typeof item !== "string" || !METHOD_NAME.test(item)) refuse(path, message);
    if (names.includes(item)) refuse(path, "lists a method twice: name each method once");
    names.push(item);
  }
  return names;
}

/** Only store_credit and gift_card may be automatic. Nothing in a file widens the list. */
function parseAutomatic(value: unknown, path: readonly string[]): string[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) refuse(path, `must be a list of ${AUTOMATIC_METHODS.join(" and ")}`);
  const names: string[] = [];
  for (const item of value) {
    if (typeof item !== "string" || !(AUTOMATIC_METHODS as readonly string[]).includes(item)) {
      refuse(
        path,
        `only ${AUTOMATIC_METHODS.join(" and ")} may be automatic: cards, wallets and instalments ask a person to confirm, so list them under handover`,
      );
    }
    if (names.includes(item)) refuse(path, "lists a method twice: name each method once");
    names.push(item);
  }
  return names;
}

function parseEnvName(value: unknown, path: readonly string[]): string {
  if (typeof value !== "string" || !ENV_NAME.test(value)) {
    refuse(
      path,
      "must be the name of an environment variable such as MEYAR_UAT_USER: capital letters, digits and underscores, starting with a letter. The value itself is never written in this file",
    );
  }
  return value;
}

function parseAccount(value: unknown, path: readonly string[]): AccountNames {
  const fields = fieldsOf(value, path, ACCOUNT_FIELDS, ACCOUNT_FIELDS);
  const user = parseEnvName(fields.user, [...path, "user"]);
  const password = parseEnvName(fields.password, [...path, "password"]);
  if (user === password)
    refuse(path, "user and password name the same variable: give each its own");
  return { user, password };
}

function parsePositive(value: unknown, path: readonly string[]): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
    refuse(path, "must be a number above zero, in riyals with VAT and shipping included");
  }
  return value;
}

function parseLimits(value: unknown, path: readonly string[]): LimitsOrders {
  const fields = fieldsOf(value, path, LIMIT_FIELDS, LIMIT_FIELDS);
  const perOrder = parsePositive(fields.per_order, [...path, "per_order"]);
  const perDay = parsePositive(fields.per_day, [...path, "per_day"]);
  const ordersPerDay = fields.orders_per_day;
  if (typeof ordersPerDay !== "number" || !Number.isInteger(ordersPerDay) || ordersPerDay <= 0) {
    refuse([...path, "orders_per_day"], "must be a whole number above zero");
  }
  if (perOrder > perDay) refuse([...path, "per_order"], "must not be above per_day");
  return { per_order: perOrder, per_day: perDay, orders_per_day: ordersPerDay };
}

function parseProducts(value: unknown, path: readonly string[]): string[] {
  const message =
    "each product is a path on the store such as /product/meyar-test: it starts with a slash and holds no address";
  if (!Array.isArray(value) || value.length === 0) {
    refuse(path, "needs at least one product path such as /product/meyar-test");
  }
  const paths: string[] = [];
  for (const item of value) {
    if (
      typeof item !== "string" ||
      !item.startsWith("/") ||
      item.startsWith("//") ||
      item.includes("://") ||
      /[\s?#\\]/u.test(item) ||
      item.length > MAX_PATH
    ) {
      refuse(path, message);
    }
    if (paths.includes(item)) refuse(path, "lists a product twice: name each product once");
    paths.push(item);
  }
  return paths;
}

function parseSandbox(value: unknown): SandboxOrders {
  const path = ["sandbox"];
  const fields = fieldsOf(value, path, SANDBOX_FIELDS, SANDBOX_REQUIRED);
  const address = parseAddress(
    fields.address,
    [...path, "address"],
    ["http:", "https:"],
    "an http or https address",
  );
  const methods = parseMethodList(fields.methods, [...path, "methods"]);
  if (methods.length === 0)
    refuse([...path, "methods"], "needs at least one payment method, such as mada");
  const checkoutSite =
    fields.checkout_site === undefined
      ? undefined
      : parseCheckoutSite(fields.checkout_site, [...path, "checkout_site"]);
  const account =
    fields.account === undefined ? undefined : parseAccount(fields.account, [...path, "account"]);
  return {
    address,
    methods,
    ...(checkoutSite === undefined ? {} : { checkout_site: checkoutSite }),
    ...(account === undefined ? {} : { account }),
  };
}

function parseLive(value: unknown): LiveOrders {
  const path = ["live"];
  const fields = fieldsOf(value, path, LIVE_FIELDS, ["address"]);
  const address = parseAddress(
    fields.address,
    [...path, "address"],
    ["https:"],
    "an https address",
  );
  const handover = parseMethodList(fields.handover ?? [], [...path, "handover"]);
  const automatic = parseAutomatic(fields.automatic, [...path, "automatic"]);
  if (handover.some((method) => automatic.includes(method))) {
    refuse(
      [...path, "handover"],
      "a method is in both handover and automatic: keep it in one list",
    );
  }
  if (handover.length === 0 && automatic.length === 0) {
    refuse(
      [...path, "handover"],
      "names no payment method: list at least one under handover or automatic",
    );
  }
  const missing = AUTOMATIC_NEEDS.filter((field) => fields[field] === undefined);
  if (automatic.length > 0 && missing.length > 0) {
    refuse(path, `automatic orders need these fields too: ${missing.join(", ")}`);
  }
  const { account, products, limits } = fields;
  return {
    address,
    handover,
    automatic,
    ...(account === undefined ? {} : { account: parseAccount(account, [...path, "account"]) }),
    ...(products === undefined ? {} : { products: parseProducts(products, [...path, "products"]) }),
    ...(limits === undefined ? {} : { limits: parseLimits(limits, [...path, "limits"]) }),
  };
}

/** The rules that compare the two halves: the hosts, the checkout site, and the names of the two accounts. */
function crossCheck(config: OrdersConfig): OrdersConfig {
  const { sandbox, live } = config;
  if (sandbox === undefined || live === undefined) return config;
  const liveHost = hostOf(live.address);
  if (hostOf(sandbox.address) === liveHost) {
    refuse(
      ["live", "address"],
      "is on the same host as the sandbox: the two stores must be different hosts",
    );
  }
  if (sandbox.checkout_site === liveHost) {
    refuse(
      ["sandbox", "checkout_site"],
      "is the live store's host: name a different site, for 3-D Secure",
    );
  }
  const sandboxNames = [sandbox.account?.user, sandbox.account?.password];
  const liveAccount = live.account;
  const shared =
    liveAccount === undefined
      ? undefined
      : ACCOUNT_FIELDS.find((field) => sandboxNames.includes(liveAccount[field]));
  if (shared !== undefined) {
    refuse(
      ["live", "account", shared],
      "shares an environment variable name with the sandbox account: give each account its own names",
    );
  }
  return config;
}

/** Checks the block as the config file holds it. Every refusal names the field and never repeats a value. */
export function checkOrders(raw: unknown): OrdersResult {
  const card = cardIssue(raw, []);
  if (card !== null) return { ok: false, issue: card };
  try {
    const fields = fieldsOf(raw, [], TOP_FIELDS, []);
    if (fields.sandbox === undefined && fields.live === undefined) {
      refuse([], "needs a sandbox block, a live block or both");
    }
    const sandbox = fields.sandbox === undefined ? undefined : parseSandbox(fields.sandbox);
    const live = fields.live === undefined ? undefined : parseLive(fields.live);
    return { ok: true, value: crossCheck({ sandbox, live }) };
  } catch (error) {
    if (error instanceof Refusal) {
      return { ok: false, issue: { path: error.path, message: error.message } };
    }
    throw error;
  }
}
