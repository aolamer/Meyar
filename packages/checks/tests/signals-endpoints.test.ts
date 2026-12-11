import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { FileError } from "../src/files.js";
import { loadPack } from "../src/pack/load.js";
import { RULES_DIR_NAME, withProjectRules } from "../src/pack/overlay.js";
import { matchEndpoint } from "../src/signals/endpoints.js";
import { BUILT_IN_IDENTIFYING } from "../src/signals/identifying.js";
import type { TrackingEndpoint } from "../src/signals/types.js";

const REAL_PACK = path.resolve(import.meta.dirname, "../../../packs/sa-commerce");
const STORE = "shop.example.test";
const created: string[] = [];

afterEach(() => {
  for (const dir of created.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

function tempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  created.push(dir);
  return dir;
}

/** A copy of the real pack whose tracking.yaml is replaced by the given text. */
function packWithTracking(text: string): string {
  const dir = tempDir("meyar-tracking-");
  fs.cpSync(REAL_PACK, dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "tracking.yaml"), text);
  return dir;
}

function refusal(text: string): FileError {
  try {
    loadPack(packWithTracking(text));
  } catch (error) {
    expect(error).toBeInstanceOf(FileError);
    return error as FileError;
  }
  throw new Error("The pack loaded, but its tracking.yaml should have been refused");
}

const ENDPOINT = (extra: string) =>
  `version: 1
endpoints:
  - id: plan_one
    platform: ga4
    hosts: [www.google-analytics.com]
    paths: [/g/collect]
    format: ga4
${extra}`;

describe("tracking.yaml: the schema", () => {
  it("loads the bundled pack's endpoints, in the order the file gives them", () => {
    const tracking = loadPack(REAL_PACK).tracking;
    expect(tracking).not.toBeNull();
    expect(tracking?.endpoints.map((endpoint) => endpoint.id)).toEqual([
      "ga4",
      "meta",
      "tiktok",
      "snap",
      "google_ads",
    ]);
    expect(tracking?.identifying).toContain("uid");
    expect(tracking?.outOfReach.not_reachable_order?.ga4).toEqual(["purchase", "refund"]);
  });

  it("is null when a pack has no tracking.yaml", () => {
    const dir = tempDir("meyar-tracking-");
    fs.cpSync(REAL_PACK, dir, { recursive: true });
    fs.rmSync(path.join(dir, "tracking.yaml"), { force: true });
    expect(loadPack(dir).tracking).toBeNull();
  });

  it("refuses a field the schema does not know, and names its line", () => {
    const error = refusal("version: 1\nendpoints: []\ncolour: red\n");
    expect(error.file).toMatch(/tracking\.yaml$/u);
    expect(error.message).toMatch(/colour/u);
  });

  it("refuses a format the engine has no parser for, with its line", () => {
    const error = refusal(ENDPOINT("    format: gtm\n").replace("    format: ga4\n", ""));
    expect(error.line).toBeGreaterThan(0);
    expect(error.message).toMatch(/format/u);
  });

  it("refuses event_field on a vendor format, and names the line", () => {
    const error = refusal(ENDPOINT("    event_field: event\n"));
    expect(error.line).toBe(8);
    expect(error.message).toMatch(/event_field is only for json and query/u);
  });

  it("refuses a json endpoint with no event_field", () => {
    const error = refusal(
      ENDPOINT("")
        .replace("format: ga4", "format: json")
        .replace("/g/collect", "/log")
        .replace("hosts: [www.google-analytics.com]", "hosts: [self]"),
    );
    expect(error.message).toMatch(/json endpoint needs event_field/u);
  });

  it("accepts a query endpoint with both dot paths", () => {
    const dir = packWithTracking(
      ENDPOINT("")
        .replace(
          "format: ga4",
          "format: query\n    event_field: e.name\n    params_field: e.params",
        )
        .replace("hosts: [www.google-analytics.com]", "hosts: [self]")
        .replace("/g/collect", "/metrics"),
    );
    const endpoint = loadPack(dir).tracking?.endpoints[0];
    expect(endpoint).toMatchObject({
      format: "query",
      event_field: "e.name",
      params_field: "e.params",
    });
  });

  it("refuses a second endpoint with an id the file already gave", () => {
    const error = refusal(
      ENDPOINT(
        "  - id: plan_one\n    platform: meta\n    hosts: [facebook.com]\n    paths: [/tr]\n    format: meta\n",
      ),
    );
    expect(error.message).toMatch(/endpoint plan_one is already defined/u);
    expect(error.line).toBe(8);
  });

  it("refuses a path that does not start with a slash", () => {
    const error = refusal(ENDPOINT("").replace("/g/collect", "g/collect"));
    expect(error.line).toBe(6);
  });

  it("refuses an identifying name with two stars", () => {
    const error = refusal('version: 1\nidentifying: ["ud[*]*"]\n');
    expect(error.message).toMatch(/one \* at most/u);
  });
});

describe("tracking.yaml: a project overlay adds, never removes", () => {
  function overlay(text: string): string {
    const dir = tempDir("meyar-overlay-tracking-");
    const target = path.join(dir, RULES_DIR_NAME, "tracking.yaml");
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, text);
    return dir;
  }

  it("adds its identifying names and endpoints to the pack's, keeping every built-in name", () => {
    const base = loadPack(REAL_PACK);
    const merged = withProjectRules(
      base,
      overlay(
        [
          "version: 1",
          "identifying: [loyalty_number]",
          "endpoints:",
          "  - id: own_gtm",
          "    platform: ga4",
          "    hosts: [self]",
          "    paths: [/metrics/]",
          "    format: ga4",
          "out_of_reach:",
          "  not_reachable_form:",
          "    ga4: [purchase]",
          "",
        ].join("\n"),
      ),
    ).tracking;
    expect(merged?.identifying).toContain("loyalty_number");
    for (const name of [...BUILT_IN_IDENTIFYING, ...(base.tracking?.identifying ?? [])]) {
      expect(merged?.identifying).toContain(name);
    }
    expect(merged?.endpoints.map((endpoint) => endpoint.id)).toEqual([
      "ga4",
      "meta",
      "tiktok",
      "snap",
      "google_ads",
      "own_gtm",
    ]);
    // The overlay's event joins the pack's list for the reason; the pack's own events stay.
    expect(merged?.outOfReach.not_reachable_form?.ga4).toEqual([
      "add_payment_info",
      "add_shipping_info",
      "generate_lead",
      "purchase",
    ]);
    expect(merged?.outOfReach.not_reachable_order?.ga4).toEqual(["purchase", "refund"]);
  });

  it("refuses an endpoint id the pack already defines, with the overlay's file and line", () => {
    const dir = overlay(
      "version: 1\nendpoints:\n  - id: meta\n    platform: meta\n    hosts: [self]\n    paths: [/tr]\n    format: meta\n",
    );
    try {
      withProjectRules(loadPack(REAL_PACK), dir);
      throw new Error("The overlay should have been refused");
    } catch (error) {
      expect(error).toBeInstanceOf(FileError);
      expect((error as FileError).line).toBe(3);
      expect((error as FileError).message).toMatch(/meta is already defined/u);
    }
  });
});

describe("matchEndpoint", () => {
  const packEndpoints: readonly TrackingEndpoint[] = loadPack(REAL_PACK).tracking?.endpoints ?? [];
  const plan = (endpoint: Partial<TrackingEndpoint>): TrackingEndpoint => ({
    id: "plan_one",
    platform: "ga4",
    hosts: ["self"],
    paths: ["/metrics/"],
    format: "ga4",
    ...endpoint,
  });

  it("matches a wildcard host to its subdomains only", () => {
    expect(
      matchEndpoint("https://region1.google-analytics.com/g/collect?v=2", STORE, [], packEndpoints)
        ?.id,
    ).toBe("ga4");
    expect(
      matchEndpoint("https://google-analytics.com/g/collect", STORE, [], packEndpoints),
    ).toBeNull();
  });

  it("matches a host and the host with the www. prefix as the pack lists them", () => {
    expect(
      matchEndpoint("https://analytics.google.com/g/collect", STORE, [], packEndpoints)?.id,
    ).toBe("ga4");
    expect(matchEndpoint("https://facebook.com/tr/?id=1", STORE, [], packEndpoints)?.id).toBe(
      "meta",
    );
  });

  it("reads the host, not a host name that only contains the pattern", () => {
    expect(
      matchEndpoint("https://www.facebook.com.evil.test/tr", STORE, [], packEndpoints),
    ).toBeNull();
  });

  it("matches a path by prefix, and refuses another path on the same host", () => {
    expect(
      matchEndpoint("https://analytics.tiktok.com/api/v2/pixel/act", STORE, [], packEndpoints)?.id,
    ).toBe("tiktok");
    expect(
      matchEndpoint("https://analytics.tiktok.com/static/app.js", STORE, [], packEndpoints),
    ).toBeNull();
  });

  it("gives a plan endpoint precedence over the pack's, when both match", () => {
    const planned = plan({
      id: "plan_ga4",
      hosts: ["www.google-analytics.com"],
      paths: ["/g/collect"],
    });
    expect(
      matchEndpoint("https://www.google-analytics.com/g/collect", STORE, [planned], packEndpoints)
        ?.id,
    ).toBe("plan_ga4");
  });

  it("matches the store's own host only through a self endpoint", () => {
    const own = plan({});
    expect(matchEndpoint(`https://${STORE}/metrics/collect`, STORE, [own], packEndpoints)?.id).toBe(
      "plan_one",
    );
    // The same path with no self endpoint is not tracking: a store request is never a pack endpoint.
    expect(matchEndpoint(`https://${STORE}/metrics/collect`, STORE, [], packEndpoints)).toBeNull();
    // A self endpoint does not match another host.
    expect(
      matchEndpoint("https://elsewhere.example.test/metrics/collect", STORE, [own], packEndpoints),
    ).toBeNull();
  });

  it("tells the store apart from another local server on the same address by its port", () => {
    const sink = plan({ id: "sink_ga4", hosts: ["127.0.0.1"], paths: ["/g/collect"] });
    const own = plan({ id: "own_log", hosts: ["self"], paths: ["/g/collect"] });
    const store = "127.0.0.1:4155";
    expect(matchEndpoint("http://127.0.0.1:4156/g/collect", store, [sink, own], [])?.id).toBe(
      "sink_ga4",
    );
    expect(matchEndpoint("http://127.0.0.1:4155/g/collect", store, [sink, own], [])?.id).toBe(
      "own_log",
    );
  });

  it("gives null for a store request that no endpoint names", () => {
    expect(
      matchEndpoint(`https://${STORE}/_storefront/client-log`, STORE, [plan({})], packEndpoints),
    ).toBeNull();
  });

  it("gives null for a URL that does not parse", () => {
    expect(matchEndpoint("not a url", STORE, [], packEndpoints)).toBeNull();
  });
});
