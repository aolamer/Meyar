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
  vatHalalas: number,
  variants: readonly VariantId[] = [],
): string {
  const rows: [string, number][] = [
    ...priced.lines.map((line): [string, number] => [
      `${line.product.name} × ${line.quantity}`,
      line.lineHalalas,
    ]),
    ["الشحن", priced.shippingHalalas],
  ];
  if (variants.includes("look-alike")) {
    // A row that looks like the VAT row and is not it: the part of the shipping charge that is tax.
    rows.push(["ضريبة الشحن (جزء من الشحن)", Math.round((priced.shippingHalalas * 15) / 115)]);
  }
  rows.push(["ضريبة القيمة المضافة (15%) مشمولة", vatHalalas], ["الإجمالي", priced.totalHalalas]);

  if (variants.includes("redesign")) {
    // The same content in different markup: no dl, other class names and element types.
    const items = rows
      .map(
        ([label, halalas]) =>
          `<li class="totals__line"><span class="totals__name">${escapeHtml(label)}</span><strong class="totals__amount">${formatSar(halalas)}</strong></li>`,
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
    `<dl class="summary">${rows.map(([label, halalas]) => summaryRow(label, halalas)).join("")}</dl>`,
    "</section>",
  ].join("");
}

function summaryRow(label: string, halalas: number): string {
  return `<div class="summary-row"><dt>${escapeHtml(label)}</dt><dd>${formatSar(halalas)}</dd></div>`;
}
