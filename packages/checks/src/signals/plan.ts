import fs from "node:fs";
import { z } from "zod";
import { closestNames } from "../closest.js";
import { PAGE_KINDS } from "../explore/hints.js";
import { type Expr, ExpressionError, namesIn, parseExpression } from "../expr/expr.js";
import { FileError, type ParsedFile, parseStructured } from "../files.js";
import type { MeyarMap } from "../map/schema.js";
import type { LoadedPack } from "../pack/load.js";
import { AppliesToSchema, toAppliesTo } from "../pack/schema.js";
import type { AppliesTo, Platform } from "../profile.js";
import { approvalStatus, landingPageOf, type Scenario } from "../run/scenario.js";
import { TrackingPackFileSchema } from "./endpoints.js";
import { identifyingNames, isIdentifying, MAX_VALUE_LENGTH } from "./identifying.js";
import { GA4_DOCUMENTED_NAMES } from "./parsers/ga4.js";
import type { TrackingEndpoint } from "./types.js";

/**
 * validateFile, except that an unknown key of a chain is reported on its own line: the schema names the object that
 * holds it, and a chain is long enough that the line of the object alone would not show the misspelt key (T078).
 */
function validatePlanFile(file: string, parsed: ParsedFile): z.infer<typeof TrackingPlanSchema> {
  const result = TrackingPlanSchema.safeParse(parsed.data);
  if (result.success) return result.data;
  const issue = result.error.issues[0];
  const path = issue?.path ?? [];
  // Only a chain's key gets its own line; an event's unknown key keeps the line of the event, as it did in 0.3.3.
  const unknown =
    issue?.code === "unrecognized_keys" && path[0] === "chains" ? issue.keys[0] : undefined;
  const at = path.length === 0 ? "" : `${path.join(".")}: `;
  throw new FileError({
    file,
    line: parsed.lineOf(unknown === undefined ? path : [...path, unknown]),
    message: `${at}${issue?.message ?? "Invalid"}`,
  });
}

/**
 * The tracking plan, `meyar.tracking.yaml` (spec 008, contracts/tracking-plan.md). The martech
 * expert's file: it says which events a store must send, with which parameters. This module reads
 * it, checks it against the pack and the journeys, and says which events the run can reach. It
 * presses nothing and sends nothing.
 */

/**
 * The step kinds an event may name in `on.step`. `consent` is accepted now; the engine builds it later.
 * `place_order` is the order's step: only an order test (spec 010, T099) reaches it, a plain run never does.
 */
export const STEP_KINDS = [
  "open",
  "search",
  "sort",
  "add_to_cart",
  "checkout",
  "consent",
  "fill_contact",
  "open_item",
  "choose",
  "press",
  "open_cart",
  "set_quantity",
  "remove_from_cart",
  "apply_coupon",
  "switch_language",
  "back",
  "place_order",
] as const;
export type StepKind = (typeof STEP_KINDS)[number];

/** An event id: lower-case words joined by hyphens. The result id is `tracking.<id>`. */
const PLAN_ID = /^[a-z][a-z0-9-]*$/u;
/** A platform name or an endpoint id: lower-case words joined by underscores. */
const NAME = /^[a-z][a-z0-9_]*$/u;
/** A page is one lower-case word, as in the map and in a scenario. */
const PAGE = /^[a-z][a-z0-9_]*$/u;
const MAX_PARAMS = 30;
const MAX_PLAN_ENDPOINTS = 20;
const MAX_EVENTS = 300;

/**
 * An expression as written, checked to parse here. Names are checked against the pack later, in
 * validatePlan, because the schema does not know the pack.
 */
const ExpressionText = z
  .string()
  .min(1)
  .max(300)
  .superRefine((text, ctx) => {
    try {
      parseExpression(text);
    } catch (error) {
      const detail =
        error instanceof ExpressionError
          ? `${error.message} (at character ${error.offset + 1})`
          : "Invalid";
      ctx.addIssue({ code: "custom", message: `not a valid expression: ${detail}` });
    }
  });

/** A pattern must compile as a Unicode regular expression without flags. */
const PatternText = z
  .string()
  .min(1)
  .max(200)
  .superRefine((text, ctx) => {
    try {
      new RegExp(text, "u");
    } catch {
      ctx.addIssue({ code: "custom", message: "not a valid regular expression" });
    }
  });

/**
 * What a field of a product may hold: the expectations a parameter takes, without the three that
 * compare with an element or constant of the pack (T076).
 */
const FieldExpectationInput = z.union([
  z.literal("present"),
  z.string().max(MAX_VALUE_LENGTH),
  z.number().finite(),
  z.object({ type: z.enum(["number", "string", "list"]) }).strict(),
  z.object({ pattern: PatternText }).strict(),
]);

const MAX_PRODUCT_FIELDS = 20;

/**
 * `items` (or `contents` for Meta) with an `each` block: every product of the event must hold the
 * fields, or with `any: true` at least one must (T076).
 */
const ProductBlockInput = z
  .object({
    each: z
      .record(z.string().min(1).max(100), FieldExpectationInput)
      .refine((fields) => Object.keys(fields).length >= 1, {
        message: "at least one field",
      })
      .refine((fields) => Object.keys(fields).length <= MAX_PRODUCT_FIELDS, {
        message: `at most ${MAX_PRODUCT_FIELDS} fields`,
      }),
    any: z.literal(true).optional(),
  })
  .strict();

/** What a parameter must look like, as written. Read into an Expectation below. */
const ExpectationInput = z.union([
  z.literal("present"),
  z.string().max(MAX_VALUE_LENGTH),
  z.number().finite(),
  z.object({ type: z.enum(["number", "string", "list"]) }).strict(),
  z.object({ pattern: PatternText }).strict(),
  z.object({ equals: ExpressionText, within: z.number().finite().nonnegative() }).strict(),
  z.object({ at_least: ExpressionText }).strict(),
  z.object({ at_most: ExpressionText }).strict(),
  ProductBlockInput,
]);

/**
 * One expectation of a field of a product, or of a parameter that takes no pack name. The string
 * `present` is presence; any other string is a text value. The judge never has to guess what was written.
 */
export type FieldExpectation =
  | { readonly kind: "present" }
  | { readonly kind: "text"; readonly value: string }
  | { readonly kind: "number"; readonly value: number }
  | { readonly kind: "type"; readonly type: "number" | "string" | "list" }
  | { readonly kind: "pattern"; readonly pattern: string };

/** One parameter expectation, tagged by kind (T076 adds `products`, the `each` block). */
export type Expectation =
  | FieldExpectation
  | { readonly kind: "equals"; readonly expr: Expr; readonly within: number }
  | { readonly kind: "at_least"; readonly expr: Expr }
  | { readonly kind: "at_most"; readonly expr: Expr }
  | {
      readonly kind: "products";
      readonly each: Readonly<Record<string, FieldExpectation>>;
      readonly any: boolean;
    };

function toFieldExpectation(value: z.infer<typeof FieldExpectationInput>): FieldExpectation {
  if (value === "present") return { kind: "present" };
  if (typeof value === "string") return { kind: "text", value };
  if (typeof value === "number") return { kind: "number", value };
  if ("type" in value) return { kind: "type", type: value.type };
  return { kind: "pattern", pattern: value.pattern };
}

function toExpectation(value: z.infer<typeof ExpectationInput>): Expectation {
  if (value === "present") return { kind: "present" };
  if (typeof value === "string") return { kind: "text", value };
  if (typeof value === "number") return { kind: "number", value };
  if ("each" in value) {
    return {
      kind: "products",
      each: Object.fromEntries(
        Object.entries(value.each).map(([field, raw]) => [field, toFieldExpectation(raw)]),
      ),
      any: value.any === true,
    };
  }
  if ("type" in value) return { kind: "type", type: value.type };
  if ("pattern" in value) return { kind: "pattern", pattern: value.pattern };
  if ("equals" in value) {
    return { kind: "equals", expr: parseExpression(value.equals), within: value.within };
  }
  if ("at_least" in value) return { kind: "at_least", expr: parseExpression(value.at_least) };
  return { kind: "at_most", expr: parseExpression(value.at_most) };
}

const OnSchema = z.union([
  z
    .object({
      page: z.string().regex(PAGE, { message: "one lower-case word, such as checkout" }),
      step: z.enum(STEP_KINDS).optional(),
    })
    .strict(),
  z.object({ step: z.enum(STEP_KINDS) }).strict(),
]);

/** A plan endpoint takes the pack's endpoint shape, so one definition is checked in one place. */
const PlanEndpointSchema = TrackingPackFileSchema.shape.endpoints.unwrap().element;

const TitleSchema = z
  .object({
    ar: z.string().min(1).max(300),
    en: z.string().min(1).max(300),
  })
  .strict();

const EventSchema = z
  .object({
    id: z
      .string()
      .regex(PLAN_ID, { message: "lower-case words joined by hyphens, such as ga4-add-to-cart" }),
    platform: z.string().regex(NAME, { message: "a platform name such as ga4" }).optional(),
    endpoint: z.string().regex(NAME, { message: "an endpoint id of this plan" }).optional(),
    name: z.string().min(1).max(100),
    on: OnSchema,
    params: z
      .record(z.string().min(1).max(100), ExpectationInput)
      .refine((params) => Object.keys(params).length <= MAX_PARAMS, {
        message: `at most ${MAX_PARAMS} parameters`,
      })
      .optional(),
    times: z.union([z.literal("once"), z.number().int().min(1).max(10)]).optional(),
    consent: z.enum(["after", "any"]).optional(),
    server_side: z.literal(true).optional(),
    severity: z.enum(["advice", "blocker"]).optional(),
    applies_to: AppliesToSchema.optional(),
    title: TitleSchema.optional(),
  })
  .strict()
  .superRefine((event, ctx) => {
    if ((event.platform === undefined) === (event.endpoint === undefined)) {
      ctx.addIssue({
        code: "custom",
        message: "give exactly one of platform or endpoint",
      });
    }
    for (const [name, value] of Object.entries(event.params ?? {})) {
      if (typeof value !== "object" || !("each" in value)) continue;
      if (name === "items" || name === "contents") continue;
      ctx.addIssue({
        code: "custom",
        path: ["params", name],
        message: "an each block belongs to items, or to contents for Meta, not to this parameter",
      });
    }
  });

/** The most chains a plan may name (contracts/tracking-plan.md). */
const MAX_CHAINS = 20;
const MAX_CHAIN_EVENTS = 6;
const MAX_CHAIN_CARRIES = 10;
const MAX_CHAIN_WHERE = 10;
const NAME_TEXT = z.string().min(1).max(100);

/** A detail as written: a name alone, or `{ from, to }` when the later events call it something else. */
const ChainDetailInput = z.union([
  NAME_TEXT,
  z.object({ from: NAME_TEXT, to: NAME_TEXT }).strict(),
]);

const ChainSchema = z
  .object({
    id: z.string().regex(PLAN_ID, {
      message: "lower-case words joined by hyphens, such as bought-from-search",
    }),
    platform: z.string().regex(NAME, { message: "a platform name such as ga4" }).optional(),
    endpoint: z.string().regex(NAME, { message: "an endpoint id of this plan" }).optional(),
    journeys: z.array(NAME_TEXT).min(1).max(20).optional(),
    follows: z.union([
      z.literal("journey"),
      z.object({ product: NAME_TEXT }).strict(),
      z.object({ products: NAME_TEXT }).strict(),
    ]),
    starts: z
      .object({
        event: NAME_TEXT,
        where: z
          .record(NAME_TEXT, FieldExpectationInput)
          .refine((where) => Object.keys(where).length <= MAX_CHAIN_WHERE, {
            message: `at most ${MAX_CHAIN_WHERE} expectations`,
          })
          .optional(),
      })
      .strict(),
    // `then` is the contract's name for the later events; biome's thenable rule does not apply to a schema key.
    // biome-ignore lint/suspicious/noThenProperty: the contract names the later events `then`
    then: z.array(NAME_TEXT).min(1).max(MAX_CHAIN_EVENTS),
    carries: z.array(ChainDetailInput).min(1).max(MAX_CHAIN_CARRIES),
    once: z.array(NAME_TEXT).optional(),
    severity: z.enum(["advice", "blocker"]).optional(),
    applies_to: AppliesToSchema.optional(),
    title: TitleSchema.optional(),
  })
  .strict()
  .superRefine((chain, ctx) => {
    if ((chain.platform === undefined) === (chain.endpoint === undefined)) {
      ctx.addIssue({ code: "custom", message: "give exactly one of platform or endpoint" });
    }
  });

/** The plan file's shape. Strict: a misspelt key is an error, never silently ignored. */
export const TrackingPlanSchema = z
  .object({
    version: z.literal(1),
    endpoints: z.array(PlanEndpointSchema).max(MAX_PLAN_ENDPOINTS).optional(),
    events: z.array(EventSchema).min(1).max(MAX_EVENTS),
    chains: z
      .array(ChainSchema)
      .max(MAX_CHAINS, { message: `at most ${MAX_CHAINS} chains` })
      .optional(),
  })
  .strict()
  .superRefine((plan, ctx) => {
    const endpointIds = new Set<string>();
    for (const [index, endpoint] of (plan.endpoints ?? []).entries()) {
      if (endpointIds.has(endpoint.id)) {
        ctx.addIssue({
          code: "custom",
          path: ["endpoints", index, "id"],
          message: `endpoint ${endpoint.id} is already defined in this plan`,
        });
      }
      endpointIds.add(endpoint.id);
    }
    const eventIds = new Set<string>();
    for (const [index, event] of plan.events.entries()) {
      if (eventIds.has(event.id)) {
        ctx.addIssue({
          code: "custom",
          path: ["events", index, "id"],
          message: `event ${event.id} is already defined`,
        });
      }
      eventIds.add(event.id);
    }
    // A chain's id is a result's name too, so it may not repeat an event's id (T078).
    for (const [index, chain] of (plan.chains ?? []).entries()) {
      if (eventIds.has(chain.id)) {
        ctx.addIssue({
          code: "custom",
          path: ["chains", index, "id"],
          message: `${chain.id} is already defined; an event and a chain need different ids`,
        });
      }
      eventIds.add(chain.id);
    }
  });

export interface PlannedEvent {
  readonly id: string;
  /** 1-based line of the event in the plan file. */
  readonly line: number;
  /** The platform, or null when the event names an endpoint. */
  readonly platform: string | null;
  /** The plan endpoint id, or null when the event names a platform. */
  readonly endpoint: string | null;
  readonly name: string;
  /** `page`, optionally with the `step` of that kind that lands on the page (`open_item` on `product`). */
  readonly on: { readonly page: string; readonly step?: StepKind } | { readonly step: StepKind };
  readonly params: Readonly<Record<string, Expectation>>;
  /** 1-based line of each parameter, so a problem names the line of the parameter. */
  readonly paramLines: Readonly<Record<string, number>>;
  /** `once`, a number, or null for "one or more". */
  readonly times: "once" | number | null;
  readonly consent: "after" | "any";
  readonly serverSide: boolean;
  readonly severity: "advice" | "blocker";
  readonly appliesTo: AppliesTo;
  readonly title: { readonly ar: string; readonly en: string } | null;
}

/** A product field (`items.x`, or `contents.x` for Meta) or a top-level name of the event (T078). */
export interface ChainRef {
  readonly product: boolean;
  /** The field of the product, or the event's own parameter name. */
  readonly name: string;
}

/** What a chain follows: one product, every product, or the journey alone (contracts/tracking-plan.md). */
export type ChainFollow =
  | { readonly kind: "product"; readonly field: string }
  | { readonly kind: "products"; readonly field: string }
  | { readonly kind: "journey" };

/** One detail a chain carries: its name in the first event (`from`) and in the later ones (`to`). */
export interface ChainCarry {
  readonly from: ChainRef;
  readonly to: ChainRef;
}

/** One expectation of the first event (`starts.where`): a product's field, or the event's own name. */
export interface ChainWhere {
  readonly ref: ChainRef;
  readonly expect: FieldExpectation;
}

/** A chain as the plan states it, checked by parseTrackingPlan. `line` is 1-based, as for an event. */
export interface PlannedChain {
  readonly id: string;
  readonly line: number;
  /** The platform the chain's events are sent through, or null when the plan's endpoint is unknown. */
  readonly platform: string | null;
  /** The plan or pack endpoint id, or null when the chain names a platform. */
  readonly endpoint: string | null;
  /** The product list of the platform: `contents` for Meta, `items` for the others. */
  readonly list: "items" | "contents";
  /** The journeys the chain is judged in, or null for every journey it could be judged in. */
  readonly journeys: readonly string[] | null;
  readonly follows: ChainFollow;
  readonly starts: { readonly event: string; readonly where: readonly ChainWhere[] };
  /** The later events, in order. Names of events, as a plan event's `name`. */
  readonly then: readonly string[];
  readonly carries: readonly ChainCarry[];
  /** Events of `then` that may be sent once for each account (and, for `purchase`, each order number). */
  readonly once: readonly string[];
  readonly severity: "advice" | "blocker";
  readonly appliesTo: AppliesTo;
  readonly title: { readonly ar: string; readonly en: string } | null;
}

export interface TrackingPlan {
  readonly file: string;
  /** The plan's own endpoints, in the order the file gives them. */
  readonly endpoints: readonly TrackingEndpoint[];
  /** 1-based line of each plan endpoint's id, in the same order as `endpoints`. */
  readonly endpointLines: readonly number[];
  readonly events: readonly PlannedEvent[];
  /** The chains the plan names, in the file's order; empty when the file names none (T078). */
  readonly chains: readonly PlannedChain[];
}

/** A problem in the plan against the pack and the journeys. `eventId` is null for a plan-wide problem. */
export interface PlanProblem {
  readonly line: number;
  readonly eventId: string | null;
  readonly message: string;
}

/** Why the run cannot reach an event, or `ok`. Reason codes match contracts/tracking-plan.md. */
export type OutOfReachReason =
  | "not_reachable_order"
  | "not_reachable_form"
  | "not_reachable_sign_in"
  | "server_side"
  | "no_occurrence"
  | "platform_not_on_surface";

/**
 * An event's reach on the run's surface. `consentCheck: false` on an `ok` event means it is marked
 * `consent: after` and no approved journey has a consent step after its first step: the judge must
 * not report `fail_before_consent` for it (the "before consent" part is out of reach,
 * `no_occurrence`), and it is judged on its parameters only.
 */
export type Reachability =
  | { readonly id: string; readonly state: "ok"; readonly consentCheck?: false }
  | { readonly id: string; readonly state: "out_of_reach"; readonly reason: OutOfReachReason };

/**
 * Reads a plan from its text. Every refusal names the file and the line; the first is thrown, as in
 * the other YAML files. `file` only names it in messages. `packEndpoints` are the pack's endpoints, so
 * an event that names one of them is read by its platform (a GA4 event reads the documented names).
 */
export function parseTrackingPlan(
  file: string,
  text: string,
  packEndpoints: readonly TrackingEndpoint[] = [],
): TrackingPlan {
  const parsed = parseStructured(file, text);
  const data = validatePlanFile(file, parsed);
  const platformOfEndpoint = new Map<string, string>(
    [...(data.endpoints ?? []), ...packEndpoints].map((endpoint) => [
      endpoint.id,
      endpoint.platform,
    ]),
  );
  const endpoints: TrackingEndpoint[] = (data.endpoints ?? []).map((endpoint) => ({
    id: endpoint.id,
    platform: endpoint.platform,
    hosts: endpoint.hosts,
    paths: endpoint.paths,
    format: endpoint.format,
    ...(endpoint.event_field === undefined ? {} : { event_field: endpoint.event_field }),
    ...(endpoint.params_field === undefined ? {} : { params_field: endpoint.params_field }),
  }));
  const endpointLines = (data.endpoints ?? []).map((_, index) =>
    parsed.lineOf(["endpoints", index, "id"]),
  );
  const events = data.events.map((event, index): PlannedEvent => {
    const params = event.params ?? {};
    const platform = event.platform ?? platformOfEndpoint.get(event.endpoint ?? "") ?? null;
    // Only a GA4 event's parameters have documented names (FR-048); another platform's names stay as written.
    const documented = (name: string): string =>
      platform === "ga4" ? (GA4_DOCUMENTED_NAMES.get(name) ?? name) : name;
    const written = Object.keys(params);
    for (const name of written) {
      const target = documented(name);
      if (target === name || !written.includes(target)) continue;
      const line = Math.max(
        parsed.lineOf(["events", index, "params", name]),
        parsed.lineOf(["events", index, "params", target]),
      );
      throw new FileError({
        file,
        line,
        message: `${name} and ${target} name the same GA4 parameter; write only one of them`,
      });
    }
    const paramLines: Record<string, number> = {};
    const values: Record<string, Expectation> = {};
    for (const [name, raw] of Object.entries(params)) {
      const target = documented(name);
      paramLines[target] = parsed.lineOf(["events", index, "params", name]);
      values[target] = toExpectation(raw);
    }
    return {
      id: event.id,
      line: parsed.lineOf(["events", index]),
      platform: event.platform ?? null,
      endpoint: event.endpoint ?? null,
      name: event.name,
      on:
        "page" in event.on
          ? { page: event.on.page, ...(event.on.step === undefined ? {} : { step: event.on.step }) }
          : { step: event.on.step },
      params: values,
      paramLines,
      times: event.times ?? null,
      consent: event.consent ?? "any",
      serverSide: event.server_side === true,
      severity: event.severity ?? "advice",
      // A rule applies to the web unless it says otherwise; a planned event's surfaces are decided by
      // its platform and by reachability, so with no `platforms` it applies to every surface.
      appliesTo: toAppliesTo({
        ...event.applies_to,
        platforms: event.applies_to?.platforms ?? ["web", "android", "ios"],
      }),
      title: event.title ?? null,
    };
  });
  const chains = (data.chains ?? []).map((chain, index) =>
    readChain(file, parsed, index, chain, platformOfEndpoint),
  );
  return { file, endpoints, endpointLines, events, chains };
}

/** A GA4 event's own name goes through the documented names, as an event's parameter does (FR-048). */
function documentedTop(platform: string | null, name: string): string {
  return platform === "ga4" ? (GA4_DOCUMENTED_NAMES.get(name) ?? name) : name;
}

/**
 * Reads one chain and refuses what the contract refuses, with the file and the line of the part that is wrong. The
 * checks that need the pack (its identifying names, its endpoints, the approved journeys) are in validatePlan.
 */
function readChain(
  file: string,
  parsed: ParsedFile,
  index: number,
  chain: z.infer<typeof ChainSchema>,
  platformOfEndpoint: ReadonlyMap<string, string>,
): PlannedChain {
  const lineAt = (path: (string | number)[]): number => parsed.lineOf(["chains", index, ...path]);
  const refuse = (line: number, message: string): never => {
    throw new FileError({ file, line, message });
  };
  const platform = chain.platform ?? platformOfEndpoint.get(chain.endpoint ?? "") ?? null;
  const list = platform === "meta" ? "contents" : "items";
  const other = list === "items" ? "contents" : "items";
  const built = identifyingNames();
  const refOf = (text: string, line: number): ChainRef => {
    if (text.startsWith(`${other}.`)) {
      refuse(
        line,
        `${text} is not a product field of ${platform ?? "this chain's platform"}; write ${list}.${text.slice(other.length + 1)}`,
      );
    }
    if (text.startsWith(`${list}.`)) {
      const field = text.slice(list.length + 1);
      if (field === "" || field.includes(".")) refuse(line, `${text} must name one product field`);
      if (isIdentifying(field, built))
        refuse(line, `${field} is an identifying name; a chain cannot carry it`);
      return { product: true, name: field };
    }
    const name = documentedTop(platform, text);
    if (isIdentifying(name, built))
      refuse(line, `${name} is an identifying name; a chain cannot carry it`);
    return { product: false, name };
  };

  const follows: ChainFollow =
    chain.follows === "journey"
      ? { kind: "journey" }
      : "product" in chain.follows
        ? { kind: "product", field: chain.follows.product }
        : { kind: "products", field: chain.follows.products };
  if (follows.kind !== "journey" && isIdentifying(follows.field, built)) {
    refuse(
      lineAt(["follows"]),
      `${follows.field} is an identifying name; a chain cannot follow it`,
    );
  }

  const where: ChainWhere[] = Object.entries(chain.starts.where ?? {}).map(([text, expect]) => {
    const line = lineAt(["starts", "where", text]);
    const ref = refOf(text, line);
    if (ref.product && follows.kind === "journey") {
      refuse(line, `${text}: a chain that follows the journey has no product in its first event`);
    }
    return { ref, expect: toFieldExpectation(expect) };
  });

  const carries: ChainCarry[] = [];
  const carried = new Set<string>();
  for (const [position, entry] of chain.carries.entries()) {
    const line = lineAt(["carries", position]);
    const [fromText, toText] = typeof entry === "string" ? [entry, entry] : [entry.from, entry.to];
    const from = refOf(fromText, line);
    const to = refOf(toText, line);
    if (follows.kind === "journey" && from.product) {
      refuse(
        line,
        `${fromText}: a chain that follows the journey reads its first event's own names; a product is allowed only as to`,
      );
    }
    if (follows.kind === "products" && from.product && !to.product) {
      refuse(
        line,
        `${fromText} to ${toText}: a chain that follows products carries a product to a product, so write ${list}.<field> as to`,
      );
    }
    const key = to.product ? `${list}.${to.name}` : to.name;
    if (carried.has(key)) refuse(line, `${key} is carried twice; carry each detail once`);
    carried.add(key);
    carries.push({ from, to });
  }

  const thenSeen = new Set<string>();
  for (const [position, name] of chain.then.entries()) {
    if (thenSeen.has(name)) refuse(lineAt(["then", position]), `${name} is listed twice in then`);
    thenSeen.add(name);
  }
  for (const [position, name] of (chain.once ?? []).entries()) {
    if (!thenSeen.has(name)) {
      refuse(
        lineAt(["once", position]),
        `${name} is not one of the later events in then; once names events of then only`,
      );
    }
  }

  return {
    id: chain.id,
    line: lineAt([]),
    platform,
    endpoint: chain.endpoint ?? null,
    list,
    journeys: chain.journeys ?? null,
    follows,
    starts: { event: chain.starts.event, where },
    // biome-ignore lint/suspicious/noThenProperty: the contract names the later events `then`
    then: chain.then,
    carries,
    once: chain.once ?? [],
    severity: chain.severity ?? "advice",
    appliesTo: toAppliesTo({
      ...chain.applies_to,
      platforms: chain.applies_to?.platforms ?? ["web", "android", "ios"],
    }),
    title: chain.title ?? null,
  };
}

/** Reads `meyar.tracking.yaml`. A file that cannot be read stops the command with line 0. */
export function loadTrackingPlan(
  file: string,
  packEndpoints: readonly TrackingEndpoint[],
): TrackingPlan {
  let text: string;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch {
    throw new FileError({ file, line: 0, message: "The tracking plan cannot be read" });
  }
  return parseTrackingPlan(file, text, packEndpoints);
}

/** The pages a map names: the web elements' pages, and the app parts' screens. */
export function mapPagesOf(map: MeyarMap): Set<string> {
  const pages = new Set<string>();
  for (const element of Object.values(map.elements)) pages.add(element.page);
  for (const part of [map.android, map.ios]) {
    if (part === undefined) continue;
    for (const element of Object.values(part.elements)) pages.add(element.screen);
  }
  return pages;
}

/** Only the journeys the developer approved count: an unapproved or changed journey reaches nothing. */
function approvedOnly(scenarios: readonly Scenario[]): Scenario[] {
  return scenarios.filter((scenario) => approvalStatus(scenario) === "approved");
}

/**
 * The problems of a plan against the pack, the map and the approved journeys, each with its line.
 * It returns all of them, not the first, so one run of `meyar tracking check` shows every fix.
 * `mapPages` is the set `mapPagesOf` gives; a page may also be one an approved journey opens.
 */
export function validatePlan(
  plan: TrackingPlan,
  pack: LoadedPack,
  mapPages: ReadonlySet<string>,
  approvedScenarios: readonly Scenario[],
): PlanProblem[] {
  const problems: PlanProblem[] = [];
  const packEndpoints = pack.tracking?.endpoints ?? [];
  const packEndpointIds = new Set(packEndpoints.map((endpoint) => endpoint.id));
  const knownPlatforms = new Set<string>([
    ...packEndpoints.map((endpoint) => endpoint.platform),
    "firebase",
  ]);
  const planEndpointIds = new Set(plan.endpoints.map((endpoint) => endpoint.id));
  const platformOfEndpoint = new Map(
    [...plan.endpoints, ...packEndpoints].map((endpoint) => [endpoint.id, endpoint.platform]),
  );
  const identifying = pack.tracking?.identifying ?? identifyingNames();
  const names = new Set<string>([...pack.elements.keys(), ...pack.constants.keys()]);
  const approved = approvedOnly(approvedScenarios);
  const journeyPages = new Set(
    approved.flatMap((scenario) =>
      scenario.steps.flatMap((step) => (step.page === null ? [] : [step.page])),
    ),
  );
  // A page the pack knows (a page kind, or a step page of its templates) is reachable or not, never a mistake (FR-046).
  const knownPages = new Set<string>([
    ...PAGE_KINDS,
    ...pack.templates.flatMap((template) =>
      template.steps.flatMap((step) => (step.page === null ? [] : [step.page])),
    ),
  ]);
  const pageNames = [...new Set([...mapPages, ...journeyPages, ...knownPages])];
  const nameNames = [...names];

  for (const [index, endpoint] of plan.endpoints.entries()) {
    if (packEndpointIds.has(endpoint.id)) {
      problems.push({
        line: plan.endpointLines[index] ?? 0,
        eventId: null,
        message: `endpoint ${endpoint.id} is already a pack endpoint; choose another id`,
      });
    }
  }

  for (const event of plan.events) {
    const fail = (line: number, message: string): void => {
      problems.push({ line, eventId: event.id, message });
    };
    // An event may name an endpoint the plan declares or one the pack (with the project's rules) already has.
    if (
      event.endpoint !== null &&
      !planEndpointIds.has(event.endpoint) &&
      !packEndpointIds.has(event.endpoint)
    ) {
      fail(event.line, `endpoint ${event.endpoint} is not an endpoint of this plan or the pack`);
    }
    if (event.platform !== null && !knownPlatforms.has(event.platform)) {
      fail(
        event.line,
        `platform ${event.platform} is not one the pack knows; use an endpoint for it`,
      );
    }
    if ("page" in event.on) {
      const page = event.on.page;
      if (!mapPages.has(page) && !journeyPages.has(page) && !knownPages.has(page)) {
        fail(
          event.line,
          `page ${page} is neither a page of the map nor of an approved journey, nor one the pack knows.${hint(page, pageNames, "pages")}`,
        );
      }
    }
    for (const [name, expectation] of Object.entries(event.params)) {
      const line = event.paramLines[name] ?? event.line;
      if (isIdentifying(name, identifying) && expectation.kind !== "present") {
        fail(line, `${name} is an identifying parameter; the plan may only say it is present`);
      }
      if (expectation.kind === "products") {
        // The platform's own product list: `contents` for Meta, `items` for the others (T076).
        const platform = event.platform ?? platformOfEndpoint.get(event.endpoint ?? "") ?? null;
        const list = platform === "meta" ? "contents" : "items";
        if (platform !== null && name !== list) {
          fail(line, `${name} is not the product list of ${platform}; write ${list}`);
        }
        for (const field of Object.keys(expectation.each)) {
          const fieldExpectation = expectation.each[field];
          if (isIdentifying(field, identifying) && fieldExpectation?.kind !== "present") {
            fail(
              line,
              `${field} is an identifying product field; the plan may only say it is present`,
            );
          }
        }
        continue;
      }
      if (
        expectation.kind === "equals" ||
        expectation.kind === "at_least" ||
        expectation.kind === "at_most"
      ) {
        const unknown = namesIn(expectation.expr).find((item) => !names.has(item));
        if (unknown !== undefined) {
          fail(
            line,
            `${unknown} is neither an element nor a constant of the pack.${hint(unknown, nameNames, "names")}`,
          );
        }
      }
    }
  }

  // The chains: their endpoints and platforms as for an event, their journeys and the names the pack treats as identifying.
  const approvedIds = approved.map((scenario) => scenario.id);
  for (const chain of plan.chains) {
    const fail = (message: string): void => {
      problems.push({ line: chain.line, eventId: chain.id, message });
    };
    if (
      chain.endpoint !== null &&
      !planEndpointIds.has(chain.endpoint) &&
      !packEndpointIds.has(chain.endpoint)
    ) {
      fail(`endpoint ${chain.endpoint} is not an endpoint of this plan or the pack`);
    }
    if (chain.platform !== null && !knownPlatforms.has(chain.platform)) {
      fail(`platform ${chain.platform} is not one the pack knows; use an endpoint for it`);
    }
    for (const journey of chain.journeys ?? []) {
      const known = approvedScenarios.find((scenario) => scenario.id === journey);
      if (known !== undefined && !approvedIds.includes(journey)) {
        const why =
          approvalStatus(known) === "changed"
            ? "was changed after it was approved"
            : "is not approved";
        fail(`journey ${journey} ${why}. Read it, then run: meyar scenarios approve ${journey}`);
      } else if (known === undefined) {
        fail(
          `journey ${journey} is not an approved journey.${hint(journey, approvedIds, "journeys")}`,
        );
      }
    }
    const names = [
      ...chain.carries.flatMap((carry) => [carry.from.name, carry.to.name]),
      ...chain.starts.where.map((item) => item.ref.name),
      ...(chain.follows.kind === "journey" ? [] : [chain.follows.field]),
    ];
    for (const name of names) {
      if (isIdentifying(name, identifying)) {
        fail(
          `${name} is an identifying name of the pack; its value is never kept, so a chain cannot use it`,
        );
      }
    }
  }
  return problems;
}

/** The hint that names the closest known names to a mistyped one, or nothing when none is close. */
function hint(name: string, known: readonly string[], kind: string): string {
  const closest = closestNames(name, known);
  return closest.length === 0 ? "" : ` Closest ${kind}: ${closest.join(", ")}.`;
}

/**
 * Each event's reach on the run's surface (`web`, `android` or `ios`), in the plan's order. The
 * first reason that applies is returned, in this order: the pack's three out-of-reach lists, then
 * `server_side`, then the surface (`firebase` on the web, anything but `firebase` on an app), then
 * `no_occurrence`. Only approved journeys of the surface's platform count.
 *
 * An event marked `consent: after` that no approved journey can show the consent step for comes back
 * `ok` with `consentCheck: false`; see Reachability.
 */
export function reachability(
  plan: TrackingPlan,
  pack: LoadedPack,
  approvedScenarios: readonly Scenario[],
  platform: Platform,
  options: {
    /**
     * True in a run: the journeys are the ones it walks, already let through the approval gate where the run began, so
     * they are not checked again here (a test that adds its server's port to a link changes the fingerprint, not the
     * journey). `meyar tracking check` leaves it false: only approved journeys count.
     */
    readonly walked?: boolean;
  } = {},
): Reachability[] {
  const pool = options.walked === true ? approvedScenarios : approvedOnly(approvedScenarios);
  const journeys = pool.filter((scenario) => scenario.platform === platform);
  const outOfReach = pack.tracking?.outOfReach ?? {};
  const endpointPlatform = new Map(
    plan.endpoints.map((endpoint) => [endpoint.id, endpoint.platform]),
  );
  const reasons = ["not_reachable_order", "not_reachable_form", "not_reachable_sign_in"] as const;
  const laterConsent = journeys.some((scenario) =>
    scenario.steps.some((step, index) => index > 0 && (step.verb as string) === "consent"),
  );

  return plan.events.map((event): Reachability => {
    const eventPlatform =
      event.endpoint === null
        ? (event.platform ?? "")
        : (endpointPlatform.get(event.endpoint) ?? "");
    const listed = reasons.find((reason) =>
      outOfReach[reason]?.[eventPlatform]?.includes(event.name),
    );
    if (listed !== undefined) return { id: event.id, state: "out_of_reach", reason: listed };
    if (event.serverSide) return { id: event.id, state: "out_of_reach", reason: "server_side" };
    const firebaseOnWeb = platform === "web" && eventPlatform === "firebase";
    const appOnly = platform !== "web" && eventPlatform !== "firebase";
    if (firebaseOnWeb || appOnly) {
      return { id: event.id, state: "out_of_reach", reason: "platform_not_on_surface" };
    }
    // Bound to a const so the callbacks below see the narrowed type of `on`.
    const on = event.on;
    const occurs =
      "page" in on
        ? journeys.some((scenario) =>
            scenario.steps.some(
              (step) =>
                landingPageOf(step) === on.page &&
                (on.step === undefined || (step.verb as string) === on.step),
            ),
          )
        : journeys.some((scenario) =>
            scenario.steps.some((step) => (step.verb as string) === on.step),
          );
    if (!occurs) return { id: event.id, state: "out_of_reach", reason: "no_occurrence" };
    if (event.consent === "after" && !laterConsent)
      return { id: event.id, state: "ok", consentCheck: false };
    return { id: event.id, state: "ok" };
  });
}

/**
 * Each link of each chain on the run's surface, as `reachability` gives an event: the pack's three out-of-reach lists,
 * then `server_side` (the plan's event of that name and platform is marked so), then the surface. A chain whose first
 * event is out of reach makes every link out of reach for that reason. The id of a link is `tracking.<chain>.<event>`.
 * Whether a link's events occur in a journey is judged by the chain judge, not here.
 */
export function chainReachability(
  plan: TrackingPlan,
  pack: LoadedPack,
  platform: Platform,
): Reachability[] {
  const outOfReach = pack.tracking?.outOfReach ?? {};
  const endpointPlatform = new Map<string, string>(
    [...plan.endpoints, ...(pack.tracking?.endpoints ?? [])].map((endpoint) => [
      endpoint.id,
      endpoint.platform,
    ]),
  );
  const reasons = ["not_reachable_order", "not_reachable_form", "not_reachable_sign_in"] as const;
  const reasonFor = (name: string, eventPlatform: string): OutOfReachReason | null => {
    const listed = reasons.find((reason) => outOfReach[reason]?.[eventPlatform]?.includes(name));
    if (listed !== undefined) return listed;
    const serverSide = plan.events.some(
      (event) =>
        event.serverSide &&
        event.name === name &&
        (event.platform ?? endpointPlatform.get(event.endpoint ?? "")) === eventPlatform,
    );
    if (serverSide) return "server_side";
    const firebaseOnWeb = platform === "web" && eventPlatform === "firebase";
    const appOnly = platform !== "web" && eventPlatform !== "firebase";
    return firebaseOnWeb || appOnly ? "platform_not_on_surface" : null;
  };
  return plan.chains.flatMap((chain) => {
    const eventPlatform = chain.platform ?? "";
    const first = reasonFor(chain.starts.event, eventPlatform);
    return chain.then.map((name): Reachability => {
      const id = `tracking.${chain.id}.${name}`;
      const reason = first ?? reasonFor(name, eventPlatform);
      return reason === null ? { id, state: "ok" } : { id, state: "out_of_reach", reason };
    });
  });
}
