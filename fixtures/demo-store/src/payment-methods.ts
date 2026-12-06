export const PAYMENT_METHODS = [
  { id: "mada", label: "مدى" },
  { id: "apple-pay", label: "Apple Pay" },
  { id: "tabby", label: "تابي (Tabby)" },
  { id: "tamara", label: "تمارا (Tamara)" },
  { id: "cod", label: "الدفع عند الاستلام" },
  { id: "card", label: "بطاقة ائتمان (بيئة تجريبية)" },
] as const;

export type PaymentMethod = (typeof PAYMENT_METHODS)[number];
export type PaymentMethodId = PaymentMethod["id"];

export function findPaymentMethod(id: string): PaymentMethod | undefined {
  return PAYMENT_METHODS.find((method) => method.id === id);
}

/** The methods the store offers: a planted bug takes one of them away. */
export function offeredMethods(bugs: readonly string[]): readonly PaymentMethod[] {
  return PAYMENT_METHODS.filter((method) => !(method.id === "mada" && bugs.includes("no-mada")));
}

/** The methods the checkout page says it accepts, as words; the card test method is not among them. */
export function acceptedMethods(bugs: readonly string[]): readonly PaymentMethod[] {
  return offeredMethods(bugs).filter((method) => method.id !== "card");
}
