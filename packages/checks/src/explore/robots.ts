import type { SiteScope } from "../safety/scope.js";
import { fetchText } from "../static/fetch.js";

/** One `allow` or `disallow` line of a group, with its pattern compiled once. */
export interface PathRule {
  readonly allow: boolean;
  readonly pattern: string;
  readonly matcher: RegExp;
}

/** The rules that apply to meyar: the group that names it, and the group for `*`. */
export interface RobotsRules {
  /** The rules of the groups that name meyar, or undefined when no group does. */
  readonly named: readonly PathRule[] | undefined;
  /** The rules of the groups for `*`, or undefined when there is none. */
  readonly wildcard: readonly PathRule[] | undefined;
}

/** What the store's robots file says: nothing is closed to meyar. */
export const ALLOW_ALL: RobotsRules = { named: undefined, wildcard: undefined };

/** What an unreachable robots file means under RFC 9309: everything is closed to meyar. */
export const DISALLOW_ALL: RobotsRules = {
  named: undefined,
  wildcard: [makeRule(false, "/")],
};

/** Whether the robots file was read, is missing, or could not be reached. */
export type RobotsAnswer = "found" | "missing" | "unreachable";

export interface RobotsOptions {
  readonly scope: SiteScope;
  /** Names the tool in the request, never the project under test. */
  readonly userAgent: string;
  /** When the whole run must have ended. */
  readonly deadline: number;
  /** See `TextFetchOptions.admit`: a research visit refuses any address its policy does not call public. */
  readonly admit?: (url: URL) => Promise<boolean>;
  /** See `TextFetchOptions.request`: a research visit reads the file through its egress point. */
  readonly request?: (url: URL, init: RequestInit) => Promise<Response>;
}

interface Group {
  readonly agents: string[];
  readonly rules: PathRule[];
}

const MEYAR = "meyar";
const ANY_AGENT = "*";

/** The regular expression for a path pattern: `*` is any run of characters, a final `$` ends it. */
function compilePattern(pattern: string): RegExp {
  const anchored = pattern.endsWith("$");
  const body = anchored ? pattern.slice(0, -1) : pattern;
  const source = body.split("*").map(escapeRegExp).join(".*");
  return new RegExp(`^${source}${anchored ? "$" : ""}`, "su");
}

function escapeRegExp(text: string): string {
  return text.replace(/[\\^$.*+?()[\]{}|]/gu, "\\$&");
}

function makeRule(allow: boolean, pattern: string): PathRule {
  return { allow, pattern, matcher: compilePattern(pattern) };
}

/** Reads a robots file: the groups for meyar and for `*`, with their rules in file order. */
export function parseRobots(text: string): RobotsRules {
  const groups: Group[] = [];
  let group: Group | undefined;
  // True while the current group has only user-agent lines so far.
  let naming = false;
  for (const raw of text.replace(/^﻿/u, "").split(/\r\n|\r|\n/u)) {
    const line = raw.replace(/#.*$/u, "").trim();
    const colon = line.indexOf(":");
    if (colon < 0) continue;
    const key = line.slice(0, colon).trim().toLowerCase();
    const value = line.slice(colon + 1).trim();
    if (key === "user-agent") {
      if (group === undefined || !naming) {
        group = { agents: [], rules: [] };
        groups.push(group);
      }
      naming = true;
      group.agents.push(value.toLowerCase());
    } else if (key === "allow" || key === "disallow") {
      naming = false;
      // A rule before any user-agent line has no group; an empty disallow allows everything.
      if (group === undefined || value === "") continue;
      group.rules.push(makeRule(key === "allow", value));
    }
  }
  const pick = (agent: string): PathRule[] | undefined => {
    const chosen = groups.filter((g) => g.agents.includes(agent));
    return chosen.length === 0 ? undefined : chosen.flatMap((g) => g.rules);
  };
  return { named: pick(MEYAR), wildcard: pick(ANY_AGENT) };
}

/**
 * Whether meyar may open a path and query: the group that names meyar is used if there is one, the
 * `*` group otherwise; the longest matching rule decides, and `allow` wins a tie.
 */
export function robotsAllows(rules: RobotsRules, pathAndQuery: string): boolean {
  const applying = rules.named ?? rules.wildcard;
  if (applying === undefined) return true;
  let best: PathRule | undefined;
  for (const rule of applying) {
    if (!rule.matcher.test(pathAndQuery)) continue;
    const longer = best === undefined || rule.pattern.length > best.pattern.length;
    const tieWon =
      best !== undefined &&
      rule.pattern.length === best.pattern.length &&
      rule.allow &&
      !best.allow;
    if (longer || tieWon) best = rule;
  }
  return best === undefined || best.allow;
}

/**
 * Reads the store's robots file at its root. 404 or 410 means nothing is closed, and so does a page
 * that is not text (a store's catch-all page answering every address: the store has no robots file).
 * Any other status, a refused redirect, an oversized file, a timeout or a network error closes
 * everything.
 */
export async function loadRobots(
  origin: string,
  options: RobotsOptions,
): Promise<{ rules: RobotsRules; answer: RobotsAnswer }> {
  const fetched = await fetchText(new URL("/robots.txt", origin), options);
  if (!fetched.ok) return { rules: DISALLOW_ALL, answer: "unreachable" };
  if (fetched.status === 404 || fetched.status === 410) {
    return { rules: ALLOW_ALL, answer: "missing" };
  }
  if (fetched.status >= 200 && fetched.status < 300 && !fetched.plain) {
    return { rules: ALLOW_ALL, answer: "missing" };
  }
  if (fetched.status >= 200 && fetched.status < 300) {
    return { rules: parseRobots(fetched.text), answer: "found" };
  }
  return { rules: DISALLOW_ALL, answer: "unreachable" };
}
