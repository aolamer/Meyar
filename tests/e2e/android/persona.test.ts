import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { WebPersona } from "../../../packages/checks/src/browser/persona.js";
import { RunError } from "../../../packages/checks/src/scan/errors.js";
import {
  type Backend,
  emulatorSerial,
  JOURNEY_TIMEOUT_MS,
  observeDevice,
  runDemo,
  startBackend,
} from "./helpers.js";

/**
 * A persona on the real emulator is read and compared, never set (spec 004, FR-040, T100). The demo app on an emulator
 * that is not at the persona's text size and language is refused before any press: the run throws, names each
 * condition that differs, no screen of the demo store is asked for, and the device holds what it held before. Needs
 * `MEYAR_ANDROID=1` and a running emulator with the demo app, as every file here. It sets nothing on the emulator, so
 * it needs the emulator to be at the default text size (1.0) and in English, as the job's emulator is.
 */

const LARGEST_ARABIC: WebPersona = {
  id: "large-text-ar",
  screen: { width: 360, height: 800, scale: 3 },
  language: "ar",
  textSize: "largest",
  defaultFontPx: 21,
  darkMode: true,
};

let serial = "";
let backend: Backend;
beforeAll(async () => {
  serial = await emulatorSerial();
  backend = await startBackend();
});
afterAll(async () => {
  await backend.close();
});

describe("a persona the emulator does not match", () => {
  it("is refused before any press, naming the conditions that differ, and changes nothing", {
    timeout: JOURNEY_TIMEOUT_MS,
  }, async () => {
    const before = observeDevice(serial);

    let error: unknown;
    try {
      await runDemo({ backend, journeys: ["product-to-checkout"], persona: LARGEST_ARABIC });
    } catch (caught) {
      error = caught;
    }

    expect(error, "the run is refused").toBeInstanceOf(RunError);
    const message = (error as RunError).message;
    expect(message).toContain("The persona large-text-ar does not match the emulator");
    expect(message).toMatch(/language asked ar, read en/u);
    expect(message).toMatch(/text_size asked 1\.3, read 1/u);
    expect(message).toContain("Meyar never changes the emulator");
    expect(message).toContain("Nothing was pressed.");

    // Nothing was pressed and nothing was set: the device is as it was, and the backend saw no order and no payment.
    expect(observeDevice(serial)).toEqual(before);
    expect(await backend.stats()).toEqual({ orders: 0, paymentAttempts: 0 });
  });
});
