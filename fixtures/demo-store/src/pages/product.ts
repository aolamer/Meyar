import { alsoLike, type Category, type Product } from "../catalogue.js";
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
 * The size control of a product under `lists` (T064): a select, or radio buttons, as the product says. The
 * first size is chosen, so a sized product always sends one.
 */
function renderSizeControl(product: Product): string {
  const sizes = product.sizes ?? [];
  if (sizes.length === 0) {
    return "";
  }
  const slug = escapeHtml(product.slug);
  if (product.sizeControl === "radio") {
    return [
      '<fieldset class="sizes">',
      "<legend>الحجم</legend>",
      ...sizes.map((size, index) => {
        const id = `size-${slug}-${index}`;
        const checked = index === 0 ? " checked" : "";
        return `<input type="radio" id="${id}" name="size" value="${escapeHtml(size)}"${checked}><label for="${id}">${escapeHtml(size)}</label>`;
      }),
      "</fieldset>",
    ].join("");
  }
  const options = sizes.map(
    (size, index) =>
      `<option value="${escapeHtml(size)}"${index === 0 ? " selected" : ""}>${escapeHtml(size)}</option>`,
  );
  return [
    `<label for="product-size-${slug}">الحجم</label>`,
    `<select id="product-size-${slug}" name="size">${options.join("")}</select>`,
  ].join("");
}

/** The "you may also like" list and the save-for-later button of the `lists` variant (T064). */
function renderListsBlocks(product: Product): {
  readonly favourite: string;
  readonly related: string;
} {
  const favourite = [
    '<form method="post" action="/favourites" class="favourite-form">',
    `<input type="hidden" name="slug" value="${escapeHtml(product.slug)}">`,
    '<button type="submit" class="secondary">احفظ للاحقًا</button>',
    "</form>",
  ].join("");
  const items = alsoLike(product).map((other) =>
    [
      '<li class="card">',
      `<a href="/product/${escapeHtml(other.slug)}">${escapeHtml(other.name)}</a>`,
      `<p class="price">${formatSar(other.priceHalalas)}</p>`,
      "</li>",
    ].join(""),
  );
  const related = [
    '<section class="related-products" aria-label="قد يعجبك أيضًا">',
    "<h2>قد يعجبك أيضًا</h2>",
    `<ul class="related-list">${items.join("")}</ul>`,
    "</section>",
  ].join("");
  return { favourite, related };
}

/**
 * Renders a product page, adding the wishlist look-alike button under `look-alike`, and the delivery
 * estimate that a script fills in (spec 008). Under `lists` (T064) it adds the size control, the save-for-later
 * button and the "you may also like" list.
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
  const lists = variants.includes("lists") ? renderListsBlocks(product) : undefined;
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
      lists === undefined ? "" : renderSizeControl(product),
      '<label for="product-quantity">الكمية</label>',
      renderQuantitySelect("product-quantity", 1),
      '<button type="submit">أضف إلى السلة</button>',
      "</form>",
      wishlistForm,
      lists?.favourite ?? "",
      "</div>",
      "</article>",
      lists?.related ?? "",
      '<script src="/assets/delivery-estimate.js" defer></script>',
    ].join(""),
  };
}
