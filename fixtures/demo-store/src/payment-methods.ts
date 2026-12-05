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
