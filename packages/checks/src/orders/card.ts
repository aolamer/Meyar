import type { Frame, Locator, Page } from "playwright";
import type { GatewayFile } from "../pack/schema.js";

/*
 * The only place that types a card into a page (spec 010, FR-076, O-S3 and O-S4). A card comes from a gateway's own list
 * in gateways.yaml, with its source and date, and nothing else: `pickCards` is the one way to make a `PickedCard`, and
 * `typeCard` takes nothing else. Every check runs before the first character; the values are never read back, and no
 * error text names one. Sign-in is the only other file in orders/ that types (see the test that lists them).
 */

type Card = GatewayFile["cards"][number];

/** The one key that makes a PickedCard: only this module holds it, so no other code can make one. */
const MINT = Symbol("pickCards");
/** The values of each picked card, kept here and nowhere a caller can read them. */
const VALUES = new WeakMap<PickedCard, Card>();

/** A card of a gateway's list that `pickCards` chose. Built only by `pickCards`; the number is read only by `typeCard`. */
export class PickedCard {
  readonly gateway: string;

  constructor(mint: symbol, gateway: string, card: Card) {
    if (mint !== MINT) throw new Error("A card is picked with pickCards, from a gateway's list.");
    this.gateway = gateway;
    VALUES.set(this, card);
  }
}

export interface PickOptions {
  /** The method the journey chose: `mada` takes the mada cards, `card` the others. */
  readonly method: string;
  /** Whether the store should decline the card or accept it. */
  readonly expect: "declined" | "succeeds";
}

/** A card that asks for no 3-D Secure code is preferred to one that may; one that says yes is never picked. */
const THREE_D_RANK: Readonly<Record<Card["three_d_secure"], number>> = {
  no: 0,
  not_said: 1,
  yes: 2,
};

/** The first card of the gateway's list that fits, or null. Only published cards (the schema forces it) are considered. */
export function pickCards(gateway: GatewayFile, options: PickOptions): PickedCard | null {
  const brandFits = (card: Card): boolean =>
    options.method === "mada" ? card.brand === "mada" : card.brand !== "mada";
  const fitting = gateway.cards
    .filter(
      (card) =>
        card.published === true &&
        card.result === options.expect &&
        card.three_d_secure !== "yes" &&
        brandFits(card),
    )
    .sort((a, b) => THREE_D_RANK[a.three_d_secure] - THREE_D_RANK[b.three_d_secure]);
  const [first] = fitting;
  return first === undefined ? null : new PickedCard(MINT, gateway.id, first);
}

export type TypeStop =
  | "no_fields"
  | "two_places"
  | "not_usable"
  | "not_empty"
  | "not_finished"
  | "cannot_read";
export type TypeResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly why: TypeStop; readonly message: string };

const FIELDS = {
  number: '[autocomplete="cc-number"]',
  expiry: '[autocomplete="cc-exp"]',
  code: '[autocomplete="cc-csc"]',
} as const;
const DEFAULT_CODE = "123";
const AMEX_CODE = "1234";
const DEFAULT_MONTH = "12";
const POLL_MS = 250;

const MESSAGES: Readonly<Record<TypeStop, string>> = {
  no_fields:
    "The card fields were not found in the store's page or in one frame of the gateway, so no card was typed. " +
    "Check that the payment page shows the gateway's card fields with their autocomplete names.",
  two_places:
    "The card fields are in two places, so no card was typed. Keep one set of card fields on the payment page.",
  not_usable:
    "A card field is hidden, disabled or not all three in one place, so no card was typed. " +
    "Check that the three card fields are shown and can be used.",
  not_empty:
    "A card field already holds a value, so no card was typed. The sandbox's payment page must start with empty card fields.",
  not_finished:
    "The card fields did not take the whole card, so nothing was pressed. Run again; if it keeps failing, open the payment page in a browser.",
  cannot_read:
    "The card fields could not be read, so no card was typed. Run again; if it keeps failing, open the payment page in a browser.",
};

/** The expiry: the card's own, else the month and the year after next, as MM/YY. */
function expiryOf(card: Card): string {
  if (card.expiry !== undefined) return card.expiry;
  const year = (new Date().getUTCFullYear() + 2) % 100;
  return `${DEFAULT_MONTH}/${String(year).padStart(2, "0")}`;
}

/** The code: the card's own, else 123, or 1234 for American Express. */
function codeOf(card: Card): string {
  if (card.cvc !== undefined) return card.cvc;
  return card.brand === "american_express" ? AMEX_CODE : DEFAULT_CODE;
}

/** The frames whose host is the gateway's, by its evidence. The store's own page is the main frame. */
function gatewayFrames(page: Page, gateway: GatewayFile): Frame[] {
  const hosts = new Set<string>(gateway.evidence.hosts);
  if (gateway.evidence.frame !== null) hosts.add(gateway.evidence.frame.host);
  return page.frames().filter((frame) => {
    if (frame === page.mainFrame()) return false;
    try {
      return hosts.has(new URL(frame.url()).hostname.toLowerCase());
    } catch {
      return false;
    }
  });
}

/** Counts the three fields in one document. */
async function countsIn(document: Frame): Promise<Record<keyof typeof FIELDS, number>> {
  return {
    number: await document.locator(FIELDS.number).count(),
    expiry: await document.locator(FIELDS.expiry).count(),
    code: await document.locator(FIELDS.code).count(),
  };
}

/** Finds the one document that holds the card fields, or says why it cannot. */
async function fieldsDocument(
  page: Page,
  gateway: GatewayFile,
): Promise<{ ok: true; document: Frame } | { ok: false; why: TypeStop }> {
  const documents = [page.mainFrame(), ...gatewayFrames(page, gateway)];
  const holders: Frame[] = [];
  for (const document of documents) {
    const counts = await countsIn(document);
    if (counts.number + counts.expiry + counts.code > 0) holders.push(document);
  }
  const [only] = holders;
  if (holders.length === 0 || only === undefined) return { ok: false, why: "no_fields" };
  if (holders.length > 1) return { ok: false, why: "two_places" };
  const counts = await countsIn(only);
  if (counts.number + counts.expiry + counts.code !== 3) return { ok: false, why: "no_fields" };
  if (counts.number !== 1 || counts.expiry !== 1 || counts.code !== 1) {
    return { ok: false, why: "two_places" };
  }
  return { ok: true, document: only };
}

/** Each field must be shown, enabled and empty. Reads only. */
async function fieldsUsable(document: Frame): Promise<TypeStop | null> {
  for (const selector of Object.values(FIELDS)) {
    const field: Locator = document.locator(selector);
    if (!(await field.isVisible()) || !(await field.isEnabled())) return "not_usable";
    if ((await field.inputValue()) !== "") return "not_empty";
  }
  return null;
}

/** The one document with the three fields, each ready to be typed into; or why not. */
async function usableFields(
  page: Page,
  gateway: GatewayFile,
): Promise<{ ok: true; document: Frame } | { ok: false; why: TypeStop }> {
  const found = await fieldsDocument(page, gateway);
  if (!found.ok) return found;
  const why = await fieldsUsable(found.document);
  return why === null ? found : { ok: false, why };
}

/**
 * Types the card into the card fields of the store's page or of one frame of the gateway, after every check. A refusal
 * comes before the first character. The values are not read back.
 */
export async function typeCard(
  page: Page,
  gateway: GatewayFile,
  card: PickedCard,
  timeoutMs: number,
): Promise<TypeResult> {
  const refuse = (why: TypeStop): TypeResult => ({ ok: false, why, message: MESSAGES[why] });
  const values = VALUES.get(card);
  if (values === undefined || card.gateway !== gateway.id) return refuse("cannot_read");
  let typing = false;
  try {
    // A gateway's form may still be loading: no fields, or not usable yet, is looked at again until the time is up.
    const deadline = Date.now() + timeoutMs;
    let found = await usableFields(page, gateway);
    while (
      !found.ok &&
      (found.why === "no_fields" || found.why === "not_usable") &&
      Date.now() < deadline
    ) {
      await new Promise((resolve) => setTimeout(resolve, POLL_MS));
      found = await usableFields(page, gateway);
    }
    if (!found.ok) return refuse(found.why);
    typing = true;
    const fields = found.document;
    await fields.locator(FIELDS.number).fill(values.number, { timeout: timeoutMs });
    await fields.locator(FIELDS.expiry).fill(expiryOf(values), { timeout: timeoutMs });
    await fields.locator(FIELDS.code).fill(codeOf(values), { timeout: timeoutMs });
    return { ok: true };
  } catch {
    // The library's error text can hold a typed value: it is dropped here.
    return refuse(typing ? "not_finished" : "cannot_read");
  }
}
