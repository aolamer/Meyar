import { describe, expect, it } from "vitest";
import { createPublicAddressPolicy, type Resolver } from "../src/research/address-policy.js";
import { createResearchGuard, type ResearchGuard } from "../src/research/filter.js";
import type { GuardedRequest } from "../src/safety/request-filter.js";

/*
 * The read decision of the research guard (spec 011, T013; contracts/read-list.md): which `POST` goes out, under which
 * caps, and what each refusal is counted as.
 */

const SHOP = "http://shop.example.test";
const QUERY = JSON.stringify({ query: "{ products { id rating } }" });

function setUp(
  options: {
    readonly perPage?: number;
    readonly perVisit?: number;
    readonly off?: boolean;
    readonly closed?: (address: string) => boolean;
  } = {},
): { research: ResearchGuard; robotsAsked: string[] } {
  const robotsAsked: string[] = [];
  const resolve: Resolver = async (host) => {
    if (host === "private.example.test") return ["10.0.0.1"];
    return ["93.184.216.34"];
  };
  const research = createResearchGuard({
    policy: createPublicAddressPolicy({ resolve }),
    isOwnHost: (host) => host.endsWith("example.test"),
    ...(options.off === true
      ? {}
      : {
          reads: {
            perPage: options.perPage ?? 20,
            perVisit: options.perVisit ?? 200,
            robotsAllows: async (address: string) => {
              robotsAsked.push(address);
              return options.closed?.(address) !== true;
            },
          },
        }),
  });
  return { research, robotsAsked };
}

function post(url: string, more: Partial<GuardedRequest> = {}): GuardedRequest {
  return {
    url,
    method: "POST",
    resourceType: "fetch",
    isTopDocument: false,
    body: QUERY,
    contentType: "application/json",
    methodOverride: false,
    ...more,
  };
}

const check = (research: ResearchGuard, request: GuardedRequest) => research.guard.check(request);

const NONE = { not_get: 0, not_public: 0, body_unreadable: 0, read_cap: 0, bypassed: 0 };

describe("a read POST", () => {
  it("goes out, and is recorded as host, folded path and entry, never its body", async () => {
    const { research, robotsAsked } = setUp();
    const page = research.startPage();
    const request = post(`${SHOP}/shops/12345/graphql?locale=ar`);
    const before = JSON.stringify(request);
    await expect(check(research, request)).resolves.toBeNull();
    expect(JSON.stringify(request), "the guard changes nothing").toBe(before);
    expect(page.reads).toEqual([
      { host: "shop.example.test", path: "/shops/:id/graphql", entry: "graphql-query" },
    ]);
    expect(research.readsSent()).toBe(1);
    expect(research.counts()).toEqual(NONE);
    expect(robotsAsked).toEqual([`${SHOP}/shops/12345/graphql?locale=ar`]);
    expect(research.drainOwnCalls().calls, "a read is not an own GET call").toEqual([]);
  });

  it("is refused with reads off, or a cap of nothing, as every write is", async () => {
    for (const options of [{ off: true }, { perPage: 0 }, { perVisit: 0 }]) {
      const { research } = setUp(options);
      await expect(check(research, post(`${SHOP}/graphql`))).resolves.toBe("not_get");
      expect(research.counts()).toEqual({ ...NONE, not_get: 1 });
    }
  });

  it.each([
    ["a PUT", { method: "PUT" }],
    ["a PATCH", { method: "PATCH" }],
    ["a DELETE", { method: "DELETE" }],
    ["a form that submits the page", { resourceType: "document", isTopDocument: true }],
    ["a frame's form", { resourceType: "document" }],
    ["a beacon", { resourceType: "ping" }],
    ["one asking to be another method", { methodOverride: true }],
  ])("is never %s", async (_name, change) => {
    const { research, robotsAsked } = setUp();
    await expect(check(research, post(`${SHOP}/graphql`, change))).resolves.toBe("not_get");
    expect(research.counts()).toEqual({ ...NONE, not_get: 1 });
    expect(robotsAsked).toEqual([]);
    expect(research.readsSent()).toBe(0);
  });

  it("counts each refusal under its reason", async () => {
    const { research } = setUp({ closed: (address) => address.includes("/private/") });
    await expect(check(research, post(`${SHOP}/cart`))).resolves.toBe("not_get");
    await expect(check(research, post(`${SHOP}/private/graphql`))).resolves.toBe("not_get");
    await expect(check(research, post(`${SHOP}/graphql`, { body: null }))).resolves.toBe(
      "body_unreadable",
    );
    await expect(check(research, post("http://private.example.test/graphql"))).resolves.toBe(
      "not_public",
    );
    expect(research.counts()).toEqual({ ...NONE, not_get: 2, body_unreadable: 1, not_public: 1 });
    expect(research.readsSent()).toBe(0);
  });

  it("stops at the page's cap, and starts again on the next page", async () => {
    const { research } = setUp({ perPage: 2 });
    research.startPage();
    const answers = [];
    for (let i = 0; i < 3; i += 1) answers.push(await check(research, post(`${SHOP}/graphql`)));
    expect(answers).toEqual([null, null, "read_cap"]);
    const next = research.startPage();
    await expect(check(research, post(`${SHOP}/graphql`))).resolves.toBeNull();
    expect(next.reads).toHaveLength(1);
    expect(research.counts()).toEqual({ ...NONE, read_cap: 1 });
  });

  it("stops at the visit's cap across pages", async () => {
    const { research } = setUp({ perPage: 2, perVisit: 3 });
    const answers = [];
    for (let i = 0; i < 4; i += 1) {
      research.startPage();
      answers.push(await check(research, post(`${SHOP}/graphql`)));
    }
    expect(answers).toEqual([null, null, null, "read_cap"]);
  });

  it("cannot pass a cap by sending at once", async () => {
    const { research } = setUp({ perPage: 20 });
    research.startPage();
    const answers = await Promise.all(
      Array.from({ length: 30 }, () => check(research, post(`${SHOP}/graphql`))),
    );
    expect(answers.filter((answer) => answer === null)).toHaveLength(20);
    expect(research.readsSent()).toBe(20);
  });

  it("gives back the place a refused one held", async () => {
    const { research } = setUp({ perPage: 1 });
    research.startPage();
    await check(research, post(`${SHOP}/cart`));
    await expect(check(research, post(`${SHOP}/graphql`))).resolves.toBeNull();
  });

  it("is refused when the robots file cannot be asked", async () => {
    const research = createResearchGuard({
      policy: createPublicAddressPolicy({ resolve: async () => ["93.184.216.34"] }),
      isOwnHost: () => true,
      reads: {
        perPage: 1,
        perVisit: 1,
        robotsAllows: async () => Promise.reject(new Error("gone")),
      },
    });
    await expect(check(research, post(`${SHOP}/graphql`))).resolves.toBe("not_get");
    expect(research.readsSent()).toBe(0);
  });
});
