import { ADDRESS_FIELD_NAMES, type AddressForm } from "../address.js";
import type { PricedCart } from "../cart.js";
import { escapeHtml, type PageContent } from "../html.js";
import { formatSar } from "../money.js";
import { findAnyMethod, offeredMethods, SANDBOX_PAYMENT_METHODS } from "../payment-methods.js";
import { hasTrap, type SandboxPaymentView, sandboxPaymentParts } from "../sandbox.js";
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
  sandbox?: SandboxPaymentView,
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
  // The sandbox offers its own methods beside the store's (T108); the others are not offered without it.
  const methods: readonly { readonly id: string; readonly label: string }[] =
    sandbox === undefined
      ? offeredMethods(bugs)
      : [...offeredMethods(bugs), ...SANDBOX_PAYMENT_METHODS];
  const parts = sandbox === undefined ? undefined : sandboxPaymentParts(sandbox);
  const summary = renderOrderSummary(priced, vatHalalas, variants);
  const options = methods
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
      // The total is hidden by the sandbox's `total-hidden` trap only: the store shows it everywhere else.
      sandbox !== undefined && hasTrap(sandbox.config, "total-hidden")
        ? `<div hidden>${summary}</div>`
        : summary,
      '<section class="payment-section">',
      parts?.before ?? "",
      errorBox,
      '<form method="post" action="/order" class="payment-form">',
      hiddenAddress,
      '<fieldset class="payment-options">',
      "<legend>اختر طريقة الدفع</legend>",
      options,
      "</fieldset>",
      parts?.inForm ?? "",
      '<p><button type="submit">تأكيد الطلب</button></p>',
      "</form>",
      "</section>",
      "</div>",
      parts?.script ?? "",
    ].join(""),
  };
}

export function renderConfirmation(order: PlacedOrder): PageContent {
  const method = findAnyMethod(order.paymentMethod)?.label ?? order.paymentMethod;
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
