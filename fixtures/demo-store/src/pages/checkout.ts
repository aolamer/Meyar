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
  /** The format the store's own page accepts, as the browser checks it while typing. */
  readonly pattern?: string;
}

export const ADDRESS_INPUTS: readonly AddressInput[] = [
  { name: "fullName", label: "الاسم الكامل", type: "text", autocomplete: "name" },
  {
    name: "buildingNumber",
    label: "رقم المبنى",
    type: "text",
    inputMode: "numeric",
    pattern: "[0-9]{4}",
  },
  { name: "street", label: "اسم الشارع", type: "text" },
  { name: "district", label: "الحي", type: "text" },
  { name: "city", label: "المدينة", type: "text" },
  {
    name: "postalCode",
    label: "الرمز البريدي",
    type: "text",
    inputMode: "numeric",
    pattern: "[0-9]{5}",
  },
  {
    name: "additionalNumber",
    label: "الرقم الإضافي",
    type: "text",
    inputMode: "numeric",
    pattern: "[0-9]{4}",
  },
  {
    name: "mobile",
    label: "رقم الجوال",
    type: "tel",
    autocomplete: "tel",
    placeholder: "05XXXXXXXX",
    pattern: "(\\+966|00966|966|0)?5[0-9]{8}",
  },
];

/** What the planted bugs change about the formats the page accepts. */
export function patternFor(input: AddressInput, bugs: readonly string[]): string | undefined {
  if (input.name === "mobile" && bugs.includes("rejects-966")) {
    // Only the local written form passes: +966, 00966 and 966 are refused while typing.
    return "0?5[0-9]{8}";
  }
  if (bugs.includes("rejects-address")) {
    if (input.name === "buildingNumber") return "[0-9]{5}";
    if (input.name === "postalCode") return "[0-9]{6}";
    if (input.name === "additionalNumber") return "[0-9]{3}";
  }
  return input.pattern;
}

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
          .map((error) => `<li>${escapeHtml(shownError(error, bugs))}</li>`)
          .join("")}</ul></div>`;

  return {
    title: "إتمام الشراء",
    body: [
      "<h1>إتمام الشراء</h1>",
      '<div class="checkout-layout">',
      renderOrderSummary(priced, vatHalalas, variants, bugs),
      renderAcceptedPayments(bugs),
      '<section class="address-section" aria-labelledby="address-heading">',
      '<h2 id="address-heading">عنوان التوصيل</h2>',
      errorBox,
      '<form method="post" action="/payment">',
      '<div class="form-grid">',
      ADDRESS_INPUTS.map((input) => renderField(input, form, patternFor(input, bugs))).join(""),
      "</div>",
      '<p><button type="submit">متابعة</button></p>',
      "</form>",
      "</section>",
      "</div>",
    ].join(""),
  };
}

/** The vague-error bug replaces the phone field's clear message with a code that says nothing. */
function shownError(error: string, bugs: readonly string[]): string {
  if (bugs.includes("vague-error") && error.startsWith("أدخل رقم جوال")) {
    return "Error 17";
  }
  return error;
}

function renderField(input: AddressInput, form: AddressForm, pattern?: string): string {
  const attributes = [
    `type="${input.type}"`,
    `name="${input.name}"`,
    `value="${escapeHtml(form[input.name])}"`,
    "required",
  ];
  if (pattern !== undefined) {
    attributes.push(`pattern="${escapeHtml(pattern)}"`);
  }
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
