import type { SiteScope } from "../safety/scope.js";

// Spec 010 (FR-075): a sandbox test never opens the live store. A sandbox and a live store can share a site scope (the same
// registrable domain), so the scope itself refuses the live hosts, and the browser is told that they do not resolve. Both
// guards are needed: the scope governs what Meyar reads, the resolver rule governs what the browser does on its own.

/** A host as the scope compares it: lower case, with no trailing dot. */
function normalHost(host: string): string {
  return host.toLowerCase().replace(/\.+$/u, "");
}

/** The host of an address or URL, normalised, or null when it is not an address. */
function hostOfValue(value: string | URL): string | null {
  try {
    const url = value instanceof URL ? value : new URL(value);
    return normalHost(url.hostname);
  } catch {
    return null;
  }
}

/** The hosts of a live store: its own host, and the same one with or without `www.`. Empty when there is no live store. */
export function liveHostsOf(liveAddress: string | null): ReadonlySet<string> {
  if (liveAddress === null) return new Set();
  const host = normalHost(new URL(liveAddress).hostname);
  const bare = host.startsWith("www.") ? host.slice(4) : host;
  return new Set([bare, `www.${bare}`]);
}

/** Whether an address is on one of the hosts (a trailing dot and capitals do not matter). False for a non-address. */
export function isLiveUrl(hosts: ReadonlySet<string>, value: string | URL): boolean {
  const host = hostOfValue(value);
  return host !== null && [...hosts].some((live) => normalHost(live) === host);
}

/** The scope with the given hosts refused, whatever the scope says about them. Everything else is the given scope's. */
export function withoutLive(scope: SiteScope, hosts: ReadonlySet<string>): SiteScope {
  return {
    kind: scope.kind,
    value: scope.value,
    extraHost: scope.extraHost,
    allows(value: string | URL): boolean {
      if (isLiveUrl(hosts, value)) return false;
      return scope.allows(value);
    },
  };
}

/**
 * The browser's argument that maps each host to a name that does not resolve, so that nothing in the browser reaches it:
 * a redirect, a picture, a socket or a frame included. No hosts, no argument.
 */
export function liveLaunchArgs(hosts: ReadonlySet<string>): string[] {
  if (hosts.size === 0) return [];
  const rules = [...hosts].map((host) => `MAP ${host} ~NOTFOUND`);
  return [`--host-resolver-rules=${rules.join(" , ")}`];
}
