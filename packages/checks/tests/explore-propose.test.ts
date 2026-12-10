import path from "node:path";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import { loadConfig, profileOf } from "../src/config/load.js";
import {
  compareWithMap,
  journeyFeeds,
  proposeJourneys,
  proposeMap,
} from "../src/explore/propose.js";
import { loadMap } from "../src/map/load.js";
import { type Find, isAbsent, MapFileSchema } from "../src/map/schema.js";
import { resolvePackReference } from "../src/pack/bundled.js";
import { loadPack } from "../src/pack/load.js";
import type { Candidate, ElementResult } from "../src/report/explore-file.js";
import type { ScenarioTemplate } from "../src/scenarios/template.js";

const DEMO = path.resolve(import.meta.dirname, "../../../fixtures/demo-store");
const DATE = "2026-12-10";
/** The rule groups of sa-commerce, the interests a developer may state (research 11). */
const GROUPS = ["arabic", "catalogue", "checkout", "payments", "search", "trust"];

const pack = loadPack(resolvePackReference("sa-commerce"));
const config = loadConfig(path.join(DEMO, "meyar.config.yaml"));
const profile = profileOf(config);
const demoMap = loadMap(path.join(DEMO, "meyar.map.json"));
const demoSlots = demoMap.slots ?? {};

function templateOf(id: string): ScenarioTemplate {
  const template = pack.templates.find((item) => item.id === id);
  if (template === undefined) throw new Error(`The pack has no template ${id}`);
  return template;
}

function candidate(find: Find, pageName: string): Candidate {
  return {
    id: "c1",
    page: 1,
    page_name: pageName,
    find,
    order: find.css === undefined ? "role" : "css",
    text: "أضف إلى السلة",
    photo: "evidence/screenshot-1.jpg",
    hints: [],
    verdict: "chosen",
    why: null,
  };
}

/** One exploration's element results: four proposed, a not found, a tie and a not looked-for one. */
const RESULTS: ElementResult[] = [
  {
    element: "checkout.vat",
    status: "proposed",
    chosen: candidate({ role: "definition", after: "ضريبة القيمة المضافة" }, "checkout"),
    others: [],
  },
  {
    element: "checkout.total",
    status: "proposed",
    chosen: candidate({ role: "definition", after: "المجموع" }, "checkout"),
    others: [],
  },
  {
    element: "checkout.fees",
    status: "proposed",
    chosen: candidate({ role: "definition", after: "رسوم التوصيل" }, "checkout"),
    others: [],
  },
  {
    element: "trust.returns",
    status: "proposed",
    chosen: candidate({ css: "a[href='/returns']" }, "policies"),
    others: [],
  },
  {
    element: "cart.checkout",
    status: "not_found",
    chosen: null,
    others: [],
    looked_on: [2],
    looked_for: ["الدفع"],
  },
  {
    element: "search.input",
    status: "tie",
    chosen: null,
    others: [
      candidate({ css: "main input" }, "search"),
      candidate({ css: "header input" }, "search"),
    ],
  },
  {
    element: "checkout.items",
    status: "not_looked_for",
    chosen: null,
    others: [],
    why: "cart_not_allowed",
  },
];

describe("proposeMap", () => {
  it("holds the chosen candidate of each proposed element, and nothing else", () => {
    const map = proposeMap(RESULTS, demoSlots, "demo store");
    expect(MapFileSchema.safeParse(map).success).toBe(true);
    expect(map.version).toBe(1);
    expect(map.store).toBe("demo store");
    expect(map.slots).toEqual(demoSlots);
    expect(Object.keys(map.elements).sort()).toEqual([
      "checkout.fees",
      "checkout.total",
      "checkout.vat",
      "trust.returns",
    ]);
    expect(map.elements["checkout.vat"]).toEqual({
      page: "checkout",
      find: { role: "definition", after: "ضريبة القيمة المضافة" },
    });
  });

  it("never writes an element as absent", () => {
    const map = proposeMap(RESULTS, demoSlots, "demo store");
    expect(Object.values(map.elements).some((element) => isAbsent(element))).toBe(false);
  });
});

describe("compareWithMap", () => {
  it("marks an element the map lacks as new, the same as the map, or different", () => {
    const proposal = proposeMap(RESULTS, demoSlots, "demo store");
    const marks = compareWithMap(proposal, demoMap);
    expect(marks.get("checkout.vat")).toBe("same");
    expect(marks.get("checkout.total")).toBe("different");
    expect(marks.get("trust.returns")).toBe("new");
    expect(marks.has("cart.checkout")).toBe(false);
  });

  it("counts an entry the map holds as absent as different", () => {
    const proposal = proposeMap(RESULTS, demoSlots, "demo store");
    const fees = demoMap.elements["checkout.fees"];
    expect(fees !== undefined && isAbsent(fees)).toBe(true);
    expect(compareWithMap(proposal, demoMap).get("checkout.fees")).toBe("different");
  });

  it("marks every proposed element new when there is no map", () => {
    const proposal = proposeMap(RESULTS, demoSlots, "demo store");
    const marks = compareWithMap(proposal, null);
    expect([...marks.values()].every((mark) => mark === "new")).toBe(true);
    expect([...marks.keys()].sort()).toEqual(Object.keys(proposal.elements).sort());
  });
});

describe("journeyFeeds", () => {
  it("the Arabic home journey feeds the arabic rules, and only them", () => {
    expect([...journeyFeeds(templateOf("arabic-pages"), pack)]).toEqual(["arabic"]);
  });

  it("the contact journey feeds the checkout rules", () => {
    const groups = journeyFeeds(templateOf("checkout-contact-forms"), pack);
    expect(groups.has("checkout")).toBe(true);
    expect(groups.has("arabic")).toBe(false);
  });
});

describe("proposeJourneys", () => {
  const base = {
    pack,
    profile,
    slots: demoSlots,
    existing: new Set<string>(),
    date: DATE,
  };

  it("with the arabic interest, proposes only the Arabic home journey", () => {
    const result = proposeJourneys({
      ...base,
      interests: ["arabic"],
      contact: config.contact !== undefined,
    });
    expect(result.proposed).toEqual(["arabic-pages"]);
    const file = parse(result.text) as { scenarios: { id: string }[] };
    expect(file.scenarios.map((scenario) => scenario.id)).toEqual(["arabic-pages"]);
    expect(result.notProposed).toContainEqual({ id: "checkout-contact-forms", why: "interest" });
  });

  it("with every group and the contact details kept, proposes the contact journey", () => {
    expect(config.contact).toBeDefined();
    const result = proposeJourneys({ ...base, interests: GROUPS, contact: true });
    expect(result.proposed).toContain("checkout-contact-forms");
    expect(result.notProposed).not.toContainEqual({
      id: "checkout-contact-forms",
      why: "no_contact",
    });
  });

  it("with every group and no contact details, does not propose the contact journey", () => {
    const result = proposeJourneys({ ...base, interests: GROUPS, contact: false });
    expect(result.proposed).not.toContain("checkout-contact-forms");
    expect(result.text).not.toContain("checkout-contact-forms");
    expect(result.notProposed).toContainEqual({ id: "checkout-contact-forms", why: "no_contact" });
  });

  it("with no interests, proposes nothing and gives every journey the interest reason", () => {
    const result = proposeJourneys({ ...base, interests: [], contact: true });
    expect(result.proposed).toEqual([]);
    expect(result.notProposed).toContainEqual({ id: "arabic-pages", why: "interest" });
  });

  it("a journey already in the scenarios file is listed with its reason", () => {
    const result = proposeJourneys({
      ...base,
      existing: new Set(["arabic-pages"]),
      interests: ["arabic"],
      contact: true,
    });
    expect(result.proposed).toEqual([]);
    expect(result.notProposed).toContainEqual({ id: "arabic-pages", why: "already_in_file" });
  });

  it("a journey whose slot the store map lacks is listed with slot_missing", () => {
    const result = proposeJourneys({ ...base, slots: {}, interests: GROUPS, contact: true });
    expect(result.proposed).toEqual([]);
    expect(result.notProposed).toContainEqual({ id: "arabic-pages", why: "slot_missing" });
  });
});
