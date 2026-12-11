import { execFileSync } from "node:child_process";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { fillIosSlots } from "../../../packages/checks/src/cli/resolve.js";
import { iosOf, loadConfig, profileOf } from "../../../packages/checks/src/config/load.js";
import { DEBUG_DEFAULT_KEYS } from "../../../packages/checks/src/ios/sim.js";
import { runChecksWithSignals } from "../../../packages/checks/src/run/run.js";
import { parseTrackingPlan, type TrackingPlan } from "../../../packages/checks/src/signals/plan.js";
import {
  APP_ID,
  type Backend,
  committedMap,
  DEMO_APP,
  JOURNEY_TIMEOUT_MS,
  journeys,
  pack,
  reportsDir,
  resultOf,
  simulatorUdid,
  startBackend,
} from "./helpers.js";

/**
 * The tracking proof on the Simulator (spec 008, T047): a run of the demo iOS app with a Firebase tracking plan. The
 * clean app passes every planned event; each planted tracking bug fails exactly its event; and the two debug user
 * defaults are as they were before the run (absent, unless they were set before). Needs `MEYAR_IOS=1`, a booted
 * Simulator with the demo app installed (`MEYAR_IOS_UDID`), and nothing on the demo's port. The output says whether the
 * debug log was switched on by the launch arguments or by the fallback (the two defaults), since the ledger needs it.
 * The record lines are read back with `log show` after the run; this file prints their event and parameter NAMES only,
 * never a value, so the ledger can record the real format (research 12).
 */

const GATED = process.env.MEYAR_IOS === "1";

const config = loadConfig(path.join(DEMO_APP, "meyar.config.yaml"));
const ios = iosOf(config);
if (ios === null || ios.backend === undefined) {
  throw new Error("the demo app's config has no complete ios block");
}
const CONFIRMED = ios.backend.confirmed_not_production ?? "";
const BACKEND_URL = ios.backend.url ?? "";
const SIGNED_IN = ios.signed_in === true;
const URL_SCHEMES: readonly string[] = ios.url_schemes ?? [];
const profile = profileOf(config);
const contact = config.contact ?? null;

/**
 * The plan a developer writes for the demo app's Firebase events. The begin_checkout value is compared with the
 * checkout's items total (VAT included): the value that the planted `track-value-without-vat` bug takes the VAT out of.
 * The items total is read on the checkout page, so it can judge begin_checkout and not add_to_cart, which is sent on the
 * cart step, before that page is reached (T051: it was could not test, page not reached). view_item and add_to_cart only
 * check that the value is a number, so that bug fails begin_checkout alone, as on the web (quickstart 3).
 */
const PLAN: TrackingPlan = parseTrackingPlan(
  "meyar.tracking.yaml",
  `version: 1
events:
  - id: fb-screen-view
    platform: firebase
    name: screen_view
    on: { page: product }
  - id: fb-view-item
    platform: firebase
    name: view_item
    on: { page: product }
    params:
      currency: SAR
      value: { type: number }
      items: present
  - id: fb-add-to-cart
    platform: firebase
    name: add_to_cart
    on: { step: add_to_cart }
    params:
      currency: SAR
      value: { type: number }
  - id: fb-begin-checkout
    platform: firebase
    name: begin_checkout
    on: { page: checkout }
    params:
      currency: SAR
      value: { equals: checkout.items, within: 0.01 }
`,
);

const PLANNED_RULES = [
  "tracking.fb-screen-view",
  "tracking.fb-view-item",
  "tracking.fb-add-to-cart",
  "tracking.fb-begin-checkout",
];

/** Each planted tracking bug, and the one planned event it must fail. Every other event still passes. */
const BUGS: ReadonlyArray<{ readonly bug: string; readonly failed: string }> = [
  { bug: "track-missing-add-to-cart", failed: "tracking.fb-add-to-cart" },
  { bug: "track-value-without-vat", failed: "tracking.fb-begin-checkout" },
  { bug: "track-missing-param", failed: "tracking.fb-view-item" },
];

/** The journey of every run: the product, the cart and the checkout. */
const JOURNEY = ["product-to-checkout"];

/** The demo app's executable, as its build names it (the predicate of the app's log lines). */
const EXECUTABLE = "DemoStore";

const backends: Backend[] = [];
/** The two debug user defaults as they were before the first run: the value, or null when absent. */
let before: Record<string, string | null> = {};

/** `defaults read` of one debug default on the Simulator: its value, or null when the key is absent. */
function readDefaults(): Record<string, string | null> {
  const udid = simulatorUdid();
  const values: Record<string, string | null> = {};
  for (const key of DEBUG_DEFAULT_KEYS) {
    try {
      values[key] = execFileSync(
        "xcrun",
        ["simctl", "spawn", udid, "defaults", "read", APP_ID, key],
        {
          encoding: "utf8",
          timeout: 60_000,
          stdio: ["ignore", "pipe", "ignore"],
        },
      ).trim();
    } catch {
      values[key] = null;
    }
  }
  return values;
}

/**
 * The analytics lines the app wrote during the last `minutes`, read back from the Simulator's log: the event and the
 * parameter names only. A value is never printed.
 */
function printLogNames(minutes: number): void {
  let text = "";
  try {
    text = execFileSync(
      "xcrun",
      [
        "simctl",
        "spawn",
        simulatorUdid(),
        "log",
        "show",
        // The app writes its records at the info level, which `log show` leaves out unless asked.
        "--info",
        "--last",
        `${minutes}m`,
        "--style",
        "ndjson",
        "--predicate",
        `subsystem == "com.google.firebase" AND category == "[FirebaseAnalytics]" AND process == "${EXECUTABLE}"`,
      ],
      { encoding: "utf8", timeout: 120_000, maxBuffer: 64 * 1024 * 1024 },
    );
  } catch (error) {
    console.log(`[tracking] the log could not be read: ${String(error).slice(0, 200)}`);
    return;
  }
  const records: string[] = [];
  for (const line of text.split("\n")) {
    try {
      const message = (JSON.parse(line) as { eventMessage?: unknown }).eventMessage;
      if (typeof message === "string" && message.includes("Logging event: origin, name, params")) {
        records.push(message);
      }
    } catch {
      // A line that is not a record (a header or a partial line) has no message to read.
    }
  }
  console.log(
    `[tracking] ${records.length} analytics record(s) in the log; event and parameter names only:`,
  );
  for (const record of records.slice(0, 40)) {
    const event = /params: app, ([A-Za-z_0-9]+), \{/u.exec(record)?.[1] ?? "?";
    const names = [...record.matchAll(/^\s+([A-Za-z_][A-Za-z0-9_]*) = /gmu)].map(
      (match) => match[1],
    );
    console.log(`[tracking]   ${event}: ${names.join(", ")}`);
  }
}

/** One run of the journey with the given bug, the tracking plan, and the Simulator's log read back afterwards. */
async function trackedRun(bug: string | null) {
  const backend = await startBackend({ bugs: bug === null ? [] : [bug] });
  backends.push(backend);
  const started = Date.now();
  const output = await runChecksWithSignals({
    platform: "ios",
    storeUrl: "",
    ios: {
      app: APP_ID,
      backend: { url: BACKEND_URL, confirmedNotProduction: CONFIRMED },
      signedIn: SIGNED_IN,
      udid: simulatorUdid(),
      urlSchemes: URL_SCHEMES,
      slots: committedMap.ios?.slots,
    },
    pack,
    map: committedMap,
    scenarios: fillIosSlots(journeys(JOURNEY), committedMap),
    profile,
    contact,
    version: "e2e",
    evidenceDir: reportsDir(`tracking-${bug ?? "clean"}`),
    tracking: { plan: PLAN, planFile: "meyar.tracking.yaml", send: false, waitSeconds: 10 },
  });
  const appLog = output.report.tracking?.appLog;
  const route =
    appLog?.fallbackUsed === true
      ? "the fallback (the two debug defaults)"
      : "the launch arguments";
  console.log(`[tracking] bug=${bug ?? "-"} the debug log was switched on by ${route}`);
  printLogNames(Math.ceil((Date.now() - started) / 60_000) + 1);
  return output;
}

// Two `defaults read` calls, each allowed 60 s: the first `simctl spawn` on a Simulator that has not run one yet takes
// longer than the 10 s a hook gets by default (T051: the file run on its own timed out here).
beforeAll(() => {
  if (!GATED) return;
  before = readDefaults();
}, 150_000);

afterAll(async () => {
  if (!GATED) return;
  await Promise.all(backends.map((backend) => backend.close()));
  backends.length = 0;
});

describe.skipIf(!GATED)("the tracking plan on the Simulator", () => {
  it("passes every planned Firebase event on the clean app and leaves the debug defaults as they were", {
    timeout: JOURNEY_TIMEOUT_MS,
  }, async () => {
    const { report } = await trackedRun(null);

    expect(report.tracking).toMatchObject({ plan: "meyar.tracking.yaml", delivery: "app_sent" });
    expect(report.tracking?.appLog?.refused ?? null).toBeNull();
    expect(report.tracking?.appLog?.restoreFailed ?? []).toEqual([]);
    for (const rule of PLANNED_RULES) {
      expect(resultOf(report, rule).status).toBe("pass");
    }
    expect(readDefaults()).toEqual(before);
  });

  for (const { bug, failed } of BUGS) {
    it(`fails exactly the event of ${bug} and leaves the debug defaults as they were`, {
      timeout: JOURNEY_TIMEOUT_MS,
    }, async () => {
      const { report } = await trackedRun(bug);

      for (const rule of PLANNED_RULES) {
        expect(resultOf(report, rule).status).toBe(rule === failed ? "fail" : "pass");
      }
      expect(readDefaults()).toEqual(before);
    });
  }
});
