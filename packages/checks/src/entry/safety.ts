import { decideEntry, type ElementFacts } from "../safety/gate.js";
import { entryWordingRefusal, targetsOrdering } from "../safety/intent.js";
import { isAtLeast, type SafetyPhaseName } from "../safety/phases.js";
import { normalizeLabel } from "../safety/wordlists.js";
import type { Scope } from "../surface/surface.js";

/** Why an entry press was refused. The first reason that holds is given, in this order. */
export type EntryRefusal =
  | "outside_cover"
  | "words"
  | "consent"
  | "form"
  | "off_site"
  | "phase"
  | "kind"
  | "nameless"
  | "gate";

export interface EntryPress {
  readonly step: { readonly kind: "close" | "country" | "language" | "store" };
  readonly action: "press" | "choose";
  readonly option: string | null;
  readonly facts: ElementFacts;
  readonly insideCover: boolean;
  readonly consentWords: readonly string[];
  /** The text of the cover, read as a whole: a cookie banner's words are consent only inside one. */
  readonly coverText: string;
  readonly phase: SafetyPhaseName;
  readonly scope: Scope;
}

export type EntryDecision =
  | { readonly allowed: true; readonly uncertain: boolean }
  | { readonly allowed: false; readonly reason: EntryRefusal };

/** Roles a press may take: a button or a link, and a radio button for a step that picks a country or language. */
const PRESS_ROLES: ReadonlySet<string> = new Set(["button", "link"]);
/** Roles a choice may take: what the gate reads as a pick. */
const CHOICE_ROLES: ReadonlySet<string> = new Set(["option", "combobox", "listbox"]);

function refuse(reason: EntryRefusal): EntryDecision {
  return { allowed: false, reason };
}

function labelTexts(press: EntryPress): string[] {
  const { facts } = press;
  const option = press.action === "choose" && press.option !== null ? [press.option] : [];
  return [facts.name, facts.visibleText, facts.value, ...option].filter(
    (text) => normalizeLabel(text) !== "",
  );
}

/** A link or form that leaves the site, or cannot be read as a web address at all, is refused as leaving. */
function leavesSite(facts: ElementFacts, scope: Scope): boolean {
  return [facts.linkTarget, facts.formAction].some((target) => {
    if (target === null) return false;
    try {
      const url = new URL(target);
      return (url.protocol !== "http:" && url.protocol !== "https:") || !scope.allows(url);
    } catch {
      return true;
    }
  });
}

function kindAllowed(press: EntryPress): boolean {
  const { role } = press.facts;
  if (press.action === "choose") return CHOICE_ROLES.has(role);
  if (PRESS_ROLES.has(role)) return true;
  return role === "radio" && press.step.kind !== "close";
}

/**
 * Whether one press or one choice of an entry step may go ahead. Every rule is checked in the order
 * of EntryRefusal; the first that fails is the reason. An entry step is the only caller of this
 * function, and it may refuse more than the gate does, never less.
 */
export function entryPressAllowed(press: EntryPress): EntryDecision {
  const { facts } = press;
  if (!press.insideCover) return refuse("outside_cover");

  const texts = labelTexts(press);
  const wording = entryWordingRefusal(texts, press.consentWords, press.coverText);
  if (wording === "words" || targetsOrdering(facts)) return refuse("words");
  if (wording === "consent") return refuse("consent");

  // A form that a person can type into is never submitted here. A gate that cannot count the typed fields
  // (typedFields absent) falls back to every field it lists, which is stricter.
  const typeable = facts.typedFields ?? facts.formFields.length;
  if (facts.submits && typeable > 0) return refuse("form");
  if (leavesSite(facts, press.scope)) return refuse("off_site");
  if (isAtLeast(press.phase, "checkout")) return refuse("phase");
  if (!kindAllowed(press)) return refuse("kind");

  // A close button may be an unlabelled icon. Only that case is allowed without a name, and it is
  // reported as uncertain, because the name cannot confirm what the button does.
  const nameless = texts.length === 0;
  const unnamedClose =
    nameless && press.step.kind === "close" && press.action === "press" && facts.role === "button";
  if (nameless && !unnamedClose) return refuse("nameless");

  const action =
    press.action === "press"
      ? { tool: "click" as const, element: facts }
      : { tool: "select" as const, element: facts, option: press.option ?? "" };
  const decision = decideEntry(action, press.phase, press.scope);
  if (!decision.allowed) {
    return refuse(decision.reason === "off_site" ? "off_site" : "gate");
  }
  return { allowed: true, uncertain: nameless };
}
