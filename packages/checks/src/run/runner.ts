import type { Contact } from "../config/schema.js";
import { debugLog } from "../debug.js";
import { type CoverRecord, EntryActor, type EntryRecord } from "../entry/act.js";
import type { EntryPlan } from "../entry/plan.js";
import { isAbsent, type MapElement, type MeyarMap } from "../map/schema.js";
import type { LoadedPack } from "../pack/load.js";
import { ActionGate } from "../safety/gate.js";
import { type ClickIntent, intentAllows } from "../safety/intent.js";
import { isAtLeast } from "../safety/phases.js";
import type { PlannedEvent } from "../signals/plan.js";
import { eventsDuringStep } from "../signals/recorder.js";
import type { TrackingEvent } from "../signals/types.js";
import {
  type Departure,
  type FoundMapElement,
  type Handle,
  isAppPlatform,
  type Point,
  StaleElementError,
  type Surface,
} from "../surface/surface.js";
import type { Blocking } from "./evaluate.js";
import { ADDRESS_PARTS, saudiMobileForms, spellingVariant } from "./forms.js";
import { cartStep, chooseStep, JourneyTrail, openItemStep, pageStep } from "./journey-steps.js";
import type { PathRecorder } from "./path.js";
import { type Resolved, resolveElement } from "./resolve.js";
import {
  CONSENT_VERB,
  landingPageOf,
  type RunnableScenario,
  requireRunnable,
  type Step,
} from "./scenario.js";
import type { IosLeftAppRecord, LeftAppRecord, Observation, StepRecord } from "./types.js";

export interface ScenarioOutcome {
  readonly steps: StepRecord[];
  /** What was seen at the mapped elements, by page and element id. */
  readonly observations: Map<string, Map<string, Observation>>;
  /** Set when the scenario stopped before its last step. */
  readonly blocking: Blocking | null;
  /** Android only: each time the shopper was found outside the app (never a crash); empty on the web. */
  readonly leftApp: (LeftAppRecord | IosLeftAppRecord)[];
  /** The entry steps the journey took, in order (spec 010); empty without a plan. */
  readonly entry: readonly EntryRecord[];
  /** The covers the journey saw (spec 010); empty without a plan. */
  readonly covers: readonly CoverRecord[];
}

export interface RunnerInput {
  /** The surface the scenario acts on; the caller opens it and closes it. */
  readonly surface: Surface;
  /** A journey with no order step: the type and `runScenario` both refuse one (spec 010, O-S1). */
  readonly scenario: RunnableScenario;
  readonly pack: LoadedPack;
  readonly map: MeyarMap;
  /** The mapped elements the active rules need, by the page they sit on. */
  readonly needsByPage: ReadonlyMap<string, readonly string[]>;
  /**
   * The needed elements that only rules of some languages read, with those languages. After a `switch_language` to another
   * one they are not read: an English page is no evidence about the Arabic one. Absent: every need is read everywhere.
   */
  readonly needLanguages?: ReadonlyMap<string, readonly string[]>;
  readonly storeUrl: URL;
  /** Epoch milliseconds after which nothing more is started. */
  readonly deadline: number;
  /** Stop after this many steps (for inspect); all steps when absent. */
  readonly maxSteps?: number;
  /** The contact details the project supplied; a step that needs one it lacks is not run. */
  readonly contact?: Contact | null;
  /** Called after a page the scenario reached has been read, while the shopper is still on it. */
  readonly afterPage?: (page: string) => Promise<void>;
  /** Android: the most one step may take; a step that is still working then has failed. The run's deadline still holds. */
  readonly stepLimitMs?: number;
  /** Where the run keeps its path: each press with its position, and when a contact value is typed. Reads only. */
  readonly path?: PathRecorder;
  /** The tracking plan's events and the wait for them (spec 008). Absent: no step waits for tracking. */
  readonly tracking?: TrackingWait;
  /** The project's entry steps (spec 010). Absent: covers are neither looked for nor acted on. */
  readonly entry?: EntryPlan;
  /**
   * Stop once a step has ended done and the phase is at the payment step (spec 010, handover). The later steps are not
   * walked and get no record. Absent: the journey runs to its end, as it always did.
   */
  readonly stopAtPayment?: boolean;
  /**
   * Added to the index of every record, visit, path entry and log line of this call (spec 010, orders). A journey walked in
   * pieces gives each piece the journey's own index of its first step. Absent: 0.
   */
  readonly stepOffset?: number;
  /** The language an earlier piece of this journey switched the store to (see `languageAfter`). Absent or null: none. */
  readonly switchedTo?: string | null;
  /**
   * Asked after each step that is done, its checks and readings included, and before the next one (spec 010, orders). False
   * stops the journey as a safety stop: the later steps get no press and are recorded as skipped. Absent: nothing changes.
   */
  readonly proceed?: () => Promise<boolean>;
  /**
   * An order test's journey before its sign-in: the last step may end on a login page, which the sign-in types into (spec 010,
   * orders). Only a login page at that step is let through; every other wall stops the walk as it always did. Absent: no
   * login page is let through.
   */
  readonly loginEnds?: boolean;
}

/** What a step waits for: the planned events, and the most time (`wait_seconds`) it may spend on them. */
export interface TrackingWait {
  readonly events: readonly PlannedEvent[];
  readonly waitMs: number;
}

/**
 * What the entry steps of one journey know about the page it is on (spec 010). `page` is the last page reached and
 * `step` the step in flight; `covered` is what the last cover read of this page said.
 */
export interface EntryState {
  readonly actor: EntryActor;
  page: string | null;
  step: number;
  covered: boolean;
}

/** The entry steps' records that are done: a press an entry step made counts here. */
export function doneCount(actor: EntryActor): number {
  return actor.records.filter((record) => record.outcome === "done").length;
}

const TIME_CAP = Symbol("time cap");

async function withinDeadline<T>(work: Promise<T>, deadline: number): Promise<T | typeof TIME_CAP> {
  const remaining = deadline - Date.now();
  if (remaining <= 0) return TIME_CAP;
  let timer: NodeJS.Timeout | undefined;
  const expired = new Promise<typeof TIME_CAP>((resolve) => {
    timer = setTimeout(() => resolve(TIME_CAP), remaining);
  });
  try {
    return await Promise.race([work, expired]);
  } finally {
    clearTimeout(timer);
    work.catch(() => undefined);
  }
}

/**
 * The deadline of the step in flight. A step that works through several values (a phone number in each of its forms)
 * gives the step limit again after each one it finishes: a step that keeps finishing its parts is not stuck. The deadline
 * of the whole run is never moved.
 */
interface StepClock {
  deadline: number;
  renew(): void;
}

function stepClockFor(input: RunnerInput): StepClock {
  const limit = input.stepLimitMs;
  const clock: StepClock = {
    deadline: limit === undefined ? input.deadline : Math.min(input.deadline, Date.now() + limit),
    renew() {
      if (limit !== undefined) clock.deadline = Math.min(input.deadline, Date.now() + limit);
    },
  };
  return clock;
}

/** `withinDeadline` for a deadline that can move while the work runs. */
async function withinStep<T>(work: Promise<T>, clock: StepClock): Promise<T | typeof TIME_CAP> {
  let timer: NodeJS.Timeout | undefined;
  const expired = new Promise<typeof TIME_CAP>((resolve) => {
    const arm = (): void => {
      const remaining = clock.deadline - Date.now();
      if (remaining <= 0) resolve(TIME_CAP);
      else timer = setTimeout(arm, remaining);
    };
    arm();
  });
  try {
    return await Promise.race([work, expired]);
  } finally {
    clearTimeout(timer);
    work.catch(() => undefined);
  }
}

export type StepResult =
  | {
      readonly ok: true;
      readonly page: string | null;
      /** Readings a step took itself, by element: what a field rejected of what was typed into it. */
      readonly fieldReadings?: ReadonlyArray<readonly [string, number]>;
      /** Android only: what the step left undone on purpose, in fixed words and element ids. */
      readonly note?: string;
    }
  | {
      readonly ok: false;
      /** A note in fixed words, when the step left something undone on purpose (spec 010, T072). */
      readonly record: Pick<StepRecord, "outcome" | "element" | "reason"> & {
        readonly note?: string;
      };
      readonly blocking: Blocking;
      /** Android only: the shopper was found outside the app after this step. */
      readonly departure?: Departure;
    };

/** The element id each verb acts on. Every one is mapped and checked like any other element. */
export const VERB_ELEMENT: Readonly<Record<string, string>> = {
  add_to_cart: "product.add_to_cart",
  checkout: "cart.checkout",
  consent: "consent.accept",
};

/** The element that shows a field's rejection, when the map names one (Android maps do; web maps do not). */
function errorOf(mapped: MapElement | undefined): FoundMapElement | undefined {
  if (mapped === undefined || "state" in mapped || !("error" in mapped)) return undefined;
  return mapped.error as FoundMapElement | undefined;
}

/** What each verb means to click, checked in code whatever the map or the pack says. */
const VERB_INTENT: Readonly<Record<string, ClickIntent>> = {
  add_to_cart: "add_to_cart",
  checkout: "go_to_checkout",
  consent: "consent",
};

/** The phase each verb moves the safety layers to once it has succeeded. */
const VERB_PHASE = { add_to_cart: "cart", checkout: "checkout" } as const;

/**
 * True when an element could be found on any screen of an app, so finding it does not tell that the step reached its
 * page: an element read for the layout of the whole page, or a find by role alone. A container such as the app's
 * content area is on a consent sheet as much as on the home page (ledger R40: the third Arabic re-run measured the
 * direction of the first-launch screens and called them home).
 */
function isGeneric(
  definition: { readonly type: string } | undefined,
  mapped: MapElement | undefined,
): boolean {
  if (mapped === undefined || isAbsent(mapped)) return false;
  if (definition?.type === "layout") return true;
  const find = mapped.find as unknown;
  return (
    typeof find === "object" &&
    find !== null &&
    "role" in find &&
    (find as { readonly name?: unknown }).name === undefined
  );
}

/**
 * On an app, whether the screen is the page a step named, told by the page's other entries in the map: one with a
 * find that names a single element (an id, a text, a role with a name) that is on the screen as it is now, without a
 * second look or a swipe. `not_on_page` when none is there, or when the map names none for the page: then nothing can
 * tell the page from another screen. `not_settled` when none was found but one could be on a part of the screen that
 * kept changing. The web is not checked: its address names the page.
 */
async function checkPage(
  input: RunnerInput,
  surface: Surface,
  page: string,
): Promise<"on_page" | "not_on_page" | "not_settled" | "unchecked"> {
  if (surface.platform === "web") return "unchecked";
  let unsure = false;
  let markers = 0;
  for (const [id, entry] of Object.entries(input.map.elements)) {
    if (entry.page !== page || isAbsent(entry)) continue;
    if (isGeneric(input.pack.elements.get(id), entry)) continue;
    markers += 1;
    const result = await surface.candidates(entry as FoundMapElement, { glance: true });
    if (result.state === "too_many" || (result.state === "ok" && result.items.length > 0)) {
      debugLog(`page: ${page} is on the screen, told by ${id}`);
      return "on_page";
    }
    if (result.state === "not_settled" || result.state === "unreadable") unsure = true;
  }
  debugLog(
    markers === 0
      ? `page: the map names no element of ${page} that only it has, so the screen cannot be told to be ${page}`
      : `page: none of the ${markers} elements of ${page} in the map is on the screen${unsure ? ", but the screen kept changing" : ""}`,
  );
  return unsure ? "not_settled" : "not_on_page";
}

async function observe(
  input: RunnerInput,
  surface: Surface,
  page: string,
  observations: Map<string, Map<string, Observation>>,
  clock: StepClock,
  covered: boolean,
  switchedTo: string | null,
): Promise<void> {
  const ids = (input.needsByPage.get(page) ?? []).filter(
    (id) => switchedTo === null || input.needLanguages?.get(id)?.includes(switchedTo) !== false,
  );
  const seen = observations.get(page) ?? new Map<string, Observation>();
  // An element that could be on any screen is read only on a screen that another entry of the page shows to be it.
  const generic = new Set(
    ids.filter((id) => isGeneric(input.pack.elements.get(id), input.map.elements[id])),
  );
  const onPage = generic.size === 0 ? "unchecked" : await checkPage(input, surface, page);
  for (const id of ids) {
    const definition = input.pack.elements.get(id);
    // A field is read by the step that fills it, not by arriving on its page.
    if (definition?.type === "field") continue;
    if (generic.has(id) && (onPage === "not_on_page" || onPage === "not_settled")) {
      seen.set(id, { state: "blocked", reason: onPage });
      clock.renew();
      continue;
    }
    const resolved = await resolveElement(surface, input.map.elements[id], definition);
    if (resolved.state === "ok") {
      seen.set(id, { state: "found", value: resolved.value, readings: resolved.readings });
    } else if (resolved.state === "stale" && covered && resolved.why === "element_not_found") {
      // Under a cover an element that is not found is hidden by the layer, not a stale map (spec 010, research 4).
      seen.set(id, { state: "blocked", reason: "covered" });
    } else if (resolved.state === "stale") {
      seen.set(id, { state: "stale", why: resolved.why });
    } else if (resolved.state === "blocked") {
      seen.set(id, { state: "blocked", reason: resolved.why });
    }
    // Reading one element is a part of the step that finished: the limit starts again for the next.
    clock.renew();
  }
  observations.set(page, seen);
}

/** How often the wait looks at the recorder again. */
const WAIT_POLL_MS = 100;
/** The wait ends this much before the step's limit, so the step finishes inside it and is not cut off by it. */
const WAIT_RESERVE_MS = 50;

/** True when a recorded event is the planned one: its name, and its platform and endpoint where the plan names them. */
function isPlannedEvent(planned: PlannedEvent, event: TrackingEvent): boolean {
  return (
    event.name === planned.name &&
    (planned.platform === null || event.platform === planned.platform) &&
    (planned.endpoint === null || event.endpoint === planned.endpoint)
  );
}

/**
 * After the step's page was read, waits for the planned events whose `on` names this visit (its page, or its step kind)
 * to reach the recorder: polls until each was seen on the visit, or the wait's cap passed. The cap is `wait_seconds`,
 * the step's limit and the run's deadline, whichever comes first. Running out of time ends the wait only: the step
 * is not failed for it.
 */
async function waitForTracking(
  input: RunnerInput,
  surface: Surface,
  index: number,
  step: Step,
  page: string | null,
  clock: StepClock,
): Promise<void> {
  const recorder = surface.signals?.recorder;
  if (input.tracking === undefined || recorder === undefined) return;
  const expected = input.tracking.events.filter((event) =>
    "page" in event.on
      ? event.on.page === page && (event.on.step === undefined || event.on.step === step.verb)
      : event.on.step === step.verb,
  );
  if (expected.length === 0) return;
  const cap =
    Math.min(Date.now() + input.tracking.waitMs, clock.deadline, input.deadline) - WAIT_RESERVE_MS;
  for (;;) {
    const visit = recorder
      .visits()
      .filter((candidate) => candidate.scenario === input.scenario.id && candidate.step === index)
      .at(-1);
    const seen = visit === undefined ? [] : eventsDuringStep(recorder.visits(), visit);
    if (expected.every((planned) => seen.some((event) => isPlannedEvent(planned, event)))) return;
    const remaining = cap - Date.now();
    if (remaining <= 0) return;
    await new Promise((resolve) => setTimeout(resolve, Math.min(WAIT_POLL_MS, remaining)));
  }
}

export type Failure = Extract<StepResult, { ok: false }>;
type Found = Extract<Resolved, { state: "ok" }>;

/** Finds a mapped element the way every verb does, or says why the step cannot go on. */
export async function findMapped(
  input: RunnerInput,
  surface: Surface,
  id: string,
  entry: EntryState | null,
): Promise<{ ok: true; resolved: Found } | { ok: false; failure: Failure }> {
  const resolve = (): Promise<Resolved> =>
    resolveElement(surface, input.map.elements[id], input.pack.elements.get(id));
  let resolved = await resolve();
  if (
    entry !== null &&
    entry.page !== null &&
    resolved.state === "stale" &&
    resolved.why === "element_not_found"
  ) {
    // A layer may have opened since the page was read, and hidden the element: the page is asked again, once.
    const acted = await clearEntryPage(entry, surface, entry.page, false);
    if (acted) resolved = await resolve();
  }
  if (resolved.state === "not_mapped") {
    return {
      ok: false,
      failure: {
        ok: false,
        record: { outcome: "stale", element: id, reason: "not_mapped" },
        blocking: { kind: "not_mapped", element: id },
      },
    };
  }
  if (resolved.state === "absent") {
    return {
      ok: false,
      failure: {
        ok: false,
        record: { outcome: "failed", element: id, reason: "confirmed_absent" },
        blocking: { kind: "failed" },
      },
    };
  }
  if (resolved.state === "blocked") {
    return {
      ok: false,
      failure: {
        ok: false,
        record: { outcome: "failed", element: id, reason: resolved.why },
        blocking: resolved.why === "not_settled" ? { kind: "not_settled" } : { kind: "failed" },
      },
    };
  }
  if (resolved.state === "stale" || resolved.handle === null) {
    const why = resolved.state === "stale" ? resolved.why : "element_not_found";
    if (entry?.covered === true && why === "element_not_found") {
      return { ok: false, failure: coveredFailure(id) };
    }
    return {
      ok: false,
      failure: {
        ok: false,
        record: { outcome: "stale", element: id, reason: why },
        blocking: { kind: "stale", element: id, why },
      },
    };
  }
  return { ok: true, resolved };
}

/** The step ends here: a layer covers the element and no approved entry step closed it. Nothing was pressed (spec 010). */
export const coveredFailure = (id: string): Failure => ({
  ok: false,
  record: { outcome: "failed", element: id, reason: "covered" },
  blocking: { kind: "covered", element: id },
});

/** Clears what covers the element before the press, and reports the element to press (spec 010, research 5). */
export async function clearBeforePress(
  input: RunnerInput,
  surface: Surface,
  entry: EntryState | null,
  id: string,
  resolved: Found,
): Promise<{ ok: true; resolved: Found } | { ok: false; failure: Failure }> {
  if (entry === null || resolved.handle === null) return { ok: true, resolved };
  const before = doneCount(entry.actor);
  const verdict = await entry.actor.clearElement(resolved.handle, {
    page: entry.page,
    step: entry.step,
    element: id,
  });
  if (verdict === "covered") return { ok: false, failure: coveredFailure(id) };
  if (doneCount(entry.actor) === before) return { ok: true, resolved };
  // An entry step acted, so the handle and facts read before may be old: the element is found again, once.
  return findMapped(input, surface, id, entry);
}

/** A press refused by the safety layers. `note` says why, in fixed words, and is kept in the report. */
export const refused = (id: string, note?: string): Failure => ({
  ok: false,
  record: {
    outcome: "refused",
    element: id,
    reason: "blocked_by_safety",
    ...(note === undefined ? {} : { note }),
  },
  blocking: { kind: "safety" },
});

export const failed = (id: string | null, why?: string, error?: unknown): Failure => {
  if (why !== undefined) debugLog(`${id ?? "step"} failed, ${why}`, error);
  return {
    ok: false,
    record: { outcome: "failed", element: id, reason: "step_failed" },
    blocking: { kind: "failed" },
  };
};

const notSupplied = (id: string | null): Failure => ({
  ok: false,
  record: { outcome: "failed", element: id, reason: "not_supplied" },
  blocking: { kind: "not_supplied" },
});

/** Where the element is on the screen, for the path record. Reading never presses; null when it cannot be read. */
export async function pointOf(
  input: RunnerInput,
  surface: Surface,
  handle: Handle,
): Promise<Point | null> {
  if (input.path === undefined) return null;
  try {
    return await surface.pressPoint(handle);
  } catch {
    return null;
  }
}

async function clickMapped(
  input: RunnerInput,
  surface: Surface,
  gate: ActionGate,
  id: string,
  intent: ClickIntent,
  entry: EntryState | null,
  known?: { readonly ok: true; readonly resolved: Found },
): Promise<StepResult> {
  const found = known ?? (await findMapped(input, surface, id, entry));
  if (!found.ok) return found.failure;
  const cleared = await clearBeforePress(input, surface, entry, id, found.resolved);
  if (!cleared.ok) return cleared.failure;
  const { resolved } = cleared;
  if (resolved.facts === null || resolved.handle === null) {
    return stale(id);
  }
  const point = await pointOf(input, surface, resolved.handle);
  const decision = gate.check(
    id,
    { tool: "click", element: resolved.facts },
    surface.phaseController.current,
    surface.scope,
  );
  if (!decision.allowed || !intentAllows(intent, resolved.facts)) {
    input.path?.press(id, point, "refused");
    return refused(id);
  }
  let recorded = false;
  try {
    await surface.press(resolved.handle);
    input.path?.press(id, point, "done");
    recorded = true;
    await surface.settle();
  } catch (error) {
    if (!recorded) input.path?.press(id, point, "failed");
    // The element at the point was not the one the gate approved (iOS, S12): no press was made, and the step is stale.
    if (error instanceof StaleElementError) return stale(id);
    return failed(id, "the press failed", isAppPlatform(surface.platform) ? error : undefined);
  }
  return { ok: true, page: null };
}

export function stale(id: string): Failure {
  return {
    ok: false,
    record: { outcome: "stale", element: id, reason: "element_not_found" },
    blocking: { kind: "stale", element: id, why: "element_not_found" },
  };
}

/** Types the words into the store's search box and presses Enter. The box must be a search form that reads. */
async function searchStep(
  input: RunnerInput,
  surface: Surface,
  gate: ActionGate,
  step: Step,
  entry: EntryState | null,
): Promise<StepResult> {
  const id = "search.input";
  const found = await findMapped(input, surface, id, entry);
  if (!found.ok) return found.failure;
  const cleared = await clearBeforePress(input, surface, entry, id, found.resolved);
  if (!cleared.ok) return cleared.failure;
  const { resolved } = cleared;
  if (resolved.facts === null || resolved.handle === null) return stale(id);
  const words = step.variant === "spelling" ? spellingVariant(step.target ?? "") : step.target;
  // Searching the same words twice proves nothing: the project must supply words a shopper could misspell.
  if (words === null || words.trim() === "") return failed(id);
  const point = await pointOf(input, surface, resolved.handle);
  const phase = surface.phaseController.current;
  if (isAtLeast(phase, "checkout") || (resolved.facts.formMethod ?? "get") !== "get") {
    input.path?.press(id, point, "refused");
    return refused(id);
  }
  const decision = gate.check(
    id,
    { tool: "type", element: resolved.facts, typed: words },
    phase,
    surface.scope,
  );
  if (!decision.allowed) {
    input.path?.press(id, point, "refused");
    return refused(id);
  }
  try {
    await surface.fill(resolved.handle, words);
    await surface.enter(resolved.handle);
    input.path?.press(id, point, "done");
    await surface.settle();
  } catch {
    input.path?.press(id, point, "failed");
    return failed(id);
  }
  return { ok: true, page: step.page };
}

/** Clicks the store's own sort control for one order: a link or a button, worded as a sort. */
async function sortStep(
  input: RunnerInput,
  surface: Surface,
  gate: ActionGate,
  step: Step,
  entry: EntryState | null,
): Promise<StepResult> {
  const id = `catalogue.sort_${step.target ?? ""}`;
  if (step.target === null || !input.map.elements[id]) {
    return {
      ok: false,
      record: { outcome: "stale", element: id, reason: "not_mapped" },
      blocking: { kind: "not_mapped", element: id },
    };
  }
  const clicked = await clickMapped(input, surface, gate, id, "sort", entry);
  return clicked.ok ? { ok: true, page: step.page } : clicked;
}

/** The note a consent step carries when the page shows no banner: the journey goes on, and nothing was pressed. */
export const NO_BANNER_NOTE = "no banner";

/**
 * Presses the banner's accept element. A banner that is not on the page (no element mapped or in the pack, or none on the
 * screen) is done with the note `no banner`, and the journey goes on. Either way the journey's consent state is set, and
 * the safety phase does not move: consent is not a payment step.
 */
async function consentStep(
  input: RunnerInput,
  surface: Surface,
  gate: ActionGate,
  step: Step,
  entry: EntryState | null,
): Promise<StepResult> {
  const id = VERB_ELEMENT[CONSENT_VERB] ?? "consent.accept";
  const noBanner = (): StepResult => {
    surface.signals?.recorder.setConsent(input.scenario.id, "no_banner");
    return { ok: true, page: step.page, note: NO_BANNER_NOTE };
  };
  const mapped = input.map.elements[id];
  if (mapped === undefined || input.pack.elements.get(id) === undefined || isAbsent(mapped)) {
    return noBanner();
  }
  const found = await findMapped(input, surface, id, entry);
  if (!found.ok) {
    return found.failure.record.reason === "element_not_found" ? noBanner() : found.failure;
  }
  const clicked = await clickMapped(
    input,
    surface,
    gate,
    id,
    VERB_INTENT[CONSENT_VERB] as ClickIntent,
    entry,
    found,
  );
  if (!clicked.ok) return clicked;
  surface.signals?.recorder.setConsent(input.scenario.id, "given");
  return { ok: true, page: step.page };
}

/** What goes into each address field, from the project's own supplied address. */
function addressValues(contact: Contact | null | undefined): ReadonlyMap<string, string> {
  const values = new Map<string, string>();
  for (const part of ADDRESS_PARTS) {
    const value = contact?.address?.[part];
    if (value !== undefined) values.set(`checkout.${part}`, value);
  }
  return values;
}

/**
 * Types the project's own phone (in every form it can be written) or address into the checkout
 * fields the map names, and reads how many values the store's own validation refused. It never
 * submits a form, and it empties each field again. Free text goes only through the action gate,
 * which allows contact details at the checkout and nothing else.
 */
async function fillContactStep(
  input: RunnerInput,
  surface: Surface,
  gate: ActionGate,
  step: Step,
  clock: StepClock,
  entry: EntryState | null,
): Promise<StepResult> {
  const plan: Array<{ id: string; values: string[]; placeholder: string }> = [];
  if (step.target === "phone") {
    const forms = saudiMobileForms(input.contact?.phone ?? "");
    if (forms === null) return notSupplied("checkout.mobile");
    plan.push({ id: "checkout.mobile", values: forms, placeholder: "{{phone}}" });
  } else {
    const supplied = addressValues(input.contact);
    for (const part of ADDRESS_PARTS) {
      const id = `checkout.${part}`;
      const mapped = input.map.elements[id];
      if (mapped === undefined || "state" in mapped) continue;
      const value = supplied.get(id);
      if (value === undefined) return notSupplied(id);
      plan.push({ id, values: [value], placeholder: "{{address}}" });
    }
    if (plan.length === 0) {
      const id = "checkout.postal_code";
      return {
        ok: false,
        record: { outcome: "stale", element: id, reason: "not_mapped" },
        blocking: { kind: "not_mapped", element: id },
      };
    }
  }

  const readings: Array<readonly [string, number]> = [];
  const skipped: string[] = [];
  for (const { id, values: supplied, placeholder } of plan) {
    // A device accepts only digits and + typed through its input sink; a part made of words is left undone, and said so.
    const values = isAppPlatform(surface.platform)
      ? supplied.filter((value) => /^[0-9+]{1,20}$/u.test(value))
      : supplied;
    if (values.length === 0) {
      skipped.push(id);
      continue;
    }
    const found = await findMapped(input, surface, id, entry);
    if (!found.ok) return found.failure;
    const cleared = await clearBeforePress(input, surface, entry, id, found.resolved);
    if (!cleared.ok) return cleared.failure;
    const { resolved } = cleared;
    if (resolved.facts === null || resolved.handle === null) return stale(id);
    const point = await pointOf(input, surface, resolved.handle);
    const decision = gate.check(
      id,
      { tool: "type", element: resolved.facts, typed: placeholder },
      surface.phaseController.current,
      surface.scope,
    );
    if (!decision.allowed) {
      input.path?.press(id, point, "refused");
      return refused(id);
    }
    const { handle } = resolved;
    let rejected = 0;
    // From the first fill on the field may hold a contact value, so a picture taken now is marked until it is emptied.
    input.path?.contactFilled();
    try {
      for (const value of values) {
        const began = Date.now();
        await surface.fill(handle, value);
        const filled = Date.now();
        await surface.leaveField(handle);
        const left = Date.now();
        const verdict = await surface.rejects(handle, errorOf(input.map.elements[id]));
        debugLog(
          `${id}: filled in ${filled - began} ms, left in ${left - filled} ms, read in ${Date.now() - left} ms`,
        );
        if (verdict === null) {
          input.path?.press(id, point, "failed");
          return failed(id, "the field's error element could not be read");
        }
        if (verdict) rejected += 1;
        clock.renew();
      }
    } catch (error) {
      input.path?.press(id, point, "failed");
      return failed(
        id,
        "the field could not be filled",
        isAppPlatform(surface.platform) ? error : undefined,
      );
    }
    input.path?.press(id, point, "done");
    try {
      // Emptying the field is a courtesy: the next fill empties it anyway, and the field may have scrolled away.
      await surface.clear(handle);
      input.path?.contactCleared();
    } catch (error) {
      debugLog(`${id}: the field was left as it was typed`, error);
    }
    readings.push([id, rejected]);
  }
  return {
    ok: true,
    page: step.page,
    fieldReadings: readings,
    ...(skipped.length === 0 ? {} : { note: `not typed (not digits): ${skipped.join(", ")}` }),
  };
}

async function runStep(
  input: RunnerInput,
  surface: Surface,
  gate: ActionGate,
  step: Step,
  clock: StepClock,
  entry: EntryState | null,
  trail: JourneyTrail,
): Promise<StepResult> {
  if (step.verb === "open") {
    let url: URL;
    try {
      url = new URL(step.target ?? "/", input.storeUrl);
    } catch {
      return failed(null);
    }
    const opened = await surface.open(url.href);
    if (opened === "refused") {
      return {
        ok: false,
        record: { outcome: "refused", element: null, reason: "blocked_by_safety" },
        blocking: { kind: "safety" },
      };
    }
    if (opened === "failed") return failed(null, `the link ${url.protocol}// could not be opened`);
    return { ok: true, page: step.page };
  }
  if (step.verb === CONSENT_VERB) return consentStep(input, surface, gate, step, entry);
  if (step.verb === "search") return searchStep(input, surface, gate, step, entry);
  if (step.verb === "sort") return sortStep(input, surface, gate, step, entry);
  if (step.verb === "fill_contact")
    return fillContactStep(input, surface, gate, step, clock, entry);
  if (step.verb === "open_item") return openItemStep(input, surface, step, entry);
  if (step.verb === "choose") return chooseStep(input, surface, step, entry);
  const cart = await cartStep(input, surface, step, entry);
  if (cart !== null) return cart;
  const page = await pageStep(input, surface, step, entry, trail);
  if (page !== null) return page;
  const id = VERB_ELEMENT[step.verb];
  if (id === undefined) return failed(null);
  const clicked = await clickMapped(
    input,
    surface,
    gate,
    id,
    VERB_INTENT[step.verb] as ClickIntent,
    entry,
  );
  if (!clicked.ok) return clicked;
  surface.phaseController.advanceTo(VERB_PHASE[step.verb as keyof typeof VERB_PHASE]);
  return { ok: true, page: landingPageOf(step) };
}

/** Entry steps' page clear: the page is read after an entry step's press, and its cover is noted. True when one pressed. */
export async function clearEntryPage(
  entry: EntryState,
  surface: Surface,
  page: string,
  firstPage: boolean,
): Promise<boolean> {
  const before = doneCount(entry.actor);
  entry.page = page;
  const verdict = await entry.actor.clearPage({ page, step: entry.step, firstPage });
  entry.covered = verdict === "covered";
  // A step that pressed has changed the page: the page read next is the page after the press.
  if (doneCount(entry.actor) === before) return false;
  await surface.settle();
  return true;
}

/** The language the last `switch_language` among these steps chose, or null when there is none. */
export function languageAfter(steps: readonly Step[]): string | null {
  return steps.findLast((step) => step.verb === "switch_language")?.target ?? null;
}

/**
 * Runs one scenario in a session. Every click goes through the action gate, after each step the
 * payment detectors run, and the page the shopper reached is read at the mapped elements. No verb
 * pays or orders; the gate and the detectors enforce that whatever the map says.
 */
export async function runScenario(input: RunnerInput): Promise<ScenarioOutcome> {
  const { scenario, surface } = input;
  // The last guard behind every command's own refusal: no page is opened for a journey that orders.
  requireRunnable([scenario]);
  await surface.begin();
  // A journey starts with no consent asked (data-model.md "State: consent per journey"); its consent step moves it.
  // A continuation (stepOffset above 0, an order test's rest of a journey) keeps the consent its earlier piece left.
  if ((input.stepOffset ?? 0) === 0) surface.signals?.recorder.setConsent(scenario.id, "not_asked");
  const gate = new ActionGate();
  const steps: StepRecord[] = [];
  const observations = new Map<string, Map<string, Observation>>();
  const leftApp: (LeftAppRecord | IosLeftAppRecord)[] = [];
  let blocking: Blocking | null = null;
  // The step clock is read when the actor asks for the deadline of the step in flight (spec 010).
  let activeClock: StepClock = stepClockFor(input);
  const trail = new JourneyTrail();
  /** The language the journey's last `switch_language` chose; null while the store shows the one it opened in. */
  let switchedTo: string | null = input.switchedTo ?? null;
  const entry: EntryState | null =
    input.entry === undefined || surface.cover === undefined
      ? null
      : {
          actor: new EntryActor({
            surface,
            steps: input.entry.steps,
            scenario: scenario.id,
            language: scenario.language ?? input.entry.language,
            consentWords: [],
            mayPress: true,
            ...(input.entry.photo === undefined ? {} : { photo: input.entry.photo }),
            deadline: () => activeClock.deadline,
          }),
          page: null,
          step: 0,
          covered: false,
        };

  const offset = input.stepOffset ?? 0;
  for (const [position, step] of scenario.steps.entries()) {
    if (input.maxSteps !== undefined && position >= input.maxSteps) break;
    const index = offset + position;
    // The list and place of an open_item are ids and a number, never a value (spec 010, US7).
    const place =
      step.verb === "open_item" && step.target !== null && step.place !== undefined
        ? { list: step.target, place: step.place }
        : {};
    const record = (
      fields: Pick<StepRecord, "outcome" | "element" | "reason"> & { readonly note?: string },
    ): StepRecord => ({
      scenario: scenario.id,
      index,
      verb: step.verb,
      ...place,
      ...fields,
    });
    if (blocking !== null) {
      steps.push(record({ outcome: "skipped", element: null, reason: null }));
      continue;
    }
    input.path?.beginStep(index, step.verb);
    surface.signals?.openVisit({ scenario: scenario.id, step: index, page: null });
    const clock = stepClockFor(input);
    activeClock = clock;
    if (entry !== null) entry.step = index;
    const beganAt = Date.now();
    const work = (async (): Promise<StepResult> => {
      const result = await runStep(input, surface, gate, step, clock, entry, trail);
      if (result.ok) {
        trail.record(surface.address?.());
        // Covers are cleared before the safety checks below, so those judge what the page is now (spec 010).
        if (entry !== null && result.page !== null) {
          const firstPage = entry.page === null;
          // Asked first, so that a page that turns out to be the payment locks the phase before an entry step may press.
          await surface.checkSafety();
          await clearEntryPage(entry, surface, result.page, firstPage);
        }
        const safety = await surface.checkSafety();
        if (safety.departure !== null) {
          // The shopper is outside the app. A crash is a failed step; a visit elsewhere is a refused one.
          return safety.departure.crashed
            ? {
                ok: false,
                record: { outcome: "failed", element: null, reason: "step_failed" },
                blocking: { kind: "failed" },
                departure: safety.departure,
              }
            : {
                ok: false,
                record: { outcome: "refused", element: null, reason: "blocked_by_safety" },
                blocking: { kind: "safety" },
                departure: safety.departure,
              };
        }
        const signInPage =
          input.loginEnds === true &&
          safety.wall === "login" &&
          position === scenario.steps.length - 1;
        if (safety.wall !== null && !signInPage) {
          return {
            ok: false,
            record: { outcome: "wall", element: null, reason: "blocked_by_wall" },
            blocking: { kind: "wall" },
          };
        }
        // The step reached its page: the visit takes the document the page shows now (spec 008).
        surface.signals?.landVisit(scenario.id, result.page);
        if (result.page !== null) {
          if (result.fieldReadings !== undefined) {
            const seen = observations.get(result.page) ?? new Map<string, Observation>();
            for (const [element, rejected] of result.fieldReadings) {
              seen.set(element, { state: "found", value: rejected, readings: { rejected } });
            }
            observations.set(result.page, seen);
          }
          if (step.verb === "switch_language") switchedTo = step.target;
          const covered = entry?.covered === true;
          await observe(input, surface, result.page, observations, clock, covered, switchedTo);
        }
        await waitForTracking(input, surface, index, step, result.page, clock);
      }
      return result;
    })();
    const result = await withinStep(work, clock);
    debugLog(`${scenario.id}#${index} ${step.verb}: ${Date.now() - beganAt} ms`);
    if (result === TIME_CAP) {
      if (clock.deadline < input.deadline && Date.now() < input.deadline) {
        // The step was too slow, not the run: it failed, and the scenario stops there.
        debugLog(`${scenario.id}#${index} ${step.verb} took longer than the step limit`);
        blocking = { kind: "failed" };
        steps.push(record({ outcome: "failed", element: null, reason: "step_failed" }));
        continue;
      }
      blocking = { kind: "time_cap" };
      steps.push(record({ outcome: "time_cap", element: null, reason: "time_cap" }));
      continue;
    }
    if (result.ok) {
      if (result.page !== null && input.afterPage !== undefined) {
        // The photos are a courtesy and take their own time: a slow emulator must not turn a step that worked into a
        // failed one. They get the same limit as a step, and what they cannot finish in it is left out.
        const photosBy =
          input.stepLimitMs === undefined
            ? input.deadline
            : Math.min(input.deadline, Date.now() + input.stepLimitMs);
        if (photosBy > Date.now()) {
          await withinDeadline(
            Promise.resolve(input.afterPage(result.page)).catch(() => undefined),
            photosBy,
          );
        }
      }
      steps.push(
        record({
          outcome: "done",
          element: null,
          reason: null,
          ...(result.note === undefined ? {} : { note: result.note }),
          ...(result.page === null ? {} : { page: result.page }),
        }),
      );
      if (input.proceed !== undefined && !(await input.proceed())) {
        blocking = { kind: "safety" };
      }
      // The handover stops here: the payment step is the last one a watched window's walk takes (spec 010).
      if (input.stopAtPayment === true && surface.phaseController.current === "payment-latched") {
        break;
      }
    } else {
      blocking = result.blocking;
      steps.push(record(result.record));
      if (result.departure !== undefined && !result.departure.crashed) {
        // The guard of an iOS run names no application, so the entry names none either (research 4).
        leftApp.push(
          surface.platform === "ios"
            ? { scenario: scenario.id, step: index, bundle: null }
            : { scenario: scenario.id, step: index, package: result.departure.package },
        );
      }
    }
  }
  return {
    steps,
    observations,
    blocking,
    leftApp,
    entry: entry?.actor.records ?? [],
    covers: entry?.actor.covers ?? [],
  };
}
