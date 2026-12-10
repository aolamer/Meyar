/** A screen: its width and height in CSS pixels and the device scale factor (physical size is each times the scale). */
export interface Screen {
  readonly width: number;
  readonly height: number;
  readonly scale: number;
}

export type ScreenPresetName = "phone-small" | "phone" | "tablet";

/** The named screens a persona may use. The physical sizes match the emulator the Android run is compared with. */
export const SCREEN_PRESETS: Readonly<Record<ScreenPresetName, Screen>> = {
  "phone-small": { width: 360, height: 640, scale: 2 },
  phone: { width: 360, height: 800, scale: 3 },
  tablet: { width: 800, height: 1280, scale: 2 },
};

/** The device scale factors an explicit screen may use. */
export const SCREEN_SCALES: readonly number[] = [1, 1.5, 2, 2.5, 3, 3.5];

/** The browser's default text size in pixels for each text size (FR-041; Android's factors rounded to whole pixels). */
export const TEXT_SIZE_PIXELS = { small: 14, normal: 16, large: 18, largest: 21 } as const;

/** The emulator's font_scale a text size is compared with on Android (a tolerance of 0.01). */
export const ANDROID_FONT_SCALE = { small: 0.85, normal: 1, large: 1.15, largest: 1.3 } as const;

/** The screen a persona names: a preset by name, or the explicit size. An unknown name is an error. */
export function resolveScreen(screen: string | Screen): Screen {
  if (typeof screen !== "string") {
    return { width: screen.width, height: screen.height, scale: screen.scale };
  }
  if (!Object.hasOwn(SCREEN_PRESETS, screen)) throw new Error(`Unknown screen preset ${screen}`);
  return SCREEN_PRESETS[screen as ScreenPresetName];
}
