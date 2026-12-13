import type { Locator, Request } from "playwright";
import type { BrowserSession } from "../browser/session.js";
import type { GatewayFile } from "../pack/schema.js";
import { answerOf, withLimit } from "./answer.js";
import { pickCards, typeCard } from "./card.js";
import { type GatewayProof, type GatewayWatch, proofText } from "./proof.js";
import { methodOf, optionAt, orderControlOf, type PaymentFacts, readPayment } from "./read.js";

/*
 * The one press in Meyar that orders (spec 010, contracts/orders.md "The press", O-S1 to O-S12). It chooses the method,
 * types a published card where a card is the method, reads the page again, writes the order down, and presses once. Every
 * doubt is a stop before the press. The press is pointer down on the order control, a reading again, and pointer up on the
 * control only when the reading is what the page said before. Nothing here is retried, reloaded or navigated.
 */

export interface OrderReading {
  readonly method: string;
  readonly halalas: number;
  readonly lines: readonly string[] | null;
  readonly accountShown: boolean;
}

export interface PlaceRequest {
  /** Created with atPayment "keep", on the page with the payment options. */
  readonly session: BrowserSession;
  readonly method: string;
  readonly expect?: "declined";
  /** Started by the caller before the checkout page was opened. */
  readonly gateways: GatewayWatch;
  readonly gatewayList: readonly GatewayFile[];
  /** The sandbox's mark, or the live store's rule, as the caller gives it. */
  readonly prove: () => Promise<
    { readonly ok: true } | { readonly ok: false; readonly message: string }
  >;
  /** The account that was signed in, or null. */
  readonly user: string | null;
  /** The product lines of the checkout page, read by the caller; null when they could not be read. */
  readonly checkoutLines: readonly string[] | null;
  /** A live store's own limits: a message when one does not hold, or null when all hold. */
  readonly limit?: (facts: OrderReading) => string | null;
  /** Writes the order down before the press. Not ok, or a throw: no press. */
  readonly writeDown: (
    facts: OrderReading,
  ) => { readonly ok: true } | { readonly ok: false; readonly message: string };
  /** How long the store has to answer, default 30000 ms. */
  readonly timeoutMs?: number;
}

export type PlaceStop =
  | "needs_a_person"
  | "declined_needs_a_card"
  | "sandbox_not_proven"
  | "gateway_not_proven"
  | "option_not_found"
  | "option_ambiguous"
  | "no_card"
  | "card_not_typed"
  | "cannot_read"
  | "page_not_as_read"
  | "no_order_control"
  | "limit_refused"
  | "not_written"
  | "control_covered"
  | "changed_at_the_press";

export type Placed =
  | {
      readonly state: "not_placed";
      readonly why: PlaceStop;
      readonly message: string;
      readonly halalas: number | null;
      readonly written: boolean;
    }
  | { readonly state: "placed"; readonly orderNumber: string; readonly halalas: number }
  | { readonly state: "declined"; readonly halalas: number }
  | { readonly state: "unknown"; readonly halalas: number };

/** Methods a person pays by: a wallet or an instalment is never ordered by Meyar. */
const NEEDS_A_PERSON: ReadonlySet<string> = new Set(["apple_pay", "tabby", "tamara"]);
/** Methods that take a card, typed into the gateway's fields. */
const CARD_METHODS: ReadonlySet<string> = new Set(["card", "mada"]);
const GATEWAY_LIMIT_MS = 10_000;
/** The longest one reading of the page may take: a page that does not answer is a page that cannot be read. */
const READ_LIMIT_MS = 10_000;
/** A page has settled when two readings this far apart are the same. */
const SETTLE_MS = 500;
/** What a gateway that has not loaded yet looks like: these are asked again; every other refusal stands at once. */
const NOT_LOADED_YET: ReadonlySet<string> = new Set(["no_gateway", "no_test_key", "cannot_read"]);
const DEFAULT_TIMEOUT_MS = 30_000;
/** Where the pointer is let go when the press is called off: the corner of the page, which no order control covers. */
const CORNER = { x: 1, y: 1 } as const;

const MESSAGES: Readonly<Record<PlaceStop, string>> = {
  needs_a_person:
    "A wallet or an instalment method needs a person to pay, so Meyar places no order with it. Hand the order over to a person instead.",
  declined_needs_a_card:
    "Only a card can be expected to be declined, so nothing was chosen or pressed. Use `expect: declined` with the method card or mada.",
  sandbox_not_proven:
    "The store could not be proven a sandbox just before the order, so no order was placed.",
  gateway_not_proven:
    "The payment gateway could not be proven a test gateway just before the order, so no card was chosen or typed. Run meyar orders check.",
  option_not_found:
    "The payment page shows no option for the method the journey names, so nothing was chosen or pressed. Check the options the store offers.",
  option_ambiguous:
    "The payment page shows two options for the method the journey names, so nothing was chosen. Leave one option for that method in the store.",
  no_card:
    "gateways.yaml lists no published card for this gateway with the result asked for, so no card was typed. Add one, with its source and date.",
  card_not_typed: "The card could not be typed into the gateway's fields, so nothing was pressed.",
  cannot_read:
    "The payment page could not be read, so nothing was pressed. Run again; if it keeps failing, open the page in a browser.",
  page_not_as_read:
    "The payment page is not as it was read before the press (its total, method, account, products or order control differ), so nothing was pressed.",
  no_order_control:
    "The order control could not be found on the page just before the press, so nothing was pressed.",
  limit_refused: "The store's limits do not hold for this order, so nothing was pressed.",
  not_written: "The order could not be written down, so nothing was pressed.",
  control_covered:
    "Another element covers the order control, so nothing was pressed. Remove the covering element from the store's page.",
  changed_at_the_press:
    "The page changed as the order control was pressed (its total, method, account or products), so the press was called off and nothing was sent to the store. Check what the store changes at the press.",
};

/** Progress of one call: what must be known to say what happened. */
interface Progress {
  halalas: number | null;
  written: boolean;
  pointerDown: boolean;
}

/** The reading a press is judged by: what the wanted method's page says, once it is read and found to be as it should be. */
interface Picked {
  readonly halalas: number;
  readonly label: string;
  readonly lines: readonly string[] | null;
  readonly accountShown: boolean;
}

function notPlaced(progress: Progress, why: PlaceStop, message: string = MESSAGES[why]): Placed {
  return {
    state: "not_placed",
    why,
    message,
    halalas: progress.halalas,
    written: progress.written,
  };
}

/** The product lines are the same when both are missing, or both are the same list. */
function sameLines(a: readonly string[] | null, b: readonly string[] | null): boolean {
  if (a === null || b === null) return a === b;
  return a.length === b.length && a.every((line, index) => line === b[index]);
}

/**
 * The picked reading of a page for the method: one option for it, the one selected, a total, one account, and one enabled
 * order control. Null when any of that is not so.
 */
function pickedOf(facts: PaymentFacts, method: string): Picked | null {
  const wanted = facts.options.filter((option) => methodOf(option.label) === method);
  const selected = facts.options.filter((option) => option.selected);
  const [only] = wanted;
  const [chosen] = selected;
  if (wanted.length !== 1 || selected.length !== 1 || only === undefined) return null;
  if (chosen === undefined || chosen.index !== only.index) return null;
  const total = facts.total;
  const control = facts.orderControl;
  if (!total.ok || !control.ok || facts.otherAccount) return null;
  return {
    halalas: total.halalas,
    label: control.label,
    lines: facts.lines,
    accountShown: facts.accountShown,
  };
}

function readingOf(picked: Picked, method: string): OrderReading {
  return {
    method,
    halalas: picked.halalas,
    lines: picked.lines,
    accountShown: picked.accountShown,
  };
}

function sleep(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

/** One reading of the payment page, or null when the page gives none in time. */
function readWithin(request: PlaceRequest): Promise<PaymentFacts | null> {
  return withLimit(readPayment(request.session.page, { user: request.user }), READ_LIMIT_MS, null);
}

/**
 * The page after a choice, once it stands still: a store may add a fee for the method, or load the gateway's form. Null
 * when it never does.
 */
async function settledReading(
  request: PlaceRequest,
  limitMs: number,
): Promise<PaymentFacts | null> {
  const deadline = Date.now() + limitMs;
  let before = await readWithin(request);
  while (Date.now() < deadline) {
    await sleep(SETTLE_MS);
    const now = await readWithin(request);
    if (now !== null && JSON.stringify(now) === JSON.stringify(before)) return now;
    before = now;
  }
  return null;
}

/**
 * The gateway's proof. Many stores load the gateway only when its method is chosen, so a gateway that is not there yet is
 * asked for again until the time is up. A live key, two gateways or keys that differ are refused at once.
 */
async function gatewayWithin(gateways: GatewayWatch, limitMs: number): Promise<GatewayProof> {
  const deadline = Date.now() + limitMs;
  // The last answer that was read stands when the time ends: a try with no time left says nothing about the gateway.
  let last: GatewayProof = { ok: false, why: "cannot_read", gateway: null };
  for (;;) {
    const proof: GatewayProof = await withLimit(gateways.prove(), deadline - Date.now(), last);
    if (proof.ok || !NOT_LOADED_YET.has(proof.why) || Date.now() >= deadline) return proof;
    last = proof;
    await sleep(Math.min(SETTLE_MS, Math.max(0, deadline - Date.now())));
  }
}

/**
 * Watches for what an order looks like on the wire: a request that sends something to the store's own site or to a listed
 * gateway, or that opens another page. A store may order as the pointer goes down, and then the press was not called off.
 */
function watchForSending(request: PlaceRequest): { seen(): boolean; stop(): void } {
  const { page, scope } = request.session;
  const gatewayHosts = new Set(request.gatewayList.flatMap((gateway) => gateway.evidence.hosts));
  let sent = false;
  const onRequest = (made: Request): void => {
    try {
      const reads = made.method() === "GET" || made.method() === "HEAD";
      const opensPage = made.isNavigationRequest() && made.frame() === page.mainFrame();
      const known =
        scope.allows(made.url()) || gatewayHosts.has(new URL(made.url()).hostname.toLowerCase());
      if (opensPage || (!reads && known)) sent = true;
    } catch {
      // A request that cannot be read may be the order.
      sent = true;
    }
  };
  page.on("request", onRequest);
  return { seen: () => sent, stop: () => page.off("request", onRequest) };
}

/** True when what is on top at the point is the order control, or something inside it. Reads only. */
function isOnTop(element: Element, point: { readonly x: number; readonly y: number }): boolean {
  const top = document.elementFromPoint(point.x, point.y);
  return top !== null && (top === element || element.contains(top));
}

/** The middle of the control, or null when it has no box or something else lies on it there. */
async function middleOf(control: Locator): Promise<{ x: number; y: number } | null> {
  const box = await control.boundingBox();
  if (box === null) return null;
  const point = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  return (await control.evaluate(isOnTop, point)) ? point : null;
}

/** The pointer is let go away from the control: nothing is pressed. */
async function releaseOff(page: BrowserSession["page"]): Promise<void> {
  await page.mouse.move(CORNER.x, CORNER.y);
  await page.mouse.up();
}

/**
 * Places one order, or says why not. Each stop before the pointer goes down is `not_placed`, with `written` saying whether
 * the order was written down. After it goes down the answer is `placed`, `declined` or `unknown`, and never a second press.
 */
export async function placeOrder(request: PlaceRequest): Promise<Placed> {
  const progress: Progress = { halalas: null, written: false, pointerDown: false };
  try {
    return await run(request, progress);
  } catch {
    // The browser library's error text is dropped: it can hold a typed value.
    if (progress.pointerDown) return { state: "unknown", halalas: progress.halalas ?? 0 };
    return notPlaced(progress, "cannot_read");
  }
}

async function run(request: PlaceRequest, progress: Progress): Promise<Placed> {
  const { session, method } = request;
  const page = session.page;
  const timeoutMs = request.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  if (NEEDS_A_PERSON.has(method)) return notPlaced(progress, "needs_a_person");

  const card = CARD_METHODS.has(method);
  if (request.expect === "declined" && !card) return notPlaced(progress, "declined_needs_a_card");
  const limitMs = Math.min(timeoutMs, GATEWAY_LIMIT_MS);

  // 1. The sandbox's mark, before anything is chosen.
  const mark = await request.prove();
  if (!mark.ok) return notPlaced(progress, "sandbox_not_proven", mark.message);

  // 2. One option for the method, chosen. For a card: the gateway's proof before the first character, then the card.
  const first = await readWithin(request);
  if (first === null) return notPlaced(progress, "cannot_read");
  const options = first.options.filter((option) => methodOf(option.label) === method);
  const [option] = options;
  if (options.length === 0 || option === undefined) return notPlaced(progress, "option_not_found");
  if (options.length > 1) return notPlaced(progress, "option_ambiguous");
  const chosen = await optionAt(page, option.index);
  if (chosen === null) return notPlaced(progress, "option_not_found");
  await chosen.click({ timeout: timeoutMs });
  let gateway: GatewayFile | null = null;
  if (card) {
    const proof = await gatewayWithin(request.gateways, limitMs);
    if (!proof.ok) {
      return notPlaced(progress, "gateway_not_proven", proofText(proof.why, proof.gateway));
    }
    if (!request.gatewayList.some((listed) => listed.id === proof.gateway.id)) {
      return notPlaced(progress, "gateway_not_proven");
    }
    gateway = proof.gateway;
    const pick = pickCards(gateway, { method, expect: request.expect ?? "succeeds" });
    if (pick === null) return notPlaced(progress, "no_card");
    const typed = await typeCard(page, gateway, pick, limitMs);
    if (!typed.ok) return notPlaced(progress, "card_not_typed", typed.message);
  }

  // 3. The page as it stands with the method chosen (its total may hold a fee for it), the proofs again, and the limits.
  const second = await settledReading(request, READ_LIMIT_MS);
  const picked = second === null ? null : pickedOf(second, method);
  if (picked === null) return notPlaced(progress, "page_not_as_read");
  progress.halalas = picked.halalas;
  if (picked.lines !== null && request.checkoutLines !== null) {
    if (!sameLines(picked.lines, request.checkoutLines)) {
      return notPlaced(progress, "page_not_as_read");
    }
  }
  const proveAgain = await request.prove();
  if (!proveAgain.ok) return notPlaced(progress, "sandbox_not_proven", proveAgain.message);
  if (gateway !== null) {
    const proof = await gatewayWithin(request.gateways, limitMs);
    if (!proof.ok) {
      return notPlaced(progress, "gateway_not_proven", proofText(proof.why, proof.gateway));
    }
    if (proof.gateway.id !== gateway.id) return notPlaced(progress, "gateway_not_proven");
  }
  const limitAtB = request.limit?.(readingOf(picked, method)) ?? null;
  if (limitAtB !== null) return notPlaced(progress, "limit_refused", limitAtB);
  const control = await orderControlOf(page);
  if (control === null) return notPlaced(progress, "no_order_control");
  await control.scrollIntoViewIfNeeded({ timeout: timeoutMs });
  const point = await middleOf(control);
  if (point === null) return notPlaced(progress, "control_covered");

  // 4. Written down before the press, so that a crash after this counts.
  try {
    const written = request.writeDown(readingOf(picked, method));
    if (!written.ok) return notPlaced(progress, "not_written", written.message);
  } catch {
    return notPlaced(progress, "not_written");
  }
  progress.written = true;

  // 5. The press: the pointer on the control, down, reading C, and up only when C says what was written down.
  await page.mouse.move(point.x, point.y);
  if (!(await control.evaluate(isOnTop, point))) return notPlaced(progress, "control_covered");
  const address = page.url();
  const sending = watchForSending(request);
  try {
    progress.pointerDown = true;
    await page.mouse.down();
    const readC = await readWithin(request);
    const pickedC = readC === null ? null : pickedOf(readC, method);
    const same =
      pickedC !== null &&
      pickedC.halalas === picked.halalas &&
      pickedC.label === picked.label &&
      pickedC.accountShown === picked.accountShown &&
      sameLines(pickedC.lines, picked.lines);
    const limitAtC = same ? (request.limit?.(readingOf(pickedC, method)) ?? null) : null;
    if (!same || limitAtC !== null) {
      await releaseOff(page);
      await sleep(SETTLE_MS);
      // The store may have ordered as the pointer went down. Then nobody can say that nothing was ordered.
      if (readC === null || sending.seen() || page.url() !== address) {
        return { state: "unknown", halalas: picked.halalas };
      }
      return notPlaced(
        progress,
        same ? "limit_refused" : "changed_at_the_press",
        limitAtC ?? MESSAGES.changed_at_the_press,
      );
    }
    await page.mouse.up();
  } finally {
    sending.stop();
  }

  // 6. The answer. From here on the state is never not_placed.
  const answer = await answerOf(session, timeoutMs);
  if (answer.state === "placed") {
    return { state: "placed", orderNumber: answer.orderNumber, halalas: picked.halalas };
  }
  if (answer.state === "declined") return { state: "declined", halalas: picked.halalas };
  return { state: "unknown", halalas: picked.halalas };
}
