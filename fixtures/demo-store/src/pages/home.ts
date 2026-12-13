import { CATEGORIES, HEAVY_CATEGORIES, PRODUCTS } from "../catalogue.js";
import { escapeHtml, type PageContent } from "../html.js";
import type { VariantId } from "../switches.js";

/**
 * Renders the home page. Under `category-heavy` the made-up categories come first, then the product links, so a
 * crawl that reads the page in order meets forty category pages before any product or the search (spec 010, T039).
 */
export function renderHome(variants: readonly VariantId[] = []): PageContent {
  const heavy = variants.includes("category-heavy");
  const categoryCards = [...(heavy ? HEAVY_CATEGORIES : []), ...CATEGORIES];
  const categories = categoryCards
    .map(
      (category) =>
        `<li class="card"><a href="/category/${escapeHtml(category.slug)}">${escapeHtml(category.name)}</a></li>`,
    )
    .join("");
  const productLinks = heavy
    ? [
        '<section><h2>منتجات مختارة</h2><ul class="product-links">',
        ...PRODUCTS.map(
          (product) =>
            `<li><a href="/product/${escapeHtml(product.slug)}">${escapeHtml(product.name)}</a></li>`,
        ),
        "</ul></section>",
      ].join("")
    : "";
  return {
    title: "الرئيسية",
    body: [
      '<section class="intro">',
      "<h1>مرحبًا بكم في متجر النور</h1>",
      "<p>قهوة عربية وتمور مختارة، بأسعار شاملة ضريبة القيمة المضافة.</p>",
      "</section>",
      "<section>",
      "<h2>الأقسام</h2>",
      `<ul class="category-list">${categories}</ul>`,
      "</section>",
      productLinks,
      '<p><a class="button" href="/search">ابحث عن منتج</a></p>',
    ].join(""),
  };
}
