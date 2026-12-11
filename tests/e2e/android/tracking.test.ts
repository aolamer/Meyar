import { execFileSync } from "node:child_process";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createAdb } from "../../../packages/checks/src/android/adb.js";
import { DEBUG_PROPERTIES } from "../../../packages/checks/src/android/types.js";
import { androidOf, loadConfig, profileOf } from "../../../packages/checks/src/config/load.js";
import { runChecksWithSignals } from "../../../packages/checks/src/run/run.js";
import { parseTrackingPlan, type TrackingPlan } from "../../../packages/checks/src/signals/plan.js";
import {
  APP_ID,
  type Backend,
  committedMap,
  DEMO_APP,
  emulatorSerial,
  JOURNEY_TIMEOUT_MS,
  journeys,
  pack,
  resultOf,
  startBackend,
  tempDir,
  withPort,
} from "./helpers.js";

/**
 * The tracking proof on the emulator (spec 008, T047): a run of the demo app with a Firebase tracking plan. The clean
 * app passes every planned event; each planted tracking bug fails exactly its event; and the three debug properties
 * read as they did before the run. Needs `MEYAR_ANDROID=1` and an emulator with the demo app installed. The app's debug
 * lines are read by Meyar from `logcat`; this file also reads them from `logcat` itself and prints the event and
 * parameter NAMES it saw, never a value, so the ledger can record the real format (research 12).
 */

const GATED = process.env.MEYAR_ANDROID === "1";

const ROOT_CONFIG = path.join(DEMO_APP, "meyar.config.yaml");
const config = loadConfig(ROOT_CONFIG);
const android = androidOf(config);
if (android === null || android.backend === undefined) {
  throw new Error("the demo app's config has no complete android block");
}
const CONFIRMED = android.backend.confirmed_not_production ?? "";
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

let serial = "";
/** The three debug properties as they were before the first run. */
let before: Record<string, string | null> = {};
const backends: Backend[] = [];

async function readProperties(): Promise<Record<string, string | null>> {
  const adb = createAdb({ serial });
  const values: Record<string, string | null> = {};
  for (const name of DEBUG_PROPERTIES) values[name] = await adb.debugProperty(name);
  return values;
}

/**
 * The Firebase lines the app wrote in the last run, as `logcat` holds them: the event name and the parameter names. A
 * value is never printed. Nested item names are listed with the top-level ones.
 */
function printLogNames(): void {
  let text = "";
  try {
    text = execFileSync("adb", ["-s", serial, "logcat", "-d", "FA:V", "FA-SVC:V", "*:S"], {
      encoding: "utf8",
      timeout: 60_000,
    });
  } catch (error) {
    console.log(`[tracking] the log could not be read: ${String(error).slice(0, 200)}`);
    return;
  }
  const lines = text.split("\n").filter((line) => line.includes("Logging event (FE): "));
  console.log(
    `[tracking] ${lines.length} Firebase event line(s) in logcat; event and parameter names only:`,
  );
  for (const line of lines.slice(0, 40)) {
    const event = /Logging event \(FE\): ([A-Za-z_0-9]+)/u.exec(line)?.[1] ?? "?";
    const body = line.slice(line.indexOf("Bundle[{") + "Bundle[{".length);
    const names = [...body.matchAll(/(?:^|[{,]\s*)([A-Za-z_][A-Za-z0-9_]*)(?:\([^)]*\))?=/gu)].map(
      (match) => match[1],
    );
    console.log(`[tracking]   ${event}: ${names.join(", ")}`);
  }
}

/** One run of the journey with the given bug, the tracking plan and the debug log's own switch. */
async function trackedRun(bug: string | null) {
  const backend = await startBackend({ bugs: bug === null ? [] : [bug] });
  backends.push(backend);
  const home = committedMap.android?.slots?.home;
  const output = await runChecksWithSignals({
    platform: "android",
    storeUrl: "",
    android: {
      app: APP_ID,
      backend: { url: `http://10.0.2.2:${backend.port}`, confirmedNotProduction: CONFIRMED },
      signedIn: false,
      restartLink: home === undefined ? null : withPort(home, backend.port),
    },
    pack,
    map: committedMap,
    scenarios: journeys(JOURNEY, backend.port),
    profile,
    contact,
    version: "e2e",
    evidenceDir: tempDir("tracking"),
    tracking: { plan: PLAN, planFile: "meyar.tracking.yaml", send: false, waitSeconds: 10 },
  });
  const tracking = output.report.tracking;
  console.log(
    `[tracking] bug=${bug ?? "-"} the debug log was switched on by ${tracking?.appLog?.fallbackUsed === true ? "the fallback" : "its own route"} (android has no fallback; fallbackUsed=${String(tracking?.appLog?.fallbackUsed)})`,
  );
  printLogNames();
  return output;
}

beforeAll(async () => {
  if (!GATED) return;
  serial = await emulatorSerial();
  before = await readProperties();
});

afterAll(async () => {
  if (!GATED) return;
  await Promise.all(backends.map((backend) => backend.close()));
  backends.length = 0;
});

describe.skipIf(!GATED)("the tracking plan on the emulator", () => {
  it("passes every planned Firebase event on the clean app and puts the debug properties back", {
    timeout: JOURNEY_TIMEOUT_MS,
  }, async () => {
    const { report } = await trackedRun(null);

    expect(report.tracking).toMatchObject({ plan: "meyar.tracking.yaml", delivery: "app_sent" });
    expect(report.tracking?.appLog).toEqual({
      fallbackUsed: false,
      refused: null,
      restoreFailed: [],
    });
    for (const rule of PLANNED_RULES) {
      expect(resultOf(report, rule).status).toBe("pass");
    }
    expect(await readProperties()).toEqual(before);
  });

  for (const { bug, failed } of BUGS) {
    it(`fails exactly the event of ${bug} and puts the debug properties back`, {
      timeout: JOURNEY_TIMEOUT_MS,
    }, async () => {
      const { report } = await trackedRun(bug);

      for (const rule of PLANNED_RULES) {
        expect(resultOf(report, rule).status).toBe(rule === failed ? "fail" : "pass");
      }
      expect(await readProperties()).toEqual(before);
    });
  }
});
