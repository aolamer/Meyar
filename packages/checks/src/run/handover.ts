import type { Contact } from "../config/schema.js";
import type { EntryStep } from "../entry/load.js";
import type { MeyarMap } from "../map/schema.js";
import type { LoadedPack } from "../pack/load.js";
import type { Profile } from "../profile.js";
import { RunError } from "../scan/errors.js";
import type { JourneyStepKind, MeasuredElement, PressedBanner } from "../signals/judge.js";
import type { TrackingPlan } from "../signals/plan.js";
import type { Surface } from "../surface/surface.js";
import { elementsOfPlan, journeySteps, measuredElements, needsByPage } from "./run.js";
import { NO_BANNER_NOTE, runScenario, type ScenarioOutcome } from "./runner.js";
import { CONSENT_VERB, requireRunnable, type Scenario } from "./scenario.js";
import type { StepRecord } from "./types.js";

// Spec 010 (US8, W-S1): the walk a watched window makes before the handover. It is a run up to the payment step: it
// presses what the journey names, under every limit of a run, and stops there. It opens, closes and hands over nothing;
// the caller owns the window. It takes no picture and reads only the elements the plan and `checkout.total` name.

/** The element the walk reads for the store's total. Read only where the map has a place for it. */
const TOTAL = "checkout.total";

export interface HandoverWalkOptions {
  readonly surface: Surface;
  /** requireRunnable refuses one with an order step: this function calls it first. */
  readonly scenario: Scenario;
  readonly pack: LoadedPack;
  readonly map: MeyarMap;
  readonly profile: Profile;
  readonly storeUrl: URL;
  readonly plan: TrackingPlan;
  readonly waitSeconds: number;
  readonly contact: Contact | null;
  /** The project's entry steps, as run.ts takes them. Absent: no entry step runs. */
  readonly entrySteps?: readonly EntryStep[];
  /** Epoch milliseconds after which nothing more is started. */
  readonly deadline: number;
}

/** What the walk saw, for the judge and the report. Only the walked steps are in it: none after the stop. */
export interface HandoverFacts {
  readonly steps: readonly StepRecord[];
  readonly journeySteps: readonly JourneyStepKind[];
  readonly pressed: readonly PressedBanner[];
  readonly measured: readonly MeasuredElement[];
  /** The store's total in halalas, from `checkout.total`; null when it was not read as a number. */
  readonly total: { readonly halalas: number } | null;
}

export type HandoverWalk =
  | {
      readonly arrived: true;
      readonly at: { readonly step: number; readonly verb: string };
      readonly where: "checkout" | "payment";
      readonly walked: HandoverFacts;
    }
  | {
      readonly arrived: false;
      readonly stop: {
        readonly step: number;
        readonly verb: string;
        readonly element: string | null;
        readonly reason: string;
      };
      readonly walked: HandoverFacts;
    };

/** The phases a walk has arrived at: the checkout, and the payment step past it. */
const ARRIVED_PHASES = new Set(["checkout", "payment-latched"]);

/** The walk's total: the first reading of `checkout.total` that is a number. Readings are in riyals; the total is in halalas. */
function totalOf(observations: ScenarioOutcome["observations"]): { halalas: number } | null {
  for (const seen of observations.values()) {
    const reading = seen.get(TOTAL);
    if (reading?.state === "found" && reading.value !== null) {
      return { halalas: Math.round(reading.value * 100) };
    }
  }
  return null;
}

/** Whether the page the walk ended on is the checkout: the step landed there, or the page itself shows it. */
async function atCheckout(surface: Surface, last: StepRecord): Promise<boolean> {
  if (last.page === "checkout") return true;
  const { payment } = await surface.checkSafety();
  return payment.checkoutPage || payment.paymentControls;
}

/**
 * Walks the approved journey up to the payment step on the surface the caller opened. Arrived when nothing blocked the
 * journey and the phase is the checkout or the payment step at its end; otherwise the stop names the step that ended it.
 */
export async function walkToHandover(options: HandoverWalkOptions): Promise<HandoverWalk> {
  // The journey with an order step is refused here, before the surface is asked for anything.
  const [runnable] = requireRunnable([options.scenario]);
  if (runnable === undefined) {
    throw new RunError("invalid_options", "The journey to walk has no step to run");
  }
  const plannedElements = elementsOfPlan(options.plan, options.pack);
  const measuredNames = options.pack.elements.has(TOTAL)
    ? [...plannedElements, TOTAL]
    : plannedElements;
  const outcome = await runScenario({
    surface: options.surface,
    scenario: runnable,
    pack: options.pack,
    map: options.map,
    needsByPage: needsByPage([], measuredNames, options.map),
    storeUrl: options.storeUrl,
    contact: options.contact,
    deadline: options.deadline,
    stopAtPayment: true,
    ...(options.plan.events.length === 0
      ? {}
      : {
          tracking: {
            events: options.plan.events,
            waitMs: options.waitSeconds * 1000,
          },
        }),
    ...(options.entrySteps === undefined
      ? {}
      : {
          entry: {
            steps: options.entrySteps,
            language: options.profile.languages[0] ?? null,
          },
        }),
  });

  // A step that was skipped after a stop was never tried: the walked facts keep only the steps that were.
  const steps = outcome.steps.filter((step) => step.outcome !== "skipped");
  const walkedIndexes = new Set(steps.map((step) => step.index));
  const timedOut = outcome.blocking?.kind === "time_cap";
  const walked: HandoverFacts = {
    steps,
    journeySteps: journeySteps(runnable, steps, timedOut).filter((kind) =>
      walkedIndexes.has(kind.index),
    ),
    // The same reading run.ts makes of a journey's banner press.
    pressed: steps.flatMap((step) =>
      step.verb === CONSENT_VERB && step.outcome === "done" && step.note !== NO_BANNER_NOTE
        ? [{ scenario: step.scenario, step: step.index }]
        : [],
    ),
    measured: measuredElements(
      [{ scenario: runnable.id, observations: outcome.observations }],
      options.surface.signals?.recorder.visits() ?? [],
    ),
    total: totalOf(outcome.observations),
  };

  const blockedAt = steps.find((step) => step.outcome !== "done");
  const last = steps.at(-1);
  if (blockedAt !== undefined) {
    return {
      arrived: false,
      stop: {
        step: blockedAt.index,
        verb: blockedAt.verb,
        element: blockedAt.element,
        reason: blockedAt.reason ?? blockedAt.outcome,
      },
      walked,
    };
  }
  const phase = options.surface.phaseController.current;
  // The phase never goes back, but a journey may: the page it ends on must still be the checkout or the payment.
  if (
    last !== undefined &&
    ARRIVED_PHASES.has(phase) &&
    (await atCheckout(options.surface, last))
  ) {
    return {
      arrived: true,
      at: { step: last.index, verb: last.verb },
      where: phase === "payment-latched" ? "payment" : "checkout",
      walked,
    };
  }
  return {
    arrived: false,
    stop: {
      step: last?.index ?? -1,
      verb: last?.verb ?? "",
      element: null,
      reason: "ends_before_checkout",
    },
    walked,
  };
}
