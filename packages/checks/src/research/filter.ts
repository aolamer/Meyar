import type { GuardedRequest, RequestGuard } from "../safety/request-filter.js";
import type { PublicAddressPolicy } from "./address-policy.js";
import { matchRead, type ReadEntryId } from "./read-list.js";

export interface RefusalCounts {
  not_get: number;
  not_public: number;
  /** A request body the read check could not read (spec 011). */
  body_unreadable: number;
  /** A read refused because the page's or the visit's cap was reached. */
  read_cap: number;
  /** A response that did not come through the egress point. */
  bypassed: number;
}

/** One read `POST` that was let out: where it went and which entry of the list took it, never its content. */
export interface ReadRecord {
  readonly host: string;
  readonly path: string;
  readonly entry: ReadEntryId;
}

/** The reads of one page; it fills as they are sent. `more` counts those past 50. */
export interface PageReads {
  readonly reads: ReadRecord[];
  more: number;
}

/** What a visit allows of read `POST`s (spec 011). */
export interface ReadRules {
  readonly perPage: number;
  readonly perVisit: number;
  /** Whether the robots file of the address's host lets the address be asked for. */
  readonly robotsAllows: (address: string) => Promise<boolean>;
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
  /** Starts a page's reads: its cap begins again. */
  startPage(): PageReads;
  /** How many read `POST`s the visit let out. */
  readsSent(): number;
  /**
   * The first-party GET fetch/XHR calls seen since the last drain, de-duplicated by host+path, at
   * most 50; resets the list. `more` counts those past 50.
   */
  drainOwnCalls(): { calls: OwnCall[]; more: number };
}

/*
 * The research guard of a visit (spec 009, research.md 3; spec 011): the site is not the user's, so only reads go out,
 * and only to public addresses. A read is a `GET`, a `HEAD`, or a `POST` the page's own script sends that the read list
 * takes. The guard only answers; it never sends, repeats or changes a request.
 * It is the caller-supplied guard of the safety request filter,
 * so a visit inherits every rule that filter already makes (off-site navigation, second pages,
 * service workers, the payment latch, tracking) without this file repeating them.
 */

const MAX_OWN_CALLS = 50;
const MAX_PAGE_READS = 50;

// A read is what a page's own script asks for; a form or a beacon sends something.
const SCRIPT_REQUESTS: readonly string[] = ["fetch", "xhr"];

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
  /** Absent, every `POST` is refused, as with `--no-read-posts`. */
  readonly reads?: ReadRules;
}): ResearchGuard {
  const { policy, isOwnHost, reads } = options;
  const counts: RefusalCounts = {
    not_get: 0,
    not_public: 0,
    body_unreadable: 0,
    read_cap: 0,
    bypassed: 0,
  };
  /** The host+path keys drained so far, so a repeat is stored once until the next drain. */
  const seen = new Set<string>();
  const pending: OwnCall[] = [];
  let overflow = 0;
  let page: PageReads = { reads: [], more: 0 };
  let pageSent = 0;
  let visitSent = 0;

  const refuse = (reason: keyof RefusalCounts): string => {
    counts[reason] += 1;
    return reason;
  };

  /** A request that is not a `GET` or a `HEAD`: out only as a read the list takes, within the caps. */
  const checkWrite = async (request: GuardedRequest, url: URL): Promise<string | null> => {
    if (
      request.method !== "POST" ||
      reads === undefined ||
      reads.perPage <= 0 ||
      reads.perVisit <= 0 ||
      request.isTopDocument ||
      !SCRIPT_REQUESTS.includes(request.resourceType) ||
      request.methodOverride === true
    ) {
      return refuse("not_get");
    }
    if (pageSent >= reads.perPage || visitSent >= reads.perVisit) return refuse("read_cap");
    // The place is held before any wait, so that requests sent at once cannot pass a cap together.
    const held = page;
    pageSent += 1;
    visitSent += 1;
    const giveBack = (reason: keyof RefusalCounts): string => {
      visitSent -= 1;
      if (held === page) pageSent -= 1;
      return refuse(reason);
    };
    const host = url.hostname;
    const match = matchRead({
      url,
      isOwnHost: isOwnHost(host),
      contentType: request.contentType ?? null,
      body: request.body ?? null,
    });
    if ("refused" in match) {
      return giveBack(match.refused === "body_unreadable" ? "body_unreadable" : "not_get");
    }
    if (!(await policy.checkHost(host)).ok) return giveBack("not_public");
    const open = await reads.robotsAllows(url.href).catch(() => false);
    if (!open) return giveBack("not_get");
    if (held.reads.length < MAX_PAGE_READS) {
      held.reads.push({ host, path: ownPath(url.pathname), entry: match.entry });
    } else {
      held.more += 1;
    }
    return null;
  };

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
    // Before any DNS work, so a refused write to anywhere costs no lookup.
    if (request.method !== "GET" && request.method !== "HEAD") return checkWrite(request, url);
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
    counts: () => ({ ...counts }),
    countBypassed: () => {
      counts.bypassed += 1;
    },
    startPage: () => {
      page = { reads: [], more: 0 };
      pageSent = 0;
      return page;
    },
    readsSent: () => visitSent,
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
