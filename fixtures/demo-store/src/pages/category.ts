import type { Category, Product } from "../catalogue.js";
import { escapeHtml, type PageContent } from "../html.js";
import { formatSar } from "../money.js";

export function renderCategory(category: Category, products: readonly Product[]): PageContent {
  const cards = products.map((product) => renderProductCard(product)).join("");
  return {
    title: category.name,
    body: [
      `<h1>${escapeHtml(category.name)}</h1>`,
      "<p>الأسعار شاملة ضريبة القيمة المضافة.</p>",
      `<ul class="product-grid">${cards}</ul>`,
    ].join(""),
  };
}

export function renderProductCard(product: Product): string {
  const slug = escapeHtml(product.slug);
  const name = escapeHtml(product.name);
  return [
    '<li class="card product-card">',
    `<a href="/product/${slug}"><img src="/assets/images/${slug}.svg" alt="${name}" width="160" height="160"></a>`,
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
