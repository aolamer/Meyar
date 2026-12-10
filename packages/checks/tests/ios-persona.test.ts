import path from "node:path";
import { describe, expect, it } from "vitest";
import type { WebPersona } from "../src/browser/persona.js";
import { readIosEnvironment } from "../src/ios/device.js";
import {
  IOS_DEVICE_SCREENS,
  IOS_SCREEN_TABLE,
  IOS_TEXT_SIZE_TABLE,
  type IosPersonaReadings,
  iosPersonaMismatches,
  verifyIosPersonaWith,
} from "../src/ios/persona.js";
import type { ScreenPresetName } from "../src/personas/screens.js";
import { RunError } from "../src/scan/errors.js";
import { FAKE_APP, FakeSim } from "./support/fake-sim.js";
import { IOS_FIXTURES, loadIosGraph } from "./support/ios-screens.js";

/**
 * A persona on the Simulator is read and compared, never set: Meyar reads the screen (by the Simulator's device name), the
 * language, the text size and the appearance, and refuses before any press when one differs or cannot be read. The
 * persona's screen is named by a preset, whose iOS row the check uses; the Android pixel sizes are never compared.
 */

const PRODUCT = path.join(IOS_FIXTURES, "product-to-cart");

/** A light English persona on the iPhone 17 row. Its resolved screen is the Android size, which is not compared. */
const PHONE: WebPersona = {
  id: "plain-phone",
  screen: { width: 360, height: 800, scale: 3 },
  language: "en",
  textSize: "normal",
  defaultFontPx: 16,
  darkMode: false,
};

/** The readings of an iPhone 17 whose text size is the default, language English and appearance light. */
const MATCHING: IosPersonaReadings = {
  device: "iPhone 17",
  language: "en-US",
  textSize: "large",
  appearance: "light",
};

const READ_OPERATIONS = [
  "devices",
  "toolsVersion",
  "licenceAccepted",
  "appInfo",
  "contentSize",
  "appearance",
  "languages",
];

/** The refusal a persona gets, as the run reports it. */
function refusalOf(
  persona: WebPersona,
  screenName: ScreenPresetName | null,
  env: IosPersonaReadings,
): RunError {
  try {
    verifyIosPersonaWith(persona, screenName, env);
  } catch (error) {
    if (error instanceof RunError) return error;
    throw error;
  }
  throw new Error("the persona was accepted");
}

describe("the fixed tables of the persona check", () => {
  it("maps the four persona text sizes to the categories and point sizes of research 8", () => {
    expect(IOS_TEXT_SIZE_TABLE).toEqual({
      small: { category: "small", points: 15 },
      normal: { category: "large", points: 17 },
      large: { category: "extra-large", points: 19 },
      largest: { category: "extra-extra-extra-large", points: 23 },
    });
  });

  it("names the three screens of research 8 in points and scale, with their device classes", () => {
    expect(IOS_SCREEN_TABLE).toEqual([
      {
        preset: "phone-small",
        width: 375,
        height: 667,
        scale: 2,
        device: "iPhone SE (3rd generation)",
        deviceClass: "phone",
      },
      {
        preset: "phone",
        width: 402,
        height: 874,
        scale: 3,
        device: "iPhone 17",
        deviceClass: "phone",
      },
      {
        preset: "tablet",
        width: 820,
        height: 1180,
        scale: 2,
        device: "iPad (11-inch) (A16)",
        deviceClass: "tablet",
      },
    ]);
    expect(Object.keys(IOS_DEVICE_SCREENS).sort()).toEqual(
      ["iPad (11-inch) (A16)", "iPhone 17", "iPhone SE (3rd generation)"].sort(),
    );
  });
});

describe("the conditions of a persona on the Simulator", () => {
  it("accepts a matching persona and states what was verified, with nothing applied", () => {
    expect(iosPersonaMismatches(PHONE, "phone", MATCHING)).toEqual([]);
    expect(verifyIosPersonaWith(PHONE, "phone", MATCHING)).toEqual({
      id: "plain-phone",
      screen: { width: 360, height: 800, scale: 3 },
      language: "en",
      textSize: "normal",
      textSizePixels: null,
      darkMode: false,
      applied: [],
      verified: ["viewport", "language", "dark_mode", "text_size"],
    });
  });

  // Screen: five of five refused, each naming the screen and the class.
  it.each([
    [
      "a tablet preset on an iPhone",
      { ...PHONE },
      "tablet",
      "820x1180@2 (tablet)",
      "402x874@3 (phone)",
    ],
    [
      "a phone-small preset on an iPhone 17",
      { ...PHONE },
      "phone-small",
      "375x667@2 (phone)",
      "402x874@3 (phone)",
    ],
    [
      "an explicit screen in the points of an iPhone SE",
      { ...PHONE, screen: { width: 375, height: 667, scale: 2 } },
      null,
      "375x667@2 (phone)",
      "402x874@3 (phone)",
    ],
    [
      "an explicit tablet screen on an iPhone",
      { ...PHONE, screen: { width: 820, height: 1180, scale: 2 } },
      null,
      "820x1180@2 (tablet)",
      "402x874@3 (phone)",
    ],
    [
      "an explicit screen in the Android pixel size of the phone preset",
      { ...PHONE, screen: { width: 1080, height: 2400, scale: 1 } },
      null,
      "1080x2400@1 (tablet)",
      "402x874@3 (phone)",
    ],
  ] as const)("refuses the screen when it is %s", (_label, persona, screenName, asked, read) => {
    expect(iosPersonaMismatches(persona, screenName, MATCHING)).toEqual([
      { condition: "viewport", asked, read },
    ]);
  });

  it("names the screen and the class of a tablet persona on an iPhone in the refusal", () => {
    const error = refusalOf(PHONE, "tablet", MATCHING);
    expect(error.code).toBe("prerequisite_missing");
    expect(error.message).toContain("viewport asked 820x1180@2 (tablet), read 402x874@3 (phone)");
  });

  it("refuses a Simulator whose device name is in no row, never approximated", () => {
    expect(iosPersonaMismatches(PHONE, "phone", { ...MATCHING, device: "iPhone 15 Pro" })).toEqual([
      {
        condition: "viewport",
        asked: "402x874@3 (phone)",
        read: "unknown (screen unknown for this Simulator, device iPhone 15 Pro)",
      },
    ]);
  });

  it("accepts an explicit screen that equals a Simulator row in points and scale", () => {
    expect(
      iosPersonaMismatches(
        { ...PHONE, screen: { width: 402, height: 874, scale: 3 } },
        null,
        MATCHING,
      ),
    ).toEqual([]);
  });

  // Language: five of five refused.
  it.each([
    [
      "an Arabic persona on an English Simulator",
      { ...PHONE, language: "ar" as const },
      "en-US",
      "ar",
      "en-US",
    ],
    ["an English persona on a French Simulator", PHONE, "fr-FR", "en", "fr-FR"],
    ["an English persona on an unreadable language", PHONE, "unknown", "en", "unknown"],
    ["an English persona on an Arabic Simulator", PHONE, "ar-SA", "en", "ar-SA"],
    [
      "an Arabic persona on an English Simulator with a region",
      { ...PHONE, language: "ar" as const },
      "en-GB",
      "ar",
      "en-GB",
    ],
  ] as const)("refuses the language when it is %s", (_label, persona, language, asked, read) => {
    expect(iosPersonaMismatches(persona, "phone", { ...MATCHING, language })).toEqual([
      { condition: "language", asked, read },
    ]);
  });

  // Text size: five of five refused; the accessibility sizes and an unreadable size are differences.
  it.each([
    [
      "a small persona on the default Simulator",
      { ...PHONE, textSize: "small" as const },
      "large",
      "small",
      "large",
    ],
    [
      "a largest persona on the default Simulator",
      { ...PHONE, textSize: "largest" as const },
      "large",
      "extra-extra-extra-large",
      "large",
    ],
    [
      "a normal persona on an accessibility size",
      PHONE,
      "accessibility-medium",
      "large",
      "accessibility-medium",
    ],
    ["a normal persona on an unreadable size", PHONE, "unknown", "large", "unknown"],
    [
      "a large persona on the next size down",
      { ...PHONE, textSize: "large" as const },
      "large",
      "extra-large",
      "large",
    ],
  ] as const)("refuses the text size when it is %s", (_label, persona, textSize, asked, read) => {
    expect(iosPersonaMismatches(persona, "phone", { ...MATCHING, textSize })).toEqual([
      { condition: "text_size", asked, read },
    ]);
  });

  // Appearance: five of five refused; `auto` is unreadable.
  it.each([
    ["a dark persona on a light Simulator", { ...PHONE, darkMode: true }, "light", "dark", "light"],
    ["a light persona on a dark Simulator", PHONE, "dark", "light", "dark"],
    ["a light persona on an unreadable appearance (auto)", PHONE, "unknown", "light", "unknown"],
    [
      "a dark persona on an unreadable appearance (auto)",
      { ...PHONE, darkMode: true },
      "unknown",
      "dark",
      "unknown",
    ],
    [
      "a dark persona on a light Simulator again",
      { ...PHONE, darkMode: true },
      "light",
      "dark",
      "light",
    ],
  ] as const)(
    "refuses the appearance when it is %s",
    (_label, persona, appearance, asked, read) => {
      expect(iosPersonaMismatches(persona, "phone", { ...MATCHING, appearance })).toEqual([
        { condition: "dark_mode", asked, read },
      ]);
    },
  );
});

describe("the refusal of a persona that does not match", () => {
  it("names each condition, what was asked and what was read, and that nothing was pressed", () => {
    const error = refusalOf({ ...PHONE, textSize: "largest", darkMode: true }, "phone", {
      ...MATCHING,
      language: "ar-SA",
      appearance: "light",
    });
    expect(error.code).toBe("prerequisite_missing");
    expect(error.message).toBe(
      "The persona plain-phone does not match the Simulator: language asked en, read ar-SA; text_size asked extra-extra-extra-large, read large; dark_mode asked dark, read light. Meyar never changes the Simulator: set it to match, then run again. Nothing was pressed.",
    );
  });
});

describe("the reads of the persona check on a fake Simulator", () => {
  it("reads the Simulator and presses nothing", async () => {
    const sim = new FakeSim(loadIosGraph(PRODUCT));
    const devices = await sim.devices();
    const device = devices.find((entry) => entry.booted);
    if (device === undefined) throw new Error("the fake has no booted Simulator");
    const env = await readIosEnvironment(sim, device, FAKE_APP, { xcode: "27.2", build: "x" });

    expect(iosPersonaMismatches(PHONE, "phone", env)).toEqual([]);
    expect(verifyIosPersonaWith(PHONE, "phone", env).applied).toEqual([]);
    expect(sim.pressCount()).toBe(0);
    for (const call of sim.calls) {
      expect(READ_OPERATIONS).toContain(call.operation);
    }
  });
});
