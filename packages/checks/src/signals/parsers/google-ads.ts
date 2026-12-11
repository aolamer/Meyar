import type {
  ParamValue,
  RawEvent,
  RawParamValue,
  TrackingEndpoint,
  TrackingParser,
  TrackingRequestInput,
} from "../types.js";

const UNSAFE_KEYS = new Set(["__proto__", "constructor", "prototype"]);
const CONVERSION_PATH_RE =
  /\/pagead\/(conversion|1p-conversion|viewthroughconversion)(?:\/([^/]+))?/;

function toNumericValue(raw: string): ParamValue | null {
  const trimmed = raw.trim();
  if (trimmed.length === 0) return null;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : raw;
}

/** Pull `event=<name>` out of Google Ads' semicolon-delimited `data` parameter (research 5). */
function extractDataEvent(data: string): string | null {
  for (const part of data.split(";")) {
    const eq = part.indexOf("=");
    if (eq <= 0) continue;
    const key = part.slice(0, eq).trim();
    if (key !== "event") continue;
    const value = part.slice(eq + 1).trim();
    if (value.length > 0) return value;
  }
  return null;
}

function collectEntries(request: TrackingRequestInput, url: URL): Map<string, string> {
  const entries = new Map<string, string>();
  for (const [key, value] of url.searchParams.entries()) {
    if (!UNSAFE_KEYS.has(key)) entries.set(key, value);
  }
  const body = request.body?.trim() ?? "";
  if (body.length > 0 && body.includes("=")) {
    const contentType = request.contentType?.toLowerCase() ?? "";
    if (!contentType.includes("json") && !body.startsWith("{") && !body.startsWith("[")) {
      for (const [key, value] of new URLSearchParams(body).entries()) {
        if (!UNSAFE_KEYS.has(key)) entries.set(key, value);
      }
    }
  }
  return entries;
}

/**
 * Google Ads conversion parser (research 5). Uses the conversion `label` as the event name, or
 * falls back to the path's conversion kind (`conversion`, `1p-conversion`, `viewthroughconversion`)
 * when no label is sent. Parses `value` as a number, maps `currency_code` to `currency`, extracts
 * `account` (`AW-<id>`) from the path and `event` from `data=event=<name>;…`, and keeps enhanced-
 * conversion fields (`em`, `gclid`, etc.) by name.
 */
export const parseGoogleAds: TrackingParser = (
  request: TrackingRequestInput,
  _endpoint: TrackingEndpoint,
): readonly RawEvent[] => {
  try {
    const url = new URL(request.url);
    const pathMatch = CONVERSION_PATH_RE.exec(url.pathname);
    const conversionKind = pathMatch?.[1] ?? null;
    const rawAccountId = pathMatch?.[2] ?? null;

    const entries = collectEntries(request, url);
    const rawLabel = entries.get("label")?.trim() ?? "";
    const name = rawLabel.length > 0 ? rawLabel : conversionKind;
    if (!name) return [];

    const params: Record<string, RawParamValue> = {};

    if (rawAccountId && rawAccountId.length > 0) {
      params.account = rawAccountId.startsWith("AW-") ? rawAccountId : `AW-${rawAccountId}`;
    }

    for (const [key, rawValue] of entries.entries()) {
      if (key === "label") continue;

      if (key === "value") {
        const numeric = toNumericValue(rawValue);
        if (numeric !== null) params.value = numeric;
        continue;
      }

      if (key === "currency_code") {
        if (rawValue.length > 0) params.currency = rawValue;
        continue;
      }

      if (key === "data") {
        const gtagEvent = extractDataEvent(rawValue);
        if (gtagEvent !== null) params.event = gtagEvent;
        if (rawValue.length > 0) params.data = rawValue;
        continue;
      }

      params[key] = rawValue;
    }

    return [{ name, params }];
  } catch {
    return [];
  }
};
