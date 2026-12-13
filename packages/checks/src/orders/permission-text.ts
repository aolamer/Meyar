import type { Bilingual } from "../report/text.js";

/*
 * The words of the permission for automatic orders (FR-080) and of the question asked before each run. The Arabic is a
 * draft that a native reader reviews before the feature is announced; change a word here, not in the writers.
 * Names of variables and hosts are shown as they are; no value of a variable is ever written here.
 */

export interface PermissionFacts {
  readonly host: string;
  readonly automatic: readonly string[];
  readonly handover: readonly string[];
  readonly products: readonly string[];
  readonly perOrder: number;
  readonly perDay: number;
  readonly ordersPerDay: number;
  readonly accountUser: string;
  readonly accountPassword: string;
  readonly days: number;
}

export interface RunFacts {
  readonly host: string;
  readonly orders: number;
  readonly most: number;
}

/** What Meyar cannot hold back on a live store (the last paragraph of contracts/orders.md). */
export const CANNOT_HOLD_BACK: Bilingual = {
  ar: "لا يستطيع معيار منع: الفاتورة التي يصدرها المتجر، والمخزون، ونقاط الولاء، والرسائل إلى العميل، والأحداث التي يرسلها خادم المتجر إلى منصات التحليل أو الإعلان.",
  en: "Meyar cannot hold back: the invoice the store issues, stock, loyalty points, messages to the customer, and the events the store's server sends to an analytics or advertising platform.",
};

/** What must also be set in the store, one line each (the third column of the limits table). */
const STORE_SETTINGS: readonly Bilingual[] = [
  {
    ar: "حساب الاختبار لا يستطيع استعمال طريقة دفع أخرى.",
    en: "The test account can use no other method.",
  },
  {
    ar: "الحساب لا يحمل إلا رصيدًا صغيرًا.",
    en: "The account holds no more than a small balance.",
  },
  {
    ar: "طلبات الحساب تُوسم بأنها اختبار ولا تُشحن.",
    en: "Its orders are marked as tests and not shipped.",
  },
  {
    ar: "المنتج مخفي وغير قابل للشحن.",
    en: "The product is hidden and not shippable.",
  },
  {
    ar: "ينتهي الرصيد عند الحد.",
    en: "The balance runs out.",
  },
];

function names(values: readonly string[]): string {
  return values.length === 0 ? "-" : values.join(", ");
}

/** The limits and the rules, shown before the host is typed. Account names are names; no value is read here. */
export function permissionStatement(facts: PermissionFacts): Bilingual {
  const settings = STORE_SETTINGS.map((line) => `  - ${line.en}`).join("\n");
  const settingsAr = STORE_SETTINGS.map((line) => `  - ${line.ar}`).join("\n");
  return {
    ar: [
      `المتجر: ${facts.host}.`,
      "هذه طلبات حقيقية في المتجر الحي، وتكلّف مالًا حقيقيًا. يضعها معيار وحده.",
      `طلبات تلقائية: ${names(facts.automatic)}. بالتسليم (تُكمِلها أنت): ${names(facts.handover)}.`,
      `المنتجات، واحد من كل منتج في الطلب: ${names(facts.products)}.`,
      `الحدود: ${facts.perOrder} ريالًا لكل طلب، و${facts.perDay} ريالًا لكل يوم، و${facts.ordersPerDay} طلبات لكل يوم. الريال شامل الضريبة والشحن.`,
      `أسماء المتغيرات في البيئة: ${facts.accountUser} للمستخدم، و${facts.accountPassword} لكلمة المرور. لا تُقرأ قيمها ولا تُعرض هنا.`,
      `يسري هذا الإذن ${facts.days} يومًا على هذا الجهاز وحده، وينتهي إذا تغيّر أي حد.`,
      CANNOT_HOLD_BACK.ar,
      `يجب أيضًا ضبط ما يلي في المتجر:\n${settingsAr}`,
    ].join("\n"),
    en: [
      `Store: ${facts.host}.`,
      "These are REAL orders on the live store, and they cost real money. Meyar places them by itself.",
      `Automatic: ${names(facts.automatic)}. By handover (you complete them): ${names(facts.handover)}.`,
      `Products, one of each per order: ${names(facts.products)}.`,
      `Limits: ${facts.perOrder} riyals an order, ${facts.perDay} riyals a day, ${facts.ordersPerDay} orders a day. Riyals include VAT and shipping.`,
      `Account names from the environment: ${facts.accountUser} for the user, ${facts.accountPassword} for the password. Only the names are shown; their values are never read or shown here.`,
      `This permission holds for ${facts.days} days, on this machine only, and ends when any limit changes.`,
      CANNOT_HOLD_BACK.en,
      `Also set in the store:\n${settings}`,
    ].join("\n"),
  };
}

export function permissionPrompt(host: string): Bilingual {
  return {
    ar: `اكتب نطاق المتجر للإذن (${host}): `,
    en: `Type the store's host to give the permission (${host}): `,
  };
}

export function permissionWritten(validUntil: string): Bilingual {
  return {
    ar: `تم إعطاء الإذن. يسري حتى ${validUntil}، على هذا الجهاز وحده.`,
    en: `Permission given. It holds until ${validUntil}, on this machine only.`,
  };
}

/** Said before each live run that could place an order: the number, the most it can cost, and the store. */
export function runStatement(facts: RunFacts): Bilingual {
  return {
    ar: `المتجر الحي ${facts.host}: ${facts.orders} طلبات تلقائيًا على الأكثر، بما يكلّف ${facts.most} ريالًا على الأكثر، شامل الضريبة والشحن. ${CANNOT_HOLD_BACK.ar}`,
    en: `Live store ${facts.host}: at most ${facts.orders} automatic orders, costing at most ${facts.most} riyals in all, VAT and shipping included. ${CANNOT_HOLD_BACK.en}`,
  };
}

export function runPrompt(orders: number): Bilingual {
  return {
    ar: `اكتب عدد الطلبات لتشغيلها (${orders}): `,
    en: `Type the number of orders to run (${orders}): `,
  };
}

/** The sentence a refusal of a check shows. Each says what to do next; none repeats a value. */
export function permissionText(
  reason: "unreadable" | "none" | "no_key" | "bad_mac" | "limits_changed" | "lapsed",
): Bilingual {
  const again = {
    ar: "أعطِه من جديد في طرفيتك: meyar orders allow",
    en: "Give it again in your terminal: meyar orders allow",
  };
  switch (reason) {
    case "unreadable":
      return {
        ar: "ملف الإذن لا يمكن قراءته، أو إصداره مختلف، أو فيه ما لا يعرفه معيار. لن يُكتب فوقه؛ افحصه في مجلد إعدادات معيار، واحذفه إن كنت متأكدًا، ثم أعطِ الإذن من جديد.",
        en: "The permission file cannot be read, has another version, or holds something Meyar does not know. Meyar will not write over it: look at it in the Meyar configuration folder, remove it if you are sure, then give the permission again.",
      };
    case "none":
      return {
        ar: `لا يوجد إذن للطلبات التلقائية على هذا المتجر في هذا الجهاز. ${again.ar}`,
        en: `No permission for automatic orders on this store, on this machine. ${again.en}`,
      };
    case "no_key":
      return {
        ar: `مفتاح توقيع الإذن مفقود، فلا يمكن الوثوق به. ${again.ar}`,
        en: `The key that signs the permission is missing, so it cannot be trusted. ${again.en}`,
      };
    case "bad_mac":
      return {
        ar: `توقيع الإذن لا يتطابق: عُدّل الملف، أو أُعطي على جهاز آخر. ${again.ar}`,
        en: `The permission does not verify: it was edited, or given on another machine. ${again.en}`,
      };
    case "limits_changed":
      return {
        ar: `تغيّر حد من حدود المتجر الحي بعد إعطاء الإذن، فلم يعد يسري. ${again.ar}`,
        en: `A limit of the live store changed after the permission was given, so it no longer holds. ${again.en}`,
      };
    case "lapsed":
      return {
        ar: `انتهت مدة الإذن، وهي 30 يومًا. ${again.ar}`,
        en: `The permission has lapsed; it holds for 30 days. ${again.en}`,
      };
  }
}
