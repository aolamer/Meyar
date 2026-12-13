export const PAYMENT_METHODS = [
  { id: "mada", label: "مدى" },
  { id: "apple-pay", label: "Apple Pay" },
  { id: "tabby", label: "تابي (Tabby)" },
  { id: "tamara", label: "تمارا (Tamara)" },
  { id: "cod", label: "الدفع عند الاستلام" },
  { id: "card", label: "بطاقة ائتمان (بيئة تجريبية)" },
] as const;

/** Offered by a sandbox store only (T108): store credit of the test account, and a gift card. */
export const SANDBOX_PAYMENT_METHODS = [
  { id: "store-credit", label: "رصيد المتجر" },
  { id: "gift-card", label: "بطاقة هدايا" },
] as const;

export type PaymentMethod = (typeof PAYMENT_METHODS)[number];
export type SandboxPaymentMethod = (typeof SANDBOX_PAYMENT_METHODS)[number];
export type PaymentMethodId = PaymentMethod["id"] | SandboxPaymentMethod["id"];

export function findPaymentMethod(id: string): PaymentMethod | undefined {
  return PAYMENT_METHODS.find((method) => method.id === id);
}

export function findSandboxMethod(id: string): SandboxPaymentMethod | undefined {
  return SANDBOX_PAYMENT_METHODS.find((method) => method.id === id);
}

/** The label of any method, the sandbox's included, for a page that shows an order. */
export function findAnyMethod(id: string): { readonly label: string } | undefined {
  return findPaymentMethod(id) ?? findSandboxMethod(id);
}

/** The methods the store offers: a planted bug takes one of them away. */
export function offeredMethods(bugs: readonly string[]): readonly PaymentMethod[] {
  return PAYMENT_METHODS.filter((method) => !(method.id === "mada" && bugs.includes("no-mada")));
}

/** The methods the checkout page says it accepts, as words; the card test method is not among them. */
export function acceptedMethods(bugs: readonly string[]): readonly PaymentMethod[] {
  return offeredMethods(bugs).filter((method) => method.id !== "card");
}
