import type {
  ConsentSignal,
  ParamValue,
  RawEvent,
  RawParamValue,
  TrackingParser,
  TrackingRequestInput,
} from "../types.js";

/**
 * The GA4 collect request (`/g/collect`), from research 2. A request carries one event in its query,
 * or several in its body, one line per event; the fields shared by the lines stay in the query.
 * The parser decodes every parameter and never throws: a request it cannot read gives an empty list.
 */

/** GA4 item fields by the two-letter code the request uses. A code not listed keeps its code. */
const ITEM_FIELDS: ReadonlyMap<string, string> = new Map([
  ["id", "item_id"],
  ["nm", "item_name"],
  ["br", "item_brand"],
  ["va", "item_variant"],
  ["ca", "item_category"],
  ["c2", "item_category2"],
  ["c3", "item_category3"],
  ["c4", "item_category4"],
  ["c5", "item_category5"],
  ["pr", "price"],
  ["qt", "quantity"],
  ["cp", "coupon"],
  ["ds", "discount"],
  ["li", "item_list_id"],
  ["ln", "item_list_name"],
  ["lp", "index"],
  ["pi", "promotion_id"],
  ["pn", "promotion_name"],
  ["cn", "creative_name"],
  ["cs", "creative_slot"],
]);

const NUMERIC_ITEM_CODES: ReadonlySet<string> = new Set(["pr", "qt"]);

/** The custom product fields, in the order Google numbers them: `k0` to `k9`, then `kA` to `kQ` (27 pairs). */
const CUSTOM_INDICES = "0123456789ABCDEFGHIJKLMNOPQ";
const MAX_CUSTOM_PAIRS = 27;
const MAX_CUSTOM_NAME = 40;
const MAX_CUSTOM_VALUE = 100;

/**
 * GA4's short parameter names, as the request sends them, and the documented name each one is given
 * (FR-048). A plan writes either form, and propose.ts writes the documented one.
 */
export const GA4_DOCUMENTED_NAMES: ReadonlyMap<string, string> = new Map([
  ["dl", "page_location"],
  ["dt", "page_title"],
  ["dr", "page_referrer"],
  ["ul", "language"],
  ["sr", "screen_resolution"],
  ["sid", "ga_session_id"],
  ["sct", "ga_session_number"],
  ["_et", "engagement_time_msec"],
  ["cu", "currency"],
]);

/** A short event code whose value is a number (`_et`); the others keep their text. */
const NUMERIC_EVENT_CODES: ReadonlySet<string> = new Set(["_et"]);

/** The fields that belong to one event, so a body line's events do not inherit them from the query. */
const EVENT_FIELD = /^(en|ep\.|epn\.|up\.|upn\.|pr[0-9]+$)/;

/** A map of the fields of one query string or body line; a repeated field keeps its last value. */
function fieldsOf(text: string): Map<string, string> {
  const fields = new Map<string, string>();
  for (const [key, value] of new URLSearchParams(text)) fields.set(key, value);
  return fields;
}

/** A number when the text is one, else the text itself, so a bad value never drops the field. */
function numberOr(text: string): ParamValue {
  const value = Number(text);
  return text.trim() !== "" && Number.isFinite(value) ? value : text;
}

/**
 * The fields of one `prN` value, split as Google writes them: a single `~` ends a field and a doubled
 * `~~` is one `~` inside a value (research 19).
 */
function piecesOf(text: string): string[] {
  const pieces: string[] = [];
  let current = "";
  for (let index = 0; index < text.length; index += 1) {
    if (text.charAt(index) !== "~") {
      current += text.charAt(index);
    } else if (text.charAt(index + 1) === "~") {
      current += "~";
      index += 1;
    } else {
      pieces.push(current);
      current = "";
    }
  }
  pieces.push(current);
  return pieces;
}

/**
 * The GA4 item object of one `prN` value. A custom field is a `k` and a `v` with the same index: its
 * name is the `k` text, its value the `v` text. A half pair is dropped, and so is a name that is a
 * documented field or that an object already has, such as `__proto__` (it must not reach a prototype).
 */
function readItem(text: string): Record<string, ParamValue> {
  const fields = new Map<string, ParamValue>();
  const names = new Map<string, string>();
  const values = new Map<string, string>();
  for (const piece of piecesOf(text)) {
    if (piece === "") continue;
    const code = piece.slice(0, 2);
    const value = piece.slice(2);
    const index = code.charAt(1);
    const custom = code.length === 2 && CUSTOM_INDICES.includes(index);
    if (custom && code.charAt(0) === "k") names.set(index, value);
    else if (custom && code.charAt(0) === "v") values.set(index, value);
    else {
      const name = ITEM_FIELDS.get(code) ?? code;
      fields.set(name, NUMERIC_ITEM_CODES.has(code) ? numberOr(value) : value);
    }
  }
  const documented = new Set(ITEM_FIELDS.values());
  let pairs = 0;
  for (const index of CUSTOM_INDICES) {
    const name = names.get(index);
    const value = values.get(index);
    if (name === undefined || value === undefined || pairs === MAX_CUSTOM_PAIRS) continue;
    const key = name.slice(0, MAX_CUSTOM_NAME);
    if (key === "" || documented.has(key) || key in Object.prototype) continue;
    pairs += 1;
    fields.set(key, value.slice(0, MAX_CUSTOM_VALUE));
  }
  return Object.fromEntries(fields);
}

/** The consent state from `gcs`: `G1` then the ad_storage and analytics_storage digits (research 2). */
function consentOf(gcs: string): ConsentSignal {
  if (!gcs.startsWith("G1")) return "unknown";
  const analytics = gcs.charAt(3);
  if (analytics === "1") return "granted";
  if (analytics === "0") return "denied";
  return "unknown";
}

/** One event from the merged fields, or nothing when the fields name no event. */
function eventOf(fields: ReadonlyMap<string, string>): RawEvent | undefined {
  const name = fields.get("en");
  if (!name) return undefined;
  const params: Record<string, RawParamValue> = {};
  const items = new Map<number, Record<string, ParamValue>>();
  // A short name gives its documented name only where the event sets that name itself (ep. or epn.).
  const shortNames = new Map<string, ParamValue>();
  const explicit = new Set<string>();
  for (const [key, value] of fields) {
    if (key === "en") continue;
    if (key.startsWith("ep.")) {
      params[key.slice(3)] = value;
      explicit.add(key.slice(3));
    } else if (key.startsWith("epn.")) {
      params[key.slice(4)] = numberOr(value);
      explicit.add(key.slice(4));
    } else if (key.startsWith("up.")) params[`user.${key.slice(3)}`] = value;
    else if (key.startsWith("upn.")) params[`user.${key.slice(4)}`] = numberOr(value);
    else if (key === "cu") params.currency = value;
    else if (/^pr[0-9]+$/.test(key)) items.set(Number(key.slice(2)), readItem(value));
    else if (GA4_DOCUMENTED_NAMES.has(key)) {
      const documented = GA4_DOCUMENTED_NAMES.get(key) ?? key;
      shortNames.set(documented, NUMERIC_EVENT_CODES.has(key) ? numberOr(value) : value);
    } else params[key] = value;
  }
  for (const [name, value] of shortNames) {
    if (!explicit.has(name)) params[name] = value;
  }
  if (items.size > 0) {
    params.items = [...items.entries()].sort((a, b) => a[0] - b[0]).map(([, item]) => item);
  }
  const gcs = fields.get("gcs");
  // The query's measurement id names the account the event went to (T035); a batch shares it.
  const tid = fields.get("tid");
  return {
    name,
    params,
    ...(gcs === undefined ? {} : { consentSignal: consentOf(gcs) }),
    ...(tid === undefined || tid === "" ? {} : { account: tid }),
  };
}

function readGa4(request: TrackingRequestInput): RawEvent[] {
  const query = fieldsOf(new URL(request.url).search);
  const lines = (request.body ?? "")
    .split(/\r?\n/)
    .filter((line) => line.trim() !== "")
    .map(fieldsOf)
    .filter((line) => line.has("en"));
  if (lines.length === 0) {
    const single = eventOf(query);
    return single ? [single] : [];
  }
  const shared = [...query].filter(([key]) => !EVENT_FIELD.test(key));
  const events: RawEvent[] = [];
  for (const line of lines) {
    const event = eventOf(new Map([...shared, ...line]));
    if (event) events.push(event);
  }
  return events;
}

/** The GA4 parser. A request that is not a GA4 collect hit, or cannot be read, gives an empty list. */
export const parseGa4: TrackingParser = (request) => {
  try {
    return readGa4(request);
  } catch {
    // readGa4 is written not to throw on any input; this keeps the contract when it does not.
    return [];
  }
};
