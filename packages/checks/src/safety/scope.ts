import { parse as parsePublicSuffix } from "tldts";
import { RunError } from "../scan/errors.js";
import { matchSharedHost, type SharedHostMatch } from "./shared-hosts.js";

export type SiteScopeKind = "registrable-domain" | "exact-host" | "path-prefix" | "exact-origin";

export interface SiteScope {
  readonly kind: SiteScopeKind;
  readonly value: string;
  readonly extraHost: string | undefined;
  allows(url: string | URL): boolean;
}

interface HostPort {
  host: string;
  port: string;
}

interface ExtraHost {
  host: string;
  /** As the user wrote it, or null when any port is accepted. */
  port: string | null;
}

interface Scope {
  kind: SiteScopeKind;
  value: string;
  inScope(url: URL, host: string): boolean;
}

function normalizeHost(hostname: string): string {
  return hostname.toLowerCase().replace(/\.+$/, "");
}

function toUrl(value: string | URL): URL | null {
  try {
    return value instanceof URL ? value : new URL(value);
  } catch {
    return null;
  }
}

function webUrl(url: URL): boolean {
  if (url.protocol !== "http:" && url.protocol !== "https:") return false;
  return url.username === "" && url.password === "";
}

function isLocalOrIpHost(host: string): boolean {
  if (host.includes(":")) return true;
  if (host === "localhost" || host.endsWith(".localhost")) return true;
  return /^(\d{1,3}\.){3}\d{1,3}$/.test(host);
}

function parseExtraHost(value: string): ExtraHost {
  const refuse = () =>
    new RunError("invalid_options", "the extra checkout host must be a host name");
  if (value === "" || /[\s/\\?#@]/.test(value)) throw refuse();
  let host: string;
  try {
    host = normalizeHost(new URL(`http://${value}`).hostname);
  } catch {
    throw refuse();
  }
  if (host === "") throw refuse();
  const port = /:(\d+)$/.exec(value)?.[1];
  return { host, port: port === undefined ? null : String(Number(port)) };
}

function effectivePort(url: URL): string {
  if (url.port !== "") return url.port;
  return url.protocol === "https:" ? "443" : "80";
}

function hostOnDomain(host: string, domain: string): boolean {
  return host === domain || host.endsWith(`.${domain}`);
}

function sharedHostScope(match: SharedHostMatch): Scope {
  if (match.kind === "exact-host") {
    return {
      kind: "exact-host",
      value: match.host,
      inScope: (_url, host) => host === match.host,
    };
  }
  const hosts = new Set([match.host, `www.${match.host}`]);
  const prefix = `/${match.label}`;
  return {
    kind: "path-prefix",
    value: `${match.host}/${match.label}`,
    inScope: (url, host) => {
      if (!hosts.has(host)) return false;
      if (match.label === "") return url.pathname === "/";
      return url.pathname === prefix || url.pathname.startsWith(`${prefix}/`);
    },
  };
}

function originScope(protocol: string, hostPort: HostPort): Scope {
  const value = `${protocol}//${hostPort.host}${hostPort.port === "" ? "" : `:${hostPort.port}`}`;
  return {
    kind: "exact-origin",
    value,
    inScope: (url, host) => host === hostPort.host && url.port === hostPort.port,
  };
}

function buildScope(storeUrl: URL): Scope {
  const host = normalizeHost(storeUrl.hostname);
  if (isLocalOrIpHost(host)) {
    return originScope(storeUrl.protocol, { host, port: storeUrl.port });
  }
  const shared = matchSharedHost(host, storeUrl.pathname);
  if (shared) return sharedHostScope(shared);
  const { domain } = parsePublicSuffix(host, { allowPrivateDomains: true });
  if (domain === null) {
    return {
      kind: "exact-host",
      value: host,
      inScope: (_url, candidate) => candidate === host,
    };
  }
  return {
    kind: "registrable-domain",
    value: domain,
    inScope: (_url, candidate) => hostOnDomain(candidate, domain),
  };
}

export function createSiteScope(storeUrl: string, extraCheckoutHost?: string): SiteScope {
  const url = toUrl(storeUrl);
  if (!url || !webUrl(url) || url.hostname === "") {
    throw new RunError(
      "invalid_options",
      "store URL must be an http or https address without a user name or password",
    );
  }
  const scope = buildScope(url);
  const extra = extraCheckoutHost === undefined ? undefined : parseExtraHost(extraCheckoutHost);
  const extraAllowed = (candidate: URL, host: string): boolean => {
    if (extra === undefined) return false;
    if (host !== extra.host && host !== `www.${extra.host}`) return false;
    return extra.port === null || effectivePort(candidate) === extra.port;
  };
  return {
    kind: scope.kind,
    value: scope.value,
    extraHost:
      extra === undefined
        ? undefined
        : `${extra.host}${extra.port === null ? "" : `:${extra.port}`}`,
    allows(value: string | URL): boolean {
      const candidate = toUrl(value);
      if (!candidate || !webUrl(candidate)) return false;
      const host = normalizeHost(candidate.hostname);
      if (host === "") return false;
      return scope.inScope(candidate, host) || extraAllowed(candidate, host);
    },
  };
}
