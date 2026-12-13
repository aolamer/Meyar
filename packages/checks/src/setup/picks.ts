import fs from "node:fs";
import { z } from "zod";
import { isStorePath } from "../ai/proposals.js";
import type { EntryStep } from "../entry/load.js";
import { StepSchema } from "../entry/schema.js";
import { FileError, type ParsedFile, parseStructured, validateFile } from "../files.js";
import { AppMapSchema, ElementIdSchema, type Find, FindSchema, PAGE_NAME } from "../map/schema.js";

/** An element the coding agent thinks is right: its id, the page it is on, how to find it, and why. */
export interface ElementPick {
  readonly id: string;
  readonly page: string;
  readonly find: Find;
  readonly reason: string;
}

/** A store path the agent thinks a slot should hold, and why. */
export interface SlotPick {
  readonly name: string;
  readonly path: string;
  readonly reason: string;
}

/** An entry step the agent proposes. Its approval is always null: only the developer gives one. */
export interface EntryPick {
  readonly step: EntryStep;
  readonly reason: string;
}

/** The whole of an agent's picks file. Every list may be empty; the file as a whole holds at least one pick. */
export interface Picks {
  readonly elements: readonly ElementPick[];
  readonly slots: readonly SlotPick[];
  readonly entry: readonly EntryPick[];
}

const MAX_ELEMENTS = 200;
const MAX_SLOTS = 50;
const MAX_ENTRY = 20;
const MAX_REASON = 200;

/** Words a pick may not say: the tool checks a pick and the developer confirms it; the agent does neither. */
const CONFIRMATION_KEYS: ReadonlySet<string> = new Set([
  "absent",
  "certain",
  "approved",
  "approval",
  "accepted",
  "hash",
]);

/** Keys that would replace the object's prototype or its methods if they ever reached one. */
const UNSAFE_KEYS: ReadonlySet<string> = new Set(["__proto__", "constructor", "prototype"]);

/** Control characters, and the bidi overrides that make a reason read differently from what it says. */
const CONTROL_OR_BIDI = /[\p{Cc}\u202A-\u202E\u2066-\u2069]/u;

const REASON_MESSAGE =
  "reason is 1 to 200 characters on one line, with no control or bidi characters: say why, in plain words";

const ReasonSchema = z
  .string({ message: REASON_MESSAGE })
  .trim()
  .refine((reason) => reason.length > 0 && [...reason].length <= MAX_REASON, {
    message: REASON_MESSAGE,
  })
  .refine((reason) => !CONTROL_OR_BIDI.test(reason), { message: REASON_MESSAGE });

const PageSchema = z.string().regex(PAGE_NAME, {
  message: "a page is one lower-case word, for example checkout",
});

/**
 * A slot's name and path: the map's own rules, read from the map's schema so they cannot drift apart. The map also takes
 * an app's deep link; a pick is for the web, so its path is a path of the store itself.
 */
const MAP_SLOTS = AppMapSchema.shape.slots.unwrap();
const SlotNameSchema = MAP_SLOTS.keyType;
const SlotPathSchema = MAP_SLOTS.valueType.refine(isStorePath, {
  message: "path is a path of the store itself that starts with /, for example /product/coffee",
});

const ElementPickSchema = z.strictObject({
  page: PageSchema,
  find: FindSchema,
  reason: ReasonSchema,
});

const SlotPickSchema = z.strictObject({ path: SlotPathSchema, reason: ReasonSchema }).strict();

/**
 * One entry pick: the step as the entry file has it, plus its reason. The step is checked by the entry
 * file's own schema, so the two can never differ; an approval is refused earlier, by name.
 */
const EntryPickSchema = z.looseObject({ reason: ReasonSchema }).transform((pick, ctx) => {
  const { reason, ...rest } = pick;
  const parsed = StepSchema.safeParse(rest);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      ctx.addIssue({ code: "custom", message: issue.message, path: issue.path });
    }
    return z.NEVER;
  }
  return { step: parsed.data, reason };
});

/**
 * A record whose keys are checked by the given key schema, with the key schema's own message: zod's own
 * record check says only "Invalid key". The record's size is limited too.
 */
function keyedRecord<V extends z.ZodType>(
  keys: z.ZodType<string>,
  value: V,
  max: number,
  name: string,
) {
  return z.record(z.string(), value).superRefine((record, ctx) => {
    for (const key of Object.keys(record)) {
      const checked = keys.safeParse(key);
      if (!checked.success) {
        ctx.addIssue({
          code: "custom",
          message: checked.error.issues[0]?.message ?? `${name}: a key is not valid`,
          path: [key],
        });
      }
    }
    if (Object.keys(record).length > max) {
      ctx.addIssue({ code: "custom", message: `${name}: at most ${max} ${name}`, path: [] });
    }
  });
}

const EMPTY_MESSAGE =
  "needs at least one pick: a picks file may hold elements, slots and entry steps, each with a reason";

const PicksSchema = z
  .strictObject({
    version: z.literal(1, { message: "version is 1" }),
    elements: keyedRecord(ElementIdSchema, ElementPickSchema, MAX_ELEMENTS, "elements").optional(),
    slots: keyedRecord(SlotNameSchema, SlotPickSchema, MAX_SLOTS, "slots").optional(),
    entry: z
      .array(EntryPickSchema)
      .max(MAX_ENTRY, { message: `entry is 0 to ${MAX_ENTRY} steps, each with a reason` })
      .optional(),
  })
  .superRefine((picks, ctx) => {
    const count =
      Object.keys(picks.elements ?? {}).length +
      Object.keys(picks.slots ?? {}).length +
      (picks.entry?.length ?? 0);
    if (count === 0) {
      ctx.addIssue({ code: "custom", message: EMPTY_MESSAGE, path: [] });
    }
  });

/** Refuses a confirmation word or an unsafe key at any level, before the schema reads the file. */
function refuseWords(file: string, parsed: ParsedFile): void {
  const walk = (node: unknown, at: readonly PropertyKey[]): void => {
    if (Array.isArray(node)) {
      for (const [index, item] of node.entries()) walk(item, [...at, index]);
      return;
    }
    if (typeof node !== "object" || node === null) return;
    for (const key of Object.keys(node)) {
      const here = [...at, key];
      if (CONFIRMATION_KEYS.has(key)) {
        throw new FileError({
          file,
          line: parsed.lineOf(here),
          message: `A pick cannot say ${key}: the tool checks it and the developer confirms it. Remove this line.`,
        });
      }
      if (UNSAFE_KEYS.has(key)) {
        throw new FileError({
          file,
          line: parsed.lineOf(here),
          message: `unknown id ${key}: a pick names only an element or a slot the map knows`,
        });
      }
      walk((node as Record<string, unknown>)[key], here);
    }
  };
  walk(parsed.data, []);
}

/** The picks of an agent's file text, checked the way the other files are. `file` only names it in a message. */
export function parsePicks(file: string, text: string): Picks {
  const parsed = parseStructured(file, text);
  if (parsed.data === null || parsed.data === undefined) {
    throw new FileError({
      file,
      line: 1,
      message:
        "An empty picks file: a picks file may hold elements, slots and entry steps, each with a reason",
    });
  }
  refuseWords(file, parsed);
  const data = validateFile(file, parsed, PicksSchema);
  const seen = new Set<string>();
  (data.entry ?? []).forEach((pick, index) => {
    if (seen.has(pick.step.id)) {
      throw new FileError({
        file,
        line: parsed.lineOf(["entry", index, "id"]),
        message: `The entry step ${pick.step.id} appears twice`,
      });
    }
    seen.add(pick.step.id);
  });
  return {
    elements: Object.entries(data.elements ?? {}).map(([id, pick]) => ({
      id,
      page: pick.page,
      find: pick.find,
      reason: pick.reason,
    })),
    slots: Object.entries(data.slots ?? {}).map(([name, pick]) => ({
      name,
      path: pick.path,
      reason: pick.reason,
    })),
    entry: (data.entry ?? []).map((pick) => ({
      step: {
        id: pick.step.id,
        kind: pick.step.kind,
        value: pick.step.value ?? null,
        language: pick.step.language ?? null,
        pages: pick.step.pages,
        expect: pick.step.expect,
        do: pick.step.do,
        approval: null,
      },
      reason: pick.reason,
    })),
  };
}

/** The picks of a file the user named. A missing file is an error here, unlike the entry file. */
export function loadPicks(file: string): Picks {
  let text: string;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch {
    throw new FileError({
      file,
      line: 0,
      message: "The picks file cannot be read: check the path the command was given",
    });
  }
  return parsePicks(file, text);
}
