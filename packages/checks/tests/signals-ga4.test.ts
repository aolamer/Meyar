import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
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
    expect(event?.params.dl).toBe("https://shop.example.test/en/");
    expect(event?.params.dt).toBe("Example Store");
    expect(event?.params.tid).toBe("G-TEST0001");
    expect(event?.params.ul).toBe("en-us");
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
      { item_id: "SKU-1", item_name: "Sample Shirt", price: 99.5, quantity: 2 },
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
    expect(event?.params).toHaveProperty("sid");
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
