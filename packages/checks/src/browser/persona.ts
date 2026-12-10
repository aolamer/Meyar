import type { Page } from "playwright";
import type { ScreenPresetName } from "../personas/screens.js";
import { RunError } from "../scan/errors.js";

export type PersonaCondition = "viewport" | "language" | "dark_mode" | "text_size";

/** The conditions a web session is asked to set. The CLI builds it from an approved persona. */
export interface WebPersona {
  readonly id: string;
  readonly screen: { readonly width: number; readonly height: number; readonly scale: number };
  readonly language: "ar" | "en";
  readonly textSize: "small" | "normal" | "large" | "largest";
  /** The browser's default text size in CSS pixels for textSize: 14, 16, 18 or 21. */
  readonly defaultFontPx: number;
  readonly darkMode: boolean;
  /**
   * The preset the persona names its screen by, or null for an explicit screen. Only the iOS check reads it: the
   * Simulator's screens are compared by preset in points, which the resolved size alone cannot tell apart.
   */
  readonly screenName?: ScreenPresetName | null;
}

/** What the report states: the asked conditions, which were set, and which were read back from the page. */
export interface PersonaRecord {
  readonly id: string;
  readonly screen: { readonly width: number; readonly height: number; readonly scale: number };
  readonly language: "ar" | "en";
  readonly textSize: "small" | "normal" | "large" | "largest";
  /** The default text size read back from a `medium` probe, in CSS pixels; null when no page was opened. */
  readonly textSizePixels: number | null;
  readonly darkMode: boolean;
  readonly applied: PersonaCondition[];
  readonly verified: PersonaCondition[];
}

/** What a blank page reads back of the conditions the browser was asked to set. */
export interface ReadBack {
  width: number;
  height: number;
  scale: number;
  language: string;
  dark: boolean;
  mediumPx: number;
}

const ALL_CONDITIONS: PersonaCondition[] = ["viewport", "language", "dark_mode", "text_size"];

/**
 * The launch argument that sets the browser's default text size. Page zoom is never used: a text size
 * is the default size itself, so a fixed pixel size on a page stays as it is.
 */
export function personaLaunchArgs(persona: WebPersona | undefined): string[] | undefined {
  if (persona === undefined || persona.textSize === "normal") return undefined;
  return [`--blink-settings=defaultFontSize=${persona.defaultFontPx}`];
}

/** The context options that set the screen, the language and the colour scheme. */
export function personaContextOptions(persona: WebPersona): {
  viewport: { width: number; height: number };
  deviceScaleFactor: number;
  locale: string;
  colorScheme: "dark" | "light";
} {
  return {
    viewport: { width: persona.screen.width, height: persona.screen.height },
    deviceScaleFactor: persona.screen.scale,
    locale: persona.language === "ar" ? "ar-SA" : "en-US",
    colorScheme: persona.darkMode ? "dark" : "light",
  };
}

/** Reads the conditions back from a blank page, which needs no network. */
export async function readBack(page: Page): Promise<ReadBack> {
  return page.evaluate(() => {
    const probe = document.createElement("p");
    probe.setAttribute("style", "font-size: medium");
    document.body.append(probe);
    const mediumPx = parseFloat(getComputedStyle(probe).fontSize);
    probe.remove();
    return {
      width: window.innerWidth,
      height: window.innerHeight,
      scale: window.devicePixelRatio,
      language: navigator.language,
      dark: matchMedia("(prefers-color-scheme: dark)").matches,
      mediumPx,
    };
  });
}

/** The conditions the page does not show as asked. An empty list means every condition reads back exactly. */
export function mismatches(
  persona: WebPersona,
  read: ReadBack,
): { condition: PersonaCondition; asked: string; read: string }[] {
  const out: { condition: PersonaCondition; asked: string; read: string }[] = [];
  const { screen } = persona;
  if (read.width !== screen.width || read.height !== screen.height || read.scale !== screen.scale) {
    out.push({
      condition: "viewport",
      asked: `${screen.width}x${screen.height}@${screen.scale}`,
      read: `${read.width}x${read.height}@${read.scale}`,
    });
  }
  if (!read.language.toLowerCase().startsWith(persona.language)) {
    out.push({ condition: "language", asked: persona.language, read: read.language });
  }
  if (read.dark !== persona.darkMode) {
    out.push({
      condition: "dark_mode",
      asked: persona.darkMode ? "dark" : "light",
      read: read.dark ? "dark" : "light",
    });
  }
  if (read.mediumPx !== persona.defaultFontPx) {
    out.push({
      condition: "text_size",
      asked: `${persona.defaultFontPx}px`,
      read: `${read.mediumPx}px`,
    });
  }
  return out;
}

/** The record the report states. With no read-back (no page was opened) nothing is applied or verified. */
export function recordOf(persona: WebPersona, read: ReadBack | null): PersonaRecord {
  const base = {
    id: persona.id,
    screen: {
      width: persona.screen.width,
      height: persona.screen.height,
      scale: persona.screen.scale,
    },
    language: persona.language,
    textSize: persona.textSize,
    darkMode: persona.darkMode,
  };
  if (read === null) {
    return { ...base, textSizePixels: null, applied: [], verified: [] };
  }
  const applied: PersonaCondition[] =
    persona.textSize === "normal"
      ? ["viewport", "language", "dark_mode"]
      : ["viewport", "language", "dark_mode", "text_size"];
  return {
    ...base,
    textSizePixels: Math.round(read.mediumPx),
    applied,
    verified: [...ALL_CONDITIONS],
  };
}

/**
 * Reads the conditions back from the blank page and refuses the persona when any of them differs, or when they cannot be
 * read at all. Returns what the report states. Nothing has been visited yet when this throws.
 */
export async function verifyPersona(page: Page, persona: WebPersona): Promise<PersonaRecord> {
  let read: ReadBack;
  try {
    read = await readBack(page);
  } catch {
    throw new RunError(
      "prerequisite_missing",
      `The persona ${persona.id} could not be read back from the browser. No journey was started.`,
    );
  }
  const failed = mismatches(persona, read);
  if (failed.length > 0) {
    const detail = failed
      .map((entry) => `${entry.condition} asked ${entry.asked}, read ${entry.read}`)
      .join("; ");
    throw new RunError(
      "prerequisite_missing",
      `The persona ${persona.id} could not be set and read back: ${detail}. No journey was started.`,
    );
  }
  return recordOf(persona, read);
}
