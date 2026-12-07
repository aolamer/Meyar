import type { AddressFieldName, AddressForm } from "../address.js";
import { validateAddress } from "../address.js";
import { ADDRESS_INPUTS, patternFor } from "../pages/checkout.js";
import { type ApiContext, ApiError, readJsonBody, requireObject, requireString } from "./common.js";

type CheckedField = "buildingNumber" | "postalCode" | "additionalNumber";
const CHECKED_FIELDS: readonly CheckedField[] = [
  "buildingNumber",
  "postalCode",
  "additionalNumber",
];

/** A form in which every field is valid, so that one field at a time can be spoilt. */
const VALID_FORM: AddressForm = {
  fullName: "محمد علي",
  buildingNumber: "1234",
  street: "شارع الملك فهد",
  district: "الملز",
  city: "الرياض",
  postalCode: "12345",
  additionalNumber: "6789",
  mobile: "0501234567",
};

/** The message the store already gives for a field: the one error validateAddress gives for a bad value. */
function messageFor(field: AddressFieldName, bugs: readonly string[]): string | null {
  // The vague-error bug replaces the phone field's message with a code that says nothing, as on the web page.
  if (field === "mobile" && bugs.includes("vague-error")) {
    return "Error 17";
  }
  const errors = validateAddress({ ...VALID_FORM, [field]: "x" });
  return errors[0] ?? null;
}

/** The field's format as the checkout page states it, with the same bug changes applied. */
function accepts(name: AddressFieldName, value: string, bugs: readonly string[]): boolean {
  const input = ADDRESS_INPUTS.find((candidate) => candidate.name === name);
  const pattern = input === undefined ? undefined : patternFor(input, bugs);
  return pattern === undefined || new RegExp(`^(?:${pattern})$`).test(value);
}

export async function postValidateMobile(context: ApiContext): Promise<unknown> {
  const body = requireObject(await readJsonBody(context.request));
  const value = requireString(body.value);
  // Spaces and hyphens are not part of the number, as the store's own check reads it.
  const valid = accepts("mobile", value.replace(/[\s-]/g, ""), context.switches.bugs);
  return { valid, message: valid ? null : messageFor("mobile", context.switches.bugs) };
}

export async function postValidateAddress(context: ApiContext): Promise<unknown> {
  const body = requireObject(await readJsonBody(context.request));
  const { field } = body;
  if (typeof field !== "string" || !CHECKED_FIELDS.some((name) => name === field)) {
    throw new ApiError(400, "bad_request");
  }
  const value = requireString(body.value);
  const name = field as CheckedField;
  const valid = accepts(name, value, context.switches.bugs);
  return { valid, message: valid ? null : messageFor(name, context.switches.bugs) };
}
