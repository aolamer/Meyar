import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { parseMeta } from "../src/signals/parsers/meta.js";
import type { TrackingEndpoint, TrackingRequestInput } from "../src/signals/types.js";

const FIXTURES = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "fixtures",
  "signals",
  "meta",
);

const ENDPOINT: TrackingEndpoint = {
  id: "meta",
  platform: "meta",
  hosts: ["www.facebook.com", "facebook.com"],
  paths: ["/tr"],
  format: "meta",
};

function sample(name: string): TrackingRequestInput {
  return JSON.parse(readFileSync(path.join(FIXTURES, name), "utf8")) as TrackingRequestInput;
}

describe("parseMeta", () => {
  it("reads one event from a GET image request, with cd[...] as parameters", () => {
    const events = parseMeta(sample("get-view-content.json"), ENDPOINT);
    expect(events).toHaveLength(1);
    const [event] = events;
    expect(event?.name).toBe("ViewContent");
    expect(event?.params.value).toBe(99.5);
    expect(event?.params.currency).toBe("SAR");
    expect(event?.params.content_ids).toBe("SKU-1");
    expect(event?.params.content_type).toBe("product");
    expect(event?.params.dl).toBe("https://shop.example.test/en/product/sample-shirt");
    expect(event?.params.id).toBe("900000000000001");
    // cd[...] is renamed, so no bracketed cd name is left behind; ev is the name, not a parameter.
    expect(event?.params).not.toHaveProperty("cd[value]");
    expect(event?.params).not.toHaveProperty("ev");
  });

  it("keeps ud[...] under its bracketed name, so the identifying check can name it", () => {
    const [event] = parseMeta(sample("get-view-content.json"), ENDPOINT);
    expect(event?.params).toHaveProperty("ud[em]");
    expect(event?.params).toHaveProperty("ud[ph]");
    expect(event?.params).toHaveProperty("fbp");
    expect(event?.params).toHaveProperty("fbc");
    expect(event?.params).not.toHaveProperty("em");
  });

  it("reads a POST form, with cd[contents] as a list of objects", () => {
    const [event] = parseMeta(sample("post-form-purchase.json"), ENDPOINT);
    expect(event?.name).toBe("Purchase");
    expect(event?.params.value).toBe(109.5);
    expect(event?.params.num_items).toBe(3);
    expect(event?.params.currency).toBe("SAR");
    expect(event?.params.contents).toEqual([
      { id: "SKU-1", quantity: 2, item_price: 49.75 },
      { id: "SKU-2", quantity: 1, item_price: 10 },
    ]);
    expect(event?.params).toHaveProperty("ud[em]");
  });

  it("keeps cd[contents] as text when it is not a JSON array of objects", () => {
    for (const contents of ['["SKU-1"]', '{"id":"SKU-1"}', "not json"]) {
      const request: TrackingRequestInput = {
        url: `https://www.facebook.com/tr/?ev=AddToCart&cd%5Bcontents%5D=${encodeURIComponent(contents)}`,
        method: "GET",
        body: null,
        contentType: null,
      };
      const [event] = parseMeta(request, ENDPOINT);
      expect(event?.params.contents).toBe(contents);
    }
  });

  it("reads a multipart form body", () => {
    const [event] = parseMeta(sample("post-multipart-lead.json"), ENDPOINT);
    expect(event?.name).toBe("Lead");
    expect(event?.params.content_name).toBe("Newsletter signup");
    expect(event?.params).toHaveProperty("ud[external_id]");
  });

  it("returns nothing for a request with no ev", () => {
    expect(parseMeta(sample("no-event.json"), ENDPOINT)).toEqual([]);
  });

  it("never throws on garbage input", () => {
    const garbage: TrackingRequestInput[] = [
      { url: "not a url", method: "POST", body: "\u0000\u0001", contentType: null },
      {
        url: "https://www.facebook.com/tr/?ev=Lead",
        method: "POST",
        body: "--x\r\n\r\n",
        contentType: "multipart/form-data; boundary=x",
      },
      {
        url: "https://www.facebook.com/tr/",
        method: "POST",
        body: '{"ev":',
        contentType: "application/json",
      },
      {
        url: "https://www.facebook.com/tr/?ev=Lead&cd%5Bcontents%5D=%5B1%5D",
        method: "GET",
        body: null,
        contentType: null,
      },
    ];
    for (const request of garbage) {
      expect(() => parseMeta(request, ENDPOINT)).not.toThrow();
      expect(Array.isArray(parseMeta(request, ENDPOINT))).toBe(true);
    }
    expect(parseMeta(garbage[0] as TrackingRequestInput, ENDPOINT)).toEqual([]);
    expect(parseMeta(garbage[2] as TrackingRequestInput, ENDPOINT)).toEqual([]);
  });
});

// Spec 010, T035: the account a Meta event went to is its pixel id. It is kept in memory only.
describe("parseMeta account (T035)", () => {
  it("names the account by the pixel id", () => {
    const request: TrackingRequestInput = {
      url: "https://www.facebook.com/tr?id=1000000000000001&ev=AddToCart",
      method: "GET",
      body: null,
      contentType: null,
    };
    expect(parseMeta(request, ENDPOINT)[0]?.account).toBe("1000000000000001");
  });

  it("leaves the account undefined when the request names no pixel", () => {
    const request: TrackingRequestInput = {
      url: "https://www.facebook.com/tr?ev=AddToCart",
      method: "GET",
      body: null,
      contentType: null,
    };
    expect(parseMeta(request, ENDPOINT)[0]?.account).toBeUndefined();
  });
});
