import type { GuardedRequest, RequestGuard } from "../safety/request-filter.js";
import type { PublicAddressPolicy } from "./address-policy.js";

export interface RefusalCounts {
  not_get: number;
  not_public: number;
}

export interface OwnCall {
  readonly host: string;
  readonly path: string;
}

export interface ResearchGuard {
  /** The guard to hand to the request filter; it refuses every WebSocket. */
  readonly guard: RequestGuard;
  /** Running totals for the whole visit; they never reset. */
  counts(): RefusalCounts;
  /** A response that did not come through the egress point (spec 011). */
  countBypassed(): void;
  bypassed(): number;
  /**
   * The first-party GET fetch/XHR calls seen since the last drain, de-duplicated by host+path, at
   * most 50; resets the list. `more` counts those past 50.
   */
  drainOwnCalls(): { calls: OwnCall[]; more: number };
}

/*
 * The research guard of a visit (spec 009, research.md 3): the site is not the user's, so only reads
 * go out, and only to public addresses. It is the caller-supplied guard of the safety request filter,
 * so a visit inherits every rule that filter already makes (off-site navigation, second pages,
 * service workers, the payment latch, tracking) without this file repeating them.
 */

const MAX_OWN_CALLS = 50;

// These carry no network request, so the method and the address say nothing to refuse.
const NO_REQUEST_SCHEMES: readonly string[] = ["data:", "blob:", "about:"];

/** A path segment that is a number, a UUID, or 16 or more hex characters is one instance of a thing. */
const ID_SEGMENT =
  /^(?:\d+|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[0-9a-f]{16,})$/i;

function ownPath(path: string): string {
  return path
    .split("/")
    .map((segment) => (ID_SEGMENT.test(segment) ? ":id" : segment))
    .join("/");
}

export function createResearchGuard(options: {
  readonly policy: PublicAddressPolicy;
  readonly isOwnHost: (host: string) => boolean;
}): ResearchGuard {
  const { policy, isOwnHost } = options;
  const counts: RefusalCounts = { not_get: 0, not_public: 0 };
  /** The host+path keys drained so far, so a repeat is stored once until the next drain. */
  const seen = new Set<string>();
  const pending: OwnCall[] = [];
  let overflow = 0;
  let bypassed = 0;

  const check = async (request: GuardedRequest): Promise<string | null> => {
    let url: URL;
    try {
      url = new URL(request.url);
    } catch {
      // An address we cannot read is not proven public, so it is refused (fail closed).
      counts.not_public += 1;
      return "not_public";
    }
    if (NO_REQUEST_SCHEMES.includes(url.protocol)) return null;
    if (url.protocol !== "http:" && url.protocol !== "https:") {
      counts.not_public += 1;
      return "not_public";
    }
    // Before any DNS work, so a write to anywhere costs no lookup.
    if (request.method !== "GET" && request.method !== "HEAD") {
      counts.not_get += 1;
      return "not_get";
    }
    const host = url.hostname;
    const verdict = await policy.checkHost(host);
    if (!verdict.ok) {
      counts.not_public += 1;
      return "not_public";
    }
    // A first-party read the page's own script makes is what the report shows as the site's API.
    if ((request.resourceType === "fetch" || request.resourceType === "xhr") && isOwnHost(host)) {
      const path = ownPath(url.pathname);
      const key = `${host} ${path}`;
      if (!seen.has(key)) {
        seen.add(key);
        if (pending.length < MAX_OWN_CALLS) pending.push({ host, path });
        else overflow += 1;
      }
    }
    return null;
  };

  const guard: RequestGuard = { check, refuseSockets: true };

  return {
    guard,
    counts: () => ({ not_get: counts.not_get, not_public: counts.not_public }),
    countBypassed: () => {
      bypassed += 1;
    },
    bypassed: () => bypassed,
    drainOwnCalls: () => {
      const calls = pending.slice();
      const more = overflow;
      pending.length = 0;
      seen.clear();
      overflow = 0;
      return { calls, more };
    },
  };
}
