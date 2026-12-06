import path from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";

const moduleDir = path.dirname(fileURLToPath(import.meta.url));

/** The rule pack bundled with the engine. */
export function bundledPackDir(): string {
  return path.resolve(moduleDir, "..", "..", "packs", "sa");
}

/**
 * Saudi mobiles are written 05XXXXXXXX, 9665XXXXXXXX, +9665XXXXXXXX or
 * 009665XXXXXXXX. Spaces and hyphens are ignored.
 */
export const SAUDI_MOBILE_PATTERN = /^(?:\+966|00966|966|0)5\d{8}$/;

export function normalizeSaudiMobile(phone: string): string {
  return phone.replace(/[\s-]/g, "");
}

const saudiMobileSchema = z
  .string()
  .refine((value) => SAUDI_MOBILE_PATTERN.test(normalizeSaudiMobile(value)), {
    message: "Must be a Saudi mobile: 05XXXXXXXX, 9665XXXXXXXX, +9665XXXXXXXX or 009665XXXXXXXX",
  });

const storeUrlSchema = z.string().refine((value) => {
  if (value.length === 0) return false;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (url.username !== "" || url.password !== "") return false;
  return url.protocol === "http:" || url.protocol === "https:";
}, "Must be an http or https address without a user name or password");

const extraCheckoutHostSchema = z
  .string()
  .refine(
    (value) => value !== "" && !/[\s/\\?#@]/.test(value) && URL.canParse(`http://${value}`),
    "Must be a host name, with no scheme, user name or path",
  );

const limitsSchema = z.strictObject({
  maxMinutes: z.number().positive().default(15),
});

const limitsDefault = { maxMinutes: 15 };

const contactSchema = z.strictObject({
  phone: saudiMobileSchema.optional(),
  email: z.email().optional(),
  name: z.string().min(1).optional(),
  address: z.string().min(1).optional(),
});

const brandSchema = z.strictObject({
  en: z.string().min(1),
  ar: z.string().min(1),
});

function fileTimestamp(date: Date): string {
  const part = (value: number, width = 2) => String(value).padStart(width, "0");
  const day = `${part(date.getFullYear(), 4)}${part(date.getMonth() + 1)}${part(date.getDate())}`;
  const time = `${part(date.getHours())}${part(date.getMinutes())}${part(date.getSeconds())}`;
  return `${day}-${time}`;
}

function defaultOutDir(storeUrl: string): string {
  const host = new URL(storeUrl).hostname.replace(/[^a-zA-Z0-9.-]/g, "-");
  return path.join("reports", `${host}-${fileTimestamp(new Date())}`);
}

const scanOptionsSchema = z
  .strictObject({
    storeUrl: storeUrlSchema,
    productName: z.string().refine((value) => value.trim().length > 0, {
      message: "Must not be empty",
    }),
    packDir: z.string().min(1).optional(),
    outDir: z.string().min(1).optional(),
    limits: limitsSchema.default(limitsDefault),
    contact: contactSchema.optional(),
    extraCheckoutHost: extraCheckoutHostSchema.optional(),
    vatRegistered: z.boolean().default(false),
    brands: z.array(brandSchema).default([]),
    sandbox: z.boolean().default(true),
    headed: z.boolean().default(false),
  })
  .transform((options) => ({
    ...options,
    packDir: options.packDir ?? bundledPackDir(),
    outDir: options.outDir ?? defaultOutDir(options.storeUrl),
  }));

export type ScanOptions = z.output<typeof scanOptionsSchema>;
export type ScanOptionsInput = z.input<typeof scanOptionsSchema>;
export type ContactDetails = NonNullable<ScanOptions["contact"]>;

export function parseScanOptions(input: unknown): ScanOptions {
  return scanOptionsSchema.parse(input);
}
