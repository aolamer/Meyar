import { RULE_MEASURES } from "../measure.js";
import { LANGUAGES, TEXT_SIZES } from "../personas/schema.js";
import { SCREEN_PRESETS } from "../personas/screens.js";
import type { JsonSchema } from "./client/client.js";

/** The review schema of contracts/model-interface.md section 4. Plain on purpose: vendors limit ranges and lengths, so code does. */
export const REVIEW_SCHEMA: JsonSchema = {
  type: "object",
  additionalProperties: false,
  required: ["nothing_wrong", "findings"],
  properties: {
    nothing_wrong: { type: "boolean" },
    findings: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["category", "has_region", "x", "y", "w", "h", "note"],
        properties: {
          category: {
            type: "string",
            enum: [
              "cut_off_or_overlap",
              "not_translated",
              "layout_breaks",
              "confusing_wording",
              "dead_end",
              "other",
            ],
          },
          has_region: { type: "boolean" },
          x: { type: "number" },
          y: { type: "number" },
          w: { type: "number" },
          h: { type: "number" },
          note: { type: "string" },
        },
      },
    },
  },
};

/** The most findings kept for one picture; the rest are counted, never shown. */
export const MAX_FINDINGS_PER_PICTURE = 5;
/** The longest note for the category `other`, in code points. */
export const MAX_NOTE_CHARS = 240;
/** The longest note for every other category, in code points. */
export const MAX_NOTE_CHARS_NON_OTHER = 120;
/** The most journey drafts kept from one answer; the rest are never looked at. */
export const MAX_SUGGESTED_JOURNEYS = 5;
/** The most steps one journey draft may have. */
export const MAX_JOURNEY_STEPS = 12;
/** The most persona drafts kept from one answer; the rest are never looked at. */
export const MAX_SUGGESTED_PERSONAS = 3;

/**
 * The schema of a journey and persona suggestion. Lengths and counts are not written here, as for the review schema: code checks
 * them (proposals.ts), so a vendor that cannot express them still gets the same refusal. A screen is a preset name only.
 */
export function suggestSchema(verbs: readonly string[]): JsonSchema {
  return {
    type: "object",
    additionalProperties: false,
    required: ["journeys", "personas"],
    properties: {
      personas: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["id", "title", "screen", "language", "text_size", "dark_mode", "reason"],
          properties: {
            id: { type: "string" },
            title: { type: "string" },
            screen: { type: "string", enum: Object.keys(SCREEN_PRESETS) },
            language: { type: "string", enum: [...LANGUAGES] },
            text_size: { type: "string", enum: [...TEXT_SIZES] },
            dark_mode: { type: "boolean" },
            reason: { type: "string" },
          },
        },
      },
      journeys: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["id", "reason", "steps"],
          properties: {
            id: { type: "string" },
            reason: { type: "string" },
            steps: {
              type: "array",
              items: {
                type: "object",
                additionalProperties: false,
                required: ["verb", "target", "page"],
                properties: {
                  verb: { type: "string", enum: [...verbs] },
                  target: { type: "string" },
                  page: { type: "string" },
                },
              },
            },
          },
        },
      },
    },
  };
}

/** The raw journey drafts of an answer, at most MAX_SUGGESTED_JOURNEYS. Never throws; [] unless the answer is { journeys: [...] }. */
export function draftsOf(json: unknown): unknown[] {
  try {
    if (typeof json !== "object" || json === null || Array.isArray(json)) return [];
    const journeys: unknown = "journeys" in json ? json.journeys : undefined;
    if (!Array.isArray(journeys)) return [];
    const list: readonly unknown[] = journeys;
    return list.slice(0, MAX_SUGGESTED_JOURNEYS);
  } catch {
    return [];
  }
}

/** The raw persona drafts of an answer, at most MAX_SUGGESTED_PERSONAS. Never throws; [] unless the answer has a personas list. */
export function personaDraftsOf(json: unknown): unknown[] {
  try {
    if (typeof json !== "object" || json === null || Array.isArray(json)) return [];
    const personas: unknown = "personas" in json ? json.personas : undefined;
    if (!Array.isArray(personas)) return [];
    const list: readonly unknown[] = personas;
    return list.slice(0, MAX_SUGGESTED_PERSONAS);
  } catch {
    return [];
  }
}

/**
 * The schema of one check request: a check that observes one bug with one number, or the answer that the bug cannot be
 * observed. Every property is required, as the contract asks; lengths and ranges are checked by code (regress.ts).
 */
export function regressSchema(verbs: readonly string[]): JsonSchema {
  return {
    type: "object",
    additionalProperties: false,
    required: ["coverable", "missing_measurement", "check", "journey"],
    properties: {
      coverable: { type: "boolean" },
      missing_measurement: { type: "string" },
      check: {
        type: "object",
        additionalProperties: false,
        required: [
          "id",
          "title_en",
          "title_ar",
          "severity",
          "element",
          "measure",
          "expect_kind",
          "expect_value",
          "reason",
        ],
        properties: {
          id: { type: "string" },
          title_en: { type: "string" },
          title_ar: { type: "string" },
          severity: { type: "string", enum: ["blocker", "advice"] },
          element: { type: "string" },
          measure: { type: "string", enum: [...RULE_MEASURES] },
          expect_kind: { type: "string", enum: ["equals", "not_equals", "at_least", "at_most"] },
          expect_value: { type: "number" },
          reason: { type: "string" },
        },
      },
      journey: {
        type: "object",
        additionalProperties: false,
        required: ["id", "reason", "steps"],
        properties: {
          id: { type: "string" },
          reason: { type: "string" },
          steps: {
            type: "array",
            items: {
              type: "object",
              additionalProperties: false,
              required: ["verb", "target", "page"],
              properties: {
                verb: { type: "string", enum: [...verbs] },
                target: { type: "string" },
                page: { type: "string" },
              },
            },
          },
        },
      },
    },
  };
}

/** The check draft of an answer, as it is, or null when the answer has none. Never throws. */
export function checkDraftOf(json: unknown): Record<string, unknown> | null {
  try {
    if (typeof json !== "object" || json === null || Array.isArray(json)) return null;
    const check: unknown = "check" in json ? json.check : undefined;
    return typeof check === "object" && check !== null && !Array.isArray(check)
      ? (check as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}
