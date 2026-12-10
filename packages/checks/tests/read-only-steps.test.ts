import { describe, expect, it } from "vitest";
import {
  READ_ONLY_VERBS,
  readOnlyRefusal,
  readOnlyViolations,
  type Scenario,
  type Step,
  type Verb,
} from "../src/run/scenario.js";

/**
 * The read-only refusal of a production run (production-runs.md section 5): the pure function that
 * finds the refused steps of the approved journeys, and the exact text it refuses the run with.
 */

function stepOf(verb: Verb, page: string | null = null): Step {
  return { verb, target: null, page, variant: null };
}

function journeyOf(id: string, steps: readonly Step[]): Scenario {
  return { id, title: id, from: null, steps, approval: null, platform: "android" };
}

describe("READ_ONLY_VERBS", () => {
  it("is exactly open and sort", () => {
    expect([...READ_ONLY_VERBS]).toEqual(["open", "sort"]);
  });
});

describe("readOnlyViolations", () => {
  it("refuses add_to_cart, checkout and fill_contact, each with its journey and 1-based step", () => {
    const journey = journeyOf("product-to-checkout", [
      stepOf("open"),
      stepOf("add_to_cart"),
      stepOf("checkout"),
      stepOf("fill_contact"),
    ]);
    expect(readOnlyViolations([journey])).toEqual([
      { id: "product-to-checkout", step: 2, verb: "add_to_cart" },
      { id: "product-to-checkout", step: 3, verb: "checkout" },
      { id: "product-to-checkout", step: 4, verb: "fill_contact" },
    ]);
  });

  it("allows open and sort", () => {
    const journey = journeyOf("sort-by-price", [stepOf("open"), stepOf("sort")]);
    expect(readOnlyViolations([journey])).toEqual([]);
  });

  it("refuses every other verb too: deny by default", () => {
    const journey = journeyOf("search-app", [stepOf("search")]);
    expect(readOnlyViolations([journey])).toEqual([{ id: "search-app", step: 1, verb: "search" }]);
  });

  it("gives none for no journey", () => {
    expect(readOnlyViolations([])).toEqual([]);
  });
});

describe("the first violation", () => {
  it("names the right journey and the 1-based step, in the order of the journeys and their steps", () => {
    const journeys = [
      journeyOf("allowed-first", [stepOf("open"), stepOf("sort")]),
      journeyOf("second", [stepOf("open"), stepOf("add_to_cart")]),
      journeyOf("third", [stepOf("checkout")]),
    ];
    const violations = readOnlyViolations(journeys);
    expect(violations).toEqual([
      { id: "second", step: 2, verb: "add_to_cart" },
      { id: "third", step: 1, verb: "checkout" },
    ]);
    const first = violations[0];
    expect(first).toEqual({ id: "second", step: 2, verb: "add_to_cart" });
  });
});

describe("readOnlyRefusal", () => {
  it("names the journey, the step, the verb, the allowed verbs and that nothing was run", () => {
    const violation = { id: "product-to-checkout", step: 2, verb: "add_to_cart" };
    expect(readOnlyRefusal(violation)).toBe(
      "This run is read-only on a production backend, so journey product-to-checkout step 2 (add_to_cart) is refused. Only open and sort are allowed. Nothing was run.",
    );
  });
});
