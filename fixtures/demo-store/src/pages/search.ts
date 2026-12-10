import type { Product } from "../catalogue.js";
import { escapeHtml, type PageContent } from "../html.js";
import { renderProductCard } from "./category.js";

export function renderSearch(query: string, results: readonly Product[]): PageContent {
  const value = escapeHtml(query);
  let outcome = "";
  if (query.trim() !== "" && results.length === 0) {
    outcome = `<p>لا توجد نتائج لـ "${value}".</p>`;
  } else if (results.length > 0) {
    const cards = results.map((product) => renderProductCard(product)).join("");
    outcome = `<ul class="product-grid">${cards}</ul>`;
  }
  return {
    title: "البحث",
    body: [
      "<h1>البحث</h1>",
      '<form method="get" action="/search" role="search" class="search-form">',
      '<label for="search-query">ابحث عن منتج</label>',
      `<input id="search-query" type="search" name="q" value="${value}">`,
      '<button type="submit">بحث</button>',
      "</form>",
      outcome,
    ].join(""),
  };
}
