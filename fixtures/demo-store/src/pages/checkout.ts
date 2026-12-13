import type { AddressFieldName, AddressForm } from "../address.js";
import type { PricedCart } from "../cart.js";
import { escapeHtml, type PageContent } from "../html.js";
import { acceptedMethods } from "../payment-methods.js";
import type { VariantId } from "../switches.js";
import { type Lang, type WordKey, word } from "../words.js";
import { renderOrderSummary } from "./components.js";

interface AddressInput {
  readonly name: AddressFieldName;
  /** The word of the field's label, in the language the page is in (T065). */
  readonly label: WordKey;
  readonly type: "text" | "tel";
  readonly inputMode?: "numeric";
  readonly autocomplete?: string;
  readonly placeholder?: string;
  /** The format the store's own page accepts, as the browser checks it while typing. */
  readonly pattern?: string;
}

export const ADDRESS_INPUTS: readonly AddressInput[] = [
  { name: "fullName", label: "fieldFullName", type: "text", autocomplete: "name" },
  {
    name: "buildingNumber",
    label: "fieldBuildingNumber",
    type: "text",
    inputMode: "numeric",
    pattern: "[0-9]{4}",
  },
  { name: "street", label: "fieldStreet", type: "text" },
  { name: "district", label: "fieldDistrict", type: "text" },
  { name: "city", label: "fieldCity", type: "text" },
  {
    name: "postalCode",
    label: "fieldPostalCode",
    type: "text",
    inputMode: "numeric",
    pattern: "[0-9]{5}",
  },
  {
    name: "additionalNumber",
    label: "fieldAdditionalNumber",
    type: "text",
    inputMode: "numeric",
    pattern: "[0-9]{4}",
  },
  {
    name: "mobile",
    label: "fieldMobile",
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
  lang: Lang = "ar",
): PageContent {
  if (priced.lines.length === 0) {
    return {
      title: word(lang, "checkout"),
      body: [
        `<h1>${word(lang, "checkout")}</h1>`,
        `<p>${word(lang, "emptyCheckout")}</p>`,
        `<p><a class="button" href="/">${word(lang, "keepShopping")}</a></p>`,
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
    title: word(lang, "checkout"),
    body: [
      `<h1>${word(lang, "checkout")}</h1>`,
      '<div class="checkout-layout">',
      renderOrderSummary(priced, vatHalalas, variants, bugs, lang),
      renderAcceptedPayments(bugs, lang),
      '<section class="address-section" aria-labelledby="address-heading">',
      `<h2 id="address-heading">${word(lang, "deliveryAddress")}</h2>`,
      errorBox,
      '<form method="post" action="/payment">',
      '<div class="form-grid">',
      ADDRESS_INPUTS.map((input) => renderField(input, form, patternFor(input, bugs), lang)).join(
        "",
      ),
      "</div>",
      `<p><button type="submit">${word(lang, "continueButton")}</button></p>`,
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

function renderField(
  input: AddressInput,
  form: AddressForm,
  pattern: string | undefined,
  lang: Lang,
): string {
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
  return `<label class="field"><span>${escapeHtml(word(lang, input.label))}</span><input ${attributes.join(" ")}></label>`;
}

/** What the store says it accepts, as a plain list: nothing here can be chosen or paid with. */
function renderAcceptedPayments(bugs: readonly string[], lang: Lang): string {
  const items = acceptedMethods(bugs)
    .map((method) => `<li>${escapeHtml(method.label)}</li>`)
    .join("");
  return [
    '<section class="accepted-payments-section" aria-labelledby="accepted-payments-heading">',
    `<h2 id="accepted-payments-heading">${word(lang, "acceptedPayments")}</h2>`,
    `<ul class="accepted-payments">${items}</ul>`,
    "</section>",
  ].join("");
}
