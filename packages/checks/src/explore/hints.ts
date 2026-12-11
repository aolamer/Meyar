import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { FileError, type ParsedFile, parseStructured } from "../files.js";
import { ElementIdSchema } from "../map/schema.js";
import { PAGELESS_TYPES } from "../measure.js";
import type { ElementDefinition } from "../pack/schema.js";
import type { ScenarioTemplate } from "../scenarios/template.js";

/** The page kinds the explorer knows; the engine fixes them, and each page gets one of them. */
export const PAGE_KINDS = [
  "home",
  "category",
  "product",
  "search",
  "cart",
  "checkout",
  "sign_in",
] as const;

export type PageKind = (typeof PAGE_KINDS)[number];

const PAGE_NAME = /^[a-z][a-z0-9_]*$/u;
const WORD = z.string().min(1).max(100);
const PATH = z
  .string()
  .max(200)
  .regex(/^\/\S*$/u, { message: "a path that starts with /, such as /product/" });

/** A type a page declares about itself: a schema.org type in its JSON-LD, or its `og:type`, such as product. */
const DECLARED = z
  .string()
  .min(1)
  .max(60)
  .regex(/^[A-Za-z][\w.:-]*$/u, { message: "a type such as product or Product" });

/**
 * What tells a kind apart when the address matches none of its paths: the page's own content (W1, research 5).
 * At least one of has, min_prices and declares; every hint given must hold. declares_none only narrows: a page that
 * declares one of its types is never this kind by its content.
 */
const ContentHintSchema = z
  .object({
    has: z.array(ElementIdSchema).min(1).max(10).optional(),
    min_prices: z.number().int().min(1).optional(),
    declares: z.array(DECLARED).min(1).max(10).optional(),
    declares_none: z.array(DECLARED).min(1).max(10).optional(),
  })
  .strict()
  .refine(
    (hint) =>
      hint.has !== undefined || hint.min_prices !== undefined || hint.declares !== undefined,
    { message: "by_content needs at least one of has, min_prices or declares" },
  );

const PageHintSchema = z
  .object({
    paths: z.array(PATH).min(1).max(20).optional(),
    has: z.array(ElementIdSchema).min(1).max(10).optional(),
    min_prices: z.number().int().min(1).optional(),
    words: z.array(WORD).min(1).max(30).optional(),
    by_content: ContentHintSchema.optional(),
  })
  .strict();

const ElementHintSchema = z
  .object({
    page: z.string().regex(PAGE_NAME, {
      message: "a page kind such as product, or a step page name such as results",
    }),
    words: z.array(WORD).min(1).max(30).optional(),
  })
  .strict();

/** The shape of a pack's explore.yaml as written. Strict: a key the explorer does not know is an error. */
export const ExploreHintsFileSchema = z
  .object({
    version: z.literal(1),
    pages: z
      .object({
        home: PageHintSchema.optional(),
        category: PageHintSchema.optional(),
        product: PageHintSchema.optional(),
        search: PageHintSchema.optional(),
        cart: PageHintSchema.optional(),
        checkout: PageHintSchema.optional(),
        sign_in: PageHintSchema.optional(),
      })
      .strict(),
    elements: z.record(ElementIdSchema, ElementHintSchema),
    variant_params: z
      .array(z.string().regex(/^[a-z][a-z_]*$/u))
      .max(30)
      .optional(),
    never_follow: z.array(WORD).max(50).optional(),
    stop_words: z.array(z.string().min(1).max(50)).max(100).optional(),
  })
  .strict();

export type ExploreHintsFile = z.infer<typeof ExploreHintsFileSchema>;

/** What a page of a kind holds when its address matches none of the kind's paths; null when the kind needs its paths. */
export interface ContentHint {
  readonly has: readonly string[];
  readonly minPrices: number | null;
  /** Declared types, in lower case; one of them must be declared by the page. */
  readonly declares: readonly string[];
  /** Declared types, in lower case; a page that declares one of them is not this kind by its content. */
  readonly declaresNone: readonly string[];
}

/** What a page of one kind looks like: its address patterns, the elements it must hold, and its words. */
export interface PageHint {
  readonly paths: readonly string[];
  readonly has: readonly string[];
  readonly minPrices: number | null;
  readonly words: readonly string[];
  readonly byContent: ContentHint | null;
}

/** Where an element is looked for: on the page of this kind or of this step name, with extra words. */
export interface ElementHint {
  readonly page: string;
  readonly words: readonly string[];
}

/** A pack's explore.yaml, loaded and checked against its elements.yaml and its templates. */
export interface ExploreHints {
  readonly pages: Readonly<Partial<Record<PageKind, PageHint>>>;
  readonly elements: ReadonlyMap<string, ElementHint>;
  readonly variantParams: readonly string[];
  readonly neverFollow: readonly string[];
  readonly stopWords: readonly string[];
}

function isPageKind(text: string): text is PageKind {
  return (PAGE_KINDS as readonly string[]).includes(text);
}

/** The line where a key is written, found from its text; `fallback` when the text does not show it. */
function lineOfKey(text: string, key: string, fallback: number): number {
  if (key === "") return fallback;
  for (const [index, line] of text.split("\n").entries()) {
    if (line.trimStart().startsWith(`${key}:`)) return index + 1;
  }
  return fallback;
}

/** Validates the parsed file; the first problem names its path, and its line is where the key or value is. */
function validateShape(file: string, text: string, parsed: ParsedFile): ExploreHintsFile {
  const result = ExploreHintsFileSchema.safeParse(parsed.data);
  if (result.success) return result.data;
  const issue = result.error.issues[0];
  if (issue === undefined) throw new FileError({ file, line: 1, message: "Invalid" });
  const where = issue.path.length === 0 ? "" : `${issue.path.join(".")}: `;
  const parent = parsed.lineOf(issue.path);
  const line =
    issue.code === "unrecognized_keys" ? lineOfKey(text, issue.keys[0] ?? "", parent) : parent;
  throw new FileError({ file, line, message: `${where}${issue.message}` });
}

/**
 * Loads a pack's explore.yaml, or returns null when the pack has none. Every element of the elements
 * file except the links needs an entry; every entry's page is a page kind or a step page of a template.
 * A problem throws a FileError that names the file and the line.
 */
export function loadExploreHints(
  dir: string,
  elements: ReadonlyMap<string, ElementDefinition>,
  templates: readonly ScenarioTemplate[],
): ExploreHints | null {
  const file = path.join(dir, "explore.yaml");
  if (!fs.existsSync(file)) return null;
  let text: string;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch {
    throw new FileError({ file, line: 0, message: "The file cannot be read" });
  }
  const parsed = parseStructured(file, text);
  const data = validateShape(file, text, parsed);
  const fail = (line: number, message: string): never => {
    throw new FileError({ file, line, message });
  };

  const entries = new Map(Object.entries(data.elements));
  const stepPages = new Set(
    templates
      .flatMap((template) => template.steps.map((step) => step.page))
      .filter((page): page is string => page !== null),
  );
  for (const id of entries.keys()) {
    if (elements.has(id)) continue;
    const line = lineOfKey(text, id, parsed.lineOf(["elements"]));
    fail(line, `${id} is not defined in elements.yaml`);
  }
  for (const [id, definition] of elements) {
    if (PAGELESS_TYPES.has(definition.type) || entries.has(id)) continue;
    const message = `${id} has no entry; every element of elements.yaml needs one, except links and signals`;
    fail(lineOfKey(text, "elements", 1), message);
  }
  const allowed = [...PAGE_KINDS, ...stepPages].join(", ");
  for (const [id, hint] of entries) {
    if (isPageKind(hint.page) || stepPages.has(hint.page)) continue;
    fail(
      parsed.lineOf(["elements", id, "page"]),
      `${id} is on the page ${hint.page}, which is not a page kind or a step page (${allowed})`,
    );
  }
  for (const kind of PAGE_KINDS) {
    const lists: [readonly (string | number)[], readonly string[]][] = [
      [["pages", kind, "has"], data.pages[kind]?.has ?? []],
      [["pages", kind, "by_content", "has"], data.pages[kind]?.by_content?.has ?? []],
    ];
    for (const [where, has] of lists) {
      for (const [index, name] of has.entries()) {
        const line = parsed.lineOf([...where, index]);
        if (!elements.has(name)) fail(line, `${name} is not defined in elements.yaml`);
        const page = entries.get(name)?.page ?? "not given";
        if (page !== kind) {
          fail(line, `${name} is not an element of the ${kind} page (its page is ${page})`);
        }
      }
    }
  }

  const pages: Partial<Record<PageKind, PageHint>> = {};
  for (const kind of PAGE_KINDS) {
    const hint = data.pages[kind];
    if (hint === undefined) continue;
    pages[kind] = {
      paths: hint.paths ?? [],
      has: hint.has ?? [],
      minPrices: hint.min_prices ?? null,
      words: hint.words ?? [],
      byContent:
        hint.by_content === undefined
          ? null
          : {
              has: hint.by_content.has ?? [],
              minPrices: hint.by_content.min_prices ?? null,
              declares: (hint.by_content.declares ?? []).map((type) => type.toLowerCase()),
              declaresNone: (hint.by_content.declares_none ?? []).map((type) => type.toLowerCase()),
            },
    };
  }
  const hints = new Map<string, ElementHint>();
  for (const [id, hint] of entries) hints.set(id, { page: hint.page, words: hint.words ?? [] });
  return {
    pages,
    elements: hints,
    variantParams: data.variant_params ?? [],
    neverFollow: data.never_follow ?? [],
    stopWords: data.stop_words ?? [],
  };
}
