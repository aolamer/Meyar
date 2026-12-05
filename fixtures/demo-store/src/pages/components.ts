import { MAX_QUANTITY, type PricedCart } from "../cart.js";
import { escapeHtml } from "../html.js";
import { formatSar } from "../money.js";

export function renderQuantitySelect(id: string, selected: number): string {
  const options: string[] = [];
  for (let quantity = 1; quantity <= MAX_QUANTITY; quantity += 1) {
    const mark = quantity === selected ? " selected" : "";
    options.push(`<option value="${quantity}"${mark}>${quantity}</option>`);
  }
  return `<select id="${escapeHtml(id)}" name="quantity">${options.join("")}</select>`;
}

export function renderOrderSummary(priced: PricedCart, vatHalalas: number): string {
  const rows = [
    ...priced.lines.map((line) =>
      summaryRow(`${line.product.name} × ${line.quantity}`, line.lineHalalas),
    ),
    summaryRow("الشحن", priced.shippingHalalas),
    summaryRow("ضريبة القيمة المضافة (15%) مشمولة", vatHalalas),
    summaryRow("الإجمالي", priced.totalHalalas),
  ];
  return [
    '<section class="order-summary" aria-labelledby="order-summary-heading">',
    '<h2 id="order-summary-heading">ملخص الطلب</h2>',
    `<dl class="summary">${rows.join("")}</dl>`,
    "</section>",
  ].join("");
}

function summaryRow(label: string, halalas: number): string {
  return `<div class="summary-row"><dt>${escapeHtml(label)}</dt><dd>${formatSar(halalas)}</dd></div>`;
}
