import { z } from "zod";

/** The closed list of what a finding may be about. */
export const FINDING_CATEGORIES = [
  "cut_off_or_overlap",
  "not_translated",
  "layout_breaks",
  "confusing_wording",
  "dead_end",
  "other",
] as const;

const PICTURE = /^evidence\/[A-Za-z0-9._-]+$/u;

const ModelSchema = z.object({
  interface: z.enum(["messages", "chat"]),
  name: z.string(),
  where: z.enum(["local", "hosted"]),
});

const RegionSchema = z.object({
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
  w: z.number().min(0).max(1),
  h: z.number().min(0).max(1),
});

const FindingSchema = z.object({
  id: z.string(),
  picture: z.string().regex(PICTURE),
  pictureSha256: z.string(),
  category: z.enum(FINDING_CATEGORIES),
  region: RegionSchema.nullable(),
  note: z.string().max(240),
  relatesTo: z.string().nullable(),
});

/** ai/findings.json, version 1.0. An opinion for people: no code reads its notes to decide anything. */
export const FindingsFileSchema = z.object({
  version: z.literal("1.0"),
  model: ModelSchema,
  label: z.object({ ar: z.string(), en: z.string() }),
  findings: z.array(FindingSchema),
  reportedNothing: z.array(z.string().regex(PICTURE)),
  dismissedLeftOut: z.number().int().nonnegative(),
});

const DisclosureModelSchema = ModelSchema.extend({ host: z.string() });

/** ai/disclosure.json, version 1.0: the pictures sent and to which model. It holds no key and no answer text. */
export const DisclosureFileSchema = z.object({
  version: z.literal("1.0"),
  layerVersion: z.string(),
  askedAt: z.string(),
  model: DisclosureModelSchema,
  sent: z.object({
    count: z.number().int().nonnegative(),
    bytes: z.number().int().nonnegative(),
    files: z.array(z.object({ file: z.string(), sha256: z.string() })),
  }),
  notSent: z.array(
    z.object({
      file: z.string(),
      why: z.enum(["contact_typed", "too_large", "cap", "dismissed", "unreadable"]),
    }),
  ),
  capReached: z.string().nullable(),
  answersUnusable: z.number().int().nonnegative(),
  instructionsSha256: z.string(),
});

export type FindingCategory = (typeof FINDING_CATEGORIES)[number];
export type FindingsFile = z.infer<typeof FindingsFileSchema>;
export type DisclosureFile = z.infer<typeof DisclosureFileSchema>;

/** The findings file from its text, or null when it is not JSON of the contract's shape. */
export function parseFindingsFile(text: string): FindingsFile | null {
  return parseWith(FindingsFileSchema, text);
}

/** The disclosure file from its text, or null when it is not JSON of the contract's shape. */
export function parseDisclosureFile(text: string): DisclosureFile | null {
  return parseWith(DisclosureFileSchema, text);
}

function parseWith<T>(schema: z.ZodType<T>, text: string): T | null {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  const parsed = schema.safeParse(value);
  return parsed.success ? parsed.data : null;
}
