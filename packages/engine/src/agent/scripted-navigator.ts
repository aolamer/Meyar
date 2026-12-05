import type { BetaUsage } from "@anthropic-ai/sdk/resources/beta/messages/messages";
import type { BudgetPort, MeterRequest } from "../llm/budget.js";
import type { ModelFinishReason, ReportKind, ReportRole, ToolRequest } from "./tools.js";
import type { MissionBrief, Navigator, NavigatorAnswer, Observation } from "./types.js";

export interface SnapshotElement {
  ref: string;
  role: string;
  name: string;
}

export type JudgmentValue = boolean | number | string;

export interface ElementTarget {
  elementRole: string;
  name: string;
}

export type ScriptStep =
  | ({ kind: "click"; intent: string } & ElementTarget)
  | ({ kind: "type"; value: string } & ElementTarget)
  | ({ kind: "select"; option: string } & ElementTarget)
  | { kind: "back" }
  | { kind: "look"; reason: string }
  | {
      kind: "report";
      reportKind: ReportKind;
      targets: readonly ({ role: ReportRole } & ElementTarget)[];
    }
  | { kind: "blocked"; reason: ModelFinishReason };

export interface ScriptedNavigatorOptions {
  steps: readonly ScriptStep[];
  judgments?: Readonly<Record<string, JudgmentValue>>;
  /** The prompt and output limit each scripted answer is reserved with. */
  request: MeterRequest;
  model: string;
  /** The usage each scripted answer reports, as a response from the service would carry it. */
  response: BetaUsage;
}

const ELEMENT_HEAD = /^\s*-\s+([A-Za-z_]+)(?:\s+"((?:[^"\\]|\\.)*)")?/;
const REF_TAG = /\[ref=([^\]]+)\]/;

function unescapeName(name: string): string {
  return name.replace(/\\(.)/g, "$1");
}

function normalizeName(name: string): string {
  return name.replace(/\s+/g, " ").trim();
}

/** The elements of a snapshot that carry a ref, in page order. */
export function elementsIn(snapshot: string): SnapshotElement[] {
  const elements: SnapshotElement[] = [];
  for (const line of snapshot.split("\n")) {
    const ref = REF_TAG.exec(line)?.[1];
    const head = ELEMENT_HEAD.exec(line);
    const role = head?.[1];
    if (ref === undefined || role === undefined) continue;
    elements.push({ ref, role, name: unescapeName(head?.[2] ?? "") });
  }
  return elements;
}

function finishBlocked(reason: ModelFinishReason): ToolRequest {
  return { name: "finish", outcome: "blocked", reason };
}

/**
 * Finds the one element with the role and accessible name. Nothing or several matches end the
 * mission rather than being guessed at.
 */
function findElement(
  elements: readonly SnapshotElement[],
  target: ElementTarget,
): SnapshotElement | "not_found" | "not_observable" {
  const wanted = normalizeName(target.name);
  const matches = elements.filter(
    (element) => element.role === target.elementRole && normalizeName(element.name) === wanted,
  );
  const [first, ...rest] = matches;
  if (first === undefined) return "not_found";
  if (rest.length > 0) return "not_observable";
  return first;
}

/**
 * A navigator that plays a fixed list of steps. Each answer reserves its request with the budget
 * port and reports the configured usage. It is a stand-in for the model navigator in the routine
 * suite and does not call any AI service.
 */
export class ScriptedNavigator implements Navigator {
  readonly #steps: readonly ScriptStep[];
  readonly #judgments: ReadonlyMap<string, JudgmentValue>;
  readonly #request: MeterRequest;
  readonly #model: string;
  readonly #response: BetaUsage;
  #budget: BudgetPort | null = null;
  #elements: SnapshotElement[] = [];
  #cursor = 0;

  constructor(options: ScriptedNavigatorOptions) {
    this.#steps = options.steps;
    const judgments: Readonly<Record<string, JudgmentValue>> = options.judgments ?? {};
    this.#judgments = new Map(Object.entries(judgments));
    this.#request = options.request;
    this.#model = options.model;
    this.#response = options.response;
  }

  start(_brief: MissionBrief, budget: BudgetPort): void {
    this.#budget = budget;
  }

  next(observation: Observation): Promise<NavigatorAnswer> {
    return new Promise((resolve) => resolve(this.#answer(observation)));
  }

  /** The scripted answer for a judgment key, or null when the script gives none. */
  judge(key: string): JudgmentValue | null {
    return this.#judgments.get(key) ?? null;
  }

  #answer(observation: Observation): NavigatorAnswer {
    if (this.#budget === null) {
      throw new Error("The navigator was used before the mission started");
    }
    const decision = this.#budget.reserve(this.#request);
    if (!decision.allowed) return { kind: "stopped", reason: "limit_reached" };
    decision.reservation.settle(this.#response, this.#model);

    if (observation.kind === "snapshot") this.#elements = elementsIn(observation.text);
    const step = this.#steps[this.#cursor];
    this.#cursor += 1;
    if (step === undefined) {
      return { kind: "tools", requests: [{ name: "finish", outcome: "done", reason: null }] };
    }
    return { kind: "tools", requests: this.#requestsFor(step) };
  }

  #requestsFor(step: ScriptStep): ToolRequest[] {
    if (step.kind === "back") return [{ name: "back" }];
    if (step.kind === "look") return [{ name: "look", reason: step.reason }];
    if (step.kind === "blocked") return [finishBlocked(step.reason)];
    if (step.kind === "report") {
      const refs: { ref: string; role: ReportRole }[] = [];
      for (const target of step.targets) {
        const found = findElement(this.#elements, target);
        if (typeof found === "string") return [finishBlocked(found)];
        refs.push({ ref: found.ref, role: target.role });
      }
      return [{ name: "report", kind: step.reportKind, refs }];
    }
    const found = findElement(this.#elements, step);
    if (typeof found === "string") return [finishBlocked(found)];
    if (step.kind === "click") {
      return [{ name: "click", ref: found.ref, intent: step.intent }];
    }
    if (step.kind === "type") return [{ name: "type", ref: found.ref, value: step.value }];
    return [{ name: "select", ref: found.ref, option: step.option }];
  }
}
