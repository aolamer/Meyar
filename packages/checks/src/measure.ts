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
] as const;
export type ElementType = (typeof ELEMENT_TYPES)[number];

/**
 * Element types read from the HTML the address serves, with no browser and no map locator. A map
 * holds only the developer's confirmation that such an element is absent.
 */
export const STATIC_TYPES: ReadonlySet<ElementType> = new Set<ElementType>(["link"]);

export const MEASURES = [
  "value",
  "present",
  "count",
  "order",
  "direction",
  "overflow",
  "clipped",
  "rejected",
] as const;
export type Measure = (typeof MEASURES)[number];

/** The readings each kind of element can give. The first is what the bare element id means in a rule. */
export const READINGS: Readonly<Record<ElementType, readonly Measure[]>> = {
  money: ["value", "order", "present"],
  text: ["present"],
  action: ["present"],
  count: ["count", "present"],
  layout: ["direction", "overflow", "clipped", "present"],
  field: ["rejected", "present"],
  link: ["present"],
};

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
