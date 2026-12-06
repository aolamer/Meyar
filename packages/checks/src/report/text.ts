import { MEASURE_LABEL } from "../measure.js";
import type { Profile } from "../profile.js";
import type { Reason, ResultStatus, RuleResult } from "../run/types.js";

export type Lang = "ar" | "en";
export interface Bilingual {
  readonly ar: string;
  readonly en: string;
}

/**
 * Every sentence a report says about a result, in Arabic and English. The words come from this file,
 * from the rule's own title and from numbers Meyar parsed; nothing a store's page said is ever here.
 */
export const STATUS_LABEL: Record<ResultStatus, Bilingual> = {
  pass: { ar: "ناجح", en: "Passed" },
  fail: { ar: "فاشل", en: "Failed" },
  not_applicable: { ar: "لا ينطبق", en: "Not applicable" },
  could_not_test: { ar: "تعذّر الاختبار", en: "Could not test" },
  map_stale: { ar: "الخريطة قديمة", en: "Map stale" },
};

export const SEVERITY_LABEL: Record<"blocker" | "advice", Bilingual> = {
  blocker: { ar: "مانع", en: "Blocker" },
  advice: { ar: "نصيحة", en: "Advice" },
};

export const REASON_TEXT: Record<Reason, Bilingual> = {
  not_on_platform: {
    ar: "لا ينطبق هذا الفحص على هذه المنصة",
    en: "This check does not apply to this platform",
  },
  out_of_scope: {
    ar: "القاعدة خارج النطاق الذي اختاره المشروع",
    en: "the rule is outside the scope the project chose",
  },
  not_in_profile: {
    ar: "القاعدة لا تنطبق على ملف هذا المشروع",
    en: "the rule does not apply to this project's profile",
  },
  not_mapped: { ar: "العنصر غير موجود في الخريطة", en: "the element is not in the map" },
  page_not_reached: { ar: "لم يتم الوصول إلى الصفحة", en: "the page was never reached" },
  blocked_by_safety: {
    ar: "أوقف حدّ أمان التشغيل قبل الوصول إلى الصفحة",
    en: "a safety limit stopped the run before the page",
  },
  blocked_by_wall: {
    ar: "هناك تسجيل دخول أو رمز لمرة واحدة أو فحص روبوت يمنع المتابعة، ولا يحاول معيار تجاوزه",
    en: "a login, one-time code or bot check stands in the way; Meyar does not try to pass it",
  },
  time_cap: {
    ar: "انتهى الوقت المسموح قبل الوصول إلى الصفحة",
    en: "the time cap ended the run before the page",
  },
  element_not_found: {
    ar: "العنصر المحدد في الخريطة غير موجود في الصفحة",
    en: "the mapped element is not on the page",
  },
  element_ambiguous: {
    ar: "العنصر المحدد في الخريطة يطابق أكثر من مكان",
    en: "the mapped element matches more than one place",
  },
  guard_failed: {
    ar: "العنصر المحدد في الخريطة لا يشبه ما تتوقعه الحزمة",
    en: "the mapped element does not look like what the pack expects",
  },
  unreadable_value: {
    ar: "العنصر المحدد في الخريطة لا يحتوي على قيمة يمكن قراءتها",
    en: "the mapped element holds no readable value",
  },
  confirmed_absent: {
    ar: "أكّد المطوّر أن العنصر غير موجود",
    en: "the developer confirmed the element is absent",
  },
  zero_value: {
    ar: "قيمة العنصر صفر، ولا تستطيع هذه القاعدة الحكم عليها",
    en: "the element reads zero, which this rule cannot judge",
  },
  not_supplied: {
    ar: "لم يقدّم المشروع القيمة التي تحتاجها هذه الخطوة في meyar.config.yaml",
    en: "the project did not supply, in meyar.config.yaml, the value this step needs",
  },
  not_found_unconfirmed: {
    ar: "لم يُعثر عليه في الصفحة التي يقدّمها العنوان؛ إن لم يكن موجودًا فعلًا فأكّد غيابه في meyar.map.json",
    en: "not found on the page the address serves; if it is really not there, confirm its absence in meyar.map.json",
  },
  empty_shell: {
    ar: "الصفحة التي يقدّمها العنوان هيكل فارغ تملؤه السكربتات، فلا يستطيع الفحص الساكن قراءتها",
    en: "the page the address serves is an empty shell that scripts fill in, so the static layer cannot read it",
  },
  evaluation_error: {
    ar: "تعذّر حساب القيمة المتوقعة",
    en: "the expected value could not be computed",
  },
  step_failed: { ar: "فشلت خطوة في السيناريو", en: "a scenario step failed" },
  not_settled: {
    ar: "لم تستقر الشاشة في الوقت المحدد، فلم تُقَس القيمة",
    en: "The screen did not settle in time, so the value was not measured",
  },
  partial_list: {
    ar: "القائمة أطول من الشاشة، فلم تُقرأ كل بنودها",
    en: "The list is longer than the screen, so not every line was read",
  },
};

/** The rule groups the first packs use; any other group shows under its own id. */
export const GROUP_TITLE: Readonly<Record<string, Bilingual>> = {
  checkout: { ar: "إتمام الشراء", en: "Checkout" },
  payments: { ar: "طرق الدفع", en: "Payments" },
  trust: { ar: "الثقة والسياسات", en: "Trust and policies" },
  search: { ar: "البحث", en: "Search" },
  catalogue: { ar: "الكتالوج", en: "Catalogue" },
  arabic: { ar: "العربية والاتجاه", en: "Arabic and layout" },
};

export function groupTitle(group: string): Bilingual {
  return GROUP_TITLE[group] ?? { ar: group, en: group };
}

const ARABIC_CURRENCY: Readonly<Record<string, string>> = { SAR: "ر.س", AED: "د.إ" };

export function profileText(profile: Profile): string {
  return [
    profile.mode,
    profile.countries.join(", "),
    profile.stage,
    profile.customerType,
    profile.languages.join(" "),
    ...profile.flags,
  ]
    .filter((part) => part !== null && part !== "")
    .join(" · ");
}

export function amountText(value: number | null, currency: string, lang: Lang): string {
  if (value === null) return lang === "ar" ? "لا شيء" : "nothing";
  const unit = lang === "ar" ? (ARABIC_CURRENCY[currency] ?? currency) : currency;
  return `${value.toFixed(2)} ${unit}`;
}

/** A number that is not money: whole numbers as they are, others to two decimals. */
export function numberText(value: number | null, lang: Lang): string {
  if (value === null) return lang === "ar" ? "لا شيء" : "nothing";
  return Number.isInteger(value) ? String(value) : value.toFixed(2);
}

/** How a reading is written: an amount of money for a value, a plain number for any other kind. */
export function readingValueText(
  as: NonNullable<RuleResult["measured"]>["as"],
  value: number | null,
  currency: string,
  lang: Lang,
): string {
  return as === "value" ? amountText(value, currency, lang) : numberText(value, lang);
}

function comparisonText(
  expected: NonNullable<RuleResult["expected"]>,
  as: NonNullable<RuleResult["measured"]>["as"],
  currency: string,
  lang: Lang,
): string {
  const value = readingValueText(as, expected.value, currency, lang);
  const tolerance =
    expected.tolerance > 0
      ? lang === "ar"
        ? ` (بفارق لا يزيد عن ${expected.tolerance.toFixed(2)})`
        : ` (within ${expected.tolerance.toFixed(2)})`
      : "";
  if (lang === "ar") {
    switch (expected.comparison) {
      case "equals":
        return `المتوقع ${value}${tolerance}`;
      case "not_equals":
        return `المتوقع أي قيمة غير ${value}${tolerance}`;
      case "at_least":
        return `المتوقع ${value} على الأقل`;
      case "at_most":
        return `المتوقع ${value} على الأكثر`;
    }
  }
  switch (expected.comparison) {
    case "equals":
      return `expected ${value}${tolerance}`;
    case "not_equals":
      return `expected anything but ${value}${tolerance}`;
    case "at_least":
      return `expected at least ${value}`;
    case "at_most":
      return `expected at most ${value}`;
  }
}

/** What was found, what was expected and why a result could not be decided, one line each. */
export function describeResult(result: RuleResult, currency: string, lang: Lang): string[] {
  const lines: string[] = [];
  if (result.measured !== null && result.expected !== null) {
    if (result.measured.as === "present") {
      const shown = (value: number | null): string =>
        lang === "ar"
          ? value === 1
            ? "موجود في الصفحة"
            : "غير موجود في الصفحة"
          : value === 1
            ? "on the page"
            : "not on the page";
      lines.push(
        lang === "ar"
          ? `${result.measured.element} ${shown(result.measured.value)}، والمتوقع: ${shown(result.expected.value)}`
          : `${result.measured.element} is ${shown(result.measured.value)}, expected ${shown(result.expected.value)}`,
      );
    } else {
      const { as } = result.measured;
      const label = as === "value" ? MEASURE_LABEL.value[lang] : `${MEASURE_LABEL[as][lang]}:`;
      lines.push(
        `${label} ${readingValueText(as, result.measured.value, currency, lang)}${lang === "ar" ? "،" : ","} ${comparisonText(result.expected, as, currency, lang)}`,
      );
    }
  }
  if (result.reason !== null) {
    const element = result.elements.length > 0 ? ` (${result.elements.join(", ")})` : "";
    lines.push(`${REASON_TEXT[result.reason][lang]}${element}`);
  }
  return lines;
}

export const NOT_LEGAL_ADVICE: Bilingual = {
  ar: "هذا التقرير ليس استشارة قانونية. القواعد المبنية على التزام قانوني تذكر مصدرها في الحزمة.",
  en: "Not legal advice. Rules that rest on a legal duty cite their source in the pack.",
};
