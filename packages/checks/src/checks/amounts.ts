/** Amounts are integers of halalas (100 per riyal), so no floating point reads them. */

export interface ParsedAmount {
  /** The amount in halalas; negative for a minus sign. */
  halalas: number;
  /** True when a riyal marker stands directly beside the number. */
  marked: boolean;
}

const INVISIBLE = /[\u200B-\u200F\u202A-\u202E\u2066-\u2069\u061C\uFEFF]/gu;
const ARABIC_INDIC_DIGIT = /[٠-٩۰-۹]/gu;

/** Separators inside a number: Latin and Arabic comma, decimal and thousands, non-breaking spaces. */
const SEPARATOR_SPLIT = /([.,،٫٬\u00A0\u202F])/u;
const NUMBER = /\d+(?:[.,،٫٬\u00A0\u202F]\d+)*/gu;
const PERCENT = /(\d+(?:[.,،٫]\d+)?)\s*[%٪]/gu;
const PERCENT_AFTER = /^\s*[%٪]/u;
const WHITESPACE_ONLY = /^\s+$/u;

const SAR_AFTER = /^\s*(?:(?:SAR|SR)(?![A-Za-z])|ر\.س(?!\p{L})|ريال|﷼|⃁|\uE900)/iu;
const SAR_BEFORE = /(?:(?<![A-Za-z])(?:SAR|SR)|ر\.س|ريال|﷼|⃁|\uE900)\s*$/iu;

const FOREIGN_CODES = "USD|EUR|GBP|AED|KWD|QAR|BHD|OMR|EGP|JOD|INR|CNY|JPY|TRY|CAD|AUD|CHF";
const FOREIGN_CODES_MORE = "MAD|TND|DZD|IQD|LBP|SYP|YER";
const FOREIGN_SYMBOLS = "\\$|€|£|¥|₹";
const FOREIGN_AFTER = new RegExp(
  `^\\s*(?:(?:${FOREIGN_CODES}|${FOREIGN_CODES_MORE})(?![A-Za-z])|${FOREIGN_SYMBOLS})`,
  "iu",
);
const FOREIGN_BEFORE = new RegExp(
  `(?:(?<![A-Za-z])(?:${FOREIGN_CODES}|${FOREIGN_CODES_MORE})|${FOREIGN_SYMBOLS})\\s*$`,
  "iu",
);

const NEGATIVE_BEFORE = /(?:^|[^\p{L}\p{N}])[-−]\s?$/u;

/** Integer parts above this many digits are refused, so later arithmetic stays exact. */
const MAX_INTEGER_DIGITS = 9;

function normalizeDigits(text: string): string {
  return text.replace(ARABIC_INDIC_DIGIT, (digit) => {
    const code = digit.codePointAt(0) ?? 0;
    return String(code >= 0x06f0 ? code - 0x06f0 : code - 0x0660);
  });
}

/** Removes direction marks and invisible characters; writes Arabic-Indic digits as ASCII. */
export function normalizeText(text: string): string {
  return normalizeDigits(text.replace(INVISIBLE, ""));
}

function isGlue(separator: string): boolean {
  return separator === "\u00A0" || separator === "\u202F";
}

function scaled(integer: string, fraction: string): number | null {
  if (integer.length === 0 || integer.length > MAX_INTEGER_DIGITS) return null;
  const value = Number(`${integer}${fraction.padEnd(2, "0")}`);
  return Number.isSafeInteger(value) ? value : null;
}

/**
 * Reads one number token (digits with separators) in halalas. A separator
 * followed by three digits is a thousands separator; one followed by one or
 * two digits is a decimal separator. Anything else is ambiguous, so it is refused.
 */
function tokenHalalas(token: string): number | null {
  const parts = token.split(SEPARATOR_SPLIT);
  const groups = parts.filter((_, index) => index % 2 === 0);
  const separators = parts.filter((_, index) => index % 2 === 1);
  const first = groups[0] ?? "";
  const lastGroup = groups[groups.length - 1] ?? "";
  const last = separators[separators.length - 1];
  if (last === undefined) return scaled(first, "");

  const afterFirst = groups.slice(1);
  if (isGlue(last)) {
    if (first.length > 3 || !separators.every(isGlue)) return null;
    if (!afterFirst.every((group) => group.length === 3)) return null;
    return scaled(groups.join(""), "");
  }

  if (separators.every((separator) => separator === last)) {
    if (separators.length === 1) {
      if (lastGroup.length === 3) return scaled(groups.join(""), "");
      if (lastGroup.length === 1 || lastGroup.length === 2) return scaled(first, lastGroup);
      return null;
    }
    if (first.length > 3 || !afterFirst.every((group) => group.length === 3)) return null;
    return scaled(groups.join(""), "");
  }

  const thousands = separators[0];
  if (thousands === undefined || first.length > 3) return null;
  if (!separators.slice(0, -1).every((separator) => separator === thousands)) return null;
  if (!groups.slice(1, -1).every((group) => group.length === 3)) return null;
  if (lastGroup.length !== 1 && lastGroup.length !== 2) return null;
  return scaled(groups.slice(0, -1).join(""), lastGroup);
}

interface NumberSpan {
  token: string;
  start: number;
  end: number;
}

interface Candidate extends NumberSpan {
  marked: boolean;
  negative: boolean;
}

/**
 * The amount in a piece of text, or null. Percentages and amounts in another
 * currency are not candidates. Two numbers side by side, or two marked amounts,
 * are ambiguous and give no result. A single unmarked number is accepted.
 */
export function parseAmount(text: string): ParsedAmount | null {
  const normalized = normalizeText(text);
  const spans: NumberSpan[] = [...normalized.matchAll(NUMBER)].map((match) => {
    const start = match.index ?? 0;
    return { token: match[0], start, end: start + match[0].length };
  });

  const sideBySide = spans.some((span, index) => {
    const previous = spans[index - 1];
    return (
      previous !== undefined && WHITESPACE_ONLY.test(normalized.slice(previous.end, span.start))
    );
  });
  if (sideBySide) return null;

  const candidates: Candidate[] = [];
  for (const span of spans) {
    const before = normalized.slice(0, span.start);
    const after = normalized.slice(span.end);
    if (PERCENT_AFTER.test(after)) continue;
    const marked = SAR_BEFORE.test(before) || SAR_AFTER.test(after);
    if (!marked && (FOREIGN_AFTER.test(after) || FOREIGN_BEFORE.test(before))) continue;
    candidates.push({ ...span, marked, negative: NEGATIVE_BEFORE.test(before) });
  }

  const marked = candidates.filter((candidate) => candidate.marked);
  const pool = marked.length > 0 ? marked : candidates;
  const chosen = pool.length === 1 ? pool[0] : undefined;
  if (chosen === undefined) return null;

  const value = tokenHalalas(chosen.token);
  if (value === null) return null;
  return {
    halalas: chosen.negative && value !== 0 ? -value : value,
    marked: chosen.marked,
  };
}

/**
 * Every percentage in a piece of text, in hundredths of a percent (15% gives
 * 1500), Western or Arabic-Indic digits.
 */
export function percentHundredths(text: string): number[] {
  return [...normalizeText(text).matchAll(PERCENT)].flatMap((match) => {
    const value = tokenHalalas(match[1] ?? "");
    return value === null ? [] : [value];
  });
}

/** Writes halalas as riyals with two decimals, for example 11500 as "115.00". */
export function formatAmount(halalas: number): string {
  const magnitude = Math.abs(halalas);
  const sign = halalas < 0 ? "-" : "";
  const integer = Math.floor(magnitude / 100);
  const fraction = magnitude % 100;
  return `${sign}${integer}.${String(fraction).padStart(2, "0")}`;
}
