import type {
  ParamValue,
  RawEvent,
  RawParamValue,
  TrackingParser,
  TrackingRequestInput,
} from "../types.js";

/**
 * The Meta Pixel request (`facebook.com/tr`), from research 3. The event is an image GET with its
 * fields in the query; a long one is posted as a form instead, urlencoded or multipart. One request
 * is one event. `cd[x]` is the parameter `x`; `ud[...]` keeps its bracketed name, and the
 * identifying check (identifying.ts) names it later. The parser never throws.
 */

/** The `cd[...]` fields the pixel sends as numbers; a numeric text becomes a number. */
const NUMERIC_CD: ReadonlySet<string> = new Set(["value", "num_items"]);

const CD_FIELD = /^cd\[(.+)\]$/;

/** The boundary a multipart body is split on, from its content type. */
function boundaryOf(contentType: string | null): string | undefined {
  const match = /boundary=(?:"([^"]+)"|([^;\s]+))/i.exec(contentType ?? "");
  return match?.[1] ?? match?.[2];
}

/** The fields of a multipart form body: each part with a `name` header and its value. */
function multipartFields(body: string, boundary: string): Map<string, string> {
  const fields = new Map<string, string>();
  for (const part of body.split(`--${boundary}`)) {
    const gap = /\r?\n\r?\n/.exec(part);
    if (!gap) continue;
    const name = /\bname="([^"]*)"/i.exec(part.slice(0, gap.index))?.[1];
    if (name === undefined) continue;
    fields.set(name, part.slice(gap.index + gap[0].length).replace(/\r?\n$/, ""));
  }
  return fields;
}

/** The fields of a request body: a multipart form when its type says so, else urlencoded. */
function bodyFields(body: string, contentType: string | null): Map<string, string> {
  const boundary = /multipart\/form-data/i.test(contentType ?? "")
    ? boundaryOf(contentType)
    : undefined;
  if (boundary) return multipartFields(body, boundary);
  return new Map(new URLSearchParams(body));
}

/**
 * `cd[contents]` as a list of objects when the JSON is an array of objects, keeping each object's
 * scalar fields; any other JSON, or text that is not JSON, stays text.
 */
function contentsOf(text: string): ParamValue | readonly Record<string, ParamValue>[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return text;
  }
  if (!Array.isArray(parsed)) return text;
  const objects: Record<string, ParamValue>[] = [];
  for (const entry of parsed) {
    if (typeof entry !== "object" || entry === null || Array.isArray(entry)) return text;
    const kept: Record<string, ParamValue> = {};
    for (const [key, value] of Object.entries(entry)) {
      if (typeof value === "string" || typeof value === "number") kept[key] = value;
    }
    objects.push(kept);
  }
  return objects;
}

function readMeta(request: TrackingRequestInput): RawEvent[] {
  const fields = new Map(new URL(request.url).searchParams);
  if (request.body !== null) {
    for (const [key, value] of bodyFields(request.body, request.contentType))
      fields.set(key, value);
  }
  const name = fields.get("ev");
  if (!name) return [];
  const params: Record<string, RawParamValue> = {};
  for (const [key, value] of fields) {
    if (key === "ev") continue;
    const cd = CD_FIELD.exec(key);
    if (!cd) {
      params[key] = value;
    } else if (cd[1] === "contents") {
      params.contents = contentsOf(value);
    } else {
      const field = cd[1] ?? key;
      const numeric = Number(value);
      params[field] =
        NUMERIC_CD.has(field) && value.trim() !== "" && Number.isFinite(numeric) ? numeric : value;
    }
  }
  // The pixel id names the account the event went to (T035).
  const pixel = fields.get("id");
  return [{ name, params, ...(pixel === undefined || pixel === "" ? {} : { account: pixel }) }];
}

/** The Meta Pixel parser. A request without an `ev` field, or one that cannot be read, gives an empty list. */
export const parseMeta: TrackingParser = (request) => {
  try {
    return readMeta(request);
  } catch {
    // readMeta is written not to throw on any input; this keeps the contract when it does not.
    return [];
  }
};
