import type { Category, Product } from "../catalogue.js";
import { escapeHtml, type PageContent } from "../html.js";
import { formatSar } from "../money.js";
import type { VariantId } from "../switches.js";
import { renderQuantitySelect } from "./components.js";

/** Renders a product page, adding the wishlist look-alike button under `look-alike`. */
export function renderProduct(
  product: Product,
  category: Category,
  variants: readonly VariantId[] = [],
): PageContent {
  const slug = escapeHtml(product.slug);
  const imageSlug = escapeHtml(product.imageSlug ?? product.slug);
  const name = escapeHtml(product.name);
  const wishlistForm = variants.includes("look-alike")
    ? [
        '<form method="post" action="/wishlist" class="wishlist-form">',
        `<input type="hidden" name="slug" value="${slug}">`,
        '<button type="submit" class="secondary">أضف إلى المفضلة</button>',
        "</form>",
      ].join("")
    : "";
  return {
    title: product.name,
    body: [
      '<nav class="breadcrumb" aria-label="مسار التصفح">',
      `<a href="/category/${escapeHtml(category.slug)}">${escapeHtml(category.name)}</a>`,
      "</nav>",
      '<article class="product">',
      `<img class="product-photo" src="/assets/images/${imageSlug}.svg" alt="${name}" width="320" height="320">`,
      "<div>",
      `<h1>${name}</h1>`,
      `<p class="price">${formatSar(product.priceHalalas)}</p>`,
      '<p class="stock">متوفر في المخزون</p>',
      `<p>${escapeHtml(product.description)}</p>`,
      '<form method="post" action="/cart" class="add-form">',
      '<input type="hidden" name="action" value="add">',
      `<input type="hidden" name="slug" value="${slug}">`,
      '<label for="product-quantity">الكمية</label>',
      renderQuantitySelect("product-quantity", 1),
      '<button type="submit">أضف إلى السلة</button>',
      "</form>",
      wishlistForm,
      "</div>",
      "</article>",
    ].join(""),
  };
}
