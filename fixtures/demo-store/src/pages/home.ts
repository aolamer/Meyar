import { CATEGORIES, HEAVY_CATEGORIES, PRODUCTS } from "../catalogue.js";
import { escapeHtml, type PageContent } from "../html.js";
import type { VariantId } from "../switches.js";

/**
 * The two banners of the `lists` variant (T064). Each is a link to a page of the store, and carries the id of its
 * promotion, which the tags read.
 */
const BANNERS: readonly {
  readonly promotionId: string;
  readonly text: string;
  readonly href: string;
}[] = [
  { promotionId: "ramadan-dates", text: "تمور رمضان بأسعار مخفضة", href: "/category/dates" },
  { promotionId: "coffee-week", text: "أسبوع القهوة العربية", href: "/product/arabic-coffee" },
];

function renderBanners(): string {
  const items = BANNERS.map(
    (banner) =>
      `<li><a class="banner" href="${banner.href}" data-promotion-id="${banner.promotionId}">${escapeHtml(banner.text)}</a></li>`,
  );
  return [
    '<section class="banners" aria-label="العروض">',
    `<ul class="banner-list">${items.join("")}</ul>`,
    "</section>",
  ].join("");
}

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
      variants.includes("lists") ? renderBanners() : "",
      "<section>",
      "<h2>الأقسام</h2>",
      `<ul class="category-list">${categories}</ul>`,
      "</section>",
      productLinks,
      '<p><a class="button" href="/search">ابحث عن منتج</a></p>',
    ].join(""),
  };
}
