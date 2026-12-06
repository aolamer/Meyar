import type { PricedCart } from "./cart.js";
import { VAT_PERCENT, vatIncludedHalalas, wrongVatHalalas } from "./money.js";
import type { Switches } from "./switches.js";

export interface CheckoutView {
  /** The cart as the checkout page shows it: the total may differ from the real one. */
  readonly priced: PricedCart;
  /** The VAT line, or null when the page shows none. */
  readonly vat: number | null;
}

/** What the checkout and payment pages display. The order itself is always recorded at the real total. */
export function checkoutView(priced: PricedCart, switches: Switches): CheckoutView {
  const { bugs } = switches;
  if (bugs.includes("no-vat-line")) {
    return { priced, vat: null };
  }
  if (bugs.includes("vat-on-top")) {
    // The prices stay as they are and the total adds 15% on top, with a VAT line to match it.
    const total = Math.round((priced.totalHalalas * (100 + VAT_PERCENT)) / 100);
    return { priced: { ...priced, totalHalalas: total }, vat: vatIncludedHalalas(total) };
  }
  if (bugs.includes("wrong-totals")) {
    // The total shown is five riyals more than the lines add up to; the VAT line follows it.
    const total = priced.totalHalalas + 500;
    return { priced: { ...priced, totalHalalas: total }, vat: vatIncludedHalalas(total) };
  }
  if (bugs.includes("wrong-vat")) {
    return { priced, vat: wrongVatHalalas(priced.totalHalalas) };
  }
  return { priced, vat: priced.vatHalalas };
}
