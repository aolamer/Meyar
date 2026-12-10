import { z } from "zod";
import type { Stamp } from "../approval/stamp.js";
import {
  resolveScreen,
  SCREEN_PRESETS,
  SCREEN_SCALES,
  type Screen,
  type ScreenPresetName,
} from "./screens.js";

/** The file of a project's personas, in the project folder. */
export const PERSONAS_FILE = "meyar.personas.yaml";

export const TEXT_SIZES = ["small", "normal", "large", "largest"] as const;
export const LANGUAGES = ["ar", "en"] as const;
const MAX_PERSONAS = 50;

const PresetName = z.enum(Object.keys(SCREEN_PRESETS) as [ScreenPresetName, ...ScreenPresetName[]]);

const ExplicitScreen = z
  .object({
    width: z.number().int().min(240).max(2560),
    height: z.number().int().min(320).max(2560),
    scale: z.number().refine((scale) => SCREEN_SCALES.includes(scale), {
      message: "a scale of 1, 1.5, 2, 2.5, 3 or 3.5",
    }),
  })
  .strict();

const ApprovedSchema = z
  .object({
    on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/u, { message: "a date such as 2026-12-07" }),
    hash: z.string().regex(/^sha256:[0-9a-f]{64}$/u, { message: "sha256: and 64 hex digits" }),
  })
  .strict();

/** One persona as written in the file, with the screen resolved and the approval read. */
export const PersonaSchema = z
  .object({
    id: z
      .string()
      .max(60)
      .regex(/^[a-z][a-z0-9-]*$/u, { message: "lower-case words joined by hyphens" }),
    title: z
      .string()
      .min(1)
      .max(120)
      .refine((title) => !/[\r\n]/u.test(title), { message: "one line" }),
    screen: z.union([PresetName, ExplicitScreen]),
    language: z.enum(LANGUAGES),
    text_size: z.enum(TEXT_SIZES),
    dark_mode: z.boolean(),
    approved: ApprovedSchema.optional(),
  })
  .strict()
  .transform((raw) => {
    const screen: Screen = resolveScreen(raw.screen);
    return {
      id: raw.id,
      title: raw.title,
      screen,
      screenName: typeof raw.screen === "string" ? raw.screen : null,
      language: raw.language,
      text_size: raw.text_size,
      dark_mode: raw.dark_mode,
      approval: (raw.approved ?? null) as Stamp | null,
    };
  });

export type Persona = z.output<typeof PersonaSchema>;

export const PersonasFileSchema = z
  .object({
    version: z.literal(1),
    personas: z.array(PersonaSchema).max(MAX_PERSONAS),
  })
  .strict();
