import fs from "node:fs";
import path from "node:path";
import { Document, isMap, isSeq, parse, parseDocument, stringify } from "yaml";
import { z } from "zod";
import { ElementIdSchema, type MapElement, MapElementSchema } from "../map/schema.js";
import { loadRuleText } from "../pack/load.js";
import type { ElementDefinition } from "../pack/schema.js";
import { type Persona, parsePersonas } from "../personas/load.js";
import { LANGUAGES, PERSONAS_FILE, TEXT_SIZES } from "../personas/schema.js";
import { SCREEN_PRESETS } from "../personas/screens.js";
import { writeFileAtomic } from "../report/files.js";
import { readProposalSummaries } from "../report/proposals-read.js";
import {
  CONTACT_PARTS,
  hasOrderSteps,
  parseScenarios,
  SORT_ORDERS,
  stepToFile,
} from "../run/scenario.js";
import { isStorePath } from "../store-path.js";
import { cleanNote } from "./clean.js";
import type { ProjectView } from "./project-view.js";
import type { DefinedElement } from "./regress.js";
import { MAX_JOURNEY_STEPS } from "./schema.js";

/*
 * Proposals a model helped to draft (contracts/files.md section 6). Code turns a draft into a file in meyar-proposals/ and nothing
 * else: no draft is parsed as YAML, copied as text or approved here. Only acceptProposal writes outside the proposals folder, and
 * it appends an UNAPPROVED journey to the scenarios file.
 */

export const PROPOSALS_DIR = "meyar-proposals";

export type ProposalKind = "journey" | "check" | "persona" | "map-element";

export interface ProposedBy {
  readonly model: string;
  /** `agent` only for a map-element proposal: the developer's own agent gave the opinion (research 17). */
  readonly interface: "messages" | "chat" | "agent";
  /** The day of the call, YYYY-MM-DD. */
  readonly on: string;
  readonly from: { readonly report: string | null; readonly pictures: readonly string[] };
}

export interface ProposalFile {
  readonly kind: ProposalKind;
  readonly id: string;
  readonly proposed_by: ProposedBy;
  readonly reason: string;
  readonly needs_map_entry: readonly string[];
  readonly payload: Readonly<Record<string, unknown>>;
}

export type DropReason =
  | "bad_id"
  | "already_exists"
  | "bad_verb"
  | "bad_text"
  | "bad_step"
  | "too_many_steps"
  | "no_reason"
  | "not_a_journey"
  | "bad_persona";

export interface DraftContext {
  readonly view: ProjectView;
  readonly proposedBy: ProposedBy;
  readonly existingProposalIds: ReadonlySet<string>;
}

export type DraftResult =
  | { readonly ok: true; readonly proposal: ProposalFile }
  | { readonly ok: false; readonly why: DropReason };

export interface ListedProposal {
  readonly id: string;
  readonly kind: ProposalKind | null;
  readonly needsMapEntry: readonly string[];
  readonly valid: boolean;
}

export type AcceptResult =
  | { readonly ok: true; readonly id: string; readonly file: string }
  | {
      readonly ok: false;
      readonly why:
        | "not_found"
        | "unsupported_kind"
        | "needs_map_entry"
        | "already_in_scenarios"
        | "already_in_rules"
        | "already_in_personas"
        | "invalid";
      readonly names?: readonly string[];
    };

/**
 * The verbs a model may propose: the seven of the first journeys. The steps built since (spec 010, T072) are the
 * developer's to write, so a model proposing one is refused as an unknown verb is.
 */
const PROPOSABLE_VERBS = [
  "open",
  "search",
  "sort",
  "add_to_cart",
  "checkout",
  "fill_contact",
  "consent",
] as const;

type Verb = (typeof PROPOSABLE_VERBS)[number];
type RawStep = Parameters<typeof stepToFile>[0];
type ScenarioOf = ReturnType<typeof parseScenarios>[number];

/** A proposal id: lower-case words joined by hyphens. The same pattern guards every path built from one. */
const PROPOSAL_ID = /^[a-z][a-z0-9-]*$/u;
const MAX_ID = 60;
/** A slot name, and a page name: one lower-case word. */
const NAME = /^[a-z][a-z0-9_]*$/u;
const PLACEHOLDER = /^\{([a-z][a-z0-9_]*)\}$/u;
const MAX_TITLE = 120;
const MAX_SEARCH = 60;
const SEARCH_CHARS = /^[\p{L}\p{N} -]+$/u;
const DIGIT_RUN = /\p{Nd}{4}/u;
const SEARCH_BANNED = ["password", "passcode", "otp", "cvv", "pin", "كلمة المرور", "رمز التحقق"];
const DATE = /^\d{4}-\d{2}-\d{2}$/u;

/** The command that approves a proposal once it is accepted: it depends on what the proposal is. */
const APPROVE_COMMAND: Readonly<Record<"journey" | "check" | "persona", string>> = {
  journey: "meyar scenarios approve <id>",
  persona: "meyar personas approve <id>",
  check: "meyar rules approve regress.<id>",
};

function headerOf(kind: ProposalKind): string {
  if (kind === "map-element") {
    return "# A model's opinion on which candidate is an element. It is NOT in the map. To use it: meyar proposals accept <id>, from the command line.\n";
  }
  return `# A proposal made with a model's help. It is NOT approved and nothing runs it. To use it: meyar proposals accept <id>, then ${APPROVE_COMMAND[kind]}.\n`;
}

const ProposalSchema = z
  .object({
    kind: z.enum(["journey", "check", "persona", "map-element"]),
    id: z.string().regex(PROPOSAL_ID).max(MAX_ID),
    proposed_by: z
      .object({
        model: z.string(),
        interface: z.enum(["messages", "chat", "agent"]),
        on: z.string().regex(DATE),
        from: z.object({ report: z.string().nullable(), pictures: z.array(z.string()) }).strict(),
      })
      .strict(),
    reason: z.string(),
    needs_map_entry: z.array(z.string()),
    payload: z.record(z.string(), z.unknown()),
  })
  .strict()
  .superRefine((proposal, ctx) => {
    if (proposal.proposed_by.interface === "agent" && proposal.kind !== "map-element") {
      ctx.addIssue({
        code: "custom",
        message: "only a map-element proposal may come from the agent route",
        path: ["proposed_by", "interface"],
      });
    }
  });

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function idOk(id: string): boolean {
  return id.length <= MAX_ID && PROPOSAL_ID.test(id);
}

function fileOf(projectDir: string, id: string): string {
  return path.join(projectDir, PROPOSALS_DIR, `${id}.yaml`);
}

function refuse(why: DropReason): DraftResult {
  return { ok: false, why };
}

/** A deep link of the app: a scheme, `://`, and something after it, with no space. */
const APP_LINK = /^[a-z][a-z0-9+.-]*:\/\/\S+$/iu;

/**
 * What a slot of the map opens when the map has it as something this surface can open: on the web a path of the store (one
 * leading slash, not an address), on Android and on iOS a deep link of the app. Otherwise null.
 */
function slotPath(view: ProjectView, name: string): string | null {
  if (!Object.hasOwn(view.slots, name)) return null;
  const value = view.slots[name];
  if (typeof value !== "string") return null;
  if (view.platform !== "web") return APP_LINK.test(value) ? value : null;
  return value.startsWith("/") && !value.startsWith("//") ? value : null;
}

/**
 * Whether an `open` written out in a proposal file (not a slot name) is something this surface may open: on the web a path of
 * the store itself; on Android and on iOS only a deep link the map already has as a slot, never one of the file's own making.
 */
function isOpenable(value: string, view: ProjectView): boolean {
  if (view.platform !== "web") return Object.values(view.slots).includes(value);
  return isStorePath(value);
}

function verbOf(verb: string, allowed: readonly string[]): Verb | null {
  const known = PROPOSABLE_VERBS.find((candidate) => candidate === verb);
  return known !== undefined && allowed.includes(verb) ? known : null;
}

/** A search term a shopper would type: letters, digits, spaces and hyphens; no card or code; no password word. */
function isSearchTerm(term: string): boolean {
  const length = [...term].length;
  if (length < 1 || length > MAX_SEARCH) return false;
  if (!SEARCH_CHARS.test(term)) return false;
  if (DIGIT_RUN.test(term.replace(/[ -]/gu, ""))) return false;
  const padded = ` ${term.toLowerCase().replaceAll("-", " ")} `;
  return !SEARCH_BANNED.some((word) => padded.includes(` ${word} `));
}

interface ParsedStep {
  readonly verb: string;
  readonly target: string;
  readonly page: string;
}

function shapeOf(step: unknown): ParsedStep | null {
  if (!isRecord(step)) return null;
  const { verb, target, page } = step;
  if (typeof verb !== "string" || typeof target !== "string" || typeof page !== "string")
    return null;
  return { verb, target, page };
}

type StepOutcome =
  | { readonly ok: true; readonly step: RawStep; readonly unresolvedSlot: string | null }
  | { readonly ok: false; readonly why: DropReason };

function pageOr(page: string, fallback: string): string {
  return page === "" ? fallback : page;
}

function finish(
  verb: Verb,
  target: string | null,
  page: string,
  unresolvedSlot: string | null,
): StepOutcome {
  if (!NAME.test(page)) return { ok: false, why: "bad_step" };
  return { ok: true, step: { verb, target, page, variant: null }, unresolvedSlot };
}

/** One step checked for its verb's own rules. The page is the given one, or the verb's own page when it is empty. */
function buildStep(step: ParsedStep, verb: Verb, view: ProjectView): StepOutcome {
  switch (verb) {
    case "open": {
      if (!NAME.test(step.target)) return { ok: false, why: "bad_text" };
      const resolved = slotPath(view, step.target);
      return finish(
        verb,
        resolved ?? `{${step.target}}`,
        pageOr(step.page, step.target),
        resolved === null ? step.target : null,
      );
    }
    case "search": {
      const term = cleanNote(step.target, "other");
      if (!isSearchTerm(term)) return { ok: false, why: "bad_text" };
      return finish(verb, term, pageOr(step.page, "search"), null);
    }
    case "sort": {
      if (!(SORT_ORDERS as readonly string[]).includes(step.target))
        return { ok: false, why: "bad_step" };
      return finish(verb, step.target, pageOr(step.page, "search"), null);
    }
    case "fill_contact": {
      if (!(CONTACT_PARTS as readonly string[]).includes(step.target))
        return { ok: false, why: "bad_step" };
      return finish(verb, step.target, pageOr(step.page, "checkout"), null);
    }
    case "add_to_cart": {
      if (step.target !== "") return { ok: false, why: "bad_step" };
      return finish(verb, null, pageOr(step.page, "cart"), null);
    }
    case "checkout": {
      if (step.target !== "") return { ok: false, why: "bad_step" };
      return finish(verb, null, pageOr(step.page, "checkout"), null);
    }
    // The model never proposes the consent step: the developer adds it, or the explorer proposes its element.
    case "consent":
      return { ok: false, why: "bad_step" };
  }
}

/** Parses one scenario from its file form, with the scenarios loader, and returns it only when it is exactly that one journey. */
function parseOne(
  file: string,
  scenario: Record<string, unknown>,
  platform: ProjectView["platform"],
): ScenarioOf | null {
  try {
    const found = parseScenarios(file, stringify({ version: 1, scenarios: [scenario] }), platform);
    const [only] = found;
    // No model proposes a sign-in or an order (spec 010, O-S1).
    return found.length === 1 && only !== undefined && !hasOrderSteps(only) ? only : null;
  } catch {
    return null;
  }
}

/**
 * Turns one journey draft into a proposal, or says why it is dropped. The draft is read for its id, reason and steps only;
 * every other key is ignored, and nothing in it is copied into the proposal.
 */
export function journeyProposal(draft: unknown, ctx: DraftContext): DraftResult {
  if (!isRecord(draft)) return refuse("not_a_journey");
  const { id, reason, steps } = draft;
  if (typeof id !== "string" || !idOk(id)) return refuse("bad_id");
  if (ctx.view.journeyIds.includes(id) || ctx.existingProposalIds.has(id))
    return refuse("already_exists");
  const cleanedReason = typeof reason === "string" ? cleanNote(reason, "other") : "";
  if (cleanedReason === "") return refuse("no_reason");
  if (!Array.isArray(steps)) return refuse("bad_step");
  const list: readonly unknown[] = steps;
  if (list.length > MAX_JOURNEY_STEPS) return refuse("too_many_steps");
  if (list.length === 0) return refuse("bad_step");

  const parsed: ParsedStep[] = [];
  for (const item of list) {
    const shape = shapeOf(item);
    if (shape === null) return refuse("bad_step");
    parsed.push(shape);
  }

  const checked: { readonly step: ParsedStep; readonly verb: Verb }[] = [];
  for (const step of parsed) {
    const verb = verbOf(step.verb, ctx.view.verbs);
    if (verb === null) return refuse("bad_verb");
    checked.push({ step, verb });
  }
  if (checked[0]?.verb !== "open") return refuse("bad_step");

  const built: RawStep[] = [];
  const needs = new Set<string>();
  for (const { step, verb } of checked) {
    const outcome = buildStep(step, verb, ctx.view);
    if (!outcome.ok) return refuse(outcome.why);
    built.push(outcome.step);
    if (outcome.unresolvedSlot !== null) needs.add(`slots.${outcome.unresolvedSlot}`);
  }
  for (const step of built) {
    if (step.page !== null && !ctx.view.pages.includes(step.page)) needs.add(`pages.${step.page}`);
  }

  const payload: Record<string, unknown> = {
    id,
    title: [...cleanedReason].slice(0, MAX_TITLE).join(""),
    ...(ctx.view.platform === "web" ? {} : { platform: ctx.view.platform }),
    steps: built.map(stepToFile),
  };
  const scenario = parseOne(`${PROPOSALS_DIR}/${id}.yaml`, payload, ctx.view.platform);
  if (scenario === null || scenario.approval !== null || scenario.steps.length !== built.length) {
    return refuse("not_a_journey");
  }

  return {
    ok: true,
    proposal: {
      kind: "journey",
      id,
      proposed_by: ctx.proposedBy,
      reason: cleanedReason,
      needs_map_entry: [...needs].sort(),
      payload,
    },
  };
}

/**
 * The persona a set of persona fields makes, checked by the code a run uses; null when that code would refuse it or the
 * persona would come out approved. Only the six fields are read, so no other key of a payload can reach the file.
 */
function personaOf(fields: Readonly<Record<string, unknown>>, file: string): Persona | null {
  const payload = {
    id: fields.id,
    title: fields.title,
    screen: fields.screen,
    language: fields.language,
    text_size: fields.text_size,
    dark_mode: fields.dark_mode,
  };
  try {
    const found = parsePersonas(file, stringify({ version: 1, personas: [payload] }));
    const only = found[0];
    return found.length === 1 && only !== undefined && only.approval === null ? only : null;
  } catch {
    return null;
  }
}

/**
 * Turns one persona draft into a proposal, or says why it is dropped. The draft is read for its id, title, reason and the four
 * conditions only; every other key is ignored, and nothing in it is copied into the proposal.
 */
export function personaProposal(draft: unknown, ctx: DraftContext): DraftResult {
  if (!isRecord(draft)) return refuse("bad_persona");
  const { id, title, reason, screen, language, text_size, dark_mode } = draft;
  if (typeof id !== "string" || !idOk(id)) return refuse("bad_id");
  if (ctx.view.personas.some((persona) => persona.id === id) || ctx.existingProposalIds.has(id))
    return refuse("already_exists");
  const cleanedReason = typeof reason === "string" ? cleanNote(reason, "other") : "";
  if (cleanedReason === "") return refuse("no_reason");
  const cleanedTitle = typeof title === "string" ? cleanNote(title, "other") : "";
  if (cleanedTitle === "" || [...cleanedTitle].length > MAX_TITLE) return refuse("bad_text");
  if (typeof screen !== "string" || !Object.hasOwn(SCREEN_PRESETS, screen))
    return refuse("bad_persona");
  if (typeof language !== "string" || !(LANGUAGES as readonly string[]).includes(language))
    return refuse("bad_persona");
  if (typeof text_size !== "string" || !(TEXT_SIZES as readonly string[]).includes(text_size))
    return refuse("bad_persona");
  if (typeof dark_mode !== "boolean") return refuse("bad_persona");

  const payload: Record<string, unknown> = {
    id,
    title: cleanedTitle,
    screen,
    language,
    text_size,
    dark_mode,
  };
  if (personaOf(payload, `${PROPOSALS_DIR}/${id}.yaml`) === null) return refuse("bad_persona");

  return {
    ok: true,
    proposal: {
      kind: "persona",
      id,
      proposed_by: ctx.proposedBy,
      reason: cleanedReason,
      needs_map_entry: [],
      payload,
    },
  };
}

/** Writes the proposal to meyar-proposals/<id>.yaml and nothing else. Returns the path relative to the project. */
export async function writeProposal(projectDir: string, proposal: ProposalFile): Promise<string> {
  if (!idOk(proposal.id)) {
    throw new Error("A proposal id is lower-case words joined by hyphens, at most 60 characters");
  }
  if (proposal.proposed_by.interface === "agent" && proposal.kind !== "map-element") {
    throw new Error("Only a map-element proposal may come from the agent route");
  }
  const folder = path.resolve(projectDir, PROPOSALS_DIR);
  const file = path.resolve(folder, `${proposal.id}.yaml`);
  if (path.dirname(file) !== folder)
    throw new Error("A proposal is written only in the proposals folder");
  const body = stringify({
    kind: proposal.kind,
    id: proposal.id,
    proposed_by: proposal.proposed_by,
    reason: proposal.reason,
    needs_map_entry: proposal.needs_map_entry,
    payload: proposal.payload,
  });
  await writeFileAtomic(file, `${headerOf(proposal.kind)}${body}`);
  return `${PROPOSALS_DIR}/${proposal.id}.yaml`;
}

/**
 * The element a map-element proposal names, with its found entry (page and find), or null when the payload is not one.
 * The entry is checked by the map's own schema, so an absent entry can never come from a proposal.
 */
export function mapElementOf(
  payload: Readonly<Record<string, unknown>>,
): { readonly element: string; readonly entry: MapElement } | null {
  const element = ElementIdSchema.safeParse(payload.element);
  const entry = MapElementSchema.safeParse({ page: payload.page, find: payload.find });
  if (!element.success || !entry.success) return null;
  return { element: element.data, entry: entry.data };
}

/** The proposal of an id, or null when it is missing, not valid, or its file is named for another id. */
export async function readProposal(projectDir: string, id: string): Promise<ProposalFile | null> {
  if (!idOk(id)) return null;
  let text: string;
  try {
    text = await fs.promises.readFile(fileOf(projectDir, id), "utf8");
  } catch {
    return null;
  }
  try {
    const parsed = ProposalSchema.safeParse(parse(text));
    return parsed.success && parsed.data.id === id ? parsed.data : null;
  } catch {
    return null;
  }
}

/** The proposals in the folder, sorted by id. An unreadable or invalid file is listed as not valid. */
export async function listProposals(projectDir: string): Promise<ListedProposal[]> {
  const summaries = await readProposalSummaries(projectDir);
  return summaries.map((item) => ({
    id: item.id,
    kind: item.kind,
    needsMapEntry: item.needsMapEntry,
    valid: item.valid,
  }));
}

/** Deletes one proposal file. True when a file was deleted; an id that is not a proposal id never touches the disk. */
export async function dropProposal(projectDir: string, id: string): Promise<boolean> {
  if (!idOk(id)) return false;
  try {
    await fs.promises.unlink(fileOf(projectDir, id));
    return true;
  } catch {
    return false;
  }
}

/** The map's slots and pages a payload uses that the map does not have yet, and the payload with the slots it does have filled in. */
function resolveSteps(
  steps: unknown,
  view: ProjectView,
): { readonly steps: unknown[]; readonly names: string[]; readonly unsafe: boolean } {
  const list: readonly unknown[] = Array.isArray(steps) ? steps : [];
  const names = new Set<string>();
  // A file can be edited by hand, so what a draft may not hold is refused here too: an address that leaves the store, and a
  // search term that is a card, a code or a password.
  let unsafe = false;
  const resolved = list.map((step): unknown => {
    if (!isRecord(step)) return step;
    let next: Record<string, unknown> = step;
    if (typeof step.open === "string") {
      const match = PLACEHOLDER.exec(step.open);
      const name = match?.[1];
      if (name !== undefined) {
        const slot = slotPath(view, name);
        if (slot === null) names.add(`slots.${name}`);
        else next = { ...step, open: slot };
      } else if (!isOpenable(step.open, view)) {
        unsafe = true;
      }
    }
    if (typeof step.search === "string" && !isSearchTerm(step.search)) unsafe = true;
    if (typeof step.page === "string" && !view.pages.includes(step.page))
      names.add(`pages.${step.page}`);
    return next;
  });
  return { steps: resolved, names: [...names].sort(), unsafe };
}

/** The rules folder of a project, where an accepted check is written. */
export const RULES_DIR = "meyar-rules/rules";
const RULE_HEADER =
  "# A rule a model helped to propose. It does NOT run until you approve it: meyar rules approve";

/** The keys of a check rule the engine reads from a payload. Any other key of a payload is never copied. */
const CHECK_RULE_KEYS = [
  "id",
  "title",
  "needs",
  "measure",
  "expect",
  "severity",
  "applies_to",
  "regression",
] as const;

/** The defined elements as the loader reads them: only the kind and whether the element may match many nodes. */
function elementMapOf(
  defined: ReadonlyMap<string, DefinedElement>,
): ReadonlyMap<string, ElementDefinition> {
  return new Map(
    [...defined].map(([id, element]): [string, ElementDefinition] => [
      id,
      { type: element.type, many: element.many },
    ]),
  );
}

/**
 * The text of a check rule for these fields, stamped with the given proposed_by, checked by the loader the run uses.
 * Throws when the rule is not valid. Only the listed keys are copied; the stamp is the one given, never a key of the fields.
 */
export function checkRuleBody(
  fields: Readonly<Record<string, unknown>>,
  proposedBy: ProposedBy,
  defined: ReadonlyMap<string, DefinedElement>,
  constants: ReadonlyMap<string, number>,
): string {
  if (typeof fields.id !== "string") throw new Error("a check rule has an id");
  const rule: Record<string, unknown> = {};
  for (const key of CHECK_RULE_KEYS) {
    if (fields[key] !== undefined) rule[key] = fields[key];
  }
  const body = stringify({ ...rule, proposed_by: proposedBy });
  loadRuleText(`${RULES_DIR}/${fields.id}.yaml`, body, elementMapOf(defined), constants, "project");
  return body;
}

/** The element a check measures, from its payload, or null when the payload does not say. */
function measuredOf(payload: Readonly<Record<string, unknown>>): string | null {
  const measure = payload.measure;
  if (typeof measure !== "object" || measure === null || Array.isArray(measure)) return null;
  const element: unknown = "element" in measure ? measure.element : undefined;
  return typeof element === "string" ? element : null;
}

/**
 * Writes an accepted check to meyar-rules/rules/regress.<id>.yaml with no approval: the run stops on it until a reviewer
 * approves it. The rule is built from the payload's listed keys and checked by the loader; nothing else is written.
 */
async function acceptCheck(
  projectDir: string,
  proposal: ProposalFile,
  view: ProjectView,
  rules: {
    readonly defined: ReadonlyMap<string, DefinedElement>;
    readonly constants: ReadonlyMap<string, number>;
  },
): Promise<AcceptResult> {
  const id = proposal.id;
  const element = measuredOf(proposal.payload);
  if (element === null) return { ok: false, why: "invalid" };
  if (!view.elements.some((item) => item.id === element)) {
    return { ok: false, why: "needs_map_entry", names: [`elements.${element}`] };
  }
  const ruleId = `regress.${id}`;
  if (proposal.payload.id !== ruleId) return { ok: false, why: "invalid" };

  let body: string;
  try {
    body = checkRuleBody(proposal.payload, proposal.proposed_by, rules.defined, rules.constants);
  } catch {
    return { ok: false, why: "invalid" };
  }
  const file = path.join(projectDir, RULES_DIR, `${ruleId}.yaml`);
  if (fs.existsSync(file)) return { ok: false, why: "already_in_rules" };
  await fs.promises.mkdir(path.dirname(file), { recursive: true });
  await writeFileAtomic(file, `${RULE_HEADER} ${ruleId}\n${body}`);
  return { ok: true, id, file: `${RULES_DIR}/${ruleId}.yaml` };
}

/**
 * Appends one persona from a proposal to the personas file, UNAPPROVED: a reviewer stamps it with meyar personas approve. The
 * persona is built from the parsed result only, so a key the proposal was edited to hold is dropped. Nothing else of the file
 * changes, and nothing is written when a check fails.
 */
async function acceptPersona(
  projectDir: string,
  proposal: ProposalFile,
  view: ProjectView,
): Promise<AcceptResult> {
  const file = path.join(projectDir, PERSONAS_FILE);
  const persona = personaOf(proposal.payload, `${PROPOSALS_DIR}/${proposal.id}.yaml`);
  if (persona === null || persona.screenName === null) return { ok: false, why: "invalid" };
  // A proposal file can be edited by hand: the persona must be the one the file is named for, and its title is cleaned again.
  if (persona.id !== proposal.id) return { ok: false, why: "invalid" };
  const title = cleanNote(persona.title, "other");
  if (title === "") return { ok: false, why: "invalid" };

  const text = fs.existsSync(file) ? await fs.promises.readFile(file, "utf8") : null;
  if (text !== null) parsePersonas(file, text);
  const doc =
    text === null
      ? new Document({ version: 1, personas: [] })
      : parseDocument(text, { uniqueKeys: true });
  const seq = doc.get("personas", true);
  if (!isSeq(seq)) throw new Error(`${file} has no personas list`);
  const taken = seq.items.some((item) => isMap(item) && item.get("id") === persona.id);
  if (taken || view.personas.some((existing) => existing.id === persona.id)) {
    return { ok: false, why: "already_in_personas" };
  }

  // A personas list that was empty is written as a block list once it has a persona.
  if (seq.items.length === 0) seq.flow = false;
  seq.add(
    doc.createNode({
      id: persona.id,
      title,
      screen: persona.screenName,
      language: persona.language,
      text_size: persona.text_size,
      dark_mode: persona.dark_mode,
    }),
  );
  await writeFileAtomic(file, doc.toString({ lineWidth: 0 }));
  return { ok: true, id: persona.id, file: PERSONAS_FILE };
}

/**
 * Appends one journey from a proposal to the scenarios file, unapproved. Nothing else of the file changes, and nothing is
 * written when any check fails. The journey is built only from the proposal's id, reason and steps, checked as the loader checks.
 */
export async function acceptProposal(input: {
  readonly projectDir: string;
  readonly id: string;
  readonly scenariosFile: string;
  readonly view: ProjectView;
  /** What a check is checked against: the pack's elements and constants, with the project's own rules. */
  readonly rules?: {
    readonly defined: ReadonlyMap<string, DefinedElement>;
    readonly constants: ReadonlyMap<string, number>;
  };
}): Promise<AcceptResult> {
  const { projectDir, id, scenariosFile, view } = input;
  const proposal = await readProposal(projectDir, id);
  if (proposal === null) return { ok: false, why: "not_found" };
  if (proposal.kind === "check") {
    return input.rules === undefined
      ? { ok: false, why: "unsupported_kind" }
      : acceptCheck(projectDir, proposal, view, input.rules);
  }
  if (proposal.kind === "persona") return acceptPersona(projectDir, proposal, view);
  if (proposal.kind !== "journey") return { ok: false, why: "unsupported_kind" };

  const resolved = resolveSteps(proposal.payload.steps, view);
  if (resolved.unsafe) return { ok: false, why: "invalid" };
  if (resolved.names.length > 0)
    return { ok: false, why: "needs_map_entry", names: resolved.names };

  const checked = parseOne(
    `${PROPOSALS_DIR}/${id}.yaml`,
    {
      id: proposal.id,
      title: typeof proposal.payload.title === "string" ? proposal.payload.title : proposal.reason,
      ...(view.platform === "web" ? {} : { platform: view.platform }),
      steps: resolved.steps,
    },
    view.platform,
  );
  if (checked === null) return { ok: false, why: "invalid" };

  const text = fs.existsSync(scenariosFile)
    ? await fs.promises.readFile(scenariosFile, "utf8")
    : null;
  if (text !== null) parseScenarios(scenariosFile, text, view.platform);
  const doc =
    text === null
      ? new Document({ version: 1, scenarios: [] })
      : parseDocument(text, { uniqueKeys: true });
  const seq = doc.get("scenarios", true);
  if (!isSeq(seq)) throw new Error(`${scenariosFile} has no scenarios list`);
  const taken = seq.items.some((item) => isMap(item) && item.get("id") === id);
  if (taken || view.journeyIds.includes(id)) return { ok: false, why: "already_in_scenarios" };

  // A scenarios list that was empty is written as a block list once it has a journey.
  if (seq.items.length === 0) seq.flow = false;
  seq.add(
    doc.createNode({
      id: checked.id,
      title: checked.title,
      ...(checked.platform === "web" ? {} : { platform: checked.platform }),
      steps: checked.steps.map(stepToFile),
    }),
  );
  await writeFileAtomic(scenariosFile, doc.toString({ lineWidth: 0 }));
  return { ok: true, id, file: scenariosFile };
}
