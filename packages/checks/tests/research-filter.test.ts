import { describe, expect, it } from "vitest";
import { createPublicAddressPolicy, type Resolver } from "../src/research/address-policy.js";
import { createResearchGuard, type ResearchGuard } from "../src/research/filter.js";
import type { GuardedRequest } from "../src/safety/request-filter.js";

const SHOP = "http://shop.example.test";

/** A public answer for the hosts a visit may reach; anything else does not resolve. */
const PUBLIC_ANSWERS: Record<string, readonly string[]> = {
  "shop.example.test": ["93.184.216.34"],
  "blog.shop.example.test": ["198.41.3.44"],
};

type SetUp = {
  /** Every host the resolver was asked about, in order. */
  asked: string[];
  research: ResearchGuard;
};

function setUp(options?: {
  readonly privateHosts?: readonly string[];
  readonly isOwnHost?: (host: string) => boolean;
}): SetUp {
  const asked: string[] = [];
  const resolve: Resolver = async (host) => {
    asked.push(host);
    if (options?.privateHosts?.includes(host) === true) return ["192.168.1.5"];
    const answers = PUBLIC_ANSWERS[host];
    if (answers === undefined) throw new Error(`no dns for ${host}`);
    return answers;
  };
  const policy = createPublicAddressPolicy({ resolve });
  const research = createResearchGuard({
    policy,
    isOwnHost: options?.isOwnHost ?? ((host: string) => host === "shop.example.test"),
  });
  return { asked, research };
}

function req(
  url: string,
  method = "GET",
  resourceType = "fetch",
  isTopDocument = false,
): GuardedRequest {
  return { url, method, resourceType, isTopDocument };
}

describe("the research guard", () => {
  it("refuses a POST and counts it, without asking the resolver", async () => {
    const { asked, research } = setUp();
    expect(await research.guard.check(req(`${SHOP}/api/cart`, "POST"))).toBe("not_get");
    expect(await research.guard.check(req(`${SHOP}/api/cart`, "POST", "xhr"))).toBe("not_get");
    expect(research.counts()).toEqual({
      not_get: 2,
      not_public: 0,
      body_unreadable: 0,
      read_cap: 0,
      bypassed: 0,
    });
    expect(asked).toEqual([]);
  });

  it("refuses a GET to a loopback address as not public", async () => {
    const { research } = setUp();
    expect(await research.guard.check(req("http://127.0.0.1/admin"))).toBe("not_public");
    expect(research.counts()).toEqual({
      not_get: 0,
      not_public: 1,
      body_unreadable: 0,
      read_cap: 0,
      bypassed: 0,
    });
  });

  it("refuses a host whose DNS answer is private", async () => {
    const { asked, research } = setUp({ privateHosts: ["hidden.example.test"] });
    expect(await research.guard.check(req("http://hidden.example.test/data"))).toBe("not_public");
    expect(asked).toEqual(["hidden.example.test"]);
    expect(research.counts().not_public).toBe(1);
  });

  it("lets data:, blob: and about: addresses go without a lookup", async () => {
    const { asked, research } = setUp();
    expect(await research.guard.check(req("data:text/plain,hi", "POST"))).toBeNull();
    expect(
      await research.guard.check(req("blob:https://shop.example.test/abc", "POST")),
    ).toBeNull();
    expect(await research.guard.check(req("about:blank"))).toBeNull();
    expect(research.counts()).toEqual({
      not_get: 0,
      not_public: 0,
      body_unreadable: 0,
      read_cap: 0,
      bypassed: 0,
    });
    expect(asked).toEqual([]);
  });

  it("refuses ftp:// as not public", async () => {
    const { research } = setUp();
    expect(await research.guard.check(req("ftp://x/file"))).toBe("not_public");
    expect(research.counts().not_public).toBe(1);
  });

  it("lets GET and HEAD through to a public host", async () => {
    const { research } = setUp();
    expect(await research.guard.check(req(`${SHOP}/`))).toBeNull();
    expect(await research.guard.check(req(`${SHOP}/`, "HEAD"))).toBeNull();
    expect(research.counts()).toEqual({
      not_get: 0,
      not_public: 0,
      body_unreadable: 0,
      read_cap: 0,
      bypassed: 0,
    });
  });

  it("accumulates the counts over the whole visit", async () => {
    const { research } = setUp({ privateHosts: ["hidden.example.test"] });
    await research.guard.check(req(`${SHOP}/a`, "POST"));
    await research.guard.check(req(`${SHOP}/b`, "PUT"));
    await research.guard.check(req("http://127.0.0.1/c"));
    await research.guard.check(req("http://hidden.example.test/d"));
    await research.guard.check(req(`${SHOP}/e`));
    expect(research.counts()).toEqual({
      not_get: 2,
      not_public: 2,
      body_unreadable: 0,
      read_cap: 0,
      bypassed: 0,
    });
  });

  it("records an own call with the query dropped and ids folded", async () => {
    const { research } = setUp();
    expect(await research.guard.check(req(`${SHOP}/api/items/123?x=1#frag`))).toBeNull();
    expect(
      await research.guard.check(req(`${SHOP}/api/orders/550e8400-e29b-41d4-a716-446655440000`)),
    ).toBeNull();
    expect(await research.guard.check(req(`${SHOP}/api/t/abcdef0123456789`))).toBeNull();
    expect(await research.guard.check(req(`${SHOP}/api/t/abcdef012345678`))).toBeNull();
    const { calls, more } = research.drainOwnCalls();
    expect(calls).toEqual([
      { host: "shop.example.test", path: "/api/items/:id" },
      { host: "shop.example.test", path: "/api/orders/:id" },
      { host: "shop.example.test", path: "/api/t/:id" },
      { host: "shop.example.test", path: "/api/t/abcdef012345678" },
    ]);
    expect(more).toBe(0);
  });

  it("stores a duplicate own call once", async () => {
    const { research } = setUp();
    expect(await research.guard.check(req(`${SHOP}/api/items/123?x=1`))).toBeNull();
    expect(await research.guard.check(req(`${SHOP}/api/items/123?y=2`))).toBeNull();
    const { calls, more } = research.drainOwnCalls();
    expect(calls).toEqual([{ host: "shop.example.test", path: "/api/items/:id" }]);
    expect(more).toBe(0);
  });

  it("does not record another host's call or a non-fetch resource", async () => {
    const { research } = setUp();
    expect(await research.guard.check(req("http://blog.shop.example.test/api/items/7"))).toBeNull();
    expect(await research.guard.check(req(`${SHOP}/api/items/8`, "GET", "image"))).toBeNull();
    const { calls } = research.drainOwnCalls();
    expect(calls).toEqual([]);
  });

  it("keeps at most 50 own calls and counts the rest as more", async () => {
    const { research } = setUp();
    // A letter in each segment keeps the paths distinct after the id folding.
    for (let index = 0; index < 60; index++) {
      expect(await research.guard.check(req(`${SHOP}/api/p/a${index}`))).toBeNull();
    }
    const { calls, more } = research.drainOwnCalls();
    expect(calls).toHaveLength(50);
    expect(more).toBe(10);
  });

  it("drainOwnCalls resets the list", async () => {
    const { research } = setUp();
    expect(await research.guard.check(req(`${SHOP}/api/items/123`))).toBeNull();
    expect(research.drainOwnCalls().calls).toHaveLength(1);
    expect(research.drainOwnCalls()).toEqual({ calls: [], more: 0 });
    expect(await research.guard.check(req(`${SHOP}/api/items/456`))).toBeNull();
    const { calls } = research.drainOwnCalls();
    expect(calls).toEqual([{ host: "shop.example.test", path: "/api/items/:id" }]);
  });
});
