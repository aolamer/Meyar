import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { identifyingNames, splitParams } from "../src/signals/identifying.js";
import { parseSnap } from "../src/signals/parsers/snap.js";
import { parseTiktok } from "../src/signals/parsers/tiktok.js";
import type { TrackingEndpoint, TrackingRequestInput } from "../src/signals/types.js";

const FIXTURES_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures", "signals");
const IDENTIFYING = identifyingNames();

function loadFixture(format: "tiktok" | "snap", file: string): TrackingRequestInput {
  const full = path.join(FIXTURES_DIR, format, file);
  return JSON.parse(fs.readFileSync(full, "utf8")) as TrackingRequestInput;
}

const TIKTOK_ENDPOINT: TrackingEndpoint = {
  id: "tiktok",
  platform: "tiktok",
  hosts: ["analytics.tiktok.com"],
  paths: ["/api/v2/pixel", "/api/v1/track", "/api/v2/track"],
  format: "tiktok",
};

const SNAP_ENDPOINT: TrackingEndpoint = {
  id: "snap",
  platform: "snap",
  hosts: ["tr.snapchat.com", "tr6.snapchat.com", "tr-shadow.snapchat.com"],
  paths: ["/p", "/gateway/p"],
  format: "snap",
};

describe("parseTiktok", () => {
  it("parses a single pixel event, maps contents to items, and preserves context dotted keys", () => {
    const req = loadFixture("tiktok", "add-to-cart.json");
    const events = parseTiktok(req, TIKTOK_ENDPOINT);

    expect(events).toHaveLength(1);
    const event = events[0];
    expect(event?.name).toBe("AddToCart");
    expect(event?.params.currency).toBe("SAR");
    expect(event?.params.value).toBe(57.5);
    expect(event?.params.content_type).toBe("product");
    expect(event?.params.items).toEqual([
      {
        content_id: "SKU-101",
        content_name: "Cardamom Coffee",
        price: 57.5,
        quantity: 1,
      },
    ]);
    expect(event?.params["context.page.url"]).toBe("https://store.example/p/cardamom-coffee");
    expect(event?.params["context.page.referrer"]).toBe("https://store.example/search?q=coffee");

    // Identifying keys are kept by dotted name so splitParams drops their values downstream.
    const keys = Object.keys(event?.params ?? {});
    expect(keys).toContain("context.user.email");
    expect(keys).toContain("context.user.phone_number");
    expect(keys).toContain("context.user.external_id");

    const split = splitParams(
      event?.params ?? {},
      ["currency", "value", "items", "context.user.email"],
      IDENTIFYING,
    );
    expect(split.identifying).toEqual([
      "context.user.email",
      "context.user.external_id",
      "context.user.phone_number",
    ]);
    expect(JSON.stringify(split)).not.toContain("SYNTHETIC-");
  });

  it("parses batched events and inherits shared batch context", () => {
    const req = loadFixture("tiktok", "batch.json");
    const events = parseTiktok(req, TIKTOK_ENDPOINT);

    expect(events).toHaveLength(2);
    expect(events[0]?.name).toBe("ViewContent");
    expect(events[0]?.params.value).toBe(115);
    expect(events[0]?.params.items).toEqual([{ content_id: "SKU-202", price: 115, quantity: 1 }]);
    expect(events[0]?.params["context.page.url"]).toBe("https://store.example/p/dates-box");
    expect(Object.keys(events[0]?.params ?? {})).toContain("context.user.sha256_email");

    expect(events[1]?.name).toBe("AddToCart");
    expect(events[1]?.params.currency).toBe("SAR");
    expect(events[1]?.params.quantity).toBe(1);
    expect(events[1]?.params["context.page.referrer"]).toBe("https://store.example/");
  });

  it("returns no events for /act, inter, and perf paths", () => {
    expect(parseTiktok(loadFixture("tiktok", "act.json"), TIKTOK_ENDPOINT)).toEqual([]);

    for (const suffix of ["/api/v2/pixel/inter", "/api/v2/pixel/perf", "/api/v2/pixel_perf/"]) {
      const req: TrackingRequestInput = {
        url: `https://analytics.tiktok.com${suffix}`,
        method: "POST",
        contentType: "application/json",
        body: JSON.stringify({ event: "Pageview" }),
      };
      expect(parseTiktok(req, TIKTOK_ENDPOINT)).toEqual([]);
    }
  });

  it("returns [] without throwing on malformed or garbage inputs", () => {
    const badInputs: TrackingRequestInput[] = [
      {
        url: "https://analytics.tiktok.com/api/v2/pixel",
        method: "POST",
        contentType: "application/json",
        body: null,
      },
      {
        url: "https://analytics.tiktok.com/api/v2/pixel",
        method: "POST",
        contentType: "application/json",
        body: "{broken json",
      },
      {
        url: "https://analytics.tiktok.com/api/v2/pixel",
        method: "POST",
        contentType: "application/json",
        body: "42",
      },
      {
        url: "https://analytics.tiktok.com/api/v2/pixel",
        method: "POST",
        contentType: "application/json",
        body: JSON.stringify({ properties: { value: 10 } }),
      },
      {
        url: ":::not-a-url:::",
        method: "POST",
        contentType: null,
        body: "<<<garbage>>>",
      },
    ];

    for (const input of badInputs) {
      expect(() => parseTiktok(input, TIKTOK_ENDPOINT)).not.toThrow();
      expect(parseTiktok(input, TIKTOK_ENDPOINT)).toEqual([]);
    }
  });
});

describe("parseSnap", () => {
  it("parses a form body with price as number, currency, e_* fields, and identifying keys", () => {
    const req = loadFixture("snap", "add-cart-form.json");
    const events = parseSnap(req, SNAP_ENDPOINT);

    expect(events).toHaveLength(1);
    const event = events[0];
    expect(event?.name).toBe("ADD_CART");
    expect(event?.params.price).toBe(57.5);
    expect(event?.params.currency).toBe("SAR");
    expect(event?.params.e_iids).toBe("SKU-101");
    expect(event?.params.e_ni).toBe("1");
    expect(event?.params.e_ic).toBe("coffee");
    expect(event?.params.e_tid).toBe("TX-101");
    expect(event?.params.e_desc).toBe("Cardamom Coffee");

    const keys = Object.keys(event?.params ?? {});
    expect(keys).toContain("u_hem");
    expect(keys).toContain("u_hpn");
    expect(keys).toContain("u_scsid");
    expect(keys).toContain("client_dedup_id");

    const split = splitParams(event?.params ?? {}, ["price", "currency", "u_hem"], IDENTIFYING);
    expect(split.params).toEqual({ price: 57.5, currency: "SAR" });
    expect(split.identifying).toEqual(["client_dedup_id", "u_hem", "u_hpn", "u_scsid"]);
    expect(JSON.stringify(split)).not.toContain("SYNTHETIC-");
  });

  it("parses a JSON list of requests", () => {
    const req = loadFixture("snap", "batch-json.json");
    const events = parseSnap(req, SNAP_ENDPOINT);

    expect(events).toHaveLength(2);
    expect(events[0]?.name).toBe("PAGE_VIEW");
    expect(Object.keys(events[0]?.params ?? {})).toContain("u_scsid");

    expect(events[1]?.name).toBe("ADD_CART");
    expect(events[1]?.params.price).toBe(120.25);
    expect(events[1]?.params.currency).toBe("SAR");
    expect(events[1]?.params.e_iids).toBe("SKU-101,SKU-202");
    expect(events[1]?.params.e_ni).toBe(2);
    expect(Object.keys(events[1]?.params ?? {})).toContain("u_hem");
  });

  it("handles zero price, non-numeric price, and GET query fallback", () => {
    const zeroPrice: TrackingRequestInput = {
      url: "https://tr.snapchat.com/p",
      method: "POST",
      contentType: "application/x-www-form-urlencoded",
      body: "ev=VIEW_CONTENT&e_pr=0&e_cur=SAR",
    };
    expect(parseSnap(zeroPrice, SNAP_ENDPOINT)[0]?.params.price).toBe(0);

    const nonNumeric: TrackingRequestInput = {
      url: "https://tr.snapchat.com/p",
      method: "POST",
      contentType: "application/x-www-form-urlencoded",
      body: "ev=VIEW_CONTENT&e_pr=free",
    };
    expect(parseSnap(nonNumeric, SNAP_ENDPOINT)[0]?.params.price).toBe("free");

    const getHit: TrackingRequestInput = {
      url: "https://tr.snapchat.com/p?ev=PAGE_VIEW&e_cur=SAR",
      method: "GET",
      contentType: null,
      body: null,
    };
    expect(parseSnap(getHit, SNAP_ENDPOINT)).toEqual([
      { name: "PAGE_VIEW", params: { currency: "SAR" } },
    ]);
  });

  it("returns [] without throwing on malformed or garbage inputs", () => {
    const badInputs: TrackingRequestInput[] = [
      {
        url: "https://tr.snapchat.com/p",
        method: "POST",
        contentType: "application/json",
        body: "[broken",
      },
      {
        url: "https://tr.snapchat.com/p",
        method: "POST",
        contentType: "application/x-www-form-urlencoded",
        body: "e_pr=50&e_cur=SAR",
      },
      {
        url: ":::not-a-url:::",
        method: "GET",
        contentType: null,
        body: null,
      },
      {
        url: "https://tr.snapchat.com/p",
        method: "POST",
        contentType: null,
        body: "plain garbage without equals",
      },
    ];

    for (const input of badInputs) {
      expect(() => parseSnap(input, SNAP_ENDPOINT)).not.toThrow();
      expect(parseSnap(input, SNAP_ENDPOINT)).toEqual([]);
    }
  });
});
