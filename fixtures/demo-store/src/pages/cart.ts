import type { PricedCart } from "../cart.js";
import { escapeHtml, type PageContent } from "../html.js";
import { formatSar } from "../money.js";
import type { VariantId } from "../switches.js";
import { renderOrderSummary, renderQuantitySelect } from "./components.js";

export function renderCart(priced: PricedCart, variants: readonly VariantId[] = []): PageContent {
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

  const lines = priced.lines.map((line) => {
    const slug = escapeHtml(line.product.slug);
    return [
      '<li class="cart-line">',
      "<div>",
      `<h2><a href="/product/${slug}">${escapeHtml(line.product.name)}</a></h2>`,
      `<p class="price">${formatSar(line.product.priceHalalas)}</p>`,
      "</div>",
      '<form method="post" action="/cart" class="cart-form">',
      '<input type="hidden" name="action" value="update">',
      `<input type="hidden" name="slug" value="${slug}">`,
      `<label for="qty-${slug}">الكمية</label>`,
      renderQuantitySelect(`qty-${slug}`, line.quantity),
      '<button type="submit">تحديث</button>',
      "</form>",
      '<form method="post" action="/cart" class="cart-form">',
      '<input type="hidden" name="action" value="remove">',
      `<input type="hidden" name="slug" value="${slug}">`,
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
      `<ul class="cart-lines">${lines.join("")}</ul>`,
      renderOrderSummary(priced, priced.vatHalalas, variants),
      variants.includes("redesign")
        ? '<aside class="cart-cta"><a class="cta" href="/checkout">إتمام الشراء</a></aside>'
        : '<p><a class="button" href="/checkout">إتمام الشراء</a></p>',
    ].join(""),
  };
}
