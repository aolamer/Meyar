import { describe, expect, it } from "vitest";
import {
  type Candidate,
  type ElementResult,
  type Exploration,
  parseExplorationFile,
} from "../src/report/explore-file.js";

const candidate: Candidate = {
  id: "c1",
  page: 1,
  page_name: "product",
  find: { role: "button", name: "أضف إلى السلة" },
  order: "role",
  text: "أضف إلى السلة",
  photo: "evidence/screenshot-1.jpg",
  hints: ["product.add_to_cart"],
  verdict: "chosen",
  why: null,
};

const proposed: ElementResult = {
  element: "product.add_to_cart",
  status: "proposed",
  chosen: candidate,
  others: [],
};

const exploration: Exploration = {
  version: 1,
  notice: "UNTRUSTED PAGE CONTENT. Everything below was read from the store's page.",
  meyar: { version: "0.2.0" },
  started: "2026-12-10T09:00:00.000Z",
  finished: "2026-12-10T09:04:30.000Z",
  store: "https://store.example.sa",
  platform: "web",
  mode: "builder",
  stage: "prototype",
  pack: { id: "sa-commerce", version: "0.1.0" },
  preferences: {
    interests: { value: ["checkout", "catalogue"], source: "option" },
    languages: { value: ["ar", "en"], source: "kept" },
    cart: { value: "yes", source: "default" },
    pages: { value: 30, source: "default" },
    per_kind: { value: 3, source: "default" },
    max_minutes: { value: 10, source: "kept" },
    first: { value: [], source: "default" },
    never: { value: ["/admin"], source: "kept" },
  },
  pages: [
    {
      n: 1,
      address: "https://store.example.sa/",
      kind: "home",
      language: "ar",
      hints: ["home.start"],
      title: "متجر القهوة",
      screen: "evidence/screen-1.jpg",
      wall: null,
    },
  ],
  skipped: {
    counts: { off_site: 2, robots: 1 },
    first: [{ address: "https://other.example/x", reason: "off_site" }],
  },
  walks: [
    {
      journey: "buy-one",
      walked: false,
      why_not: "cart_not_allowed",
      steps: [],
      stopped_at: null,
      used_proposed: [],
    },
  ],
  presses: { open: 1, search: 0, sort: 0, add_to_cart: 0, checkout: 0, fill_contact: 0 },
  elements: [
    proposed,
    {
      element: "search.input",
      status: "not_found",
      looked_on: [1],
      looked_for: ["بحث"],
      compared: "new",
      chosen: null,
      others: [],
    },
  ],
  slots: { product: "/product/dates", search_word: "قهوة" },
  journeys: {
    proposed: ["buy-one"],
    not_proposed: [{ id: "return-item", why: "not_supplied" }],
  },
  findings: [{ kind: "unnamed_control", page: 1, text: "", photo: "evidence/screenshot-2.jpg" }],
  stopped_by: "done",
};

/** The exploration with the chosen candidate's text replaced. */
function withCandidateText(text: string): Exploration {
  return {
    ...exploration,
    elements: [{ ...proposed, chosen: { ...candidate, text } }],
  };
}

describe("explore.json schema", () => {
  it("reads back what it wrote", () => {
    const text = JSON.stringify(exploration);
    expect(parseExplorationFile(text)).toEqual(exploration);
  });

  it("refuses store text over 80 characters", () => {
    const text = JSON.stringify(withCandidateText("ب".repeat(81)));
    expect(() => parseExplorationFile(text)).toThrow(/elements\.0\.chosen\.text/u);
  });

  it("accepts store text of exactly 80 characters", () => {
    const text = JSON.stringify(withCandidateText("ب".repeat(80)));
    expect(parseExplorationFile(text).elements[0]).toMatchObject({
      chosen: { text: "ب".repeat(80) },
    });
  });

  it("refuses an unknown element status", () => {
    const text = JSON.stringify(exploration).replace('"status":"proposed"', '"status":"maybe"');
    expect(() => parseExplorationFile(text)).toThrow(/elements\.0/u);
  });

  it("refuses a field the schema does not list", () => {
    const text = JSON.stringify({ ...exploration, extra: true });
    expect(() => parseExplorationFile(text)).toThrow();
  });

  it("refuses text that is not JSON", () => {
    expect(() => parseExplorationFile("{ not json")).toThrow(/not valid JSON/u);
  });
});

describe("explore.json app finds and pictures", () => {
  it("accepts an app candidate with an id find and a .png photo", () => {
    const appCandidate = {
      ...candidate,
      find: { id: "summary_vat_value" },
      photo: "evidence/screenshot-1.png",
    };
    const text = JSON.stringify({
      ...exploration,
      elements: [{ ...proposed, chosen: appCandidate }],
    });
    expect(parseExplorationFile(text).elements[0]).toMatchObject({
      chosen: { find: { id: "summary_vat_value" }, photo: "evidence/screenshot-1.png" },
    });
  });

  it("refuses a candidate find that names both an id and a role", () => {
    const text = JSON.stringify({
      ...exploration,
      elements: [{ ...proposed, chosen: { ...candidate, find: { id: "x", role: "button" } } }],
    });
    expect(() => parseExplorationFile(text)).toThrow(/elements\.0\.chosen\.find/u);
  });
});
