import { z } from "zod";
import { ElementIdSchema } from "../map/schema.js";
import { ELEMENT_TYPES, RULE_MEASURES, SIGNAL_KINDS } from "../measure.js";
import {
  type AppliesTo,
  BUSINESS_TYPES,
  CUSTOMER_TYPES,
  FLAG_NAME,
  LANGUAGE_CODE,
  PAYMENT_METHOD_ID,
  PLATFORMS,
  SeveritySchema,
  STAGES,
} from "../profile.js";

const CONSTANT_NAME = /^[a-z][a-z0-9_]*$/u;
export const RULE_ID = /^[a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_-]*)+$/u;

const Bilingual = z
  .object({ ar: z.string().min(1).max(300), en: z.string().min(1).max(300) })
  .strict();

const CountryCode = z
  .string()
  .regex(/^[A-Z]{2}$/u, { message: "a two-letter country code such as SA" });

/** An area id, or a rule prefix: the part of a rule id before its first dot, such as checkout in checkout.vat. */
const AREA_WORD = /^[a-z][a-z0-9_-]*$/u;

/** Area ids the engine itself uses; a pack may not take them. */
const RESERVED_AREA_IDS = new Map<string, string>([
  ["tracking", "tracking is reserved: the engine adds that area itself, so pick another id"],
  ["all", "all is reserved: it selects every area, so pick another id"],
]);

const AreaSchema = z
  .object({
    id: z.string().regex(AREA_WORD, {
      message: "lower-case words joined by hyphens or underscores, such as checkout",
    }),
    title: Bilingual,
    rules: z
      .array(
        z.string().regex(AREA_WORD, {
          message: "a rule prefix such as checkout: the part of a rule id before its first dot",
        }),
      )
      .min(1)
      .max(30),
  })
  .strict()
  .superRefine((area, ctx) => {
    const reserved = RESERVED_AREA_IDS.get(area.id);
    if (reserved !== undefined) ctx.addIssue({ code: "custom", path: ["id"], message: reserved });
  });

/** The areas a pack names for the developer to choose by. Each area id and each rule prefix appears once. */
const AreasSchema = z
  .array(AreaSchema)
  .min(1)
  .max(30)
  .superRefine((areas, ctx) => {
    const firstAt = new Map<string, number>();
    const areaOfPrefix = new Map<string, string>();
    areas.forEach((area, index) => {
      const first = firstAt.get(area.id);
      if (first !== undefined) {
        ctx.addIssue({
          code: "custom",
          path: [index, "id"],
          message: `the area ${area.id} is listed twice; the first is area ${first + 1}`,
        });
      } else {
        firstAt.set(area.id, index);
      }
      area.rules.forEach((prefix, position) => {
        const owner = areaOfPrefix.get(prefix);
        if (owner === undefined) {
          areaOfPrefix.set(prefix, area.id);
          return;
        }
        const message =
          owner === area.id
            ? `the prefix ${prefix} is listed twice in area ${area.id}`
            : `the prefix ${prefix} is in two areas, ${owner} and ${area.id}; each prefix belongs to one area`;
        ctx.addIssue({ code: "custom", path: [index, "rules", position], message });
      });
    });
  });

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
    areas: AreasSchema.optional(),
  })
  .strict();

export { ELEMENT_TYPES };

const ElementDefinitionSchema = z
  .object({
    type: z.enum(ELEMENT_TYPES),
    /** The label or text the element must carry, any one of these (compared folded). */
    label_any: z.array(z.string().min(1).max(100)).max(30).optional(),
    /** A label that rules the element out, for example the subtotal row when the total is wanted. */
    label_none: z.array(z.string().min(1).max(100)).max(30).optional(),
    /**
     * The element may match several nodes (the lines of a cart); each must pass the guards and a
     * money element reads as the sum. Without this it must match exactly one node.
     */
    many: z.boolean().optional(),
    /** For an action: the roles it may have. */
    roles: z
      .array(z.string().regex(/^[a-z]+$/u))
      .max(6)
      .optional(),
    /** For a signal: which signal it reads. Only a signal element names one. */
    signal: z.enum(SIGNAL_KINDS).optional(),
  })
  .strict()
  .refine((definition) => definition.type !== "link" || definition.label_any !== undefined, {
    message: "a link is found by the words it carries: give label_any",
    path: ["label_any"],
  })
  .refine((definition) => definition.type !== "signal" || definition.signal !== undefined, {
    message: "a signal element names its signal: failed_calls or console_errors",
    path: ["signal"],
  })
  .refine((definition) => definition.signal === undefined || definition.type === "signal", {
    message: "only a signal element names a signal",
    path: ["signal"],
  })
  .refine(
    (definition) =>
      definition.many !== true || definition.type === "money" || definition.type === "text",
    {
      message: "many applies to money and text elements; the other types read one node or count",
      path: ["many"],
    },
  );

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
  z.object({ not_equals: ExpressionText, within: z.number().nonnegative().optional() }).strict(),
  z.object({ at_least: ExpressionText }).strict(),
  z.object({ at_most: ExpressionText }).strict(),
]);

/**
 * An element a rule needs. Written as just its id, or with what to do when the developer confirmed
 * the element is not on the page (`if_absent`) and when it reads exactly zero (`if_zero`).
 */
const NeedSchema = z.union([
  ElementIdSchema,
  z
    .object({
      element: ElementIdSchema,
      if_absent: z.enum(["fail", "zero", "not_applicable"]).optional(),
      if_zero: z.literal("not_applicable").optional(),
    })
    .strict(),
]);

/**
 * What a rule measures: an element's own reading (what the bare id means for its type), or a named
 * reading of it, such as whether it is on the page (1 or 0), how many there are, or its direction.
 * The tracking-only readings are not offered here.
 */
const MeasureSchema = z.union([
  ElementIdSchema,
  z.object({ element: ElementIdSchema, as: z.enum(RULE_MEASURES) }).strict(),
]);

export const AppliesToSchema = z
  .object({
    countries: z.array(CountryCode).min(1).optional(),
    stages: z.array(z.enum(STAGES)).min(1).optional(),
    business_types: z.array(z.enum(BUSINESS_TYPES)).min(1).optional(),
    customer_types: z.array(z.enum(CUSTOMER_TYPES)).min(1).optional(),
    languages: z
      .array(z.string().regex(LANGUAGE_CODE, { message: "a two-letter language code such as ar" }))
      .min(1)
      .optional(),
    payment_methods: z
      .array(z.string().regex(PAYMENT_METHOD_ID, { message: "a name such as apple-pay" }))
      .min(1)
      .optional(),
    flags: z
      .array(z.string().regex(FLAG_NAME, { message: "a lower-case name such as vat_registered" }))
      .min(1)
      .optional(),
    platforms: z
      .array(z.enum(PLATFORMS))
      .min(1)
      .refine((list) => new Set(list).size === list.length, {
        message: "each platform once: web, android, ios",
      })
      .optional(),
  })
  .strict()
  .refine((applies) => Object.keys(applies).length > 0, {
    message:
      "give at least one of countries, stages, flags, business_types, customer_types, languages, payment_methods or platforms",
  });

const IsoDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/u, { message: "a date such as 2026-12-07" });

/** Written on a rule a model helped propose: which model, when, and what the proposal was made from. */
const ProposedBySchema = z
  .object({
    model: z.string().min(1),
    interface: z.enum(["messages", "chat"]),
    on: IsoDay,
    from: z
      .object({
        report: z.string().nullable(),
        pictures: z.array(z.string()),
      })
      .strict(),
  })
  .strict();

/** The developer's note that a bug is still caught by this rule as written; it does not change what is approved. */
const RegressionSchema = z
  .object({
    from: z.string().min(1).max(200),
    bug_present: z.boolean(),
    on: IsoDay,
  })
  .strict();

/** A reviewer's approval of a rule with `proposed_by`; the hash is of the rule's content (see approval/stamp.ts). */
const ApprovedSchema = z
  .object({
    on: IsoDay,
    hash: z
      .string()
      .regex(/^sha256:[0-9a-f]{64}$/u, { message: "a sha256 hash such as sha256:<64 hex digits>" }),
  })
  .strict();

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
    needs: z.array(NeedSchema).min(1).max(12),
    measure: MeasureSchema,
    expect: ExpectSchema,
    severity: SeveritySchema,
    /** Stages in which the severity differs, for example { prototype: advice }. */
    severity_by_stage: z.partialRecord(z.enum(STAGES), SeveritySchema).optional(),
    applies_to: AppliesToSchema.optional(),
    legal: z.boolean().optional(),
    source: z.string().url().optional(),
    /** Only in a project's meyar-rules/ folder: a rule a model helped propose, which runs once approved. */
    proposed_by: ProposedBySchema.optional(),
    /** Only in a project's meyar-rules/ folder: the bug the rule was written for, while it is still open. */
    regression: RegressionSchema.optional(),
    approved: ApprovedSchema.optional(),
  })
  .strict()
  .refine((rule) => rule.legal !== true || rule.source !== undefined, {
    message: "a rule based on a legal duty must cite its source",
    path: ["source"],
  });

export type PackFile = z.infer<typeof PackFileSchema>;
export type ElementDefinition = z.infer<typeof ElementDefinitionSchema>;
export type RuleFile = z.infer<typeof RuleFileSchema>;
export type AppliesToFile = z.infer<typeof AppliesToSchema>;
export type NeedFile = z.infer<typeof NeedSchema>;
export type MeasureFile = z.infer<typeof MeasureSchema>;

/** The conditions a rule or a scenario template is limited by, from the file's form to the loaded one. */
export function toAppliesTo(raw: AppliesToFile | undefined): AppliesTo {
  return {
    countries: raw?.countries ?? null,
    stages: raw?.stages ?? null,
    flags: raw?.flags ?? null,
    businessTypes: raw?.business_types ?? null,
    customerTypes: raw?.customer_types ?? null,
    languages: raw?.languages ?? null,
    paymentMethods: raw?.payment_methods ?? null,
    platforms: raw?.platforms ?? ["web"],
  };
}
