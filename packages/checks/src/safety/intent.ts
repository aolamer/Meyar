import type { ElementFacts } from "./gate.js";
import {
  isActionLink,
  isAddToCart,
  isProceedToCheckout,
  isSortControl,
  refusedWording,
} from "./wordlists.js";

/**
 * What a scenario verb means to do with the element it clicks. The action gate decides by phase and
 * wording; the intent says the element must also be the kind of control the verb is about. The word
 * lists are in code: a pack or a map can narrow them (a guard) and never widen them.
 */
export type ClickIntent = "add_to_cart" | "go_to_checkout" | "sort" | "consent";

const ORDER_PATH = /(?:^|[/_-])(?:order|orders|purchase|buy|instant|express|place)(?:$|[/_.-])/iu;

function pathOf(target: string): string {
  try {
    return new URL(target).pathname;
  } catch {
    return target;
  }
}

/** A link or form that goes to an address which is about buying at once. */
function targetsOrdering(facts: ElementFacts): boolean {
  return [facts.linkTarget, facts.formAction].some(
    (target) => target !== null && ORDER_PATH.test(pathOf(target)),
  );
}

function labelsOf(facts: ElementFacts): string[] {
  return [facts.name, facts.visibleText, facts.value].filter((text) => text.trim() !== "");
}

export function intentAllows(intent: ClickIntent, facts: ElementFacts): boolean {
  if (facts.role !== "button" && facts.role !== "link") return false;
  if (targetsOrdering(facts)) return false;
  const labels = labelsOf(facts);
  if (labels.length === 0 || labels.some((label) => refusedWording(label).length > 0)) return false;
  // A banner's button may say what it does, but never something a shopper pays for or signs in to: any action word in
  // the label refuses it, the same list the other intents read (buy, order, pay, subscribe, sign in, delete).
  if (intent === "consent") {
    return !labels.some((label) => isActionLink({ pathSegments: [], paramNames: [], name: label }));
  }
  const matches =
    intent === "add_to_cart"
      ? isAddToCart
      : intent === "sort"
        ? isSortControl
        : isProceedToCheckout;
  return labels.some((label) => matches(label));
}
