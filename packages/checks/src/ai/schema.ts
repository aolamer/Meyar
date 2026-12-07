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

/**
 * The schema of a journey suggestion. Lengths and counts are not written here, as for the review schema: code checks them
 * (proposals.ts), so a vendor that cannot express them still gets the same refusal.
 */
export function suggestSchema(verbs: readonly string[]): JsonSchema {
  return {
    type: "object",
    additionalProperties: false,
    required: ["journeys"],
    properties: {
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
