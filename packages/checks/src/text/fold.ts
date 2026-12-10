/**
 * Folds text for comparing words in Arabic and English: no diacritics or tatweel, one alef, taa
 * marbuta as haa, alef maqsura as yaa, lower case, one space between words.
 */
export function foldText(text: string): string {
  return text
    .normalize("NFKC")
    .replace(/[ً-ٟـ​-‏‪-‮⁦-⁩؜﻿]/gu, "")
    .replace(/[آأإٱ]/gu, "ا")
    .replace(/ة/gu, "ه")
    .replace(/ى/gu, "ي")
    .toLowerCase()
    .replace(/\s+/gu, " ")
    .trim();
}

/** True when the folded text contains any of the folded words. */
export function containsAny(text: string, words: readonly string[]): boolean {
  const folded = foldText(text);
  return words.some((word) => {
    const needle = foldText(word);
    return needle !== "" && folded.includes(needle);
  });
}
