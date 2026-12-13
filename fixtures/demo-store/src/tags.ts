import { createHash } from "node:crypto";

import { vatIncludedHalalas } from "./money.js";
import type { BugId, Switches } from "./switches.js";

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
}

export interface TagContext {
  readonly page: TagPage;
  readonly items: readonly TagItem[];
  /** The shopper's search text, on the search page. */
  readonly query?: string;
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
      events.push({
        tag: "ga4",
        name: "view_item_list",
        params: { currency },
        items: context.items.map(ga4Item),
      });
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
      events.push({
        tag: "ga4",
        name: "begin_checkout",
        params: { currency, value: valueSar(total, switches) },
        items: context.items.map(ga4Item),
      });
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
  const addToCart: Record<string, TagEvent[]> = {};
  for (const item of context.items) {
    if (addToCart[item.id] === undefined) addToCart[item.id] = addToCartEvents(item, run);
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
  ].join("");
}

/**
 * The tag script for one run. The sink's origin is written into the script, not the page, so every page
 * stays the same bytes from run to run (the byte-for-byte checks rely on that). "" means no sink.
 */
export function tagsScript(sink: string): string {
  return `var SINK = ${JSON.stringify(sink)};\n${TAGS_SCRIPT}`;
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
