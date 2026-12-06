import fs from "node:fs";
import { z } from "zod";
import { FileError, parseStructured, validateFile } from "../files.js";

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

const BareStep = VerbName;
const OpenStep = z.object({ open: z.string().min(1).max(500), page: PageName }).strict();
const AddToCartStep = z.object({ add_to_cart: z.literal(true), page: PageName }).strict();
const CheckoutStep = z.object({ checkout: z.literal(true), page: PageName }).strict();

const ScenarioFileSchema = z
  .object({
    version: z.literal(1),
    scenarios: z
      .array(
        z
          .object({
            id: z
              .string()
              .regex(/^[a-z][a-z0-9_-]*$/u, { message: "lower-case words joined by hyphens" }),
            title: z.string().min(1).max(200),
            steps: z
              .array(z.union([BareStep, OpenStep, AddToCartStep, CheckoutStep]))
              .min(1)
              .max(40),
          })
          .strict(),
      )
      .min(1)
      .max(40),
  })
  .strict();

export interface Step {
  readonly verb: Verb;
  /** A path or address for `open`. */
  readonly target: string | null;
  /** The page the step leaves the shopper on, when it names one. */
  readonly page: string | null;
}

export interface Scenario {
  readonly id: string;
  readonly title: string;
  readonly steps: readonly Step[];
}

function toStep(raw: z.infer<typeof ScenarioFileSchema>["scenarios"][number]["steps"][number]): {
  verb: (typeof ALL_VERBS)[number];
  target: string | null;
  page: string | null;
} {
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
    return { id: scenario.id, title: scenario.title, steps };
  });
}
