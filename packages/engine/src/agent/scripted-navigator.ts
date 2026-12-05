import type { BetaUsage } from "@anthropic-ai/sdk/resources/beta/messages/messages";
import type { BudgetPort, MeterRequest } from "../llm/budget.js";
import type { MissionId } from "../scan/events.js";
import type { ModelFinishReason, ReportKind, ReportRole, ToolRequest } from "./tools.js";
import type { MissionBrief, Navigator, NavigatorAnswer, Observation } from "./types.js";

export interface SnapshotElement {
  ref: string;
  role: string;
  name: string;
  /** The text after the colon on the element's line, unquoted; empty when there is none. */
  text: string;
}

export type JudgmentValue = boolean | number | string;

/**
 * Names the element a step acts on. With `name`, the element has that accessible name; several
 * matches end the mission as not_observable unless `nth` (0-based) picks one. With `afterText`,
 * the element is the first with `elementRole` that follows the one whose name or inline text
 * equals `afterText`; `nth` picks a later one of that role.
 */
export type ElementTarget = {
  elementRole: string;
  nth?: number;
} & ({ name: string; afterText?: undefined } | { afterText: string; name?: undefined });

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

export type MissionSteps = Readonly<Partial<Record<MissionId, readonly ScriptStep[]>>>;

export interface ScriptedNavigatorOptions {
  /** The same steps for every mission. Give either steps or missionSteps, not both. */
  steps?: readonly ScriptStep[];
  /** The steps of each mission, chosen by the mission the brief names. */
  missionSteps?: MissionSteps;
  judgments?: Readonly<Record<string, JudgmentValue>>;
  /** The prompt and output limit each scripted answer is reserved with. */
  request: MeterRequest;
  model: string;
  /** The usage each scripted answer reports, as a response from the service would carry it. */
  response: BetaUsage;
}

const ELEMENT_HEAD = /^\s*-\s+([A-Za-z_]+)(?:\s+"((?:[^"\\]|\\.)*)")?/;
const REF_TAG = /\[ref=([^\]]+)\]/;
const AFTER_REF = /^(?:\s*\[[^\]]*\])*\s*:(.*)$/;
const QUOTED = /^"((?:[^"\\]|\\.)*)"$/;

function unescapeName(name: string): string {
  return name.replace(/\\(.)/g, "$1");
}

function normalizeName(name: string): string {
  return name.replace(/\s+/g, " ").trim();
}

function inlineText(afterRef: string): string {
  const colon = AFTER_REF.exec(afterRef);
  if (colon === null) return "";
  const text = (colon[1] ?? "").trim();
  const quoted = QUOTED.exec(text);
  return quoted === null ? text : unescapeName(quoted[1] ?? "");
}

/** The elements of a snapshot that carry a ref, in page order. */
export function elementsIn(snapshot: string): SnapshotElement[] {
  const elements: SnapshotElement[] = [];
  for (const line of snapshot.split("\n")) {
    const tag = REF_TAG.exec(line);
    const head = ELEMENT_HEAD.exec(line);
    const role = head?.[1];
    if (tag === null || role === undefined) continue;
    elements.push({
      ref: tag[1] ?? "",
      role,
      name: unescapeName(head?.[2] ?? ""),
      text: inlineText(line.slice(tag.index + tag[0].length)),
    });
  }
  return elements;
}

function finishBlocked(reason: ModelFinishReason): ToolRequest {
  return { name: "finish", outcome: "blocked", reason };
}

type Found = SnapshotElement | "not_found" | "not_observable";

/**
 * Finds the one element the target names. Nothing or several matches end the mission rather than
 * being guessed at, unless nth says which match is wanted.
 */
function findElement(elements: readonly SnapshotElement[], target: ElementTarget): Found {
  if (target.afterText === undefined) {
    const wanted = normalizeName(target.name);
    const matches = elements.filter(
      (element) => element.role === target.elementRole && normalizeName(element.name) === wanted,
    );
    return chooseMatch(matches, target.nth);
  }
  return findAfter(elements, target.elementRole, target.afterText, target.nth ?? 0);
}

function chooseMatch(matches: readonly SnapshotElement[], nth: number | undefined): Found {
  if (nth !== undefined) return matches[nth] ?? "not_found";
  const [first, ...rest] = matches;
  if (first === undefined) return "not_found";
  return rest.length > 0 ? "not_observable" : first;
}

function findAfter(
  elements: readonly SnapshotElement[],
  elementRole: string,
  afterText: string,
  nth: number,
): Found {
  const wanted = normalizeName(afterText);
  const labels = elements.filter(
    (element) => normalizeName(element.name) === wanted || normalizeName(element.text) === wanted,
  );
  const [label, ...otherLabels] = labels;
  if (label === undefined) return "not_found";
  if (otherLabels.length > 0) return "not_observable";
  const following = elements
    .slice(elements.indexOf(label) + 1)
    .filter((element) => element.role === elementRole);
  return following[nth] ?? "not_found";
}

/**
 * A navigator that plays a fixed list of steps. Each answer reserves its request with the budget
 * port and reports the configured usage. It is a stand-in for the model navigator in the routine
 * suite and does not call any AI service.
 */
export class ScriptedNavigator implements Navigator {
  readonly #missionSteps: MissionSteps | null;
  #steps: readonly ScriptStep[];
  readonly #judgments: ReadonlyMap<string, JudgmentValue>;
  readonly #request: MeterRequest;
  readonly #model: string;
  readonly #response: BetaUsage;
  #budget: BudgetPort | null = null;
  #elements: SnapshotElement[] = [];
  #cursor = 0;

  constructor(options: ScriptedNavigatorOptions) {
    if ((options.steps === undefined) === (options.missionSteps === undefined)) {
      throw new Error("The scripted navigator takes steps or missionSteps, exactly one of them");
    }
    this.#missionSteps = options.missionSteps ?? null;
    this.#steps = options.steps ?? [];
    const judgments: Readonly<Record<string, JudgmentValue>> = options.judgments ?? {};
    this.#judgments = new Map(Object.entries(judgments));
    this.#request = options.request;
    this.#model = options.model;
    this.#response = options.response;
  }

  start(brief: MissionBrief, budget: BudgetPort): void {
    this.#budget = budget;
    if (this.#missionSteps === null) return;
    const steps = this.#missionSteps[brief.mission];
    if (steps === undefined) {
      throw new Error(`The scripted navigator has no steps for the mission ${brief.mission}`);
    }
    this.#steps = steps;
    this.#cursor = 0;
    this.#elements = [];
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
