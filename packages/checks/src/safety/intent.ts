import type { ElementFacts } from "./gate.js";
import {
  isActionLink,
  isAddToCart,
  isProceedToCheckout,
  isSortControl,
  normalizeLabel,
  refusedWording,
} from "./wordlists.js";

/**
 * What a scenario verb means to do with the element it clicks. The action gate decides by phase and
 * wording; the intent says the element must also be the kind of control the verb is about. The word
 * lists are in code: a pack or a map can narrow them (a guard) and never widen them.
 */
export type ClickIntent = "add_to_cart" | "go_to_checkout" | "sort" | "consent" | "entry";

const ORDER_PATH = /(?:^|[/_-])(?:order|orders|purchase|buy|instant|express|place)(?:$|[/_.-])/iu;

/** Words an entry step (a popup's close, a country or a language) must never press: sign-up, sign-in and subscription. */
export const ENTRY_ACTION_WORDS: readonly string[] = [
  "اشترك",
  "اشتركي",
  "اشتركوا",
  "سجّل الدخول",
  "سجّلي الدخول",
  "سجّلوا الدخول",
  "إنشاء حساب",
  "أنشئ حساب",
  "أنشئي حساب",
  "أنشئوا حساب",
  "create account",
  "sign up",
  "signup",
  "سجل الآن",
  "سجّلي الآن",
  "سجّل",
  "سجلي",
  "تسجيل",
  "تسجيل جديد",
  "دخول",
  "انضم",
  "انضم إلينا",
  "انضمي الآن",
  "join",
  "join now",
  "join us",
];

/** Words of a popup's agreement to cookies or terms. An entry step never gives consent. */
export const ENTRY_CONSENT_WORDS: readonly string[] = [
  "قبول الكل",
  "قبول",
  "موافق",
  "موافقة",
  "أوافق",
  "accept",
  "agree",
  "allow all",
  "i agree",
  "allow",
  "allow cookies",
  "السماح",
  "السماح للكل",
  "اسمح",
];

/** Words that name a cookie or privacy consent in a cover. Only in such a cover do the soft words below refuse. */
const COOKIE_COVER_WORDS: readonly string[] = [
  "cookie",
  "cookies",
  "ملفات تعريف الارتباط",
  "ملفات الارتباط",
  "الكوكيز",
  "كوكيز",
  "privacy policy",
  "سياسة الخصوصية",
];

/** Words that look harmless but agree to a cookie banner. Refused as consent only inside a cookie cover. */
const SOFT_CONSENT_WORDS: readonly string[] = [
  "OK",
  "Okay",
  "Got it",
  "Continue",
  "I understand",
  "Understood",
  "حسنًا",
  "حسنا",
  "تمام",
  "متابعة",
  "فهمت",
  "استمرار",
];

/** True when the cover's text names cookies or privacy consent. A plain match: any word of it counts. */
function namesCookieConsent(coverText: string): boolean {
  const cover = normalizeLabel(coverText);
  return COOKIE_COVER_WORDS.some((word) => cover.includes(normalizeLabel(word)));
}

function pathOf(target: string): string {
  try {
    return new URL(target).pathname;
  } catch {
    return target;
  }
}

/** A link or form that goes to an address which is about buying at once. */
export function targetsOrdering(facts: ElementFacts): boolean {
  return [facts.linkTarget, facts.formAction].some(
    (target) => target !== null && ORDER_PATH.test(pathOf(target)),
  );
}

function labelsOf(facts: ElementFacts): string[] {
  return [facts.name, facts.visibleText, facts.value].filter((text) => text.trim() !== "");
}

/**
 * The words of an entry step: "words" for buy, order, pay, subscribe, sign in, delete, add to cart
 * and checkout; "consent" for an agreement word, from the entry list or the pack. Words are read in
 * every given text, and a text that holds both kinds of word is "words".
 */
export function entryWordingRefusal(
  texts: readonly string[],
  consentWords: readonly string[],
  coverText = "",
): "words" | "consent" | null {
  const live = texts.filter((text) => text.trim() !== "");
  const refusesWords = live.some(
    (name) =>
      isActionLink({ pathSegments: [], paramNames: [], name }, ENTRY_ACTION_WORDS) ||
      isProceedToCheckout(name),
  );
  if (refusesWords) return "words";
  const soft = namesCookieConsent(coverText) ? SOFT_CONSENT_WORDS : [];
  const words = [...ENTRY_CONSENT_WORDS, ...soft, ...consentWords];
  const refusesConsent = live.some((name) =>
    isActionLink({ pathSegments: [], paramNames: [], name }, words),
  );
  return refusesConsent ? "consent" : null;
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
  // An entry step's label holds none of the buying, sign-in, subscription and agreement words.
  if (intent === "entry") return entryWordingRefusal(labels, []) === null;
  return labels.some((label) => matcherFor(intent)(label));
}

/** The label list of an intent that matches its own control wording. */
function matcherFor(intent: Exclude<ClickIntent, "consent" | "entry">): (label: string) => boolean {
  switch (intent) {
    case "add_to_cart":
      return isAddToCart;
    case "sort":
      return isSortControl;
    case "go_to_checkout":
      return isProceedToCheckout;
  }
}
