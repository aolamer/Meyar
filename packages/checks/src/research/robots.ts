import type { RobotsAnswer, RobotsRules } from "../explore/robots.js";
import { loadRobots, robotsAllows } from "../explore/robots.js";
import { createSiteScope, type SiteScope } from "../safety/scope.js";

export type { RobotsAnswer } from "../explore/robots.js";

/** What the visit learned about one host's robots file, and how many addresses it let through. */
export interface HostRobots {
  readonly host: string;
  readonly answer: RobotsAnswer;
  readonly pages: number;
}

/**
 * The robots gate of a research visit. Unlike the explorer, no address is exempt: the start address
 * and every other address wait for the file of their host.
 */
export interface RobotsKeeper {
  /** Reads (once per host, cached) the robots file of the address's host, then says whether the address may be opened. */
  allows(address: string): Promise<boolean>;
  /** The same answer for an address that is no page of the visit (a read request), which `pages` does not count. */
  permits(address: string): Promise<boolean>;
  /** One entry per host asked about so far; `pages` counts the addresses allowed on it (the keeper counts them itself). */
  hosts(): HostRobots[];
}

export interface RobotsKeeperOptions {
  /** `Meyar/<version>`, passed to loadRobots */
  readonly userAgent: string;
  /** Epoch ms */
  readonly deadline: number;
  /**
   * Decides whether a host may be contacted at all (the public-address policy). false -> the host's
   * robots is `unreachable` and nothing is fetched.
   */
  readonly hostAllowed: (host: string) => Promise<boolean>;
  /** Builds the SiteScope loadRobots needs for an origin. Default: `createSiteScope(origin)` from ../safety/scope.js. */
  readonly scopeFor?: (origin: string) => SiteScope;
  /** Injected in tests: replaces `loadRobots`. */
  readonly load?: typeof loadRobots;
}

/** One origin's robots file, loaded once per visit. */
interface OriginEntry {
  readonly host: string;
  readonly answer: RobotsAnswer;
  readonly rules: RobotsRules;
}

/** The running tally for one host: the answer of its first file read, and the addresses the keeper allowed on it. */
interface HostRecord {
  readonly host: string;
  readonly answer: RobotsAnswer;
  pages: number;
}

export function createRobotsKeeper(options: RobotsKeeperOptions): RobotsKeeper {
  const load = options.load ?? loadRobots;
  const scopeFor = options.scopeFor ?? ((origin: string) => createSiteScope(origin));
  // Two origins can share a host (http and https, or two ports), and each reads its own file.
  const byOrigin = new Map<string, OriginEntry>();
  const byHost = new Map<string, HostRecord>();

  /** The host's record, created with `answer` when the host is first asked about. */
  function hostRecord(host: string, answer: RobotsAnswer): HostRecord {
    const known = byHost.get(host);
    if (known !== undefined) return known;
    const fresh: HostRecord = { host, answer, pages: 0 };
    byHost.set(host, fresh);
    return fresh;
  }

  async function entryFor(origin: string, host: string): Promise<OriginEntry> {
    const cached = byOrigin.get(origin);
    if (cached !== undefined) return cached;
    const loaded = await load(origin, {
      scope: scopeFor(origin),
      userAgent: options.userAgent,
      deadline: options.deadline,
    });
    const entry: OriginEntry = { host, answer: loaded.answer, rules: loaded.rules };
    byOrigin.set(origin, entry);
    // The first file read stands for the host; a later origin of the same host does not rewrite it.
    hostRecord(host, loaded.answer);
    return entry;
  }

  async function verdict(address: string, counted: boolean): Promise<boolean> {
    let url: URL;
    try {
      url = new URL(address);
    } catch {
      return false;
    }
    // Only web addresses have a robots file to ask about.
    if (url.protocol !== "http:" && url.protocol !== "https:") return false;
    const host = url.hostname;
    if (!(await options.hostAllowed(host))) {
      // The policy refuses the host before any contact, so its file counts as unreadable.
      hostRecord(host, "unreachable");
      return false;
    }
    const entry = await entryFor(url.origin, host);
    const open =
      entry.answer === "missing" ||
      (entry.answer === "found" && robotsAllows(entry.rules, `${url.pathname}${url.search}`));
    if (open && counted) hostRecord(host, entry.answer).pages += 1;
    return open;
  }

  return {
    allows: (address) => verdict(address, true),
    permits: (address) => verdict(address, false),
    hosts(): HostRobots[] {
      return Array.from(byHost.values(), (record) => ({
        host: record.host,
        answer: record.answer,
        pages: record.pages,
      }));
    },
  };
}
