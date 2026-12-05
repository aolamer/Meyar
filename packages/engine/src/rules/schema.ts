import { z } from "zod";
import type { RuleGroup } from "../report/model.js";
import { BilingualSchema, GroupSchema } from "../report/model.js";

export const CHECK_KINDS = [
  "page-direction",
  "layout-overflow",
  "clipped-text",
  "icon-mirroring",
  "search-spelling",
  "search-brand",
  "sort-order",
  "price-currency",
  "product-images",
  "stock-status",
  "add-to-cart",
  "vat",
  "totals",
  "address-accepted",
  "phone-accepted",
  "payment-method",
  "policy-page",
  "contact-details",
  "business-registration",
  "text-present",
  "test-payment",
] as const;
export type CheckKind = (typeof CHECK_KINDS)[number];
export const CheckKindSchema = z.enum(CHECK_KINDS);
export type RuleSeverity = "blocker" | "advice";

/** The group a kind belongs to; "any" lets a kind sit in any group. */
const KIND_GROUPS: Record<CheckKind, RuleGroup | "any"> = {
  "page-direction": "arabic",
  "layout-overflow": "arabic",
  "clipped-text": "arabic",
  "icon-mirroring": "arabic",
  "search-spelling": "search",
  "search-brand": "search",
  "sort-order": "catalogue",
  "price-currency": "catalogue",
  "product-images": "catalogue",
  "stock-status": "catalogue",
  "add-to-cart": "catalogue",
  vat: "checkout",
  totals: "checkout",
  "address-accepted": "checkout",
  "phone-accepted": "checkout",
  "payment-method": "payments",
  "policy-page": "trust",
  "contact-details": "trust",
  "business-registration": "trust",
  "text-present": "any",
  "test-payment": "testmode",
};

const word = z.string().min(1);
const wordList = z.array(word).min(1);

const KIND_PARAM_SCHEMAS = {
  "page-direction": z.strictObject({
    direction: z.enum(["ltr", "rtl"]).default("rtl"),
    language: word.default("ar"),
  }),
  "layout-overflow": z.strictObject({
    widths: z.array(z.number().positive()).min(1).default([390, 1366]),
  }),
  "clipped-text": z.strictObject({
    tolerancePx: z.number().min(0).default(2),
  }),
  "icon-mirroring": z.strictObject({}),
  "search-spelling": z.strictObject({
    families: z
      .array(z.enum(["hamza", "taa-marbuta", "alef-maqsura"]))
      .min(1)
      .default(["hamza", "taa-marbuta", "alef-maqsura"]),
  }),
  "search-brand": z.strictObject({}),
  "sort-order": z.strictObject({
    direction: z.enum(["price-asc", "price-desc"]).default("price-asc"),
  }),
  "price-currency": z.strictObject({ markers: wordList }),
  "product-images": z.strictObject({}),
  "stock-status": z.strictObject({
    inStock: wordList,
    outOfStock: wordList,
  }),
  "add-to-cart": z.strictObject({ words: wordList }),
  vat: z.strictObject({
    rate: z.number().min(0).max(1).optional(),
    tolerance: z.number().min(0).default(0.05),
  }),
  totals: z.strictObject({
    tolerance: z.number().min(0).default(0.05),
  }),
  "address-accepted": z.strictObject({}),
  "phone-accepted": z.strictObject({
    forms: z
      .array(z.enum(["+966", "00966", "966", "05"]))
      .min(1)
      .default(["+966", "00966", "966", "05"]),
  }),
  "payment-method": z.strictObject({
    names: wordList,
    require: z.enum(["advertised", "offeredAtCheckout"]),
  }),
  "policy-page": z.strictObject({
    linkWords: wordList,
    textPatterns: wordList,
  }),
  "contact-details": z.strictObject({ patterns: wordList }),
  "business-registration": z.strictObject({
    patterns: wordList,
    vatPatterns: wordList,
  }),
  "text-present": z.strictObject({
    page: word.default("home"),
    words: wordList,
  }),
  "test-payment": z.strictObject({ successWords: wordList }),
} as const;

export type RuleParams = {
  [K in CheckKind]: z.output<(typeof KIND_PARAM_SCHEMAS)[K]>;
};

export const RULE_GROUP_SCHEMA = GroupSchema;

const ruleBaseShape = {
  id: z
    .string()
    .regex(
      /^(arabic|search|catalogue|checkout|payments|trust|testmode)\.[a-z][a-z0-9-]*$/,
      'A rule id is "group.name" with a lowercase name',
    ),
  group: GroupSchema,
  severity: z.enum(["blocker", "advice"]),
  enabled: z.boolean().default(true),
  title: BilingualSchema,
  fix: BilingualSchema,
  legal: z.boolean().default(false),
  source: z.string().min(1).optional(),
};

const ruleOf = <K extends CheckKind>(kind: K) =>
  z.strictObject({
    ...ruleBaseShape,
    kind: z.literal(kind),
    params: z.preprocess((value) => value ?? {}, KIND_PARAM_SCHEMAS[kind]),
  });

const ruleMembers = [
  ruleOf("page-direction"),
  ruleOf("layout-overflow"),
  ruleOf("clipped-text"),
  ruleOf("icon-mirroring"),
  ruleOf("search-spelling"),
  ruleOf("search-brand"),
  ruleOf("sort-order"),
  ruleOf("price-currency"),
  ruleOf("product-images"),
  ruleOf("stock-status"),
  ruleOf("add-to-cart"),
  ruleOf("vat"),
  ruleOf("totals"),
  ruleOf("address-accepted"),
  ruleOf("phone-accepted"),
  ruleOf("payment-method"),
  ruleOf("policy-page"),
  ruleOf("contact-details"),
  ruleOf("business-registration"),
  ruleOf("text-present"),
  ruleOf("test-payment"),
] as const;

export const RuleSchema = z.discriminatedUnion("kind", ruleMembers).superRefine((rule, ctx) => {
  const expected = KIND_GROUPS[rule.kind];
  if (expected !== "any" && rule.group !== expected) {
    ctx.addIssue({
      code: "custom",
      path: ["group"],
      message: `The kind "${rule.kind}" belongs in the "${expected}" group`,
    });
  }
  if (!rule.id.startsWith(`${rule.group}.`)) {
    ctx.addIssue({
      code: "custom",
      path: ["id"],
      message: `The rule id must start with "${rule.group}."`,
    });
  }
  if (rule.legal && rule.source === undefined) {
    ctx.addIssue({
      code: "custom",
      path: ["legal"],
      message: "A rule based on a legal duty must cite its source",
    });
  }
});
export type Rule = z.output<typeof RuleSchema>;

export const PackFileSchema = z.strictObject({
  id: z.string().min(1),
  country: z.string().regex(/^[A-Z]{2}$/, "Country must be a two-letter code"),
  version: z.string().regex(/^\d+\.\d+\.\d+$/, "Version must be semver"),
  currency: z.string().regex(/^[A-Z]{3}$/, "Currency must be a three-letter code"),
  vatRate: z.number().min(0).max(1),
});
export type PackFile = z.output<typeof PackFileSchema>;

export interface RulePack extends PackFile {
  rules: Rule[];
}

/** The per-kind params of a rule whose kind is known. */
export function ruleParams<K extends CheckKind>(rule: Rule, kind: K): RuleParams[K] {
  if (rule.kind !== kind) {
    throw new Error(`The rule ${rule.id} is of kind "${rule.kind}", not "${kind}"`);
  }
  return rule.params as RuleParams[K];
}
