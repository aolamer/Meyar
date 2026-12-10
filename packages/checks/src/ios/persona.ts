/**
 * The persona check of an iOS run. A Simulator is never changed by Meyar, so a persona is read and compared: the screen,
 * the language, the text size and the appearance must read back as the persona asks, or the run stops before any press
 * (research.md section 8, FR-045, FR-046). The tables here are the ones the documentation prints.
 */

import type { PersonaCondition, PersonaRecord, WebPersona } from "../browser/persona.js";
import type { ScreenPresetName } from "../personas/screens.js";
import type { IosEnvironmentReport } from "../run/types.js";
import { RunError } from "../scan/errors.js";

/** The device class a screen belongs to: a phone or a tablet. */
export type IosDeviceClass = "phone" | "tablet";

/** The shorter side, in points, from which a screen is a tablet. */
const TABLET_SHORT_SIDE = 600;

/** The text sizes a persona may ask for, with the `simctl` category each one is and its body size in points. */
export const IOS_TEXT_SIZE_TABLE = {
  small: { category: "small", points: 15 },
  normal: { category: "large", points: 17 },
  large: { category: "extra-large", points: 19 },
  largest: { category: "extra-extra-extra-large", points: 23 },
} as const;

/** One row of the screen table: a persona's screen name, the points and scale, and the Simulator it is. */
export interface IosScreenRow {
  readonly preset: ScreenPresetName;
  readonly width: number;
  readonly height: number;
  readonly scale: number;
  readonly device: string;
  readonly deviceClass: IosDeviceClass;
}

/**
 * The persona screens in points and scale (research.md section 8). The iPhone 17 row is measured by the spike (fact F17:
 * 402 x 874 at scale 3). The iPhone SE row is from research.md section 8 and is not measured. The iPad row is from the
 * same section too: the iPad (11-inch) (A16) was not present on either recorded image (xcode-26.6, xcode-27.2), so no
 * tablet has been seen on a Simulator yet.
 */
export const IOS_SCREEN_TABLE: readonly IosScreenRow[] = [
  {
    preset: "phone-small",
    width: 375,
    height: 667,
    scale: 2,
    device: "iPhone SE (3rd generation)",
    deviceClass: "phone",
  },
  { preset: "phone", width: 402, height: 874, scale: 3, device: "iPhone 17", deviceClass: "phone" },
  {
    preset: "tablet",
    width: 820,
    height: 1180,
    scale: 2,
    device: "iPad (11-inch) (A16)",
    deviceClass: "tablet",
  },
];

/** A screen in points, its scale and its device class, as the check compares them. */
export interface IosScreen {
  readonly width: number;
  readonly height: number;
  readonly scale: number;
  readonly deviceClass: IosDeviceClass;
}

/**
 * The Simulator screen for each device name the table knows. The check reads a Simulator's screen from its device name:
 * the helper's own reading is not trusted for it. A device name not in this table is a difference, never approximated.
 */
export const IOS_DEVICE_SCREENS: Readonly<Record<string, IosScreen>> = Object.fromEntries(
  IOS_SCREEN_TABLE.map((row) => [
    row.device,
    { width: row.width, height: row.height, scale: row.scale, deviceClass: row.deviceClass },
  ]),
);

/** The device class of a screen in points: a tablet when its shorter side is 600 points or more, else a phone. */
export function deviceClassOf(width: number, height: number): IosDeviceClass {
  return Math.min(width, height) >= TABLET_SHORT_SIDE ? "tablet" : "phone";
}

/** The readings of a Simulator that the persona check compares. */
export type IosPersonaReadings = Pick<
  IosEnvironmentReport,
  "device" | "language" | "textSize" | "appearance"
>;

/** A screen as the message shows it: points, scale and class. */
function describeScreen(screen: IosScreen): string {
  return `${screen.width}x${screen.height}@${screen.scale} (${screen.deviceClass})`;
}

/**
 * The conditions the Simulator does not show as the persona asks: each asked value and the reading, as text. The screen
 * a persona names by a preset is the table's row; an explicit screen is compared in points as it is written. The
 * Android pixel sizes of the presets are never compared with the Simulator.
 */
export function iosPersonaMismatches(
  persona: WebPersona,
  screenName: ScreenPresetName | null,
  env: IosPersonaReadings,
): { condition: PersonaCondition; asked: string; read: string }[] {
  const out: { condition: PersonaCondition; asked: string; read: string }[] = [];

  const row =
    screenName === null ? undefined : IOS_SCREEN_TABLE.find((r) => r.preset === screenName);
  const askedScreen: IosScreen =
    row === undefined
      ? {
          width: persona.screen.width,
          height: persona.screen.height,
          scale: persona.screen.scale,
          deviceClass: deviceClassOf(persona.screen.width, persona.screen.height),
        }
      : {
          width: row.width,
          height: row.height,
          scale: row.scale,
          deviceClass: row.deviceClass,
        };
  const readScreen = Object.hasOwn(IOS_DEVICE_SCREENS, env.device)
    ? IOS_DEVICE_SCREENS[env.device]
    : undefined;
  const asked = describeScreen(askedScreen);
  if (readScreen === undefined) {
    out.push({
      condition: "viewport",
      asked,
      read: `unknown (screen unknown for this Simulator, device ${env.device})`,
    });
  } else if (
    readScreen.width !== askedScreen.width ||
    readScreen.height !== askedScreen.height ||
    readScreen.scale !== askedScreen.scale ||
    readScreen.deviceClass !== askedScreen.deviceClass
  ) {
    out.push({ condition: "viewport", asked, read: describeScreen(readScreen) });
  }

  // The first entry of the Simulator's languages is the one the app is shown in.
  if (env.language === "unknown" || !env.language.toLowerCase().startsWith(persona.language)) {
    out.push({ condition: "language", asked: persona.language, read: env.language });
  }

  const askedText = IOS_TEXT_SIZE_TABLE[persona.textSize].category;
  // Only the table's categories are compared; an accessibility size or an unreadable one is a difference.
  if (env.textSize !== askedText) {
    out.push({ condition: "text_size", asked: askedText, read: env.textSize });
  }

  const askedDark = persona.darkMode ? "dark" : "light";
  // `auto` follows the time of day, so the appearance is not fixed; an unreadable one cannot be verified either.
  if (env.appearance !== "light" && env.appearance !== "dark") {
    out.push({ condition: "dark_mode", asked: askedDark, read: "unknown" });
  } else if ((env.appearance === "dark") !== persona.darkMode) {
    out.push({ condition: "dark_mode", asked: askedDark, read: env.appearance });
  }
  return out;
}

/**
 * Compares the persona with the Simulator's readings and refuses it when any differs or cannot be read. Returns what the
 * report states: nothing was applied, the Simulator was prepared by the developer. Meyar never changes the Simulator.
 */
export function verifyIosPersonaWith(
  persona: WebPersona,
  screenName: ScreenPresetName | null,
  env: IosPersonaReadings,
): PersonaRecord {
  const failed = iosPersonaMismatches(persona, screenName, env);
  if (failed.length > 0) {
    const detail = failed
      .map((entry) => `${entry.condition} asked ${entry.asked}, read ${entry.read}`)
      .join("; ");
    throw new RunError(
      "prerequisite_missing",
      `The persona ${persona.id} does not match the Simulator: ${detail}. Meyar never changes the Simulator: set it to match, then run again. Nothing was pressed.`,
    );
  }
  return {
    id: persona.id,
    screen: {
      width: persona.screen.width,
      height: persona.screen.height,
      scale: persona.screen.scale,
    },
    language: persona.language,
    textSize: persona.textSize,
    textSizePixels: null,
    darkMode: persona.darkMode,
    applied: [],
    verified: ["viewport", "language", "dark_mode", "text_size"],
  };
}
