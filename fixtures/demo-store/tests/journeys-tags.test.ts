import { type Browser, chromium, type Page } from "playwright";
import { afterAll, it as baseIt, beforeAll, describe, expect } from "vitest";

import { parseGa4 } from "../../../packages/checks/src/signals/parsers/ga4.js";
import type { TrackingEndpoint } from "../../../packages/checks/src/signals/types.js";
import { type RunningDemoStore, startDemoStore } from "../src/server.js";
import { JOURNEY_BUG_IDS } from "../src/switches.js";

// Spec 010 (T066): the `lists` variant's events, read in a real browser. Each of the ten examples of contracts/journeys.md
// runs on the clean store and on each planted fault. The requests are read with the checks' own GA4 parser, so what the
// store sends is proven readable by Meyar. Nothing leaves 127.0.0.1: the store and its sink are local, and no other
// host is asked.

const SETTLE_MS = 500;
const ALTERNATE_TERM = "زعفران";

type Params = Readonly<Record<string, unknown>>;
interface Sent {
  readonly name: string;
  readonly params: Params;
}

interface Journey {
  readonly events: readonly Sent[];
  /** Requests the page sent to a host other than 127.0.0.1. */
  readonly foreign: readonly string[];
}

// A journey drives a real browser through several pages, so each test gets more than vitest's default 30 seconds.
const it = (name: string, run: () => Promise<void> | void) => baseIt(name, run, 180_000);

let browser: Browser;

beforeAll(async () => {
  browser = await chromium.launch({ chromiumSandbox: false });
});

afterAll(async () => {
  await browser?.close();
});

async function settle(page: Page): Promise<void> {
  await page.waitForLoadState("load");
  await page.waitForTimeout(SETTLE_MS);
}

async function clickProduct(page: Page, within: string): Promise<void> {
  await page.click(`${within} a[href^="/product/"]`);
  await page.waitForURL(/\/product\//);
  await settle(page);
}

async function addToCart(page: Page): Promise<void> {
  await page.click("form.add-form button[type=submit]");
  await page.waitForURL(/\/cart/);
  await settle(page);
}

async function openCheckout(page: Page, base: string): Promise<void> {
  await page.goto(`${base}/checkout`);
  await settle(page);
}

/** Places an order on the local store with the cash-on-delivery method: the purchase event (T066). */
async function placeOrder(page: Page, base: string): Promise<void> {
  await openCheckout(page, base);
  const address: Record<string, string> = {
    fullName: "محمد علي",
    buildingNumber: "1234",
    street: "شارع الملك فهد",
    district: "الملز",
    city: "الرياض",
    postalCode: "12345",
    additionalNumber: "6789",
    mobile: "0501234567",
  };
  for (const [name, value] of Object.entries(address)) {
    await page.fill(`input[name="${name}"]`, value);
  }
  await page.click('form[action="/payment"] button[type=submit]');
  await page.waitForURL(/\/payment/);
  await settle(page);
  await page.click('input[name="paymentMethod"][value="cod"]');
  await page.click("form.payment-form button[type=submit]");
  await page.waitForURL(/\/order/);
  await settle(page);
}

/** The ten examples of contracts/journeys.md, each as the shopper's steps on the local store. */
const EXAMPLES: Readonly<Record<string, (page: Page, base: string) => Promise<void>>> = {
  search: async (page, base) => {
    await page.goto(`${base}/search?q=${encodeURIComponent("تمر")}`);
    await settle(page);
    await clickProduct(page, ".product-grid");
    await addToCart(page);
    await openCheckout(page, base);
  },
  recommendations: async (page, base) => {
    await page.goto(`${base}/category/coffee`);
    await settle(page);
    await clickProduct(page, ".product-grid");
    await clickProduct(page, ".related-list");
    await addToCart(page);
    await openCheckout(page, base);
  },
  banner: async (page, base) => {
    await page.goto(base);
    await settle(page);
    await page.click('a[data-promotion-id="ramadan-dates"]');
    await page.waitForURL(/\/category\/dates/);
    await settle(page);
    await clickProduct(page, ".product-grid");
    await addToCart(page);
    await openCheckout(page, base);
  },
  filter: async (page, base) => {
    await page.goto(`${base}/category/dates`);
    await settle(page);
    await page.click('button[name="variety"][value="sized"]');
    await page.waitForURL(/variety=sized/);
    await settle(page);
    await page.click('a[href="/product/dates-khalas"]');
    await page.waitForURL(/\/product\/dates-khalas/);
    await settle(page);
    await page.selectOption("select[name=size]", "كبيرة");
    await addToCart(page);
    await openCheckout(page, base);
  },
  coupon: async (page, base) => {
    await page.goto(`${base}/product/dates-sukkari`);
    await settle(page);
    await addToCart(page);
    await page.fill("#coupon-code", "MEYAR10");
    await page.click("form.coupon-form button[type=submit]");
    await page.waitForURL(/\/cart/);
    await settle(page);
    await openCheckout(page, base);
  },
  three: async (page, base) => {
    await page.goto(`${base}/product/dates-sukkari`);
    await settle(page);
    await addToCart(page);
    await page.selectOption("select[name=quantity]", "3");
    await page.click('form:has(input[name="action"][value="update"]) button[type=submit]');
    await page.waitForURL(/\/cart/);
    await settle(page);
  },
  changed: async (page, base) => {
    await page.goto(`${base}/product/dates-sukkari`);
    await settle(page);
    await addToCart(page);
    await page.click('form:has(input[name="action"][value="remove"]) button');
    await page.waitForURL(/\/cart/);
    await settle(page);
  },
  language: async (page, base) => {
    await page.goto(`${base}/product/dates-sukkari`);
    await settle(page);
    await addToCart(page);
    await page.click('a[href^="/lang?"]');
    await page.waitForURL(/\/cart/);
    await settle(page);
    await page.goto(`${base}/cart`);
    await settle(page);
  },
  campaign: async (page, base) => {
    await page.goto(`${base}/category/dates?utm_campaign=spring-sale`);
    await settle(page);
    await clickProduct(page, ".product-grid");
    await addToCart(page);
    await openCheckout(page, base);
  },
  favourites: async (page, base) => {
    await page.goto(`${base}/product/dates-sukkari`);
    await settle(page);
    await page.click(".favourite-form button");
    await page.waitForURL(/\/product\/dates-sukkari/);
    await settle(page);
    await page.goto(`${base}/favourites`);
    await settle(page);
    await clickProduct(page, ".favourite-items");
    await addToCart(page);
    await openCheckout(page, base);
  },
};

/** Runs one example on a store with the given bugs, and reads what its sink received. */
async function journey(
  example: keyof typeof EXAMPLES,
  bugs: readonly string[] = [],
  extra?: (page: Page, base: string) => Promise<void>,
): Promise<Journey> {
  const store: RunningDemoStore = await startDemoStore({ bugs, variants: ["lists"] });
  try {
    const context = await browser.newContext();
    const page = await context.newPage();
    const foreign: string[] = [];
    page.on("request", (request) => {
      if (new URL(request.url()).hostname !== "127.0.0.1") foreign.push(request.url());
    });
    await EXAMPLES[example]?.(page, store.address);
    if (extra !== undefined) await extra(page, store.address);
    await settle(page);
    await context.close();
    return { events: eventsOf(store), foreign };
  } finally {
    await store.close();
  }
}

const GA4_ENDPOINT: TrackingEndpoint = {
  id: "ga4",
  platform: "ga4",
  hosts: ["*.google-analytics.com"],
  paths: ["/g/collect"],
  format: "ga4",
};

/** Every GA4 event the sink holds, read with the checks' parser. */
function eventsOf(store: RunningDemoStore): Sent[] {
  return store.trackingSink.requests().flatMap((request) =>
    parseGa4(
      {
        url: `${store.trackingSink.address}${request.url}`,
        method: request.method,
        body: request.body === "" ? null : request.body,
        contentType: request.contentType ?? null,
      },
      GA4_ENDPOINT,
    ).map((event) => ({ name: event.name, params: event.params })),
  );
}

/** The events with their items as plain data, for comparing two journeys. */
function key(event: Sent): string {
  return JSON.stringify([event.name, event.params]);
}

function itemsOf(event: Sent): Record<string, unknown>[] {
  const items = event.params.items;
  return Array.isArray(items) ? (items as Record<string, unknown>[]) : [];
}

function named(events: readonly Sent[], name: string): Sent[] {
  return events.filter((event) => event.name === name);
}

/**
 * The events the lists, banners, cart and order send (T066). A page view, and the page's own view of a product, are not
 * compared: the shopper's navigation may end a page before its page view is sent, which the faults do not change.
 */
const JOURNEY_EVENTS: readonly string[] = [
  "view_item_list",
  "select_item",
  "view_promotion",
  "select_promotion",
  "add_to_cart",
  "remove_from_cart",
  "view_cart",
  "begin_checkout",
  "purchase",
];

/** The events of two journeys that are not the same, counted, as a multiset. */
function difference(
  leftAll: readonly Sent[],
  rightAll: readonly Sent[],
): { readonly onlyLeft: string[]; readonly onlyRight: string[] } {
  const left = leftAll.filter((event) => JOURNEY_EVENTS.includes(event.name));
  const right = rightAll.filter((event) => JOURNEY_EVENTS.includes(event.name));
  const count = (events: readonly Sent[]) => {
    const map = new Map<string, number>();
    for (const event of events) map.set(key(event), (map.get(key(event)) ?? 0) + 1);
    return map;
  };
  const a = count(left);
  const b = count(right);
  const onlyLeft: string[] = [];
  const onlyRight: string[] = [];
  for (const [k, n] of a) for (let i = b.get(k) ?? 0; i < n; i += 1) onlyLeft.push(k);
  for (const [k, n] of b) for (let i = a.get(k) ?? 0; i < n; i += 1) onlyRight.push(k);
  return { onlyLeft, onlyRight };
}

/** The clean events with a planted fault applied, as the fault says it changes them. */
type Fault = (events: readonly Sent[]) => Sent[];

/** Every event whose name is in `names`, or every event when `names` is null: the items changed as the fault says. */
function mapItems(
  events: readonly Sent[],
  names: readonly string[] | null,
  change: (item: Record<string, unknown>) => Record<string, unknown>,
): Sent[] {
  return events.map((event) => {
    if (!Array.isArray(event.params.items)) return event;
    if (names !== null && !names.includes(event.name)) return event;
    return { name: event.name, params: { ...event.params, items: itemsOf(event).map(change) } };
  });
}

function withoutKeys(
  item: Record<string, unknown>,
  keys: readonly string[],
): Record<string, unknown> {
  const copy = { ...item };
  for (const k of keys) delete copy[k];
  return copy;
}

const LIST_FIELDS = ["item_list_id", "item_list_name", "index"] as const;
const PROMO_FIELDS = ["promotion_id", "promotion_name"] as const;

/** The planted fault as the clean events change: each entry is the one fault, and nothing else. */
const FAULTS: Readonly<
  Record<string, { readonly example: keyof typeof EXAMPLES; readonly apply: Fault }>
> = {
  "chain-drops-list": {
    example: "search",
    apply: (events) =>
      mapItems(events, ["begin_checkout", "purchase"], (item) => withoutKeys(item, LIST_FIELDS)),
  },
  "chain-changes-term": {
    example: "search",
    apply: (events) =>
      mapItems(events, ["begin_checkout"], (item) =>
        "search_term" in item ? { ...item, search_term: ALTERNATE_TERM } : item,
      ),
  },
  "recommendation-wrong-list": {
    example: "recommendations",
    // The fault names the list the shopper pressed last, in the order the events were sent: the recommendations of the
    // first product show the category, and the press on a recommendation carries it, as the page before's list.
    apply: (events) => {
      let last: string | null = null;
      let origin: string | null = null;
      return events.map((event) => {
        const items = itemsOf(event);
        if (event.name === "view_item_list" && items[0]?.item_list_id === "recommendations") {
          const shown = last ?? "recommendations";
          return {
            name: event.name,
            params: {
              ...event.params,
              items: items.map((item) => ({ ...item, item_list_id: shown })),
            },
          };
        }
        if (event.name === "select_item" && items[0] !== undefined) {
          const real = String(items[0].item_list_id);
          const faulted = real === "recommendations" && last !== null ? last : real;
          origin = faulted;
          last = real;
          return {
            name: event.name,
            params: { ...event.params, items: [{ ...items[0], item_list_id: faulted }] },
          };
        }
        if (origin !== null && items.some((item) => item.item_list_id === "recommendations")) {
          return {
            name: event.name,
            params: {
              ...event.params,
              items: items.map((item) =>
                item.item_list_id === "recommendations" ? { ...item, item_list_id: origin } : item,
              ),
            },
          };
        }
        return event;
      });
    },
  },
  "promotion-dropped": {
    example: "banner",
    apply: (events) => mapItems(events, null, (item) => withoutKeys(item, PROMO_FIELDS)),
  },
  "coupon-ignored": {
    example: "coupon",
    // The checkout's value is the total without the code: 58 of the product and 25 of shipping, with no discount (T066).
    apply: (events) =>
      events.map((event) =>
        event.name === "begin_checkout"
          ? { name: event.name, params: { ...event.params, value: 83 } }
          : event,
      ),
  },
  "favourites-wrong-list": {
    example: "favourites",
    apply: (events) =>
      mapItems(events, null, (item) =>
        item.item_list_id === "favourites" ? { ...item, item_list_id: "recommendations" } : item,
      ),
  },
  "campaign-dropped": {
    example: "campaign",
    apply: (events) =>
      events.map((event) => {
        if (event.name !== "add_to_cart" || !("campaign" in event.params)) return event;
        const params = { ...event.params };
        delete params.campaign;
        return { name: event.name, params };
      }),
  },
};

describe("the clean store sends the details of each of the ten examples (contracts/journeys.md)", () => {
  it("search: the list, the index and the word follow the product to the order", async () => {
    const { events } = await journey("search");
    const select = named(events, "select_item")[0];
    expect(itemsOf(select as Sent)[0]).toMatchObject({
      item_list_id: "search_results",
      index: "1",
      search_term: "تمر",
    });
    expect(itemsOf(named(events, "add_to_cart")[0] as Sent)[0]).toMatchObject({
      item_list_id: "search_results",
      search_term: "تمر",
    });
    expect(itemsOf(named(events, "begin_checkout")[0] as Sent)[0]).toMatchObject({
      item_list_id: "search_results",
      search_term: "تمر",
    });
  });

  it("the search results and each product's index in the list are sent as view_item_list", async () => {
    const { events } = await journey("search");
    const list = named(events, "view_item_list")[0];
    expect(list).toBeDefined();
    expect(itemsOf(list as Sent).map((item) => item.index)).toEqual(
      itemsOf(list as Sent).map((_, index) => String(index + 1)),
    );
  });

  it("recommendations: the list is the recommendations, not the page before", async () => {
    const { events } = await journey("recommendations");
    expect(itemsOf(named(events, "add_to_cart")[0] as Sent)[0]).toMatchObject({
      item_list_id: "recommendations",
    });
    expect(itemsOf(named(events, "add_to_cart")[0] as Sent)[0]).not.toHaveProperty("search_term");
  });

  it("banner: the promotion's id follows the product to the cart", async () => {
    const { events } = await journey("banner");
    expect(named(events, "select_promotion")[0]?.params).toMatchObject({
      promotion_id: "ramadan-dates",
    });
    expect(itemsOf(named(events, "add_to_cart")[0] as Sent)[0]).toMatchObject({
      promotion_id: "ramadan-dates",
    });
  });

  it("filter: the size chosen is the variant in the event", async () => {
    const { events } = await journey("filter");
    expect(itemsOf(named(events, "add_to_cart")[0] as Sent)[0]).toMatchObject({
      item_variant: "كبيرة",
    });
  });

  it("coupon: the code is in the checkout's event, and the total the page shows is the one sent", async () => {
    const { events } = await journey("coupon");
    expect(named(events, "begin_checkout")[0]?.params).toMatchObject({
      coupon: "MEYAR10",
      value: 77.2,
    });
  });

  it("three: quantity and value are sent for the change of quantity", async () => {
    const { events } = await journey("three");
    const change = named(events, "add_to_cart")[1];
    expect(itemsOf(change as Sent)[0]).toMatchObject({ quantity: 2 });
    expect(change?.params).toMatchObject({ value: 116 });
  });

  it("changed: remove_from_cart names the same product as the add", async () => {
    const { events } = await journey("changed");
    expect(itemsOf(named(events, "remove_from_cart")[0] as Sent)[0]).toMatchObject({
      item_id: "dates-sukkari",
      quantity: 1,
    });
  });

  it("language: the cart is kept, and the product's id is the same in English", async () => {
    const { events } = await journey("language");
    expect(itemsOf(named(events, "view_cart").at(-1) as Sent)[0]).toMatchObject({
      item_id: "dates-sukkari",
    });
  });

  it("campaign: the campaign of the address is sent on add_to_cart", async () => {
    const { events } = await journey("campaign");
    expect(named(events, "add_to_cart")[0]?.params).toMatchObject({ campaign: "spring-sale" });
  });

  it("favourites: the list is the favourites", async () => {
    const { events } = await journey("favourites");
    expect(itemsOf(named(events, "select_item")[0] as Sent)[0]).toMatchObject({
      item_list_id: "favourites",
    });
    expect(itemsOf(named(events, "add_to_cart")[0] as Sent)[0]).toMatchObject({
      item_list_id: "favourites",
    });
  });
});

describe("each planted journey fault differs from the clean store in exactly that fault", () => {
  for (const bug of Object.keys(FAULTS)) {
    it(`${bug}`, async () => {
      const fault = FAULTS[bug];
      if (fault === undefined) throw new Error(`no fault named ${bug}`);
      const clean = await journey(fault.example);
      const bugged = await journey(fault.example, [bug]);
      expect(bugged.events.length).toBeGreaterThan(0);
      const expected = fault.apply(clean.events);
      const diff = difference(expected, bugged.events);
      expect(diff).toEqual({ onlyLeft: [], onlyRight: [] });
    });
  }
});

describe("the faults that need their own check", () => {
  it("purchase-twice: two purchase requests for one order", async () => {
    const clean = await journey("search", [], placeOrder);
    const bugged = await journey("search", ["purchase-twice"], placeOrder);
    expect(named(clean.events, "purchase")).toHaveLength(1);
    expect(named(bugged.events, "purchase")).toHaveLength(2);
  });

  it("coupon-ignored: the code is accepted, and the total does not change", async () => {
    const bugged = await journey("coupon", ["coupon-ignored"]);
    expect(named(bugged.events, "begin_checkout")[0]?.params).toMatchObject({
      coupon: "MEYAR10",
      value: 83,
    });
  });

  it("quantity-wrong-value: the change of quantity carries the unit value", async () => {
    const bugged = await journey("three", ["quantity-wrong-value"]);
    expect(named(bugged.events, "add_to_cart")[1]?.params).toMatchObject({ value: 58 });
  });

  it("variant-wrong: the size in the event is not the size chosen", async () => {
    const bugged = await journey("filter", ["variant-wrong"]);
    expect(itemsOf(named(bugged.events, "add_to_cart")[0] as Sent)[0]?.item_variant).not.toBe(
      "كبيرة",
    );
  });

  it("chain-wrong-product: add_to_cart names another product", async () => {
    const clean = await journey("search");
    const bugged = await journey("search", ["chain-wrong-product"]);
    const cleanId = itemsOf(named(clean.events, "add_to_cart")[0] as Sent)[0]?.item_id;
    const buggedId = itemsOf(named(bugged.events, "add_to_cart")[0] as Sent)[0]?.item_id;
    expect(buggedId).not.toBe(cleanId);
  });

  it("removal-wrong-product: remove_from_cart names another product", async () => {
    const bugged = await journey("changed", ["removal-wrong-product"]);
    expect(itemsOf(named(bugged.events, "remove_from_cart")[0] as Sent)[0]?.item_id).not.toBe(
      "dates-sukkari",
    );
  });

  it("language-loses-cart: the cart is empty after the language changes", async () => {
    const bugged = await journey("language", ["language-loses-cart"]);
    expect(itemsOf(named(bugged.events, "view_cart").at(-1) as Sent)).toHaveLength(0);
  });

  it("reads a tilde in a value as one, whatever the value is written with", async () => {
    // No product name holds a tilde, and a search that finds no product sends no list, so the value the store can carry
    // is the campaign of the address: a tilde in it reaches the event whole (research 19: a tilde is doubled in a product's field).
    const { events } = await journey("campaign", [], async (page, base) => {
      await page.goto(`${base}/category/dates?utm_campaign=${encodeURIComponent("spring~sale")}`);
      await settle(page);
      await clickProduct(page, ".product-grid");
      await addToCart(page);
    });
    expect(named(events, "add_to_cart").at(-1)?.params).toMatchObject({ campaign: "spring~sale" });
  });

  it("every journey fault id is one of the ones tested here", () => {
    const tested = new Set([
      ...Object.keys(FAULTS),
      "purchase-twice",
      "coupon-ignored",
      "quantity-wrong-value",
      "variant-wrong",
      "chain-wrong-product",
      "removal-wrong-product",
      "language-loses-cart",
    ]);
    expect([...JOURNEY_BUG_IDS].filter((id) => !tested.has(id))).toEqual([]);
  });

  it("sends nothing to a host other than 127.0.0.1", async () => {
    const clean = await journey("search");
    const bugged = await journey("search", ["chain-changes-term"]);
    expect([...clean.foreign, ...bugged.foreign]).toEqual([]);
  });
});
