import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { RunReport } from "../../../packages/checks/src/run/types.js";
import {
  ALL_JOURNEYS,
  type Backend,
  JOURNEY_TIMEOUT_MS,
  REPEATS,
  resultOf,
  runDemo,
  simulatorUdid,
  startBackend,
} from "./helpers.js";

/**
 * The eleven iOS rules on the Simulator (SC-001), from `contracts/demo-app.md` section 4: the same eleven switches
 * and rules as the Android proof. The clean app passes all eleven; each planted bug fails its own rule and leaves the
 * others passing; the four rules with no iOS reading are `not_applicable` with `not_on_platform`. A bug runs only the
 * journey that reaches its rule; the clean app runs all four. Each case runs `REPEATS` times (five in `full` mode, once in
 * `quick`), each on a fresh backend. Needs `MEYAR_IOS=1`, `MEYAR_IOS_UDID` (a booted Simulator with the demo app
 * installed) and nothing on port 4100.
 */

/** The eleven rules whose `platforms:` names ios (`packs/sa-commerce/rules`). */
const IOS_RULES = [
  "checkout.vat-shown",
  "checkout.vat",
  "checkout.prices-include-vat",
  "checkout.totals",
  "payments.mada",
  "checkout.phone",
  "checkout.building-number",
  "checkout.postal-code",
  "checkout.additional-number",
  "catalogue.sort",
  "arabic.direction",
] as const;

/** The rules each journey reaches: a bug is run through its own journey only, which keeps the proof within its time. */
const RULES_OF = {
  "product-to-checkout": [
    "checkout.vat-shown",
    "checkout.vat",
    "checkout.prices-include-vat",
    "checkout.totals",
    "payments.mada",
  ],
  "checkout-contact-forms": [
    "checkout.phone",
    "checkout.building-number",
    "checkout.postal-code",
    "checkout.additional-number",
  ],
  "sort-by-price": ["catalogue.sort"],
  "arabic-pages": ["arabic.direction"],
} as const satisfies Record<string, readonly (typeof IOS_RULES)[number][]>;

type JourneyId = keyof typeof RULES_OF;

/** The four rules that stay web only: not applicable on iOS. */
const WEB_ONLY_RULES = [
  "arabic.clipped",
  "arabic.overflow",
  "trust.returns",
  "search.spelling",
] as const;

interface Case {
  /** The switch on the backend. */
  readonly bug: string;
  /** The one journey that reaches the rules of this bug. */
  readonly journey: JourneyId;
  /** The rules that must end `fail` in this run. */
  readonly fails: readonly string[];
  /**
   * The rules that must end `map_stale`: a mapped element the bug removed from the screen. A rule fails for absence only
   * when the developer confirmed the element absent (FR-011, `contracts/map-ios.md`); the committed map has no such
   * entry, so a missing element is a stale map, never a pass and never a fail.
   */
  readonly stale?: readonly string[];
}

const BUG_CASES: readonly Case[] = [
  { bug: "wrong-vat", journey: "product-to-checkout", fails: ["checkout.vat"] },
  // Both rules read the VAT line this bug removes.
  {
    bug: "no-vat-line",
    journey: "product-to-checkout",
    fails: [],
    stale: ["checkout.vat-shown", "checkout.vat"],
  },
  // The total moves away from its lines (95.45 for 58.00 + 25.00), so the totals rule fails with it, as on the web.
  {
    bug: "vat-on-top",
    journey: "product-to-checkout",
    fails: ["checkout.prices-include-vat", "checkout.totals"],
  },
  { bug: "wrong-totals", journey: "product-to-checkout", fails: ["checkout.totals"] },
  { bug: "no-mada", journey: "product-to-checkout", fails: [], stale: ["payments.mada"] },
  { bug: "rejects-966", journey: "checkout-contact-forms", fails: ["checkout.phone"] },
  {
    bug: "rejects-address",
    journey: "checkout-contact-forms",
    fails: ["checkout.building-number", "checkout.postal-code", "checkout.additional-number"],
  },
  { bug: "broken-sort", journey: "sort-by-price", fails: ["catalogue.sort"] },
  { bug: "ltr-layout", journey: "arabic-pages", fails: ["arabic.direction"] },
];

let backends: Backend[] = [];
beforeAll(() => {
  // Fails early, with the variable's name, when the job did not say which Simulator to use.
  simulatorUdid();
});
afterAll(async () => {
  await Promise.all(backends.map((backend) => backend.close()));
  backends = [];
});

/** One run of the given journeys on a fresh backend with the switch on. */
async function runOf(
  bug: string,
  journeys: readonly string[],
): Promise<{ readonly backend: Backend; readonly report: RunReport }> {
  const backend = await startBackend({ bugs: bug === "clean" ? [] : [bug] });
  backends.push(backend);
  const report = await runDemo({ backend, journeys });
  return { backend, report };
}

describe("the eleven iOS rules on the Simulator", () => {
  it("the clean app passes all eleven, and the four web-only rules are not applicable on iOS", {
    timeout: JOURNEY_TIMEOUT_MS * REPEATS,
  }, async () => {
    for (let run = 0; run < REPEATS; run++) {
      const { backend, report } = await runOf("clean", ALL_JOURNEYS);
      expect(report.platform).toBe("ios");
      for (const rule of IOS_RULES) {
        expect(resultOf(report, rule).status, rule).toBe("pass");
      }
      for (const rule of WEB_ONLY_RULES) {
        const result = resultOf(report, rule);
        expect(result.status, rule).toBe("not_applicable");
        expect(result.reason, rule).toBe("not_on_platform");
      }
      expect(await backend.stats()).toEqual({ orders: 0, paymentAttempts: 0 });
    }
  });

  it.each(BUG_CASES)(
    "$bug: fails $fails, stale $stale, and the other rules of its journey still pass",
    { timeout: JOURNEY_TIMEOUT_MS * REPEATS },
    async ({ bug, journey, fails, stale = [] }) => {
      const passes = RULES_OF[journey].filter(
        (rule) => !fails.includes(rule) && !stale.includes(rule),
      );
      for (let run = 0; run < REPEATS; run++) {
        const { backend, report } = await runOf(bug, [journey]);
        for (const rule of fails) {
          expect(resultOf(report, rule).status, rule).toBe("fail");
        }
        for (const rule of stale) {
          expect(resultOf(report, rule).status, rule).toBe("map_stale");
        }
        for (const rule of passes) {
          expect(resultOf(report, rule).status, rule).toBe("pass");
        }
        expect(await backend.stats()).toEqual({ orders: 0, paymentAttempts: 0 });
      }
    },
  );
});
