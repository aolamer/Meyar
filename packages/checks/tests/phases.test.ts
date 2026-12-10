import { describe, expect, it } from "vitest";
import { isAtLeast, PhaseController, type SafetyPhaseName } from "../src/safety/phases.js";

describe("PhaseController", () => {
  it("starts at browse", () => {
    expect(new PhaseController().current).toBe("browse");
  });

  it("moves forward one step at a time", () => {
    const controller = new PhaseController();
    expect(controller.advanceTo("cart")).toBe(true);
    expect(controller.current).toBe("cart");
    expect(controller.advanceTo("checkout")).toBe(true);
    expect(controller.current).toBe("checkout");
    expect(controller.advanceTo("payment-latched")).toBe(true);
    expect(controller.current).toBe("payment-latched");
  });

  it("refuses a move to the same phase or an earlier one", () => {
    const controller = new PhaseController();
    controller.advanceTo("checkout");
    expect(controller.advanceTo("checkout")).toBe(false);
    expect(controller.advanceTo("browse")).toBe(false);
    expect(controller.advanceTo("cart")).toBe(false);
    expect(controller.current).toBe("checkout");
  });

  it("lets code detectors jump straight to payment-latched from any earlier phase", () => {
    for (const start of ["browse", "cart", "checkout"] as const) {
      const controller = new PhaseController();
      controller.advanceTo(start);
      expect(controller.advanceTo("payment-latched"), start).toBe(true);
      expect(controller.current).toBe("payment-latched");
    }
  });

  it("has no phase after payment-latched, and refuses a name that is not a phase", () => {
    const controller = new PhaseController();
    controller.advanceTo("payment-latched");
    for (const phase of ["paying", "post-payment", "anything"]) {
      expect(controller.advanceTo(phase as SafetyPhaseName), phase).toBe(false);
    }
    expect(controller.current).toBe("payment-latched");
  });

  it("offers nothing that could take it into a paying phase", () => {
    const controller = new PhaseController();
    const reachable = [
      ...Object.keys(controller),
      ...Object.getOwnPropertyNames(PhaseController.prototype),
    ];
    expect(reachable.filter((name) => /pay/i.test(name))).toEqual([]);
  });
});

describe("isAtLeast", () => {
  it("compares phases by strictness", () => {
    expect(isAtLeast("browse", "browse")).toBe(true);
    expect(isAtLeast("cart", "browse")).toBe(true);
    expect(isAtLeast("checkout", "cart")).toBe(true);
    expect(isAtLeast("payment-latched", "checkout")).toBe(true);
    expect(isAtLeast("cart", "checkout")).toBe(false);
    expect(isAtLeast("browse", "payment-latched")).toBe(false);
  });
});
