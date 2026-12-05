export const VAT_PERCENT = 15;
export const SHIPPING_HALALAS = 2500;
export const FREE_SHIPPING_FROM_HALALAS = 20000;

export function formatSar(halalas: number): string {
  const riyals = Math.floor(halalas / 100);
  const fraction = String(halalas % 100).padStart(2, "0");
  return `${riyals}.${fraction} ر.س`;
}

// Prices include VAT, so the VAT in an amount is amount × 15 / 115. Halalas are whole numbers
// and the division never lands exactly on half a halala, so the rounding is unambiguous.
export function vatIncludedHalalas(totalHalalas: number): number {
  return Math.round((totalHalalas * VAT_PERCENT) / (100 + VAT_PERCENT));
}

// The wrong-vat bug takes fifteen per cent of the total instead of 15 / 115 of it.
export function wrongVatHalalas(totalHalalas: number): number {
  return Math.round((totalHalalas * VAT_PERCENT) / 100);
}
