import { describe, expect, it } from "vitest";
import { FORBIDDEN_KEYS, findForbiddenKey, ResearchFileSchema } from "../src/research/schema.js";

type Json = Record<string, unknown>;

/** The same shape the writer would produce; a slim copy of the sample of research-schema.test.ts. */
function validResearch(): Json {
  return {
    schema: 1,
    tool_version: "0.2.0",
    label: { en: "Observed from public pages by an automated visit", ar: "مُلاحَظ من صفحات عامة" },
    profile: null,
    own_site_hint: false,
    user_agent: "Mozilla/5.0 Meyar/0.2.0",
    address: "https://shop.example.test/",
    host: "shop.example.test",
    scope: { domain: "example.test", shared_platform: false },
    confirmation: { date: "2026-12-01", valid_until: "2026-12-31" },
    started: "2026-12-10T09:00:00.000Z",
    ended: "2026-12-10T09:06:00.000Z",
    ended_because: "done",
    budgets: {
      pages: 25,
      minutes: 6,
      pause_ms: 2000,
      page_timeout_ms: 20000,
      ceilings: { pages: 60, minutes: 15 },
    },
    pictures: "deleted",
    hosts: [{ host: "shop.example.test", robots: "found", pages: 2 }],
    subresource_hosts: ["cdn.example.test"],
    pages: [
      {
        id: "p1",
        address: "https://shop.example.test/",
        host: "shop.example.test",
        kind: "home",
        kind_basis: "path:/",
        steps_from_start: 0,
        links_to: ["p2"],
        links_out: { off_site: 0, robots: 0, variant: 0, action: 0, file: 0, never: 0, budget: 0 },
        wall: null,
        refused_requests: { not_get: 0, not_public: 0, off_scope: 0 },
        tracking: [],
        own_calls: [{ host: "shop.example.test", path: "/api/cart" }],
        consent: { seen: false, buttons: [] },
        picture: null,
        title: "A shop",
      },
      {
        id: "p2",
        address: "https://shop.example.test/cart",
        host: "shop.example.test",
        kind: "cart",
        kind_basis: "path:cart",
        steps_from_start: 1,
        links_to: [],
        links_out: { off_site: 0, robots: 0, variant: 0, action: 0, file: 0, never: 0, budget: 0 },
        wall: null,
        refused_requests: { not_get: 0, not_public: 0, off_scope: 0 },
        tracking: [],
        own_calls: [],
        consent: { seen: false, buttons: [] },
        picture: null,
        title: "Cart",
      },
    ],
    reach: [{ kind: "home", reached: true, first_page: "p1", steps: 0 }],
    walls: [],
    skipped: { kept: [], total: 0 },
    refused_requests: { not_get: 0, not_public: 0, off_scope: 0 },
    stories: null,
  };
}

function validStories(): Json {
  return {
    schema: 1,
    label: { en: "A model's opinion, not a result", ar: "رأي نموذج، وليس نتيجة" },
    model: "gpt-test",
    instructions_sha256: "a".repeat(64),
    pictures_sent: 0,
    items: [{ id: "s1", kind: "story", page: "p2", text: "The cart page asks for a login." }],
  };
}

describe("no verdict anywhere in the report", () => {
  it("finds each forbidden key at the top", () => {
    for (const key of FORBIDDEN_KEYS) {
      const sample: Json = { ...validResearch(), [key]: 1 };
      expect(findForbiddenKey(sample), key).toBe(key);
    }
  });

  it("finds a forbidden key in a nested object, with its path", () => {
    const sample = validResearch();
    sample.scope = { ...(sample.scope as Json), score: 3 };
    expect(findForbiddenKey(sample)).toBe("scope.score");
  });

  it("finds a forbidden key inside an array, with its path", () => {
    const sample = validResearch();
    const page = sample.pages as Json[];
    page[1] = { ...page[1], verdict: "bad" };
    expect(findForbiddenKey(sample)).toBe("pages[1].verdict");
  });

  it("returns null for the valid research and stories samples", () => {
    expect(findForbiddenKey(validResearch())).toBeNull();
    expect(findForbiddenKey(validStories())).toBeNull();
  });

  it("returns null for values that hold no object", () => {
    for (const value of [null, undefined, 7, "text", [], [1, "a"]]) {
      expect(findForbiddenKey(value)).toBeNull();
    }
  });

  it("the schema rejects every forbidden key added to an otherwise valid sample", () => {
    for (const key of FORBIDDEN_KEYS) {
      const sample: Json = { ...validResearch(), [key]: 1 };
      expect(ResearchFileSchema.safeParse(sample).success, key).toBe(false);
    }
  });

  it("the schema rejects a forbidden key buried inside a page too", () => {
    const sample = validResearch();
    const page = sample.pages as Json[];
    page[0] = { ...page[0], rank: 1 };
    expect(ResearchFileSchema.safeParse(sample).success).toBe(false);
  });
});
