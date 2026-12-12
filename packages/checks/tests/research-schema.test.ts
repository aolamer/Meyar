import { describe, expect, it } from "vitest";
import {
  type ResearchFile,
  ResearchFileSchema,
  type StoriesFile,
  StoriesFileSchema,
} from "../src/research/schema.js";
import { ENDED_BECAUSE, RESEARCH_PAGE_KINDS, WALL_KINDS } from "../src/research/text.js";

type Json = Record<string, unknown>;

function researchSample(): Json {
  return {
    schema: 1,
    tool_version: "0.2.0",
    label: {
      en: "Observed from public pages by an automated visit",
      ar: "مُلاحَظ من صفحات عامة بزيارة آلية",
    },
    profile: "my-project",
    own_site_hint: false,
    user_agent: "Mozilla/5.0 (X11; Linux x86_64) Meyar/0.2.0",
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
        tracking: ["gtag"],
        own_calls: [{ host: "shop.example.test", path: "/api/cart" }],
        consent: { seen: true, buttons: ["Accept all"] },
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
        links_out: { off_site: 1, robots: 0, variant: 0, action: 0, file: 0, never: 0, budget: 0 },
        wall: { kind: "login", page: "p2", host: "shop.example.test" },
        refused_requests: { not_get: 1, not_public: 0, off_scope: 0 },
        tracking: [],
        own_calls: [],
        consent: { seen: false, buttons: [] },
        picture: "evidence/p2.jpg",
        title: "Cart",
      },
    ],
    reach: [
      { kind: "home", reached: true, first_page: "p1", steps: 0 },
      { kind: "cart", reached: true, first_page: "p2", steps: 1 },
      { kind: "checkout", reached: false, first_page: null, steps: 0 },
    ],
    walls: [{ kind: "login", page: "p2", host: "shop.example.test" }],
    skipped: {
      kept: [
        { from: "p1", address: "https://other.example.test/", reason: "off_site", via: "link" },
      ],
      total: 1,
    },
    refused_requests: { not_get: 1, not_public: 0, off_scope: 0 },
    stories: {
      file: "research-stories.json",
      label: { en: "A model's opinion, not a result", ar: "رأي نموذج، وليس نتيجة" },
    },
  };
}

function storiesSample(): Json {
  return {
    schema: 1,
    label: { en: "A model's opinion, not a result", ar: "رأي نموذج، وليس نتيجة" },
    model: "gpt-test",
    instructions_sha256: "a".repeat(64),
    pictures_sent: 2,
    items: [{ id: "s1", kind: "story", page: "p2", text: "The cart page asks for a login." }],
  };
}

/** A copy of the sample with one value deep inside replaced. */
function at(root: Json, path: (string | number)[], value: unknown): Json {
  const copy = structuredClone(root);
  let node: unknown = copy;
  const last = path.length - 1;
  for (const [index, key] of path.entries()) {
    const holder = node as Record<string | number, unknown>;
    if (index === last) {
      holder[key] = value;
      return copy;
    }
    node = holder[key];
  }
  return copy;
}

function without(root: Json, key: string): Json {
  const copy = structuredClone(root);
  delete copy[key];
  return copy;
}

describe("the strict schema of research.json", () => {
  it("a full valid sample parses to itself", () => {
    const sample = researchSample();
    const parsed = ResearchFileSchema.parse(sample);
    expect(parsed).toEqual(sample);
    // The inferred type really fits the sample the writer would build.
    const typed: ResearchFile = parsed;
    expect(typed.schema).toBe(1);
  });

  it("a missing label fails", () => {
    expect(ResearchFileSchema.safeParse(without(researchSample(), "label")).success).toBe(false);
  });

  it("an unknown key at the top fails", () => {
    const bad = structuredClone(researchSample());
    bad.extra = true;
    expect(ResearchFileSchema.safeParse(bad).success).toBe(false);
  });

  it("an unknown key inside a page fails", () => {
    const bad = at(researchSample(), ["pages", 0, "extra"], 1);
    expect(ResearchFileSchema.safeParse(bad).success).toBe(false);
  });

  it("a title of 121 characters fails, 120 passes", () => {
    expect(
      ResearchFileSchema.safeParse(at(researchSample(), ["pages", 0, "title"], "x".repeat(121)))
        .success,
    ).toBe(false);
    expect(
      ResearchFileSchema.safeParse(at(researchSample(), ["pages", 0, "title"], "x".repeat(120)))
        .success,
    ).toBe(true);
  });

  it("51 own calls fail, 50 pass", () => {
    const calls = (count: number) =>
      Array.from({ length: count }, (_unused, i) => ({
        host: "shop.example.test",
        path: `/api/${i}`,
      }));
    expect(
      ResearchFileSchema.safeParse(at(researchSample(), ["pages", 0, "own_calls"], calls(51)))
        .success,
    ).toBe(false);
    expect(
      ResearchFileSchema.safeParse(at(researchSample(), ["pages", 0, "own_calls"], calls(50)))
        .success,
    ).toBe(true);
  });

  it("a button label of 41 characters fails, 40 passes", () => {
    expect(
      ResearchFileSchema.safeParse(
        at(researchSample(), ["pages", 0, "consent", "buttons"], ["x".repeat(41)]),
      ).success,
    ).toBe(false);
    expect(
      ResearchFileSchema.safeParse(
        at(researchSample(), ["pages", 0, "consent", "buttons"], ["x".repeat(40)]),
      ).success,
    ).toBe(true);
  });

  it("a kind outside the research kinds fails, and every kind of the module passes", () => {
    expect(
      ResearchFileSchema.safeParse(at(researchSample(), ["pages", 0, "kind"], "login")).success,
    ).toBe(false);
    for (const kind of RESEARCH_PAGE_KINDS) {
      expect(
        ResearchFileSchema.safeParse(at(researchSample(), ["pages", 0, "kind"], kind)).success,
        kind,
      ).toBe(true);
    }
  });

  it("a wall kind outside the wall kinds fails, and every wall kind of the module passes", () => {
    const bad = at(researchSample(), ["pages", 0, "wall"], {
      kind: "paywall",
      page: "p1",
      host: "shop.example.test",
    });
    expect(ResearchFileSchema.safeParse(bad).success).toBe(false);
    for (const kind of WALL_KINDS) {
      const sample = at(researchSample(), ["walls", 0], {
        kind,
        page: "p2",
        host: "shop.example.test",
      });
      expect(ResearchFileSchema.safeParse(sample).success, kind).toBe(true);
    }
  });

  it("an ended_because outside the module's list fails, and every one of them passes", () => {
    expect(
      ResearchFileSchema.safeParse(at(researchSample(), ["ended_because"], "crashed")).success,
    ).toBe(false);
    for (const why of ENDED_BECAUSE) {
      expect(
        ResearchFileSchema.safeParse(at(researchSample(), ["ended_because"], why)).success,
        why,
      ).toBe(true);
    }
  });

  it("a user agent that does not end in ` Meyar/<version>` fails", () => {
    for (const agent of ["Mozilla/5.0 (X11; Linux x86_64)", "Meyar/0.2.0", "browser Meyar/"]) {
      expect(
        ResearchFileSchema.safeParse(at(researchSample(), ["user_agent"], agent)).success,
        agent,
      ).toBe(false);
    }
  });

  it("`profile: null` passes", () => {
    const sample = at(researchSample(), ["profile"], null);
    expect(ResearchFileSchema.safeParse(sample).success).toBe(true);
  });
});

describe("the strict schema of research-stories.json", () => {
  it("a full valid sample parses", () => {
    const sample = storiesSample();
    const parsed = StoriesFileSchema.parse(sample);
    const typed: StoriesFile = parsed;
    expect(typed.items).toHaveLength(1);
  });

  it("a story text of 401 characters fails, 400 passes", () => {
    expect(
      StoriesFileSchema.safeParse(at(storiesSample(), ["items", 0, "text"], "x".repeat(401)))
        .success,
    ).toBe(false);
    expect(
      StoriesFileSchema.safeParse(at(storiesSample(), ["items", 0, "text"], "x".repeat(400)))
        .success,
    ).toBe(true);
  });

  it("an item kind outside story and observation fails", () => {
    expect(
      StoriesFileSchema.safeParse(at(storiesSample(), ["items", 0, "kind"], "verdict")).success,
    ).toBe(false);
  });

  it("an unknown key inside an item fails", () => {
    expect(StoriesFileSchema.safeParse(at(storiesSample(), ["items", 0, "score"], 5)).success).toBe(
      false,
    );
  });
});
