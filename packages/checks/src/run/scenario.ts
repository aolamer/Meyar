import { createHash } from "node:crypto";
import fs from "node:fs";
import { z } from "zod";
import { FileError, parseStructured, validateFile } from "../files.js";
import { RunError } from "../scan/errors.js";

/** The verbs a scenario may use. None of them pays or places an order, and none ever will. */
export const ALL_VERBS = [
  "open",
  "search",
  "open_result",
  "sort",
  "add_to_cart",
  "open_cart",
  "set_quantity",
  "checkout",
  "fill_contact",
  "switch_language",
] as const;

/** The verbs the engine runs so far. */
export const AVAILABLE_VERBS = ["open", "add_to_cart", "checkout"] as const;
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

const BareStep = VerbName;
const OpenStep = z.object({ open: z.string().min(1).max(500), page: PageName }).strict();
const AddToCartStep = z.object({ add_to_cart: z.literal(true), page: PageName }).strict();
const CheckoutStep = z.object({ checkout: z.literal(true), page: PageName }).strict();

export const StepSchema = z.union([BareStep, OpenStep, AddToCartStep, CheckoutStep]);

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
}

export interface Step extends RawStep {
  readonly verb: Verb;
  /** A path or address for `open`. */
  readonly target: string | null;
  /** The page the step leaves the shopper on, when it names one. */
  readonly page: string | null;
}

export interface Approval {
  readonly on: string;
  readonly hash: string;
}

export interface Scenario {
  readonly id: string;
  readonly title: string;
  readonly from: string | null;
  readonly steps: readonly Step[];
  readonly approval: Approval | null;
}

export function toStep(raw: z.infer<typeof StepSchema>): RawStep {
  if (typeof raw === "string") return { verb: raw, target: null, page: null };
  if ("open" in raw) return { verb: "open", target: raw.open, page: raw.page };
  return { verb: "add_to_cart" in raw ? "add_to_cart" : "checkout", target: null, page: raw.page };
}

/** Reads `meyar.scenarios.yaml`. A verb the engine does not run yet is refused with the ones it does. */
export function loadScenarios(file: string): Scenario[] {
  let text: string;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch {
    throw new FileError({ file, line: 0, message: "The scenarios file cannot be read" });
  }
  const parsed = parseStructured(file, text);
  const data = validateFile(file, parsed, ScenarioFileSchema);
  const seen = new Set<string>();
  return data.scenarios.map((scenario, scenarioIndex) => {
    if (seen.has(scenario.id)) {
      throw new FileError({
        file,
        line: parsed.lineOf(["scenarios", scenarioIndex, "id"]),
        message: `The scenario ${scenario.id} appears twice`,
      });
    }
    seen.add(scenario.id);
    const steps = scenario.steps.map((raw, stepIndex): Step => {
      const step = toStep(raw);
      if (!(AVAILABLE_VERBS as readonly string[]).includes(step.verb)) {
        throw new FileError({
          file,
          line: parsed.lineOf(["scenarios", scenarioIndex, "steps", stepIndex]),
          message: `The verb ${step.verb} is not available yet. Available: ${AVAILABLE_VERBS.join(", ")}`,
        });
      }
      return { ...step, verb: step.verb as Verb };
    });
    return {
      id: scenario.id,
      title: scenario.title,
      from: scenario.from ?? null,
      steps,
      approval: scenario.approved ?? null,
    };
  });
}

/** A fingerprint of what a scenario does: its id and its steps. A new title does not change it. */
export function scenarioHash(id: string, steps: readonly RawStep[]): string {
  const canonical = JSON.stringify([id, steps.map((step) => [step.verb, step.target, step.page])]);
  return `sha256:${createHash("sha256").update(canonical).digest("hex")}`;
}

export type ApprovalStatus = "approved" | "unapproved" | "changed";

export function approvalStatus(scenario: Scenario): ApprovalStatus {
  if (scenario.approval === null) return "unapproved";
  return scenario.approval.hash === scenarioHash(scenario.id, scenario.steps)
    ? "approved"
    : "changed";
}

/** The shape a step has in a scenarios file. */
export function stepToFile(step: RawStep): string | Record<string, unknown> {
  if (step.verb === "open") return { open: step.target, page: step.page };
  if ((step.verb === "add_to_cart" || step.verb === "checkout") && step.page !== null) {
    return { [step.verb]: true, page: step.page };
  }
  return step.verb;
}

/** A journey on one line: `open /product/x → add to cart → checkout`. */
export function journeyText(steps: readonly RawStep[]): string {
  return steps
    .map((step) => (step.verb === "open" ? `open ${step.target}` : step.verb.replaceAll("_", " ")))
    .join(" → ");
}

/**
 * Nothing runs unconfirmed: a scenario the developer has not approved, or that changed after they
 * did, stops the command before the store is opened, and the message says how to approve it.
 */
export function requireApproved(scenarios: readonly Scenario[], file: string): void {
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

/** Reads a scenarios file and refuses it unless every scenario in it is approved. */
export function loadApprovedScenarios(file: string): Scenario[] {
  const scenarios = loadScenarios(file);
  requireApproved(scenarios, file);
  return scenarios;
}
