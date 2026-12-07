import { z } from "zod";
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

export const AndroidSchema = z
  .object({
    /** Optional in the file: a run that names no app stops with the message of config-and-cli.md section 4. */
    app: AppId.optional(),
    /** Optional in the file: a run without it stops with the backend message, not a schema error. */
    backend: z
      .object({
        url: BackendUrl.optional(),
        /** The developer confirms the backend is a test build, not production, on this date. */
        confirmed_not_production: IsoDate.optional(),
      })
      .strict()
      .optional(),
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
    /** The Android app under test. A web run ignores this block; an Android run needs it. */
    android: AndroidSchema.optional(),
    /** Audit mode: the developer confirmed they own the store or may test it, on this date. */
    permission: z.object({ confirmed: IsoDate }).strict().optional(),
    /** The layer's own loader validates it; a run never reads it. */
    ai: z.unknown().optional(),
  })
  .strict();

export type ConfigFile = z.infer<typeof ConfigFileSchema>;
