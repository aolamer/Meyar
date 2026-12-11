import type { ParamValue, RawParamValue, SplitParams } from "./types.js";

/** The longest text value kept of a planned parameter. */
export const MAX_VALUE_LENGTH = 200;

/**
 * The engine's own identifying names (contracts/pack-tracking.md). A pack's `identifying` list is
 * added to these and can never remove one, as a pack may add safety words and never remove them.
 */
export const BUILT_IN_IDENTIFYING: readonly string[] = [
  "cid",
  "uid",
  "_fid",
  "em",
  "email",
  "ph",
  "phone_number",
  "fn",
  "ln",
  "external_id",
  "sha256_email_address",
  "sha256_phone_number",
  "address.*",
  "ud[*]",
  "fbp",
  "fbc",
  "udff[*]",
  "context.user.*",
  "u_hem",
  "u_hpn",
  "u_scsid",
  "client_dedup_id",
  "gclid",
  "user_id",
];

/** The built-in list with a pack's names added; never shorter than the built-in list. */
export function identifyingNames(packNames: readonly string[] = []): readonly string[] {
  return [...new Set([...BUILT_IN_IDENTIFYING, ...packNames])];
}

/**
 * A `*` in a name matches any run of characters (`address.*`, `ud[*]`); a name with no `*` must be
 * equal. One `*` per name.
 */
export function isIdentifying(name: string, identifying: readonly string[]): boolean {
  for (const pattern of identifying) {
    const star = pattern.indexOf("*");
    if (star < 0) {
      if (name === pattern) return true;
      continue;
    }
    const head = pattern.slice(0, star);
    const tail = pattern.slice(star + 1);
    if (name.length >= head.length + tail.length && name.startsWith(head) && name.endsWith(tail)) {
      return true;
    }
  }
  return false;
}

function cut(value: ParamValue): ParamValue {
  return typeof value === "string" && value.length > MAX_VALUE_LENGTH
    ? value.slice(0, MAX_VALUE_LENGTH)
    : value;
}

function cutValue(value: RawParamValue): RawParamValue {
  if (!Array.isArray(value)) return cut(value as ParamValue);
  return (value as readonly Readonly<Record<string, ParamValue>>[]).map((item) => {
    const kept: Record<string, ParamValue> = {};
    for (const [key, inner] of Object.entries(item)) kept[key] = cut(inner);
    return kept;
  });
}

/**
 * Keep only what a plan asks for. Planned, non-identifying parameters keep their value (text cut
 * to 200 characters); identifying ones keep only their name, even when planned; every other name
 * is kept without its value. Values of anything not planned are dropped here and never returned.
 */
export function splitParams(
  raw: Readonly<Record<string, RawParamValue>>,
  planned: readonly string[],
  identifying: readonly string[],
): SplitParams {
  const wanted = new Set(planned);
  const params: Record<string, RawParamValue> = {};
  const present: string[] = [];
  const otherNames: string[] = [];
  for (const [name, value] of Object.entries(raw)) {
    if (isIdentifying(name, identifying)) present.push(name);
    else if (wanted.has(name)) params[name] = cutValue(value);
    else otherNames.push(name);
  }
  return { params, identifying: present.sort(), otherNames: otherNames.sort() };
}
