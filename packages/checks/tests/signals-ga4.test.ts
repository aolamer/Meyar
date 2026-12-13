import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { identifyingNames, splitParams } from "../src/signals/identifying.js";
import { parseGa4 } from "../src/signals/parsers/ga4.js";
import type { TrackingEndpoint, TrackingRequestInput } from "../src/signals/types.js";

const FIXTURES = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "fixtures",
  "signals",
  "ga4",
);

const ENDPOINT: TrackingEndpoint = {
  id: "ga4",
  platform: "ga4",
  hosts: ["*.google-analytics.com"],
  paths: ["/g/collect"],
  format: "ga4",
};

function sample(name: string): TrackingRequestInput {
  return JSON.parse(readFileSync(path.join(FIXTURES, name), "utf8")) as TrackingRequestInput;
}

describe("parseGa4", () => {
  it("reads one event from a GET query", () => {
    const events = parseGa4(sample("get-page-view.json"), ENDPOINT);
    expect(events).toHaveLength(1);
    const [event] = events;
    expect(event?.name).toBe("page_view");
    // The short names come out under their documented names (T036, FR-048).
    expect(event?.params.page_location).toBe("https://shop.example.test/en/");
    expect(event?.params.page_title).toBe("Example Store");
    expect(event?.params.tid).toBe("G-TEST0001");
    expect(event?.params.language).toBe("en-us");
    expect(event?.params).not.toHaveProperty("dl");
    expect(event?.params).not.toHaveProperty("ul");
    expect(event?.params).not.toHaveProperty("en");
    expect(event?.params).not.toHaveProperty("items");
    expect(event?.consentSignal).toBe("granted");
  });

  it("reads several events from a batched POST body, sharing the query's fields", () => {
    const events = parseGa4(sample("post-batch.json"), ENDPOINT);
    expect(events.map((event) => event.name)).toEqual(["view_item", "add_to_cart", "page_view"]);

    const [viewItem, addToCart, pageView] = events;
    // The shared fields of the query reach every line; the line's own fields win.
    for (const event of events) {
      expect(event.params.currency).toBe("SAR");
      expect(event.params.tid).toBe("G-TEST0001");
      expect(event.consentSignal).toBe("granted");
    }
    expect(viewItem?.params.value).toBe(99.5);
    expect(viewItem?.params.currency_source).toBe("store");
    expect(addToCart?.params.value).toBe(99.5);
    expect(pageView?.params.page_title).toBe("Sample Shirt");
    expect(pageView?.params["user.membership"]).toBe("gold");
  });

  it("reads the items pr1 to prN into a list of GA4 item objects", () => {
    const [viewItem, addToCart] = parseGa4(sample("post-batch.json"), ENDPOINT);
    expect(viewItem?.params.items).toEqual([
      {
        item_id: "SKU-1",
        item_name: "Sample Shirt",
        item_brand: "Example",
        item_category: "Apparel",
        price: 99.5,
        quantity: 1,
        index: "search",
      },
    ]);
    expect(addToCart?.params.items).toEqual([
      { item_id: "SKU-1", item_name: "Sample Shirt", price: 99.5, quantity: 2, colour: "blue" },
    ]);
  });

  it("reads the consent state from gcs: denied, granted and unknown", () => {
    const [denied] = parseGa4(sample("consent-denied.json"), ENDPOINT);
    expect(denied?.consentSignal).toBe("denied");
    expect(denied?.params.value).toBe(120);
    expect(denied?.params.transaction_id).toBe("TEST-ORDER-1");

    const unknown = parseGa4(
      {
        url: "https://www.google-analytics.com/g/collect?en=page_view&gcs=G1--",
        method: "GET",
        body: null,
        contentType: null,
      },
      ENDPOINT,
    );
    expect(unknown[0]?.consentSignal).toBe("unknown");

    const noConsent = parseGa4(
      {
        url: "https://www.google-analytics.com/g/collect?en=page_view",
        method: "GET",
        body: null,
        contentType: null,
      },
      ENDPOINT,
    );
    expect(noConsent[0]).not.toHaveProperty("consentSignal");
  });

  it("keeps identifying fields as raw params under their own names", () => {
    const [event] = parseGa4(sample("get-page-view.json"), ENDPOINT);
    expect(event?.params).toHaveProperty("cid");
    expect(event?.params).toHaveProperty("ga_session_id");
    expect(event?.params).not.toHaveProperty("sid");
  });

  it("returns nothing for a request with no event", () => {
    expect(parseGa4(sample("no-event.json"), ENDPOINT)).toEqual([]);
    expect(
      parseGa4(
        {
          url: "https://region1.google-analytics.com/g/collect?v=2",
          method: "POST",
          body: "",
          contentType: null,
        },
        ENDPOINT,
      ),
    ).toEqual([]);
  });

  it("never throws on garbage input", () => {
    const garbage: TrackingRequestInput[] = [
      { url: "not a url", method: "POST", body: "\u0000\u0001", contentType: null },
      {
        url: "https://www.google-analytics.com/g/collect",
        method: "GET",
        body: "%%%=%%%&&==",
        contentType: null,
      },
      {
        url: "https://www.google-analytics.com/g/collect?en=x",
        method: "POST",
        body: "\n\n\r\nen=\n",
        contentType: null,
      },
      {
        url: "https://www.google-analytics.com/g/collect?en=x&pr1=~~~",
        method: "GET",
        body: null,
        contentType: null,
      },
    ];
    for (const request of garbage) {
      expect(() => parseGa4(request, ENDPOINT)).not.toThrow();
      expect(Array.isArray(parseGa4(request, ENDPOINT))).toBe(true);
    }
    expect(parseGa4(garbage[0] as TrackingRequestInput, ENDPOINT)).toEqual([]);
  });
});

// Spec 010, T035: the account a GA4 event went to is its query's tid. It is kept in memory only.
describe("parseGa4 account (T035)", () => {
  it("names the account by the query's tid", () => {
    const request: TrackingRequestInput = {
      url: "https://www.google-analytics.com/g/collect?v=2&tid=G-TEST0001&en=page_view",
      method: "GET",
      body: null,
      contentType: null,
    };
    expect(parseGa4(request, ENDPOINT).map((event) => event.account)).toEqual(["G-TEST0001"]);
  });

  it("gives every event of a batch the query's account", () => {
    const request: TrackingRequestInput = {
      url: "https://www.google-analytics.com/g/collect?v=2&tid=G-TEST0002",
      method: "POST",
      body: "en=view_item\nen=add_to_cart",
      contentType: "text/plain",
    };
    const events = parseGa4(request, ENDPOINT);
    expect(events.map((event) => event.account)).toEqual(["G-TEST0002", "G-TEST0002"]);
  });

  it("leaves the account undefined when the request names no tid", () => {
    const request: TrackingRequestInput = {
      url: "https://www.google-analytics.com/g/collect?v=2&en=page_view",
      method: "GET",
      body: null,
      contentType: null,
    };
    expect(parseGa4(request, ENDPOINT)[0]?.account).toBeUndefined();
  });
});

// Spec 010, T036 (FR-048): the short names of GA4 parameters come out under their documented names.
function get(query: string): TrackingRequestInput {
  return {
    url: `https://www.google-analytics.com/g/collect?v=2&tid=G-TEST0001&en=page_view&${query}`,
    method: "GET",
    body: null,
    contentType: null,
  };
}

describe("parseGa4 documented names (T036)", () => {
  it("gives each short name its documented name", () => {
    const [event] = parseGa4(
      get(
        "dl=https%3A%2F%2Fshop.example.test%2F&dt=Home&dr=https%3A%2F%2Fsearch.example.test%2F&ul=ar-sa&sr=390x844&sid=17&sct=2&_et=120",
      ),
      ENDPOINT,
    );
    expect(event?.params).toMatchObject({
      page_location: "https://shop.example.test/",
      page_title: "Home",
      page_referrer: "https://search.example.test/",
      language: "ar-sa",
      screen_resolution: "390x844",
      ga_session_id: "17",
      ga_session_number: "2",
      engagement_time_msec: 120,
    });
    for (const short of ["dl", "dt", "dr", "ul", "sr", "sid", "sct", "_et"]) {
      expect(event?.params).not.toHaveProperty(short);
    }
  });

  it("reads _et as a number, and a value that is not one as text", () => {
    const [number] = parseGa4(get("_et=45"), ENDPOINT);
    expect(number?.params.engagement_time_msec).toBe(45);
    const [text] = parseGa4(get("_et=soon"), ENDPOINT);
    expect(text?.params.engagement_time_msec).toBe("soon");
  });

  it("lets an explicit ep. or epn. parameter of the same event win over the short name", () => {
    const [text] = parseGa4(
      get(
        "dl=https%3A%2F%2Fold.example.test%2F&ep.page_location=https%3A%2F%2Fnew.example.test%2F",
      ),
      ENDPOINT,
    );
    expect(text?.params.page_location).toBe("https://new.example.test/");
    const [number] = parseGa4(get("_et=10&epn.engagement_time_msec=99"), ENDPOINT);
    expect(number?.params.engagement_time_msec).toBe(99);
    // The order in the query does not matter.
    const [reversed] = parseGa4(
      get(
        "ep.page_location=https%3A%2F%2Fnew.example.test%2F&dl=https%3A%2F%2Fold.example.test%2F",
      ),
      ENDPOINT,
    );
    expect(reversed?.params.page_location).toBe("https://new.example.test/");
  });

  it("keeps the class of each short name's long form: no identifying name is added or lost", () => {
    // Before T036 each short name was an other name (its name shown, its value dropped unless planned).
    // Under its documented name it must still be one, so the privacy of a store's request does not change.
    const sent = ["dl", "dt", "dr", "ul", "sr", "sid", "sct", "_et"].map((short) => `${short}=x`);
    const [event] = parseGa4(get(sent.join("&")), ENDPOINT);
    const split = splitParams(event?.params ?? {}, [], identifyingNames());
    expect(split.identifying).toEqual([]);
    expect(split.otherNames).toEqual(
      expect.arrayContaining([
        "engagement_time_msec",
        "ga_session_id",
        "ga_session_number",
        "language",
        "page_location",
        "page_referrer",
        "page_title",
        "screen_resolution",
      ]),
    );
  });

  it("reads a documented name that a request sends in full the same way", () => {
    const [event] = parseGa4(get("page_location=https%3A%2F%2Fshop.example.test%2F"), ENDPOINT);
    expect(event?.params.page_location).toBe("https://shop.example.test/");
  });
});

// Spec 010, T077 (research 19): the products of an event, with a `~` in a value doubled, and custom product fields.
describe("parseGa4 products and custom fields (T077)", () => {
  // The sample recorded on 2026-12-13 with Google's gtag.js (research 19), character by character.
  const RECORDED =
    "pr1=idSKU1~nmOne~pr57.5~qt1~lisearch_results~lnSearch results~lp2~piP1~pnPromo~cnC~csS~k0search_term~v0coffee~~beans~k1origin_kind~v1search";

  function product(text: string): Record<string, string | number>[] {
    const [event] = parseGa4(get(text), ENDPOINT);
    return (event?.params.items ?? []) as Record<string, string | number>[];
  }

  it("reads the recorded sample exactly, with the promotion and custom fields under their names", () => {
    expect(product(RECORDED)).toEqual([
      {
        item_id: "SKU1",
        item_name: "One",
        price: 57.5,
        quantity: 1,
        item_list_id: "search_results",
        item_list_name: "Search results",
        index: "2",
        promotion_id: "P1",
        promotion_name: "Promo",
        creative_name: "C",
        creative_slot: "S",
        search_term: "coffee~beans",
        origin_kind: "search",
      },
    ]);
  });

  it("reads a doubled ~ as one ~ at the start, in the middle and at the end of a value", () => {
    const items = product(
      "pr1=idP1~nm~~Start~qt1&pr2=idP2~nmMid~~Dle~qt1&pr3=idP3~nmEnd~~~qt1&pr4=idP4~nmTail~~",
    );
    expect(items).toEqual([
      { item_id: "P1", item_name: "~Start", quantity: 1 },
      { item_id: "P2", item_name: "Mid~Dle", quantity: 1 },
      { item_id: "P3", item_name: "End~", quantity: 1 },
      { item_id: "P4", item_name: "Tail~" },
    ]);
  });

  it("drops a k without its v, and a v without its k, and never names a field k0", () => {
    const [item] = product("pr1=idA~k2orphan~qt1~v3lone");
    expect(item).toEqual({ item_id: "A", quantity: 1 });
    expect(item).not.toHaveProperty("k0");
    expect(item).not.toHaveProperty("k2");
    expect(item).not.toHaveProperty("v3");
  });

  it("reads the custom indices 0 to 9 and A to Q, the last as Q", () => {
    const [item] = product("pr1=idA~kAcolour~vAred~kQlast~vQend~k9size~v9L");
    expect(item).toMatchObject({ colour: "red", last: "end", size: "L" });
  });

  it("keeps the documented field, and drops a custom field of the same name", () => {
    const [item] = product("pr1=idA~nmTea~pnPromo~k0item_name~v0Custom~k1promotion_name~v1Other");
    expect(item).toMatchObject({ item_name: "Tea", promotion_name: "Promo" });
  });

  it("cuts a custom name at 40 characters and a custom value at 100", () => {
    const longName = "n".repeat(45);
    const longValue = "v".repeat(120);
    const [item] = product(`pr1=idA~k0${longName}~v0${longValue}`);
    expect(item).toEqual({ item_id: "A", ["n".repeat(40)]: "v".repeat(100) });
  });

  it("keeps all 27 custom pairs, and no name reaches an object's prototype", () => {
    const indices = "0123456789ABCDEFGHIJKLMNOPQ".split("");
    const pairs = indices.map((index) => `k${index}f${index}~v${index}x${index}`).join("~");
    const [item] = product(`pr1=idA~${pairs}`);
    expect(Object.keys(item ?? {})).toHaveLength(28);
    expect(item).toMatchObject({ f0: "x0", fQ: "xQ" });

    const [hostile] = product("pr1=idA~k0__proto__~v0polluted~k1constructor~v1bad~k2toString~v2no");
    expect(hostile).toEqual({ item_id: "A" });
    expect(Object.getPrototypeOf(hostile)).toBe(Object.prototype);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });
});
