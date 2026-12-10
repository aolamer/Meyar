/**
 * The payment and checkout words the web detector uses (`safety/payment-detect.ts`), copied here because that file's
 * lists are module constants that are not exported. Every list is folded with `normalizeLabel`, as the web folds them.
 * The drift test in `tests/android-payment.test.ts` reads `payment-detect.ts` and fails when a word is added there and
 * not copied here.
 */

import { normalizeLabel } from "../safety/wordlists.js";

function phrases(words: readonly string[]): string[] {
  return words.map((word) => normalizeLabel(word));
}

export const CARD_FIELD_PHRASES: readonly string[] = phrases([
  "card number",
  "card no",
  "credit card number",
  "credit card",
  "debit card",
  "card verification",
  "security code",
  "cvc",
  "cvv",
  "csc",
  "رقم البطاقة",
  "رقم بطاقة",
  "رقم الكارت",
  "رقم الكرت",
  "بطاقة ائتمان",
  "بطاقة بنكية",
  "رمز الأمان",
]);

export interface ChoiceWords {
  readonly id: string;
  readonly phrases: readonly string[];
}

export const CHOICE_PHRASES: readonly ChoiceWords[] = [
  { id: "mada", phrases: phrases(["mada", "مدى"]) },
  { id: "card", phrases: phrases(["card", "بطاقة", "البطاقة"]) },
  { id: "apple-pay", phrases: phrases(["apple pay", "ابل باي"]) },
  { id: "tabby", phrases: phrases(["tabby", "تابي"]) },
  { id: "tamara", phrases: phrases(["tamara", "تمارا"]) },
  {
    id: "cod",
    phrases: phrases([
      "cash on delivery",
      "cod",
      "عند الاستلام",
      "دفع عند الاستلام",
      "الدفع عند الاستلام",
      "الدفع كاش",
    ]),
  },
];

/** A card that is a present or a greeting is not a way to pay. */
export const NOT_A_PAYMENT_CARD: readonly string[] = phrases([
  "gift",
  "greeting",
  "هدية",
  "الهدية",
  "إهداء",
  "الإهداء",
  "تهنئة",
  "التهنئة",
  "معايدة",
  "المعايدة",
]);

export const ADDRESS_PHRASES: readonly string[] = phrases([
  "address",
  "street",
  "city",
  "district",
  "neighbourhood",
  "neighborhood",
  "postal code",
  "postcode",
  "zip code",
  "zip",
  "العنوان",
  "عنوان",
  "الشارع",
  "شارع",
  "المدينة",
  "الحي",
  "الرمز البريدي",
]);

/** Headings that name the checkout wherever they appear in a heading. */
export const HEADING_PHRASES: readonly string[] = phrases([
  "checkout",
  "إتمام الشراء",
  "إتمام الطلب",
  "إتمام الدفع",
]);

/** Words that mean the checkout only when they are the whole heading. */
export const WHOLE_HEADINGS: readonly string[] = phrases([
  "payment",
  "الدفع",
  "طريقة الدفع",
  "اختر طريقة الدفع",
  "معلومات الدفع",
  "تفاصيل الدفع",
]);
