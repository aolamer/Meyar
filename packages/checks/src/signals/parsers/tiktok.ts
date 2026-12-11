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

/** Flatten nested keys under a dotted prefix so `context.user.*` matches the identifying list. */
function flattenInto(
  source: Record<string, unknown>,
  prefix: string,
  target: Record<string, RawParamValue>,
  maxDepth: number,
): void {
  for (const [key, value] of Object.entries(source)) {
    if (UNSAFE_KEYS.has(key)) continue;
    const name = prefix ? `${prefix}.${key}` : key;
    if (isPlainObject(value)) {
      if (maxDepth > 0) {
        flattenInto(value, name, target, maxDepth - 1);
      }
      continue;
    }
    const converted = toParamValue(value);
    if (converted !== null) {
      target[name] = converted;
    }
  }
}

/** `/api/v2/pixel/act` and paths ending in `inter` or `perf` carry no event (research 4). */
function isNonEventPath(rawUrl: string): boolean {
  try {
    const pathname = new URL(rawUrl).pathname.replace(/\/+$/, "");
    return pathname.endsWith("/act") || pathname.endsWith("inter") || pathname.endsWith("perf");
  } catch {
    return false;
  }
}

function addContextParams(context: unknown, params: Record<string, RawParamValue>): void {
  if (!isPlainObject(context)) return;

  if (isPlainObject(context.user)) {
    flattenInto(context.user, "context.user", params, 3);
  }

  if (isPlainObject(context.page)) {
    const url = toScalar(context.page.url);
    if (url !== null) params["context.page.url"] = url;
    const referrer = toScalar(context.page.referrer);
    if (referrer !== null) params["context.page.referrer"] = referrer;
  }
}

function parseEventRecord(
  record: Record<string, unknown>,
  sharedContext: unknown,
): RawEvent | null {
  const rawName = record.event;
  if (typeof rawName !== "string" || rawName.trim().length === 0) {
    return null;
  }

  const params: Record<string, RawParamValue> = {};

  // Apply outer batch context first so an event's own context overrides it when present.
  addContextParams(sharedContext, params);
  addContextParams(record.context, params);

  const eventId = toScalar(record.event_id);
  if (eventId !== null) params.event_id = eventId;

  if (isPlainObject(record.properties)) {
    for (const [key, value] of Object.entries(record.properties)) {
      if (UNSAFE_KEYS.has(key)) continue;
      if (key === "contents" && Array.isArray(value)) {
        params.items = toItems(value);
        continue;
      }
      if (isPlainObject(value)) {
        flattenInto(value, key, params, 1);
        continue;
      }
      const converted = toParamValue(value);
      if (converted !== null) {
        params[key] = converted;
      }
    }
  }

  return { name: rawName, params };
}

/**
 * TikTok Pixel parser (research 4). Reads a JSON POST holding either a single event or a batch
 * under `batch` / `events`, flattens `properties` (mapping `contents` to `items`), and keeps
 * `context.user.*` and `context.page.url`/`referrer` under dotted names.
 */
export const parseTiktok: TrackingParser = (
  request: TrackingRequestInput,
  _endpoint: TrackingEndpoint,
): readonly RawEvent[] => {
  try {
    if (isNonEventPath(request.url)) return [];
    if (request.body === null || request.body.trim().length === 0) return [];

    const parsed: unknown = JSON.parse(request.body);
    const events: RawEvent[] = [];

    if (Array.isArray(parsed)) {
      for (const item of parsed) {
        if (!isPlainObject(item)) continue;
        const event = parseEventRecord(item, undefined);
        if (event) events.push(event);
      }
      return events;
    }

    if (!isPlainObject(parsed)) return [];

    const batchList = Array.isArray(parsed.batch)
      ? parsed.batch
      : Array.isArray(parsed.events)
        ? parsed.events
        : null;

    if (batchList !== null) {
      for (const item of batchList) {
        if (!isPlainObject(item)) continue;
        const event = parseEventRecord(item, parsed.context);
        if (event) events.push(event);
      }
      return events;
    }

    const single = parseEventRecord(parsed, undefined);
    return single ? [single] : [];
  } catch {
    return [];
  }
};
