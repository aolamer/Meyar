import type { Scope } from "../surface/surface.js";
import { decide, decideEntry, type ElementFacts, type FieldKind, type GateAction } from "./gate.js";
import { ENTRY_ACTION_WORDS, ENTRY_CONSENT_WORDS, targetsOrdering } from "./intent.js";
import { isAtLeast, type SafetyPhaseName } from "./phases.js";
import {
  ACTION_LINK_WORDS,
  carriesPhrase,
  isAddToCart,
  isProceedToCheckout,
  normalizeLabel,
  refusedWording,
} from "./wordlists.js";

/** The steps of a journey that press a control. Each has its own rules; `journeyPressAllowed` reads them all. */
export type JourneyStep =
  | "open_item"
  | "choose"
  | "press"
  | "open_cart"
  | "set_quantity"
  | "remove_from_cart"
  | "apply_coupon_type"
  | "apply_coupon_press"
  | "switch_language";

/** The form that holds a coupon field, as read on the page. */
export interface CouponForm {
  /** The kind of every field of the form that a person can type in. */
  readonly typedFields: readonly FieldKind[];
  /** The label of the coupon field, as the page shows it. */
  readonly fieldLabel: string;
}

export interface JourneyPressInput {
  readonly step: JourneyStep;
  readonly facts: ElementFacts;
  /** The option a `choose` step takes, or null. */
  readonly option: string | null;
  /** The code a coupon step types, or the number a quantity field takes, or null. */
  readonly typed: string | null;
  readonly phase: SafetyPhaseName;
  readonly scope: Scope;
  /** Words of agreement from the rule pack. They only refuse more. */
  readonly consentWords: readonly string[];
  /**
   * True when a control that leads to the checkout is on the page and open. `press` reads it, and so do `choose` and
   * `open_item` when what they press is a button.
   */
  readonly checkoutControlVisible: boolean;
  /** The coupon's form, for the two coupon steps; null for every other step. */
  readonly couponForm: CouponForm | null;
}

/**
 * Why a journey step was refused. Rules are checked in this order and the first that holds is given:
 * the payment latch, the checkout, the checkout control, no words, the words, a typed form, a leaving
 * link, the words of the step, the number, the coupon's form and code, and last the gate.
 */
export type JourneyRefusal =
  | "payment_latched"
  | "checkout_phase"
  | "checkout_control_visible"
  | "no_words"
  | "wording"
  | "typed_form"
  | "leaves_store"
  | "step_words"
  | "quantity_value"
  | "coupon_field"
  | "coupon_code"
  | "gate";

export type JourneyDecision =
  | { readonly allowed: true }
  | { readonly allowed: false; readonly reason: JourneyRefusal };

/* The words of each named step. They are read with the same folding as the lists in wordlists.ts. */

const CART_WORDS = [
  "السلة",
  "سلة التسوق",
  "سلة المشتريات",
  "عربة",
  "العربة",
  "عربة التسوق",
  "cart",
  "basket",
  "bag",
];

/** Words that empty a cart. Only `remove_from_cart` takes anything out, and only one item. */
const EMPTY_WORDS = ["empty", "clear", "إفراغ", "أفرغ", "تفريغ", "مسح", "امسح"];

/** Symbols that mean plus or minus. They fold to nothing, so they are read as whole labels. */
const QUANTITY_SYMBOLS = ["+", "−", "-"];
const QUANTITY_WORDS = [
  "الكمية",
  "زيادة",
  "إنقاص",
  "تحديث",
  "quantity",
  "qty",
  "increase",
  "decrease",
  "update",
];
const QUANTITY_ROLES: ReadonlySet<string> = new Set([
  "textbox",
  "combobox",
  "listbox",
  "option",
  "button",
]);

/** The controls that take the number itself: a field it is typed into, or a list it is chosen from. */
const NUMBER_ROLES: ReadonlySet<string> = new Set(["textbox", "combobox", "listbox"]);

/** What a quantity field takes: the numbers a journey may ask for. */
const QUANTITY_VALUE = /^(?:[1-9]|10)$/u;

const REMOVE_WORDS = ["إزالة", "حذف", "شيل", "احذف", "احذفي", "احذفوا", "remove", "delete"];
const ACCOUNT_WORDS = ["account", "sign in", "login", "حساب", "الحساب", "حسابي", "حسابك"];
const ADDRESS_WORDS = ["address", "addresses", "عنوان", "العنوان", "عناوين"];
const CARD_WORDS = ["card", "cards", "بطاقة", "البطاقة", "بطاقات"];
const ALL_WORDS = ["all", "everything", "الكل", "كل", "جميع"];

/** The language names a `switch_language` may press. Fixed in code: no pack or file adds to them. */
const LANGUAGE_NAMES = [
  "العربية",
  "عربي",
  "الإنجليزية",
  "إنجليزي",
  "English",
  "Arabic",
  "EN",
  "AR",
];
/** The only words that may stand beside a language's name: "English tea" is a product, not a language control. */
const LANGUAGE_HELPERS = [
  "language",
  "lang",
  "switch",
  "change",
  "to",
  "in",
  "اللغة",
  "لغة",
  "تغيير",
  "التبديل",
  "إلى",
];

/** "كود" alone is no coupon word: a one-time code and an activation code carry it too. */
const COUPON_WORDS = [
  "كوبون",
  "الكوبون",
  "قسيمة",
  "القسيمة",
  "خصم",
  "الخصم",
  "coupon",
  "promo",
  "voucher",
  "discount code",
];
/** Words of a field that takes another kind of code, whatever else its label says: a one-time code, a gift card, a bank card. */
const OTHER_CODE_WORDS = [
  "otp",
  "sms",
  "verification",
  "one time",
  "تحقق",
  "التحقق",
  "تفعيل",
  "التفعيل",
  "gift",
  "هدية",
  "الهدية",
  "هدايا",
  "الهدايا",
];
const APPLY_WORDS = ["تطبيق", "التطبيق", "تفعيل", "استخدم", "apply", "redeem", "use"];
const COUPON_FORBIDDEN_FIELDS: ReadonlySet<FieldKind> = new Set<FieldKind>([
  "password",
  "card",
  "phone",
  "email",
  "address",
  "name",
]);
const COUPON_CODE = /^[\p{L}\p{N}_-]{1,40}$/u;

/** Words that buy or sign in, which a named step refuses. Entry's own lists supply the rest. */
const NAMED_PURCHASE_WORDS = [
  "buy",
  "order",
  "subscribe",
  "sign in",
  "log in",
  "login",
  "sign out",
  "logout",
];

/** Removals that the link list does not carry. */
const MORE_REMOVE_WORDS = ["احذف", "احذفي", "احذفوا", "شيل", "شيلي", "شيلوا"];

/** Words of the link list that mean none of what a general step must not do: a favourite and a comparison. */
const HARMLESS = new Set(["wishlist", "compare", "المفضلة"].map(normalizeLabel));
/** The cart itself. `press` leaves it to `open_cart`; a product or an option may be a basket. */
const CART_LINK_WORDS = new Set(["cart", "basket", "السلة"].map(normalizeLabel));

/** What `press` refuses: the link list without the harmless words, and entry's own words. */
const PRESS_WORDS = [
  ...ACTION_LINK_WORDS.filter((word) => !HARMLESS.has(word)),
  ...ENTRY_ACTION_WORDS,
  ...MORE_REMOVE_WORDS,
];
const ITEM_WORDS = PRESS_WORDS.filter((word) => !CART_LINK_WORDS.has(word));

/** Each step that presses a control by its name reads the same refusal of buying words. */
const NAMED_STEPS: ReadonlySet<JourneyStep> = new Set<JourneyStep>([
  "open_cart",
  "set_quantity",
  "remove_from_cart",
  "switch_language",
  "apply_coupon_type",
  "apply_coupon_press",
]);

/** The roles a choice is taken from by its option. Any other role is pressed. */
const LIST_ROLES: ReadonlySet<string> = new Set(["combobox", "listbox", "option"]);

const COUPON_STEPS: ReadonlySet<JourneyStep> = new Set<JourneyStep>([
  "apply_coupon_type",
  "apply_coupon_press",
]);

const WORD_STEPS: ReadonlySet<JourneyStep> = new Set<JourneyStep>(["press", "open_item", "choose"]);

function refuse(reason: JourneyRefusal): JourneyDecision {
  return { allowed: false, reason };
}

/** Labels that carry a word the lists can read: a symbol-only label reads as no words at all. */
function wordedTexts(texts: readonly string[]): string[] {
  return texts.filter((text) => normalizeLabel(text) !== "");
}

function labelsOf(input: JourneyPressInput): string[] {
  const { facts, option, step } = input;
  const choice = step === "choose" && option !== null ? [option] : [];
  return [facts.name, facts.visibleText, facts.value, ...choice];
}

function anyCarries(texts: readonly string[], phrases: readonly string[]): boolean {
  return texts.some((text) => carriesPhrase(text, phrases));
}

/** The words that refuse a named step: buying, ordering, paying, signing in, subscribing, consent, cart-adding and checkout. */
function namedWordingRefused(texts: readonly string[], consentWords: readonly string[]): boolean {
  return texts.some(
    (text) =>
      refusedWording(text).length > 0 ||
      isAddToCart(text) ||
      isProceedToCheckout(text) ||
      carriesPhrase(text, NAMED_PURCHASE_WORDS) ||
      carriesPhrase(text, ENTRY_ACTION_WORDS) ||
      carriesPhrase(text, [...ENTRY_CONSENT_WORDS, ...consentWords]),
  );
}

/** The words that refuse a press, a choice or an item: buying, signing in, subscribing, removing, consent and the checkout. */
function wordRefused(input: JourneyPressInput, texts: readonly string[]): boolean {
  const words = input.step === "press" ? PRESS_WORDS : ITEM_WORDS;
  return texts.some(
    (text) =>
      refusedWording(text).length > 0 ||
      isAddToCart(text) ||
      isProceedToCheckout(text) ||
      carriesPhrase(text, words) ||
      carriesPhrase(text, [...ENTRY_CONSENT_WORDS, ...input.consentWords]),
  );
}

function wordingRefused(input: JourneyPressInput): boolean {
  const { facts, step, couponForm } = input;
  if (targetsOrdering(facts)) return true;
  const texts = wordedTexts([
    ...labelsOf(input),
    ...(couponForm !== null ? [couponForm.fieldLabel] : []),
  ]);
  if (WORD_STEPS.has(step)) return wordRefused(input, texts);
  if (NAMED_STEPS.has(step)) return namedWordingRefused(texts, input.consentWords);
  return false;
}

function leavesStore(facts: ElementFacts, scope: Scope): boolean {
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

/** A form with a field to type in is never sent, except by the coupon. A gate that cannot count them counts every field it lists. */
function sendsTypedForm(facts: ElementFacts): boolean {
  const typeable = facts.typedFields ?? facts.formFields.length;
  return facts.submits && typeable > 0;
}

/** The kinds of field a coupon step must not meet, in the form the caller read and in the element's own. */
function couponFieldRefused(input: JourneyPressInput): boolean {
  const { couponForm, facts, step } = input;
  if (couponForm === null || couponForm.typedFields.length !== 1) return true;
  // The field's own words count when it is typed into; a button's words say nothing about the field.
  const labels = [couponForm.fieldLabel, ...(step === "apply_coupon_type" ? [facts.name] : [])];
  if (!anyCarries(labels, COUPON_WORDS)) return true;
  if (anyCarries(labels, [...OTHER_CODE_WORDS, ...CARD_WORDS])) return true;
  if ((facts.typedFields ?? 0) > 1) return true;
  if (step === "apply_coupon_type") {
    if (facts.role !== "textbox" && facts.role !== "searchbox") return true;
    if (facts.inputType === "password") return true;
  }
  const own = facts.fieldKind === null ? [] : [facts.fieldKind];
  const kinds = [...couponForm.typedFields, ...facts.formFields, ...own];
  return kinds.some((kind) => COUPON_FORBIDDEN_FIELDS.has(kind));
}

/** A button drawn as a plus or a minus and nothing else, as most stores draw the quantity. */
function isQuantitySymbol(facts: ElementFacts): boolean {
  const texts = [facts.name, facts.visibleText, facts.value].map((text) => text.trim());
  const shown = texts.filter((text) => text !== "");
  return (
    facts.role === "button" &&
    shown.length > 0 &&
    shown.every((text) => QUANTITY_SYMBOLS.includes(text))
  );
}

function quantityRefused(
  input: JourneyPressInput,
  texts: readonly string[],
): JourneyRefusal | null {
  const { facts, typed } = input;
  const named = isQuantitySymbol(facts) || anyCarries(texts, QUANTITY_WORDS);
  if (!named || !QUANTITY_ROLES.has(facts.role)) return "step_words";
  // "Update" is the button beside a quantity list, and also the button beside an address.
  if (anyCarries(texts, [...ACCOUNT_WORDS, ...ADDRESS_WORDS, ...CARD_WORDS])) return "step_words";
  if (typed === null) return null;
  const plainField =
    NUMBER_ROLES.has(facts.role) && (facts.fieldKind === null || facts.fieldKind === "other");
  return plainField && QUANTITY_VALUE.test(typed) ? null : "quantity_value";
}

/** A label that holds a language's name and nothing but the words that go with it. */
function isLanguageLabel(text: string): boolean {
  const words = (phrases: readonly string[]) => new Set(phrases.map(normalizeLabel));
  const names = words(LANGUAGE_NAMES);
  const helpers = words(LANGUAGE_HELPERS);
  const tokens = normalizeLabel(text).split(" ");
  return (
    tokens.some((token) => names.has(token)) &&
    tokens.every((token) => names.has(token) || helpers.has(token))
  );
}

function stepRefused(input: JourneyPressInput): JourneyRefusal | null {
  const { option, step, typed } = input;
  const texts = wordedTexts(labelsOf(input));
  switch (step) {
    case "open_cart":
      if (anyCarries(texts, [...REMOVE_WORDS, ...EMPTY_WORDS])) return "step_words";
      return anyCarries(texts, CART_WORDS) ? null : "step_words";
    case "set_quantity":
      return quantityRefused(input, texts);
    case "remove_from_cart": {
      if (!anyCarries(texts, REMOVE_WORDS)) return "step_words";
      const forbidden = [ACCOUNT_WORDS, ADDRESS_WORDS, CARD_WORDS, ALL_WORDS];
      return forbidden.some((words) => anyCarries(texts, words)) ? "step_words" : null;
    }
    case "switch_language":
      return texts.length > 0 && texts.every(isLanguageLabel) ? null : "step_words";
    case "choose":
      return option !== null && normalizeLabel(option) !== "" ? null : "step_words";
    case "apply_coupon_type":
      if (couponFieldRefused(input)) return "coupon_field";
      return typed !== null && COUPON_CODE.test(typed) ? null : "coupon_code";
    case "apply_coupon_press":
      if (couponFieldRefused(input)) return "coupon_field";
      return anyCarries(texts, APPLY_WORDS) ? null : "step_words";
    case "press":
    case "open_item":
      return null;
  }
}

/**
 * Whether this is a press on any button the project named, whatever the step is called: a size may be drawn as a button,
 * and so may an order under a harmless word. A radio button, a list's option and an item's link are not.
 */
function pressesNamedControl(input: JourneyPressInput): boolean {
  if (input.step === "press") return true;
  return (input.step === "choose" || input.step === "open_item") && input.facts.role === "button";
}

/** Every rule of a step, in the order of JourneyRefusal. The gate is called last, for what the rules do not cover. */
function firstRefusal(input: JourneyPressInput): JourneyRefusal | null {
  const { facts, phase, scope, step } = input;
  if (phase === "payment-latched") return "payment_latched";
  if (isAtLeast(phase, "checkout")) return "checkout_phase";
  if (input.checkoutControlVisible && pressesNamedControl(input)) return "checkout_control_visible";
  if (WORD_STEPS.has(step) && wordedTexts(labelsOf(input)).length === 0) return "no_words";
  if (wordingRefused(input)) return "wording";
  if (!COUPON_STEPS.has(step) && sendsTypedForm(facts)) return "typed_form";
  if (leavesStore(facts, scope)) return "leaves_store";
  return stepRefused(input);
}

/**
 * What the gate is asked: a choice in a list takes the option, and a choice drawn as a radio button, a button or a link
 * is pressed, as every other step presses or focuses its element. The gate types
 * free text into search fields only, so a coupon or a quantity is asked as a press on its field: which field it is, and
 * what may be typed there, were decided above.
 */
function gateAction(input: JourneyPressInput): GateAction {
  if (input.step === "choose" && LIST_ROLES.has(input.facts.role)) {
    return { tool: "select", element: input.facts, option: input.option ?? "" };
  }
  return { tool: "click", element: input.facts };
}

/**
 * Whether one step of a journey may go ahead, and if not, the first rule that refuses it. It only
 * refuses more than the gate: the gate's own decision is the last rule, and nothing in the input
 * other than these fields is read, so a word from a map, a pack or a file cannot widen it.
 */
export function journeyPressAllowed(input: JourneyPressInput): JourneyDecision {
  const reason = firstRefusal(input);
  if (reason !== null) return refuse(reason);
  // A plus or a minus has no word for the gate to read. Every check of the gate but that one is asked.
  const ask = input.step === "set_quantity" && isQuantitySymbol(input.facts) ? decideEntry : decide;
  const decision = ask(gateAction(input), input.phase, input.scope);
  if (decision.allowed) return { allowed: true };
  return refuse(decision.reason === "off_site" ? "leaves_store" : "gate");
}
