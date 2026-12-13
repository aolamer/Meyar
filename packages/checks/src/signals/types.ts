/**
 * The shapes the signal parsers, the recorder and the judge share (spec 008). A parser decodes one
 * tracking request into raw events; `splitParams` (identifying.ts) then keeps only what a plan names,
 * so a raw event never leaves the function that parsed it.
 */

/** The parser formats a pack or a plan endpoint may name. */
export const TRACKING_FORMATS = [
  "ga4",
  "meta",
  "tiktok",
  "snap",
  "google_ads",
  "json",
  "query",
] as const;
export type TrackingFormat = (typeof TRACKING_FORMATS)[number];

/** One endpoint, from the pack's `tracking.yaml` or the plan's `endpoints`. */
export interface TrackingEndpoint {
  readonly id: string;
  readonly platform: string;
  /** Host names; `*.` prefixes a domain; `self` is the store's own host. */
  readonly hosts: readonly string[];
  /** Path prefixes, each starting with `/`. */
  readonly paths: readonly string[];
  readonly format: TrackingFormat;
  /** `json` and `query` only: dot paths to the event name and to the parameters. */
  readonly event_field?: string;
  readonly params_field?: string;
}

/** What a parser is given: the request as the browser (or the app log) sent it. Never stored. */
export interface TrackingRequestInput {
  readonly url: string;
  readonly method: string;
  /** The body as text, or null when there is none. */
  readonly body: string | null;
  readonly contentType: string | null;
}

export type ParamValue = string | number;
/** A parameter value as decoded: a scalar, or a list of objects (GA4 and Firebase items). */
export type RawParamValue = ParamValue | readonly Readonly<Record<string, ParamValue>>[];

export type ConsentSignal = "granted" | "denied" | "unknown";

/** One event as decoded, with every parameter it carried. Lives only inside the parse call. */
export interface RawEvent {
  readonly name: string;
  readonly params: Readonly<Record<string, RawParamValue>>;
  /** GA4 only: the consent state the request declares (`gcs`). */
  readonly consentSignal?: ConsentSignal;
  /**
   * The account that received the event, when the format names one: GA4's `tid`, Meta's pixel `id`.
   * Held in memory only, for counting per account; it never goes to a file (T035).
   */
  readonly account?: string;
}

/**
 * A parser: the request in, the events it holds out. An empty list means the request matched the
 * endpoint but could not be read ("unreadable"); a parser never throws on a malformed request.
 */
export type TrackingParser = (
  request: TrackingRequestInput,
  endpoint: TrackingEndpoint,
) => readonly RawEvent[];

/** What `splitParams` keeps of one event's parameters. */
export interface SplitParams {
  /** Planned, non-identifying parameters: name to value, text cut to 200 characters. */
  readonly params: Readonly<Record<string, RawParamValue>>;
  /** Names of identifying parameters that were present. Their values are dropped. */
  readonly identifying: readonly string[];
  /** Names of every other parameter, without values. */
  readonly otherNames: readonly string[];
}

/** One tracking event as the recorder keeps it. */
export interface TrackingEvent extends SplitParams {
  readonly platform: string;
  readonly endpoint: string;
  readonly name: string;
  readonly atMs: number;
  readonly consentSignal: ConsentSignal | null;
  /** False when Meyar refused the request (the default), true when it was let through. */
  readonly delivered: boolean;
  /** The receiving account, as RawEvent's: in memory only, never written to a file (T035). */
  readonly account?: string;
  /**
   * The names a chain of the plan needs (T078): name to value, after the same cut and removal of identifying names as
   * `params`. Held in memory only, like `account`: a search word a chain carries is the shopper's, never written.
   */
  readonly followed?: Readonly<Record<string, RawParamValue>>;
}
