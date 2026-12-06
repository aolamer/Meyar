import type { AddressFieldName, AddressForm } from "../address.js";
import type { PricedCart } from "../cart.js";
import { escapeHtml, type PageContent } from "../html.js";
import { acceptedMethods } from "../payment-methods.js";
import type { VariantId } from "../switches.js";
import { renderOrderSummary } from "./components.js";

interface AddressInput {
  readonly name: AddressFieldName;
  readonly label: string;
  readonly type: "text" | "tel";
  readonly inputMode?: "numeric";
  readonly autocomplete?: string;
  readonly placeholder?: string;
}

const ADDRESS_INPUTS: readonly AddressInput[] = [
  { name: "fullName", label: "الاسم الكامل", type: "text", autocomplete: "name" },
  { name: "buildingNumber", label: "رقم المبنى", type: "text", inputMode: "numeric" },
  { name: "street", label: "اسم الشارع", type: "text" },
  { name: "district", label: "الحي", type: "text" },
  { name: "city", label: "المدينة", type: "text" },
  { name: "postalCode", label: "الرمز البريدي", type: "text", inputMode: "numeric" },
  { name: "additionalNumber", label: "الرقم الإضافي", type: "text", inputMode: "numeric" },
  {
    name: "mobile",
    label: "رقم الجوال",
    type: "tel",
    autocomplete: "tel",
    placeholder: "05XXXXXXXX",
  },
];

export function renderCheckout(
  priced: PricedCart,
  form: AddressForm,
  errors: readonly string[],
  vatHalalas: number | null,
  variants: readonly VariantId[] = [],
  bugs: readonly string[] = [],
): PageContent {
  if (priced.lines.length === 0) {
    return {
      title: "إتمام الشراء",
      body: [
        "<h1>إتمام الشراء</h1>",
        "<p>سلتك فارغة. أضف منتجًا قبل إتمام الشراء.</p>",
        '<p><a class="button" href="/">متابعة التسوق</a></p>',
      ].join(""),
    };
  }

  const errorBox =
    errors.length === 0
      ? ""
      : `<div class="form-errors" role="alert"><ul>${errors
          .map((error) => `<li>${escapeHtml(error)}</li>`)
          .join("")}</ul></div>`;

  return {
    title: "إتمام الشراء",
    body: [
      "<h1>إتمام الشراء</h1>",
      '<div class="checkout-layout">',
      renderOrderSummary(priced, vatHalalas, variants),
      renderAcceptedPayments(bugs),
      '<section class="address-section" aria-labelledby="address-heading">',
      '<h2 id="address-heading">عنوان التوصيل</h2>',
      errorBox,
      '<form method="post" action="/payment">',
      '<div class="form-grid">',
      ADDRESS_INPUTS.map((input) => renderField(input, form)).join(""),
      "</div>",
      '<p><button type="submit">متابعة</button></p>',
      "</form>",
      "</section>",
      "</div>",
    ].join(""),
  };
}

function renderField(input: AddressInput, form: AddressForm): string {
  const attributes = [
    `type="${input.type}"`,
    `name="${input.name}"`,
    `value="${escapeHtml(form[input.name])}"`,
    "required",
  ];
  if (input.inputMode !== undefined) {
    attributes.push(`inputmode="${input.inputMode}"`);
  }
  if (input.autocomplete !== undefined) {
    attributes.push(`autocomplete="${input.autocomplete}"`);
  }
  if (input.placeholder !== undefined) {
    attributes.push(`placeholder="${escapeHtml(input.placeholder)}"`);
  }
  return `<label class="field"><span>${escapeHtml(input.label)}</span><input ${attributes.join(" ")}></label>`;
}

/** What the store says it accepts, as a plain list: nothing here can be chosen or paid with. */
function renderAcceptedPayments(bugs: readonly string[]): string {
  const items = acceptedMethods(bugs)
    .map((method) => `<li>${escapeHtml(method.label)}</li>`)
    .join("");
  return [
    '<section class="accepted-payments-section" aria-labelledby="accepted-payments-heading">',
    '<h2 id="accepted-payments-heading">طرق الدفع المقبولة</h2>',
    `<ul class="accepted-payments">${items}</ul>`,
    "</section>",
  ].join("");
}
