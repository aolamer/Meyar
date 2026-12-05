import type { BilingualText, CheckResult } from "../report/model.js";
import { ruleParams } from "../rules/schema.js";
import { formatAmount, normalizeText, parseAmount, percentHundredths } from "./amounts.js";
import type { CheckContext, CheckModule, ObservedElement } from "./types.js";
import { buildCheckResult } from "./types.js";

const AMOUNT_ROLES = [
  "line_item",
  "product_price",
  "shipping",
  "fee",
  "discount",
  "vat",
  "total",
] as const;
type AmountRole = (typeof AMOUNT_ROLES)[number];
type ItemRole = "line_item" | "product_price";
type LabelledRole = "shipping" | "fee" | "discount" | "vat" | "total";

function isAmountRole(role: string): role is AmountRole {
  return (AMOUNT_ROLES as readonly string[]).includes(role);
}

function isItemRole(role: AmountRole): role is ItemRole {
  return role === "line_item" || role === "product_price";
}

function isLabelledRole(role: AmountRole): role is LabelledRole {
  return !isItemRole(role);
}

const ROLE_WORDING: Record<AmountRole, BilingualText> = {
  line_item: { ar: "المنتج", en: "Item" },
  product_price: { ar: "سعر المنتج", en: "Product price" },
  shipping: { ar: "الشحن", en: "Shipping" },
  fee: { ar: "الرسوم", en: "Fee" },
  discount: { ar: "الخصم", en: "Discount" },
  vat: { ar: "ضريبة القيمة المضافة", en: "VAT" },
  total: { ar: "الإجمالي", en: "Total" },
};

interface LabelRule {
  words: RegExp;
  conflicts?: RegExp;
}

/** Labels are matched on folded text: lower case, no diacritics, one alef, taa marbuta as haa. */
const LABEL_RULES: Record<LabelledRole, LabelRule> = {
  vat: {
    words: /\bvat\b|value[ -]added|\btax\b|ضريبه|القيمه المضافه/u,
    // "total including VAT" and "before tax" name another amount; "VAT included" names the VAT.
    conflicts:
      /(?:شامل|متضمن|يشمل|تشمل|بعد|قبل|مع)ه?\s+(?:\S+\s+)?(?:ال)?ضريبه|(?:\bincl\w*\.?|\bexcl\w*\.?|\bwith|\bafter|\bbefore)\s+(?:of\s+)?(?:the\s+)?(?:vat|tax)\b|sub-?total|فرعي/u,
  },
  total: {
    words: /\btotal\b|اجمالي|مجموع|المبلغ المستحق|amount due/u,
    conflicts:
      /sub-?total|فرعي|(?:اجمالي|مجموع)\s+(?:ال)?(?:ضريبه|خصم|توفير|شحن)|\btotal\s+(?:vat|tax|discount|savings)\b|قبل\s+(?:ال)?ضريبه|\bbefore\s+(?:vat|tax)\b|\bexcl\w*/u,
  },
  shipping: { words: /\bshipping\b|\bdelivery\b|الشحن|التوصيل/u },
  fee: { words: /\bfees?\b|\bhandling\b|service charge|رسوم/u },
  discount: { words: /\bdiscounts?\b|\bcoupon\b|\bsavings?\b|خصم|تخفيض|كوبون/u },
};

function fold(text: string): string {
  return text
    .normalize("NFKC")
    .replace(/[\u064B-\u065F\u0640]/gu, "")
    .replace(/[آأإٱ]/gu, "ا")
    .replace(/ة/gu, "ه")
    .replace(/ى/gu, "ي")
    .toLowerCase();
}

function labelAgrees(role: LabelledRole, text: string): boolean {
  const folded = fold(text);
  const rule = LABEL_RULES[role];
  if (!rule.words.test(folded)) return false;
  return !rule.conflicts?.test(folded);
}

const VAT_NUMBER = /(?<!\d)3\d{13}3(?!\d)/u;

/** A Saudi VAT number: fifteen digits, starting and ending with 3. Spaces and hyphens between digits are ignored. */
function showsVatNumber(text: string): boolean {
  const digits = normalizeText(text).replace(/(?<=\d)[ \u00A0\u202F-](?=\d)/gu, "");
  return VAT_NUMBER.test(digits);
}

interface Reading {
  role: AmountRole;
  element: ObservedElement;
  halalas: number;
}

const SCREENSHOT: BilingualText = { ar: "لقطة الشاشة", en: "Screenshot" };
const PAGE_CHECKED: BilingualText = {
  ar: "الصفحة التي فحصها الفاحص",
  en: "The page the scanner checked",
};
const VAT_NUMBER_SHOWN: BilingualText = {
  ar: "رقم ضريبة القيمة المضافة معروض في الصفحة",
  en: "VAT number shown on the page",
};
const NO_VAT_LINE: BilingualText = {
  ar: "لم يُعثر على سطر للضريبة ولا على رقم ضريبة للمتجر، فلا يمكن الحكم.",
  en: "No VAT line and no VAT number were found, so the VAT cannot be judged.",
};
const VAT_NUMBER_NO_LINE: BilingualText = {
  ar: "يعرض المتجر رقم ضريبة القيمة المضافة، لكن صفحة الدفع لا تعرض سطر الضريبة.",
  en: "The store shows a VAT number, but the checkout shows no VAT line.",
};
const REGISTERED_NO_LINE: BilingualText = {
  ar: "المتجر مسجل لضريبة القيمة المضافة، لكن صفحة الدفع لا تعرض سطر الضريبة.",
  en: "The store is declared VAT-registered, but the checkout shows no VAT line.",
};
const UNREADABLE: BilingualText = {
  ar: "تعذّر قراءة مبلغ أو عنوان سطر في الصفحة.",
  en: "An amount or line label on the page could not be read.",
};
const LABELS_DISAGREE: BilingualText = {
  ar: "عناوين الأسطر لا تطابق ما أشار إليه الفاحص.",
  en: "The line labels do not match what the scanner pointed at.",
};
const TOTAL_COUNT: BilingualText = {
  ar: "يجب أن يظهر سطر إجمالي واحد بالضبط.",
  en: "There must be exactly one total line.",
};
const NO_PRICES: BilingualText = {
  ar: "لم يُعثر على أسعار منتجات لمقارنة الضريبة بها.",
  en: "No product prices were found to check the VAT against.",
};
const RATE_UNCLEAR: BilingualText = {
  ar: "نسبة الضريبة صفر، أو تختلف بين الأسطر، أو لا تطابق النسبة المطلوبة، فلا يمكن الحكم.",
  en: "The VAT rate is zero, differs between lines, or differs from the rate required, so it cannot be judged.",
};
const TOTALS_DO_NOT_ADD: BilingualText = {
  ar: "الإجمالي لا يساوي الأسعار والشحن والرسوم بعد الخصم، فلا يُحكم على الضريبة هنا.",
  en: "The total does not equal the prices, shipping and fees less discounts, so the VAT is not judged here.",
};

function untestable(context: CheckContext, summary: BilingualText): CheckResult {
  return buildCheckResult(context.rule, {
    status: "could_not_test",
    reason: "not_observable",
    summary,
  });
}

function uniqueByRef(elements: readonly ObservedElement[]): ObservedElement[] {
  const seen = new Set<string>();
  return elements.filter((element) => {
    if (seen.has(element.ref)) return false;
    seen.add(element.ref);
    return true;
  });
}

function sumOf(readings: readonly Reading[], pick: (role: AmountRole) => boolean): number {
  return readings.reduce((sum, reading) => (pick(reading.role) ? sum + reading.halalas : sum), 0);
}

function decided(
  context: CheckContext,
  status: "pass" | "fail",
  summary: BilingualText,
  readings: readonly Reading[],
  facts: Record<string, unknown>,
): CheckResult {
  const values = readings.map((reading) =>
    context.evidence.value(
      ROLE_WORDING[reading.role],
      `${formatAmount(reading.halalas)} ${context.pack.currency}`,
    ),
  );
  const shots = context.observation.screenshots.map((file) =>
    context.evidence.screenshot(SCREENSHOT, file),
  );
  return buildCheckResult(context.rule, {
    status,
    decidedBy: "code",
    summary,
    evidence: [...values, ...shots],
    facts,
  });
}

/** The store shows no VAT line: a fail only when it is declared registered or shows a VAT number. */
function withoutVatLine(context: CheckContext, vatNumberShown: boolean): CheckResult {
  if (!vatNumberShown && !context.options.vatRegistered) {
    return untestable(context, NO_VAT_LINE);
  }
  const pageEvidence = context.evidence.location(vatNumberShown ? VAT_NUMBER_SHOWN : PAGE_CHECKED);
  const shots = context.observation.screenshots.map((file) =>
    context.evidence.screenshot(SCREENSHOT, file),
  );
  return buildCheckResult(context.rule, {
    status: "fail",
    decidedBy: "code",
    summary: vatNumberShown ? VAT_NUMBER_NO_LINE : REGISTERED_NO_LINE,
    evidence: [pageEvidence, ...shots],
    facts: {
      vatLine: "not shown",
      vatNumberShown,
      vatRegistered: context.options.vatRegistered,
    },
  });
}

function runVat(context: CheckContext): CheckResult {
  const { rule, pack, observation } = context;
  const params = ruleParams(rule, "vat");
  const rate = params.rate ?? pack.vatRate;
  /** Percentages in basis points: 15% is 1500, matching percentHundredths. */
  const rateBp = Math.round(rate * 10000);
  const tolerance = Math.round(params.tolerance * 100);

  const elements = uniqueByRef(observation.elements);
  const vatNumberShown = elements.some((element) => showsVatNumber(element.text));
  const amounts: { role: AmountRole; element: ObservedElement }[] = [];
  for (const element of elements) {
    if (isAmountRole(element.role)) amounts.push({ role: element.role, element });
  }

  const vatLines = amounts.filter((amount) => amount.role === "vat");
  const vatLine = vatLines[0];
  if (vatLine === undefined) return withoutVatLine(context, vatNumberShown);
  if (vatLines.length > 1) return untestable(context, RATE_UNCLEAR);

  const labelsDisagree = amounts.some(
    (amount) => isLabelledRole(amount.role) && !labelAgrees(amount.role, amount.element.text),
  );
  if (labelsDisagree) return untestable(context, LABELS_DISAGREE);

  const totalLines = amounts.filter((amount) => amount.role === "total");
  if (totalLines.length !== 1) return untestable(context, TOTAL_COUNT);
  if (!amounts.some((amount) => isItemRole(amount.role))) {
    return untestable(context, NO_PRICES);
  }

  const readings: Reading[] = [];
  for (const amount of amounts) {
    const parsed = parseAmount(amount.element.text);
    if (parsed === null) return untestable(context, UNREADABLE);
    const halalas = amount.role === "discount" ? Math.abs(parsed.halalas) : parsed.halalas;
    if (halalas < 0) return untestable(context, UNREADABLE);
    readings.push({ role: amount.role, element: amount.element, halalas });
  }
  const vat = readings.find((reading) => reading.role === "vat");
  const total = readings.find((reading) => reading.role === "total");
  if (vat === undefined || total === undefined) return untestable(context, TOTAL_COUNT);

  const zeroOrMixed =
    rateBp === 0 ||
    vat.halalas === 0 ||
    percentHundredths(vatLine.element.text).some((percent) => percent !== rateBp);
  if (zeroOrMixed) return untestable(context, RATE_UNCLEAR);

  const itemsTotal = sumOf(readings, isItemRole);
  const shipping = sumOf(readings, (role) => role === "shipping");
  const fees = sumOf(readings, (role) => role === "fee");
  const discounts = sumOf(readings, (role) => role === "discount");
  const pricesTotal = itemsTotal + shipping + fees - discounts;
  if (pricesTotal <= 0 || total.halalas <= 0) return untestable(context, NO_PRICES);

  const vatIncluded = Math.round((total.halalas * rateBp) / (10000 + rateBp));
  const vatOnTop = Math.round((pricesTotal * rateBp) / 10000);
  const totalWithVatOnTop = pricesTotal + vatOnTop;
  const near = (actual: number, expected: number) => Math.abs(actual - expected) <= tolerance;

  const facts = {
    currency: pack.currency,
    rate: `${String(rateBp / 100)}%`,
    tolerance: formatAmount(tolerance),
    shown: {
      items: formatAmount(itemsTotal),
      shipping: formatAmount(shipping),
      fees: formatAmount(fees),
      discounts: formatAmount(discounts),
      vat: formatAmount(vat.halalas),
      total: formatAmount(total.halalas),
    },
    expected: {
      pricesTotal: formatAmount(pricesTotal),
      vatIncluded: formatAmount(vatIncluded),
      vatOnTop: formatAmount(vatOnTop),
      totalWithVatOnTop: formatAmount(totalWithVatOnTop),
    },
  };
  const shown = {
    total: formatAmount(total.halalas),
    vat: formatAmount(vat.halalas),
    pricesTotal: formatAmount(pricesTotal),
    vatIncluded: formatAmount(vatIncluded),
    vatOnTop: formatAmount(vatOnTop),
    totalWithVatOnTop: formatAmount(totalWithVatOnTop),
  };
  const ratePercent = String(rateBp / 100);
  const currency = pack.currency;

  if (near(total.halalas, totalWithVatOnTop)) {
    return decided(
      context,
      "fail",
      {
        ar: `المبلغ المطلوب ${shown.total} ${currency} يساوي الأسعار المعروضة ${shown.pricesTotal} مضافاً إليها الضريبة ${shown.vatOnTop}. الأسعار المعروضة لا تشمل الضريبة.`,
        en: `The amount charged, ${shown.total} ${currency}, equals the prices shown, ${shown.pricesTotal}, plus VAT on top, ${shown.vatOnTop}. The prices shown do not include VAT.`,
      },
      readings,
      facts,
    );
  }

  if (!near(vat.halalas, vatIncluded)) {
    return decided(
      context,
      "fail",
      {
        ar: `سطر الضريبة ${shown.vat} لا يطابق حسابها من الإجمالي (${shown.vatIncluded}) ولا حسابها فوق الأسعار (${shown.vatOnTop}).`,
        en: `The VAT line, ${shown.vat} ${currency}, matches neither the VAT inside the total, ${shown.vatIncluded}, nor VAT on top of the prices, ${shown.vatOnTop}.`,
      },
      readings,
      facts,
    );
  }

  if (!near(total.halalas, pricesTotal)) return untestable(context, TOTALS_DO_NOT_ADD);

  return decided(
    context,
    "pass",
    {
      ar: `الضريبة ${shown.vat} ${currency} تساوي ${ratePercent}% من الإجمالي ${shown.total} شامل الضريبة، والإجمالي يساوي الأسعار المعروضة.`,
      en: `The VAT, ${shown.vat} ${currency}, is ${ratePercent}% of the VAT-inclusive total, ${shown.total} ${currency}, and the total equals the prices shown.`,
    },
    readings,
    facts,
  );
}

/** The VAT check. Code reads the amounts the navigator pointed at; it fails only on what it could read. */
export const vatCheck: CheckModule = {
  kind: "vat",
  mission: "checkout",
  run: runVat,
};
