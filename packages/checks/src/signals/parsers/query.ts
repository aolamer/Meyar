import type {
  ParamValue,
  RawEvent,
  RawParamValue,
  TrackingEndpoint,
  TrackingParser,
  TrackingRequestInput,
} from "../types.js";

/** Bodies larger than 64 kB are treated as unreadable (T011). */
export const MAX_QUERY_BODY_BYTES = 64 * 1024;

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

function toItems(value: readonly unknown[]): readonly Readonly<Record<string, ParamValue>>[] {
  const items: Record<string, ParamValue>[] = [];
  for (const entry of value) {
    if (!isPlainObject(entry)) continue;
    const item: Record<string, ParamValue> = {};
    for (const [k, v] of Object.entries(entry)) {
      if (UNSAFE_KEYS.has(k)) continue;
      const scalar = toScalar(v);
      if (scalar !== null) item[k] = scalar;
    }
    items.push(item);
  }
  return items;
}

function toParamValue(value: unknown): RawParamValue | null {
  const scalar = toScalar(value);
  if (scalar !== null) return scalar;
  if (Array.isArray(value)) {
    if (value.length === 0) return [];
    if (value.some((entry) => isPlainObject(entry))) {
      return toItems(value);
    }
    const scalars = value.map(toScalar).filter((item): item is ParamValue => item !== null);
    return scalars.length > 0 ? scalars.map(String).join(",") : null;
  }
  return null;
}

function getByDotPath(root: Record<string, unknown>, dotPath: string): unknown {
  const segments = dotPath.split(".");
  let current: unknown = root;
  for (const segment of segments) {
    if (segment.length === 0 || UNSAFE_KEYS.has(segment)) return undefined;
    if (!isPlainObject(current) || !Object.hasOwn(current, segment)) return undefined;
    current = current[segment];
  }
  return current;
}

function tryParseJsonObject(text: string): Record<string, unknown> | null {
  const trimmed = text.trim();
  if (!trimmed.startsWith("{")) return null;
  try {
    const parsed: unknown = JSON.parse(trimmed);
    return isPlainObject(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function flattenOneLevelInto(
  source: Record<string, unknown>,
  target: Record<string, RawParamValue>,
): void {
  for (const [key, value] of Object.entries(source)) {
    if (UNSAFE_KEYS.has(key)) continue;
    if (isPlainObject(value)) {
      for (const [subKey, subValue] of Object.entries(value)) {
        if (UNSAFE_KEYS.has(subKey)) continue;
        const converted = toParamValue(subValue);
        if (converted !== null) {
          target[`${key}.${subKey}`] = converted;
        }
      }
      continue;
    }
    const converted = toParamValue(value);
    if (converted !== null) {
      target[key] = converted;
    }
  }
}

function collectQueryEntries(request: TrackingRequestInput, url: URL): Map<string, string> {
  const entries = new Map<string, string>();
  for (const [key, value] of url.searchParams.entries()) {
    if (!UNSAFE_KEYS.has(key)) entries.set(key, value);
  }
  const body = request.body?.trim() ?? "";
  if (body.length > 0 && body.includes("=")) {
    const contentType = request.contentType?.toLowerCase() ?? "";
    const looksLikeJson =
      (contentType.includes("json") && !contentType.includes("form")) ||
      body.startsWith("{") ||
      body.startsWith("[");
    if (!looksLikeJson) {
      for (const [key, value] of new URLSearchParams(body).entries()) {
        if (!UNSAFE_KEYS.has(key)) entries.set(key, value);
      }
    }
  }
  return entries;
}

function resolveEventName(entries: Map<string, string>, eventField: string): string | null {
  const direct = entries.get(eventField);
  if (direct !== undefined && direct.trim().length > 0) {
    return direct;
  }
  const dot = eventField.indexOf(".");
  if (dot > 0) {
    const head = eventField.slice(0, dot);
    const rest = eventField.slice(dot + 1);
    const raw = entries.get(head);
    if (raw !== undefined) {
      const obj = tryParseJsonObject(raw);
      if (obj) {
        const nested = getByDotPath(obj, rest);
        if (typeof nested === "string" && nested.trim().length > 0) {
          return nested;
        }
      }
    }
  }
  return null;
}

/**
 * Generic first-party query/form parser (research 6, T011). Reads URL query parameters and any
 * form-encoded body (up to 64 kB), takes the event name from `endpoint.event_field`, and unpacks
 * `endpoint.params_field` whether it is a JSON-encoded parameter, a dotted key prefix (`data.*`),
 * or flat query parameters.
 */
export const parseQuery: TrackingParser = (
  request: TrackingRequestInput,
  endpoint: TrackingEndpoint,
): readonly RawEvent[] => {
  try {
    const eventField = endpoint.event_field?.trim() ?? "";
    const paramsField = endpoint.params_field?.trim() ?? "";
    if (eventField.length === 0) return [];
    if (request.body !== null && Buffer.byteLength(request.body, "utf8") > MAX_QUERY_BODY_BYTES) {
      return [];
    }

    const url = new URL(request.url);
    const entries = collectQueryEntries(request, url);
    const name = resolveEventName(entries, eventField);
    if (name === null) return [];

    const params: Record<string, RawParamValue> = {};
    const useParamsField = paramsField.length > 0 && paramsField !== "." && paramsField !== "*";

    let unpackedJsonKey: string | null = null;
    if (useParamsField) {
      const directParam = entries.get(paramsField);
      if (directParam !== undefined) {
        const jsonObj = tryParseJsonObject(directParam);
        if (jsonObj) {
          flattenOneLevelInto(jsonObj, params);
          unpackedJsonKey = paramsField;
        }
      } else if (paramsField.includes(".")) {
        const dot = paramsField.indexOf(".");
        const head = paramsField.slice(0, dot);
        const rest = paramsField.slice(dot + 1);
        const rawHead = entries.get(head);
        if (rawHead !== undefined) {
          const obj = tryParseJsonObject(rawHead);
          const nested = obj ? getByDotPath(obj, rest) : undefined;
          if (isPlainObject(nested)) {
            flattenOneLevelInto(nested, params);
            unpackedJsonKey = head;
          }
        }
      }
    }

    const prefix = useParamsField ? `${paramsField}.` : null;
    for (const [key, value] of entries.entries()) {
      if (key === eventField || key === unpackedJsonKey) continue;
      if (prefix !== null && key.startsWith(prefix)) {
        const stripped = key.slice(prefix.length);
        if (stripped.length > 0 && !UNSAFE_KEYS.has(stripped)) {
          params[stripped] = value;
        }
        continue;
      }
      params[key] = value;
    }

    return [{ name, params }];
  } catch {
    return [];
  }
};
