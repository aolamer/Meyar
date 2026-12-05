export type SharedHostMatch =
  | { kind: "path-prefix"; host: string; label: string }
  | { kind: "exact-host"; host: string };

function canonicalHost(hostname: string): string {
  return hostname.toLowerCase().replace(/\.+$/, "");
}

/**
 * Known multi-tenant hosts need narrower rules than a registrable domain:
 * Salla stores share salla.sa behind a path segment, Zid stores each occupy one
 * host under zid.store. Anything else returns null and the caller falls back to
 * the registrable domain of the host.
 */
export function matchSharedHost(hostname: string, pathname: string): SharedHostMatch | null {
  const host = canonicalHost(hostname);
  if (host === "salla.sa" || host === "www.salla.sa") {
    const label = pathname.split("/")[1] ?? "";
    return { kind: "path-prefix", host: "salla.sa", label };
  }
  if (host.endsWith(".salla.sa") || host === "zid.store" || host.endsWith(".zid.store")) {
    return { kind: "exact-host", host };
  }
  return null;
}
