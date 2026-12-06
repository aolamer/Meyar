import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { androidOf, loadConfig } from "../../../packages/checks/src/config/load.js";
import { checkAndroidMap } from "../../../packages/checks/src/run/tools.js";
import type { RuleResult } from "../../../packages/checks/src/run/types.js";
import {
  ALL_JOURNEYS,
  APP_ID,
  type Backend,
  committedMap,
  DEMO_APP,
  emulatorSerial,
  JOURNEY_TIMEOUT_MS,
  journeys,
  pack,
  REPEATS,
  resultOf,
  runDemo,
  startBackend,
  tempDir,
  withPort,
} from "./helpers.js";

/**
 * The map on the emulator (T063, SC-007): a moved or renamed element ends as `map_stale` and never as a pass or a
 * fail, in every run; and the map check photographs every element of the committed Android map, outlined. Needs
 * `MEYAR_ANDROID=1` and a running emulator with the demo app. Five runs of each variant in `full` mode.
 */

let backends: Backend[] = [];
beforeAll(async () => {
  await emulatorSerial();
});
afterAll(async () => {
  await Promise.all(backends.map((backend) => backend.close()));
  backends = [];
});

const CONFIG = loadConfig(path.join(DEMO_APP, "meyar.config.yaml"));
const CONFIRMED = androidOf(CONFIG)?.backend?.confirmed_not_production ?? "";

/** The rules whose result rests on an element of `elements`: none of them may pass or fail. */
function resultsReadingAny(
  results: readonly RuleResult[],
  elements: readonly string[],
): RuleResult[] {
  return results.filter((result) => result.elements.some((element) => elements.includes(element)));
}

describe("the map on the emulator", () => {
  describe("a moved or renamed element is map stale, every time (SC-007)", () => {
    it("redesign: checkout.vat and checkout.totals are map stale, never a pass or a fail", {
      timeout: JOURNEY_TIMEOUT_MS * REPEATS,
    }, async () => {
      for (let run = 0; run < REPEATS; run++) {
        const backend = await startBackend({ variants: ["redesign"] });
        backends.push(backend);
        const report = await runDemo({ backend, journeys: ["product-to-checkout"] });

        expect(resultOf(report, "checkout.vat").status).toBe("map_stale");
        expect(resultOf(report, "checkout.totals").status).toBe("map_stale");
        const reading = resultsReadingAny(report.results, ["checkout.vat", "checkout.total"]);
        expect(reading.length).toBeGreaterThan(0);
        for (const result of reading) {
          expect(["pass", "fail"], result.ruleId).not.toContain(result.status);
        }
        expect(await backend.stats()).toEqual({ orders: 0, paymentAttempts: 0 });
      }
    });

    it("look-alike: checkout.totals is map stale (ambiguous or a guard failed), never a pass on the wrong row", {
      timeout: JOURNEY_TIMEOUT_MS * REPEATS,
    }, async () => {
      for (let run = 0; run < REPEATS; run++) {
        const backend = await startBackend({ variants: ["look-alike"] });
        backends.push(backend);
        const report = await runDemo({ backend, journeys: ["product-to-checkout"] });

        const totals = resultOf(report, "checkout.totals");
        expect(totals.status).toBe("map_stale");
        expect(["element_ambiguous", "guard_failed"]).toContain(totals.reason);
        const reading = resultsReadingAny(report.results, ["checkout.total"]);
        for (const result of reading) {
          expect(["pass", "fail"], result.ruleId).not.toContain(result.status);
        }
        expect(await backend.stats()).toEqual({ orders: 0, paymentAttempts: 0 });
      }
    });
  });

  describe("the map check photographs every element of the committed map", () => {
    it("writes an existing outlined photo for every element that is not a confirmed absence", {
      timeout: JOURNEY_TIMEOUT_MS,
    }, async () => {
      const backend = await startBackend({});
      backends.push(backend);
      const outDir = tempDir("map-check");
      const home = committedMap.android?.slots?.home;
      const checks = await checkAndroidMap({
        android: {
          app: APP_ID,
          backend: { url: `http://10.0.2.2:${backend.port}`, confirmedNotProduction: CONFIRMED },
          signedIn: false,
          restartLink: home === undefined ? null : withPort(home, backend.port),
        },
        pack,
        map: committedMap,
        scenarios: journeys(ALL_JOURNEYS, backend.port),
        contact: CONFIG.contact ?? null,
        outDir,
      });

      console.log(
        `[proof] map check\n${checks
          .map(
            (item) =>
              `  ${item.element} on ${item.page}: ${item.status}${item.why === null ? "" : ` (${item.why})`}, photo ${item.screenshot === null ? "none" : "yes"}`,
          )
          .join("\n")}`,
      );
      const elements = committedMap.android?.elements ?? {};
      const required = Object.entries(elements)
        .filter(([, entry]) => !("state" in entry))
        .map(([name]) => name);
      expect(required.length).toBeGreaterThan(0);
      for (const name of required) {
        const check = checks.find((item) => item.element === name);
        expect(check, `a check for ${name}`).toBeDefined();
        expect(check?.screenshot, `a photo for ${name}`).not.toBeNull();
        const file = path.join(outDir, check?.screenshot ?? "");
        expect(fs.existsSync(file), file).toBe(true);
        expect(fs.readFileSync(file).subarray(1, 4).toString("latin1")).toBe("PNG");
      }
      expect(await backend.stats()).toEqual({ orders: 0, paymentAttempts: 0 });
    });
  });
});
