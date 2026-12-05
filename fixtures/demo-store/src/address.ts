export const ADDRESS_FIELD_NAMES = [
  "fullName",
  "buildingNumber",
  "street",
  "district",
  "city",
  "postalCode",
  "additionalNumber",
  "mobile",
] as const;

export type AddressFieldName = (typeof ADDRESS_FIELD_NAMES)[number];
export type AddressForm = Record<AddressFieldName, string>;

export const EMPTY_ADDRESS: AddressForm = {
  fullName: "",
  buildingNumber: "",
  street: "",
  district: "",
  city: "",
  postalCode: "",
  additionalNumber: "",
  mobile: "",
};

export function readAddressForm(params: URLSearchParams): AddressForm {
  const form = { ...EMPTY_ADDRESS };
  for (const name of ADDRESS_FIELD_NAMES) {
    form[name] = (params.get(name) ?? "").trim();
  }
  return form;
}

export function validateAddress(form: AddressForm): string[] {
  const errors: string[] = [];
  if (form.fullName === "") {
    errors.push("أدخل الاسم الكامل.");
  }
  if (!/^\d{4}$/.test(form.buildingNumber)) {
    errors.push("رقم المبنى يتكون من 4 أرقام.");
  }
  if (form.street === "") {
    errors.push("أدخل اسم الشارع.");
  }
  if (form.district === "") {
    errors.push("أدخل اسم الحي.");
  }
  if (form.city === "") {
    errors.push("أدخل اسم المدينة.");
  }
  if (!/^\d{5}$/.test(form.postalCode)) {
    errors.push("الرمز البريدي يتكون من 5 أرقام.");
  }
  if (!/^\d{4}$/.test(form.additionalNumber)) {
    errors.push("الرقم الإضافي يتكون من 4 أرقام.");
  }
  if (!isSaudiMobile(form.mobile)) {
    errors.push("أدخل رقم جوال سعودي صحيحًا، مثل 05XXXXXXXX أو +9665XXXXXXXX.");
  }
  return errors;
}

export function isSaudiMobile(value: string): boolean {
  return /^(\+966|00966|966|0)5\d{8}$/.test(value.replace(/[\s-]/g, ""));
}
