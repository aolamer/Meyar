import type { Category, Product } from "../catalogue.js";
import { escapeHtml, type PageContent } from "../html.js";
import { formatSar } from "../money.js";
import type { BugId, VariantId } from "../switches.js";
import { renderQuantitySelect } from "./components.js";

/**
 * The script that asks the store for the delivery estimate once the page has loaded (spec 008). It is a
 * same-origin file, not an inline script, because the store's policy blocks inline scripts (T032). The
 * product and the planted console error reach it through data attributes on the page.
 */
export const DELIVERY_ESTIMATE_SCRIPT = [
  "(function () {",
  '  var line = document.getElementById("delivery-estimate");',
  "  if (!line) return;",
  '  var slug = line.getAttribute("data-product") || "";',
  '  if (line.getAttribute("data-console-error") === "true") {',
  "    console.error('Meyar demo: planted console error');",
  "  }",
  '  fetch("/api/delivery-estimate?product=" + encodeURIComponent(slug))',
  "    .then(function (answer) { return answer.json(); })",
  "    .then(function (estimate) {",
  '      if (typeof estimate.days === "number") line.textContent = "التوصيل خلال " + estimate.days + " أيام";',
  "    });",
  "})();",
  "",
].join("\n");

/**
 * Renders a product page, adding the wishlist look-alike button under `look-alike`, and the delivery
 * estimate that a script fills in (spec 008).
 */
export function renderProduct(
  product: Product,
  category: Category,
  variants: readonly VariantId[] = [],
  bugs: readonly BugId[] = [],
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
      `<p class="delivery" id="delivery-estimate" data-product="${slug}"${bugs.includes("console-error") ? ' data-console-error="true"' : ""}></p>`,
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
      '<script src="/assets/delivery-estimate.js" defer></script>',
    ].join(""),
  };
}
