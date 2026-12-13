import type { Product } from "../catalogue.js";
import { escapeHtml, type PageContent } from "../html.js";
import { type Lang, word } from "../words.js";
import { renderProductCard } from "./category.js";

export function renderSearch(
  query: string,
  results: readonly Product[],
  lang: Lang = "ar",
): PageContent {
  const value = escapeHtml(query);
  let outcome = "";
  if (query.trim() !== "" && results.length === 0) {
    outcome = `<p>${word(lang, "noResultsFor")} "${value}".</p>`;
  } else if (results.length > 0) {
    const cards = results.map((product) => renderProductCard(product, lang)).join("");
    outcome = `<ul class="product-grid">${cards}</ul>`;
  }
  return {
    title: word(lang, "search"),
    body: [
      `<h1>${word(lang, "search")}</h1>`,
      '<form method="get" action="/search" role="search" class="search-form">',
      `<label for="search-query">${word(lang, "findProduct")}</label>`,
      `<input id="search-query" type="search" name="q" value="${value}">`,
      `<button type="submit">${word(lang, "searchAction")}</button>`,
      "</form>",
      outcome,
    ].join(""),
  };
}
