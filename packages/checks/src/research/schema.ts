import { z } from "zod";
import { READ_ENTRY_IDS } from "./read-list.js";
import { ENDED_BECAUSE, RESEARCH_PAGE_KINDS, WALL_KINDS } from "./text.js";

/*
 * The strict shapes of the two research files (spec 009, contracts/report.md). Every object is
 * `.strict()`, so a key outside these lists makes the file invalid; the report holds no verdict, and
 * `FORBIDDEN_KEYS` with `findForbiddenKey` back that up for any value, schema-shaped or not.
 */

export const RESEARCH_FILE = "research.json";
export const STORIES_FILE = "research-stories.json";
/** The agent route's worklist, written in the visit folder when `--stories` runs with `interface: agent`. */
export const RESEARCH_WORKLIST_FILE = "research-worklist.json";

const IsoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/u, { message: "a date such as 2026-12-05" });
const IsoTime = z.iso.datetime({ message: "an ISO time such as 2026-12-10T09:00:00.000Z" });
const Count = z.number().int().nonnegative();
const Address = z.string().min(1).max(2048);
const PageId = z.string().regex(/^p\d+$/u, { message: "a page id such as p1" });

/** The user agent names the tool, never the project under test: it ends in ` Meyar/<version>`. */
const USER_AGENT_TAIL = / Meyar\/\S+$/u;

const LabelSchema = z.object({ en: z.string().min(1), ar: z.string().min(1) }).strict();

/** The robots answers as the report spells them: an unreadable file is `unreadable`, not `unreachable`. */
const HostSchema = z
  .object({
    host: z.string().min(1),
    robots: z.enum(["found", "missing", "unreadable"]),
    pages: Count,
  })
  .strict();

// The last three came with spec 011: a file written before it has none.
const RefusalsSchema = z
  .object({
    not_get: Count,
    not_public: Count,
    off_scope: Count,
    read_cap: Count.optional(),
    body_unreadable: Count.optional(),
    bypassed: Count.optional(),
  })
  .strict();

/** A read `POST` that was let out: where, and which entry of the read list took it; never its content. */
const ReadPostSchema = z
  .object({ host: z.string().min(1), path: z.string().min(1), entry: z.enum(READ_ENTRY_IDS) })
  .strict();

/** Why a link was not followed, by the counts of the contract; the skipped list uses the same words. */
const LINK_SKIP_REASONS = [
  "off_site",
  "robots",
  "variant",
  "action",
  "file",
  "never",
  "budget",
] as const;

const LinksOutSchema = z
  .object({
    off_site: Count,
    robots: Count,
    variant: Count,
    action: Count,
    file: Count,
    never: Count,
    budget: Count,
  })
  .strict();

const WallSchema = z
  .object({ kind: z.enum(WALL_KINDS), page: PageId, host: z.string().min(1) })
  .strict();

const OwnCallSchema = z.object({ host: z.string().min(1), path: z.string().min(1) }).strict();

const PageSchema = z
  .object({
    id: PageId,
    address: Address,
    host: z.string().min(1),
    kind: z.enum(RESEARCH_PAGE_KINDS),
    kind_basis: z.string(),
    steps_from_start: Count,
    links_to: z.array(PageId),
    links_out: LinksOutSchema,
    wall: WallSchema.nullable(),
    refused_requests: RefusalsSchema,
    tracking: z.array(z.string()),
    // At most fifty first-party calls per page; the writer counts the rest elsewhere.
    own_calls: z.array(OwnCallSchema).max(50),
    read_posts: z.array(ReadPostSchema).max(50).optional(),
    read_posts_more: Count.optional(),
    consent: z
      .object({
        seen: z.boolean(),
        // Button labels are site text: short, escaped, never longer than forty characters.
        buttons: z.array(z.string().max(40)),
      })
      .strict(),
    picture: z.string().nullable(),
    title: z.string().max(120),
  })
  .strict();

/** One row per page kind; `unknown` is never a row, so the reach kinds leave it out. */
const ReachSchema = z
  .object({
    kind: z.enum(RESEARCH_PAGE_KINDS).exclude(["unknown"]),
    reached: z.boolean(),
    first_page: PageId.nullable(),
    steps: Count,
  })
  .strict();

const SkippedLinkSchema = z
  .object({
    from: PageId,
    address: Address,
    reason: z.enum(LINK_SKIP_REASONS),
    via: z.enum(["link", "redirect"]),
  })
  .strict();

const StoriesRefSchema = z.object({ file: z.literal(STORIES_FILE), label: LabelSchema }).strict();

const ResearchFileObject = z
  .object({
    schema: z.literal(1),
    tool_version: z.string().min(1),
    label: LabelSchema,
    profile: z.string().nullable(),
    own_site_hint: z.boolean(),
    user_agent: z.string().regex(USER_AGENT_TAIL, {
      message: "the user agent ends in ` Meyar/<version>`",
    }),
    address: Address,
    host: z.string().min(1),
    scope: z.object({ domain: z.string().min(1), shared_platform: z.boolean() }).strict(),
    confirmation: z.object({ date: IsoDate, valid_until: IsoDate }).strict(),
    started: IsoTime,
    ended: IsoTime,
    ended_because: z.enum(ENDED_BECAUSE),
    budgets: z
      .object({
        pages: Count,
        minutes: Count,
        pause_ms: Count,
        page_timeout_ms: Count,
        ceilings: z.object({ pages: Count, minutes: Count }).strict(),
      })
      .strict(),
    pictures: z.enum(["kept", "deleted"]),
    hosts: z.array(HostSchema),
    subresource_hosts: z.array(z.string().min(1)),
    pages: z.array(PageSchema),
    reach: z.array(ReachSchema),
    walls: z.array(WallSchema),
    // The skipped list is capped as the explorer's is; the rest is only the count.
    skipped: z.object({ kept: z.array(SkippedLinkSchema).max(50), total: Count }).strict(),
    refused_requests: RefusalsSchema,
    stories: StoriesRefSchema.nullable(),
    /** What the visit allowed of read `POST`s and how many it sent. */
    read_posts: z
      .object({ allowed: z.boolean(), per_page: Count, per_visit: Count, sent: Count })
      .strict()
      .optional(),
    /** Every connection was checked by the egress point when it was made. */
    egress: z.literal("checked").optional(),
  })
  .strict();

// The inferred type of the object, exported so callers can name it; the annotated export below keeps
// the published constant's type honest. (Inferring from the annotated constant itself would be circular.)
export type ResearchFile = z.infer<typeof ResearchFileObject>;
export const ResearchFileSchema: z.ZodType<ResearchFile> = ResearchFileObject;

const StoriesFileObject = z
  .object({
    schema: z.literal(1),
    label: LabelSchema,
    model: z.string().min(1),
    instructions_sha256: z.string().min(1),
    pictures_sent: Count,
    items: z.array(
      z
        .object({
          id: z.string().min(1),
          kind: z.enum(["story", "observation"]),
          page: PageId,
          // A story is the model's own text, shown plain and cut at four hundred characters.
          text: z.string().max(400),
        })
        .strict(),
    ),
  })
  .strict();

export type StoriesFile = z.infer<typeof StoriesFileObject>;
export const StoriesFileSchema: z.ZodType<StoriesFile> = StoriesFileObject;

/** Key names that would turn the report into a verdict; none of them may appear at any depth. */
export const FORBIDDEN_KEYS = [
  "pass",
  "fail",
  "score",
  "grade",
  "rank",
  "results",
  "verdict",
  "failures",
  "passed",
  "failed",
] as const satisfies readonly string[];

const FORBIDDEN = new Set<string>(FORBIDDEN_KEYS);

function scan(value: unknown, path: string, seen: WeakSet<object>): string | null {
  if (value === null || typeof value !== "object") return null;
  // A repeated object (a cycle, or the same node twice) was already scanned at its first place.
  if (seen.has(value)) return null;
  seen.add(value);
  if (Array.isArray(value)) {
    for (const [index, item] of value.entries()) {
      const found = scan(item, `${path}[${index}]`, seen);
      if (found !== null) return found;
    }
    return null;
  }
  for (const [key, member] of Object.entries(value)) {
    const here = path === "" ? key : `${path}.${key}`;
    if (FORBIDDEN.has(key)) return here;
    const found = scan(member, here, seen);
    if (found !== null) return found;
  }
  return null;
}

/** Deep scan: returns the path of the first object key (at any depth) that is in FORBIDDEN_KEYS, or null. */
export function findForbiddenKey(value: unknown): string | null {
  return scan(value, "", new WeakSet());
}
