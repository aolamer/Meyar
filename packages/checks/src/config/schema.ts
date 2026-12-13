import { z } from "zod";
import { validateSchemeName } from "../ios/scheme.js";
import {
  BUSINESS_TYPES,
  CUSTOMER_TYPES,
  ENVIRONMENTS,
  FLAG_NAME,
  LANGUAGE_CODE,
  MODES,
  PAYMENT_METHOD_ID,
  STAGES,
} from "../profile.js";
import { checkOrders, ORDERS_REFUSALS, ordersRefusal } from "./orders.js";
import { isRealIsoDate, watchRefusal } from "./watch.js";

/** Payment methods Meyar knows by name. A config may list others, in the same lower-case form. */
export const KNOWN_PAYMENT_METHODS = [
  "mada",
  "card",
  "apple-pay",
  "stc-pay",
  "tabby",
  "tamara",
  "cod",
  "bank-transfer",
] as const;

const Country = z
  .string()
  .regex(/^[A-Z]{2}$/u, { message: "a two-letter country code such as SA" });
const IsoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/u, { message: "a date such as 2026-12-06" });

const AddressValue = z.string().min(1).max(100);

export const ContactSchema = z
  .object({
    /** A Saudi mobile in any written form; the step tries each form it can be written in. */
    phone: z
      .string()
      .regex(/^[+\d][\d\s-]{6,20}$/u, { message: "a phone number such as 0512345678" })
      .optional(),
    address: z
      .object({
        building_number: AddressValue.optional(),
        street: AddressValue.optional(),
        district: AddressValue.optional(),
        city: AddressValue.optional(),
        postal_code: AddressValue.optional(),
        additional_number: AddressValue.optional(),
      })
      .strict()
      .optional(),
  })
  .strict();

export type Contact = z.infer<typeof ContactSchema>;

/** An application id such as dev.meyar.demo.store: at least two dotted segments, each starting with a letter. */
const AppId = z.string().regex(/^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z][A-Za-z0-9_]*)+$/u, {
  message: "an application id such as dev.meyar.demo.store",
});

/** The test backend: an http or https URL, with no user name or password in it. */
const BackendUrl = z
  .string()
  .max(300)
  .refine(
    (value) => {
      try {
        const url = new URL(value);
        return (
          (url.protocol === "http:" || url.protocol === "https:") &&
          url.username === "" &&
          url.password === ""
        );
      } catch {
        return false;
      }
    },
    {
      message: "an http or https URL with no user name or password, such as http://10.0.2.2:4100",
    },
  );

/** The backend of the app under test: one schema for the Android and iOS blocks, so both accept and refuse the same. */
export const BackendSchema = z
  .object({
    url: BackendUrl.optional(),
    /** The developer confirms the backend is a test build, not production, on this date. */
    confirmed_not_production: IsoDate.optional(),
    /** The developer confirms the backend is production, on this date; the project must permit production runs. */
    confirmed_production: IsoDate.optional(),
  })
  .strict();

/** The most a run of the app may target: production at this level, or a test backend only when none or absent. */
export const AppsSchema = z
  .object({
    production: z.enum(["none", "read_only", "full"]).default("none"),
  })
  .strict();

export type Apps = z.infer<typeof AppsSchema>;

export const AndroidSchema = z
  .object({
    /** Optional in the file: a run that names no app stops with the message of config-and-cli.md section 4. */
    app: AppId.optional(),
    /** Optional in the file: a run without it stops with the backend message, not a schema error. */
    backend: BackendSchema.optional(),
    /** The developer says the emulator was prepared with a signed-in test account; the report says so. */
    signed_in: z.boolean().default(false),
    /** Which emulator, when several run. Only emulators are used: a phone's serial is refused here. */
    serial: z
      .string()
      .regex(/^emulator-\d+$/u, {
        message:
          "an emulator serial such as emulator-5554; only emulators are used, never a physical phone",
      })
      .optional(),
  })
  .strict();

export type AndroidConfig = z.infer<typeof AndroidSchema>;

/** A bundle identifier such as dev.meyar.demo.store: dotted, letters, digits and hyphens, at least two parts. */
const BundleId = z.string().regex(/^[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/u, {
  message: "a bundle identifier such as dev.meyar.demo.store",
});

export const IosSchema = z
  .object({
    /** Optional in the file: a run that names no app stops with the message of config-and-cli.md section 4. */
    app: BundleId.optional(),
    /** Optional in the file: a run without it stops with the backend message, not a schema error. */
    backend: BackendSchema.optional(),
    /** The developer says the Simulator was prepared with a signed-in test account; the report says so. */
    signed_in: z.boolean().default(false),
    /** Schemes the app registers; a map slot or a journey may open links only on these. */
    url_schemes: z
      .array(
        z.string().superRefine((name, ctx) => {
          const check = validateSchemeName(name);
          if (check.ok) return;
          ctx.addIssue({
            code: "custom",
            message:
              check.reason === "refused_scheme"
                ? `${name} is one of the schemes the Simulator handles itself, so the app may not declare it`
                : "a lowercase URL scheme such as meyardemo",
          });
        }),
      )
      .max(10)
      .refine((schemes) => new Set(schemes).size === schemes.length, {
        message: "each scheme once",
      })
      .optional(),
    /** Optional: which Simulator, when several are booted. Only Simulators are used: a real device is refused here. */
    udid: z
      .string()
      .regex(/^[0-9A-Fa-f]{8}(-[0-9A-Fa-f]{4}){3}-[0-9A-Fa-f]{12}$/u, {
        message:
          "an iOS Simulator identifier such as 5C2E8F0A-1B2C-4D3E-8F90-A1B2C3D4E5F6; only Simulators are used, never a physical iPhone or iPad, because a real phone brings real accounts and wallets within reach",
      })
      .optional(),
  })
  .strict();

export type IosConfig = z.infer<typeof IosSchema>;

/**
 * The developer's answers for `meyar explore` (spec 007, data model ExplorePreferences): written by its first-run
 * interview or by hand. Every field is optional; a missing one takes its default when the exploration runs.
 */
export const ExploreSchema = z
  .object({
    /** Rule groups to look for; each must be a group of the pack, which the exploration checks. */
    interests: z
      .array(z.string().regex(/^[a-z][a-z0-9_]*$/u))
      .min(1)
      .max(30)
      .optional(),
    languages: z.array(z.string().regex(LANGUAGE_CODE)).min(1).max(10).optional(),
    /** Whether the explorer's walks may add to the cart. */
    cart: z.enum(["yes", "no"]).optional(),
    pages: z.number().int().min(1).max(200).optional(),
    per_kind: z.number().int().min(1).max(20).optional(),
    max_minutes: z.number().int().min(1).max(60).optional(),
    /** Paths or links opened first, never subject to the robots file. */
    first: z.array(z.string().min(1).max(500)).max(20).optional(),
    /** Path prefixes never opened. */
    never: z
      .array(z.string().min(1).max(300).regex(/^\//u, { message: "a path that starts with /" }))
      .max(50)
      .optional(),
  })
  .strict();

export type ExploreConfig = z.infer<typeof ExploreSchema>;

/**
 * The tracking block (spec 008): whether a run lets the store's tracking requests through, how long it waits for
 * the events they send, and the plan of events to check. `send: true` is refused on a live stage and in audit mode;
 * the resolver stops the run for that, before any page opens.
 */
export const TrackingSchema = z
  .object({
    send: z.boolean().default(false),
    wait_seconds: z.number().int().min(1).max(30).default(5),
    /** A path relative to the config file; an absolute path would tie the project to one machine. */
    plan: z
      .string()
      .min(1)
      .max(300)
      .refine((value) => !/^([/\\]|[A-Za-z]:)/u.test(value), {
        message: "a relative file path such as meyar.tracking.yaml",
      })
      .optional(),
  })
  .strict();

export type TrackingConfig = z.infer<typeof TrackingSchema>;

/**
 * The facts a config may list under `unconfirmed`: the ones that took a default because nobody
 * answered. Any other name is refused, so a typo cannot pass for a listed fact.
 */
export const UNCONFIRMED_FIELDS = [
  "mode",
  "url",
  "countries",
  "customer_type",
  "languages",
  "payment_methods",
  "stage",
  "vat_registered",
] as const;

export type UnconfirmedField = (typeof UNCONFIRMED_FIELDS)[number];

/**
 * The watch block: a dated confirmation, checked for its age when a watched window starts (see
 * watch.ts). This schema refuses it on a store where no window may open, whatever the date.
 */
const WatchSchema = z
  .object({
    confirmed_test_orders: z.string().refine(isRealIsoDate, {
      message: "a real date such as 2026-12-06",
    }),
  })
  .strict();

const WATCH_REFUSALS = {
  live: "a watch block is refused on a live store: no watched window opens on one, so remove the block",
  audit:
    "a watch block is refused in audit mode: a watched window is for a store you may test, so remove the block",
  research:
    "a watch block is refused in research mode: research presses nothing, so remove the block",
} as const;

/**
 * The orders block (spec 010, contracts/orders.md). orders.ts checks it; a value it refuses is reported at the field
 * that broke the rule, and no value is ever repeated in the message.
 */
const OrdersField = z
  .unknown()
  .optional()
  .transform((raw, ctx) => {
    if (raw === undefined) return undefined;
    const result = checkOrders(raw);
    if (!result.ok) {
      ctx.addIssue({ code: "custom", path: [...result.issue.path], message: result.issue.message });
      return z.NEVER;
    }
    return result.value;
  });

export const ConfigFileSchema = z
  .object({
    version: z.literal(1),
    /** Builder tests your own project; audit tests a store you own or may test. */
    mode: z.enum(MODES),
    target: z
      .object({
        url: z.string().url().max(300).optional(),
        environment: z.enum(ENVIRONMENTS).optional(),
      })
      .strict()
      .optional(),
    project: z
      .object({
        business_type: z.enum(BUSINESS_TYPES).optional(),
        customer_type: z.enum(CUSTOMER_TYPES).optional(),
      })
      .strict()
      .optional(),
    countries: z.array(Country).min(1).max(20),
    languages: z.array(z.string().regex(LANGUAGE_CODE)).max(10).optional(),
    payment_methods: z
      .array(z.string().regex(PAYMENT_METHOD_ID, { message: "a name such as apple-pay" }))
      .max(20)
      .optional(),
    stage: z.enum(STAGES).optional(),
    /** Facts the developer declares and rules may depend on, such as vat_registered. */
    flags: z.array(z.string().regex(FLAG_NAME)).max(30).optional(),
    /** Rule groups to run (the part of a rule id before the dot), or all. */
    scope: z
      .union([z.literal("all"), z.array(z.string().regex(/^[a-z][a-z0-9_-]*$/u)).min(1)])
      .optional(),
    /** Rule packs to run: ids of bundled packs, or folders. Empty means the pack of each country. */
    packs: z.array(z.string().min(1).max(200)).max(10).optional(),
    /**
     * Contact details the developer supplies for steps that fill a checkout form. Meyar never
     * invents one: a step that needs a value which is not here is not run.
     */
    contact: ContactSchema.optional(),
    /** The most the app may target on production: read_only or full; absent means none. */
    apps: AppsSchema.optional(),
    /** The Android app under test. A web run ignores this block; an Android run needs it. */
    android: AndroidSchema.optional(),
    /** The iOS app under test. A web or Android run ignores this block; an iOS run needs it. */
    ios: IosSchema.optional(),
    /** Audit mode: the developer confirmed they own the store or may test it, on this date. */
    permission: z.object({ confirmed: IsoDate }).strict().optional(),
    /** The developer's dated confirmation that the store takes test orders only (spec 010, FR-059). */
    watch: WatchSchema.optional(),
    /** The answers `meyar explore` keeps (spec 007). A run never reads them. */
    explore: ExploreSchema.optional(),
    /** Where order tests may place orders, and the limits on a live store (spec 010, contracts/orders.md). */
    orders: OrdersField.optional(),
    /** Tracking requests a run may send, and the plan it checks (spec 008). Absent means the defaults. */
    tracking: TrackingSchema.optional(),
    /** The layer's own loader validates it; a run never reads it. */
    ai: z.unknown().optional(),
    /**
     * Facts that took a default because nobody answered. A report names them; the run uses the
     * default as it is.
     */
    unconfirmed: z
      .array(z.enum(UNCONFIRMED_FIELDS))
      .max(UNCONFIRMED_FIELDS.length)
      .refine((names) => new Set(names).size === names.length, {
        message: "each name once, with no repeats",
      })
      .optional(),
  })
  .strict()
  .superRefine((config, ctx) => {
    const reason = config.watch === undefined ? null : watchRefusal(config);
    if (reason !== null) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["watch"],
        message: WATCH_REFUSALS[reason],
      });
    }
    const ordersReason = config.orders === undefined ? null : ordersRefusal(config);
    if (ordersReason !== null) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["orders"],
        message: ORDERS_REFUSALS[ordersReason],
      });
    }
  });

export type ConfigFile = z.infer<typeof ConfigFileSchema>;
