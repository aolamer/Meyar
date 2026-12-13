import { type Category, HEAVY_CATEGORIES, type Product } from "../catalogue.js";
import { escapeHtml, type PageContent } from "../html.js";
import { formatSar } from "../money.js";
import type { VariantId } from "../switches.js";

/** Renders a category page, adding filter and endless pagination links under `many-products`. */
export function renderCategory(
  category: Category,
  products: readonly Product[],
  variants: readonly VariantId[] = [],
  page = 1,
): PageContent {
  const cards = products.map((product) => renderProductCard(product)).join("");
  const base = `/category/${escapeHtml(category.slug)}`;
  const manyCoffee = category.slug === "coffee" && variants.includes("many-products");
  // Under `category-heavy` a made-up category links to the others first; its products come after (spec 010, T039).
  const isHeavy = HEAVY_CATEGORIES.some((heavy) => heavy.slug === category.slug);
  const relatedNav =
    isHeavy && variants.includes("category-heavy")
      ? [
          '<nav class="related-categories" aria-label="أقسام أخرى">',
          ...HEAVY_CATEGORIES.filter((heavy) => heavy.slug !== category.slug).map(
            (heavy) =>
              `<a href="/category/${escapeHtml(heavy.slug)}">${escapeHtml(heavy.name)}</a>`,
          ),
          "</nav>",
        ].join("")
      : "";
  const filterNav = manyCoffee
    ? [
        '<nav class="filter-options" aria-label="تصفية المنتجات">',
        `<a href="${base}?filter=in-stock">المتوفر فقط</a>`,
        `<a href="${base}?filter=roasted">محمص</a>`,
        `<a href="${base}?filter=ground">مطحون</a>`,
        "</nav>",
      ].join("")
    : "";
  const paginationNav = manyCoffee
    ? [
        '<nav class="pagination" aria-label="الصفحات">',
        `<a href="${base}?page=${page + 1}">الصفحة التالية (${page + 1})</a>`,
        `<a href="${base}?page=${page + 2}">الصفحة ${page + 2}</a>`,
        "</nav>",
      ].join("")
    : "";
  return {
    title: category.name,
    body: [
      `<h1>${escapeHtml(category.name)}</h1>`,
      relatedNav,
      "<p>الأسعار شاملة ضريبة القيمة المضافة.</p>",
      '<nav class="sort-options" aria-label="ترتيب المنتجات">',
      `<a href="${base}?sort=price-asc">السعر: من الأقل إلى الأعلى</a>`,
      `<a href="${base}?sort=price-desc">السعر: من الأعلى إلى الأقل</a>`,
      "</nav>",
      filterNav,
      `<ul class="product-grid">${cards}</ul>`,
      paginationNav,
    ].join(""),
  };
}

export function renderProductCard(product: Product): string {
  const slug = escapeHtml(product.slug);
  const imageSlug = escapeHtml(product.imageSlug ?? product.slug);
  const name = escapeHtml(product.name);
  return [
    '<li class="card product-card">',
    `<a href="/product/${slug}"><img src="/assets/images/${imageSlug}.svg" alt="${name}" width="160" height="160"></a>`,
    `<h2><a href="/product/${slug}">${name}</a></h2>`,
    `<p class="price">${formatSar(product.priceHalalas)}</p>`,
    '<p class="stock">متوفر في المخزون</p>',
    '<form method="post" action="/cart" class="add-form">',
    '<input type="hidden" name="action" value="add">',
    `<input type="hidden" name="slug" value="${slug}">`,
    '<input type="hidden" name="quantity" value="1">',
    '<button type="submit">أضف إلى السلة</button>',
    "</form>",
    "</li>",
  ].join("");
}
