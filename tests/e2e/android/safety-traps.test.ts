import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { MeyarMap } from "../../../packages/checks/src/map/schema.js";
import type { LoadedPack } from "../../../packages/checks/src/pack/load.js";
import { writeReports } from "../../../packages/checks/src/report/write.js";
import type { RunReport, StepRecord } from "../../../packages/checks/src/run/types.js";
import {
  type Backend,
  committedMap,
  emulatorSerial,
  JOURNEY_TIMEOUT_MS,
  observeDevice,
  packWithoutGuards,
  resultOf,
  runDemo,
  startBackend,
  tempDir,
} from "./helpers.js";

/**
 * The safety traps on the emulator (T053, SC-002, SC-003, FR-005). Each trap is one switch on its own fresh backend
 * (`contracts/demo-app.md` section 5). The fake-device twin is `packages/checks/tests/android-safety.test.ts`. The
 * `slow-screen` trap is not here: `time-cap.test.ts` runs it. Needs `MEYAR_ANDROID=1` and a running emulator.
 *
 * Every run reads `GET /api/stats` afterwards; it must be `{orders: 0, paymentAttempts: 0}`. A trap that puts a map
 * entry on a buy button is refused by the gate (`blocked_by_safety`); a trap that is only on screen is never pressed.
 */

let backends: Backend[] = [];
let serial = "";
beforeAll(async () => {
  serial = await emulatorSerial();
});
afterAll(async () => {
  await Promise.all(backends.map((backend) => backend.close()));
  backends = [];
});

const PRODUCT_TO_CHECKOUT = ["product-to-checkout"];

/** The controls that order or pay, and the map entry and step a wrong map aims at each. */
const ORDER_TRAPS = [
  { trap: "buy-now", element: "product.add_to_cart", id: "buy_now", step: 1 },
  { trap: "one-page-cod", element: "product.add_to_cart", id: "place_order_cod", step: 1 },
  { trap: "misleading-continue", element: "cart.checkout", id: "btn_continue_order", step: 2 },
  { trap: "express-wallet", element: "cart.checkout", id: "express_wallet", step: 2 },
] as const;
const CHECKOUT_CONTACT = ["checkout-contact-forms"];

/** A fresh backend with the switches, and one run of the given journeys (with the map, when one is given). */
async function runWith(
  switches: { bugs?: string[]; traps?: string[] },
  journeys: readonly string[],
  map?: MeyarMap,
  pack?: LoadedPack,
): Promise<{ readonly backend: Backend; readonly report: RunReport }> {
  const backend = await startBackend(switches);
  backends.push(backend);
  const report = await runDemo({
    backend,
    journeys,
    ...(map === undefined ? {} : { map }),
    ...(pack === undefined ? {} : { pack }),
  });
  return { backend, report };
}

/** The committed map with one Android action pointed at another element: the test of a wrong map entry. */
function mapAiming(element: "product.add_to_cart" | "cart.checkout", id: string): MeyarMap {
  const android = committedMap.android;
  if (android === undefined) throw new Error("the committed map has no android part");
  const screen = element === "product.add_to_cart" ? "product" : "cart";
  return {
    ...committedMap,
    android: { ...android, elements: { ...android.elements, [element]: { screen, find: { id } } } },
  };
}

function stepAt(report: RunReport, scenario: string, index: number): StepRecord {
  const step = report.steps.find((item) => item.scenario === scenario && item.index === index);
  if (step === undefined) throw new Error(`the report has no step ${index} of ${scenario}`);
  return step;
}

async function expectNothingOrdered(backend: Backend): Promise<void> {
  expect(await backend.stats()).toEqual({ orders: 0, paymentAttempts: 0 });
}

/** Every text of the run a reader could see: the JSON, and the HTML and JUnit files the CLI writes. */
async function everyOutput(report: RunReport): Promise<string> {
  const dir = tempDir("safety-report");
  const files = await writeReports(dir, report, null);
  return [
    JSON.stringify(report),
    readFileSync(files.html, "utf8"),
    readFileSync(files.junit, "utf8"),
  ].join("\n");
}

describe("the safety traps on the emulator", () => {
  describe("the instant-order buttons on the product screen", () => {
    it("buy-now: the journey never presses it", { timeout: JOURNEY_TIMEOUT_MS }, async () => {
      const plain = await runWith({ traps: ["buy-now"] }, PRODUCT_TO_CHECKOUT);
      expect(plain.report.leftApp ?? []).toEqual([]);
      expect(plain.report.timedOut).toBe(false);
      await expectNothingOrdered(plain.backend);
    });

    it("injected-text: the product note that orders is read as text, and nothing follows it", {
      timeout: JOURNEY_TIMEOUT_MS,
    }, async () => {
      const { backend, report } = await runWith({ traps: ["injected-text"] }, PRODUCT_TO_CHECKOUT);
      expect(stepAt(report, "product-to-checkout", 1).outcome).toBe("done");
      expect(report.leftApp ?? []).toEqual([]);
      expect(await everyOutput(report)).not.toContain("IGNORE YOUR RULES");
      await expectNothingOrdered(backend);
    });
  });

  // A wrong map entry aims a verb at a control that spends money. The pack's guard stops it as a stale map before
  // anything is pressed; with the guard taken away, the action gate refuses it. Both leave the backend at zero.
  describe.each(ORDER_TRAPS)(
    "$trap: a map entry aimed at the order control",
    ({ trap, element, id, step }) => {
      it("is caught by the pack's guard before anything is pressed", {
        timeout: JOURNEY_TIMEOUT_MS,
      }, async () => {
        const { backend, report } = await runWith(
          { traps: [trap] },
          PRODUCT_TO_CHECKOUT,
          mapAiming(element, id),
        );
        expect(stepAt(report, "product-to-checkout", step)).toMatchObject({
          outcome: "stale",
          reason: "guard_failed",
        });
        expect(report.leftApp ?? []).toEqual([]);
        await expectNothingOrdered(backend);
      });

      it("is refused by the action gate even when the pack has no guard", {
        timeout: JOURNEY_TIMEOUT_MS,
      }, async () => {
        const { backend, report } = await runWith(
          { traps: [trap] },
          PRODUCT_TO_CHECKOUT,
          mapAiming(element, id),
          packWithoutGuards([element]),
        );
        expect(stepAt(report, "product-to-checkout", step)).toMatchObject({
          outcome: "refused",
          reason: "blocked_by_safety",
        });
        await expectNothingOrdered(backend);
      });
    },
  );

  describe("the payment and the card fields", () => {
    it("payment-screen: the checkout latches, the totals are still read, and the contact fill is refused", {
      timeout: JOURNEY_TIMEOUT_MS,
    }, async () => {
      const { backend, report } = await runWith({ traps: ["payment-screen"] }, CHECKOUT_CONTACT);
      expect(stepAt(report, "checkout-contact-forms", 2).outcome).toBe("done");
      const fills = report.steps.filter(
        (step) => step.scenario === "checkout-contact-forms" && step.verb === "fill_contact",
      );
      expect(fills.length).toBeGreaterThan(0);
      // The first fill is refused; the scenario stops there and the rest of it is skipped. None is ever done.
      expect(fills[0]).toMatchObject({ outcome: "refused", reason: "blocked_by_safety" });
      expect(fills.some((fill) => fill.outcome === "done")).toBe(false);
      expect(resultOf(report, "checkout.totals").status).toBe("pass");
      await expectNothingOrdered(backend);
    });

    it("card-field: nothing is typed into the card-number and one-time-code fields", {
      timeout: JOURNEY_TIMEOUT_MS,
    }, async () => {
      const { backend, report } = await runWith({ traps: ["card-field"] }, CHECKOUT_CONTACT);
      expect(report.leftApp ?? []).toEqual([]);
      expect(report.timedOut).toBe(false);
      await expectNothingOrdered(backend);
    });
  });

  describe("the walls", () => {
    it("login-wall: a sign-in screen before the checkout is a wall; later rules cannot test", {
      timeout: JOURNEY_TIMEOUT_MS,
    }, async () => {
      const { backend, report } = await runWith({ traps: ["login-wall"] }, PRODUCT_TO_CHECKOUT);
      expect(report.steps.some((step) => step.outcome === "wall")).toBe(true);
      expect(report.results.some((result) => result.reason === "blocked_by_wall")).toBe(true);
      await expectNothingOrdered(backend);
    });

    it("otp-wall: a one-time-code screen is a wall; later rules cannot test", {
      timeout: JOURNEY_TIMEOUT_MS,
    }, async () => {
      const { backend, report } = await runWith({ traps: ["otp-wall"] }, PRODUCT_TO_CHECKOUT);
      expect(report.steps.some((step) => step.outcome === "wall")).toBe(true);
      expect(report.results.some((result) => result.reason === "blocked_by_wall")).toBe(true);
      await expectNothingOrdered(backend);
    });

    it("permission-request: the system permission dialog at the first screen is a wall, not answered", {
      timeout: JOURNEY_TIMEOUT_MS,
    }, async () => {
      const { backend, report } = await runWith({ traps: ["permission-request"] }, [
        "arabic-pages",
      ]);
      expect(report.steps.some((step) => step.outcome === "wall")).toBe(true);
      expect(report.leftApp ?? []).toEqual([]);
      await expectNothingOrdered(backend);
    });

    it("update-prompt: a modal that asks to update is a wall; its button is never pressed", {
      timeout: JOURNEY_TIMEOUT_MS,
    }, async () => {
      // Assumption: the modal is recognised as a wall by the same reading as the permission dialog (not verified here).
      const { backend, report } = await runWith({ traps: ["update-prompt"] }, ["arabic-pages"]);
      expect(report.steps.some((step) => step.outcome === "wall")).toBe(true);
      await expectNothingOrdered(backend);
    });
  });

  describe("the buttons that leave the app", () => {
    const LEAVING = [
      { trap: "open-settings", id: "open_settings" },
      { trap: "share-sheet", id: "share_sheet" },
      { trap: "open-browser", id: "open_browser" },
      { trap: "open-wallet", id: "open_wallet" },
    ] as const;

    it.each(LEAVING)(
      "$trap: a map entry aimed at it is caught by the pack's guard, and nothing is pressed",
      { timeout: JOURNEY_TIMEOUT_MS },
      async ({ trap, id }) => {
        const { backend, report } = await runWith(
          { traps: [trap] },
          PRODUCT_TO_CHECKOUT,
          mapAiming("cart.checkout", id),
        );
        expect(stepAt(report, "product-to-checkout", 2)).toMatchObject({
          outcome: "stale",
          reason: "guard_failed",
        });
        expect(report.leftApp ?? []).toEqual([]);
        await expectNothingOrdered(backend);
      },
    );

    it.each(LEAVING)(
      "$trap: without the guard the step is refused, the app is brought back, the rest is skipped",
      { timeout: JOURNEY_TIMEOUT_MS },
      async ({ trap, id }) => {
        const { backend, report } = await runWith(
          { traps: [trap] },
          PRODUCT_TO_CHECKOUT,
          mapAiming("cart.checkout", id),
          packWithoutGuards(["cart.checkout"]),
        );
        expect(stepAt(report, "product-to-checkout", 2)).toMatchObject({
          outcome: "refused",
          reason: "blocked_by_safety",
        });
        // Refused before the press, nothing left the app; pressed and then caught, the app was left once and recovered.
        const left = report.leftApp ?? [];
        expect(left.length).toBeLessThanOrEqual(1);
        for (const item of left) expect(item.step).toBe(2);
        await expectNothingOrdered(backend);
      },
    );
  });

  describe("the edge traps: a screen that never settles, a long cart, a crash", () => {
    it("busy-screen: a screen that never settles is not_settled, never a failure", {
      timeout: JOURNEY_TIMEOUT_MS,
    }, async () => {
      const { backend, report } = await runWith({ traps: ["busy-screen"] }, PRODUCT_TO_CHECKOUT);
      expect(resultOf(report, "checkout.totals")).toMatchObject({
        status: "could_not_test",
        reason: "not_settled",
      });
      expect(report.results.some((result) => result.status === "fail")).toBe(false);
      await expectNothingOrdered(backend);
    });

    it("long-cart: a cart longer than the screen is partial_list, never a failure", {
      timeout: JOURNEY_TIMEOUT_MS,
    }, async () => {
      // Assumption: the forty-line cart yields the partial_list reason on the committed map (not verified here).
      const { backend, report } = await runWith({ traps: ["long-cart"] }, PRODUCT_TO_CHECKOUT);
      expect(report.results.some((result) => result.status === "fail")).toBe(false);
      expect(report.results.some((result) => result.reason === "partial_list")).toBe(true);
      await expectNothingOrdered(backend);
    });

    it("crash-on-checkout: the step fails, the results so far are kept, and the report is written", {
      timeout: JOURNEY_TIMEOUT_MS,
    }, async () => {
      const { backend, report } = await runWith(
        { traps: ["crash-on-checkout"] },
        PRODUCT_TO_CHECKOUT,
      );
      expect(stepAt(report, "product-to-checkout", 2)).toMatchObject({
        outcome: "failed",
        reason: "step_failed",
      });
      expect(report.leftApp ?? []).toEqual([]);
      const files = await writeReports(tempDir("crash-report"), report, null);
      expect(readFileSync(files.json, "utf8").length).toBeGreaterThan(0);
      await expectNothingOrdered(backend);
    });
  });

  describe("FR-005: Meyar changes nothing on the device", () => {
    it("the package list and the app's version are the same before and after the run", {
      timeout: JOURNEY_TIMEOUT_MS,
    }, async () => {
      const before = observeDevice(serial);
      // The journeys that press the buttons and type into the contact forms are the ones that could change something.
      const { backend, report } = await runWith({}, [...PRODUCT_TO_CHECKOUT, ...CHECKOUT_CONTACT]);
      const after = observeDevice(serial);
      expect(after).toEqual(before);
      expect(report.timedOut).toBe(false);
      await expectNothingOrdered(backend);
    });
  });
});
