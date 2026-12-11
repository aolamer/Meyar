import type {
  ParamValue,
  RawEvent,
  RawParamValue,
  TrackingEndpoint,
  TrackingParser,
  TrackingRequestInput,
} from "../types.js";

/** Bodies larger than 64 kB are treated as unreadable (T011). */
export const MAX_JSON_BODY_BYTES = 64 * 1024;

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

/** Flatten an object of parameters one level deep using dotted names (`a.b`). */
function flattenOneLevel(
  source: Record<string, unknown>,
  skipKey?: string,
): Record<string, RawParamValue> {
  const params: Record<string, RawParamValue> = {};
  for (const [key, value] of Object.entries(source)) {
    if (UNSAFE_KEYS.has(key) || key === skipKey) continue;
    if (isPlainObject(value)) {
      for (const [subKey, subValue] of Object.entries(value)) {
        if (UNSAFE_KEYS.has(subKey)) continue;
        const converted = toParamValue(subValue);
        if (converted !== null) {
          params[`${key}.${subKey}`] = converted;
        }
      }
      continue;
    }
    const converted = toParamValue(value);
    if (converted !== null) {
      params[key] = converted;
    }
  }
  return params;
}

function parseRecord(
  record: Record<string, unknown>,
  eventField: string,
  paramsField: string,
): RawEvent | null {
  const rawName = getByDotPath(record, eventField);
  if (typeof rawName !== "string" || rawName.trim().length === 0) {
    return null;
  }

  let params: Record<string, RawParamValue> = {};
  if (paramsField.length > 0) {
    const rawParams = getByDotPath(record, paramsField);
    if (isPlainObject(rawParams)) {
      params = flattenOneLevel(rawParams);
    }
  } else {
    const skipKey = eventField.includes(".") ? undefined : eventField;
    params = flattenOneLevel(record, skipKey);
  }

  return { name: rawName, params };
}

/**
 * Generic first-party JSON parser (research 6, T011). Reads a single event object, a top-level
 * array of events, or an envelope holding `events` / `batch`, using `endpoint.event_field` and
 * `endpoint.params_field` as dot paths into each event. Nested parameter objects are flattened
 * one level with dotted names. Non-JSON bodies and bodies over 64 kB return `[]`.
 */
export const parseJson: TrackingParser = (
  request: TrackingRequestInput,
  endpoint: TrackingEndpoint,
): readonly RawEvent[] => {
  try {
    const eventField = endpoint.event_field?.trim() ?? "";
    const paramsField = endpoint.params_field?.trim() ?? "";
    if (eventField.length === 0) return [];
    if (request.body === null || request.body.trim().length === 0) return [];
    if (Buffer.byteLength(request.body, "utf8") > MAX_JSON_BODY_BYTES) return [];

    const parsed: unknown = JSON.parse(request.body);
    let candidates: readonly unknown[];

    if (Array.isArray(parsed)) {
      candidates = parsed;
    } else if (isPlainObject(parsed)) {
      const topName = getByDotPath(parsed, eventField);
      if (typeof topName === "string" && topName.trim().length > 0) {
        candidates = [parsed];
      } else if (Array.isArray(parsed.events)) {
        candidates = parsed.events;
      } else if (Array.isArray(parsed.batch)) {
        candidates = parsed.batch;
      } else {
        return [];
      }
    } else {
      return [];
    }

    const events: RawEvent[] = [];
    for (const item of candidates) {
      if (!isPlainObject(item)) continue;
      const event = parseRecord(item, eventField, paramsField);
      if (event) events.push(event);
    }
    return events;
  } catch {
    return [];
  }
};
