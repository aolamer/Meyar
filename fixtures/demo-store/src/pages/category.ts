import {
  type Category,
  HEAVY_CATEGORIES,
  type ListFilters,
  NO_LIST_FILTERS,
  type PriceFilter,
  type Product,
  type VarietyFilter,
} from "../catalogue.js";
import { escapeHtml, type PageContent } from "../html.js";
import { formatSar } from "../money.js";
import type { VariantId } from "../switches.js";

const PRICE_OPTIONS: readonly { readonly value: PriceFilter; readonly label: string }[] = [
  { value: "all", label: "كل الأسعار" },
  { value: "under-50", label: "أقل من 50 ريالًا" },
  { value: "from-50", label: "50 ريالًا فأكثر" },
];

const VARIETY_OPTIONS: readonly { readonly value: VarietyFilter; readonly label: string }[] = [
  { value: "all", label: "كل المنتجات" },
  { value: "sized", label: "بأحجام مختلفة" },
];

/**
 * The two filters of the `lists` variant (T064). Each is a GET form with no field to type in: the price is a
 * select, the variety is buttons with `aria-pressed`. Each form carries the other filter, so one does not undo the other.
 */
function renderListFilters(base: string, filters: ListFilters): string {
  const priceForm = [
    `<form method="get" action="${base}" class="price-filter">`,
    `<input type="hidden" name="variety" value="${filters.variety}">`,
    '<label for="price-filter">السعر</label>',
    '<select id="price-filter" name="price">',
    ...PRICE_OPTIONS.map(
      (option) =>
        `<option value="${option.value}"${option.value === filters.price ? " selected" : ""}>${option.label}</option>`,
    ),
    "</select>",
    '<button type="submit">تصفية</button>',
    "</form>",
  ].join("");
  const varietyButtons = VARIETY_OPTIONS.map((option) => {
    const pressed = option.value === filters.variety;
    return `<button type="submit" name="variety" value="${option.value}" aria-pressed="${pressed}">${option.label}</button>`;
  });
  const varietyForm = [
    `<form method="get" action="${base}" class="variety-filter">`,
    `<input type="hidden" name="price" value="${filters.price}">`,
    ...varietyButtons,
    "</form>",
  ].join("");
  return [
    '<section class="list-filters" aria-label="تصفية المنتجات">',
    priceForm,
    varietyForm,
    "</section>",
  ].join("");
}

/** Renders a category page, adding filter and endless pagination links under `many-products`. */
export function renderCategory(
  category: Category,
  products: readonly Product[],
  variants: readonly VariantId[] = [],
  page = 1,
  filters: ListFilters = NO_LIST_FILTERS,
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
      variants.includes("lists") ? renderListFilters(base, filters) : "",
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
