/**
 * The fixed set of things a rule can read from an element. A pack composes rules from these with
 * the expression language; a new kind of reading is engine code, a new rule is a YAML file.
 */
export const ELEMENT_TYPES = [
  "money",
  "text",
  "action",
  "count",
  "layout",
  "field",
  "link",
  "signal",
] as const;
export type ElementType = (typeof ELEMENT_TYPES)[number];

/**
 * Element types read from the HTML the address serves, with no browser and no map locator. A map
 * holds only the developer's confirmation that such an element is absent.
 */
export const STATIC_TYPES: ReadonlySet<ElementType> = new Set<ElementType>(["link"]);

/**
 * Element types that no map or explore hint places on a page: a link is read from the served HTML,
 * and a signal is a count over the whole run (spec 008).
 */
export const PAGELESS_TYPES: ReadonlySet<ElementType> = new Set<ElementType>(["link", "signal"]);

/** The readings a rule may ask for. */
export const RULE_MEASURES = [
  "value",
  "present",
  "count",
  "order",
  "direction",
  "overflow",
  "clipped",
  "rejected",
  "made",
  "status",
  "answer_ms",
  "shape_errors",
  "failed_calls",
  "console_errors",
] as const;

/**
 * Readings the tracking checks report and no rule may ask for (contracts/report.md): how often a
 * planned event was sent, how many of its parameters matched, and how often it came before consent.
 */
export const TRACKING_MEASURES = ["times", "matches", "before_consent"] as const;

export const MEASURES = [...RULE_MEASURES, ...TRACKING_MEASURES] as const;
export type Measure = (typeof MEASURES)[number];

/** The kinds of signal a `signal` element reads: failed requests to the store, and console errors. */
export const SIGNAL_KINDS = ["failed_calls", "console_errors"] as const;

/** The readings each kind of element can give. The first is what the bare element id means in a rule. */
export const READINGS: Readonly<Record<ElementType, readonly Measure[]>> = {
  money: ["value", "order", "present"],
  text: ["present"],
  action: ["present"],
  count: ["count", "present"],
  layout: ["direction", "overflow", "clipped", "present"],
  field: ["rejected", "present"],
  link: ["present"],
  signal: ["failed_calls", "console_errors", "present"],
};

/**
 * The readings of a `call.*` id. A call is not an element type: it is named in the project's map and
 * needs no elements.yaml entry (contracts/map-calls.md, "How a rule names a call").
 */
export const CALL_READINGS: readonly Measure[] = ["made", "status", "answer_ms", "shape_errors"];

/** Element types whose reading is one number a rule may use in an expression. */
export const HAS_VALUE: ReadonlySet<ElementType> = new Set<ElementType>([
  "money",
  "count",
  "field",
]);

/** Element types for which zero is an honest reading, so a rule may say what zero means. */
export const HAS_ZERO: ReadonlySet<ElementType> = new Set<ElementType>(["money", "count"]);

/** What each reading is, in words a report can say. */
export const MEASURE_LABEL: Readonly<
  Record<Measure, { readonly ar: string; readonly en: string }>
> = {
  value: { ar: "القيمة المقروءة", en: "measured" },
  present: { ar: "الحضور في الصفحة", en: "presence" },
  count: { ar: "العدد الموجود", en: "number found" },
  order: {
    ar: "ترتيب الأسعار (1 تصاعدي، -1 تنازلي، 0 غير مرتب)",
    en: "price order (1 rising, -1 falling, 0 not sorted)",
  },
  direction: {
    ar: "اتجاه النص (1 من اليمين إلى اليسار، 0 من اليسار إلى اليمين)",
    en: "text direction (1 right to left, 0 left to right)",
  },
  overflow: { ar: "الفائض الأفقي بالبكسل", en: "horizontal overflow in pixels" },
  clipped: { ar: "عدد النصوص المقطوعة", en: "blocks of clipped text" },
  rejected: { ar: "عدد القيم التي رفضها الحقل", en: "values the field rejected" },
  made: { ar: "أُرسل الطلب (1 نعم، 0 لا)", en: "call made (1 yes, 0 no)" },
  status: { ar: "حالة استجابة الطلب", en: "status of the call's answer" },
  answer_ms: { ar: "زمن استجابة الطلب بالمللي ثانية", en: "time to answer, in milliseconds" },
  shape_errors: {
    ar: "عدد الحقول الناقصة أو ذات النوع الخاطئ في الاستجابة",
    en: "fields missing or of the wrong type in the answer",
  },
  failed_calls: { ar: "عدد الطلبات الفاشلة", en: "failed calls" },
  console_errors: { ar: "عدد أخطاء وحدة التحكم", en: "console errors" },
  times: { ar: "عدد مرات الإرسال", en: "times sent" },
  matches: {
    ar: "عدد القيم المطابقة للخطة (1 نعم، 0 لا)",
    en: "values matching the plan (1 yes, 0 no)",
  },
  before_consent: { ar: "عدد مرات الإرسال قبل الموافقة", en: "times sent before consent" },
};

/** `rising` is 1, `falling` is -1, anything else 0. Fewer than two values cannot be ordered. */
export function orderOf(values: readonly number[]): number | null {
  if (values.length < 2) return null;
  let rising = true;
  let falling = true;
  for (let index = 1; index < values.length; index += 1) {
    const previous = values[index - 1] as number;
    const current = values[index] as number;
    if (current < previous) rising = false;
    if (current > previous) falling = false;
  }
  return rising ? 1 : falling ? -1 : 0;
}
