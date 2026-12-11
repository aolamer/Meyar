import { z } from "zod";
import { identifyingNames } from "./identifying.js";
import { TRACKING_FORMATS, type TrackingEndpoint } from "./types.js";

/** The name a platform or an endpoint id takes: lower-case words joined by underscores. */
const NAME = /^[a-z][a-z0-9_]*$/u;
/** A host the pack or a plan names: a host, `*.` plus a domain, or `self` (the store's own host). */
const HOST = /^(?:self|(?:\*\.)?[a-z0-9-]+(?:\.[a-z0-9-]+)*)$/u;
/** A dot path into a JSON body or a query string, such as `event` or `events.0.name`. */
const FIELD_PATH = /^[A-Za-z0-9_$-]+(?:\.[A-Za-z0-9_$-]+)*$/u;
/** A parameter name, possibly bracketed (`ud[em]`) or with a `*` (`ud[*]`, `address.*`). */
const IDENTIFYING_NAME = /^[A-Za-z0-9_.[\]*-]+$/u;

const EndpointSchema = z
  .object({
    id: z.string().regex(NAME, { message: "lower-case words joined by underscores, such as ga4" }),
    platform: z.string().regex(NAME, { message: "the platform name plans use, such as ga4" }),
    hosts: z
      .array(z.string().regex(HOST, { message: "a host, *. plus a domain, or self" }))
      .min(1)
      .max(10),
    paths: z
      .array(
        z
          .string()
          .max(200)
          .regex(/^\/\S*$/u, { message: "a path prefix that starts with /" }),
      )
      .min(1)
      .max(10),
    format: z.enum(TRACKING_FORMATS),
    event_field: z.string().regex(FIELD_PATH, { message: "a dot path such as event" }).optional(),
    params_field: z.string().regex(FIELD_PATH, { message: "a dot path such as params" }).optional(),
  })
  .strict()
  .superRefine((endpoint, ctx) => {
    // The two generic formats name their fields; the vendor formats know theirs, so a field there
    // would be a mistake the parser could not act on.
    const generic = endpoint.format === "json" || endpoint.format === "query";
    for (const field of ["event_field", "params_field"] as const) {
      if (generic && endpoint[field] === undefined) {
        ctx.addIssue({
          code: "custom",
          path: [field],
          message: `a ${endpoint.format} endpoint needs ${field}, a dot path into the request`,
        });
      }
      if (!generic && endpoint[field] !== undefined) {
        ctx.addIssue({
          code: "custom",
          path: [field],
          message: `${field} is only for json and query endpoints; ${endpoint.format} reads its own fields`,
        });
      }
    }
  });

/** A reason code and the events it refuses, by platform (contracts/pack-tracking.md). */
const OutOfReachSchema = z.partialRecord(
  z.enum(["not_reachable_order", "not_reachable_form", "not_reachable_sign_in"]),
  z.record(
    z.string().regex(NAME, { message: "a platform name such as ga4" }),
    z.array(z.string().min(1).max(100)).max(50),
  ),
);

/**
 * The pack's optional tracking.yaml. Strict: a key the engine does not know is an error, so a
 * misspelt field is never silently ignored.
 */
export const TrackingPackFileSchema = z
  .object({
    version: z.literal(1),
    endpoints: z.array(EndpointSchema).max(50).optional(),
    identifying: z
      .array(
        z
          .string()
          .min(1)
          .max(100)
          .regex(IDENTIFYING_NAME, { message: "a parameter name, with * for any part of it" })
          .refine((name) => name.split("*").length <= 2, {
            message: "one * at most in a name",
          }),
      )
      .max(200)
      .optional(),
    out_of_reach: OutOfReachSchema.optional(),
  })
  .strict()
  .superRefine((file, ctx) => {
    const seen = new Set<string>();
    for (const [index, endpoint] of (file.endpoints ?? []).entries()) {
      if (seen.has(endpoint.id)) {
        ctx.addIssue({
          code: "custom",
          path: ["endpoints", index, "id"],
          message: `endpoint ${endpoint.id} is already defined`,
        });
      }
      seen.add(endpoint.id);
    }
  });

export type TrackingPackFile = z.infer<typeof TrackingPackFileSchema>;

/**
 * A pack's tracking data once loaded and merged with the engine's own identifying names. Endpoints
 * are in the order the pack gives them; `identifying` always holds the built-in names too.
 */
export interface LoadedTracking {
  readonly endpoints: readonly TrackingEndpoint[];
  readonly identifying: readonly string[];
  /** Reason code to platform to event names. */
  readonly outOfReach: Readonly<Record<string, Readonly<Record<string, readonly string[]>>>>;
}

/** The engine's names plus a pack's; a pack adds names and never removes one. */
export function trackingFrom(file: TrackingPackFile): LoadedTracking {
  return {
    endpoints: (file.endpoints ?? []).map((endpoint) => ({
      id: endpoint.id,
      platform: endpoint.platform,
      hosts: endpoint.hosts,
      paths: endpoint.paths,
      format: endpoint.format,
      ...(endpoint.event_field === undefined ? {} : { event_field: endpoint.event_field }),
      ...(endpoint.params_field === undefined ? {} : { params_field: endpoint.params_field }),
    })),
    identifying: identifyingNames(file.identifying ?? []),
    outOfReach: file.out_of_reach ?? {},
  };
}

/**
 * The endpoint a request belongs to, or null. Plan endpoints are tried before the pack's, and the
 * first that matches wins. A request to the store's own host matches only an endpoint that names
 * `self`; any other request matches a host pattern (`*.` matches subdomains only). The path must
 * start with one of the endpoint's prefixes. Reads the URL only; never the body. `storeHost` is the
 * store's `URL.host`: the host name with its port when the port is not the default.
 */
export function matchEndpoint(
  url: string,
  storeHost: string,
  planEndpoints: readonly TrackingEndpoint[],
  packEndpoints: readonly TrackingEndpoint[],
): TrackingEndpoint | null {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  const host = parsed.hostname.toLowerCase();
  // The store's own site is its host with its port (`URL.host`), so a second local server on the
  // same address but another port (the demo store's tracking sink) is not the store.
  const ownHost = parsed.host.toLowerCase() === storeHost.toLowerCase();
  for (const endpoint of [...planEndpoints, ...packEndpoints]) {
    const hostMatches = endpoint.hosts.some((pattern) => {
      if (pattern === "self") return ownHost;
      if (ownHost) return false;
      if (pattern.startsWith("*.")) return host.endsWith(pattern.slice(1));
      return host === pattern;
    });
    if (!hostMatches) continue;
    if (endpoint.paths.some((prefix) => parsed.pathname.startsWith(prefix))) return endpoint;
  }
  return null;
}
