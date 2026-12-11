import type {
  RawEvent,
  TrackingEndpoint,
  TrackingFormat,
  TrackingParser,
  TrackingRequestInput,
} from "../types.js";
import { parseGa4 } from "./ga4.js";
import { parseGoogleAds } from "./google-ads.js";
import { parseJson } from "./json.js";
import { parseMeta } from "./meta.js";
import { parseQuery } from "./query.js";
import { parseSnap } from "./snap.js";
import { parseTiktok } from "./tiktok.js";

/** One parser per format an endpoint may name; the pack loader refuses any other format. */
export const PARSERS: Readonly<Record<TrackingFormat, TrackingParser>> = {
  ga4: parseGa4,
  meta: parseMeta,
  tiktok: parseTiktok,
  snap: parseSnap,
  google_ads: parseGoogleAds,
  json: parseJson,
  query: parseQuery,
};

/** The events a tracking request holds; an empty list when it cannot be read. Never throws. */
export function parseTrackingRequest(
  request: TrackingRequestInput,
  endpoint: TrackingEndpoint,
): readonly RawEvent[] {
  try {
    return PARSERS[endpoint.format](request, endpoint);
  } catch {
    return [];
  }
}
