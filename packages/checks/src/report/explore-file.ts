import { z } from "zod";
import type { EntryOutcome } from "../entry/act.js";
import type { EntryRefusal } from "../entry/safety.js";
import { ENTRY_KINDS } from "../entry/schema.js";
import { FileError } from "../files.js";
import { AppFindSchema, ElementIdSchema, FindSchema, PAGE_NAME, SLOT_NAME } from "../map/schema.js";
import { LANGUAGE_CODE, MODES, PLATFORMS, STAGES } from "../profile.js";
import { SCENARIO_ID } from "../run/scenario.js";
import type { Reason } from "../run/types.js";

/** The file an exploration writes beside its report; the name the errors give. */
export const EXPLORATION_FILE = "explore.json";

/** The kinds of page, in the classifier's priority order (research 5). */
export const PAGE_KINDS = [
  "sign_in",
  "checkout",
  "cart",
  "product",
  "category",
  "search",
  "home",
  "other",
] as const;
export type PageKind = (typeof PAGE_KINDS)[number];

/** Why a link was not followed. The order of the checks is in explore/addresses.ts. */
export const SKIP_REASONS = [
  "off_site",
  "action",
  "robots",
  "never",
  "variant",
  "kind_full",
  "budget",
  "time_cap",
  "file",
  "language",
] as const;
export type SkipReason = (typeof SKIP_REASONS)[number];

/** Fixed codes a walk may stop with: the run's reasons, so a walk shares the report's words. */
export const REASON_CODES = [
  "not_in_profile",
  "not_on_platform",
  "out_of_scope",
  "not_mapped",
  "page_not_reached",
  "blocked_by_safety",
  "blocked_by_wall",
  "time_cap",
  "element_not_found",
  "element_ambiguous",
  "guard_failed",
  "unreadable_value",
  "confirmed_absent",
  "zero_value",
  "not_supplied",
  "not_found_unconfirmed",
  "empty_shell",
  "evaluation_error",
  "step_failed",
  "not_settled",
  "partial_list",
] as const satisfies readonly Reason[];

/** Fixed codes only: a value the schema does not list is refused, so no store text can be written as a code. */
const WALL_KINDS = ["login", "bot", "otp"] as const;
const ORDERS = ["role", "after", "css"] as const;
const VERDICTS = ["chosen", "tie", "rejected"] as const;
/** Why a rejected candidate lost: the resolver's reasons, then the explorer's own. */
const CANDIDATE_WHY = [
  "element_ambiguous",
  "element_not_found",
  "wrong_kind",
  "look_alike",
  "needs_a_choice",
  "disabled",
  "lower_order",
] as const;
const NOT_LOOKED_FOR_WHY = ["interest", "cart_not_allowed"] as const;
const COMPARED = ["new", "same", "different"] as const;
const WALK_WHY = [
  "cart_not_allowed",
  "no_contact",
  "not_approved",
  "places_order",
  "time_cap",
] as const;
const FINDING_KINDS = [
  "unnamed_control",
  "price_in_picture",
  "in_frame",
  "covered",
  "links_not_links",
  "needs_a_choice",
] as const;
const STOPPED_BY = ["done", "budget", "time_cap", "wall", "error"] as const;
/** What an entry step did, and why it was refused: the words of entry/act.ts and entry/safety.ts, listed here as the file's. */
const ENTRY_OUTCOMES = [
  "done",
  "not_shown",
  "stale",
  "refused",
  "not_approved",
  "failed",
] as const satisfies readonly EntryOutcome[];
const ENTRY_REFUSALS = [
  "outside_cover",
  "words",
  "consent",
  "form",
  "off_site",
  "phase",
  "kind",
  "nameless",
  "gate",
] as const satisfies readonly EntryRefusal[];
/** The most entry records and cover records one exploration keeps; a visit past them is cut, as skipped links are. */
export const ENTRY_RECORDS_MAX = 200;
export const COVER_RECORDS_MAX = 200;
const SOURCES = ["kept", "option", "default"] as const;
const BACKEND_KINDS = ["test", "production"] as const;
const BACKEND_SCOPES = ["read_only", "full"] as const;

const GROUP = /^[a-z][a-z0-9_]*$/u;
const WHY_CODE = /^[a-z][a-z0-9_]*$/u;
const SCREENSHOT = /^evidence\/screenshot-\d+\.(?:jpg|png)$/u;
const SCREEN = /^evidence\/screen-\d+\.(?:jpg|png)$/u;

const IsoTime = z.iso.datetime({ message: "an ISO time such as 2026-12-10T09:00:00.000Z" });
const PageNumber = z.number().int().positive();
const Count = z.number().int().nonnegative();
const Words = z.string().min(1).max(200);
const ShortText = z.string().min(1).max(64);
/** Store text (a link name, a candidate's text, a page title): untrusted, and cut to 80 characters. */
const StoreText80 = z.string().max(80);
const Address = z.string().min(1).max(2048);
const JourneyId = z.string().regex(SCENARIO_ID, { message: "a journey id such as buy-one" });
const ScreenshotPath = z.string().regex(SCREENSHOT, {
  message: "a path such as evidence/screenshot-1.jpg or evidence/screenshot-1.png",
});
const ScreenPath = z.string().regex(SCREEN, {
  message: "a path such as evidence/screen-1.jpg or evidence/screen-1.png",
});
/** A web find (css, or a role with a name) or an app find (an id, a text, or a role with a name); both are kept as written. */
const CandidateFindSchema = z.union([FindSchema, AppFindSchema]);

/** A preference as used, with where its value came from: kept from the config, a command-line option, or the default. */
function sourced<T extends z.ZodType>(value: T) {
  return z.object({ value, source: z.enum(SOURCES) }).strict();
}

const PreferencesSchema = z
  .object({
    interests: sourced(z.array(z.string().regex(GROUP, { message: "a rule group id" }))),
    languages: sourced(z.array(z.string().regex(LANGUAGE_CODE, { message: "a language code" }))),
    cart: sourced(z.enum(["yes", "no"])),
    pages: sourced(z.number().int().min(1).max(200)),
    per_kind: sourced(z.number().int().min(1).max(20)),
    max_minutes: sourced(z.number().int().min(1).max(60)),
    first: sourced(z.array(z.string().min(1).max(500)).max(20)),
    never: sourced(z.array(z.string().min(1).max(300)).max(50)),
  })
  .strict();

/** The app backend, as an app report states it (spec 006). Absent on a web exploration. */
const BackendSchema = z
  .object({
    url: z.string().min(1).max(300),
    confirmedNotProduction: z.string().max(64),
    signedIn: z.boolean(),
    kind: z.enum(BACKEND_KINDS).optional(),
    scope: z.enum(BACKEND_SCOPES).optional(),
    confirmedProduction: z.string().max(64).optional(),
  })
  .strict();

const PageFoundSchema = z
  .object({
    n: PageNumber,
    address: Address,
    kind: z.enum(PAGE_KINDS),
    language: z.string().min(1).max(35),
    hints: z.array(Words),
    title: StoreText80,
    screen: ScreenPath.nullable(),
    wall: z.enum(WALL_KINDS).nullable(),
    /** A cover stayed over the page after the entry steps (spec 010). Only ever true; absent otherwise. */
    covered: z.literal(true).optional(),
  })
  .strict();

const StepName = z.string().min(1).max(60);
/** An entry step's record, as entry/act.ts makes it; the names are the ones the act makes. */
const EntryRecordSchema = z
  .object({
    scenario: z.string().min(1).max(60).nullable(),
    step: Count.nullable(),
    page: z.string().regex(PAGE_NAME, { message: "a page is one lower-case word" }).nullable(),
    id: StepName,
    kind: z.enum(ENTRY_KINDS),
    value: z.string().max(200).nullable(),
    outcome: z.enum(ENTRY_OUTCOMES),
    reason: z.enum(ENTRY_REFUSALS).optional(),
    control: StoreText80.optional(),
    uncertain: z.literal(true).optional(),
  })
  .strict();

/** A cover the look pass met: where it was, the photo of it and the step that closed it, with the page's number. */
const CoverRecordSchema = z
  .object({
    n: PageNumber,
    scenario: z.string().min(1).max(60).nullable(),
    step: Count.nullable(),
    page: z.string().regex(PAGE_NAME, { message: "a page is one lower-case word" }).nullable(),
    extent: z.enum(["page", "element"]),
    element: ElementIdSchema.nullable(),
    inFrame: z.boolean(),
    photo: ScreenshotPath.nullable(),
    handledBy: StepName.nullable(),
    returned: z.boolean(),
  })
  .strict();

const CandidateSchema = z
  .object({
    id: z.string().regex(/^c\d+$/u, { message: "a candidate id such as c1" }),
    page: PageNumber,
    page_name: z.string().regex(PAGE_NAME, { message: "a page is one lower-case word" }),
    find: CandidateFindSchema,
    order: z.enum(ORDERS),
    text: StoreText80,
    /** Null for a candidate beyond the photo limit of its element (three per element). */
    photo: ScreenshotPath.nullable(),
    hints: z.array(Words),
    verdict: z.enum(VERDICTS),
    why: z.enum(CANDIDATE_WHY).nullable(),
  })
  .strict()
  .superRefine((candidate, ctx) => {
    if (candidate.verdict === "rejected" && candidate.why === null) {
      ctx.addIssue({
        code: "custom",
        message: "a rejected candidate says why it lost",
        path: ["why"],
      });
    }
  });

/** The fields every status has; the status decides which more there are. */
const ElementBase = {
  element: ElementIdSchema,
  compared: z.enum(COMPARED).optional(),
  chosen: CandidateSchema.nullable(),
  others: z.array(CandidateSchema),
};

const ElementResultSchema = z.discriminatedUnion("status", [
  z.object({ ...ElementBase, status: z.literal("proposed") }).strict(),
  z.object({ ...ElementBase, status: z.literal("tie") }).strict(),
  z
    .object({
      ...ElementBase,
      status: z.literal("not_found"),
      looked_on: z.array(PageNumber),
      looked_for: z.array(Words),
    })
    .strict(),
  z
    .object({
      ...ElementBase,
      status: z.literal("not_looked_for"),
      why: z.enum(NOT_LOOKED_FOR_WHY),
    })
    .strict(),
  z.object({ ...ElementBase, status: z.literal("not_reached") }).strict(),
]);

const JourneyWalkSchema = z
  .object({
    journey: JourneyId,
    walked: z.boolean(),
    why_not: z.enum(WALK_WHY).nullable(),
    /** Each is a StepRecord of the run; its shape is not checked here. */
    steps: z.array(z.unknown()),
    stopped_at: z
      .object({ step: Count, reason: z.enum(REASON_CODES) })
      .strict()
      .nullable(),
    used_proposed: z.array(ElementIdSchema),
  })
  .strict();

const StoreFindingSchema = z
  .object({
    kind: z.enum(FINDING_KINDS),
    page: PageNumber,
    text: StoreText80,
    photo: ScreenshotPath.optional(),
  })
  .strict();

const SkippedSchema = z
  .object({
    counts: z.partialRecord(z.enum(SKIP_REASONS), Count),
    first: z.array(z.object({ address: Address, reason: z.enum(SKIP_REASONS) }).strict()).max(50),
  })
  .strict();

const PressesSchema = z
  .object({
    open: Count,
    search: Count,
    sort: Count,
    add_to_cart: Count,
    checkout: Count,
    fill_contact: Count,
  })
  .strict();

const SlotName = z.string().regex(SLOT_NAME, { message: "a lower-case name such as product" });
/** Same rule as a map's slot value: a path or a few words, no control characters. */
const SlotValue = z
  .string()
  .min(1)
  .max(300)
  .regex(/^[^\p{Cc}]+$/u, { message: "no control characters" });

const JourneysSchema = z
  .object({
    proposed: z.array(JourneyId),
    not_proposed: z.array(
      z
        .object({
          id: JourneyId,
          why: z
            .string()
            .max(64)
            .regex(WHY_CODE, { message: "a lower-case code such as not_supplied" }),
        })
        .strict(),
    ),
  })
  .strict();

/** The whole of `meyar-explore/explore.json`, version 1. Strict: a field not listed here is an error. */
export const ExplorationSchema = z
  .object({
    version: z.literal(1),
    /** The untrusted notice the outline uses, so an agent reads the page as data. */
    notice: z.string().min(1).max(1000),
    meyar: z.object({ version: ShortText }).strict(),
    started: IsoTime,
    finished: IsoTime,
    store: z.string().min(1).max(300),
    platform: z.enum(PLATFORMS),
    mode: z.enum(MODES).nullable(),
    stage: z.enum(STAGES).nullable(),
    pack: z.object({ id: ShortText, version: ShortText }).strict(),
    preferences: PreferencesSchema,
    backend: BackendSchema.optional(),
    pages: z.array(PageFoundSchema).max(200),
    skipped: SkippedSchema,
    walks: z.array(JourneyWalkSchema),
    presses: PressesSchema,
    elements: z.array(ElementResultSchema),
    slots: z.record(SlotName, SlotValue),
    journeys: JourneysSchema,
    findings: z.array(StoreFindingSchema),
    stopped_by: z.enum(STOPPED_BY),
    // The kinds the pack's hints know that no page was opened for (spec 010, T039). Optional: older files lack it.
    kinds_not_reached: z.array(z.enum(PAGE_KINDS)).max(PAGE_KINDS.length).optional(),
    // The entry steps and covers of the look pass (spec 010, T050). Absent when there are none: older files lack them.
    entry: z.array(EntryRecordSchema).max(ENTRY_RECORDS_MAX).optional(),
    covers: z.array(CoverRecordSchema).max(COVER_RECORDS_MAX).optional(),
  })
  .strict();

export type Exploration = z.infer<typeof ExplorationSchema>;
export type PageFound = z.infer<typeof PageFoundSchema>;
export type ElementResult = z.infer<typeof ElementResultSchema>;
export type ElementStatus = ElementResult["status"];
export type Candidate = z.infer<typeof CandidateSchema>;
export type JourneyWalk = z.infer<typeof JourneyWalkSchema>;
export type StoreFinding = z.infer<typeof StoreFindingSchema>;
export type ExplorePreferences = z.infer<typeof PreferencesSchema>;

/** Reads an exploration's `explore.json` text. Throws a FileError that names the first field that is wrong. */
export function parseExplorationFile(text: string): Exploration {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new FileError({
      file: EXPLORATION_FILE,
      line: 0,
      message: "The exploration file is not valid JSON",
    });
  }
  const parsed = ExplorationSchema.safeParse(data);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const path = issue === undefined ? [] : issue.path.map(String);
    const where = path.length === 0 ? "" : `${path.join(".")}: `;
    throw new FileError({
      file: EXPLORATION_FILE,
      line: 0,
      message: `${where}${issue?.message ?? "not an exploration file"}`,
    });
  }
  return parsed.data;
}
