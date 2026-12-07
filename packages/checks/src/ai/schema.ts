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
