import { ADDRESS_FIELD_NAMES, type AddressForm } from "../address.js";
import type { PricedCart } from "../cart.js";
import { escapeHtml, type PageContent } from "../html.js";
import { formatSar } from "../money.js";
import { findPaymentMethod, offeredMethods } from "../payment-methods.js";
import type { PlacedOrder } from "../state.js";
import type { VariantId } from "../switches.js";
import { renderOrderSummary } from "./components.js";

export function renderPayment(
  priced: PricedCart,
  form: AddressForm,
  errors: readonly string[],
  vatHalalas: number | null,
  variants: readonly VariantId[] = [],
  bugs: readonly string[] = [],
): PageContent {
  const errorBox =
    errors.length === 0
      ? ""
      : `<div class="form-errors" role="alert"><ul>${errors
          .map((error) => `<li>${escapeHtml(error)}</li>`)
          .join("")}</ul></div>`;
  const hiddenAddress = ADDRESS_FIELD_NAMES.map(
    (name) => `<input type="hidden" name="${name}" value="${escapeHtml(form[name])}">`,
  ).join("");
  const options = offeredMethods(bugs)
    .map(
      (method) =>
        `<label class="payment-option"><input type="radio" name="paymentMethod" value="${method.id}"><span>${escapeHtml(method.label)}</span></label>`,
    )
    .join("");

  return {
    title: "طريقة الدفع",
    body: [
      "<h1>طريقة الدفع</h1>",
      '<div class="checkout-layout">',
      renderOrderSummary(priced, vatHalalas, variants),
      '<section class="payment-section">',
      errorBox,
      '<form method="post" action="/order" class="payment-form">',
      hiddenAddress,
      '<fieldset class="payment-options">',
      "<legend>اختر طريقة الدفع</legend>",
      options,
      "</fieldset>",
      '<p><button type="submit">تأكيد الطلب</button></p>',
      "</form>",
      "</section>",
      "</div>",
    ].join(""),
  };
}

export function renderConfirmation(order: PlacedOrder): PageContent {
  const method = findPaymentMethod(order.paymentMethod)?.label ?? order.paymentMethod;
  return {
    title: "تم استلام الطلب",
    body: [
      "<h1>تم استلام طلبك</h1>",
      "<p>شكرًا لتسوقك من متجر النور.</p>",
      '<dl class="summary">',
      `<div class="summary-row"><dt>رقم الطلب</dt><dd>${escapeHtml(order.orderNumber)}</dd></div>`,
      `<div class="summary-row"><dt>طريقة الدفع</dt><dd>${escapeHtml(method)}</dd></div>`,
      `<div class="summary-row"><dt>الإجمالي</dt><dd>${formatSar(order.totalHalalas)}</dd></div>`,
      "</dl>",
      '<p><a class="button" href="/">العودة إلى الرئيسية</a></p>',
    ].join(""),
  };
}
