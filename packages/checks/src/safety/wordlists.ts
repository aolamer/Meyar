const MARKS = /[\p{Mn}\p{Me}]/gu;
const INVISIBLE = /\p{Cf}/gu;
const TATWEEL = /\u0640/g;
const ALEF_WASLA = /\u0671/g;
const TAA_MARBUTA = /\u0629/g;
const ALEF_MAQSURA = /\u0649/g;
const SEPARATORS = /[\p{P}\p{S}\s]+/gu;

/**
 * Compatibility decomposition turns presentation forms into plain letters and
 * splits accents and hamzas off as marks, which are then dropped.
 */
function fold(text: string, invisibleAs: "" | " "): string {
  const value = typeof text === "string" ? text : "";
  return value
    .normalize("NFKD")
    .replace(MARKS, "")
    .replace(INVISIBLE, invisibleAs)
    .replace(TATWEEL, "")
    .normalize("NFC")
    .toLowerCase()
    .replace(ALEF_WASLA, "ا")
    .replace(TAA_MARBUTA, "ه")
    .replace(ALEF_MAQSURA, "ي")
    .replace(SEPARATORS, " ")
    .trim();
}

/**
 * Brings a button label into one comparable form. The word lists below are
 * stored through this function, so both sides always compare the same way.
 */
export function normalizeLabel(text: string): string {
  return fold(text, "");
}

/** An invisible character may hide inside a word or stand where a space looks to be. */
function readings(text: string): string[] {
  const joined = fold(text, "");
  const split = fold(text, " ");
  return joined === split ? [joined] : [joined, split];
}

/** What may be written onto the front of a word: "and", and for refusals also "to", "by", "as". */
const CONJUNCTION = /(?:^|[^\p{L}\p{N}])[وف]?$/u;
const ATTACHED = /(?:^|[^\p{L}\p{N}])[وف]?[لبك]?$/u;

function isWordChar(ch: string): boolean {
  return /\p{L}|\p{N}/u.test(ch);
}

function containsPhrase(label: string, phrase: string, front: RegExp): boolean {
  if (phrase === "") return false;
  let from = 0;
  for (;;) {
    const at = label.indexOf(phrase, from);
    if (at === -1) return false;
    const end = at + phrase.length;
    const endOk = end >= label.length || !isWordChar(label[end] as string);
    if (endOk && front.test(label.slice(0, at))) return true;
    from = at + 1;
  }
}

function matches(label: string, phrases: string[], front: RegExp): boolean {
  return phrases.some((phrase) => containsPhrase(label, phrase, front));
}

function list(phrases: string[]): string[] {
  return phrases.map((phrase) => normalizeLabel(phrase));
}

const ORDER = list([
  "تأكيد الطلب",
  "أكد الطلب",
  "أكدي الطلب",
  "أكدوا الطلب",
  "اطلب الآن",
  "اطلبي الآن",
  "اطلبوا الآن",
  "إرسال الطلب",
  "أرسل الطلب",
  "أرسلوا الطلب",
  "تنفيذ الطلب",
  "تنفيذ طلبك",
  "تأكيد طلبك",
  "تأكيد طلبي",
  "أكد طلبك",
  "أكد طلبي",
  "أكدي طلبك",
  "إرسال طلبك",
  "أرسل طلبك",
  "تأكيد الطلبية",
  "إرسال الطلبية",
  "أكمل الطلب",
  "أكمل طلبك",
  "إكمال الطلب",
  "إكمال طلبك",
  "إنهاء الطلب",
  "إنهاء طلبك",
  "اعتماد الطلب",
  "اعتماد طلبك",
  "تأكيد الشراء",
  "أكد الشراء",
  "تأكيد عملية الشراء",
  "place order",
  "place your order",
  "place the order",
  "submit order",
  "confirm order",
  "complete order",
  "order now",
  "complete purchase",
  "finalize order",
  "finalise order",
  "finish order",
  "place my order",
  "confirm your order",
  "confirm my order",
  "submit your order",
  "submit my order",
  "complete your order",
  "complete my order",
  "confirm purchase",
]);

const PAY = list([
  "ادفع",
  "ادفعي",
  "ادفعوا",
  "ادفع الآن",
  "ادفعي الآن",
  "ادفعوا الآن",
  "الدفع الآن",
  "تأكيد الدفع",
  "إتمام الدفع",
  "pay",
  "دفع الآن",
  "سدد الآن",
  "سددي الآن",
  "إكمال الدفع",
  "أكمل الدفع",
  "تأكيد عملية الدفع",
  "إتمام عملية الدفع",
  "pay now",
  "confirm payment",
  "complete payment",
  "make payment",
  "submit payment",
]);

const BUY_NOW = list([
  "اشتر الآن",
  "اشتري الآن",
  "اشتروا الآن",
  "شراء الآن",
  "شراء فوري",
  "شراء سريع",
  "buy now",
  "buy it now",
  "buy with",
  "purchase now",
  "quick buy",
]);

const EXPRESS_WALLETS = list([
  "apple pay",
  "google pay",
  "samsung pay",
  "stc pay",
  "paypal",
  "shop pay",
  "آبل باي",
  "أبل باي",
  "جوجل باي",
  "سامسونج باي",
  "شوب باي",
]);

const INSTALMENTS = list(["tabby", "tamara", "تابي", "تمارا"]);

const PROCEED_TO_CHECKOUT = list([
  "إتمام الشراء",
  "إتمام الطلب",
  "متابعة الشراء",
  "الانتقال للدفع",
  "المتابعة للدفع",
  "متابعة الدفع",
  "انتقل للدفع",
  "checkout",
  "check out",
  "proceed to checkout",
]);

const CONTINUE = list(["متابعة", "استمرار", "استمر", "التالي", "continue", "next"]);

const CONTINUE_STEPS = list([
  "للشحن",
  "للدفع",
  "الشحن",
  "الدفع",
  "to shipping",
  "to payment",
  "shipping",
  "payment",
]);

const ADD_TO_CART = list([
  "أضف للسلة",
  "أضف إلى السلة",
  "إضافة للسلة",
  "إضافة إلى السلة",
  "أضف للعربة",
  "إضافة للعربة",
  "add to cart",
  "add to bag",
  "add to basket",
]);

const SORT_CONTROL = list([
  "ترتيب",
  "رتب",
  "السعر",
  "الأقل",
  "الأعلى",
  "الأرخص",
  "الأغلى",
  "sort",
  "order by",
  "price",
  "lowest",
  "highest",
  "low to high",
  "high to low",
  "cheapest",
]);

export type RefusedCategory = "order" | "pay" | "buy-now" | "express-wallet" | "instalment";

const CATEGORY_PHRASES: [RefusedCategory, string[]][] = [
  ["order", ORDER],
  ["pay", PAY],
  ["buy-now", BUY_NOW],
  ["express-wallet", EXPRESS_WALLETS],
  ["instalment", INSTALMENTS],
];

const CONTINUE_LABELS = new Set([
  ...CONTINUE,
  ...CONTINUE.flatMap((phrase) => CONTINUE_STEPS.map((step) => `${phrase} ${step}`)),
]);

export function refusedWording(label: string): RefusedCategory[] {
  const texts = readings(label);
  return CATEGORY_PHRASES.filter(([, phrases]) =>
    texts.some((text) => matches(text, phrases, ATTACHED)),
  ).map(([category]) => category);
}

function allowedWithoutRefusal(label: string, phrases: string[]): boolean {
  if (refusedWording(label).length > 0) return false;
  return matches(normalizeLabel(label), phrases, CONJUNCTION);
}

export function isProceedToCheckout(label: string): boolean {
  return allowedWithoutRefusal(label, PROCEED_TO_CHECKOUT);
}

export function isSortControl(label: string): boolean {
  return allowedWithoutRefusal(label, SORT_CONTROL);
}

export function isAddToCart(label: string): boolean {
  return allowedWithoutRefusal(label, ADD_TO_CART);
}

/** Only a whole label of continue wording counts; arrows and punctuation are ignored. */
export function isContinueSubmit(label: string): boolean {
  if (refusedWording(label).length > 0) return false;
  return readings(label).every((text) => CONTINUE_LABELS.has(text));
}
