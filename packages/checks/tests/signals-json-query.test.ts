import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { identifyingNames, splitParams } from "../src/signals/identifying.js";
import { MAX_JSON_BODY_BYTES, parseJson } from "../src/signals/parsers/json.js";
import { MAX_QUERY_BODY_BYTES, parseQuery } from "../src/signals/parsers/query.js";
import type { TrackingEndpoint, TrackingRequestInput } from "../src/signals/types.js";

const FIXTURES_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures", "signals");
const IDENTIFYING = identifyingNames();

function loadFixture(format: "json" | "query", file: string): TrackingRequestInput {
  const full = path.join(FIXTURES_DIR, format, file);
  return JSON.parse(fs.readFileSync(full, "utf8")) as TrackingRequestInput;
}

describe("parseJson", () => {
  const clientLogEndpoint: TrackingEndpoint = {
    id: "store_log",
    platform: "store",
    hosts: ["self"],
    paths: ["/_storefront/client-log"],
    format: "json",
    event_field: "name",
    params_field: "data",
  };

  it("parses a storefront client-log envelope and flattens nested params one level", () => {
    const req = loadFixture("json", "client-log.json");
    const events = parseJson(req, clientLogEndpoint);

    expect(events).toHaveLength(1);
    expect(events[0]?.name).toBe("add_to_cart");
    expect(events[0]?.params).toEqual({
      value: 57.5,
      currency: "SAR",
      "meta.source": "web",
      "meta.qty": 1,
      items: [{ sku: "SKU-101", price: 57.5 }],
    });
  });

  it("parses a top-level JSON array with dot-path event_field and params_field", () => {
    const endpoint: TrackingEndpoint = {
      id: "first_party_list",
      platform: "store",
      hosts: ["self"],
      paths: ["/api/track"],
      format: "json",
      event_field: "meta.event",
      params_field: "payload.props",
    };

    const events = parseJson(loadFixture("json", "list-body.json"), endpoint);
    expect(events).toHaveLength(2);
    expect(events[0]).toEqual({
      name: "view_item",
      params: {
        value: 57.5,
        currency: "SAR",
        "discount.rate": 0.15,
      },
    });
    expect(events[1]).toEqual({
      name: "add_to_cart",
      params: {
        value: 57.5,
        currency: "SAR",
      },
    });
  });

  it("parses a single top-level event object and skips nesting beyond one level", () => {
    const req: TrackingRequestInput = {
      url: "https://store.example/_storefront/client-log",
      method: "POST",
      contentType: "application/json",
      body: JSON.stringify({
        name: "search",
        data: {
          query: "coffee",
          filter: { in_stock: true, deep: { ignored: 1 } },
        },
      }),
    };

    const events = parseJson(req, clientLogEndpoint);
    expect(events).toEqual([
      {
        name: "search",
        params: {
          query: "coffee",
          "filter.in_stock": "true",
        },
      },
    ]);
  });

  it("returns [] for non-JSON bodies and bodies over 64 kB", () => {
    expect(parseJson(loadFixture("json", "non-json.json"), clientLogEndpoint)).toEqual([]);

    // Exactly 64 kB is readable; 64 kB + 1 byte is unreadable.
    const prefix = '{"name":"ping","data":{"pad":"';
    const suffix = '"}}';
    const exactPadLen = MAX_JSON_BODY_BYTES - Buffer.byteLength(prefix + suffix, "utf8");
    const exactBody = `${prefix}${"a".repeat(exactPadLen)}${suffix}`;
    expect(Buffer.byteLength(exactBody, "utf8")).toBe(MAX_JSON_BODY_BYTES);

    const exactReq: TrackingRequestInput = {
      url: "https://store.example/_storefront/client-log",
      method: "POST",
      contentType: "application/json",
      body: exactBody,
    };
    expect(parseJson(exactReq, clientLogEndpoint)).toHaveLength(1);

    const overReq: TrackingRequestInput = {
      ...exactReq,
      body: `${prefix}${"a".repeat(exactPadLen + 1)}${suffix}`,
    };
    expect(Buffer.byteLength(overReq.body ?? "", "utf8")).toBe(MAX_JSON_BODY_BYTES + 1);
    expect(parseJson(overReq, clientLogEndpoint)).toEqual([]);

    // Multibyte UTF-8 body under 64k chars but over 64 kB in bytes.
    const multibyteOver: TrackingRequestInput = {
      ...exactReq,
      body: `${prefix}${"ع".repeat(33_000)}${suffix}`,
    };
    expect(parseJson(multibyteOver, clientLogEndpoint)).toEqual([]);
  });

  it("returns [] without throwing on garbage input or missing event_field", () => {
    const noEventField: TrackingEndpoint = {
      id: "broken",
      platform: "store",
      hosts: ["self"],
      paths: ["/api/track"],
      format: "json",
    };

    const cases: [TrackingRequestInput, TrackingEndpoint][] = [
      [loadFixture("json", "client-log.json"), noEventField],
      [
        {
          url: ":::bad:::",
          method: "POST",
          contentType: null,
          body: null,
        },
        clientLogEndpoint,
      ],
      [
        {
          url: "https://store.example/_storefront/client-log",
          method: "POST",
          contentType: "application/json",
          body: "null",
        },
        clientLogEndpoint,
      ],
      [
        {
          url: "https://store.example/_storefront/client-log",
          method: "POST",
          contentType: "application/json",
          body: '{"__proto__":{"polluted":true},"name":123}',
        },
        clientLogEndpoint,
      ],
    ];

    for (const [req, ep] of cases) {
      expect(() => parseJson(req, ep)).not.toThrow();
      expect(parseJson(req, ep)).toEqual([]);
    }
  });
});

describe("parseQuery", () => {
  const queryEndpoint: TrackingEndpoint = {
    id: "store_query",
    platform: "store",
    hosts: ["self"],
    paths: ["/track"],
    format: "query",
    event_field: "ev",
    params_field: "data",
  };

  it("parses flat URL query parameters and keeps identifying keys for splitParams", () => {
    const req = loadFixture("query", "get-query.json");
    const events = parseQuery(req, queryEndpoint);

    expect(events).toHaveLength(1);
    const event = events[0];
    expect(event?.name).toBe("view_item");
    expect(event?.params.value).toBe("57.5");
    expect(event?.params.currency).toBe("SAR");
    expect(event?.params.sku).toBe("SKU-101");
    expect(Object.keys(event?.params ?? {})).toContain("uid");

    const split = splitParams(event?.params ?? {}, ["value", "currency", "uid"], IDENTIFYING);
    expect(split.params).toEqual({ value: "57.5", currency: "SAR" });
    expect(split.identifying).toEqual(["uid"]);
    expect(JSON.stringify(split)).not.toContain("SYNTHETIC-");
  });

  it("parses form-encoded POST bodies and strips the params_field prefix", () => {
    const req = loadFixture("query", "post-form.json");
    const events = parseQuery(req, queryEndpoint);

    expect(events).toEqual([
      {
        name: "add_to_cart",
        params: {
          value: "57.5",
          currency: "SAR",
          sku: "SKU-101",
        },
      },
    ]);
  });

  it("unpacks a JSON-encoded params_field query value and flattens one level", () => {
    const req = loadFixture("query", "json-param.json");
    const events = parseQuery(req, queryEndpoint);

    expect(events).toEqual([
      {
        name: "search",
        params: {
          query: "coffee",
          results: 4,
          "filter.in_stock": "true",
        },
      },
    ]);
  });

  it("returns [] for bodies over 64 kB, missing event keys, or garbage inputs without throwing", () => {
    const overBody: TrackingRequestInput = {
      url: "https://store.example/track",
      method: "POST",
      contentType: "application/x-www-form-urlencoded",
      body: `ev=ping&pad=${"a".repeat(MAX_QUERY_BODY_BYTES)}`,
    };
    expect(parseQuery(overBody, queryEndpoint)).toEqual([]);

    const badInputs: TrackingRequestInput[] = [
      {
        url: ":::not-a-url:::",
        method: "GET",
        contentType: null,
        body: null,
      },
      {
        url: "https://store.example/track?value=50&currency=SAR",
        method: "GET",
        contentType: null,
        body: null,
      },
      {
        url: "https://store.example/track",
        method: "POST",
        contentType: "application/json",
        body: '{"ev":"ignored_as_json"}',
      },
      {
        url: "https://store.example/track",
        method: "POST",
        contentType: null,
        body: "<<<garbage>>>",
      },
    ];

    for (const input of badInputs) {
      expect(() => parseQuery(input, queryEndpoint)).not.toThrow();
      expect(parseQuery(input, queryEndpoint)).toEqual([]);
    }
  });
});
