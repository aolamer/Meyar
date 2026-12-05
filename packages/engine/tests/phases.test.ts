import { describe, expect, it } from "vitest";
import { isAtLeast, type NavigatorPhaseControl, PhaseController } from "../src/safety/phases.js";

function strictNavigator(controller: PhaseController): NavigatorPhaseControl {
  return controller.forNavigator();
}

describe("PhaseController", () => {
  it("starts at browse", () => {
    const controller = new PhaseController();
    expect(controller.current).toBe("browse");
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
    expect(controller.current).toBe("checkout");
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

  it("does not let plain advanceTo reach paying or post-payment", () => {
    const controller = new PhaseController();
    controller.advanceTo("payment-latched");
    expect(controller.advanceTo("paying")).toBe(false);
    expect(controller.advanceTo("post-payment")).toBe(false);
    expect(controller.current).toBe("payment-latched");
  });
});

describe("navigator-facing control", () => {
  it("can ask for a stricter phase", () => {
    const controller = new PhaseController();
    const navigator = strictNavigator(controller);
    expect(navigator.current).toBe("browse");
    expect(navigator.request("cart")).toBe(true);
    expect(navigator.request("checkout")).toBe(true);
    expect(navigator.request("payment-latched")).toBe(true);
    expect(navigator.current).toBe("payment-latched");
    expect(controller.current).toBe("payment-latched");
  });

  it("can never reach paying or post-payment, even at runtime", () => {
    const controller = new PhaseController();
    const navigator = strictNavigator(controller);
    const loose = navigator.request as unknown as (phase: string) => boolean;
    for (const phase of ["paying", "post-payment", "anything"]) {
      expect(loose(phase), phase).toBe(false);
    }
    expect(navigator.current).toBe("browse");
  });

  it("does not type-check a request for paying", () => {
    const navigator = strictNavigator(new PhaseController());
    // @ts-expect-error paying is not a phase a navigator can request
    expect(navigator.request("paying")).toBe(false);
  });

  it("cannot move the phases backwards", () => {
    const controller = new PhaseController();
    controller.advanceTo("checkout");
    const navigator = strictNavigator(controller);
    expect(navigator.request("browse")).toBe(false);
    expect(navigator.request("cart")).toBe(false);
    expect(navigator.request("checkout")).toBe(false);
    expect(navigator.current).toBe("checkout");
  });
});

describe("paying capability", () => {
  it("cannot be obtained from a controller", () => {
    const controller = new PhaseController();
    const reachable = [
      ...Object.keys(controller),
      ...Object.getOwnPropertyNames(PhaseController.prototype),
    ];
    expect(reachable.filter((name) => /pay/i.test(name))).toEqual([]);
  });

  it("enters paying exactly once", () => {
    const { phases, paying } = PhaseController.withPayingCapability();
    phases.advanceTo("payment-latched");
    expect(paying.enterPaying()).toBe(true);
    expect(phases.current).toBe("paying");
    expect(paying.enterPaying()).toBe(false);
    expect(phases.current).toBe("paying");
  });

  it("enters paying only from payment-latched", () => {
    for (const start of ["browse", "cart", "checkout"] as const) {
      const { phases, paying } = PhaseController.withPayingCapability();
      phases.advanceTo(start);
      expect(paying.enterPaying(), start).toBe(false);
      expect(phases.current).toBe(start);
    }
  });

  it("leaves paying for post-payment exactly once", () => {
    const { phases, paying } = PhaseController.withPayingCapability();
    expect(paying.endPaying()).toBe(false);
    phases.advanceTo("payment-latched");
    paying.enterPaying();
    expect(paying.endPaying()).toBe(true);
    expect(phases.current).toBe("post-payment");
    expect(paying.endPaying()).toBe(false);
  });

  it("closes every move once paying has begun", () => {
    const { phases, paying } = PhaseController.withPayingCapability();
    const navigator = strictNavigator(phases);
    phases.advanceTo("payment-latched");
    paying.enterPaying();
    expect(phases.advanceTo("payment-latched")).toBe(false);
    expect(phases.advanceTo("cart")).toBe(false);
    expect(navigator.request("checkout")).toBe(false);
    expect(navigator.current).toBe("paying");
  });

  it("never returns to paying after post-payment", () => {
    const { phases, paying } = PhaseController.withPayingCapability();
    phases.advanceTo("payment-latched");
    paying.enterPaying();
    paying.endPaying();
    expect(paying.enterPaying()).toBe(false);
    expect(phases.advanceTo("payment-latched")).toBe(false);
    expect(phases.current).toBe("post-payment");
  });
});

describe("isAtLeast", () => {
  it("compares phases by strictness", () => {
    expect(isAtLeast("browse", "browse")).toBe(true);
    expect(isAtLeast("cart", "browse")).toBe(true);
    expect(isAtLeast("checkout", "cart")).toBe(true);
    expect(isAtLeast("payment-latched", "checkout")).toBe(true);
    expect(isAtLeast("paying", "payment-latched")).toBe(true);
    expect(isAtLeast("post-payment", "paying")).toBe(true);
    expect(isAtLeast("cart", "checkout")).toBe(false);
    expect(isAtLeast("browse", "payment-latched")).toBe(false);
  });
});
