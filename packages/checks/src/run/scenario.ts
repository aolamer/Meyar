import { createHash } from "node:crypto";
import fs from "node:fs";
import { z } from "zod";
import { METHOD_NAME } from "../config/orders.js";
import { FileError, type ParsedFile, parseStructured, validateFile } from "../files.js";
import { ElementIdSchema } from "../map/schema.js";
import { LANGUAGE_CODE, PLATFORMS, type Platform } from "../profile.js";
import { RunError } from "../scan/errors.js";

/** Every verb a journey file may hold. Only the last two order, and no command but `meyar orders run` takes those. */
export const ALL_VERBS = [
  "open",
  "search",
  "open_item",
  "choose",
  "press",
  "sort",
  "add_to_cart",
  "open_cart",
  "set_quantity",
  "remove_from_cart",
  "apply_coupon",
  "back",
  "checkout",
  "fill_contact",
  "switch_language",
  "consent",
  // Order verbs (spec 010, contracts/orders.md): a sign-in and an order. They are never a `Verb`: the runner cannot hold them.
  "sign_in",
  "place_order",
] as const;

/** The verbs only `meyar orders run` may take: a sign-in and the order itself. Refused by every other command. */
export const ORDER_VERBS = ["sign_in", "place_order"] as const;
export type OrderVerb = (typeof ORDER_VERBS)[number];

/** The one thing every other command says when a journey has an order step. */
export const ORDER_REFUSAL = "only meyar orders run places an order";

/**
 * The consent step (spec 008): presses the banner's accept element. The web runs it; an app does not, so it is listed
 * in APP_VERBS' exclusions below and refused on an app journey.
 */
export const CONSENT_VERB = "consent" as const;

/** The verbs the engine runs so far. */
export const AVAILABLE_VERBS = [
  "open",
  "search",
  "sort",
  "add_to_cart",
  "checkout",
  "fill_contact",
  CONSENT_VERB,
  "open_item",
  "choose",
  "open_cart",
  "set_quantity",
  "remove_from_cart",
  "apply_coupon",
  "press",
  "switch_language",
  "back",
] as const;

/**
 * The verbs only the web runs: `search` needs a search box the app does not have yet, `consent` presses a cookie banner
 * only a web page shows, and the steps of spec 010 (T072 to T074) read links, selects, the cart's own controls and the
 * store's language control, which an app has none of; `back` goes back a page of the browser.
 */
const WEB_ONLY_VERBS: ReadonlySet<string> = new Set([
  "search",
  CONSENT_VERB,
  "open_item",
  "choose",
  "open_cart",
  "set_quantity",
  "remove_from_cart",
  "apply_coupon",
  "press",
  "switch_language",
  "back",
]);

/** The verbs an app journey (Android or iOS) may use: every verb the engine runs except the web-only ones. */
export const APP_VERBS: readonly Verb[] = AVAILABLE_VERBS.filter(
  (verb) => !WEB_ONLY_VERBS.has(verb),
);
/** The same list under its Android name, kept for the Android tests and callers. */
export const ANDROID_VERBS: readonly Verb[] = APP_VERBS;

/** The verbs a read-only production run may press: steps that only look. Every other verb is refused (deny by default). */
export const READ_ONLY_VERBS = ["open", "sort"] as const;

/** How each app platform is named in a message. */
const APP_NAMES: Readonly<Record<"android" | "ios", string>> = { android: "Android", ios: "iOS" };

/** The verbs a platform runs. A journey that uses another one is refused before any run. */
export function verbsOf(platform: Platform): readonly Verb[] {
  return platform === "web" ? AVAILABLE_VERBS : APP_VERBS;
}

/** Verbs that act on what they are told: words to search for, an order, a part of a form. */
const VERBS_WITH_TARGET: ReadonlySet<string> = new Set(["search", "sort", "fill_contact"]);

export const SORT_ORDERS = ["price_asc", "price_desc"] as const;
export const CONTACT_PARTS = ["phone", "address"] as const;
export const SEARCH_VARIANTS = ["spelling"] as const;
export type Verb = (typeof AVAILABLE_VERBS)[number];

const PageName = z
  .string()
  .regex(/^[a-z][a-z0-9_]*$/u, { message: "one lower-case word, such as checkout" });
const VerbName = z.enum(ALL_VERBS);

const IsoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/u, { message: "a date such as 2026-12-06" });
export const SCENARIO_ID = /^[a-z][a-z0-9_-]*$/u;
const SCENARIO_HASH = /^sha256:[0-9a-f]{64}$/u;

/** The developer's approval of one scenario: the day, and a fingerprint of the id and steps approved. */
const ApprovalSchema = z.object({ on: IsoDate, hash: z.string().regex(SCENARIO_HASH) }).strict();

/** The steps that need an object (`press: own.favourite`), so a bare one of them is refused. */
const OBJECT_VERBS = [
  CONSENT_VERB,
  "open_item",
  "choose",
  "press",
  "set_quantity",
  "apply_coupon",
  "switch_language",
] as const;
/** A bare verb takes no target; the consent step needs its object (`consent: accept`), so it is never bare. */
const BareStep = VerbName.exclude([...OBJECT_VERBS, ...ORDER_VERBS]);
const OpenStep = z.object({ open: z.string().min(1).max(500), page: PageName }).strict();
const AddToCartStep = z.object({ add_to_cart: z.literal(true), page: PageName }).strict();
const CheckoutStep = z.object({ checkout: z.literal(true), page: PageName }).strict();
/** Types words into the store's search box. `variant: spelling` writes them the way a shopper might. */
const SearchStep = z
  .object({
    search: z.string().min(1).max(100),
    variant: z.enum(SEARCH_VARIANTS).optional(),
    page: PageName,
  })
  .strict();
const SortStep = z.object({ sort: z.enum(SORT_ORDERS), page: PageName }).strict();
/** Types the contact details the project supplied into a checkout form; it never submits the form. */
const FillContactStep = z.object({ fill_contact: z.enum(CONTACT_PARTS), page: PageName }).strict();
/** Presses the store's accept button on the cookie banner, if there is one; with no banner the step is done and the journey goes on. */
const ConsentStep = z.object({ consent: z.literal("accept"), page: PageName.optional() }).strict();

/** A whole number from 1 to 10: a place in a list, or a quantity. */
const PlaceNumber = z
  .number({ message: "a whole number from 1 to 10, such as 1" })
  .int({ message: "a whole number from 1 to 10, such as 1" })
  .min(1, { message: "a whole number from 1 to 10, such as 1" })
  .max(10, { message: "a whole number from 1 to 10, such as 1" });
/** The words of an option a `choose` step takes: a size, a colour, a city. */
const OptionText = z
  .string()
  .min(1, { message: "the option as the page shows it, 1 to 100 characters" })
  .max(100, { message: "the option as the page shows it, 1 to 100 characters" });
/** A coupon code the developer wrote: letters, digits, hyphens and underscores, 1 to 40 characters. */
const CouponCode = z.string().regex(/^[\p{L}\p{N}_-]{1,40}$/u, {
  message: "a coupon code: letters, digits, hyphens and underscores, up to 40 characters",
});
/** Takes the item at one place of a list (1 to 10). The list is an element of the map; the page is required. */
const OpenItemStep = z
  .object({
    open_item: z.object({ list: ElementIdSchema, place: PlaceNumber }).strict(),
    page: PageName,
  })
  .strict();
/** Takes one shown option of a select, a radio group or a list of buttons. */
const ChooseStep = z
  .object({
    choose: z.object({ element: ElementIdSchema, option: OptionText }).strict(),
    page: PageName.optional(),
  })
  .strict();
/** Presses one control the project named (a tab, a favourite button). */
const PressStep = z.object({ press: ElementIdSchema, page: PageName.optional() }).strict();
const OpenCartStep = z.object({ open_cart: z.literal(true), page: PageName }).strict();
/** Sets the quantity of the cart's line: a whole number from 1 to 10. */
const SetQuantityStep = z.object({ set_quantity: PlaceNumber, page: PageName.optional() }).strict();
const RemoveFromCartStep = z.object({ remove_from_cart: z.literal(true), page: PageName }).strict();
const ApplyCouponStep = z.object({ apply_coupon: CouponCode, page: PageName.optional() }).strict();
const SwitchLanguageStep = z
  .object({
    switch_language: z.enum(["ar", "en"], { message: "a language the store has: ar or en" }),
    page: PageName.optional(),
  })
  .strict();
const BackStep = z.object({ back: z.literal(true), page: PageName }).strict();

/** A step that fits no verb's shape says so in words, instead of zod's own "Invalid input". */
const NO_SHAPE =
  "The step is not written in a shape a verb takes: check the verb's spelling, its value and its page.";

const MethodName = z.string().regex(METHOD_NAME, {
  message: "a payment method name such as card, lower case with underscores",
});
/** Types the test account of the profile on the store's sign-in page: the only value it takes. */
const SignInStep = z
  .object({
    sign_in: z.literal("test_account", {
      message: "the only account a sign_in takes is test_account",
    }),
  })
  .strict();
/** Places the order with a method. `expect: declined` (sandbox only) expects the payment to be refused. */
const PlaceOrderStep = z
  .object({
    place_order: z.union([
      MethodName,
      z
        .object({
          method: MethodName,
          expect: z.literal("declined", {
            message: "the only expect a place_order takes is declined",
          }),
        })
        .strict(),
    ]),
  })
  .strict();

/** The steps a verb of the runner takes. The order steps are kept apart: see StepSchema. */
export const RegularStepSchema = z.union(
  [
    BareStep,
    OpenStep,
    AddToCartStep,
    CheckoutStep,
    SearchStep,
    SortStep,
    FillContactStep,
    ConsentStep,
    OpenItemStep,
    ChooseStep,
    PressStep,
    OpenCartStep,
    SetQuantityStep,
    RemoveFromCartStep,
    ApplyCouponStep,
    SwitchLanguageStep,
    BackStep,
  ],
  { message: NO_SHAPE },
);

export const StepSchema = z.union([RegularStepSchema, SignInStep, PlaceOrderStep], {
  message: NO_SHAPE,
});

const ScenarioFileSchema = z
  .object({
    version: z.literal(1),
    scenarios: z
      .array(
        z
          .object({
            id: z.string().regex(SCENARIO_ID, { message: "lower-case words joined by hyphens" }),
            title: z.string().min(1).max(200),
            /** The template of the pack this scenario was proposed from. */
            from: z.string().regex(SCENARIO_ID).optional(),
            /** The platform the journey runs on; absent means the web. */
            platform: z.enum(PLATFORMS).optional(),
            /** The language the journey runs in. Absent when the file does not say; the approval
             *  counts it only when present. */
            language: z
              .string()
              .regex(LANGUAGE_CODE, { message: "a two-letter language code such as ar" })
              .optional(),
            steps: z.array(StepSchema).min(1).max(40),
            approved: ApprovalSchema.optional(),
          })
          .strict(),
      )
      .max(40),
  })
  .strict();

export type AnyVerb = (typeof ALL_VERBS)[number];

/** A step as written, before the engine checks that it can run the verb. */
export interface RawStep {
  readonly verb: AnyVerb;
  readonly target: string | null;
  readonly page: string | null;
  /** How a search is worded, when it is not as the project wrote it. */
  readonly variant: string | null;
  /** The place, from 1 to 10, of the item an `open_item` step presses. */
  readonly place?: number;
  /** The option a `choose` step takes, as the page shows it. */
  readonly option?: string;
  /** What a `place_order` step expects: `declined`, a payment the gateway refuses (sandbox only). */
  readonly expect?: "declined";
}

/**
 * An order step (spec 010, contracts/orders.md). Its `target` is the method a place_order pays with, or the account of
 * a sign_in. It is a step of the journey's own list, and no `Step`: the runner's verbs do not hold it.
 */
export interface OrderStep extends RawStep {
  readonly verb: OrderVerb;
}

/** A step of a journey as the file gives it: a runner's step or an order step, in the order written. */
export type JourneyStep = Step | OrderStep;

/** Whether a verb is one of the order verbs. */
export function isOrderVerb(verb: AnyVerb): verb is OrderVerb {
  return (ORDER_VERBS as readonly string[]).includes(verb);
}

export interface Step extends RawStep {
  readonly verb: Verb;
  /** A path or address for `open`. */
  readonly target: string | null;
  /** The page the step leaves the shopper on, when it names one. */
  readonly page: string | null;
}

/**
 * The page a step lands on when it works: the one it names, or the checkout for a `checkout` press,
 * which always opens it. The runner and the tracking plan's reachability read it the same way.
 */
export function landingPageOf(step: Pick<RawStep, "verb" | "page">): string | null {
  if (step.page !== null) return step.page;
  if (step.verb === "checkout") return "checkout";
  return step.verb === "open_cart" ? "cart" : null;
}

export interface Approval {
  readonly on: string;
  readonly hash: string;
}

export interface Scenario {
  readonly id: string;
  readonly title: string;
  readonly from: string | null;
  readonly steps: readonly JourneyStep[];
  readonly approval: Approval | null;
  readonly platform: Platform;
  /**
   * The journey's language code, or null when the file gives none. Optional so that a scenario
   * built by hand, as some tests build one, need not carry it; undefined counts as null.
   */
  readonly language?: string | null;
}

/** A step as the file holds it: a runner's step, or an order step. */
type RawJourneyStep = z.infer<typeof StepSchema>;
type OrderRaw = z.infer<typeof SignInStep> | z.infer<typeof PlaceOrderStep>;

/** The order steps of a file, as the schema reads them. */
export function isOrderRaw(raw: RawJourneyStep): raw is OrderRaw {
  return typeof raw === "object" && ("sign_in" in raw || "place_order" in raw);
}

export function toStep(raw: RawJourneyStep): RawStep {
  if (typeof raw === "string") return { verb: raw, target: null, page: null, variant: null };
  if (isOrderRaw(raw)) return orderStepOf(raw);
  if ("open" in raw) return { verb: "open", target: raw.open, page: raw.page, variant: null };
  if ("open_item" in raw) {
    return {
      verb: "open_item",
      target: raw.open_item.list,
      page: raw.page,
      variant: null,
      place: raw.open_item.place,
    };
  }
  if ("choose" in raw) {
    return {
      verb: "choose",
      target: raw.choose.element,
      page: raw.page ?? null,
      variant: null,
      option: raw.choose.option,
    };
  }
  if ("press" in raw)
    return { verb: "press", target: raw.press, page: raw.page ?? null, variant: null };
  if ("open_cart" in raw) return { verb: "open_cart", target: null, page: raw.page, variant: null };
  if ("set_quantity" in raw) {
    return {
      verb: "set_quantity",
      target: String(raw.set_quantity),
      page: raw.page ?? null,
      variant: null,
    };
  }
  if ("remove_from_cart" in raw) {
    return { verb: "remove_from_cart", target: null, page: raw.page, variant: null };
  }
  if ("apply_coupon" in raw) {
    return {
      verb: "apply_coupon",
      target: raw.apply_coupon,
      page: raw.page ?? null,
      variant: null,
    };
  }
  if ("switch_language" in raw) {
    return {
      verb: "switch_language",
      target: raw.switch_language,
      page: raw.page ?? null,
      variant: null,
    };
  }
  if ("back" in raw) return { verb: "back", target: null, page: raw.page, variant: null };
  if ("search" in raw) {
    return { verb: "search", target: raw.search, page: raw.page, variant: raw.variant ?? null };
  }
  if ("sort" in raw) return { verb: "sort", target: raw.sort, page: raw.page, variant: null };
  if ("fill_contact" in raw) {
    return { verb: "fill_contact", target: raw.fill_contact, page: raw.page, variant: null };
  }
  if ("consent" in raw) {
    return { verb: CONSENT_VERB, target: raw.consent, page: raw.page ?? null, variant: null };
  }
  return {
    verb: "add_to_cart" in raw ? "add_to_cart" : "checkout",
    target: null,
    page: raw.page,
    variant: null,
  };
}

/**
 * The verbs a journey uses that its platform does not have, each once, in the order they first
 * appear. Pure: the caller decides when to refuse, before any device or browser is touched.
 */
export function verbsUnavailableOn(platform: Platform, steps: readonly RawStep[]): AnyVerb[] {
  const available = verbsOf(platform) as readonly string[];
  const missing = new Set<AnyVerb>();
  for (const step of steps) {
    if (!available.includes(step.verb)) missing.add(step.verb);
  }
  return [...missing];
}

/**
 * Reads `meyar.scenarios.yaml` and returns the journeys of one platform (the web by default). A
 * verb the engine does not run yet is refused with the ones it does.
 */
export function loadScenarios(file: string, platform: Platform = "web"): Scenario[] {
  let text: string;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch {
    throw new FileError({ file, line: 0, message: "The scenarios file cannot be read" });
  }
  return parseScenarios(file, text, platform, true);
}

/** A blank a rule pack's template fills in, such as {product}. A journey file never holds one. */
const BLANK = /\{[^{}]*\}/u;

const TEMPLATE_ONLY_SLOTS =
  "`slots` belongs to a rule pack's template, not to a project's journey. " +
  "Run meyar scenarios propose: it fills a template in with the pages of your map.";
const TEMPLATE_ONLY_TITLE =
  "A journey's title is one text. A title per language belongs to a rule pack's template: " +
  "run meyar scenarios propose.";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * The blank an `open` step of a web journey still holds, such as {product}, or null. An app journey
 * fills its blanks from the map at run time, and no other verb's text is a blank, so only this is refused.
 */
function webOpenBlank(step: Record<string, unknown>): string | null {
  const match = typeof step.open === "string" ? BLANK.exec(step.open) : null;
  return match === null ? null : match[0];
}

/**
 * Refuses what only a rule pack's template may hold, before the schema runs. The schema would
 * give a copied template a generic message, and an unknown key beside `slots` could hide the one
 * that says what to do.
 */
function refuseTemplateOnly(file: string, parsed: ParsedFile, journeyFile: boolean): void {
  const data: unknown = parsed.data;
  if (!isRecord(data) || !Array.isArray(data.scenarios)) return;
  const scenarios: unknown[] = data.scenarios;
  for (const [index, scenario] of scenarios.entries()) {
    if (!isRecord(scenario)) continue;
    const refuse = (keys: readonly (string | number)[], message: string): never => {
      throw new FileError({ file, line: parsed.lineOf(["scenarios", index, ...keys]), message });
    };
    if ("slots" in scenario) refuse(["slots"], TEMPLATE_ONLY_SLOTS);
    if (isRecord(scenario.title)) refuse(["title"], TEMPLATE_ONLY_TITLE);
    if (!Array.isArray(scenario.steps)) continue;
    const steps: unknown[] = scenario.steps;
    // A proposal's draft holds a blank until the map fills it, so only a journey file refuses one.
    const onWeb = journeyFile && (scenario.platform ?? "web") === "web";
    for (const [stepIndex, step] of steps.entries()) {
      const blank = onWeb && isRecord(step) ? webOpenBlank(step) : null;
      if (blank !== null) {
        refuse(
          ["steps", stepIndex],
          `The step still holds the placeholder ${blank}. Only a rule pack's template may hold one. ` +
            "Run meyar scenarios propose: it fills the placeholder in with the pages of your map.",
        );
      }
    }
  }
}

/** The order step a file's line gives, with the method (or the expectation) it names. */
function orderStepOf(raw: OrderRaw): OrderStep {
  if ("sign_in" in raw) return { verb: "sign_in", target: raw.sign_in, page: null, variant: null };
  const place = raw.place_order;
  if (typeof place === "string") {
    return { verb: "place_order", target: place, page: null, variant: null };
  }
  return {
    verb: "place_order",
    target: place.method,
    page: null,
    variant: null,
    ...(place.expect === undefined ? {} : { expect: place.expect }),
  };
}

/**
 * The first rule a journey's order steps break (spec 010, contracts/orders.md), with the step that breaks it; null when
 * they break none. The journey file and a draft are held to the same rules.
 */
export function orderStepProblem(
  id: string,
  steps: readonly RawStep[],
  platform: Platform,
): { readonly index: number; readonly message: string } | null {
  const at = (verb: AnyVerb): number[] =>
    steps.flatMap((step, index) => (step.verb === verb ? [index] : []));
  const [sign, secondSign] = at("sign_in");
  const [place, secondPlace] = at("place_order");
  const [checkout] = at("checkout");
  const first = sign ?? place;
  if (first === undefined) return null;
  if (platform !== "web") {
    const verb = steps[first]?.verb ?? "sign_in";
    return {
      index: first,
      message: `Journey ${id} uses ${verb}, which runs on the web only, not on ${APP_NAMES[platform]}. Remove it.`,
    };
  }
  if (secondSign !== undefined) {
    return {
      index: secondSign,
      message: "A journey signs in once: remove this sign_in step.",
    };
  }
  if (secondPlace !== undefined) {
    return {
      index: secondPlace,
      message: "A journey places at most one order: remove this place_order step.",
    };
  }
  if (sign !== undefined && checkout !== undefined && checkout < sign) {
    return {
      index: sign,
      message: "sign_in comes before checkout: move it to an earlier place in the journey.",
    };
  }
  if (place === undefined) return null;
  if (place !== steps.length - 1) {
    return {
      index: place,
      message: "place_order is the last step: move it to the end of the journey.",
    };
  }
  if (checkout === undefined) {
    return {
      index: place,
      message: "place_order needs a checkout step before it: the order is placed from there.",
    };
  }
  return null;
}

/** The scenarios of a file's text, checked exactly as loadScenarios checks a file; `file` only names it in a message. */
export function parseScenarios(
  file: string,
  text: string,
  platform: Platform = "web",
  journeyFile = false,
): Scenario[] {
  const parsed = parseStructured(file, text);
  refuseTemplateOnly(file, parsed, journeyFile);
  const data = validateFile(file, parsed, ScenarioFileSchema);
  const seen = new Set<string>();
  const loaded = data.scenarios.map((scenario, scenarioIndex) => {
    if (seen.has(scenario.id)) {
      throw new FileError({
        file,
        line: parsed.lineOf(["scenarios", scenarioIndex, "id"]),
        message: `The scenario ${scenario.id} appears twice`,
      });
    }
    seen.add(scenario.id);
    const steps = scenario.steps.map((raw, stepIndex): JourneyStep => {
      if (isOrderRaw(raw)) return orderStepOf(raw);
      const step = toStep(raw);
      if (!(AVAILABLE_VERBS as readonly string[]).includes(step.verb)) {
        throw new FileError({
          file,
          line: parsed.lineOf(["scenarios", scenarioIndex, "steps", stepIndex]),
          message: `The verb ${step.verb} is not available yet. Available: ${AVAILABLE_VERBS.join(", ")}`,
        });
      }
      if (VERBS_WITH_TARGET.has(step.verb) && step.target === null) {
        throw new FileError({
          file,
          line: parsed.lineOf(["scenarios", scenarioIndex, "steps", stepIndex]),
          message: `The verb ${step.verb} needs what to act on, written as - ${step.verb}: <value> with a page`,
        });
      }
      return { ...step, verb: step.verb as Verb };
    });
    const journeyPlatform = scenario.platform ?? "web";
    const broken = orderStepProblem(scenario.id, steps, journeyPlatform);
    if (broken !== null) {
      throw new FileError({
        file,
        line: parsed.lineOf(["scenarios", scenarioIndex, "steps", broken.index]),
        message: broken.message,
      });
    }
    if (journeyPlatform !== "web") {
      const unavailable = verbsUnavailableOn(journeyPlatform, steps);
      if (unavailable.length > 0) {
        const firstStep = steps.findIndex((step) => unavailable.includes(step.verb));
        throw new FileError({
          file,
          line: parsed.lineOf(["scenarios", scenarioIndex, "steps", firstStep]),
          message: `Journey ${scenario.id} uses ${unavailable.join(", ")}, which is not available on ${APP_NAMES[journeyPlatform]}.`,
        });
      }
    }
    return {
      id: scenario.id,
      title: scenario.title,
      from: scenario.from ?? null,
      steps,
      approval: scenario.approved ?? null,
      platform: journeyPlatform,
      language: scenario.language ?? null,
    };
  });
  return loaded.filter((scenario) => scenario.platform === platform);
}

/**
 * A fingerprint of what a scenario does: its id and its steps. A new title does not change it.
 * A language is added last, as one object, only when the journey has one, so it is never read
 * as a platform.
 */
export function scenarioHash(
  id: string,
  steps: readonly RawStep[],
  platform?: Platform,
  language: string | null = null,
): string {
  // A step without a variant hashes as it always did, and so does a web journey: the platform is
  // added only for the apps (Android and iOS), so every earlier approval stays valid.
  // A place or an option is appended as one object, only when the step has it, so no earlier step changes.
  const stepsCanonical = steps.map((step) => {
    const shape: unknown[] =
      step.variant === null
        ? [step.verb, step.target, step.page]
        : [step.verb, step.target, step.page, step.variant];
    if (step.place !== undefined) shape.push({ place: step.place });
    if (step.option !== undefined) shape.push({ option: step.option });
    // An order step's expectation, as one object, only when it has one: no earlier approval changes.
    if (step.expect !== undefined) shape.push({ expect: step.expect });
    return shape;
  });
  const languagePart = language === null ? [] : [{ language }];
  const canonical = JSON.stringify(
    platform === undefined || platform === "web"
      ? [id, stepsCanonical, ...languagePart]
      : [id, stepsCanonical, platform, ...languagePart],
  );
  return `sha256:${createHash("sha256").update(canonical).digest("hex")}`;
}

export type ApprovalStatus = "approved" | "unapproved" | "changed";

export function approvalStatus(scenario: Scenario): ApprovalStatus {
  if (scenario.approval === null) return "unapproved";
  const hash = scenarioHash(
    scenario.id,
    scenario.steps,
    scenario.platform,
    scenario.language ?? null,
  );
  return scenario.approval.hash === hash ? "approved" : "changed";
}

/** The shape a step has in a scenarios file. */
export function stepToFile(step: RawStep): string | Record<string, unknown> {
  const pageOf = (page: string | null): Record<string, unknown> => (page === null ? {} : { page });
  if (step.verb === "open") return { open: step.target, page: step.page };
  if (step.verb === "open_item") {
    return { open_item: { list: step.target, place: step.place }, page: step.page };
  }
  if (step.verb === "choose") {
    return { choose: { element: step.target, option: step.option }, ...pageOf(step.page) };
  }
  if (step.verb === "press") return { press: step.target, ...pageOf(step.page) };
  if (step.verb === "set_quantity") {
    return { set_quantity: Number(step.target), ...pageOf(step.page) };
  }
  if (step.verb === "apply_coupon" || step.verb === "switch_language") {
    return { [step.verb]: step.target, ...pageOf(step.page) };
  }
  if (step.verb === "sign_in") return { sign_in: step.target ?? "" };
  if (step.verb === "place_order") {
    const method = step.target ?? "";
    return step.expect === undefined
      ? { place_order: method }
      : { place_order: { method, expect: step.expect } };
  }
  if (step.verb === "open_cart" || step.verb === "remove_from_cart" || step.verb === "back") {
    return step.page === null ? step.verb : { [step.verb]: true, page: step.page };
  }
  if (step.verb === "search") {
    return {
      search: step.target,
      ...(step.variant === null ? {} : { variant: step.variant }),
      page: step.page,
    };
  }
  if (step.verb === "sort" || step.verb === "fill_contact") {
    return { [step.verb]: step.target, page: step.page };
  }
  if (step.verb === CONSENT_VERB) {
    return { consent: step.target, ...(step.page === null ? {} : { page: step.page }) };
  }
  if ((step.verb === "add_to_cart" || step.verb === "checkout") && step.page !== null) {
    return { [step.verb]: true, page: step.page };
  }
  return step.verb;
}

/** A journey on one line: `open /product/x → add to cart → checkout`. */
export function journeyText(steps: readonly RawStep[]): string {
  return steps
    .map((step) => {
      const verb = step.verb.replaceAll("_", " ");
      if (step.verb === "open") return `open ${step.target}`;
      if (step.verb === "open_item") return `open item ${step.place} of ${step.target}`;
      if (step.verb === "choose") return `choose "${step.option}" in ${step.target}`;
      if (step.verb === "press") return `press ${step.target}`;
      if (step.verb === "set_quantity") return `set quantity ${step.target}`;
      if (step.verb === "apply_coupon") return `apply coupon ${step.target}`;
      if (step.verb === "switch_language") return `switch language ${step.target}`;
      if (step.verb === "sign_in") return "sign in with the test account";
      if (step.verb === "place_order") {
        const declined = step.expect === undefined ? "" : ", expecting the payment to be declined";
        return `place an order with ${step.target}${declined}`;
      }
      if (step.verb === "search") {
        return `search "${step.target}"${step.variant === null ? "" : ` (${step.variant})`}`;
      }
      return step.target === null ? verb : `${verb} ${step.target.replaceAll("_", " ")}`;
    })
    .join(" → ");
}

/** One step a read-only production run refuses: the journey, the step's 1-based position and its verb. */
export interface ReadOnlyViolation {
  readonly id: string;
  readonly step: number;
  readonly verb: string;
}

/**
 * The steps of the journeys a read-only production run refuses, each once, in the order of the
 * journeys and their steps. Pure: the caller refuses before any device or browser is touched. Deny
 * by default: a verb outside READ_ONLY_VERBS is a violation, whatever the platform runs.
 */
export function readOnlyViolations(scenarios: readonly Scenario[]): ReadOnlyViolation[] {
  const allowed: ReadonlySet<string> = new Set(READ_ONLY_VERBS);
  const violations: ReadOnlyViolation[] = [];
  for (const scenario of scenarios) {
    for (const [index, step] of scenario.steps.entries()) {
      if (!allowed.has(step.verb)) {
        violations.push({ id: scenario.id, step: index + 1, verb: step.verb });
      }
    }
  }
  return violations;
}

/**
 * The journeys a read-only map check on a production backend walks (those with no refused step), and the first refused
 * step of each it leaves out. A map check is not refused as a whole: the elements of the journeys it walks are still
 * checked, and those only a left-out journey reaches are listed as not reached.
 */
export function readOnlyWalk(scenarios: readonly Scenario[]): {
  readonly walk: Scenario[];
  readonly left: ReadOnlyViolation[];
} {
  const walk: Scenario[] = [];
  const left: ReadOnlyViolation[] = [];
  for (const scenario of scenarios) {
    const first = readOnlyViolations([scenario])[0];
    if (first === undefined) walk.push(scenario);
    else left.push(first);
  }
  return { walk, left };
}

/** The note of a journey a read-only map check leaves out: the journey, its 1-based step and the verb are named. */
export function readOnlyLeftOut(violation: ReadOnlyViolation): string {
  return (
    `This map check is read-only on a production backend, so journey ${violation.id} is not walked: ` +
    `step ${violation.step} (${violation.verb}) is refused. Only ${READ_ONLY_VERBS.join(" and ")} are allowed. ` +
    "The elements only it reaches are listed as not reached."
  );
}

/** The exact refusal of a read-only violation: the journey, its 1-based step and the verb are named. */
export function readOnlyRefusal(violation: ReadOnlyViolation): string {
  return (
    `This run is read-only on a production backend, so journey ${violation.id} ` +
    `step ${violation.step} (${violation.verb}) is refused. ` +
    `Only ${READ_ONLY_VERBS.join(" and ")} are allowed. Nothing was run.`
  );
}

/**
 * Nothing runs unconfirmed: a scenario the developer has not approved, or that changed after they
 * did, stops the command before the store is opened, and the message says how to approve it. An
 * app run (Android or iOS) names each problem on its own line, with the command that approves the journey.
 */
export function requireApproved(
  scenarios: readonly Scenario[],
  file: string,
  platform: Platform = "web",
): void {
  if (platform !== "web") {
    const lines = scenarios.flatMap((scenario) => {
      const status = approvalStatus(scenario);
      const approve = `Run: meyar scenarios approve ${scenario.id} --platform ${platform}`;
      if (status === "approved") return [];
      return [
        status === "unapproved"
          ? `Journey ${scenario.id} is not approved. ${approve}`
          : `Journey ${scenario.id} was changed after it was approved. ${approve}`,
      ];
    });
    if (lines.length === 0) return;
    throw new RunError("invalid_options", lines.join("\n"));
  }
  const problems = scenarios.flatMap((scenario) => {
    const status = approvalStatus(scenario);
    if (status === "approved") return [];
    return [
      status === "unapproved"
        ? `${scenario.id} (not approved)`
        : `${scenario.id} (changed after it was approved on ${scenario.approval?.on})`,
    ];
  });
  if (problems.length === 0) return;
  throw new RunError(
    "invalid_options",
    `${file}: these scenarios are not confirmed: ${problems.join(", ")}. Nothing was run. Read them with meyar scenarios status, then approve with meyar scenarios approve <id>.`,
  );
}

/** Reads a scenarios file and refuses it unless every journey of the platform is approved. The web by default. */
export function loadApprovedScenarios(file: string, platform: Platform = "web"): Scenario[] {
  const scenarios = loadScenarios(file, platform);
  requireApproved(scenarios, file, platform);
  return scenarios;
}

/** Whether a journey holds an order step, sign_in or place_order (spec 010, O-S1). */
export function hasOrderSteps(scenario: Pick<Scenario, "steps">): boolean {
  return scenario.steps.some((step) => isOrderVerb(step.verb));
}

/** One order step of a journey: the journey, its 1-based step number and its verb. */
export interface OrderStepRef {
  readonly id: string;
  readonly step: number;
  readonly verb: OrderVerb;
}

/**
 * Every order step of the journeys, in the order of the journeys and their steps. Pure: the caller refuses, or leaves
 * the journey out, before any device or browser is touched.
 */
export function orderSteps(journeys: readonly Scenario[]): OrderStepRef[] {
  return journeys.flatMap((scenario) =>
    scenario.steps.flatMap((step, index) =>
      isOrderVerb(step.verb) ? [{ id: scenario.id, step: index + 1, verb: step.verb }] : [],
    ),
  );
}

/** The refusal of a command that takes a journey with an order step: the journey, the step, and what does run it. */
export function orderRefusal(ref: OrderStepRef): string {
  return (
    `Journey ${ref.id} has a ${ref.verb} step, at step ${ref.step}: ${ORDER_REFUSAL}. ` +
    "This command does not take that step, so nothing was run."
  );
}

/** The line a command prints for a journey it leaves out because of an order step, when the developer did not name it. */
export function orderLeftOut(ref: OrderStepRef): string {
  return (
    `Journey ${ref.id} is left out: it has a ${ref.verb} step at step ${ref.step}, and ` +
    `${ORDER_REFUSAL}.`
  );
}

/** A journey the runner may walk: one with no order step. The type says so, so the runner is never handed an order. */
export interface RunnableScenario extends Scenario {
  readonly steps: readonly Step[];
}

/** Narrows a journey to a runnable one: true when it holds no order step. */
export function isRunnable(scenario: Scenario): scenario is RunnableScenario {
  return !hasOrderSteps(scenario);
}

/**
 * The journeys as the runner takes them. One with an order step is refused, so a command must leave it out, or refuse it,
 * before it opens a store (spec 010, O-S1).
 */
export function requireRunnable(journeys: readonly Scenario[]): readonly RunnableScenario[] {
  const first = orderSteps(journeys)[0];
  if (first !== undefined) throw new RunError("invalid_options", orderRefusal(first));
  return journeys.filter(isRunnable);
}

/** The journeys without an order step, and the line that says why each other one is left out. */
export function withoutOrderJourneys(journeys: readonly Scenario[]): {
  readonly walk: readonly RunnableScenario[];
  readonly left: readonly string[];
} {
  const left = journeys.flatMap((scenario) => {
    const first = orderSteps([scenario])[0];
    return first === undefined ? [] : [orderLeftOut(first)];
  });
  return { walk: journeys.filter(isRunnable), left };
}

/**
 * A journey split for an order test (spec 010, FR-074, FR-085): the steps before the sign-in, the sign-in itself, the steps
 * between it and the order, and the order. `afterOffset` is the journey's own index of the first `after` step.
 */
export interface OrderParts {
  readonly before: RunnableScenario;
  /** The journey's own index of the sign_in step, or null when the journey signs in nowhere. */
  readonly signIn: number | null;
  readonly after: RunnableScenario;
  readonly afterOffset: number;
  readonly place: { readonly index: number; readonly method: string; readonly expect?: "declined" };
}

/**
 * Splits a journey with an order step into the parts an order test walks, or says in words why it cannot be ordered.
 * The rules are those of contracts/orders.md: one place_order, as the last step; at most one sign_in, before it; a
 * first step that is a regular one, so the store is opened before anything else.
 */
export function orderParts(scenario: Scenario): OrderParts | string {
  const steps = scenario.steps;
  const at = (verb: AnyVerb): number[] =>
    steps.flatMap((step, index) => (step.verb === verb ? [index] : []));
  const places = at("place_order");
  const signs = at("sign_in");
  const [place] = places;
  if (place === undefined || places.length !== 1) {
    return `Journey ${scenario.id} must place exactly one order: write one place_order step.`;
  }
  if (place !== steps.length - 1) {
    return `Journey ${scenario.id}: place_order is the last step, and step ${place + 1} is not.`;
  }
  if (signs.length > 1) return `Journey ${scenario.id} signs in once: remove one sign_in step.`;
  const [sign] = signs;
  if (sign !== undefined && sign > place) {
    return `Journey ${scenario.id}: sign_in comes before place_order.`;
  }
  const first = steps[0];
  if (first === undefined || isOrderVerb(first.verb)) {
    return `Journey ${scenario.id}: the first step must open the store, not sign in or order.`;
  }
  const placed = steps[place];
  if (placed === undefined) return `Journey ${scenario.id}: place_order has no step.`;
  const regular = (list: readonly JourneyStep[]): Step[] =>
    list.filter((step): step is Step => !isOrderVerb(step.verb));
  const beforeEnd = sign ?? place;
  const afterStart = sign === undefined ? place : sign + 1;
  return {
    before: { ...scenario, steps: regular(steps.slice(0, beforeEnd)) },
    signIn: sign ?? null,
    after: { ...scenario, steps: regular(steps.slice(afterStart, place)) },
    afterOffset: afterStart,
    place: {
      index: place,
      method: placed.target ?? "",
      ...(placed.expect === undefined ? {} : { expect: placed.expect }),
    },
  };
}
