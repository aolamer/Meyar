import type { Product } from "../catalogue.js";
import { escapeHtml, type PageContent } from "../html.js";
import { formatSar } from "../money.js";

/** The favourites page of the `lists` variant (T064): each saved product as a link, with its price. */
export function renderFavourites(products: readonly Product[]): PageContent {
  if (products.length === 0) {
    return {
      title: "المفضلة",
      body: "<h1>المفضلة</h1><p>لم تحفظ منتجات بعد.</p>",
    };
  }
  const items = products.map((product) =>
    [
      '<li class="card">',
      `<a href="/product/${escapeHtml(product.slug)}">${escapeHtml(product.name)}</a>`,
      `<p class="price">${formatSar(product.priceHalalas)}</p>`,
      "</li>",
    ].join(""),
  );
  return {
    title: "المفضلة",
    body: [
      "<h1>المفضلة</h1>",
      '<section class="favourites-list" aria-label="المفضلة">',
      `<ul class="favourite-items">${items.join("")}</ul>`,
      "</section>",
    ].join(""),
  };
}
