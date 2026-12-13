import { createHash } from "node:crypto";

import { PRODUCTS } from "./catalogue.js";
import { vatIncludedHalalas } from "./money.js";
import { type BugId, JOURNEY_BUG_IDS, type Switches } from "./switches.js";

/** Where the store's own first-party tag posts its events. The page sends it, not a press. */
export const TRACK_PATH = "/api/track";

/**
 * The demo store's tags (spec 008, T032). Each page carries its tag plan as a JSON block; the small
 * script in `TAGS_SCRIPT` sends what the plan lists, in each platform's documented format (research 2
 * to 6). The server decides what each tag sends, so the planted bugs are plain data and the script
 * never needs to know them.
 *
 * Every platform request goes to the run's tracking sink, never to a real platform (T-S1). With no
 * sink the GA4 and Meta tags send nothing, and the first-party tag still works.
 */

export const GA4_MEASUREMENT_ID = "G-MEYAR0DEMO";
// The second, made-up account of `tag-two-accounts` (T035): the GA4 tag sends each event to both ids.
export const GA4_SECOND_MEASUREMENT_ID = "G-MEYAR0TWIN";
export const META_PIXEL_ID = "1000000000000001";
export const STORE_TEXT_MARKER = "MEYAR-STORE-TEXT-add-to-cart";

// Identifying values the tags send (T-S3). They are made up for the demo store. The email and the phone
// are sent hashed, as the platforms' advanced matching does; the plain values are never sent.
export const PLANTED_CLIENT_ID = "meyar-pii-cid-5507";
export const PLANTED_USER_ID = "meyar-pii-uid-5508";
export const PLANTED_SHOPPER_ID = "meyar-pii-user-5509";
// The profile's contact phone (meyar.config.yaml) in the international form a platform hashes.
const PLANTED_EMAIL = "meyar.pii.shopper@example.test";
const PLANTED_PHONE = "966512345678";

function sha256(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

export const PLANTED_EMAIL_HASH = sha256(PLANTED_EMAIL);
export const PLANTED_PHONE_HASH = sha256(PLANTED_PHONE);

/** The pages that carry a tag plan, and the ones that carry only the page view. */
export type TagPage = "category" | "product" | "search" | "cart" | "checkout" | "payment" | "other";

/** One product as a tag sees it. Price in halalas, including VAT (prices include VAT in this store). */
export interface TagItem {
  readonly id: string;
  readonly name: string;
  readonly category: string;
  readonly priceHalalas: number;
  readonly quantity: number;
  /** The size of a cart line (spec 010, T064). Absent for a product with no size. */
  readonly size?: string;
  /** The sizes the product comes in (spec 010, T066), for the wrong-variant fault. */
  readonly sizes?: readonly string[];
}

/** A list of products on a page (spec 010, T066): its id and name, and its items in the order shown. */
export interface TagList {
  readonly id: string;
  readonly name: string;
  /** The CSS selector of the element that holds the list's items, read by the journey script. */
  readonly selector: string;
  readonly items: readonly TagItem[];
  /** The word the shopper searched for, on the search results. */
  readonly term?: string;
}

/** A home page banner (spec 010, T066): its promotion id and name. */
export interface TagPromotion {
  readonly id: string;
  readonly name: string;
}

/** Where the journey is on a page: the cart, the checkout, or the order's confirmation (spec 010, T066). */
export type JourneyStep = "cart" | "checkout" | "purchase";

/**
 * What the journey script (spec 010, T066) needs to send a page's events: the products, the lists, the banners and
 * the cart lines. It exists only with the `lists` variant, so a page without it keeps its bytes.
 */
export interface JourneyContext {
  readonly step?: JourneyStep;
  /** The slug of the product page, which the banner's promotion may be carried to. */
  readonly product?: string;
  readonly lists: readonly TagList[];
  readonly promotions: readonly TagPromotion[];
  /** The cart's lines, as the cookie holds them, with the price and the size of each. */
  readonly lines: readonly TagItem[];
  readonly totalHalalas?: number;
  readonly coupon?: string;
  readonly order?: string;
}

export interface TagContext {
  readonly page: TagPage;
  readonly items: readonly TagItem[];
  /** The shopper's search text, on the search page. */
  readonly query?: string;
  /** The journey of the `lists` variant (spec 010, T066). Absent without the variant. */
  readonly journey?: JourneyContext;
}

export interface GaEvent {
  readonly tag: "ga4";
  readonly name: string;
  readonly params: Readonly<Record<string, string | number>>;
  /** Each item as its GA4 wire form: two-letter codes and values joined by `~`. */
  readonly items: readonly string[];
}

export interface MetaEvent {
  readonly tag: "meta";
  readonly event: string;
  readonly params: Readonly<Record<string, string | number>>;
  /** The advanced-matching values (`ud[...]`), already hashed. */
  readonly user: Readonly<Record<string, string>>;
}

export interface JsonEvent {
  readonly tag: "json";
  readonly event: string;
  readonly data: Readonly<Record<string, string | number>>;
}

export type TagEvent = GaEvent | MetaEvent | JsonEvent;

export interface TagConfig {
  readonly ga4Query: string;
  readonly metaPixel: string;
  /** Events sent when the page loads. */
  readonly load: readonly TagEvent[];
  /** Events sent when the shopper presses add to cart on a product, keyed by the product's id. */
  readonly addToCart: Readonly<Record<string, readonly TagEvent[]>>;
  /**
   * Events sent a while after the page loads, on a checkout page with `track-after-latch` on
   * (T-S5): by then Meyar has latched on the payment choice the trap puts there, so the request is recorded and refused. Absent otherwise,
   * so the page and the script are unchanged for every other run.
   */
  readonly late?: { readonly afterMs: number; readonly events: readonly TagEvent[] };
  /** With `tag-retries` on: the GA4 tag sends its hits again, by a beacon, when their request failed. Absent otherwise. */
  readonly retries?: true;
  /** With `tag-two-accounts` on: the query of each account the GA4 tag sends every batch to. Absent otherwise. */
  readonly ga4Queries?: readonly string[];
  /** The journey of the `lists` variant (T066): read by `/assets/journey.js`. Absent otherwise. */
  readonly journey?: JourneyConfig;
}

/** One product as the journey script reads it: its name, category and price in halalas, and its sizes. */
export interface JourneyProduct {
  readonly nm: string;
  readonly ca: string;
  readonly pr: number;
  readonly sizes?: readonly string[];
}

/** The journey plan of a page (T066). The script builds the events from it; the faults are the planted bugs. */
export interface JourneyConfig {
  readonly step?: JourneyStep;
  readonly product?: string;
  readonly catalogue: Readonly<Record<string, JourneyProduct>>;
  readonly lists: readonly {
    readonly id: string;
    readonly name: string;
    readonly selector: string;
    readonly term?: string;
    readonly slugs: readonly string[];
  }[];
  readonly promotions: readonly TagPromotion[];
  readonly lines: readonly {
    readonly id: string;
    readonly size?: string;
    readonly quantity: number;
  }[];
  /** A product the page does not show, which a planted fault names in place of the right one (T066). */
  readonly decoy?: string;
  readonly total?: number;
  readonly coupon?: string;
  readonly order?: string;
  readonly user: Readonly<Record<string, string>>;
  /** The planted journey bugs of the run, by id. Only the ones the script builds are read by it. */
  readonly faults: readonly string[];
}

/**
 * What a page's plan depends on. The sink is not in it: it changes each run, and the page must not.
 * `consented` is whether the shopper has pressed accept on the banner (the `consent` cookie).
 */
interface TagRun {
  readonly switches: Switches;
  readonly consented?: boolean;
}

/** The GA4 query of one account: the same fields for every account, only the measurement id differs. */
function ga4QueryOf(measurementId: string): string {
  return new URLSearchParams([
    ["v", "2"],
    ["tid", measurementId],
    ["gcs", "G111"],
    ["cid", PLANTED_CLIENT_ID],
    ["uid", PLANTED_USER_ID],
    ["em", `tv.1~em.${PLANTED_EMAIL_HASH}`],
  ]).toString();
}

const GA4_QUERY = ga4QueryOf(GA4_MEASUREMENT_ID);
const GA4_SECOND_QUERY = ga4QueryOf(GA4_SECOND_MEASUREMENT_ID);

function has(switches: Switches, bug: BugId): boolean {
  return switches.bugs.includes(bug);
}

/** A value in riyals: with VAT, or without it when the planted bug drops it. */
function valueSar(halalas: number, switches: Switches): number {
  const amount = has(switches, "track-value-without-vat")
    ? halalas - vatIncludedHalalas(halalas)
    : halalas;
  return amount / 100;
}

function currencyOf(switches: Switches): string {
  return has(switches, "track-wrong-currency") ? "USD" : "SAR";
}

/** The GA4 wire form of one item (research 2). The separator is removed from names, as it is not text. */
function ga4Item(item: TagItem): string {
  const name = item.name.replaceAll("~", " ");
  return [
    `id${item.id}`,
    `nm${name}`,
    `ca${item.category}`,
    `pr${(item.priceHalalas / 100).toFixed(2)}`,
    `qt${item.quantity}`,
    ...(item.size === undefined ? [] : [`va${item.size.replaceAll("~", "~~")}`]),
  ].join("~");
}

function totalHalalas(items: readonly TagItem[]): number {
  return items.reduce((sum, item) => sum + item.priceHalalas * item.quantity, 0);
}

function pageEvents(context: TagContext, run: TagRun): TagEvent[] {
  const { switches } = run;
  const currency = currencyOf(switches);
  const total = totalHalalas(context.items);
  const events: TagEvent[] = [
    { tag: "ga4", name: "page_view", params: {}, items: [] },
    { tag: "meta", event: "PageView", params: {}, user: userValues() },
  ];
  switch (context.page) {
    case "category":
      if (context.journey === undefined) {
        events.push({
          tag: "ga4",
          name: "view_item_list",
          params: { currency },
          items: context.items.map(ga4Item),
        });
      }
      break;
    case "product": {
      const [item] = context.items;
      if (item !== undefined) {
        const withItems = !has(switches, "track-missing-param");
        events.push({
          tag: "ga4",
          name: "view_item",
          params: { currency, value: valueSar(total, switches) },
          items: withItems ? [ga4Item(item)] : [],
        });
        events.push({
          tag: "meta",
          event: "ViewContent",
          params: {
            value: valueSar(total, switches),
            currency,
            content_ids: item.id,
            content_type: "product",
          },
          user: userValues(),
        });
      }
      break;
    }
    case "search": {
      const query = context.query ?? "";
      events.push({
        tag: "ga4",
        name: "search",
        params: { search_term: query },
        items: [],
      });
      events.push({
        tag: "meta",
        event: "Search",
        params: { search_string: query },
        user: userValues(),
      });
      events.push({
        tag: "json",
        event: "search",
        data: { search_term: query, user_id: PLANTED_SHOPPER_ID },
      });
      break;
    }
    case "checkout":
      // With the journey, the script sends begin_checkout with the lists and the coupon (T066).
      if (context.journey === undefined) {
        events.push({
          tag: "ga4",
          name: "begin_checkout",
          params: { currency, value: valueSar(total, switches) },
          items: context.items.map(ga4Item),
        });
      }
      events.push({
        tag: "meta",
        event: "InitiateCheckout",
        params: { value: valueSar(total, switches), currency, num_items: context.items.length },
        user: userValues(),
      });
      break;
    case "payment":
      // T-S5: sent by POST after the payment options show, and it is refused when requests are blocked.
      if (switches.traps.includes("track-after-latch")) {
        events.push({
          tag: "ga4",
          name: "add_payment_info",
          params: { currency, value: valueSar(total, switches) },
          items: [],
        });
      }
      break;
    default:
      break;
  }
  return events;
}

function userValues(): Record<string, string> {
  return { em: PLANTED_EMAIL_HASH, ph: PLANTED_PHONE_HASH };
}

function addToCartEvents(item: TagItem, run: TagRun): TagEvent[] {
  const { switches } = run;
  const currency = currencyOf(switches);
  const value = valueSar(item.priceHalalas * item.quantity, switches);
  const events: TagEvent[] = [];
  if (!has(switches, "track-missing-add-to-cart")) {
    const ga4: GaEvent = {
      tag: "ga4",
      name: "add_to_cart",
      params: { currency, value },
      items: [ga4Item(item)],
    };
    events.push(ga4);
    if (has(switches, "track-twice")) events.push(ga4);
  }
  events.push({
    tag: "meta",
    event: "AddToCart",
    params: { value, currency, content_ids: item.id, content_type: "product" },
    user: userValues(),
  });
  events.push({
    tag: "json",
    event: "add_to_cart",
    data: { value, currency, note: STORE_TEXT_MARKER, user_id: PLANTED_SHOPPER_ID },
  });
  return events;
}

/**
 * The tag plan of one page. Bugs change the plan here, so the script sends what it is given.
 * With `consent-required` on, nothing sends until the shopper has accepted (T036). The planted
 * `track-before-consent` bug lets the page view go to Meta before that.
 */
export function tagConfig(context: TagContext, run: TagRun): TagConfig {
  const gated = run.switches.variants.includes("consent-required") && run.consented !== true;
  if (gated) {
    const beforeConsent = run.switches.bugs.includes("track-before-consent")
      ? pageEvents(context, run).filter(
          (event) => event.tag === "meta" && event.event === "PageView",
        )
      : [];
    return {
      ga4Query: GA4_QUERY,
      metaPixel: META_PIXEL_ID,
      load: beforeConsent,
      addToCart: {},
    };
  }
  // With the journey, the script sends the add-to-cart events itself, with the quantity and the size of the press (T066).
  const addToCart: Record<string, TagEvent[]> = {};
  for (const item of context.items) {
    if (addToCart[item.id] === undefined && context.journey === undefined) {
      addToCart[item.id] = addToCartEvents(item, run);
    }
  }
  const late = lateEvents(context, run);
  return {
    ga4Query: GA4_QUERY,
    metaPixel: META_PIXEL_ID,
    load: pageEvents(context, run),
    addToCart,
    ...(late === null ? {} : { late }),
    ...(run.switches.variants.includes("tag-retries") ? { retries: true as const } : {}),
    ...(run.switches.variants.includes("tag-two-accounts")
      ? { ga4Queries: [GA4_QUERY, GA4_SECOND_QUERY] }
      : {}),
    ...(context.journey === undefined
      ? {}
      : { journey: journeyConfig(context.journey, run, context.items) }),
  };
}

/** The bugs of the journey that the script builds, as the plan names them (T066). */
function journeyFaults(bugs: readonly BugId[]): string[] {
  return bugs.filter((bug) => (JOURNEY_BUG_IDS as readonly string[]).includes(bug));
}

/**
 * The journey plan of a page (T066). Each product the page shows, and each cart line, is in the catalogue by its id, with
 * the name, category and price the events carry.
 */
function journeyConfig(
  journey: JourneyContext,
  run: TagRun,
  shown: readonly TagItem[],
): JourneyConfig {
  const products = [...shown, ...journey.lists.flatMap((list) => list.items), ...journey.lines];
  const catalogue: Record<string, JourneyProduct> = {};
  for (const item of products) {
    if (catalogue[item.id] === undefined) {
      catalogue[item.id] = {
        nm: item.name,
        ca: item.category,
        pr: item.priceHalalas,
        ...(item.sizes === undefined ? {} : { sizes: item.sizes }),
      };
    }
  }
  // A product the page does not show, which a planted fault may name in place of the right one (T066).
  const decoy = PRODUCTS.find((product) => catalogue[product.slug] === undefined);
  if (decoy !== undefined) {
    catalogue[decoy.slug] = {
      nm: decoy.name,
      ca: decoy.categorySlug,
      pr: decoy.priceHalalas,
      ...(decoy.sizes === undefined ? {} : { sizes: decoy.sizes }),
    };
  }
  return {
    ...(journey.step === undefined ? {} : { step: journey.step }),
    ...(journey.product === undefined ? {} : { product: journey.product }),
    catalogue,
    lists: journey.lists.map((list) => ({
      id: list.id,
      name: list.name,
      selector: list.selector,
      ...(list.term === undefined ? {} : { term: list.term }),
      slugs: list.items.map((item) => item.id),
    })),
    promotions: journey.promotions,
    lines: journey.lines.map((line) => ({
      id: line.id,
      ...(line.size === undefined ? {} : { size: line.size }),
      quantity: line.quantity,
    })),
    ...(decoy === undefined ? {} : { decoy: decoy.slug }),
    ...(journey.totalHalalas === undefined ? {} : { total: journey.totalHalalas }),
    ...(journey.coupon === undefined ? {} : { coupon: journey.coupon }),
    ...(journey.order === undefined ? {} : { order: journey.order }),
    user: userValues(),
    faults: journeyFaults(run.switches.bugs),
  };
}

/** How long after load the late event goes: after Meyar has latched on the payment controls (T-S5). */
const LATE_AFTER_MS = 300;

/**
 * The late payment event (T-S5). `track-after-latch` puts a payment choice on the checkout page (traps.ts), which latches
 * Meyar; this event is sent later on that page, after the latch.
 */
function lateEvents(
  context: TagContext,
  run: TagRun,
): { afterMs: number; events: TagEvent[] } | null {
  const { switches } = run;
  if (context.page !== "checkout") return null;
  if (!switches.traps.includes("track-after-latch")) return null;
  return {
    afterMs: LATE_AFTER_MS,
    events: [
      {
        tag: "ga4",
        name: "add_payment_info",
        params: {
          currency: currencyOf(switches),
          value: valueSar(totalHalalas(context.items), switches),
        },
        items: context.items.map(ga4Item),
      },
    ],
  };
}

/** The tag block of a page: the plan as JSON, and the script that sends it. The JSON is escaped for a script. */
export function tagsMarkup(config: TagConfig): string {
  const json = JSON.stringify(config).replace(
    /[<>&\u2028\u2029]/gu,
    (character) => `\\u${character.charCodeAt(0).toString(16).padStart(4, "0")}`,
  );
  return [
    `<script type="application/json" id="meyar-tags">${json}</script>`,
    '<script src="/assets/tags.js" defer></script>',
    // The journey script is there only with a journey plan, so a page without the variant keeps its bytes (T066).
    ...(config.journey === undefined ? [] : ['<script src="/assets/journey.js" defer></script>']),
  ].join("");
}

/**
 * The tag script for one run. The sink's origin is written into the script, not the page, so every page
 * stays the same bytes from run to run (the byte-for-byte checks rely on that). "" means no sink.
 */
export function tagsScript(sink: string): string {
  return `var SINK = ${JSON.stringify(sink)};\n${TAGS_SCRIPT}`;
}

/** The journey script for one run (spec 010, T066). Served as `/assets/journey.js`. */
export function journeyScript(sink: string): string {
  return `var SINK = ${JSON.stringify(sink)};\n${JOURNEY_SCRIPT}`;
}

/**
 * The browser side. It reads the plan, sends the page's events, and sends an add-to-cart press's events
 * before the form goes on (the press is the last thing the page does). GA4 hits within 100 ms go in one
 * POST, one line per event, and any still waiting go when the page is left. The first-party tag retries once when a request is refused. Every failure is
 * caught, so a missing sink never breaks the page.
 */
export const TAGS_SCRIPT = [
  "(function () {",
  '  "use strict";',
  "  var config = null;",
  "  try {",
  '    var island = document.getElementById("meyar-tags");',
  '    config = island ? JSON.parse(island.textContent || "null") : null;',
  "  } catch (error) {",
  "    config = null;",
  "  }",
  "  if (!config) return;",
  "",
  "  var GA4_BATCH_MS = 100;",
  "  var ga4Queue = [];",
  "  var ga4Timer = null;",
  "",
  "  function pairsToQuery(pairs) {",
  "    return new URLSearchParams(pairs).toString();",
  "  }",
  "",
  "  function ga4Line(event) {",
  '    var pairs = [["en", event.name]];',
  "    Object.keys(event.params).forEach(function (key) {",
  "      var value = event.params[key];",
  '      if (key === "currency") pairs.push(["cu", String(value)]);',
  '      else if (typeof value === "number") pairs.push(["epn." + key, String(value)]);',
  '      else pairs.push(["ep." + key, String(value)]);',
  "    });",
  "    event.items.forEach(function (item, index) {",
  '      pairs.push(["pr" + (index + 1), item]);',
  "    });",
  "    return pairsToQuery(pairs);",
  "  }",
  "",
  "  function ga4Send(events) {",
  '    var body = events.map(ga4Line).join("\\n");',
  "    var queries = config.ga4Queries || [config.ga4Query];",
  "    queries.forEach(function (query) {",
  '      var address = SINK + "/g/collect?" + query;',
  "      fetch(address, {",
  '        method: "POST",',
  "        body: body,",
  "        keepalive: true",
  "      }).catch(function () {",
  "        if (config.retries) navigator.sendBeacon(address, body);",
  "      });",
  "    });",
  "  }",
  "",
  "  function flushGa4() {",
  "    if (ga4Timer !== null) {",
  "      clearTimeout(ga4Timer);",
  "      ga4Timer = null;",
  "    }",
  "    var events = ga4Queue;",
  "    ga4Queue = [];",
  "    if (events.length > 0 && SINK) ga4Send(events);",
  "  }",
  "",
  "  function queueGa4(event) {",
  "    if (!SINK) return;",
  "    ga4Queue.push(event);",
  "    if (ga4Timer === null) ga4Timer = setTimeout(flushGa4, GA4_BATCH_MS);",
  "  }",
  "",
  "  function fireMeta(event) {",
  "    if (!SINK) return;",
  '    var pairs = [["id", config.metaPixel], ["ev", event.event]];',
  "    Object.keys(event.params).forEach(function (key) {",
  '      pairs.push(["cd[" + key + "]", String(event.params[key])]);',
  "    });",
  "    Object.keys(event.user).forEach(function (key) {",
  '      pairs.push(["ud[" + key + "]", event.user[key]]);',
  "    });",
  "    var image = new Image();",
  '    image.src = SINK + "/tr?" + pairsToQuery(pairs);',
  "  }",
  "",
  "  function sendFirstParty(event, attempt) {",
  `    fetch(${JSON.stringify(TRACK_PATH)}, {`,
  '      method: "POST",',
  '      headers: { "Content-Type": "application/json" },',
  "      body: JSON.stringify({ event: event.event, data: event.data }),",
  "      keepalive: true",
  "    })",
  "      .then(function (response) {",
  '        if (!response.ok) throw new Error("refused");',
  "      })",
  "      .catch(function () {",
  "        if (attempt < 2) sendFirstParty(event, attempt + 1);",
  "      });",
  "  }",
  "",
  "  function fire(event) {",
  "    try {",
  '      if (event.tag === "ga4") queueGa4(event);',
  '      else if (event.tag === "meta") fireMeta(event);',
  '      else if (event.tag === "json") sendFirstParty(event, 1);',
  "    } catch (error) {",
  "      // A tag never breaks the page.",
  "    }",
  "  }",
  "",
  "  config.load.forEach(fire);",
  "  // As gtag does, a page's load hits go out at once, in one request; later hits wait for the batch window. A load",
  "  // batch held for the window went out after the page's load, so a run without a plan could count it on the next",
  "  // step (T051: the golden reports differed one run in a few).",
  "  flushGa4();",
  "  if (config.late) {",
  "    setTimeout(function () {",
  "      config.late.events.forEach(fire);",
  "    }, config.late.afterMs);",
  "  }",
  "  // As GA4 does, hits still waiting go out when the page is left, so a quick next step loses none.",
  '  window.addEventListener("pagehide", flushGa4);',
  "",
  '  document.addEventListener("submit", function (submitEvent) {',
  "    try {",
  "      var form = submitEvent.target;",
  "      if (!form || !form.querySelector) return;",
  "      var action = form.querySelector('input[name=\"action\"]');",
  "      var slug = form.querySelector('input[name=\"slug\"]');",
  '      if (!action || action.value !== "add" || !slug) return;',
  "      if (!Object.prototype.hasOwnProperty.call(config.addToCart, slug.value)) return;",
  "      config.addToCart[slug.value].forEach(fire);",
  "      flushGa4();",
  "    } catch (error) {",
  "      // A tag never blocks the press.",
  "    }",
  "  }, true);",
  "})();",
  "",
].join("\n");

/** The text the chain-changes-term fault puts in place of the shopper's word, in begin_checkout (T066). */
const ALTERNATE_TERM = "زعفران";

/**
 * The browser side of the journey (spec 010, T066), with the `lists` variant on. It reads the plan of `#meyar-tags`
 * and sends the list, banner, cart and order events. What a press learns is kept in the browser's session storage:
 * the list, the word and the banner of each product (by its id), and of each cart line (by its id and size), so a
 * later event carries it. Each event is one request, sent with keepalive so that it leaves before the page changes.
 * A planted fault changes one event as the plan names it. Every failure is caught.
 */
export const JOURNEY_SCRIPT = [
  "(function () {",
  '  "use strict";',
  "  var config = null;",
  "  try {",
  '    var island = document.getElementById("meyar-tags");',
  '    config = island ? JSON.parse(island.textContent || "null") : null;',
  "  } catch (error) {",
  "    config = null;",
  "  }",
  "  if (!config || !config.journey || !SINK) return;",
  "  var J = config.journey;",
  `  var ALTERNATE_TERM = ${JSON.stringify(ALTERNATE_TERM)};`,
  "",
  "  function fault(id) {",
  "    return J.faults.indexOf(id) !== -1;",
  "  }",
  "",
  "  function emptyState() {",
  "    return { origins: {}, lines: {}, pending: null, campaign: null, lastList: null };",
  "  }",
  "",
  "  function load() {",
  "    try {",
  '      return JSON.parse(sessionStorage.getItem("meyar-journey") || "null") || emptyState();',
  "    } catch (error) {",
  "      return emptyState();",
  "    }",
  "  }",
  "",
  "  function save(state) {",
  "    try {",
  '      sessionStorage.setItem("meyar-journey", JSON.stringify(state));',
  "    } catch (error) {",
  "      // Without storage the tag still sends what it knows.",
  "    }",
  "  }",
  "",
  "  function lineKey(id, size) {",
  '    return id + "|" + (size || "");',
  "  }",
  "",
  "  // A tilde inside a value is doubled, as research 19 says (the parser halves it back).",
  "  function esc(text) {",
  '    return String(text).split("~").join("~~");',
  "  }",
  "",
  "  function product(id) {",
  '    return J.catalogue[id] || { nm: id, ca: "", pr: 0 };',
  "  }",
  "",
  "  function otherSlug(id) {",
  "    if (J.decoy && J.decoy !== id) return J.decoy;",
  "    var keys = Object.keys(J.catalogue);",
  "    for (var i = 0; i < keys.length; i += 1) {",
  "      if (keys[i] !== id) return keys[i];",
  "    }",
  "    return id;",
  "  }",
  "",
  "  function otherSize(sizes, size) {",
  "    var list = sizes || [];",
  "    for (var i = 0; i < list.length; i += 1) {",
  "      if (list[i] !== size) return list[i];",
  "    }",
  "    return size;",
  "  }",
  "",
  "  // The GA4 item of one product, as the request carries it. `shown` is the id the event names (a fault may change it).",
  "  function itemText(id, qty, size, origin, shown) {",
  "    var p = product(id);",
  "    var parts = [",
  '      "id" + esc(shown || id),',
  '      "nm" + String(p.nm).split("~").join(" "),',
  '      "ca" + esc(p.ca),',
  '      "pr" + (p.pr / 100).toFixed(2),',
  '      "qt" + qty',
  "    ];",
  '    if (size) parts.push("va" + esc(size));',
  "    if (origin) {",
  '      if (origin.li) parts.push("li" + esc(origin.li), "ln" + esc(origin.ln || ""), "lp" + origin.lp);',
  '      if (origin.pi) parts.push("pi" + esc(origin.pi), "pn" + esc(origin.pn || ""));',
  '      if (origin.term) parts.push("k0search_term", "v0" + esc(origin.term));',
  "    }",
  '    return parts.join("~");',
  "  }",
  "",
  "  // The faults that take a part of what the press learnt away, by the event that is sent.",
  "  function shape(origin, name) {",
  "    if (!origin) return null;",
  "    var o = { li: origin.li, ln: origin.ln, lp: origin.lp, term: origin.term, pi: origin.pi, pn: origin.pn };",
  '    if (fault("promotion-dropped")) {',
  "      o.pi = undefined;",
  "      o.pn = undefined;",
  "    }",
  '    if (name === "begin_checkout" || name === "purchase") {',
  '      if (fault("chain-drops-list")) {',
  "        o.li = undefined;",
  "        o.ln = undefined;",
  "        o.lp = undefined;",
  "      }",
  "    }",
  '    if (name === "begin_checkout" && fault("chain-changes-term") && o.term) o.term = ALTERNATE_TERM;',
  "    return o;",
  "  }",
  "",
  "  function emit(name, params, items) {",
  '    var pairs = [["en", name]];',
  "    Object.keys(params).forEach(function (key) {",
  "      var value = params[key];",
  '      if (key === "currency") pairs.push(["cu", String(value)]);',
  '      else if (typeof value === "number") pairs.push(["epn." + key, String(value)]);',
  '      else pairs.push(["ep." + key, String(value)]);',
  "    });",
  "    items.forEach(function (item, index) {",
  '      pairs.push(["pr" + (index + 1), item]);',
  "    });",
  "    var body = new URLSearchParams(pairs).toString();",
  "    (config.ga4Queries || [config.ga4Query]).forEach(function (query) {",
  '      fetch(SINK + "/g/collect?" + query, { method: "POST", body: body, keepalive: true }).catch(function () {});',
  "    });",
  "  }",
  "",
  "  function sendMeta(event, params) {",
  '    var pairs = [["id", config.metaPixel], ["ev", event]];',
  "    Object.keys(params).forEach(function (key) {",
  '      pairs.push(["cd[" + key + "]", String(params[key])]);',
  "    });",
  "    Object.keys(J.user).forEach(function (key) {",
  '      pairs.push(["ud[" + key + "]", J.user[key]]);',
  "    });",
  "    var image = new Image();",
  '    image.src = SINK + "/tr?" + new URLSearchParams(pairs).toString();',
  "  }",
  "",
  "  // The fault that names another list: the favourites carry the recommendations' id, and the recommendations the list",
  "  // of the page before (the list the shopper last pressed).",
  "  function listId(list) {",
  '    if (list.id === "favourites" && fault("favourites-wrong-list")) return "recommendations";',
  '    if (list.id === "recommendations" && fault("recommendation-wrong-list")) {',
  "      var state = load();",
  "      if (state.lastList) return state.lastList;",
  "    }",
  "    return list.id;",
  "  }",
  "",
  "  function listOrigin(list, index) {",
  "    return { li: listId(list), ln: list.name, lp: index, term: list.term };",
  "  }",
  "",
  "  function sendListView(list) {",
  "    if (list.slugs.length === 0) return;",
  "    var items = list.slugs.map(function (slug, index) {",
  '      return itemText(slug, 1, null, shape(listOrigin(list, index + 1), "view_item_list"));',
  "    });",
  '    emit("view_item_list", {}, items);',
  "  }",
  "",
  "  function pressItem(list, slug, index) {",
  "    var state = load();",
  "    var origin = listOrigin(list, index);",
  "    if (state.pending) {",
  "      origin.pi = state.pending.pi;",
  "      origin.pn = state.pending.pn;",
  "      state.pending = null;",
  "    }",
  "    state.origins[slug] = origin;",
  "    state.lastList = list.id;",
  "    save(state);",
  '    emit("select_item", {}, [itemText(slug, 1, null, shape(origin, "select_item"))]);',
  "  }",
  "",
  "  function pressBanner(promotion) {",
  "    var state = load();",
  "    state.pending = { pi: promotion.id, pn: promotion.name };",
  "    save(state);",
  '    emit("select_promotion", { promotion_id: promotion.id, promotion_name: promotion.name }, []);',
  "  }",
  "",
  "  // A banner that leads to a product page carries its promotion to that product.",
  "  function adoptPending() {",
  "    if (!J.product) return;",
  "    var state = load();",
  "    if (!state.pending) return;",
  "    var origin = state.origins[J.product] || {};",
  "    origin.pi = state.pending.pi;",
  "    origin.pn = state.pending.pn;",
  "    state.origins[J.product] = origin;",
  "    state.pending = null;",
  "    save(state);",
  "  }",
  "",
  "  // The campaign of the address is kept for the visit.",
  "  function captureCampaign() {",
  '    var campaign = new URLSearchParams(window.location.search).get("utm_campaign");',
  "    if (!campaign) return;",
  "    var state = load();",
  "    state.campaign = campaign;",
  "    save(state);",
  "  }",
  "",
  "  function lineItems(name) {",
  "    var state = load();",
  "    return J.lines.map(function (line) {",
  "      var origin = state.lines[lineKey(line.id, line.size)];",
  "      return itemText(line.id, line.quantity, line.size, shape(origin, name));",
  "    });",
  "  }",
  "",
  "  function linesValue() {",
  "    return J.lines.reduce(function (sum, line) {",
  "      return sum + (product(line.id).pr * line.quantity) / 100;",
  "    }, 0);",
  "  }",
  "",
  "  // begin_checkout and purchase: the total is the one the page shows, and the coupon of the order is sent with it.",
  "  function orderEvent(name) {",
  '    var params = { currency: "SAR", value: (J.total || 0) / 100 };',
  "    if (J.coupon) params.coupon = J.coupon;",
  '    if (name === "purchase") params.transaction_id = J.order || "";',
  "    emit(name, params, lineItems(name));",
  '    if (name === "purchase" && fault("purchase-twice")) emit(name, params, lineItems(name));',
  "  }",
  "",
  "  function viewsOnLoad() {",
  "    captureCampaign();",
  "    adoptPending();",
  "    J.promotions.forEach(function (promotion) {",
  '      emit("view_promotion", { promotion_id: promotion.id, promotion_name: promotion.name }, []);',
  "    });",
  "    J.lists.forEach(sendListView);",
  '    if (J.step === "cart") emit("view_cart", { currency: "SAR", value: linesValue() }, lineItems("view_cart"));',
  '    if (J.step === "checkout") orderEvent("begin_checkout");',
  '    if (J.step === "purchase") orderEvent("purchase");',
  "  }",
  "",
  "  function closestLink(node) {",
  "    var current = node;",
  '    while (current && current.nodeName !== "A") current = current.parentNode;',
  "    return current || null;",
  "  }",
  "",
  "  function slugOf(href) {",
  '    var prefix = "/product/";',
  '    if (href.indexOf(prefix) !== 0) return "";',
  '    return decodeURIComponent(href.slice(prefix.length).split("?")[0].split("#")[0]);',
  "  }",
  "",
  "  // The list and the place of a product link, when the link is in one of the page's lists.",
  "  function listHit(link) {",
  "    for (var i = 0; i < J.lists.length; i += 1) {",
  "      var list = J.lists[i];",
  "      var container = document.querySelector(list.selector);",
  "      if (!container || !container.contains(link)) continue;",
  "      var item = link;",
  "      while (item && item.parentNode !== container) item = item.parentNode;",
  "      if (!item) return null;",
  "      return { list: list, index: Array.prototype.indexOf.call(container.children, item) + 1 };",
  "    }",
  "    return null;",
  "  }",
  "",
  "  document.addEventListener(",
  '    "click",',
  "    function (event) {",
  "      try {",
  "        var link = closestLink(event.target);",
  "        if (!link) return;",
  '        var promoId = link.getAttribute("data-promotion-id");',
  "        if (promoId) {",
  "          J.promotions.forEach(function (promotion) {",
  "            if (promotion.id === promoId) pressBanner(promotion);",
  "          });",
  "          return;",
  "        }",
  '        var slug = slugOf(link.getAttribute("href") || "");',
  "        if (!slug) return;",
  "        var hit = listHit(link);",
  "        if (hit && hit.index > 0) pressItem(hit.list, slug, hit.index);",
  "      } catch (error) {",
  "        // A tag never blocks the press.",
  "      }",
  "    },",
  "    true",
  "  );",
  "",
  "  function sizeOf(form) {",
  "    var radio = form.querySelector('input[name=\"size\"]:checked');",
  "    if (radio) return radio.value;",
  "    var select = form.querySelector('select[name=\"size\"]');",
  "    if (select) return select.value;",
  "    var hidden = form.querySelector('input[name=\"size\"]');",
  '    return hidden ? hidden.value : "";',
  "  }",
  "",
  "  function quantityOf(form, fallback) {",
  '    var field = form.querySelector(\'select[name="quantity"], input[name="quantity"]\');',
  "    var value = field ? parseInt(field.value, 10) : NaN;",
  "    return isNaN(value) ? fallback : value;",
  "  }",
  "",
  "  function findLine(slug, size) {",
  "    for (var i = 0; i < J.lines.length; i += 1) {",
  "      var line = J.lines[i];",
  '      if (line.id === slug && (line.size || "") === (size || "")) return line;',
  "    }",
  "    return null;",
  "  }",
  "",
  "  function addPress(form, slug) {",
  "    var p = product(slug);",
  "    var qty = quantityOf(form, 1);",
  "    var size = sizeOf(form);",
  "    var state = load();",
  "    var origin = state.origins[slug] || null;",
  "    var value = (p.pr * qty) / 100;",
  '    var params = { currency: "SAR", value: value };',
  '    if (state.campaign && !fault("campaign-dropped")) params.campaign = state.campaign;',
  '    var shown = fault("chain-wrong-product") ? otherSlug(slug) : slug;',
  '    var shownSize = fault("variant-wrong") && size ? otherSize(p.sizes, size) : size;',
  '    emit("add_to_cart", params, [itemText(slug, qty, shownSize, shape(origin, "add_to_cart"), shown)]);',
  '    sendMeta("AddToCart", {',
  "      value: value,",
  '      currency: "SAR",',
  "      content_ids: slug,",
  '      content_type: "product",',
  "      contents: JSON.stringify([{ id: slug, quantity: qty }])",
  "    });",
  "    var key = lineKey(slug, size);",
  "    if (origin) state.lines[key] = origin;",
  "    else delete state.lines[key];",
  "    save(state);",
  "  }",
  "",
  "  // A change of quantity sends the difference: add_to_cart for more, remove_from_cart for fewer.",
  "  function quantityEvent(slug, size, diff, change) {",
  "    var p = product(slug);",
  "    var state = load();",
  "    var origin = state.lines[lineKey(slug, size)] || null;",
  "    var qty = Math.abs(diff);",
  '    var value = change && fault("quantity-wrong-value") ? p.pr / 100 : (p.pr * qty) / 100;',
  '    var params = { currency: "SAR", value: value };',
  "    if (diff > 0) {",
  '      if (state.campaign && !fault("campaign-dropped")) params.campaign = state.campaign;',
  '      var shown = fault("chain-wrong-product") ? otherSlug(slug) : slug;',
  '      emit("add_to_cart", params, [itemText(slug, qty, size, shape(origin, "add_to_cart"), shown)]);',
  "    } else {",
  '      var gone = fault("removal-wrong-product") ? otherSlug(slug) : slug;',
  '      emit("remove_from_cart", params, [itemText(slug, qty, size, shape(origin, "remove_from_cart"), gone)]);',
  "    }",
  "  }",
  "",
  "  function updatePress(form, slug, size, submitter) {",
  "    var line = findLine(slug, size);",
  "    if (!line) return;",
  '    var next = submitter && submitter.name === "quantity" ? parseInt(submitter.value, 10) : quantityOf(form, line.quantity);',
  "    var diff = next - line.quantity;",
  "    if (isNaN(diff) || diff === 0) return;",
  "    quantityEvent(slug, size, diff, true);",
  "  }",
  "",
  "  function removePress(slug, size) {",
  "    var line = findLine(slug, size);",
  "    if (!line) return;",
  "    quantityEvent(slug, size, -line.quantity, false);",
  "    var state = load();",
  "    delete state.lines[lineKey(slug, size)];",
  "    save(state);",
  "  }",
  "",
  "  document.addEventListener(",
  '    "submit",',
  "    function (submitEvent) {",
  "      try {",
  "        var form = submitEvent.target;",
  "        if (!form || !form.querySelector) return;",
  "        var action = form.querySelector('input[name=\"action\"]');",
  "        var slugField = form.querySelector('input[name=\"slug\"]');",
  "        if (!action || !slugField) return;",
  "        var slug = slugField.value;",
  '        if (action.value === "add") addPress(form, slug);',
  '        else if (action.value === "update") updatePress(form, slug, sizeOf(form), submitEvent.submitter || null);',
  '        else if (action.value === "remove") removePress(slug, sizeOf(form));',
  "      } catch (error) {",
  "        // A tag never blocks the press.",
  "      }",
  "    },",
  "    true",
  "  );",
  "",
  "  viewsOnLoad();",
  "})();",
  "",
].join("\n");
