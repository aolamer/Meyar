import { MAX_QUANTITY, type PricedCart } from "../cart.js";
import { escapeHtml } from "../html.js";
import { formatSar } from "../money.js";
import type { VariantId } from "../switches.js";

export function renderQuantitySelect(id: string, selected: number): string {
  const options: string[] = [];
  for (let quantity = 1; quantity <= MAX_QUANTITY; quantity += 1) {
    const mark = quantity === selected ? " selected" : "";
    options.push(`<option value="${quantity}"${mark}>${quantity}</option>`);
  }
  return `<select id="${escapeHtml(id)}" name="quantity">${options.join("")}</select>`;
}

export function renderOrderSummary(
  priced: PricedCart,
  vatHalalas: number | null,
  variants: readonly VariantId[] = [],
  bugs: readonly string[] = [],
): string {
  // The untranslated-label bug leaves the shipping label in English on an Arabic page.
  const shippingLabel = bugs.includes("untranslated-label") ? "Delivery fee" : "الشحن";
  // `kind` is a stable class on the row: item rows and the shipping row can be told apart by CSS.
  const rows: SummaryRow[] = [
    ...priced.lines.map(
      (line): SummaryRow => ({
        label: `${line.product.name} × ${line.quantity}`,
        value: formatSar(line.lineHalalas),
        kind: "line-item",
      }),
    ),
    { label: shippingLabel, value: formatSar(priced.shippingHalalas), kind: "shipping" },
  ];
  if (variants.includes("look-alike")) {
    // A row that looks like the VAT row and is not it: the part of the shipping charge that is tax.
    rows.push({
      label: "ضريبة الشحن (جزء من الشحن)",
      value: formatSar(Math.round((priced.shippingHalalas * 15) / 115)),
      kind: "shipping-tax",
    });
    // A second look-alike above the VAT row: the seller's tax registration number, not a VAT amount.
    rows.push({
      label: "الرقم الضريبي",
      value: "300000000000003",
      kind: "vat-number",
    });
  }
  // The no-vat-line bug passes null: the order summary has no VAT row at all.
  if (vatHalalas !== null) {
    rows.push({
      label: "ضريبة القيمة المضافة (15%) مشمولة",
      value: formatSar(vatHalalas),
      kind: "vat",
    });
  }
  rows.push({ label: "الإجمالي", value: formatSar(priced.totalHalalas), kind: "total" });

  if (variants.includes("redesign")) {
    // The same content in different markup: no dl, other class names and element types.
    const items = rows
      .map(
        ({ label, value, kind }) =>
          `<li class="totals__line ${kind}"><span class="totals__name">${escapeHtml(label)}</span><strong class="totals__amount">${escapeHtml(value)}</strong></li>`,
      )
      .join("");
    return [
      '<section class="order-summary" aria-labelledby="order-summary-heading">',
      '<h2 id="order-summary-heading">ملخص الطلب</h2>',
      `<ul class="totals">${items}</ul>`,
      "</section>",
    ].join("");
  }
  return [
    '<section class="order-summary" aria-labelledby="order-summary-heading">',
    '<h2 id="order-summary-heading">ملخص الطلب</h2>',
    `<dl class="summary">${rows.map(summaryRow).join("")}</dl>`,
    "</section>",
  ].join("");
}

interface SummaryRow {
  readonly label: string;
  readonly value: string;
  readonly kind: "line-item" | "shipping" | "shipping-tax" | "vat-number" | "vat" | "total";
}

function summaryRow({ label, value, kind }: SummaryRow): string {
  return `<div class="summary-row ${kind}"><dt>${escapeHtml(label)}</dt><dd>${escapeHtml(value)}</dd></div>`;
}
