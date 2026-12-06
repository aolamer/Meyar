import { z } from "zod";

/** An element id such as `checkout.vat`: lower-case parts joined by dots. */
export const ELEMENT_ID = /^[a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*)+$/u;
export const PAGE_NAME = /^[a-z][a-z0-9_]*$/u;

export const ElementIdSchema = z.string().regex(ELEMENT_ID, {
  message: "an element id is lower-case words joined by dots, for example checkout.vat",
});

export const FindSchema = z
  .object({
    css: z.string().min(1).max(300).optional(),
    role: z
      .string()
      .regex(/^[a-z]+$/u, { message: "a role is one lower-case word, for example button" })
      .optional(),
    name: z.string().min(1).max(200).optional(),
    after: z.string().min(1).max(200).optional(),
  })
  .strict()
  .refine((find) => (find.css === undefined) !== (find.role === undefined), {
    message: "give either css, or a role (with optional name); after works with both",
  })
  .refine((find) => find.css === undefined || find.name === undefined, {
    message: "name goes with a role, not with css",
  });

const PageSchema = z.string().regex(PAGE_NAME, {
  message: "a page is one lower-case word, for example checkout",
});

const FoundElementSchema = z.object({ page: PageSchema, find: FindSchema }).strict();

/** The developer confirmed the element is not on the page; only this can make a rule fail for absence. */
const AbsentElementSchema = z
  .object({
    page: PageSchema,
    state: z.literal("absent"),
    confirmed: z.string().regex(/^\d{4}-\d{2}-\d{2}$/u, { message: "a date such as 2026-12-05" }),
  })
  .strict();

export const MapElementSchema = z.union([FoundElementSchema, AbsentElementSchema]);

export const SLOT_NAME = /^[a-z][a-z0-9_]*$/u;

const SlotName = z.string().regex(SLOT_NAME, { message: "a lower-case name such as product" });
// A path such as /product/dates, or a few words such as a product name to search for.
const SlotValue = z
  .string()
  .min(1)
  .max(300)
  .regex(/^[^\p{Cc}]+$/u, { message: "no control characters" });

/** Android: one way to name a node. Exactly one of id, text or role, with an optional after. */
const AndroidFindSchema = z
  .object({
    /** The resource-id's bare tag, as a Compose testTag or a View id. */
    id: z.string().min(1).max(200).optional(),
    text: z.string().min(1).max(200).optional(),
    role: z
      .string()
      .regex(/^[a-z]+$/u, { message: "a role is one lower-case word, for example button" })
      .optional(),
    name: z.string().min(1).max(200).optional(),
    after: z.string().min(1).max(200).optional(),
  })
  .strict()
  .refine(
    (find) => [find.id, find.text, find.role].filter((value) => value !== undefined).length === 1,
    { message: "give exactly one of id, text, or role (with an optional name)" },
  )
  .refine((find) => find.role !== undefined || find.name === undefined, {
    message: "name goes with role, not with id or text",
  });

/** Android: a found entry. `error` is only meaningful on a field; the field-kind check comes with the pack, later. */
const AndroidFoundSchema = z
  .object({ screen: PageSchema, find: AndroidFindSchema, error: AndroidFindSchema.optional() })
  .strict();

/** Android: the developer confirmed the element is not on the screen; only this can fail a rule for absence. */
const AndroidAbsentSchema = z
  .object({
    screen: PageSchema,
    state: z.literal("absent"),
    confirmed: z.string().regex(/^\d{4}-\d{2}-\d{2}$/u, { message: "a date such as 2026-12-05" }),
  })
  .strict();

export const AndroidElementSchema = z.union([AndroidFoundSchema, AndroidAbsentSchema]);

/** The `android` part of the map, read only by Android runs (contracts/map-android.md). */
export const AndroidMapSchema = z
  .object({
    slots: z.record(SlotName, SlotValue).optional(),
    elements: z.record(ElementIdSchema, AndroidElementSchema),
  })
  .strict();

export const MapFileSchema = z
  .object({
    version: z.literal(1),
    store: z.string().max(300).optional(),
    /** What the scenario templates need that is the store's own: the page of a product, a word to search for. */
    slots: z.record(SlotName, SlotValue).optional(),
    /** The web part. May be omitted only when an android part is present (checked below). */
    elements: z.record(ElementIdSchema, MapElementSchema).optional(),
    android: AndroidMapSchema.optional(),
  })
  .strict()
  .superRefine((map, ctx) => {
    if (map.elements === undefined && map.android === undefined) {
      ctx.addIssue({
        code: "custom",
        message: "the map needs elements (the web part), an android part, or both",
        path: [],
      });
    }
  })
  // Web runs read `elements` as a required record; an android-only map gets an empty one.
  .transform((map) => ({ ...map, elements: map.elements ?? {} }));

export type Find = z.infer<typeof FindSchema>;
export type MapElement = z.infer<typeof MapElementSchema>;
export type AndroidFind = z.infer<typeof AndroidFindSchema>;
export type AndroidElement = z.infer<typeof AndroidElementSchema>;
export type AndroidMap = z.infer<typeof AndroidMapSchema>;
export type MeyarMap = z.infer<typeof MapFileSchema>;

export function isAbsent(element: MapElement): element is z.infer<typeof AbsentElementSchema> {
  return "state" in element;
}
