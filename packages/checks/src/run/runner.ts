import type { BrowserSession } from "../browser/session.js";
import type { MeyarMap } from "../map/schema.js";
import type { LoadedPack } from "../pack/load.js";
import { ActionGate } from "../safety/gate.js";
import { type ClickIntent, intentAllows } from "../safety/intent.js";
import type { Blocking } from "./evaluate.js";
import { resolveElement } from "./resolve.js";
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
  | { readonly ok: true; readonly page: string | null }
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

async function clickMapped(
  input: RunnerInput,
  gate: ActionGate,
  id: string,
  intent: ClickIntent,
): Promise<StepResult> {
  const { session } = input;
  const resolved = await resolveElement(
    session.page,
    input.map.elements[id],
    input.pack.elements.get(id),
  );
  if (resolved.state === "not_mapped") {
    return {
      ok: false,
      record: { outcome: "stale", element: id, reason: "not_mapped" },
      blocking: { kind: "not_mapped", element: id },
    };
  }
  if (resolved.state === "absent") {
    return {
      ok: false,
      record: { outcome: "failed", element: id, reason: "confirmed_absent" },
      blocking: { kind: "failed" },
    };
  }
  if (resolved.state === "stale") {
    return {
      ok: false,
      record: { outcome: "stale", element: id, reason: resolved.why },
      blocking: { kind: "stale", element: id, why: resolved.why },
    };
  }
  if (resolved.facts === null || resolved.locator === null) {
    return {
      ok: false,
      record: { outcome: "stale", element: id, reason: "element_not_found" },
      blocking: { kind: "stale", element: id, why: "element_not_found" },
    };
  }
  const decision = gate.check(
    id,
    { tool: "click", element: resolved.facts },
    session.phaseController.current,
    session.scope,
  );
  if (!decision.allowed || !intentAllows(intent, resolved.facts)) {
    return {
      ok: false,
      record: { outcome: "refused", element: id, reason: "blocked_by_safety" },
      blocking: { kind: "safety" },
    };
  }
  try {
    await resolved.locator.click({ timeout: STEP_TIMEOUT_MS });
    await session.page
      .waitForLoadState("load", { timeout: STEP_TIMEOUT_MS })
      .catch(() => undefined);
  } catch {
    return {
      ok: false,
      record: { outcome: "failed", element: id, reason: "step_failed" },
      blocking: { kind: "failed" },
    };
  }
  return { ok: true, page: null };
}

async function runStep(input: RunnerInput, gate: ActionGate, step: Step): Promise<StepResult> {
  const { session } = input;
  if (step.verb === "open") {
    let url: URL;
    try {
      url = new URL(step.target ?? "/", input.storeUrl);
    } catch {
      return {
        ok: false,
        record: { outcome: "failed", element: null, reason: "step_failed" },
        blocking: { kind: "failed" },
      };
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
      return {
        ok: false,
        record: { outcome: "failed", element: null, reason: "step_failed" },
        blocking: { kind: "failed" },
      };
    }
    return { ok: true, page: step.page };
  }
  const id = VERB_ELEMENT[step.verb];
  if (id === undefined) {
    return {
      ok: false,
      record: { outcome: "failed", element: null, reason: "step_failed" },
      blocking: { kind: "failed" },
    };
  }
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
