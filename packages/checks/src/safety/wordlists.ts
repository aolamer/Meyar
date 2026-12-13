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

/** True when one of the words or phrases stands whole in the text, folded the same way as the lists. */
export function carriesPhrase(text: string, phrases: readonly string[]): boolean {
  const folded = phrases.map((phrase) => normalizeLabel(phrase));
  return readings(text).some((line) => matches(line, folded, ATTACHED));
}

export interface ActionLinkInput {
  readonly pathSegments: readonly string[];
  readonly paramNames: readonly string[];
  readonly name: string;
}

/** Engine action-link words in Arabic and English, folded with normalizeLabel. */
export const ACTION_LINK_WORDS: readonly string[] = Object.freeze(
  Array.from(
    new Set(
      list([
        "add to cart",
        "add-to-cart",
        "add_to_cart",
        "addtocart",
        "cart/add",
        "buy",
        "order",
        "checkout",
        "pay",
        "payment",
        "remove",
        "delete",
        "logout",
        "log out",
        "log-out",
        "signout",
        "sign out",
        "sign-out",
        "subscribe",
        "unsubscribe",
        "wishlist",
        "compare",
        "account",
        "login",
        "log in",
        "sign in",
        "signin",
        "sign-in",
        "register",
        "orders",
        "basket",
        "cart",
        "تسجيل الخروج",
        "خروج",
        "حذف",
        "إزالة",
        "اشتراك",
        "الاشتراك",
        "المفضلة",
        "السلة",
        "الدفع",
        "إتمام الشراء",
        "تسجيل الدخول",
        "حسابي",
        "طلباتي",
      ]),
    ),
  ),
);

const ACTION_TOKEN_PHRASES = ACTION_LINK_WORDS.map((word) => word.split(" "));

function tokenizeUrlPart(part: string): string[] {
  const folded = normalizeLabel(part);
  return folded === "" ? [] : folded.split(" ");
}

function matchesTokenSequence(tokens: readonly string[], phrase: readonly string[]): boolean {
  const len = phrase.length;
  if (len === 0 || len > tokens.length) return false;
  for (let i = 0; i <= tokens.length - len; i++) {
    let allMatch = true;
    for (let j = 0; j < len; j++) {
      if (tokens[i + j] !== phrase[j]) {
        allMatch = false;
        break;
      }
    }
    if (allMatch) return true;
  }
  return false;
}

/** True when a link's path, parameters or name match an action word or refusal wording. */
export function isActionLink(input: ActionLinkInput, packWords: readonly string[] = []): boolean {
  if (refusedWording(input.name).length > 0 || isAddToCart(input.name)) return true;

  const extra = packWords.map((word) => normalizeLabel(word)).filter((word) => word !== "");
  const phrases = extra.length === 0 ? [...ACTION_LINK_WORDS] : [...ACTION_LINK_WORDS, ...extra];
  const tokenPhrases =
    extra.length === 0
      ? ACTION_TOKEN_PHRASES
      : [...ACTION_TOKEN_PHRASES, ...extra.map((phrase) => phrase.split(" "))];

  const pathTokens = input.pathSegments.flatMap(tokenizeUrlPart);
  if (tokenPhrases.some((phrase) => matchesTokenSequence(pathTokens, phrase))) {
    return true;
  }

  for (const param of input.paramNames) {
    const paramTokens = tokenizeUrlPart(param);
    if (tokenPhrases.some((phrase) => matchesTokenSequence(paramTokens, phrase))) {
      return true;
    }
  }

  return readings(input.name).some((text) => matches(text, phrases, ATTACHED));
}
