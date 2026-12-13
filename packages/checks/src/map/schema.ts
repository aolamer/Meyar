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

/** A named call: `call.` and lower-case words joined by `_`, for example call.delivery_estimate. */
export const CallIdSchema = z.string().regex(/^call\.[a-z][a-z0-9]*(?:_[a-z0-9]+)*$/u, {
  message:
    "a call id is call. and lower-case words joined by _, for example call.delivery_estimate",
});

const CallPathSchema = z
  .string()
  .max(300)
  .regex(/^\/[^?#*\s]*\*?$/u, {
    message:
      "a call path starts with /, has no query part, and may end with one * to match a prefix",
  });

/**
 * One named call: the page it is made from, the HTTP method, the path the store's own requests use, and optionally the
 * answer's shape (a JSON file beside the map, checked by load.ts: it must stay inside the project folder).
 */
export const CallSchema = z
  .object({
    page: PageSchema,
    method: z.enum(["GET", "POST", "PUT", "PATCH", "DELETE"]),
    path: CallPathSchema,
    shape: z.string().min(1).max(300).optional(),
  })
  .strict();

export const SLOT_NAME = /^[a-z][a-z0-9_]*$/u;

const SlotName = z.string().regex(SLOT_NAME, { message: "a lower-case name such as product" });
// A path such as /product/dates, or a few words such as a product name to search for.
const SlotValue = z
  .string()
  .min(1)
  .max(300)
  .regex(/^[^\p{Cc}]+$/u, { message: "no control characters" });

/** App (Android and iOS, one shared definition): one way to name an element. Exactly one of id, text or role, with an optional after. */
export const AppFindSchema = z
  .object({
    /** Android: the resource-id's bare tag, as a Compose testTag or a View id; iOS: the accessibility identifier. */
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

/** App: a found entry. `error` is only meaningful on a field; the field-kind check comes with the pack, later. */
const AppFoundSchema = z
  .object({ screen: PageSchema, find: AppFindSchema, error: AppFindSchema.optional() })
  .strict();

/** App: the developer confirmed the element is not on the screen; only this can fail a rule for absence. */
const AppAbsentSchema = z
  .object({
    screen: PageSchema,
    state: z.literal("absent"),
    confirmed: z.string().regex(/^\d{4}-\d{2}-\d{2}$/u, { message: "a date such as 2026-12-05" }),
  })
  .strict();

export const AppElementSchema = z.union([AppFoundSchema, AppAbsentSchema]);

/** The `android` and `ios` parts of the map; each run reads only its own part (contracts/map-android.md, contracts/map-ios.md). */
export const AppMapSchema = z
  .object({
    slots: z.record(SlotName, SlotValue).optional(),
    elements: z.record(ElementIdSchema, AppElementSchema),
    // Named calls are the web part's (contracts/map-calls.md): an app part refuses them with its own message.
    calls: z
      .unknown()
      .optional()
      .refine((value) => value === undefined, {
        message: "calls belong to the web part of the map, not to an android or ios part",
      }),
  })
  .strict();

// One definition serves both app platforms, so a fix to one is a fix to both; the Android-named and
// iOS-named names are the same objects, and the Android ones stay exported for the code that uses them.
export const AndroidFindSchema = AppFindSchema;
export const AndroidElementSchema = AppElementSchema;
export const AndroidMapSchema = AppMapSchema;
export const IosFindSchema = AppFindSchema;
export const IosElementSchema = AppElementSchema;
export const IosMapSchema = AppMapSchema;

const AcceptedDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/u, {
  message: "a date such as 2026-12-06",
});

export const MapFileSchema = z
  .object({
    version: z.literal(1),
    store: z.string().max(300).optional(),
    /**
     * The developer accepted this map: the day, how (in the chat or in the terminal), and a
     * fingerprint of it. Nothing reads it yet.
     */
    accepted: z
      .object({
        on: AcceptedDate,
        how: z.enum(["chat", "terminal"]),
        hash: z.string().regex(/^sha256:[0-9a-f]{64}$/u, {
          message: "sha256: followed by 64 lower-case hex digits",
        }),
      })
      .strict()
      .optional(),
    /** What the scenario templates need that is the store's own: the page of a product, a word to search for. */
    slots: z.record(SlotName, SlotValue).optional(),
    /** The web part. May be omitted only when an android or an ios part is present (checked below). */
    elements: z.record(ElementIdSchema, MapElementSchema).optional(),
    /** Named calls of the web part: a call the run checks on the page it is made from (contracts/map-calls.md). */
    calls: z.record(CallIdSchema, CallSchema).optional(),
    android: AndroidMapSchema.optional(),
    ios: IosMapSchema.optional(),
  })
  .strict()
  .superRefine((map, ctx) => {
    if (map.elements === undefined && map.android === undefined && map.ios === undefined) {
      ctx.addIssue({
        code: "custom",
        message:
          "the map needs elements (the web part), an android part, an ios part, or any of them",
        path: [],
      });
    }
  })
  // Web runs read `elements` as a required record; an app-only map gets an empty one.
  .transform((map) => ({ ...map, elements: map.elements ?? {} }));

export type Find = z.infer<typeof FindSchema>;
export type MapElement = z.infer<typeof MapElementSchema>;
export type MapCall = z.infer<typeof CallSchema>;
export type AndroidFind = z.infer<typeof AndroidFindSchema>;
export type AndroidElement = z.infer<typeof AndroidElementSchema>;
export type AndroidMap = z.infer<typeof AndroidMapSchema>;
/** iOS shares the app definitions, so these are the same types under other names. */
export type IosFind = AndroidFind;
export type IosElement = AndroidElement;
export type IosMap = AndroidMap;
export type MeyarMap = z.infer<typeof MapFileSchema>;

export function isAbsent(element: MapElement): element is z.infer<typeof AbsentElementSchema> {
  return "state" in element;
}
