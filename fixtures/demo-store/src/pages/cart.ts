import type { PricedCart } from "../cart.js";
import { escapeHtml, type PageContent } from "../html.js";
import { formatSar } from "../money.js";
import type { VariantId } from "../switches.js";
import { renderOrderSummary, renderQuantitySelect } from "./components.js";

/** Planted layout bugs of the cart, as classes on its list; the rules are in the stylesheet (the page may not carry its own). */
function cartBugClasses(bugs: readonly string[]): string {
  const classes: string[] = [];
  if (bugs.includes("overlap")) classes.push("cart-bug-overlap");
  if (bugs.includes("narrow-break")) classes.push("cart-bug-narrow-break");
  return classes.length === 0 ? "" : ` ${classes.join(" ")}`;
}

export function renderCart(
  priced: PricedCart,
  variants: readonly VariantId[] = [],
  bugs: readonly string[] = [],
): PageContent {
  if (priced.lines.length === 0) {
    return {
      title: "السلة",
      body: [
        "<h1>السلة</h1>",
        "<p>سلتك فارغة.</p>",
        '<p><a class="button" href="/">متابعة التسوق</a></p>',
      ].join(""),
    };
  }

  const lines = priced.lines.map((line, index) => {
    const slug = escapeHtml(line.product.slug);
    // A sized line shows its size, and carries it in its forms, so the same product in two sizes is two lines.
    const size = line.size === undefined ? undefined : escapeHtml(line.size);
    // The quantity select is named by the product, or by the line's place when two lines share the product.
    const qtyId = size === undefined ? `qty-${slug}` : `qty-${slug}-${index}`;
    const sizeField = size === undefined ? "" : `<input type="hidden" name="size" value="${size}">`;
    return [
      '<li class="cart-line">',
      "<div>",
      `<h2><a href="/product/${slug}">${escapeHtml(line.product.name)}</a></h2>`,
      size === undefined ? "" : `<p class="line-size">الحجم: ${size}</p>`,
      `<p class="price">${formatSar(line.product.priceHalalas)}</p>`,
      "</div>",
      '<form method="post" action="/cart" class="cart-form">',
      '<input type="hidden" name="action" value="update">',
      `<input type="hidden" name="slug" value="${slug}">`,
      sizeField,
      `<label for="${qtyId}">الكمية</label>`,
      renderQuantitySelect(qtyId, line.quantity),
      '<button type="submit">تحديث</button>',
      "</form>",
      '<form method="post" action="/cart" class="cart-form">',
      '<input type="hidden" name="action" value="remove">',
      `<input type="hidden" name="slug" value="${slug}">`,
      sizeField,
      '<button type="submit" class="secondary">إزالة</button>',
      "</form>",
      `<p class="line-total">${formatSar(line.lineHalalas)}</p>`,
      "</li>",
    ].join("");
  });

  return {
    title: "السلة",
    body: [
      "<h1>السلة</h1>",
      `<ul class="cart-lines${cartBugClasses(bugs)}">${lines.join("")}</ul>`,
      renderOrderSummary(priced, priced.vatHalalas, variants, bugs),
      variants.includes("redesign")
        ? '<aside class="cart-cta"><a class="cta" href="/checkout">إتمام الشراء</a></aside>'
        : '<p><a class="button" href="/checkout">إتمام الشراء</a></p>',
    ].join(""),
  };
}
