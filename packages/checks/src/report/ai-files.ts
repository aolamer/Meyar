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
  interface: z.enum(["messages", "chat", "agent"]),
  name: z.string(),
  where: z.enum(["local", "hosted"]),
});

/** The layer's file versions: "1.0" for the two HTTP interfaces, "1.1" when the model is an agent. */
const VersionSchema = z.union([z.literal("1.0"), z.literal("1.1")]);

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

/** ai/findings.json, versions 1.0 and 1.1. An opinion for people: no code reads its notes to decide anything. */
export const FindingsFileSchema = z
  .object({
    version: VersionSchema,
    model: ModelSchema,
    label: z.object({ ar: z.string(), en: z.string() }),
    findings: z.array(FindingSchema),
    reportedNothing: z.array(z.string().regex(PICTURE)),
    dismissedLeftOut: z.number().int().nonnegative(),
  })
  .superRefine((file, ctx) => {
    if (file.model.interface === "agent" && file.version !== "1.1") {
      ctx.addIssue({
        code: "custom",
        message: 'a findings file of the agent route is version "1.1"',
        path: ["version"],
      });
    }
  });

const DisclosureModelSchema = ModelSchema.extend({ host: z.string() });

/** What the disclosure says about the agent route: Meyar sent nothing, so it checked none of the reads. */
const AgentBlockSchema = z.object({
  meyarSentNothing: z.literal(true),
  readCheckedByMeyar: z.literal(false),
  listed: z.number().int().nonnegative(),
  answered: z.number().int().nonnegative(),
  answersNotOnList: z.number().int().nonnegative(),
  answersForLeftOutPictures: z.number().int().nonnegative(),
  answersDuplicate: z.number().int().nonnegative(),
  answersChangedPicture: z.number().int().nonnegative(),
});

/** ai/disclosure.json, versions 1.0 and 1.1: the pictures sent and to which model. It holds no key and no answer text. */
export const DisclosureFileSchema = z
  .object({
    version: VersionSchema,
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
    agent: AgentBlockSchema.optional(),
  })
  .superRefine((file, ctx) => {
    const agent = file.model.interface === "agent";
    if (agent && file.version !== "1.1") {
      ctx.addIssue({
        code: "custom",
        message: 'a disclosure file of the agent route is version "1.1"',
        path: ["version"],
      });
    }
    if (agent !== (file.agent !== undefined)) {
      ctx.addIssue({
        code: "custom",
        message: 'the agent block is present exactly when the interface is "agent"',
        path: ["agent"],
      });
    }
  });

/** ai/worklist.json, version "1.0": the pictures the developer's agent may read, written by `meyar ai review`. */
export const WorklistFileSchema = z.object({
  version: z.literal("1.0"),
  layerVersion: z.string(),
  preparedAt: z.string(),
  model: z.object({
    interface: z.literal("agent"),
    name: z.string(),
    where: z.enum(["local", "hosted"]),
  }),
  instructions: z.object({ text: z.string(), sha256: z.string() }),
  answerSchema: z.unknown(),
  pictures: z.array(
    z.object({
      file: z.string().regex(PICTURE),
      sha256: z.string(),
      bytes: z.number().int().nonnegative(),
    }),
  ),
  notListed: z.array(
    z.object({
      file: z.string().regex(PICTURE),
      why: z.enum(["contact_typed", "too_large", "cap", "unreadable"]),
    }),
  ),
  capReached: z.literal("images").nullable(),
});

/**
 * ai/answers.json, version "1.0": the agent's answers, untrusted. `file` is any string here on purpose: a name that is not
 * on the worklist is counted and dropped by the importer, and must not make the whole file unreadable. `answer` is cleaned
 * before any of it is believed.
 */
export const AnswersFileSchema = z.object({
  version: z.literal("1.0"),
  answers: z.array(z.object({ file: z.string(), answer: z.unknown() })),
});

export type FindingCategory = (typeof FINDING_CATEGORIES)[number];
export type FindingsFile = z.infer<typeof FindingsFileSchema>;
export type DisclosureFile = z.infer<typeof DisclosureFileSchema>;
export type WorklistFile = z.infer<typeof WorklistFileSchema>;
export type AnswersFile = z.infer<typeof AnswersFileSchema>;

/** The findings file from its text, or null when it is not JSON of the contract's shape. */
export function parseFindingsFile(text: string): FindingsFile | null {
  return parseWith(FindingsFileSchema, text);
}

/** The disclosure file from its text, or null when it is not JSON of the contract's shape. */
export function parseDisclosureFile(text: string): DisclosureFile | null {
  return parseWith(DisclosureFileSchema, text);
}

/** The worklist file from its text, or null when it is not JSON of the contract's shape. */
export function parseWorklistFile(text: string): WorklistFile | null {
  return parseWith(WorklistFileSchema, text);
}

/** The answers file from its text, or null when it is not JSON of the contract's shape. */
export function parseAnswersFile(text: string): AnswersFile | null {
  return parseWith(AnswersFileSchema, text);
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
