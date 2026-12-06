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

export const MapFileSchema = z
  .object({
    version: z.literal(1),
    store: z.string().max(300).optional(),
    /** What the scenario templates need that is the store's own: the page of a product, a word to search for. */
    slots: z
      .record(
        z.string().regex(SLOT_NAME, { message: "a lower-case name such as product" }),
        // A path such as /product/dates, or a few words such as a product name to search for.
        z
          .string()
          .min(1)
          .max(300)
          .regex(/^[^\p{Cc}]+$/u, { message: "no control characters" }),
      )
      .optional(),
    elements: z.record(ElementIdSchema, MapElementSchema),
  })
  .strict();

export type Find = z.infer<typeof FindSchema>;
export type MapElement = z.infer<typeof MapElementSchema>;
export type MeyarMap = z.infer<typeof MapFileSchema>;

export function isAbsent(element: MapElement): element is z.infer<typeof AbsentElementSchema> {
  return "state" in element;
}
