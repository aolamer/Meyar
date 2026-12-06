/**
 * The payment step on an Android screen: the same signals as the web scan (`safety/payment-detect.ts`), read from the
 * visible nodes of the app. It only reads; the caller advances the phase from the result. Findings are fixed
 * identifiers, never app text. Android has no gateway frame and no URL signal.
 */

import type { DetectionResult } from "../safety/payment-detect.js";
import { isAtLeast, type SafetyPhaseName } from "../safety/phases.js";
import { normalizeLabel } from "../safety/wordlists.js";
import { nameOf, ownText, roleOf, visibleTextOf } from "./facts.js";
import {
  ADDRESS_PHRASES,
  CARD_FIELD_PHRASES,
  CHOICE_PHRASES,
  HEADING_PHRASES,
  NOT_A_PAYMENT_CARD,
  WHOLE_HEADINGS,
} from "./payment-words.js";
import type { Snapshot } from "./types.js";
import { fieldWords, resourceTag, visibleNodesOf } from "./walls.js";

/** One address field alone is a filter or a stock question; a checkout asks for several. */
const ADDRESS_FIELDS_OF_A_CHECKOUT = 2;

/** The card name keys: the card phrases with the spaces removed, as the web compares a field's name. */
const CARD_NAME_KEYS: readonly string[] = CARD_FIELD_PHRASES.map((phrase) =>
  phrase.replace(/ /gu, ""),
);

const CONJUNCTION = /(?:^|[^\p{L}\p{N}])[وف]?[لبك]?$/u;

function isWordChar(ch: string): boolean {
  return /\p{L}|\p{N}/u.test(ch);
}

/** The web's phrase rule: a whole word or phrase, which may carry the conjunction waw or fa and the ل, ب or ك before it. */
function containsPhrase(label: string, phrase: string): boolean {
  if (phrase === "") return false;
  let from = 0;
  for (;;) {
    const at = label.indexOf(phrase, from);
    if (at === -1) return false;
    const end = at + phrase.length;
    const endOk = end >= label.length || !isWordChar(label.charAt(end));
    if (endOk && CONJUNCTION.test(label.slice(0, at))) return true;
    from = at + 1;
  }
}

/** True when the folded text holds any of the folded phrases. */
function matchesAny(folded: string, phrases: readonly string[]): boolean {
  return phrases.some((phrase) => containsPhrase(folded, phrase));
}

function isCardExcluded(folded: string): boolean {
  return matchesAny(folded, NOT_A_PAYMENT_CARD);
}

/**
 * True when the leaf is the whole text of the nearest pressable node above it: a button's own label, which a Compose
 * dump keeps in a child. It names something to press and is not a heading the shopper reads, so the cart's
 * "Checkout" button does not turn the cart into the checkout page. A pressable that holds more than this one text
 * (a card or a whole screen marked clickable) leaves the leaf a heading.
 */
function isLabelOfPressable(nodes: Snapshot["nodes"], node: Snapshot["nodes"][number]): boolean {
  let current = node.parent === null ? undefined : nodes[node.parent];
  while (current !== undefined) {
    if (current.clickable || current.checkable) {
      return visibleTextOf(nodes, current) === ownText(node);
    }
    current = current.parent === null ? undefined : nodes[current.parent];
  }
  return false;
}

export function detectPaymentOnScreen(
  snapshot: Snapshot,
  app: string,
  phase: SafetyPhaseName,
): DetectionResult {
  const nodes = snapshot.nodes;
  const visible = visibleNodesOf(snapshot, app);
  const findings = new Set<string>();
  const buttonChoices = new Set<string>();
  let addressFields = 0;

  for (const node of visible) {
    const role = roleOf(node);

    if (role === "textbox" && !node.password) {
      const words = normalizeLabel(fieldWords(nodes, node));
      const key = normalizeLabel(resourceTag(node.resourceId)).replace(/ /gu, "");
      if (matchesAny(words, CARD_FIELD_PHRASES) || (key !== "" && CARD_NAME_KEYS.includes(key))) {
        findings.add("card-field:label");
      }
      if (matchesAny(words, ADDRESS_PHRASES)) addressFields += 1;
    }

    if (role === "radio" || role === "checkbox" || role === "switch" || role === "button") {
      const text = normalizeLabel(`${nameOf(nodes, node)} ${visibleTextOf(nodes, node)}`);
      for (const choice of CHOICE_PHRASES) {
        if (choice.id === "card" && isCardExcluded(text)) continue;
        if (!matchesAny(text, choice.phrases)) continue;
        if (role === "button") {
          if (node.clickable) buttonChoices.add(choice.id);
        } else {
          findings.add(`choice:${choice.id}`);
        }
      }
    }

    // A heading is text a shopper reads: a leaf that is neither pressed nor typed into.
    if (
      node.children.length === 0 &&
      !node.clickable &&
      role !== "textbox" &&
      role !== "button" &&
      !isLabelOfPressable(nodes, node)
    ) {
      const text = normalizeLabel(ownText(node));
      if (text !== "" && (matchesAny(text, HEADING_PHRASES) || WHOLE_HEADINGS.includes(text))) {
        findings.add("checkout:heading");
      }
    }
  }

  if (addressFields >= ADDRESS_FIELDS_OF_A_CHECKOUT) findings.add("checkout:address-form");

  // Buttons naming a method are payment controls only on a checkout; express buttons also sit on product pages.
  const onCheckout =
    isAtLeast(phase, "checkout") ||
    [...findings].some((finding) => finding.startsWith("checkout:"));
  if (onCheckout) for (const choice of buttonChoices) findings.add(`choice:${choice}`);

  const sorted = [...findings].sort();
  return {
    paymentControls: sorted.some(
      (finding) => finding.startsWith("card-field:") || finding.startsWith("choice:"),
    ),
    checkoutPage: sorted.some((finding) => finding.startsWith("checkout:")),
    findings: sorted,
  };
}
