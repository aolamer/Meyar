import { type Browser, chromium, type Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { type RunningDemoStore, startDemoStore } from "../src/server.js";
import { parseSwitches } from "../src/switches.js";
import {
  PLANTED_CLIENT_ID,
  PLANTED_EMAIL_HASH,
  PLANTED_PHONE_HASH,
  PLANTED_SHOPPER_ID,
  PLANTED_USER_ID,
  STORE_TEXT_MARKER,
  tagConfig,
} from "../src/tags.js";

// The demo tags (T032), read where they land: GA4 and Meta at the tracking sink (T-S1), the first-party
// tag at the store's own /api/track. A journey runs in Chromium, so the tags run as a page runs them.

const PRODUCT = "/product/dates-sukkari";
const SETTLE_MS = 600;

interface SentEvent {
  readonly platform: "ga4" | "meta" | "json";
  readonly name: string;
  readonly params: Readonly<Record<string, unknown>>;
}

let browser: Browser;

beforeAll(async () => {
  browser = await chromium.launch({ chromiumSandbox: false });
});

afterAll(async () => {
  await browser?.close();
});

interface Journey {
  readonly events: SentEvent[];
  /** Every byte the sink and the first-party endpoint received, as text (for the identifying-value search). */
  readonly raw: string;
  /** Every GA4 event the sink holds, with the account its request went to (the tid of the query). */
  readonly ga4: readonly { readonly account: string | null; readonly name: string }[];
}

/** The events a page sent in one journey: a product, added to the cart, then the checkout. */
async function journey(
  bugs: readonly string[],
  variants: readonly string[] = [],
): Promise<Journey> {
  const store = await startDemoStore({ bugs, variants });
  try {
    const context = await browser.newContext();
    const page = await context.newPage();
    // The Meta tag sends its event as an image request, and a page that navigates cancels an image still in flight:
    // on a slow runner (Windows CI) the add-to-cart event was sometimes lost, and the clean and the bugged journey
    // then differed by it. The form's POST is held until the sink has the event, so the test reads the tags and not the race.
    await page.route("**/*", async (route) => {
      const request = route.request();
      if (request.method() === "POST" && request.isNavigationRequest()) {
        await metaAddToCartAtSink(store);
      }
      await route.continue();
    });
    const firstParty: SentEvent[] = [];
    page.on("request", (request) => {
      if (request.method() === "POST" && new URL(request.url()).pathname === "/api/track") {
        const sent = JSON.parse(request.postData() ?? "{}") as {
          event: string;
          data: Record<string, unknown>;
        };
        firstParty.push({ platform: "json", name: sent.event, params: sent.data });
      }
    });
    await page.goto(`${store.address}${PRODUCT}`);
    await settle(page);
    await page.click("form.add-form button[type=submit]");
    await page.waitForURL(/\/cart/);
    await settle(page);
    await page.goto(`${store.address}/checkout`);
    await settle(page);
    await context.close();
    const raw = JSON.stringify(store.trackingSink.requests()) + JSON.stringify(firstParty);
    return { events: [...sinkEvents(store), ...firstParty], raw, ga4: ga4LinesOf(store) };
  } finally {
    await store.close();
  }
}

/** Waits, for at most `timeoutMs`, until the sink holds a Meta AddToCart request. A bug that drops it only costs the wait. */
async function metaAddToCartAtSink(store: RunningDemoStore, timeoutMs = 3000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const seen = store.trackingSink.requests().some((request) => {
      const url = new URL(request.url, "http://127.0.0.1");
      return url.pathname === "/tr" && url.searchParams.get("ev") === "AddToCart";
    });
    if (seen) return;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
}

async function settle(page: Page): Promise<void> {
  await page.waitForLoadState("load");
  await page.waitForTimeout(SETTLE_MS);
}

/** GA4 and Meta events, decoded from the sink's requests. Every line of a GA4 batch is one event. */
function sinkEvents(store: RunningDemoStore): SentEvent[] {
  const events: SentEvent[] = [];
  for (const request of store.trackingSink.requests()) {
    const url = new URL(request.url, "http://127.0.0.1");
    if (url.pathname === "/g/collect") {
      for (const line of request.body.split("\n").filter((text) => text.trim() !== "")) {
        const fields = new URLSearchParams(line);
        const name = fields.get("en") ?? "";
        const params: Record<string, unknown> = {};
        fields.forEach((value, key) => {
          if (key === "en" || key.startsWith("pr")) return;
          if (key === "cu") params.currency = value;
          else if (key.startsWith("epn.")) params[key.slice(4)] = Number(value);
          else if (key.startsWith("ep.")) params[key.slice(3)] = value;
        });
        const items: string[] = [];
        fields.forEach((value, key) => {
          if (/^pr[0-9]+$/.test(key)) items.push(value);
        });
        if (items.length > 0) params.items = items;
        events.push({ platform: "ga4", name, params });
      }
    } else if (url.pathname === "/tr") {
      const params: Record<string, unknown> = {};
      url.searchParams.forEach((value, key) => {
        if (key === "ev" || key === "id") return;
        const cd = /^cd\[(.+)\]$/.exec(key);
        params[cd ? (cd[1] ?? key) : key] = value;
      });
      events.push({ platform: "meta", name: url.searchParams.get("ev") ?? "", params });
    }
  }
  return events;
}

/** Every GA4 event the sink holds, one per line of each batch, with the account of its request. */
function ga4LinesOf(store: RunningDemoStore): { account: string | null; name: string }[] {
  const lines: { account: string | null; name: string }[] = [];
  for (const request of store.trackingSink.requests()) {
    const url = new URL(request.url, "http://127.0.0.1");
    if (url.pathname !== "/g/collect") continue;
    const account = url.searchParams.get("tid");
    for (const line of request.body.split("\n").filter((text) => text.trim() !== "")) {
      lines.push({ account, name: new URLSearchParams(line).get("en") ?? "" });
    }
  }
  return lines;
}

/** A stable text per event, so two runs can be compared as lists. */
function keyOf(event: SentEvent): string {
  return `${event.platform} ${event.name} ${JSON.stringify(sortKeys(event.params))}`;
}

function sortKeys(params: Readonly<Record<string, unknown>>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(params).sort(([a], [b]) => a.localeCompare(b)));
}

function names(events: readonly SentEvent[]): string[] {
  return events.map((event) => `${event.platform} ${event.name}`).sort();
}

/** The multiset difference: the events only in `from`. */
function only(from: readonly SentEvent[], other: readonly SentEvent[]): SentEvent[] {
  const left = [...other].map(keyOf);
  const result: SentEvent[] = [];
  for (const event of from) {
    const index = left.indexOf(keyOf(event));
    if (index === -1) result.push(event);
    else left.splice(index, 1);
  }
  return result;
}

describe("the demo tags, clean", () => {
  it("send the planned events to the sink in the platforms' formats", async () => {
    const { events: sent } = await journey([]);
    // The product page, the cart it returns to after the press, and the checkout each send a page view.
    expect(names(sent)).toEqual(
      [
        "ga4 page_view",
        "ga4 page_view",
        "ga4 page_view",
        "ga4 view_item",
        "ga4 add_to_cart",
        "ga4 begin_checkout",
        "json add_to_cart",
        "meta AddToCart",
        "meta InitiateCheckout",
        "meta PageView",
        "meta PageView",
        "meta PageView",
        "meta ViewContent",
      ].sort(),
    );
    const viewItem = sent.find((event) => event.name === "view_item");
    expect(viewItem?.params).toMatchObject({
      currency: "SAR",
      value: 58,
      items: ["iddates-sukkari~nmتمر سكري - 1 كيلو~cadates~pr58.00~qt1"],
    });
  });

  it("send the planted identifying values, the email and phone hashed (T-S3)", async () => {
    const { raw: flat } = await journey([]);
    expect(flat).toContain(PLANTED_CLIENT_ID);
    expect(flat).toContain(PLANTED_USER_ID);
    expect(flat).toContain(PLANTED_SHOPPER_ID);
    expect(flat).toContain(PLANTED_EMAIL_HASH);
    expect(flat).toContain(PLANTED_PHONE_HASH);
    expect(flat).toContain(STORE_TEXT_MARKER);
  });

  it("send the product page's events in one batch when they fall within 100 ms", async () => {
    const store = await startDemoStore();
    try {
      const context = await browser.newContext();
      const page = await context.newPage();
      await page.goto(`${store.address}${PRODUCT}`);
      await settle(page);
      const batches = store.trackingSink
        .requests()
        .filter((request) => request.url.startsWith("/g/collect"));
      expect(batches.length).toBe(1);
      expect(batches[0]?.body.split("\n").length).toBe(2);
      await context.close();
    } finally {
      await store.close();
    }
  });
});

// Each bug changes exactly its own events (the plan's checks for them), and nothing else.
describe("each planted tracking bug changes only its events", () => {
  let clean: SentEvent[];

  beforeAll(async () => {
    clean = (await journey([])).events;
  });

  it("track-missing-add-to-cart drops the GA4 add_to_cart and nothing else", async () => {
    const bugged = (await journey(["track-missing-add-to-cart"])).events;
    expect(only(clean, bugged).map((event) => `${event.platform} ${event.name}`)).toEqual([
      "ga4 add_to_cart",
    ]);
    expect(only(bugged, clean)).toEqual([]);
  });

  it("track-twice sends the GA4 add_to_cart twice and nothing else", async () => {
    const bugged = (await journey(["track-twice"])).events;
    expect(only(bugged, clean).map((event) => `${event.platform} ${event.name}`)).toEqual([
      "ga4 add_to_cart",
    ]);
    expect(only(clean, bugged)).toEqual([]);
  });

  it("track-value-without-vat sends the value without VAT on every event that has one", async () => {
    const bugged = (await journey(["track-value-without-vat"])).events;
    const removed = only(clean, bugged);
    const added = only(bugged, clean);
    expect(names(removed)).toEqual(names(added));
    expect(names(added)).toEqual(
      [
        "ga4 view_item",
        "ga4 add_to_cart",
        "ga4 begin_checkout",
        "meta ViewContent",
        "meta AddToCart",
        "meta InitiateCheckout",
        "json add_to_cart",
      ].sort(),
    );
    for (const event of added) {
      const before = removed.find(
        (other) => other.name === event.name && other.platform === event.platform,
      );
      expect(Number(event.params.value)).toBeLessThan(Number(before?.params.value));
    }
  });

  it("track-wrong-currency sends USD on every event that has a currency", async () => {
    const bugged = (await journey(["track-wrong-currency"])).events;
    expect(names(only(bugged, clean))).toEqual(names(only(clean, bugged)));
    for (const event of only(bugged, clean)) {
      expect(JSON.stringify(event.params)).toContain("USD");
    }
  });

  it("track-missing-param leaves the items out of view_item and nothing else", async () => {
    const bugged = (await journey(["track-missing-param"])).events;
    expect(only(clean, bugged).map((event) => `${event.platform} ${event.name}`)).toEqual([
      "ga4 view_item",
    ]);
    const viewItem = only(bugged, clean);
    expect(viewItem.map((event) => `${event.platform} ${event.name}`)).toEqual(["ga4 view_item"]);
    expect(viewItem[0]?.params.items).toBeUndefined();
  });
});

// The store's policy blocks inline scripts, so each script is a same-origin file (T032).
describe("the store's scripts run", () => {
  it("serves no inline script on the product, cart or checkout pages", async () => {
    const store = await startDemoStore();
    try {
      for (const path of [PRODUCT, "/cart", "/checkout"]) {
        const html = await (await fetch(`${store.address}${path}`)).text();
        const inline =
          html.match(/<script(?![^>]*\bsrc=)(?![^>]*type="application\/json")[^>]*>/g) ?? [];
        expect(inline, path).toEqual([]);
      }
    } finally {
      await store.close();
    }
  });

  it("writes no console error on the clean product page, and fills the delivery estimate", async () => {
    const store = await startDemoStore();
    try {
      const context = await browser.newContext();
      const page = await context.newPage();
      const errors: string[] = [];
      page.on("console", (message) => {
        if (message.type() === "error") errors.push(message.text());
      });
      await page.goto(`${store.address}${PRODUCT}`);
      await settle(page);
      expect(errors).toEqual([]);
      expect(await page.textContent("#delivery-estimate")).toMatch(/التوصيل خلال \d+ أيام/);
      await context.close();
    } finally {
      await store.close();
    }
  });

  it("writes the planted console error only with the console-error bug", async () => {
    const store = await startDemoStore({ bugs: ["console-error"] });
    try {
      const context = await browser.newContext();
      const page = await context.newPage();
      const errors: string[] = [];
      page.on("console", (message) => {
        if (message.type() === "error") errors.push(message.text());
      });
      await page.goto(`${store.address}${PRODUCT}`);
      await settle(page);
      expect(errors).toEqual(["Meyar demo: planted console error"]);
      await context.close();
    } finally {
      await store.close();
    }
  });
});

describe("the late payment event (T-S5)", () => {
  const context = {
    page: "checkout" as const,
    items: [
      { id: "dates-sukkari", name: "تمر سكري", category: "dates", priceHalalas: 5750, quantity: 1 },
    ],
  };

  it("is planned on a checkout page only when track-after-latch is on", () => {
    const both = tagConfig(context, {
      switches: parseSwitches([], ["track-after-latch"]),
    });
    expect(both.late?.afterMs).toBe(300);
    expect(both.late?.events.map((event) => event.tag === "ga4" && event.name)).toEqual([
      "add_payment_info",
    ]);
    for (const traps of [[], ["one-page-cod"]]) {
      expect(tagConfig(context, { switches: parseSwitches([], traps) }).late).toBeUndefined();
    }
    const product = { page: "product" as const, items: context.items };
    expect(
      tagConfig(product, { switches: parseSwitches([], ["track-after-latch"]) }).late,
    ).toBeUndefined();
  });
});

// Spec 010, T035: the tag that sends each GA4 event to two made-up measurement ids, as a store with two accounts does.
describe("the tag that sends each event to two accounts (T035)", () => {
  const product = {
    page: "product" as const,
    items: [
      { id: "dates-sukkari", name: "تمر سكري", category: "dates", priceHalalas: 5750, quantity: 1 },
    ],
  };

  it("sends the GA4 plan to both made-up ids only with tag-two-accounts on", () => {
    const two = tagConfig(product, { switches: parseSwitches([], [], ["tag-two-accounts"]) });
    expect(two.ga4Queries?.map((query) => new URLSearchParams(query).get("tid"))).toEqual([
      "G-MEYAR0DEMO",
      "G-MEYAR0TWIN",
    ]);
    const one = tagConfig(product, { switches: parseSwitches([], []) });
    expect(one.ga4Queries).toBeUndefined();
  });

  it("sends each GA4 add_to_cart once to each account", async () => {
    const sent = await journey([], ["tag-two-accounts"]);
    const accounts = sent.ga4
      .filter((line) => line.name === "add_to_cart")
      .map((line) => line.account)
      .sort();
    expect(accounts).toEqual(["G-MEYAR0DEMO", "G-MEYAR0TWIN"]);
  });

  it("sends track-twice's extra add_to_cart to each account, so each account has two", async () => {
    const sent = await journey(["track-twice"], ["tag-two-accounts"]);
    const accounts = sent.ga4
      .filter((line) => line.name === "add_to_cart")
      .map((line) => line.account)
      .sort();
    expect(accounts).toEqual(["G-MEYAR0DEMO", "G-MEYAR0DEMO", "G-MEYAR0TWIN", "G-MEYAR0TWIN"]);
  });
});
