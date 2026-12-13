import { z } from "zod";
import { FindSchema, PAGE_NAME } from "../map/schema.js";
import { SCENARIO_ID } from "../run/scenario.js";

/** The kinds of entry step: a close button, a country, a language or a store choice. */
export const ENTRY_KINDS = ["close", "country", "language", "store"] as const;
export type EntryKind = (typeof ENTRY_KINDS)[number];

const MAX_STEPS = 20;
const MAX_ACTIONS = 4;
const DAY = /^\d{4}-\d{2}-\d{2}$/u;
const HASH = /^sha256:[0-9a-f]{64}$/u;

/** Words that would type into a field. An entry step only presses or chooses. */
const TYPING_KEYS: ReadonlySet<string> = new Set([
  "type",
  "fill",
  "search",
  "key",
  "text",
  "input",
]);

const ValueSchema = z
  .string()
  .min(1, { message: "value is 1 to 120 characters: what was chosen" })
  .max(120, { message: "value is 1 to 120 characters: what was chosen" });

const LanguageSchema = z.string().regex(/^[a-z]{2}$/u, {
  message: "language is two lower-case letters, for example ar",
});

const PageNameSchema = z.string().regex(PAGE_NAME, {
  message: "a page is one lower-case word, for example checkout",
});

const PagesSchema = z.union(
  [
    z.literal("any"),
    z
      .array(PageNameSchema)
      .min(1, { message: "pages is any, or a list of 1 to 20 page names" })
      .max(20, {
        message: "pages is any, or a list of 1 to 20 page names",
      }),
  ],
  { message: "pages is any, or a list of 1 to 20 page names" },
);

const ChooseSchema = z
  .object({
    find: FindSchema,
    option: z
      .string()
      .min(1, { message: "option is 1 to 200 characters: the text of the choice" })
      .max(200, { message: "option is 1 to 200 characters: the text of the choice" }),
  })
  .strict();

/**
 * One action. The raw object is read loosely first so that a typing key gets its own message;
 * after that it is exactly one of press or choose, as the union below says.
 */
const ActionShape = z
  .looseObject({ press: FindSchema.optional(), choose: ChooseSchema.optional() })
  .superRefine((action, ctx) => {
    for (const key of Object.keys(action)) {
      if (TYPING_KEYS.has(key)) {
        ctx.addIssue({
          code: "custom",
          message: `an entry step never types (${key}): it may only press or choose`,
          path: [],
        });
      } else if (key !== "press" && key !== "choose") {
        ctx.addIssue({
          code: "custom",
          message: `an action is exactly one of press or choose: remove ${key}`,
          path: [],
        });
      }
    }
    const given = [action.press, action.choose].filter((value) => value !== undefined);
    if (given.length !== 1) {
      ctx.addIssue({
        code: "custom",
        message: "an action is exactly one of press or choose",
        path: [],
      });
    }
  });

const ActionSchema = ActionShape.pipe(
  z.union([z.strictObject({ press: FindSchema }), z.strictObject({ choose: ChooseSchema })]),
);

/** The approval of a step: the day, how (in the chat or in the terminal), and the hash of the content. */
const ApprovedSchema = z
  .object({
    on: z.string().regex(DAY, { message: "a date such as 2026-12-13" }),
    how: z.enum(["chat", "terminal"], { message: "how is chat or terminal" }),
    hash: z.string().regex(HASH, { message: "sha256: followed by 64 lower-case hex digits" }),
  })
  .strict();

/** One entry step as written in the file. The approval is not part of what it approves. */
export const StepSchema = z
  .object({
    id: z.string().max(60).regex(SCENARIO_ID, { message: "lower-case words joined by hyphens" }),
    kind: z.enum(ENTRY_KINDS, { message: "kind is close, country, language or store" }),
    value: ValueSchema.optional(),
    language: LanguageSchema.optional(),
    pages: PagesSchema,
    expect: FindSchema,
    do: z
      .array(ActionSchema)
      .min(1, { message: "do has 1 to 4 actions: each a press or a choose" })
      .max(MAX_ACTIONS, { message: "do has 1 to 4 actions: each a press or a choose" }),
    approved: ApprovedSchema.optional(),
  })
  .strict()
  .superRefine((step, ctx) => {
    if (step.kind === "close" && step.value !== undefined) {
      ctx.addIssue({
        code: "custom",
        message: "a close step has no value: close only closes",
        path: ["value"],
      });
    }
    if (step.kind !== "close" && step.value === undefined) {
      ctx.addIssue({
        code: "custom",
        message: `a ${step.kind} step needs a value: what was chosen`,
        path: ["value"],
      });
    }
  });

/** The file meyar.entry.yaml: version 1 and 1 to 20 steps. Ids are checked for uniqueness by the loader. */
export const EntryFileSchema = z
  .object({
    version: z.literal(1, { message: "version is 1" }),
    steps: z
      .array(StepSchema)
      .min(1, { message: "steps: give 1 to 20 steps" })
      .max(MAX_STEPS, { message: "steps: give 1 to 20 steps" }),
  })
  .strict();

export type EntryFileData = z.infer<typeof EntryFileSchema>;
export type EntryChoose = z.infer<typeof ChooseSchema>;
export type EntryAction = z.infer<typeof ActionSchema>;
