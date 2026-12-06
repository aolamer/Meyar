/**
 * The field words the web classifier uses (`classifyField` in `browser/elements.ts`), copied here because the web's
 * lists live inside a function that is serialised into the page and cannot be imported. The drift test in
 * `tests/android-facts.test.ts` fails when a word is added to or removed from the web and not copied here.
 *
 * The lists are stored folded with `foldText`, as the web stores them. `matchesAny` folds the text it is given with
 * the same rules the web's `fold` uses (punctuation becomes a space) and then looks for whole words or phrases.
 */

import { foldText } from "../text/fold.js";

const MARKS = /[\p{Mn}\p{Me}]/gu;
const INVISIBLE = /\p{Cf}/gu;
const TATWEEL = /ـ/g;
const ALEF_WASLA = /ٱ/g;
const TAA_MARBUTA = /ة/g;
const ALEF_MAQSURA = /ى/g;
const SEPARATORS = /[\p{P}\p{S}\s]+/gu;
/** What may stand in front of a phrase: a boundary, optionally with the conjunction waw or fa. */
const CONJUNCTION = /(?:^|[^\p{L}\p{N}])[وف]?$/u;

/** The web's `fold`, copied: the alphabet the classifier compares in. */
function webFold(text: string): string {
  return text
    .normalize("NFKD")
    .replace(MARKS, "")
    .replace(INVISIBLE, "")
    .replace(TATWEEL, "")
    .normalize("NFC")
    .toLowerCase()
    .replace(ALEF_WASLA, "ا")
    .replace(TAA_MARBUTA, "ه")
    .replace(ALEF_MAQSURA, "ي")
    .replace(SEPARATORS, " ")
    .trim();
}

function isWordChar(ch: string): boolean {
  return /\p{L}|\p{N}/u.test(ch);
}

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

/** True when the text holds any of the phrases as whole words. The phrases are the folded lists below. */
export function matchesAny(text: string, phrases: readonly string[]): boolean {
  const label = webFold(text);
  return phrases.some((phrase) => containsPhrase(label, webFold(phrase)));
}

const list = (words: readonly string[]): readonly string[] => words.map((word) => foldText(word));

export const CARD_PHRASES = list([
  "card number",
  "card no",
  "credit card",
  "debit card",
  "card verification",
  "security code",
  "cardholder",
  "name on card",
  "valid thru",
  "expiry date",
  "expiration date",
  "رقم البطاقة",
  "رقم بطاقة",
  "رقم الكارت",
  "رقم الكرت",
  "بطاقة ائتمان",
  "بطاقة بنكية",
  "معلومات البطاقة",
  "رمز الأمان",
  "تاريخ انتهاء",
  "تاريخ الانتهاء",
]);

/** The web's list of field names, as written. A resource-id tag is compared with separators removed on both sides. */
export const CARD_NAMES: readonly string[] = [
  "cardnumber",
  "ccnumber",
  "ccnum",
  "card-number",
  "card_number",
  "cvc",
  "cvv",
  "csc",
  "cc-csc",
  "ccname",
  "cardholder",
  "card-holder",
  "cardholdername",
];

export const SEARCH_NAMES: readonly string[] = ["q", "query", "search", "بحث", "البحث"];

export const SEARCH_PHRASES = list(["بحث", "البحث"]);

export const EMAIL_PHRASES = list([
  "email",
  "e mail",
  "بريد",
  "ايميل",
  "البريد",
  "البريد الالكتروني",
]);

export const PHONE_PHRASES = list([
  "phone",
  "mobile",
  "tel",
  "جوال",
  "الجوال",
  "هاتف",
  "الهاتف",
  "محمول",
  "المحمول",
  "رقم الهاتف",
]);

export const ADDRESS_PHRASES = list([
  "address",
  "street",
  "city",
  "district",
  "postal",
  "postcode",
  "postal code",
  "zip",
  "zip code",
  "neighbourhood",
  "neighborhood",
  "country",
  "عنوان",
  "العنوان",
  "الشارع",
  "شارع",
  "المدينة",
  "الحي",
  "الرمز البريدي",
  "الدولة",
  "البلد",
]);

export const NAME_PHRASES = list([
  "name",
  "full name",
  "first name",
  "last name",
  "family name",
  "given name",
  "الاسم",
  "اسم",
]);
