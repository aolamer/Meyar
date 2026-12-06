import type { BrowserSession } from "../browser/session.js";
import type { Contact } from "../config/schema.js";
import type { MeyarMap } from "../map/schema.js";
import type { LoadedPack } from "../pack/load.js";
import { ActionGate } from "../safety/gate.js";
import { type ClickIntent, intentAllows } from "../safety/intent.js";
import { isAtLeast } from "../safety/phases.js";
import type { Blocking } from "./evaluate.js";
import { ADDRESS_PARTS, fieldRejects, saudiMobileForms, spellingVariant } from "./forms.js";
import { type Resolved, resolveElement } from "./resolve.js";
import type { Scenario, Step } from "./scenario.js";
import type { Observation, StepRecord } from "./types.js";
import { detectWall } from "./walls.js";

export interface ScenarioOutcome {
  readonly steps: StepRecord[];
  /** What was seen at the mapped elements, by page and element id. */
  readonly observations: Map<string, Map<string, Observation>>;
  /** Set when the scenario stopped before its last step. */
  readonly blocking: Blocking | null;
}

export interface RunnerInput {
  readonly session: BrowserSession;
  readonly scenario: Scenario;
  readonly pack: LoadedPack;
  readonly map: MeyarMap;
  /** The mapped elements the active rules need, by the page they sit on. */
  readonly needsByPage: ReadonlyMap<string, readonly string[]>;
  readonly storeUrl: URL;
  /** Epoch milliseconds after which nothing more is started. */
  readonly deadline: number;
  /** Stop after this many steps (for inspect); all steps when absent. */
  readonly maxSteps?: number;
  /** The contact details the project supplied; a step that needs one it lacks is not run. */
  readonly contact?: Contact | null;
  /** Called after a page the scenario reached has been read, while the shopper is still on it. */
  readonly afterPage?: (page: string) => Promise<void>;
}

const STEP_TIMEOUT_MS = 15_000;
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

type StepResult =
  | {
      readonly ok: true;
      readonly page: string | null;
      /** Readings a step took itself, by element: what a field rejected of what was typed into it. */
      readonly fieldReadings?: ReadonlyArray<readonly [string, number]>;
    }
  | {
      readonly ok: false;
      readonly record: Pick<StepRecord, "outcome" | "element" | "reason">;
      readonly blocking: Blocking;
    };

/** The element id each verb acts on. Every one is mapped and checked like any other element. */
const VERB_ELEMENT: Readonly<Record<string, string>> = {
  add_to_cart: "product.add_to_cart",
  checkout: "cart.checkout",
};

/** What each verb means to click, checked in code whatever the map or the pack says. */
const VERB_INTENT: Readonly<Record<string, ClickIntent>> = {
  add_to_cart: "add_to_cart",
  checkout: "go_to_checkout",
};

/** The phase each verb moves the safety layers to once it has succeeded. */
const VERB_PHASE = { add_to_cart: "cart", checkout: "checkout" } as const;

async function observe(
  input: RunnerInput,
  page: string,
  observations: Map<string, Map<string, Observation>>,
): Promise<void> {
  const ids = input.needsByPage.get(page) ?? [];
  const seen = observations.get(page) ?? new Map<string, Observation>();
  for (const id of ids) {
    const definition = input.pack.elements.get(id);
    // A field is read by the step that fills it, not by arriving on its page.
    if (definition?.type === "field") continue;
    const resolved = await resolveElement(input.session.page, input.map.elements[id], definition);
    if (resolved.state === "ok") {
      seen.set(id, { state: "found", value: resolved.value, readings: resolved.readings });
    } else if (resolved.state === "stale") {
      seen.set(id, { state: "stale", why: resolved.why });
    }
  }
  observations.set(page, seen);
}

type Failure = Extract<StepResult, { ok: false }>;
type Found = Extract<Resolved, { state: "ok" }>;

/** Finds a mapped element the way every verb does, or says why the step cannot go on. */
async function findMapped(
  input: RunnerInput,
  id: string,
): Promise<{ ok: true; resolved: Found } | { ok: false; failure: Failure }> {
  const resolved = await resolveElement(
    input.session.page,
    input.map.elements[id],
    input.pack.elements.get(id),
  );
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
  if (resolved.state === "stale" || resolved.locator === null) {
    const why = resolved.state === "stale" ? resolved.why : "element_not_found";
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

const refused = (id: string): Failure => ({
  ok: false,
  record: { outcome: "refused", element: id, reason: "blocked_by_safety" },
  blocking: { kind: "safety" },
});

const failed = (id: string | null): Failure => ({
  ok: false,
  record: { outcome: "failed", element: id, reason: "step_failed" },
  blocking: { kind: "failed" },
});

const notSupplied = (id: string | null): Failure => ({
  ok: false,
  record: { outcome: "failed", element: id, reason: "not_supplied" },
  blocking: { kind: "not_supplied" },
});

async function settle(input: RunnerInput): Promise<void> {
  await input.session.page
    .waitForLoadState("load", { timeout: STEP_TIMEOUT_MS })
    .catch(() => undefined);
}

async function clickMapped(
  input: RunnerInput,
  gate: ActionGate,
  id: string,
  intent: ClickIntent,
): Promise<StepResult> {
  const { session } = input;
  const found = await findMapped(input, id);
  if (!found.ok) return found.failure;
  const { resolved } = found;
  if (resolved.facts === null || resolved.locator === null) {
    return stale(id);
  }
  const decision = gate.check(
    id,
    { tool: "click", element: resolved.facts },
    session.phaseController.current,
    session.scope,
  );
  if (!decision.allowed || !intentAllows(intent, resolved.facts)) return refused(id);
  try {
    await resolved.locator.click({ timeout: STEP_TIMEOUT_MS });
    await settle(input);
  } catch {
    return failed(id);
  }
  return { ok: true, page: null };
}

function stale(id: string): Failure {
  return {
    ok: false,
    record: { outcome: "stale", element: id, reason: "element_not_found" },
    blocking: { kind: "stale", element: id, why: "element_not_found" },
  };
}

/** Types the words into the store's search box and presses Enter. The box must be a search form that reads. */
async function searchStep(input: RunnerInput, gate: ActionGate, step: Step): Promise<StepResult> {
  const { session } = input;
  const id = "search.input";
  const found = await findMapped(input, id);
  if (!found.ok) return found.failure;
  const { resolved } = found;
  if (resolved.facts === null || resolved.locator === null) return stale(id);
  const words = step.variant === "spelling" ? spellingVariant(step.target ?? "") : step.target;
  // Searching the same words twice proves nothing: the project must supply words a shopper could misspell.
  if (words === null || words.trim() === "") return failed(id);
  const phase = session.phaseController.current;
  if (isAtLeast(phase, "checkout") || (resolved.facts.formMethod ?? "get") !== "get") {
    return refused(id);
  }
  const decision = gate.check(
    id,
    { tool: "type", element: resolved.facts, typed: words },
    phase,
    session.scope,
  );
  if (!decision.allowed) return refused(id);
  try {
    await resolved.locator.fill(words, { timeout: STEP_TIMEOUT_MS });
    await resolved.locator.press("Enter", { timeout: STEP_TIMEOUT_MS });
    await settle(input);
  } catch {
    return failed(id);
  }
  return { ok: true, page: step.page };
}

/** Clicks the store's own sort control for one order: a link or a button, worded as a sort. */
async function sortStep(input: RunnerInput, gate: ActionGate, step: Step): Promise<StepResult> {
  const id = `catalogue.sort_${step.target ?? ""}`;
  if (step.target === null || !input.map.elements[id]) {
    return {
      ok: false,
      record: { outcome: "stale", element: id, reason: "not_mapped" },
      blocking: { kind: "not_mapped", element: id },
    };
  }
  const clicked = await clickMapped(input, gate, id, "sort");
  return clicked.ok ? { ok: true, page: step.page } : clicked;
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
  gate: ActionGate,
  step: Step,
): Promise<StepResult> {
  const { session } = input;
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
  for (const { id, values, placeholder } of plan) {
    const found = await findMapped(input, id);
    if (!found.ok) return found.failure;
    const { resolved } = found;
    if (resolved.facts === null || resolved.locator === null) return stale(id);
    const decision = gate.check(
      id,
      { tool: "type", element: resolved.facts, typed: placeholder },
      session.phaseController.current,
      session.scope,
    );
    if (!decision.allowed) return refused(id);
    let rejected = 0;
    try {
      for (const value of values) {
        await resolved.locator.fill(value, { timeout: STEP_TIMEOUT_MS });
        await resolved.locator.blur({ timeout: STEP_TIMEOUT_MS });
        if (await resolved.locator.evaluate(fieldRejects)) rejected += 1;
      }
      await resolved.locator.fill("", { timeout: STEP_TIMEOUT_MS });
    } catch {
      return failed(id);
    }
    readings.push([id, rejected]);
  }
  return { ok: true, page: step.page, fieldReadings: readings };
}

async function runStep(input: RunnerInput, gate: ActionGate, step: Step): Promise<StepResult> {
  const { session } = input;
  if (step.verb === "open") {
    let url: URL;
    try {
      url = new URL(step.target ?? "/", input.storeUrl);
    } catch {
      return failed(null);
    }
    if (!session.scope.allows(url)) {
      return {
        ok: false,
        record: { outcome: "refused", element: null, reason: "blocked_by_safety" },
        blocking: { kind: "safety" },
      };
    }
    try {
      await session.goto(url.href);
    } catch {
      return failed(null);
    }
    return { ok: true, page: step.page };
  }
  if (step.verb === "search") return searchStep(input, gate, step);
  if (step.verb === "sort") return sortStep(input, gate, step);
  if (step.verb === "fill_contact") return fillContactStep(input, gate, step);
  const id = VERB_ELEMENT[step.verb];
  if (id === undefined) return failed(null);
  const clicked = await clickMapped(input, gate, id, VERB_INTENT[step.verb] as ClickIntent);
  if (!clicked.ok) return clicked;
  session.phaseController.advanceTo(VERB_PHASE[step.verb as keyof typeof VERB_PHASE]);
  return { ok: true, page: step.page ?? (step.verb === "checkout" ? "checkout" : null) };
}

/**
 * Runs one scenario in a session. Every click goes through the action gate, after each step the
 * payment detectors run, and the page the shopper reached is read at the mapped elements. No verb
 * pays or orders; the gate and the detectors enforce that whatever the map says.
 */
export async function runScenario(input: RunnerInput): Promise<ScenarioOutcome> {
  const { session, scenario } = input;
  session.page.setDefaultTimeout(STEP_TIMEOUT_MS);
  session.page.setDefaultNavigationTimeout(STEP_TIMEOUT_MS);
  const gate = new ActionGate();
  const steps: StepRecord[] = [];
  const observations = new Map<string, Map<string, Observation>>();
  let blocking: Blocking | null = null;

  for (const [index, step] of scenario.steps.entries()) {
    if (input.maxSteps !== undefined && index >= input.maxSteps) break;
    const record = (fields: Pick<StepRecord, "outcome" | "element" | "reason">): StepRecord => ({
      scenario: scenario.id,
      index,
      verb: step.verb,
      ...fields,
    });
    if (blocking !== null) {
      steps.push(record({ outcome: "skipped", element: null, reason: null }));
      continue;
    }
    const work = (async (): Promise<StepResult> => {
      const result = await runStep(input, gate, step);
      if (result.ok) {
        await session.checkPayment();
        if ((await detectWall(session.page)) !== null) {
          return {
            ok: false,
            record: { outcome: "wall", element: null, reason: "blocked_by_wall" },
            blocking: { kind: "wall" },
          };
        }
        if (result.page !== null) {
          if (result.fieldReadings !== undefined) {
            const seen = observations.get(result.page) ?? new Map<string, Observation>();
            for (const [element, rejected] of result.fieldReadings) {
              seen.set(element, { state: "found", value: rejected, readings: { rejected } });
            }
            observations.set(result.page, seen);
          }
          await observe(input, result.page, observations);
          await input.afterPage?.(result.page);
        }
      }
      return result;
    })();
    const result = await withinDeadline(work, input.deadline);
    if (result === TIME_CAP) {
      blocking = { kind: "time_cap" };
      steps.push(record({ outcome: "time_cap", element: null, reason: "time_cap" }));
      continue;
    }
    if (result.ok) {
      steps.push(record({ outcome: "done", element: null, reason: null }));
    } else {
      blocking = result.blocking;
      steps.push(record(result.record));
    }
  }
  return { steps, observations, blocking };
}
