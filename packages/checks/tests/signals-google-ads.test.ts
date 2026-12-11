import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { identifyingNames, splitParams } from "../src/signals/identifying.js";
import { parseGoogleAds } from "../src/signals/parsers/google-ads.js";
import type { TrackingEndpoint, TrackingRequestInput } from "../src/signals/types.js";

const FIXTURES_DIR = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "fixtures",
  "signals",
  "google_ads",
);
const IDENTIFYING = identifyingNames();

function loadFixture(file: string): TrackingRequestInput {
  return JSON.parse(fs.readFileSync(path.join(FIXTURES_DIR, file), "utf8")) as TrackingRequestInput;
}

const GOOGLE_ADS_ENDPOINT: TrackingEndpoint = {
  id: "google_ads",
  platform: "google_ads",
  hosts: ["www.googleadservices.com", "www.google.com", "googleads.g.doubleclick.net"],
  paths: ["/pagead/conversion/", "/pagead/1p-conversion/", "/pagead/viewthroughconversion/"],
  format: "google_ads",
};

describe("parseGoogleAds", () => {
  it("reads the conversion label, numeric value, currency, account, gtag event, and enhanced-conversion fields", () => {
    const req = loadFixture("conversion.json");
    const events = parseGoogleAds(req, GOOGLE_ADS_ENDPOINT);

    expect(events).toHaveLength(1);
    const event = events[0];
    expect(event?.name).toBe("AbCdEfGhIj123");
    expect(event?.params.value).toBe(57.5);
    expect(event?.params.currency).toBe("SAR");
    expect(event?.params.oid).toBe("ORD-101");
    expect(event?.params.account).toBe("AW-123456789");
    expect(event?.params.event).toBe("conversion");

    const keys = Object.keys(event?.params ?? {});
    expect(keys).toContain("em");
    expect(keys).toContain("gclid");

    const split = splitParams(event?.params ?? {}, ["value", "currency", "oid", "em"], IDENTIFYING);
    expect(split.params).toEqual({ value: 57.5, currency: "SAR", oid: "ORD-101" });
    expect(split.identifying).toEqual(["em", "gclid"]);
    expect(JSON.stringify(split)).not.toContain("SYNTHETIC-");
  });

  it("falls back to the path conversion kind when no label is sent", () => {
    const viewthrough = parseGoogleAds(loadFixture("viewthrough.json"), GOOGLE_ADS_ENDPOINT);
    expect(viewthrough).toHaveLength(1);
    expect(viewthrough[0]?.name).toBe("viewthroughconversion");
    expect(viewthrough[0]?.params.value).toBe(120);
    expect(viewthrough[0]?.params.currency).toBe("SAR");
    expect(viewthrough[0]?.params.account).toBe("AW-987654321");
    expect(viewthrough[0]?.params.event).toBe("view_item");

    const firstParty = parseGoogleAds(loadFixture("1p-conversion.json"), GOOGLE_ADS_ENDPOINT);
    expect(firstParty).toHaveLength(1);
    expect(firstParty[0]?.name).toBe("1p-conversion");
    expect(firstParty[0]?.params.value).toBe(89.5);
    expect(firstParty[0]?.params.currency).toBe("SAR");
    expect(firstParty[0]?.params.account).toBe("AW-555666777");
  });

  it("supports POST form bodies and preserves zero or non-numeric values safely", () => {
    const postHit: TrackingRequestInput = {
      url: "https://www.googleadservices.com/pagead/conversion/123456789/",
      method: "POST",
      contentType: "application/x-www-form-urlencoded",
      body: "label=PostLabel99&value=0&currency_code=SAR",
    };
    const events = parseGoogleAds(postHit, GOOGLE_ADS_ENDPOINT);
    expect(events).toHaveLength(1);
    expect(events[0]?.name).toBe("PostLabel99");
    expect(events[0]?.params.value).toBe(0);
    expect(events[0]?.params.currency).toBe("SAR");

    const badNum: TrackingRequestInput = {
      url: "https://www.googleadservices.com/pagead/conversion/123456789/?label=Test&value=bad",
      method: "GET",
      contentType: null,
      body: null,
    };
    expect(parseGoogleAds(badNum, GOOGLE_ADS_ENDPOINT)[0]?.params.value).toBe("bad");
  });

  it("returns [] without throwing on unreadable or garbage inputs", () => {
    const badInputs: TrackingRequestInput[] = [
      {
        url: ":::not-a-url:::",
        method: "GET",
        contentType: null,
        body: null,
      },
      {
        url: "https://www.googleadservices.com/other/path?value=10",
        method: "GET",
        contentType: null,
        body: null,
      },
      {
        url: "https://www.googleadservices.com/other/path",
        method: "POST",
        contentType: "application/json",
        body: "{not form",
      },
    ];

    for (const input of badInputs) {
      expect(() => parseGoogleAds(input, GOOGLE_ADS_ENDPOINT)).not.toThrow();
      expect(parseGoogleAds(input, GOOGLE_ADS_ENDPOINT)).toEqual([]);
    }
  });
});
