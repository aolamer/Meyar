import { foldText } from "../text/fold.js";

/**
 * The four ways a Saudi mobile number is written, from whichever one the project supplied:
 * 05XXXXXXXX, +9665XXXXXXXX, 009665XXXXXXXX and 9665XXXXXXXX. Null when the supplied number is not a
 * Saudi mobile, because Meyar does not guess forms for a number it cannot read.
 */
export function saudiMobileForms(phone: string): string[] | null {
  const compact = phone.replace(/[\s-]/gu, "");
  const match = /^(?:\+966|00966|966|0)?(5\d{8})$/u.exec(compact);
  const digits = match?.[1];
  if (digits === undefined) return null;
  return [`0${digits}`, `+966${digits}`, `00966${digits}`, `966${digits}`];
}

/**
 * The words a shopper might type instead: one alef, taa marbuta as haa, alef maqsura as yaa, no
 * diacritics. Null when this changes nothing, because a search for the same words proves nothing.
 */
export function spellingVariant(words: string): string | null {
  const variant = foldText(words);
  return variant === words.trim() ? null : variant;
}

/** The address parts a step fills, in the order a form lists them; each is the map element checkout.<part>. */
export const ADDRESS_PARTS = [
  "building_number",
  "street",
  "district",
  "city",
  "postal_code",
  "additional_number",
] as const;
export type AddressPart = (typeof ADDRESS_PARTS)[number];

/** Runs inside the page: must stay self-contained. A field the store itself marks as not accepting what was typed. */
export function fieldRejects(node: Element): boolean {
  return node.matches(":invalid") || node.getAttribute("aria-invalid") === "true";
}
