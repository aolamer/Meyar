import { describe, expect, it } from "vitest";
import { FileError } from "../src/files.js";
import {
  ALL_VERBS,
  APP_VERBS,
  AVAILABLE_VERBS,
  journeyText,
  landingPageOf,
  ORDER_VERBS,
  parseScenarios,
  type RawStep,
  StepSchema,
  scenarioHash,
  stepToFile,
  toStep,
} from "../src/run/scenario.js";

// Spec 010 (T072): the shapes of the journey steps. The hashes below were taken from the code BEFORE the new steps
// were added: an approval written before them must still be valid, byte for byte.

const WEB = `version: 1
scenarios:
  - id: product-to-checkout
    title: A product to the checkout
    language: ar
    steps:
      - open: /product/dates-sukkari
        page: product
      - add_to_cart: true
        page: cart
      - checkout: true
        page: checkout
  - id: search-spelling
    title: A search, spelled another way
    language: ar
    steps:
      - search: تمر
        variant: spelling
        page: search
      - open: /
        page: home
  - id: sort-price
    title: A category sorted from the lowest price
    language: en
    steps:
      - open: /category/dates
        page: category
      - sort: price_asc
        page: category
  - id: contact-fields
    title: Contact fields typed at the checkout
    steps:
      - open: /checkout
        page: checkout
      - fill_contact: phone
        page: checkout
      - fill_contact: address
        page: checkout
  - id: consent-first
    title: Accepts the banner first
    language: en
    steps:
      - consent: accept
        page: home
      - open: /
        page: home
  - id: bare-steps
    title: Bare verbs
    steps:
      - open: /cart
        page: cart
      - checkout
  - id: no-language
    title: No language given
    steps:
      - open: /
        page: home
`;

const APP = `version: 1
scenarios:
  - id: app-product
    title: An app product to the cart
    platform: android
    language: ar
    steps:
      - open: home-screen
        page: home
      - add_to_cart: true
        page: cart
`;

/** The fingerprints of the journeys above, taken from the code before T072 changed it. */
const BEFORE_T072: Record<string, string> = {
  "product-to-checkout": "sha256:4a1a4937b17f6d1a1b359dcf92574211411e8b10965332434a56c30ab9e1efde",
  "search-spelling": "sha256:20d984b47b6d35b895f960f0f36a5ae44ebf7002a11a054146c9a3cffdb82e06",
  "sort-price": "sha256:489facc2641d37185a6a74ae10ba4aa709123daa75f98f6fd70ac20d727bcbfc",
  "contact-fields": "sha256:b83959e6a36c3e27d7ec48e59e5e9022643d7daa8fbf35717f30c4a209fe52eb",
  "consent-first": "sha256:fc27074d36425fae084aa8b8e84aaf5a388212025e4306b99d91c1d8c1ddd0fe",
  "bare-steps": "sha256:4acae156c6e88db546f9d2827806696d3f4d1976cc457b80412fd7688e35e12c",
  "no-language": "sha256:edf80dfb4111ef632ac92851f12c9d308d41b516447d00048ca886e0491cfc21",
  "app-product": "sha256:8912309b41bf5ff77cbfc7bc24e98e4720489950f900cfbb8a582ac991882f33",
};

/** One step of each new verb, with and without a page, as a file writes it. */
const NEW_STEPS: readonly RawStep[] = [
  { verb: "open_item", target: "search.results", page: "product", variant: null, place: 1 },
  { verb: "open_item", target: "own.recommendations", page: "product", variant: null, place: 10 },
  { verb: "choose", target: "own.size", page: null, variant: null, option: "كبير" },
  { verb: "choose", target: "own.colour", page: "product", variant: null, option: "Red" },
  { verb: "press", target: "own.favourite", page: null, variant: null },
  { verb: "press", target: "own.favourite", page: "wishlist", variant: null },
  { verb: "open_cart", target: null, page: null, variant: null },
  { verb: "open_cart", target: null, page: "cart_after_coupon", variant: null },
  { verb: "set_quantity", target: "3", page: null, variant: null },
  { verb: "set_quantity", target: "10", page: "cart", variant: null },
  { verb: "remove_from_cart", target: null, page: null, variant: null },
  { verb: "remove_from_cart", target: null, page: "cart", variant: null },
  { verb: "apply_coupon", target: "MEYAR10", page: null, variant: null },
  { verb: "apply_coupon", target: "MEYAR10", page: "cart_after_coupon", variant: null },
  { verb: "switch_language", target: "en", page: null, variant: null },
  { verb: "switch_language", target: "ar", page: "home", variant: null },
  { verb: "back", target: null, page: null, variant: null },
  { verb: "back", target: null, page: "product", variant: null },
];

/** Refuses a single step written in a file, and returns the error. */
function refusedStep(stepText: string): FileError {
  const text = `version: 1
scenarios:
  - id: refused
    title: Refused
    steps:
      - ${stepText}
`;
  try {
    parseScenarios("journeys.yaml", text, "web", true);
  } catch (error) {
    if (error instanceof FileError) return error;
    throw error;
  }
  throw new Error(`the step was accepted: ${stepText}`);
}

describe("the fingerprints of approvals written before T072", () => {
  it("are unchanged for every journey of the older verbs, languages and apps", () => {
    const web = parseScenarios("journeys.yaml", WEB, "web", true);
    const app = parseScenarios("journeys.yaml", APP, "android", true);
    const hashes = [...web, ...app].map((scenario) => [
      scenario.id,
      scenarioHash(scenario.id, scenario.steps, scenario.platform, scenario.language ?? null),
    ]);
    expect(hashes.length).toBe(Object.keys(BEFORE_T072).length);
    for (const [id, hash] of hashes) expect(hash, id).toBe(BEFORE_T072[id as string]);
  });

  it("append place and option, as one object, only for the steps that have them", () => {
    const plain = scenarioHash("x", [
      { verb: "checkout", target: null, page: null, variant: null },
    ]);
    const withPlace = scenarioHash("x", [
      { verb: "open_item", target: "search.results", page: "product", variant: null, place: 1 },
    ]);
    const withOption = scenarioHash("x", [
      { verb: "choose", target: "own.size", page: null, variant: null, option: "كبير" },
    ]);
    expect(plain).not.toBe(withPlace);
    expect(withPlace).not.toBe(withOption);
  });
});

describe("the schema reads each new step", () => {
  it("reads open_item with its list and place", () => {
    const step = toStep(
      StepSchema.parse({ open_item: { list: "search.results", place: 3 }, page: "product" }),
    );
    expect(step).toEqual({
      verb: "open_item",
      target: "search.results",
      page: "product",
      variant: null,
      place: 3,
    });
  });

  it("reads choose with its element and option, with or without a page", () => {
    const withPage = toStep(
      StepSchema.parse({ choose: { element: "own.size", option: "كبير" }, page: "product" }),
    );
    const bare = toStep(StepSchema.parse({ choose: { element: "own.size", option: "كبير" } }));
    expect(withPage).toMatchObject({ verb: "choose", target: "own.size", option: "كبير" });
    expect(bare).toMatchObject({ verb: "choose", target: "own.size", page: null });
  });

  it("reads the other new verbs in their written shapes", () => {
    expect(toStep(StepSchema.parse("open_cart"))).toMatchObject({ verb: "open_cart", page: null });
    expect(toStep(StepSchema.parse({ open_cart: true, page: "cart" }))).toMatchObject({
      verb: "open_cart",
      page: "cart",
    });
    expect(toStep(StepSchema.parse({ set_quantity: 3 }))).toMatchObject({
      verb: "set_quantity",
      target: "3",
    });
    expect(toStep(StepSchema.parse({ apply_coupon: "MEYAR10", page: "cart" }))).toMatchObject({
      verb: "apply_coupon",
      target: "MEYAR10",
    });
    expect(toStep(StepSchema.parse({ switch_language: "en" }))).toMatchObject({
      verb: "switch_language",
      target: "en",
    });
    expect(toStep(StepSchema.parse({ press: "own.favourite" }))).toMatchObject({
      verb: "press",
      target: "own.favourite",
      page: null,
    });
    expect(toStep(StepSchema.parse("back"))).toMatchObject({ verb: "back", target: null });
  });

  it("gives back, for every new verb, the step it was written from (a loop with and without a page)", () => {
    for (const step of NEW_STEPS) {
      const again = toStep(StepSchema.parse(stepToFile(step)));
      expect(again.verb, JSON.stringify(step)).toBe(step.verb);
      expect(again.target, JSON.stringify(step)).toBe(step.target);
      expect(again.page, JSON.stringify(step)).toBe(step.page);
      expect(again.place, JSON.stringify(step)).toBe(step.place);
      expect(again.option, JSON.stringify(step)).toBe(step.option);
    }
  });

  it("refuses a wrong value on its line, in words that say what to write", () => {
    const cases: [string, RegExp][] = [
      ["open_item: { list: search.results, place: 0 }\n        page: product", /1 to 10/u],
      ["open_item: { list: search.results, place: 11 }\n        page: product", /1 to 10/u],
      ["open_item: { list: search.results, place: 1 }", /shape/u],
      ["open_item: { list: Search Results, place: 1 }\n        page: product", /element id/u],
      ['choose: { element: own.size, option: "" }', /1 to 100/u],
      [`choose: { element: own.size, option: "${"x".repeat(101)}" }`, /1 to 100/u],
      ["set_quantity: 11", /1 to 10/u],
      ['set_quantity: "3"', /shape/u],
      ["switch_language: fr", /shape/u],
      ["apply_coupon: MEYAR 10", /code/u],
      ["open_item", /shape/u],
    ];
    for (const [text, message] of cases) {
      const error = refusedStep(text);
      expect(error.line, text).toBeGreaterThan(0);
      expect(error.message, text).toMatch(message);
    }
  });
});

describe("the verbs the engine runs", () => {
  it("names the new verbs in ALL_VERBS, and runs open_item and choose only", () => {
    for (const verb of [
      "open_item",
      "choose",
      "press",
      "open_cart",
      "set_quantity",
      "remove_from_cart",
      "apply_coupon",
      "switch_language",
      "back",
    ]) {
      expect(ALL_VERBS as readonly string[], verb).toContain(verb);
    }
    expect(ALL_VERBS as readonly string[]).not.toContain("open_result");
    expect(AVAILABLE_VERBS as readonly string[]).toContain("open_item");
    expect(AVAILABLE_VERBS as readonly string[]).toContain("choose");
    // The two order verbs can be written in a journey, and only `meyar orders run` walks them (T114).
    expect([...AVAILABLE_VERBS, ...ORDER_VERBS].sort()).toEqual([...ALL_VERBS].sort());
  });

  it("refuses a verb the engine does not run, with the words that say what to check", () => {
    // Every verb of the engine is built now, so the verb that is not built is made up for this test.
    const error = refusedStep("teleport: own.favourite");
    expect(error.message).toMatch(
      /not written in a shape a verb takes: check the verb's spelling/u,
    );
  });

  it("refuses an app journey that uses open_item or choose when it is loaded", () => {
    const text = `version: 1
scenarios:
  - id: app-list
    title: An app list
    platform: android
    steps:
      - open_item: { list: search.results, place: 1 }
        page: product
`;
    expect(() => parseScenarios("journeys.yaml", text, "android", true)).toThrow(
      /open_item, which is not available on Android/u,
    );
    expect(APP_VERBS as readonly string[]).not.toContain("open_item");
    expect(APP_VERBS as readonly string[]).not.toContain("choose");
  });

  it("reads every new step as text a person can follow", () => {
    const text = (step: RawStep) => journeyText([step]);
    expect(text(NEW_STEPS[0] as RawStep)).toBe("open item 1 of search.results");
    expect(text(NEW_STEPS[2] as RawStep)).toBe('choose "كبير" in own.size');
    expect(text(NEW_STEPS[4] as RawStep)).toBe("press own.favourite");
    expect(text(NEW_STEPS[8] as RawStep)).toBe("set quantity 3");
    expect(text(NEW_STEPS[12] as RawStep)).toBe("apply coupon MEYAR10");
    expect(text(NEW_STEPS[14] as RawStep)).toBe("switch language en");
  });

  it("lands open_cart on the cart unless the step names a page", () => {
    expect(landingPageOf({ verb: "open_cart", page: null })).toBe("cart");
    expect(landingPageOf({ verb: "open_cart", page: "cart_after_coupon" })).toBe(
      "cart_after_coupon",
    );
    expect(landingPageOf({ verb: "press", page: null })).toBeNull();
    expect(landingPageOf({ verb: "checkout", page: null })).toBe("checkout");
  });
});
