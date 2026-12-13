import { MAX_QUANTITY, type PricedCart } from "../cart.js";
import { escapeHtml, type PageContent } from "../html.js";
import type { VariantId } from "../switches.js";
import { type Lang, priceText, productName, sizeLabel, word } from "../words.js";
import { renderOrderSummary, renderQuantitySelect } from "./components.js";

/** Planted layout bugs of the cart, as classes on its list; the rules are in the stylesheet (the page may not carry its own). */
function cartBugClasses(bugs: readonly string[]): string {
  const classes: string[] = [];
  if (bugs.includes("overlap")) classes.push("cart-bug-overlap");
  if (bugs.includes("narrow-break")) classes.push("cart-bug-narrow-break");
  return classes.length === 0 ? "" : ` ${classes.join(" ")}`;
}

/**
 * The coupon form of the `lists` variant (T065): one text field and its button, sent to `/coupon`. A code the store
 * does not know is answered with a message above the form.
 */
function renderCouponForm(invalid: boolean, lang: Lang): string {
  return [
    invalid ? `<p class="coupon-error" role="alert">${word(lang, "invalidCode")}</p>` : "",
    '<form method="post" action="/coupon" class="coupon-form">',
    `<label for="coupon-code">${word(lang, "discountCode")}</label>`,
    '<input id="coupon-code" type="text" name="code">',
    `<button type="submit">${word(lang, "apply")}</button>`,
    "</form>",
  ].join("");
}

/**
 * The plus and minus buttons of one line (T065): a form with no field to type in. Each button sends the quantity
 * it stands for, and the form carries the line's size like the other forms of the line.
 */
function renderQuantityButtons(
  slug: string,
  quantity: number,
  sizeField: string,
  lang: Lang,
): string {
  const up = Math.min(MAX_QUANTITY, quantity + 1);
  const down = Math.max(1, quantity - 1);
  return [
    '<form method="post" action="/cart" class="quantity-buttons">',
    '<input type="hidden" name="action" value="update">',
    `<input type="hidden" name="slug" value="${slug}">`,
    sizeField,
    `<button type="submit" name="quantity" value="${up}" aria-label="${word(lang, "increase")}">+</button>`,
    `<button type="submit" name="quantity" value="${down}" aria-label="${word(lang, "decrease")}">-</button>`,
    "</form>",
  ].join("");
}

export function renderCart(
  priced: PricedCart,
  variants: readonly VariantId[] = [],
  bugs: readonly string[] = [],
  lang: Lang = "ar",
  couponInvalid = false,
): PageContent {
  if (priced.lines.length === 0) {
    return {
      title: word(lang, "cart"),
      body: [
        `<h1>${word(lang, "cart")}</h1>`,
        `<p>${word(lang, "emptyCart")}</p>`,
        `<p><a class="button" href="/">${word(lang, "keepShopping")}</a></p>`,
      ].join(""),
    };
  }

  const lists = variants.includes("lists");
  const lines = priced.lines.map((line, index) => {
    const slug = escapeHtml(line.product.slug);
    // A sized line shows its size, and carries it in its forms, so the same product in two sizes is two lines.
    const size = line.size === undefined ? undefined : escapeHtml(line.size);
    // The quantity select is named by the product, or by the line's place when two lines share the product.
    const qtyId = size === undefined ? `qty-${slug}` : `qty-${slug}-${index}`;
    const sizeField = size === undefined ? "" : `<input type="hidden" name="size" value="${size}">`;
    // The plus and minus buttons go on the first line only (T065), so one product can be set by the buttons.
    const buttons =
      lists && index === 0 ? renderQuantityButtons(slug, line.quantity, sizeField, lang) : "";
    return [
      '<li class="cart-line">',
      "<div>",
      `<h2><a href="/product/${slug}">${escapeHtml(productName(line.product, lang))}</a></h2>`,
      size === undefined
        ? ""
        : `<p class="line-size">${word(lang, "size")}: ${escapeHtml(sizeLabel(line.size ?? "", lang))}</p>`,
      `<p class="price">${priceText(line.product.priceHalalas, lang)}</p>`,
      "</div>",
      '<form method="post" action="/cart" class="cart-form">',
      '<input type="hidden" name="action" value="update">',
      `<input type="hidden" name="slug" value="${slug}">`,
      sizeField,
      `<label for="${qtyId}">${word(lang, "quantity")}</label>`,
      renderQuantitySelect(qtyId, line.quantity),
      `<button type="submit">${word(lang, "update")}</button>`,
      "</form>",
      buttons,
      '<form method="post" action="/cart" class="cart-form">',
      '<input type="hidden" name="action" value="remove">',
      `<input type="hidden" name="slug" value="${slug}">`,
      sizeField,
      `<button type="submit" class="secondary">${word(lang, "remove")}</button>`,
      "</form>",
      `<p class="line-total">${priceText(line.lineHalalas, lang)}</p>`,
      "</li>",
    ].join("");
  });

  return {
    title: word(lang, "cart"),
    body: [
      `<h1>${word(lang, "cart")}</h1>`,
      `<ul class="cart-lines${cartBugClasses(bugs)}">${lines.join("")}</ul>`,
      lists ? renderCouponForm(couponInvalid, lang) : "",
      renderOrderSummary(priced, priced.vatHalalas, variants, bugs, lang),
      variants.includes("redesign")
        ? `<aside class="cart-cta"><a class="cta" href="/checkout">${word(lang, "checkout")}</a></aside>`
        : `<p><a class="button" href="/checkout">${word(lang, "checkout")}</a></p>`,
    ].join(""),
  };
}
