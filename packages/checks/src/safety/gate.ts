import type { Scope } from "../surface/surface.js";
import type { SafetyPhaseName } from "./phases.js";
import { isContinueSubmit, normalizeLabel, refusedWording } from "./wordlists.js";

export type GateTool = "click" | "type" | "select";

export type NavigatorToolName = GateTool | "back" | "look" | "report" | "finish";

export type FieldKind =
  | "phone"
  | "email"
  | "password"
  | "name"
  | "address"
  | "card"
  | "search"
  | "other";

export interface ElementFacts {
  readonly role: string;
  readonly name: string;
  readonly visibleText: string;
  readonly value: string;
  readonly tag: string;
  readonly inputType: string | null;
  readonly submits: boolean;
  readonly formMethod: "get" | "post" | null;
  readonly formAction: string | null;
  readonly formFields: readonly FieldKind[];
  /** Fields of the owning form a person can type in. Absent on platforms that do not count them. */
  readonly typedFields?: number;
  readonly fieldKind: FieldKind | null;
  readonly linkTarget: string | null;
}

export type GateAction =
  | { readonly tool: "click"; readonly element: ElementFacts }
  | { readonly tool: "type"; readonly element: ElementFacts; readonly typed: string }
  | { readonly tool: "select"; readonly element: ElementFacts; readonly option: string };

/** Why the gate refused: the step would leave the store, or it is not safe to take. */
export type GateReason = "off_site" | "unsafe_to_continue";

export type GateDecision = { allowed: true } | { allowed: false; reason: GateReason };

type Kind = "button" | "link" | "text" | "choice" | "pick";

const LATCHED: ReadonlySet<SafetyPhaseName> = new Set<SafetyPhaseName>(["payment-latched"]);

const PERSONAL_FIELDS: ReadonlySet<FieldKind> = new Set<FieldKind>([
  "phone",
  "email",
  "password",
  "name",
  "address",
  "card",
]);

/** Fields nothing is ever typed into, and forms holding them are never submitted at checkout. */
const SECRET_FIELDS: ReadonlySet<FieldKind> = new Set<FieldKind>(["card", "password"]);

const PLACEHOLDERS: ReadonlySet<string> = new Set([
  "{{phone}}",
  "{{email}}",
  "{{name}}",
  "{{address}}",
]);

const KNOWN_INPUT_TYPES: ReadonlySet<string> = new Set([
  "text",
  "search",
  "email",
  "tel",
  "url",
  "password",
  "number",
  "checkbox",
  "radio",
  "submit",
  "button",
  "reset",
  "image",
]);

function allow(): GateDecision {
  return { allowed: true };
}

function refuse(reason: GateReason): GateDecision {
  return { allowed: false, reason };
}

function kindOf(role: string): Kind | null {
  switch (role) {
    case "button":
      return "button";
    case "link":
      return "link";
    case "textbox":
    case "searchbox":
      return "text";
    case "checkbox":
    case "radio":
    case "switch":
      return "choice";
    case "combobox":
    case "listbox":
    case "option":
      return "pick";
    default:
      return null;
  }
}

function labelsOf(element: ElementFacts): string[] {
  return [element.name, element.visibleText, element.value].filter(
    (text) => normalizeLabel(text) !== "",
  );
}

function isContinueWording(element: ElementFacts): boolean {
  const labels = labelsOf(element);
  return labels.length > 0 && labels.every((label) => isContinueSubmit(label));
}

function carriesRefusedWording(action: GateAction): boolean {
  const texts = [action.element.name, action.element.visibleText, action.element.value];
  if (action.tool === "type") texts.push(action.typed);
  if (action.tool === "select") texts.push(action.option);
  return texts.some((text) => refusedWording(text).length > 0);
}

function inputTypeKnown(element: ElementFacts): boolean {
  if (element.tag !== "input") return true;
  return element.inputType !== null && KNOWN_INPUT_TYPES.has(element.inputType);
}

function parseWebUrl(value: string): URL | null {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:" ? url : null;
  } catch {
    return null;
  }
}

/** Scheme is checked before scope: javascript:, mailto: and the like are not sites at all. */
function targetReason(element: ElementFacts, kind: Kind, scope: Scope): GateReason | null {
  if (kind === "link" && element.linkTarget === null) return "unsafe_to_continue";
  for (const target of [element.linkTarget, element.formAction]) {
    if (target === null) continue;
    const url = parseWebUrl(target);
    if (url === null) return "unsafe_to_continue";
    if (!scope.allows(url)) return "off_site";
  }
  return null;
}

function submitRefused(element: ElementFacts, kind: Kind, phase: SafetyPhaseName): boolean {
  if (!element.submits) return false;
  if (phase === "checkout") {
    return (
      kind !== "button" ||
      !isContinueWording(element) ||
      element.formFields.some((field) => SECRET_FIELDS.has(field))
    );
  }
  return element.formFields.some((field) => PERSONAL_FIELDS.has(field));
}

function clickRefused(element: ElementFacts, kind: Kind, phase: SafetyPhaseName): boolean {
  if (submitRefused(element, kind, phase)) return true;
  if (phase !== "checkout") return false;
  return kind === "link" || (kind === "button" && !isContinueWording(element));
}

/** Free text goes only into search fields; contact placeholders only into checkout fields. */
function typeRefused(
  element: ElementFacts,
  kind: Kind,
  typed: string,
  phase: SafetyPhaseName,
): boolean {
  if (kind !== "text" || element.fieldKind === null) return true;
  if (element.fieldKind === "search") return false;
  if (phase !== "checkout" || SECRET_FIELDS.has(element.fieldKind)) return true;
  return !PLACEHOLDERS.has(typed);
}

function selectRefused(
  element: ElementFacts,
  kind: Kind,
  option: string,
  phase: SafetyPhaseName,
): boolean {
  if (kind !== "pick" || normalizeLabel(option) === "") return true;
  return submitRefused(element, kind, phase);
}

function actionRefused(action: GateAction, kind: Kind, phase: SafetyPhaseName): boolean {
  if (action.tool === "click") return clickRefused(action.element, kind, phase);
  if (action.tool === "type") return typeRefused(action.element, kind, action.typed, phase);
  return selectRefused(action.element, kind, action.option, phase);
}

function decideChecked(
  action: GateAction,
  phase: SafetyPhaseName,
  scope: Scope,
  needsLabel: boolean,
): GateDecision {
  if (LATCHED.has(phase)) return refuse("unsafe_to_continue");
  const { element } = action;
  const kind = kindOf(element.role);
  if (kind === null || !inputTypeKnown(element)) return refuse("unsafe_to_continue");
  const target = targetReason(element, kind, scope);
  if (target !== null) return refuse(target);
  if (carriesRefusedWording(action) || (needsLabel && labelsOf(element).length === 0)) {
    return refuse("unsafe_to_continue");
  }
  return actionRefused(action, kind, phase) ? refuse("unsafe_to_continue") : allow();
}

/** Refusals are `off_site` for a target outside the site, `unsafe_to_continue` otherwise. */
export function decide(action: GateAction, phase: SafetyPhaseName, scope: Scope): GateDecision {
  return decideChecked(action, phase, scope, true);
}

/**
 * The entry steps' path: every check of `decide` except the one that refuses an element with no
 * readable name. A close button is often an unlabelled icon, and the entry safety lets it through
 * as uncertain. The only other caller is the quantity step of a journey, for a button drawn as "+" or "−"
 * (safety/journey.ts). `decide` keeps its refusal for everyone else.
 */
export function decideEntry(
  action: GateAction,
  phase: SafetyPhaseName,
  scope: Scope,
): GateDecision {
  const { element } = action;
  // A form with no field to type in holds a select, a hidden token or a button. The personal-field rule
  // reads the kind of those fields (a country select is "address") and would refuse the one submit an
  // entry step needs, so for such a form it is not applied. A form with a typed field keeps the rule.
  if (element.submits && element.typedFields === 0) {
    const bare = { ...action, element: { ...element, formFields: [] } };
    return decideChecked(bare, phase, scope, false);
  }
  return decideChecked(action, phase, scope, false);
}

/** After the payment latch the navigator may only look, report and finish. */
export function phaseAllowsTool(tool: NavigatorToolName, phase: SafetyPhaseName): boolean {
  if (!LATCHED.has(phase)) return true;
  return tool === "look" || tool === "report" || tool === "finish";
}

/** Remembers each refused element for the run. The caller supplies the element key. */
export class ActionGate {
  readonly #refusals = new Map<string, GateReason>();

  check(key: string, action: GateAction, phase: SafetyPhaseName, scope: Scope): GateDecision {
    const remembered = this.#refusals.get(key);
    if (remembered !== undefined) return refuse(remembered);
    const decision = decide(action, phase, scope);
    if (!decision.allowed) this.#refusals.set(key, decision.reason);
    return decision;
  }

  refusalFor(key: string): GateReason | null {
    return this.#refusals.get(key) ?? null;
  }
}
