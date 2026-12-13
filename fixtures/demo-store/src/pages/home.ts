import { CATEGORIES, HEAVY_CATEGORIES, PRODUCTS } from "../catalogue.js";
import { escapeHtml, type PageContent } from "../html.js";
import type { VariantId } from "../switches.js";
import { categoryName, type Lang, productName, type WordKey, word } from "../words.js";

/**
 * The two banners of the `lists` variant (T064). Each is a link to a page of the store, and carries the id of its
 * promotion, which the tags read.
 */
const BANNERS: readonly {
  readonly promotionId: string;
  readonly text: WordKey;
  readonly href: string;
}[] = [
  { promotionId: "ramadan-dates", text: "bannerRamadan", href: "/category/dates" },
  { promotionId: "coffee-week", text: "bannerCoffeeWeek", href: "/product/arabic-coffee" },
];

/** The banners as the journey's promotions (spec 010, T066): each id and its English name. */
export function bannerPromotions(): readonly { readonly id: string; readonly name: string }[] {
  return BANNERS.map((banner) => ({ id: banner.promotionId, name: word("en", banner.text) }));
}

function renderBanners(lang: Lang): string {
  const items = BANNERS.map(
    (banner) =>
      `<li><a class="banner" href="${banner.href}" data-promotion-id="${banner.promotionId}">${escapeHtml(word(lang, banner.text))}</a></li>`,
  );
  return [
    `<section class="banners" aria-label="${word(lang, "offers")}">`,
    `<ul class="banner-list">${items.join("")}</ul>`,
    "</section>",
  ].join("");
}

/**
 * Renders the home page. Under `category-heavy` the made-up categories come first, then the product links, so a
 * crawl that reads the page in order meets forty category pages before any product or the search (spec 010, T039).
 */
export function renderHome(variants: readonly VariantId[] = [], lang: Lang = "ar"): PageContent {
  const heavy = variants.includes("category-heavy");
  const categoryCards = [...(heavy ? HEAVY_CATEGORIES : []), ...CATEGORIES];
  const categories = categoryCards
    .map(
      (category) =>
        `<li class="card"><a href="/category/${escapeHtml(category.slug)}">${escapeHtml(categoryName(category, lang))}</a></li>`,
    )
    .join("");
  const productLinks = heavy
    ? [
        `<section><h2>${word(lang, "selected")}</h2><ul class="product-links">`,
        ...PRODUCTS.map(
          (product) =>
            `<li><a href="/product/${escapeHtml(product.slug)}">${escapeHtml(productName(product, lang))}</a></li>`,
        ),
        "</ul></section>",
      ].join("")
    : "";
  return {
    title: word(lang, "home"),
    body: [
      '<section class="intro">',
      `<h1>${word(lang, "welcome")}</h1>`,
      `<p>${word(lang, "intro")}</p>`,
      "</section>",
      variants.includes("lists") ? renderBanners(lang) : "",
      "<section>",
      `<h2>${word(lang, "categories")}</h2>`,
      `<ul class="category-list">${categories}</ul>`,
      "</section>",
      productLinks,
      `<p><a class="button" href="/search">${word(lang, "findProduct")}</a></p>`,
    ].join(""),
  };
}
