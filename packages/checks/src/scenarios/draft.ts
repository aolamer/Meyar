import { z } from "zod";
import { closestNames } from "../closest.js";
import { type ParsedFile, parseStructured } from "../files.js";
import { isAbsent, type MeyarMap } from "../map/schema.js";
import { LANGUAGE_CODE, PLATFORMS, type Platform } from "../profile.js";
import { elementsOfStep } from "../run/choice.js";
import {
  ALL_VERBS,
  journeyText,
  ORDER_VERBS,
  orderStepProblem,
  type RawStep,
  SCENARIO_ID,
  StepSchema,
  toStep,
  verbsOf,
} from "../run/scenario.js";
import type { ElementFacts } from "../safety/gate.js";
import { journeyPressAllowed } from "../safety/journey.js";

/**
 * A drafted journey, as an agent writes it from the developer's words: the checks that need no
 * store (the file, the steps, the words that may not hold an approval) and the views that the
 * propose and approve commands print. Nothing here opens a page.
 */

/** Why no journey can do a part of a scenario. The sentence for each is in WHY_SENTENCE. */
export const WHY_CODES = [
  "sign_in",
  "captcha",
  "one_time_code",
  "pay",
  "order",
  "typed_text",
  "form_or_review",
  "server_event",
] as const;
export type WhyCode = (typeof WHY_CODES)[number];

const WHY_SENTENCE: Readonly<Record<WhyCode, string>> = {
  sign_in: "Meyar does not sign in or make an account, so a person does that part by hand.",
  captcha: "Meyar cannot pass a CAPTCHA, so a person does that part by hand.",
  one_time_code: "Meyar cannot type a one-time code, so a person does that part by hand.",
  pay: "Meyar does not pay, so a person does that part by hand.",
  order: "Meyar does not place an order from a journey, so a person does that part by hand.",
  typed_text:
    "Meyar types only search words, a coupon code and your own contact details, so this text stays with a person.",
  form_or_review: "Meyar does not send a form or a review.",
  server_event: "An event the store's server sends cannot be seen from the page.",
};

/** The words that may never stand in a draft: only the developer approves, in their own terminal. */
const APPROVAL_WORDS: ReadonlySet<string> = new Set(["approved", "approval", "hash"]);

/** Control and bidi characters: a line of text must not hide what it says. Shared with the picks file. */
const CONTROL_OR_BIDI = /[\p{Cc}‪-‮⁦-⁩]/gu;

/** Text as a command prints it: control and bidi characters removed, and the spaces tidied. */
export function printable(text: string): string {
  return text.replace(CONTROL_OR_BIDI, "").replace(/\s+/gu, " ").trim();
}

/** Whether a text holds a control or a bidi character anywhere. */
export function hasControlOrBidi(text: string): boolean {
  return /[\p{Cc}‪-‮⁦-⁩]/u.test(text);
}

/** A problem with a draft: the line it is on (0 when none applies) and what to do about it. */
export interface Problem {
  readonly line: number;
  readonly message: string;
}

export interface DraftJourney {
  readonly id: string;
  readonly title: string;
  readonly from: string | null;
  readonly platform: Platform;
  readonly language: string | null;
  readonly steps: readonly RawStep[];
  /** The line of each step, in order, for a problem that names one. */
  readonly stepLines: readonly number[];
  readonly line: number;
}

export interface DraftCannot {
  readonly part: string;
  readonly why: WhyCode;
  readonly line: number;
}

export interface Draft {
  readonly journeys: readonly DraftJourney[];
  readonly cannot: readonly DraftCannot[];
}

export interface DraftCheck {
  readonly draft: Draft;
  readonly problems: readonly Problem[];
}

const MAX_JOURNEYS = 40;
const MAX_STEPS = 40;
const MAX_CANNOT = 20;
const SHAPE =
  "The step is not written in a shape a verb takes: check the verb's spelling, its value and its page.";
const PART_MESSAGE =
  "part is 1 to 200 characters on one line, with no control or bidi characters: say what the part is, in your own words";
const APP_NAMES: Readonly<Record<Platform, string>> = {
  web: "the web",
  android: "Android",
  ios: "iOS",
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The name of a step as written: its verb, which is the first key that is not its page or variant. */
function stepNameOf(raw: unknown): string | null {
  if (typeof raw === "string") return raw;
  if (!isRecord(raw)) return null;
  return Object.keys(raw).find((key) => key !== "page" && key !== "variant") ?? null;
}

/** One written step of each verb. A refusal shows the verb's own, so its writer need not guess the shape. */
export const STEP_EXAMPLES: Readonly<Record<(typeof ALL_VERBS)[number], string>> = {
  open: "{ open: /product/coffee, page: product }",
  search: "{ search: coffee, page: results }",
  sort: "{ sort: price_asc, page: sorted }",
  add_to_cart: "{ add_to_cart: true, page: cart }",
  checkout: "checkout",
  fill_contact: "{ fill_contact: phone, page: checkout_phone }",
  consent: "{ consent: accept }",
  open_item: "{ open_item: { list: catalogue.items, place: 1 }, page: product }",
  choose: "{ choose: { element: own.size, option: M }, page: product }",
  press: "{ press: own.favourite, page: product }",
  open_cart: "{ open_cart: true, page: cart }",
  set_quantity: "{ set_quantity: 3, page: cart }",
  remove_from_cart: "{ remove_from_cart: true, page: cart }",
  apply_coupon: "{ apply_coupon: CODE, page: cart }",
  switch_language: "{ switch_language: en, page: home_english }",
  back: "{ back: true, page: category }",
  sign_in: "{ sign_in: test_account }",
  place_order: "{ place_order: cash_on_delivery }",
};

/**
 * One step of a draft, checked the way the scenarios file checks it: its verb is known, the platform
 * has it, and its shape is the one the parser of run/scenario.ts reads. The message names the fix.
 */
function checkStep(
  raw: unknown,
  platform: Platform,
  journey: string,
): { readonly step: RawStep } | { readonly message: string } {
  const name = stepNameOf(raw);
  if (name === null) return { message: SHAPE };
  if (!(ALL_VERBS as readonly string[]).includes(name)) {
    const closest = closestNames(name, ALL_VERBS);
    const hint = closest.length === 0 ? "" : ` Closest steps: ${closest.join(", ")}.`;
    return {
      message: `unknown step "${printable(name)}".${hint} The steps of ${APP_NAMES[platform]}: ${verbsOf(platform).join(", ")}.`,
    };
  }
  const allowed: readonly string[] =
    platform === "web" ? [...verbsOf(platform), ...ORDER_VERBS] : verbsOf(platform);
  if (!allowed.includes(name)) {
    return {
      message:
        platform === "web"
          ? `The verb ${name} is not available yet. Available: ${allowed.join(", ")}`
          : `Journey ${journey} uses ${name}, which is not available on ${APP_NAMES[platform]}. Available: ${allowed.join(", ")}`,
    };
  }
  const parsed = StepSchema.safeParse(raw);
  if (!parsed.success) {
    const why = parsed.error.issues[0]?.message ?? SHAPE;
    const example = STEP_EXAMPLES[name as keyof typeof STEP_EXAMPLES];
    return { message: `${why.replace(/\.$/u, "")}. Write ${name} like this: - ${example}` };
  }
  return { step: toStep(parsed.data) };
}

/** Walks the whole draft for an approval word at any level, so each is named with its line. */
function approvalProblems(parsed: ParsedFile, data: unknown): Problem[] {
  const found: Problem[] = [];
  const walk = (node: unknown, at: PropertyKey[]): void => {
    if (Array.isArray(node)) {
      node.forEach((item, index) => {
        walk(item, [...at, index]);
      });
      return;
    }
    if (!isRecord(node)) return;
    for (const key of Object.keys(node)) {
      if (APPROVAL_WORDS.has(key)) {
        found.push({
          line: parsed.lineOf([...at, key]),
          message: `A draft cannot hold an approval (${key}). Only the developer approves, in their own terminal, with meyar scenarios approve. Remove this line.`,
        });
      }
      walk(node[key], [...at, key]);
    }
  };
  walk(data, []);
  return found;
}

/** Reports each key that the draft does not know, except an approval word, which is reported already. */
function unknownKeys(
  record: Record<string, unknown>,
  allowed: readonly string[],
  at: PropertyKey[],
  parsed: ParsedFile,
  problems: Problem[],
): void {
  for (const key of Object.keys(record)) {
    if (allowed.includes(key) || APPROVAL_WORDS.has(key)) continue;
    problems.push({
      line: parsed.lineOf([...at, key]),
      message: `unknown key ${printable(key)}. A draft holds ${allowed.join(", ")}.`,
    });
  }
}

/** Checks one scalar field with its schema and records each issue with its line. */
function field<T>(
  schema: z.ZodType<T>,
  value: unknown,
  at: PropertyKey[],
  parsed: ParsedFile,
  problems: Problem[],
): T | undefined {
  const result = schema.safeParse(value);
  if (result.success) return result.data;
  for (const issue of result.error.issues) {
    problems.push({ line: parsed.lineOf([...at, ...issue.path]), message: issue.message });
  }
  return undefined;
}

const IdField = z
  .string({ message: "id is lower-case words joined by hyphens, such as checkout-journey" })
  .regex(SCENARIO_ID, {
    message: "id is lower-case words joined by hyphens, such as checkout-journey",
  });
const TitleField = z
  .string({ message: "title is text of 1 to 200 characters" })
  .min(1, {
    message: "title is text of 1 to 200 characters",
  })
  .max(200, { message: "title is text of 1 to 200 characters" });
const FromField = z
  .string({ message: "from is a pack template's id, lower-case words joined by hyphens" })
  .regex(SCENARIO_ID, {
    message: "from is a pack template's id, lower-case words joined by hyphens",
  });
const PlatformField = z.enum(PLATFORMS, {
  message: `platform is one of ${PLATFORMS.join(", ")}`,
});
const LanguageField = z
  .string({ message: "language is a two-letter language code such as ar" })
  .regex(LANGUAGE_CODE, { message: "language is a two-letter language code such as ar" });
const PartField = z
  .string({ message: PART_MESSAGE })
  .min(1, { message: PART_MESSAGE })
  .max(200, { message: PART_MESSAGE })
  .refine((part) => !hasControlOrBidi(part), { message: PART_MESSAGE });
const WhyField = z.enum(WHY_CODES, {
  message: `why is one of ${WHY_CODES.join(", ")}`,
});

/** A journey's fields and steps. Every problem is recorded; a journey with one is never proposed. */
function readJourney(
  entry: Record<string, unknown>,
  index: number,
  defaultPlatform: Platform,
  parsed: ParsedFile,
  problems: Problem[],
): DraftJourney | null {
  const at: PropertyKey[] = ["scenarios", index];
  const line = parsed.lineOf(at);
  const before = problems.length;
  unknownKeys(
    entry,
    ["id", "title", "from", "platform", "language", "steps"],
    at,
    parsed,
    problems,
  );
  const id = field(IdField, entry.id, at, parsed, problems);
  const title = field(TitleField, entry.title, at, parsed, problems);
  const from =
    entry.from === undefined ? null : (field(FromField, entry.from, at, parsed, problems) ?? null);
  const platform =
    entry.platform === undefined
      ? defaultPlatform
      : field(PlatformField, entry.platform, at, parsed, problems);
  const language =
    entry.language === undefined
      ? null
      : (field(LanguageField, entry.language, at, parsed, problems) ?? null);
  const rawSteps: unknown[] = Array.isArray(entry.steps) ? entry.steps : [];
  const steps: RawStep[] = [];
  const stepLines: number[] = [];
  if (rawSteps.length === 0 || rawSteps.length > MAX_STEPS) {
    problems.push({
      line: parsed.lineOf([...at, "steps"]),
      message: `steps is a list of 1 to ${MAX_STEPS} steps`,
    });
  } else if (platform !== undefined && id !== undefined) {
    rawSteps.forEach((raw, stepIndex) => {
      const stepLine = parsed.lineOf([...at, "steps", stepIndex]);
      const checked = checkStep(raw, platform, id);
      if ("message" in checked) {
        problems.push({ line: stepLine, message: checked.message });
        return;
      }
      steps.push(checked.step);
      stepLines.push(stepLine);
    });
    const broken = problems.length > before ? null : orderStepProblem(id, steps, platform);
    if (broken !== null) {
      problems.push({ line: stepLines[broken.index] ?? line, message: broken.message });
    }
    // A browser starts on no page at all, so a web journey that does not open one first can only end as a stale map.
    const first = steps[0];
    if (
      problems.length === before &&
      platform === "web" &&
      first !== undefined &&
      first.verb !== "open"
    ) {
      problems.push({
        line: stepLines[0] ?? line,
        message: `the first step opens a page of the store, and this one is ${first.verb}: write a step before it, such as open: / with page: home`,
      });
    }
  }
  if (
    problems.length > before ||
    id === undefined ||
    title === undefined ||
    platform === undefined
  ) {
    return null;
  }
  return {
    id,
    title,
    from,
    platform,
    language,
    steps,
    stepLines,
    line,
  };
}

/**
 * Checks a draft's text as a file, with no store: YAML or JSON, `version: 1`, the journeys, the
 * cannot list, and no approval at any level. Every problem is returned with its line. A file that
 * is not YAML or JSON throws the file error of the other files, as the scenarios file does.
 */
export function checkDraft(file: string, text: string, platform: Platform): DraftCheck {
  const parsed = parseStructured(file, text);
  const problems: Problem[] = approvalProblems(parsed, parsed.data);
  const data = parsed.data;
  if (!isRecord(data)) {
    problems.push({
      line: 1,
      message: "A draft is a map with version: 1, scenarios and, optionally, cannot.",
    });
    return { draft: { journeys: [], cannot: [] }, problems };
  }
  unknownKeys(data, ["version", "scenarios", "cannot"], [], parsed, problems);
  if (data.version !== 1) {
    problems.push({ line: parsed.lineOf(["version"]), message: "version is 1" });
  }

  const scenarios = data.scenarios === undefined ? [] : data.scenarios;
  if (!Array.isArray(scenarios) || scenarios.length > MAX_JOURNEYS) {
    problems.push({
      line: parsed.lineOf(["scenarios"]),
      message: `scenarios is a list of at most ${MAX_JOURNEYS} journeys`,
    });
  }
  const list: unknown[] = Array.isArray(scenarios) ? scenarios : [];

  const cannotRaw = data.cannot === undefined ? [] : data.cannot;
  const cannot: DraftCannot[] = [];
  if (!Array.isArray(cannotRaw) || cannotRaw.length > MAX_CANNOT) {
    problems.push({
      line: parsed.lineOf(["cannot"]),
      message: `cannot is a list of at most ${MAX_CANNOT} parts, each with part and why`,
    });
  } else {
    cannotRaw.forEach((item: unknown, index: number) => {
      const at: PropertyKey[] = ["cannot", index];
      if (!isRecord(item)) {
        problems.push({
          line: parsed.lineOf(at),
          message: "a cannot part is a map with part and why",
        });
        return;
      }
      unknownKeys(item, ["part", "why"], at, parsed, problems);
      const part = field(PartField, item.part, at, parsed, problems);
      const why = field(WhyField, item.why, at, parsed, problems);
      if (part !== undefined && why !== undefined) {
        cannot.push({ part, why, line: parsed.lineOf(at) });
      }
    });
  }

  const journeys: DraftJourney[] = [];
  list.forEach((entry: unknown, index: number) => {
    if (!isRecord(entry)) {
      problems.push({
        line: parsed.lineOf(["scenarios", index]),
        message: "a journey is a map with id, title and steps",
      });
      return;
    }
    const journey = readJourney(entry, index, platform, parsed, problems);
    if (journey !== null) journeys.push(journey);
  });

  const seen = new Set<string>();
  for (const journey of journeys) {
    if (seen.has(journey.id)) {
      problems.push({
        line: parsed.lineOf([
          "scenarios",
          list.findIndex((entry) => isRecord(entry) && entry.id === journey.id),
          "id",
        ]),
        message: `${journey.id} appears twice in the draft: give one of them another id`,
      });
    }
    seen.add(journey.id);
  }
  if (journeys.length === 0 && cannot.length === 0 && problems.length === 0) {
    problems.push({
      line: 1,
      message:
        "A draft needs at least one journey, or a cannot list that says what no journey can do.",
    });
  }
  return { draft: { journeys, cannot }, problems };
}

/** Where a scenario's map entry is read from: the web's elements, or an app's, the one the platform runs. */
export interface MapEntry {
  readonly absent: boolean;
  /** The words the map holds for the control, from its find (name on the web, text on an app). */
  readonly name: string | null;
  /** A selector, an app id or a role with no name: the control's words are then known only on the page or the screen. */
  readonly locator: { readonly kind: "css" | "id" | "role"; readonly value: string } | null;
  readonly page: string;
}

/** The map entry of one element on a platform, or undefined when the map does not have it. */
export function mapEntryOf(map: MeyarMap, platform: Platform, id: string): MapEntry | undefined {
  if (platform === "web") {
    const element = map.elements[id];
    if (element === undefined) return undefined;
    if (isAbsent(element)) return { absent: true, name: null, locator: null, page: element.page };
    const find = element.find;
    return {
      absent: false,
      name: find.name ?? null,
      locator:
        find.css === undefined
          ? { kind: "role", value: find.role ?? "" }
          : { kind: "css", value: find.css },
      page: element.page,
    };
  }
  const part = platform === "android" ? map.android : map.ios;
  const element = part?.elements[id];
  if (element === undefined) return undefined;
  if ("state" in element) return { absent: true, name: null, locator: null, page: element.screen };
  const find = element.find;
  return {
    absent: false,
    name: find.text ?? find.name ?? null,
    locator:
      find.id === undefined
        ? { kind: "role", value: find.role ?? "" }
        : { kind: "id", value: find.id },
    page: element.screen,
  };
}

/** The verbs that press a control, so that their elements are controls of the journey. */
const PRESSING: ReadonlySet<string> = new Set([
  "open_item",
  "choose",
  "press",
  "open_cart",
  "set_quantity",
  "remove_from_cart",
  "apply_coupon",
  "switch_language",
  "sort",
  "add_to_cart",
  "checkout",
  "consent",
]);

/**
 * Whether the words a map holds for a control are refused for this step under the safety rules. It asks
 * the rules that the run asks (journeyPressAllowed) with the name alone and reads only the wording refusal,
 * so a name is judged the same way here and on a page.
 */
export function refusedNameFor(verb: string, name: string): boolean {
  if (verb !== "press" && verb !== "open_item" && verb !== "choose") return false;
  const facts: ElementFacts = {
    role: "button",
    name,
    visibleText: "",
    value: "",
    tag: "button",
    inputType: null,
    submits: false,
    formMethod: null,
    formAction: null,
    formFields: [],
    typedFields: 0,
    fieldKind: null,
    linkTarget: null,
  };
  const decision = journeyPressAllowed({
    step: verb,
    facts,
    option: null,
    typed: null,
    phase: "browse",
    scope: { allows: () => true },
    consentWords: [],
    checkoutControlVisible: false,
    couponForm: null,
  });
  return !decision.allowed && decision.reason === "wording";
}

/** A control of a step as the review shows it: its element, its words, and what the map says of it. */
export interface ControlView {
  readonly element: string;
  readonly words: string;
  readonly state: "mapped" | "unmapped" | "absent" | "unknown";
}

export interface StepView {
  readonly number: number;
  /** The step in words. A coupon code is written as (code) when the view hides codes. */
  readonly text: string;
  readonly controls: readonly ControlView[];
}

export interface JourneyView {
  readonly id: string;
  readonly title: string;
  readonly platform: Platform;
  readonly language: string | null;
  readonly line: string;
  readonly steps: readonly StepView[];
  /** The pages a step lands on that no element, rule or earlier journey uses: a note, not an error. */
  readonly newPages: readonly string[];
}

/** A step's text, with a coupon code hidden when the view is for a machine. */
export function hideCode(step: RawStep, hideCodes: boolean): RawStep {
  return hideCodes && step.verb === "apply_coupon" ? { ...step, target: "(code)" } : step;
}

function stepTextOf(step: RawStep, hideCodes: boolean): string {
  return journeyText([hideCode(step, hideCodes)]);
}

/** The words of one control, from the map, in the form the review prints. */
function wordsOf(
  entry: MapEntry | undefined,
  map: MeyarMap | null,
  platform: Platform,
): Pick<ControlView, "words" | "state"> {
  if (map === null) {
    return { state: "unknown", words: "the map cannot be read, so its words are not shown" };
  }
  if (entry === undefined) return { state: "unmapped", words: "not in the map yet" };
  if (entry.absent) {
    return { state: "absent", words: "marked absent in the map: the page does not show it" };
  }
  if (entry.name !== null) return { state: "mapped", words: `"${printable(entry.name)}"` };
  const where = platform === "web" ? "page" : "screen";
  const how = { css: "with the selector", id: "with the id", role: "by its role" };
  const { kind, value } = entry.locator ?? { kind: "role", value: "" };
  return {
    state: "mapped",
    words: `known only on the ${where}, ${how[kind]} ${printable(value)}`,
  };
}

/** The controls a step presses, with the words the map holds for each. */
function controlsOf(step: RawStep, platform: Platform, map: MeyarMap | null): ControlView[] {
  if (!PRESSING.has(step.verb)) return [];
  return elementsOfStep(step).map((element) => ({
    element,
    ...wordsOf(map === null ? undefined : mapEntryOf(map, platform, element), map, platform),
  }));
}

/**
 * The review of one journey: every step in words, the controls it presses with their words, and the
 * pages it lands on that the caller does not yet know. `knownPages` is updated, so a page is new once.
 */
export function reviewOf(
  journey: {
    readonly id: string;
    readonly title: string;
    readonly platform: Platform;
    readonly language?: string | null;
    readonly steps: readonly RawStep[];
  },
  map: MeyarMap | null,
  knownPages: Set<string>,
  hideCodes: boolean,
): JourneyView {
  const steps = journey.steps.map(
    (step, index): StepView => ({
      number: index + 1,
      text: stepTextOf(step, hideCodes),
      controls: controlsOf(step, journey.platform, map),
    }),
  );
  const newPages: string[] = [];
  for (const step of journey.steps) {
    const page = step.page;
    // With no map there is nothing to compare a page with, so no page is called new.
    if (map === null || page === null || knownPages.has(page)) continue;
    newPages.push(page);
    knownPages.add(page);
  }
  return {
    id: journey.id,
    title: journey.title,
    platform: journey.platform,
    language: journey.language ?? null,
    line: journeyText(journey.steps.map((step) => hideCode(step, hideCodes))),
    steps,
    newPages: [...new Set(newPages)],
  };
}

/** The pages the map and a scenarios file already use: the names no journey has to introduce. */
export function knownPagesOf(
  map: MeyarMap | null,
  journeys: readonly { readonly steps: readonly RawStep[] }[],
): Set<string> {
  const known = new Set<string>();
  if (map !== null) {
    for (const element of Object.values(map.elements)) known.add(element.page);
    for (const part of [map.android, map.ios]) {
      for (const element of Object.values(part?.elements ?? {})) {
        known.add(element.screen);
      }
    }
  }
  for (const journey of journeys) {
    for (const step of journey.steps) if (step.page !== null) known.add(step.page);
  }
  return known;
}

/**
 * The text of a journey's review, one line per fact. A proposal shows only the steps that press
 * something (`allSteps` false); an approval shows every step, as FR-070 asks.
 */
export function reviewLines(view: JourneyView, allSteps: boolean): string[] {
  const lines = [`${view.id}  ${view.line}`];
  for (const step of view.steps) {
    if (!allSteps && step.controls.length === 0) continue;
    lines.push(`  step ${step.number}  ${step.text}`);
    for (const control of step.controls) {
      lines.push(`    ${control.element}  ${control.words}`);
    }
  }
  return lines;
}

/** The facts a journey needs that the steps alone do not say: missing elements, absent ones, new pages. */
export function reviewNotes(view: JourneyView): string[] {
  const notes: string[] = [];
  const explore =
    view.platform === "web"
      ? "meyar explore <address>"
      : `meyar explore --platform ${view.platform}`;
  for (const step of view.steps) {
    for (const control of step.controls) {
      if (control.state === "unmapped") {
        notes.push(
          `  not in the map: ${control.element} (step ${step.number}). Propose it: ${explore}`,
        );
      }
      if (control.state === "absent") {
        notes.push(
          `  absent in the map: ${control.element} (step ${step.number}), so the journey stops there.`,
        );
      }
    }
  }
  for (const page of view.newPages) {
    notes.push(
      `  note: page ${printable(page)} is used by no element, rule or earlier journey. A new name is allowed: check it is spelled as you mean.`,
    );
  }
  return notes;
}

/** The sentence that says why no journey can do a part of the scenario. */
export function whySentence(why: WhyCode): string {
  return WHY_SENTENCE[why];
}

/** Text of a cannot part as the review prints it: the part with control characters removed. */
export function cannotText(part: string): string {
  return printable(part);
}

/** A step's verb with its element, for a problem that names the step without its value. */
export function stepLabel(number: number, step: RawStep): string {
  return `step ${number} (${step.verb.replaceAll("_", " ")})`;
}

/**
 * What is wrong with an `open` or a `search` that holds a name in place of its value, or null. The map's `slots` give names
 * to addresses, but only a pack's template has them filled in: a journey holds the address itself. Left alone, `open: product`
 * would open a page /product that the store does not have, and the journey would end as a stale map.
 */
function nameForValue(step: RawStep, map: MeyarMap | null): string | null {
  if (step.target === null) return null;
  const name = step.target.replace(/^\{(.*)\}$/u, "$1");
  const inBraces = name !== step.target;
  const value = map?.slots !== undefined && Object.hasOwn(map.slots, name) ? map.slots[name] : null;
  const write = value ? ` ${printable(name)} is a name in the map: write ${printable(value)}.` : "";
  if (step.verb === "open") {
    if (/^(?:\/|https?:\/\/)/iu.test(step.target)) return null;
    return `opens ${printable(step.target)}, which is no address: write a path of the store that starts with /, such as /category/dates.${write}`;
  }
  // A shopper may search for a word that is also a name, such as product; search_term is nobody's search.
  if (step.verb === "search" && (inBraces || (value && name.includes("_")))) {
    return `searches for ${printable(step.target)}: write the words the shopper types.${write}`;
  }
  return null;
}

/**
 * The problems a draft has against the project: an id already in the scenarios file, an element that
 * neither the pack nor the project defines, and a control whose words the safety rules refuse for the step.
 */
export function checkAgainstProject(
  draft: Draft,
  context: {
    readonly scenariosName: string;
    readonly elements: ReadonlySet<string>;
    readonly map: MeyarMap | null;
    readonly existingOurs: (platform: Platform) => ReadonlySet<string>;
    readonly existingTheirs: (platform: Platform) => ReadonlySet<string>;
  },
): Problem[] {
  const problems: Problem[] = [];
  for (const journey of draft.journeys) {
    if (context.existingOurs(journey.platform).has(journey.id)) {
      problems.push({
        line: journey.line,
        message: `${journey.id} is already in ${context.scenariosName}: give this journey another id, or edit that file yourself.`,
      });
    } else if (context.existingTheirs(journey.platform).has(journey.id)) {
      problems.push({
        line: journey.line,
        message: `${journey.id} is a journey of another platform in ${context.scenariosName}: give this journey another id.`,
      });
    }
    journey.steps.forEach((step, index) => {
      const line = journey.stepLines[index] ?? journey.line;
      for (const element of elementsOfStep(step)) {
        if (context.elements.has(element)) continue;
        const closest = closestNames(element, [...context.elements]);
        const hint = closest.length === 0 ? "" : ` Closest names: ${closest.join(", ")}.`;
        problems.push({
          line,
          message: `${stepLabel(index + 1, step)} names ${element}, which neither the pack nor your project defines.${hint} To add your own, declare it in meyar-rules/elements.yaml with an id that starts with own., such as own.<name>.`,
        });
      }
      if (journey.platform !== "web") return;
      const named = nameForValue(step, context.map);
      if (named !== null) {
        problems.push({ line, message: `${stepLabel(index + 1, step)} ${named}` });
      }
      if (context.map === null || step.target === null) return;
      const entry = mapEntryOf(context.map, "web", step.target);
      if (entry === undefined || entry.name === null) return;
      if (refusedNameFor(step.verb, entry.name)) {
        problems.push({
          line,
          message: `${stepLabel(index + 1, step)} presses ${step.target}, whose words "${printable(entry.name)}" the safety rules refuse for this step. Leave the step out, or name the part under cannot.`,
        });
      }
    });
  }
  return problems;
}
