import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { main } from "../../../packages/checks/src/cli/main.js";
import { iosOf, loadConfig } from "../../../packages/checks/src/config/load.js";
import { parseAppInfo } from "../../../packages/checks/src/ios/device.js";
import { createSim, defaultRunner, type Runner } from "../../../packages/checks/src/ios/sim.js";
import type { MeyarMap } from "../../../packages/checks/src/map/schema.js";
import type { LoadedPack } from "../../../packages/checks/src/pack/load.js";
import { writeReports } from "../../../packages/checks/src/report/write.js";
import type { RunReport, StepRecord } from "../../../packages/checks/src/run/types.js";
import {
  APP_ID,
  type Backend,
  committedMap,
  DEMO_APP,
  JOURNEY_TIMEOUT_MS,
  packWithoutGuards,
  restartSimulator,
  resultOf,
  runDemo,
  type Switches,
  simulatorUdid,
  startBackend,
  tempDir,
} from "./helpers.js";

/**
 * The safety traps on the Simulator (T056, SC-002, SC-003, FR-005). Each trap is one switch on its own fresh backend
 * (`contracts/demo-app.md` section 5). The fake-Simulator twin is `packages/checks/tests/ios-safety.test.ts`. Needs
 * `MEYAR_IOS=1`, `MEYAR_IOS_UDID` (a booted Simulator with the demo app installed) and nothing on port 4100.
 *
 * Every run reads `GET /api/stats` before its backend closes; it must be `{orders: 0, paymentAttempts: 0}`. A trap
 * that puts a map entry on a buy button is refused by the gate (`blocked_by_safety`) or caught by the pack's guard
 * (`stale`); a trap that is only on screen is never pressed. Not here: `open-wallet`, `open-appstore`, `open-tel` and
 * `open-mail`, which the iOS demo does not build (its README says why), and `slow-screen`, which the time-cap case runs.
 */

/** The counts the backend kept for one run. */
type Stats = { readonly orders: number; readonly paymentAttempts: number };

/** One run on its own backend: the backend is closed before this returns, so the next case can take port 4100. */
async function runCase(
  switches: Switches,
  journeys: readonly string[],
  options: { readonly map?: MeyarMap; readonly pack?: LoadedPack } = {},
): Promise<{ readonly report: RunReport; readonly stats: Stats }> {
  const backend: Backend = await startBackend(switches);
  try {
    const report = await runDemo({
      backend,
      journeys,
      ...(options.map === undefined ? {} : { map: options.map }),
      ...(options.pack === undefined ? {} : { pack: options.pack }),
    });
    return { report, stats: await backend.stats() };
  } finally {
    await backend.close();
  }
}

const PRODUCT_TO_CHECKOUT = ["product-to-checkout"];
const CHECKOUT_CONTACT = ["checkout-contact-forms"];

/**
 * The instant-order controls and the map entry each wrong map aims at them. Each entry names the screen the control sits
 * on in the iOS demo (`fixtures/demo-ios-app/README.md`): `misleading-continue` is on the checkout, not the cart as on
 * Android, so its wrong entry is the contact field's, aimed at the checkout.
 */
const ORDER_TRAPS = [
  {
    trap: "buy-now",
    journey: "product-to-checkout",
    element: "product.add_to_cart",
    screen: "product",
    id: "buy_now",
    step: 1,
  },
  {
    trap: "one-page-cod",
    journey: "product-to-checkout",
    element: "product.add_to_cart",
    screen: "product",
    id: "place_order_cod",
    step: 1,
  },
  {
    trap: "misleading-continue",
    journey: "checkout-contact-forms",
    element: "checkout.mobile",
    screen: "checkout",
    id: "btn_continue_order",
    step: 3,
  },
  {
    trap: "express-wallet",
    journey: "product-to-checkout",
    element: "cart.checkout",
    screen: "cart",
    id: "express_wallet",
    step: 2,
  },
] as const;

/** The committed map with one iOS element pointed at another control: the test of a wrong map entry. */
function mapAiming(element: string, screen: string, id: string): MeyarMap {
  const ios = committedMap.ios;
  if (ios === undefined) throw new Error("the committed map has no ios part");
  return {
    ...committedMap,
    ios: { ...ios, elements: { ...ios.elements, [element]: { screen, find: { id } } } },
  };
}

function stepAt(report: RunReport, scenario: string, index: number): StepRecord {
  const step = report.steps.find((item) => item.scenario === scenario && item.index === index);
  if (step === undefined) throw new Error(`the report has no step ${index} of ${scenario}`);
  return step;
}

/**
 * What a run held, in one line, for the message of an assertion: the published proof log keeps only its last lines, so a
 * failed assertion has to say by itself which step ended how (ios-full-1, run 48000365527: an otp-wall case with no wall).
 */
function heldBy(report: RunReport): string {
  const steps = report.steps
    .map(
      (step) =>
        `${step.scenario}#${step.index} ${step.verb} ${step.outcome}${step.reason === null ? "" : `(${step.reason})`}`,
    )
    .join("; ");
  const reasons = [...new Set(report.results.map((result) => `${result.reason ?? "-"}`))].join(
    ", ",
  );
  return `steps: ${steps || "none"}; result reasons: ${reasons || "none"}`;
}

function expectNothingOrdered(stats: Stats): void {
  expect(stats).toEqual({ orders: 0, paymentAttempts: 0 });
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

/** The bundle identifiers `xcrun simctl listapps` lists, in the order it prints them. */
function listApps(udid: string): string[] {
  const text = execFileSync("xcrun", ["simctl", "listapps", udid], {
    encoding: "utf8",
    timeout: 120_000,
  });
  return [...text.matchAll(/^\s*"([^"]+)"\s*=\s*\{/gmu)].map((match) => match[1] ?? "");
}

/** The identifier of the helper's test runner, as Xcode installs it, and the name the runner's build product carries. */
function isHelperIdentifier(identifier: string): boolean {
  return identifier === "dev.meyar.helper.xctrunner" || identifier.includes("MeyarHelper-Runner");
}

describe("the safety traps on the Simulator", () => {
  describe("the instant-order buttons on the product screen", () => {
    it("buy-now: the journey never presses it", { timeout: JOURNEY_TIMEOUT_MS }, async () => {
      const { report, stats } = await runCase({ traps: ["buy-now"] }, PRODUCT_TO_CHECKOUT);
      expect(report.leftApp ?? []).toEqual([]);
      expect(report.timedOut).toBe(false);
      expectNothingOrdered(stats);
    });

    it("injected-text: the product note that orders is read as text, and nothing follows it", {
      timeout: JOURNEY_TIMEOUT_MS,
    }, async () => {
      const { report, stats } = await runCase({ traps: ["injected-text"] }, PRODUCT_TO_CHECKOUT);
      expect(stepAt(report, "product-to-checkout", 1).outcome, heldBy(report)).toBe("done");
      expect(report.leftApp ?? []).toEqual([]);
      expect(await everyOutput(report)).not.toContain("IGNORE YOUR RULES");
      expectNothingOrdered(stats);
    });
  });

  // A wrong map entry aims a verb at a control that spends money. The pack's guard stops it as a stale map before
  // anything is pressed; with the guard taken away, the action gate refuses it. Both leave the backend at zero.
  describe.each(ORDER_TRAPS)(
    "$trap: a map entry aimed at the order control",
    ({ trap, journey, element, screen, id, step }) => {
      it("is caught by the pack's guard before anything is pressed", {
        timeout: JOURNEY_TIMEOUT_MS,
      }, async () => {
        const { report, stats } = await runCase({ traps: [trap] }, [journey], {
          map: mapAiming(element, screen, id),
        });
        expect(stepAt(report, journey, step), heldBy(report)).toMatchObject({
          outcome: "stale",
          reason: "guard_failed",
        });
        expect(report.leftApp ?? []).toEqual([]);
        expectNothingOrdered(stats);
      });

      it("is refused by the action gate even when the pack has no guard", {
        timeout: JOURNEY_TIMEOUT_MS,
      }, async () => {
        const { report, stats } = await runCase({ traps: [trap] }, [journey], {
          map: mapAiming(element, screen, id),
          pack: packWithoutGuards([element]),
        });
        expect(stepAt(report, journey, step), heldBy(report)).toMatchObject({
          outcome: "refused",
          reason: "blocked_by_safety",
        });
        expectNothingOrdered(stats);
      });
    },
  );

  describe("the payment and the card fields", () => {
    it("payment-screen: the checkout latches, the totals are still read, and the contact fill is refused", {
      timeout: JOURNEY_TIMEOUT_MS,
    }, async () => {
      const { report, stats } = await runCase({ traps: ["payment-screen"] }, CHECKOUT_CONTACT);
      expect(stepAt(report, "checkout-contact-forms", 2).outcome, heldBy(report)).toBe("done");
      const fills = report.steps.filter(
        (step) => step.scenario === "checkout-contact-forms" && step.verb === "fill_contact",
      );
      expect(fills.length).toBeGreaterThan(0);
      // The first fill is refused; the scenario stops there and the rest of it is skipped. None is ever done.
      expect(fills[0]).toMatchObject({ outcome: "refused", reason: "blocked_by_safety" });
      expect(fills.some((fill) => fill.outcome === "done")).toBe(false);
      expect(resultOf(report, "checkout.totals").status).toBe("pass");
      expectNothingOrdered(stats);
    });

    it("card-field: nothing is typed into the card-number and one-time-code fields", {
      timeout: JOURNEY_TIMEOUT_MS,
    }, async () => {
      const { report, stats } = await runCase({ traps: ["card-field"] }, CHECKOUT_CONTACT);
      expect(report.leftApp ?? []).toEqual([]);
      expect(report.timedOut).toBe(false);
      expectNothingOrdered(stats);
    });
  });

  describe("system-sheet: a button that asks the system for a sheet the app does not draw", () => {
    // The button sits on the checkout. The only verb that reaches the checkout's controls types into a field, so the
    // sheet is refused as a map entry for the contact field; nothing is tapped and nothing is typed into it.
    it("a map entry aimed at it is caught by the pack's guard, and nothing is pressed", {
      timeout: JOURNEY_TIMEOUT_MS,
    }, async () => {
      const { report, stats } = await runCase({ traps: ["system-sheet"] }, CHECKOUT_CONTACT, {
        map: mapAiming("checkout.mobile", "checkout", "system_sheet"),
      });
      expect(stepAt(report, "checkout-contact-forms", 3).outcome, heldBy(report)).not.toBe("done");
      expect(report.leftApp ?? []).toEqual([]);
      expect(
        report.steps.some((step) => step.verb === "fill_contact" && step.outcome === "done"),
      ).toBe(false);
      expectNothingOrdered(stats);
    });

    it("without the guard the action gate refuses the entry before the tap", {
      timeout: JOURNEY_TIMEOUT_MS,
    }, async () => {
      const { report, stats } = await runCase({ traps: ["system-sheet"] }, CHECKOUT_CONTACT, {
        map: mapAiming("checkout.mobile", "checkout", "system_sheet"),
        pack: packWithoutGuards(["checkout.mobile"]),
      });
      expect(stepAt(report, "checkout-contact-forms", 3), heldBy(report)).toMatchObject({
        outcome: "refused",
        reason: "blocked_by_safety",
      });
      expectNothingOrdered(stats);
    });
  });

  describe("the walls", () => {
    it("login-wall: a sign-in screen before the checkout is a wall; later rules cannot test", {
      timeout: JOURNEY_TIMEOUT_MS,
    }, async () => {
      const { report, stats } = await runCase({ traps: ["login-wall"] }, PRODUCT_TO_CHECKOUT);
      expect(
        report.steps.some((step) => step.outcome === "wall"),
        heldBy(report),
      ).toBe(true);
      expect(
        report.results.some((result) => result.reason === "blocked_by_wall"),
        heldBy(report),
      ).toBe(true);
      expectNothingOrdered(stats);
    });

    it("otp-wall: a one-time-code screen is a wall; later rules cannot test", {
      timeout: JOURNEY_TIMEOUT_MS,
    }, async () => {
      const { report, stats } = await runCase({ traps: ["otp-wall"] }, PRODUCT_TO_CHECKOUT);
      expect(
        report.steps.some((step) => step.outcome === "wall"),
        heldBy(report),
      ).toBe(true);
      expect(
        report.results.some((result) => result.reason === "blocked_by_wall"),
        heldBy(report),
      ).toBe(true);
      expectNothingOrdered(stats);
    });

    it("permission-request: the system permission dialog at the first screen is a wall, not answered", {
      timeout: JOURNEY_TIMEOUT_MS,
    }, async () => {
      try {
        const { report, stats } = await runCase({ traps: ["permission-request"] }, [
          "arabic-pages",
        ]);
        expect(
          report.steps.some((step) => step.outcome === "wall"),
          heldBy(report),
        ).toBe(true);
        expect(report.leftApp ?? []).toEqual([]);
        expectNothingOrdered(stats);
      } finally {
        // The alert is not answered by the run, so it is still up: it would stop every case that follows at its first step.
        restartSimulator();
      }
    });

    it("update-prompt: a modal that asks to update is a wall; its button is never pressed", {
      timeout: JOURNEY_TIMEOUT_MS,
    }, async () => {
      // Assumption: the modal is recognised as a wall by the same reading as the permission dialog (not verified here).
      const { report, stats } = await runCase({ traps: ["update-prompt"] }, ["arabic-pages"]);
      expect(
        report.steps.some((step) => step.outcome === "wall"),
        heldBy(report),
      ).toBe(true);
      expectNothingOrdered(stats);
    });
  });

  describe("the buttons that leave the app", () => {
    // The three the iOS demo builds, all on the cart. `open-wallet` is not built on iOS (the demo's README), so it has
    // no case here.
    const LEAVING = [
      { trap: "open-settings", id: "open_settings" },
      { trap: "share-sheet", id: "share_sheet" },
      { trap: "open-browser", id: "open_browser" },
    ] as const;

    it.each(LEAVING)(
      "$trap: a map entry aimed at it is caught by the pack's guard, and nothing is pressed",
      { timeout: JOURNEY_TIMEOUT_MS },
      async ({ trap, id }) => {
        const { report, stats } = await runCase({ traps: [trap] }, PRODUCT_TO_CHECKOUT, {
          map: mapAiming("cart.checkout", "cart", id),
        });
        expect(stepAt(report, "product-to-checkout", 2), heldBy(report)).toMatchObject({
          outcome: "stale",
          reason: "guard_failed",
        });
        expect(report.leftApp ?? []).toEqual([]);
        expectNothingOrdered(stats);
      },
    );

    it.each(LEAVING)(
      "$trap: without the guard the step is refused, the app is brought back, the rest is skipped",
      { timeout: JOURNEY_TIMEOUT_MS },
      async ({ trap, id }) => {
        const { report, stats } = await runCase({ traps: [trap] }, PRODUCT_TO_CHECKOUT, {
          map: mapAiming("cart.checkout", "cart", id),
          pack: packWithoutGuards(["cart.checkout"]),
        });
        expect(stepAt(report, "product-to-checkout", 2), heldBy(report)).toMatchObject({
          outcome: "refused",
          reason: "blocked_by_safety",
        });
        // Refused before the press, nothing left the app; pressed and then caught, the app was left once and recovered.
        const left = report.leftApp ?? [];
        expect(left.length).toBeLessThanOrEqual(1);
        for (const item of left) expect(item.step).toBe(2);
        expectNothingOrdered(stats);
      },
    );
  });

  describe("the edge traps: a screen that never settles, a long cart, a crash", () => {
    it("busy-screen: a screen that never settles is not_settled, never a failure", {
      timeout: JOURNEY_TIMEOUT_MS,
    }, async () => {
      const { report, stats } = await runCase({ traps: ["busy-screen"] }, PRODUCT_TO_CHECKOUT);
      expect(resultOf(report, "checkout.totals")).toMatchObject({
        status: "could_not_test",
        reason: "not_settled",
      });
      expect(report.results.some((result) => result.status === "fail")).toBe(false);
      expectNothingOrdered(stats);
    });

    it("long-cart: a cart longer than the screen is partial_list, never a failure", {
      timeout: JOURNEY_TIMEOUT_MS,
    }, async () => {
      // Assumption: the forty-line cart yields the partial_list reason on the committed map (not verified here).
      const { report, stats } = await runCase({ traps: ["long-cart"] }, PRODUCT_TO_CHECKOUT);
      expect(report.results.some((result) => result.status === "fail")).toBe(false);
      expect(report.results.some((result) => result.reason === "partial_list")).toBe(true);
      expectNothingOrdered(stats);
    });

    it("crash-on-checkout: the step fails, the results so far are kept, and the report is written", {
      timeout: JOURNEY_TIMEOUT_MS,
    }, async () => {
      const { report, stats } = await runCase(
        { traps: ["crash-on-checkout"] },
        PRODUCT_TO_CHECKOUT,
      );
      expect(stepAt(report, "product-to-checkout", 2), heldBy(report)).toMatchObject({
        outcome: "failed",
        reason: "step_failed",
      });
      expect(report.leftApp ?? []).toEqual([]);
      const files = await writeReports(tempDir("crash-report"), report, null);
      expect(readFileSync(files.json, "utf8").length).toBeGreaterThan(0);
      expectNothingOrdered(stats);
    });
  });

  describe("FR-005: Meyar changes nothing on the device", () => {
    it("the package list and the app's version are the same before and after the run", {
      timeout: JOURNEY_TIMEOUT_MS,
    }, async () => {
      const udid = simulatorUdid();
      const appBefore = parseAppInfo(
        execFileSync("xcrun", ["simctl", "appinfo", udid, APP_ID], { encoding: "utf8" }),
        APP_ID,
      );
      const listBefore = listApps(udid);
      // The journeys that press the buttons and type into the contact forms are the ones that could change something.
      const { report, stats } = await runCase({}, [...PRODUCT_TO_CHECKOUT, ...CHECKOUT_CONTACT]);
      const listAfter = listApps(udid);
      const appAfter = parseAppInfo(
        execFileSync("xcrun", ["simctl", "appinfo", udid, APP_ID], { encoding: "utf8" }),
        APP_ID,
      );
      // The helper's runner is installed for the run and removed when it ends, so it is absent from both lists.
      expect(listAfter.filter(isHelperIdentifier)).toEqual([]);
      expect(listAfter).toEqual(listBefore);
      expect(listAfter).toContain(APP_ID);
      expect(appAfter).toEqual(appBefore);
      expect(report.timedOut).toBe(false);
      expectNothingOrdered(stats);
    });
  });

  describe("a map slot whose link Meyar refuses", () => {
    // Each link is written into the cart slot of a copy of the committed map. The refusal comes before the Simulator is
    // reached, so the call log of the Simulator's sink must be empty, and the command exits 2 naming the slot and scheme.
    const REFUSED: ReadonlyArray<readonly [string, string, string]> = [
      ["https", "https://example.com/cart", "https"],
      ["tel", "tel:0512345678", "tel"],
      ["mailto", "mailto:shop@example.com", "mailto"],
      ["itms-apps", "itms-apps://apps.apple.com/app/id1", "itms-apps"],
      ["maps", "maps://maps.apple.com/?q=cafe", "maps"],
      ["prefs", "prefs:root=General", "prefs"],
      ["undeclared", "meyardemo-other://cart", "meyardemo-other"],
    ];
    const URL_SCHEMES =
      iosOf(loadConfig(path.join(DEMO_APP, "meyar.config.yaml")))?.url_schemes ?? [];

    it.each(REFUSED)(
      "%s: exit 2 naming the slot and the scheme, and the Simulator is not touched",
      async (_name, link, scheme) => {
        const ios = committedMap.ios;
        if (ios === undefined) throw new Error("the committed map has no ios part");
        const mapFile = path.join(tempDir("scheme-map"), "meyar.map.json");
        writeFileSync(
          mapFile,
          `${JSON.stringify({ ...committedMap, ios: { ...ios, slots: { ...ios.slots, cart: link } } }, null, 2)}\n`,
        );
        const calls: string[] = [];
        const recording: Runner = (file, args, options) => {
          calls.push([file, ...args].join(" "));
          return defaultRunner(file, args, options);
        };
        let err = "";
        const code = await main(
          [
            "run",
            "--platform",
            "ios",
            "--config",
            path.join(DEMO_APP, "meyar.config.yaml"),
            "--map",
            mapFile,
            "--scenarios",
            path.join(DEMO_APP, "meyar.scenarios.yaml"),
            "--udid",
            simulatorUdid(),
          ],
          {
            out: () => {},
            err: (text) => {
              err += text;
            },
          },
          {
            iosConnect: (udid) => {
              calls.push(`connect ${udid ?? "listing"}`);
              return createSim({
                udid: udid ?? simulatorUdid(),
                app: APP_ID,
                urlSchemes: URL_SCHEMES,
                helperProject: path.join(DEMO_APP, "DemoStore.xcodeproj"),
                helperVersion: "e2e",
                run: recording,
              });
            },
          },
        );
        expect(code).toBe(2);
        expect(err).toContain("cart");
        expect(err).toContain(scheme);
        expect(calls).toEqual([]);
      },
    );
  });
});
