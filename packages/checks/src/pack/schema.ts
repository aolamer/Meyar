import { z } from "zod";
import { ElementIdSchema } from "../map/schema.js";

const CONSTANT_NAME = /^[a-z][a-z0-9_]*$/u;
export const RULE_ID = /^[a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_-]*)+$/u;

const Bilingual = z
  .object({ ar: z.string().min(1).max(300), en: z.string().min(1).max(300) })
  .strict();

const CountryCode = z
  .string()
  .regex(/^[A-Z]{2}$/u, { message: "a two-letter country code such as SA" });

export const PackFileSchema = z
  .object({
    id: z.string().regex(/^[a-z][a-z0-9-]*$/u, { message: "lower-case words joined by hyphens" }),
    version: z.string().regex(/^\d+\.\d+\.\d+$/u, { message: "a version such as 0.1.0" }),
    countries: z.array(CountryCode).min(1),
    currency: z.string().regex(/^[A-Z]{3}$/u, { message: "a currency code such as SAR" }),
    constants: z
      .record(
        z.string().regex(CONSTANT_NAME, { message: "a lower-case name without dots" }),
        z.number(),
      )
      .optional(),
  })
  .strict();

export const ELEMENT_TYPES = ["money", "text", "action"] as const;

const ElementDefinitionSchema = z
  .object({
    type: z.enum(ELEMENT_TYPES),
    /** The label or text the element must carry, any one of these (compared folded). */
    label_any: z.array(z.string().min(1).max(100)).max(30).optional(),
    /** A label that rules the element out, for example the subtotal row when the total is wanted. */
    label_none: z.array(z.string().min(1).max(100)).max(30).optional(),
    /** For an action: the roles it may have. */
    roles: z
      .array(z.string().regex(/^[a-z]+$/u))
      .max(6)
      .optional(),
  })
  .strict();

export const ElementsFileSchema = z
  .object({
    version: z.literal(1),
    elements: z.record(ElementIdSchema, ElementDefinitionSchema),
  })
  .strict();

/** An expression as text; a plain number written in YAML (at_least: 0.01) is accepted as its text. */
const ExpressionText = z.union([z.string().min(1), z.number().finite().transform(String)]);

const ExpectSchema = z.union([
  z.object({ equals: ExpressionText, within: z.number().nonnegative().optional() }).strict(),
  z.object({ at_least: ExpressionText }).strict(),
  z.object({ at_most: ExpressionText }).strict(),
]);

/**
 * One rule. The schema is strict, so a field the engine does not know is an error: in particular
 * a rule has no `fix` field, because Meyar describes problems and does not prescribe code.
 */
export const RuleFileSchema = z
  .object({
    id: z
      .string()
      .regex(RULE_ID, { message: "lower-case words joined by dots, such as checkout.vat" }),
    title: Bilingual,
    needs: z.array(ElementIdSchema).min(1).max(12),
    measure: ElementIdSchema,
    expect: ExpectSchema,
    severity: z.enum(["blocker", "advice"]),
    applies_to: z
      .object({ countries: z.array(CountryCode).min(1) })
      .strict()
      .optional(),
    legal: z.boolean().optional(),
    source: z.string().url().optional(),
  })
  .strict()
  .refine((rule) => rule.legal !== true || rule.source !== undefined, {
    message: "a rule based on a legal duty must cite its source",
    path: ["source"],
  });

export type PackFile = z.infer<typeof PackFileSchema>;
export type ElementDefinition = z.infer<typeof ElementDefinitionSchema>;
export type RuleFile = z.infer<typeof RuleFileSchema>;
