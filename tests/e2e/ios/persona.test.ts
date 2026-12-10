import { execFileSync } from "node:child_process";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { WebPersona } from "../../../packages/checks/src/browser/persona.js";
import { parseAppearance, parseContentSize } from "../../../packages/checks/src/ios/device.js";
import { RunError } from "../../../packages/checks/src/scan/errors.js";
import {
  type Backend,
  JOURNEY_TIMEOUT_MS,
  REPEATS,
  runDemo,
  simulatorUdid,
  startBackend,
} from "./helpers.js";

/**
 * A persona on the Simulator is read and compared, never set (FR-045, FR-046). A Simulator that matches
 * the persona lets the run proceed. A Simulator that differs in one condition (appearance, text size, language or
 * device) stops the run with the refusal before any press: the run throws, names the condition, no screen of the demo
 * store is asked for, and the backend sees no order. Needs `MEYAR_IOS=1`, `MEYAR_IOS_UDID` (a booted Simulator with the
 * demo app installed) and nothing on port 4100, as every file here.
 *
 * The test's own setup may change the Simulator's appearance and text size with `xcrun simctl ui`, because that is the
 * test preparing a case; Meyar never does. Both are read first and put back in `afterAll`. A language and a device
 * cannot be changed on a booted Simulator, so those two cases ask for another language or another screen instead.
 *
 * The matching persona is the one the CI job's Simulator is: an iPhone 17 (402 x 874 points at scale 3, the `phone`
 * preset), language `en`, the default text size (`large`, the `normal` persona size), light appearance.
 */

const MATCHING: WebPersona = {
  id: "ios-matching",
  screen: { width: 402, height: 874, scale: 3 },
  language: "en",
  textSize: "normal",
  defaultFontPx: 16,
  darkMode: false,
  screenName: "phone",
};

/** The Simulator setting each case changes, one at a time, with the persona that the change makes a mismatch. */
const CASES: readonly {
  readonly name: string;
  readonly persona: WebPersona;
  readonly condition: string;
  readonly setup?: "appearance" | "content_size";
}[] = [
  {
    name: "appearance",
    persona: { ...MATCHING, id: "ios-appearance", darkMode: false },
    condition: "dark_mode",
    setup: "appearance",
  },
  {
    name: "text size",
    persona: { ...MATCHING, id: "ios-text-size", textSize: "normal" },
    condition: "text_size",
    setup: "content_size",
  },
  {
    name: "language",
    persona: { ...MATCHING, id: "ios-language", language: "ar" },
    condition: "language",
  },
  {
    name: "device",
    persona: {
      ...MATCHING,
      id: "ios-device",
      screen: { width: 375, height: 667, scale: 2 },
      screenName: "phone-small",
    },
    condition: "viewport",
  },
];

const udid = simulatorUdid();

/** `xcrun simctl ui <udid> <what>`: the Simulator's own answer, read with its parser, or `unknown`. */
function readUi(what: "appearance" | "content_size"): string {
  const text = execFileSync("xcrun", ["simctl", "ui", udid, what], { encoding: "utf8" });
  return what === "appearance" ? parseAppearance(text) : parseContentSize(text);
}

/** Sets one setting of the Simulator, as the test's setup. */
function setUi(what: "appearance" | "content_size", value: string): void {
  execFileSync("xcrun", ["simctl", "ui", udid, what, value], { stdio: "ignore" });
}

let original: { appearance: string; contentSize: string } = { appearance: "", contentSize: "" };
let backends: Backend[] = [];

beforeAll(() => {
  original = { appearance: readUi("appearance"), contentSize: readUi("content_size") };
  // The matching case starts from the persona's own settings: light appearance and the default text size.
  setUi("appearance", "light");
  setUi("content_size", "large");
});
afterAll(async () => {
  await Promise.all(backends.map((backend) => backend.close()));
  backends = [];
  // Put back what the Simulator showed before the test, if it could be read.
  if (original.appearance === "light" || original.appearance === "dark") {
    setUi("appearance", original.appearance);
  }
  if (original.contentSize !== "unknown" && original.contentSize !== "") {
    setUi("content_size", original.contentSize);
  }
});

async function backendOf(): Promise<Backend> {
  const backend = await startBackend({});
  backends.push(backend);
  return backend;
}

describe("a persona the Simulator matches", () => {
  it("lets the run proceed and reports the persona as verified, with nothing applied", {
    timeout: JOURNEY_TIMEOUT_MS * REPEATS,
  }, async () => {
    for (let run = 0; run < REPEATS; run++) {
      const backend = await backendOf();
      const report = await runDemo({
        backend,
        journeys: ["product-to-checkout"],
        persona: MATCHING,
      });
      expect(report.timedOut).toBe(false);
      expect(report.persona?.id).toBe(MATCHING.id);
      expect(report.persona?.applied).toEqual([]);
      expect(report.persona?.verified).toEqual(["viewport", "language", "dark_mode", "text_size"]);
      expect(await backend.stats()).toEqual({ orders: 0, paymentAttempts: 0 });
    }
  });
});

describe("a persona the Simulator does not match, in one condition", () => {
  it.each(CASES)(
    "$name: is refused before any press, naming the condition, and orders nothing",
    { timeout: JOURNEY_TIMEOUT_MS * REPEATS },
    async ({ name, persona, condition, setup }) => {
      for (let run = 0; run < REPEATS; run++) {
        // The one setting this case differs in is set by the test, only for this case, and is put back at the end.
        if (setup === "appearance") setUi("appearance", "dark");
        if (setup === "content_size") setUi("content_size", "extra-large");
        const backend = await backendOf();
        let error: unknown;
        try {
          await runDemo({ backend, journeys: ["product-to-checkout"], persona });
        } catch (caught) {
          error = caught;
        } finally {
          if (setup === "appearance") setUi("appearance", "light");
          if (setup === "content_size") setUi("content_size", "large");
        }

        expect(error, `${name}: the run is refused`).toBeInstanceOf(RunError);
        // The run could not start, so the CLI exits 2 for it (`cli/main.ts`).
        expect((error as RunError).code).toBe("prerequisite_missing");
        const message = (error as RunError).message;
        expect(message).toContain(`The persona ${persona.id} does not match the Simulator`);
        expect(message).toContain(condition);
        expect(message).toContain("Meyar never changes the Simulator");
        expect(message).toContain("Nothing was pressed.");

        // Nothing was pressed: the backend saw no order and no payment, and no screen was asked for.
        expect(await backend.stats()).toEqual({ orders: 0, paymentAttempts: 0 });
      }
    },
  );
});
