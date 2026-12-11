import type {
  ParamValue,
  RawEvent,
  RawParamValue,
  TrackingEndpoint,
  TrackingParser,
  TrackingRequestInput,
} from "../types.js";

const UNSAFE_KEYS = new Set(["__proto__", "constructor", "prototype"]);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function toScalar(value: unknown): ParamValue | null {
  if (typeof value === "string") return value;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "boolean") return String(value);
  return null;
}

function toPrice(value: unknown): ParamValue | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (trimmed.length === 0) return null;
    const numeric = Number(trimmed);
    return Number.isFinite(numeric) ? numeric : value;
  }
  return null;
}

function toParamValue(value: unknown): RawParamValue | null {
  const scalar = toScalar(value);
  if (scalar !== null) return scalar;
  if (Array.isArray(value)) {
    const scalars = value.map(toScalar).filter((item): item is ParamValue => item !== null);
    return scalars.length > 0 ? scalars.map(String).join(",") : null;
  }
  return null;
}

function buildEvent(entries: Iterable<readonly [string, unknown]>): RawEvent | null {
  let name: string | null = null;
  const params: Record<string, RawParamValue> = {};

  for (const [key, value] of entries) {
    if (UNSAFE_KEYS.has(key)) continue;
    if (key === "ev") {
      if (typeof value === "string" && value.trim().length > 0) {
        name = value;
      }
      continue;
    }
    if (key === "e_pr") {
      const price = toPrice(value);
      if (price !== null) params.price = price;
      continue;
    }
    if (key === "e_cur") {
      const currency = toScalar(value);
      if (currency !== null) params.currency = currency;
      continue;
    }
    const converted = toParamValue(value);
    if (converted !== null) {
      params[key] = converted;
    }
  }

  return name === null ? null : { name, params };
}

function parseFormText(text: string): RawEvent | null {
  if (!text.includes("=")) return null;
  const search = new URLSearchParams(text);
  return buildEvent(search.entries());
}

function parseJsonBody(text: string): readonly RawEvent[] | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }

  if (Array.isArray(parsed)) {
    const events: RawEvent[] = [];
    for (const item of parsed) {
      if (isPlainObject(item)) {
        const event = buildEvent(Object.entries(item));
        if (event) events.push(event);
      } else if (typeof item === "string") {
        const event = parseFormText(item);
        if (event) events.push(event);
      }
    }
    return events;
  }

  if (isPlainObject(parsed)) {
    const event = buildEvent(Object.entries(parsed));
    return event ? [event] : [];
  }

  return [];
}

/**
 * Snap Pixel parser (research 4). Accepts either a URL-encoded form body (or URL query on GET)
 * or a JSON list of requests, each naming its event in `ev`. Maps `e_pr` to a numeric `price` and
 * `e_cur` to `currency`, and keeps other `e_*` and identifying fields (`u_hem`, `u_hpn`, etc.)
 * by their own names.
 */
export const parseSnap: TrackingParser = (
  request: TrackingRequestInput,
  _endpoint: TrackingEndpoint,
): readonly RawEvent[] => {
  try {
    const body = request.body?.trim() ?? "";

    if (body.length > 0) {
      const wantsJson =
        (request.contentType?.toLowerCase().includes("json") ?? false) ||
        body.startsWith("[") ||
        body.startsWith("{");

      if (wantsJson) {
        return parseJsonBody(body) ?? [];
      }

      const formEvent = parseFormText(body);
      return formEvent ? [formEvent] : [];
    }

    const url = new URL(request.url);
    const queryEvent = buildEvent(url.searchParams.entries());
    return queryEvent ? [queryEvent] : [];
  } catch {
    return [];
  }
};
