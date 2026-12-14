import { lookup } from "node:dns/promises";
import { getDomain } from "tldts";

/*
 * The public-address policy of a research visit (spec 009, research.md 2). Before any request, and again for every redirect
 * and every host a page contacts, the visit must prove the address is public, so a hostile page cannot make the user's
 * machine probe the user's network. Every check is fail-closed: an address we cannot judge is refused.
 */

export type AddressReason =
  | "scheme"
  | "credentials"
  | "port"
  | "ip_range"
  | "internal_name"
  | "no_public_suffix"
  | "dns_private"
  | "dns_failed";

export type Verdict =
  | { readonly ok: true }
  | { readonly ok: false; readonly reason: AddressReason };

/** The addresses a host may be connected to, or why it may not be. */
export type Addresses =
  | { readonly ok: true; readonly addresses: readonly string[] }
  | { readonly ok: false; readonly reason: AddressReason };

/** All the addresses a host name resolves to, as text (IPv4 dotted or IPv6). Rejects when the name does not resolve. */
export type Resolver = (host: string) => Promise<readonly string[]>;

export interface PublicAddressPolicy {
  /** Sync. Scheme, credentials, port and the host's own shape (literal IPs, internal names). No DNS. */
  checkShape(address: string | URL): Verdict;
  /** Async. checkShape, then DNS: every answer must be public. Cached per host for the life of the policy. */
  checkAddress(address: string | URL): Promise<Verdict>;
  /** Async. Same as checkAddress but for a bare host name (a sub-request's host). */
  checkHost(host: string): Promise<Verdict>;
  /**
   * Async. The addresses checkHost judged, from the same lookup, so that what is connected to is what was checked
   * (spec 011). An IP literal is its own address and is never looked up.
   */
  addresses(host: string): Promise<Addresses>;
  /** Sync. One IP literal against the ranges. */
  checkIp(ip: string): Verdict;
  /** Sync. The address the server answered from, when the browser reports it. null/undefined = unknown = ok (the check before the request stands). */
  checkResponse(serverAddr: { readonly ipAddress: string } | null | undefined): Verdict;
}

const OK: Verdict = { ok: true };
const NOT_AN_IP: Verdict = { ok: false, reason: "ip_range" };
const refused = (reason: AddressReason): Verdict => ({ ok: false, reason });

export const defaultResolver: Resolver = async (host) => {
  const answers = await lookup(host, { all: true });
  return answers.map((answer) => answer.address);
};

/*
 * The IPv4 ranges that are never public, as inclusive [start, end] of the 32-bit address. 255.255.255.255 sits inside the
 * reserved 240/4 block; it is listed on its own so the block's end stays readable.
 */
const REFUSED_IPV4: readonly (readonly [number, number])[] = [
  [0x0000_0000, 0x00ff_ffff], // 0.0.0.0/8, this network
  [0x0a00_0000, 0x0aff_ffff], // 10/8, private
  [0x6440_0000, 0x647f_ffff], // 100.64/10, carrier-grade NAT
  [0x7f00_0000, 0x7fff_ffff], // 127/8, loopback
  [0xa9fe_0000, 0xa9fe_ffff], // 169.254/16, link-local
  [0xac10_0000, 0xac1f_ffff], // 172.16/12, private
  [0xc000_0000, 0xc000_00ff], // 192.0.0.0/24, IETF protocol assignments
  [0xc0a8_0000, 0xc0a8_ffff], // 192.168/16, private
  [0xc612_0000, 0xc613_ffff], // 198.18/15, benchmarking
  [0xe000_0000, 0xefff_ffff], // 224/4, multicast
  [0xf000_0000, 0xffff_ffff], // 240/4, reserved
  [0xffff_ffff, 0xffff_ffff], // the broadcast address
];

/** The IPv6 ranges that are never public, each as its first address and the number of trailing bits it leaves free. */
const REFUSED_IPV6: readonly (readonly [bigint, number])[] = [
  [0xfc00n << 112n, 121], // fc00::/7, unique local
  [0xfe80n << 112n, 118], // fe80::/10, link-local
  [0xff00n << 112n, 120], // ff00::/8, multicast
  [0x2001_0db8n << 96n, 96], // 2001:db8::/32, documentation
  [0x2001_0000n << 96n, 96], // 2001::/32, Teredo: hides an IPv4 address, so it is never judged public
];

/*
 * Strict dotted quad: four decimal octets with no leading zero, because the octal form is a different address than the
 * decimal reading. The URL parser normalises before we get here; this guard covers bare texts (DNS answers, serverAddr).
 */
function parseIPv4(text: string): number | null {
  const parts = text.split(".");
  if (parts.length !== 4) return null;
  let value = 0;
  for (const part of parts) {
    if (!/^(0|[1-9]\d{0,2})$/.test(part)) return null;
    const octet = Number(part);
    if (octet > 255) return null;
    value = (value << 8) | octet;
  }
  return value >>> 0;
}

/** One 16-bit group of an IPv6 address, as text split on ":". A trailing dotted quad becomes two groups. */
function parseIpv6Groups(part: string): bigint[] | null {
  if (part === "") return [];
  const segments = part.split(":");
  const groups: bigint[] = [];
  for (let index = 0; index < segments.length; index++) {
    const segment = segments[index];
    if (segment === undefined) return null;
    if (index === segments.length - 1 && segment.includes(".")) {
      const value = parseIPv4(segment);
      if (value === null) return null;
      groups.push(BigInt(value >>> 16), BigInt(value & 0xffff));
      break;
    }
    if (!/^[0-9a-f]{1,4}$/i.test(segment)) return null;
    groups.push(BigInt(parseInt(segment, 16)));
  }
  return groups;
}

/** Expands an IPv6 text (with "::" compression and an optional zone index) into its 128-bit value. */
function parseIPv6(text: string): bigint | null {
  const zoneAt = text.indexOf("%");
  const base = zoneAt === -1 ? text : text.slice(0, zoneAt);
  const gapAt = base.indexOf("::");
  const head = gapAt === -1 ? base : base.slice(0, gapAt);
  const tail = gapAt === -1 ? null : base.slice(gapAt + 2);
  if (tail !== null && base.indexOf("::", gapAt + 1) !== -1) return null;

  const headGroups = parseIpv6Groups(head);
  if (headGroups === null) return null;
  let groups = headGroups;
  if (tail === null) {
    if (groups.length !== 8) return null;
  } else {
    const tailGroups = parseIpv6Groups(tail);
    if (tailGroups === null) return null;
    const fill = 8 - groups.length - tailGroups.length;
    if (fill < 1) return null;
    groups = [...groups, ...Array.from({ length: fill }, () => 0n), ...tailGroups];
  }
  return groups.reduce((value, group) => (value << 16n) | group, 0n);
}

function judgeIPv4(value: number): Verdict {
  for (const [start, end] of REFUSED_IPV4) {
    if (value >= start && value <= end) return NOT_AN_IP;
  }
  return OK;
}

function judgeIPv6(value: bigint): Verdict {
  // An IPv4-mapped or IPv4-compatible form (::ffff:7f00:1, ::127.0.0.1, and so :: and ::1 too) is judged by its embedded IPv4.
  const top96 = value >> 32n;
  if (top96 === 0xffffn || top96 === 0n) return judgeIPv4(Number(value & 0xffff_ffffn));
  // NAT64 (64:ff9b::/96) carries an IPv4 address in its last 32 bits, which a NAT64 gateway connects to: judge that address.
  if (top96 === 0x0064_ff9bn << 64n) {
    return judgeIPv4(Number(value & 0xffff_ffffn));
  }
  // 6to4 (2002::/16) carries one in bits 16 to 47.
  if (value >> 112n === 0x2002n) return judgeIPv4(Number((value >> 80n) & 0xffff_ffffn));
  for (const [start, freeBits] of REFUSED_IPV6) {
    const end = start | ((1n << BigInt(freeBits)) - 1n);
    if (value >= start && value <= end) return NOT_AN_IP;
  }
  return OK;
}

/** Verdict for one IP text, IPv4 or IPv6. Null when the text is not an IP literal at all. */
function judgeIpText(text: string): Verdict | null {
  if (text.includes(":")) {
    const value = parseIPv6(text);
    return value === null ? null : judgeIPv6(value);
  }
  const value = parseIPv4(text);
  return value === null ? null : judgeIPv4(value);
}

function normaliseHost(raw: string): string {
  return raw.toLowerCase().replace(/^\[/, "").replace(/\]$/, "").replace(/\.+$/, "");
}

function isIpLiteral(host: string): boolean {
  return host.includes(":") || /^\d+(\.\d+)*$/.test(host);
}

const INTERNAL_SUFFIXES: readonly string[] = [
  "localhost",
  "local",
  "internal",
  "lan",
  "home.arpa",
  "localdomain",
  "intranet",
  "corp",
  "home",
];

function isInternalName(host: string): boolean {
  if (host === "localhost") return true;
  return INTERNAL_SUFFIXES.some((suffix) => host.endsWith(`.${suffix}`));
}

/** The host's own shape: an IP literal against the ranges, else the internal names and the public suffix. */
function hostVerdict(host: string): Verdict {
  if (isIpLiteral(host)) return judgeIpText(host) ?? NOT_AN_IP;
  if (isInternalName(host)) return refused("internal_name");
  // tldts reads an unknown TLD as a suffix, so shop.example.test keeps the domain example.test and passes,
  // while a bare intranet or router name has no registrable domain and is refused.
  if (getDomain(host, { allowPrivateDomains: true }) === null) return refused("no_public_suffix");
  return OK;
}

/** Scheme, credentials, port and the host's shape of one address. */
function addressVerdict(address: string | URL): {
  readonly verdict: Verdict;
  readonly host: string;
} {
  let url: URL;
  if (typeof address === "string") {
    try {
      url = new URL(address);
    } catch {
      // Not a web address at all; the closest refusal we can name is the scheme.
      return { verdict: refused("scheme"), host: "" };
    }
  } else {
    url = address;
  }
  let verdict = OK;
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    verdict = refused("scheme");
  } else if (url.username !== "" || url.password !== "") {
    verdict = refused("credentials");
  } else if (url.port !== "" && url.port !== "80" && url.port !== "443") {
    verdict = refused("port");
  } else {
    verdict = hostVerdict(normaliseHost(url.hostname));
  }
  return { verdict, host: normaliseHost(url.hostname) };
}

export function createPublicAddressPolicy(options?: {
  readonly resolve?: Resolver;
}): PublicAddressPolicy {
  const resolve = options?.resolve ?? defaultResolver;
  // One resolver answer per host for the life of the policy; the promise is cached so concurrent checks share one call.
  const dnsCache = new Map<string, Promise<Addresses>>();

  const lookedUp = (host: string): Promise<Addresses> => {
    const cached = dnsCache.get(host);
    if (cached !== undefined) return cached;
    const pending: Promise<Addresses> = (async (): Promise<Addresses> => {
      let answers: readonly string[];
      try {
        answers = [...(await resolve(host))];
      } catch {
        return { ok: false, reason: "dns_failed" };
      }
      if (answers.length === 0) return { ok: false, reason: "dns_failed" };
      for (const answer of answers) {
        const judged = judgeIpText(answer);
        if (judged === null) return { ok: false, reason: "dns_failed" };
        if (!judged.ok) return { ok: false, reason: "dns_private" };
      }
      return { ok: true, addresses: answers };
    })();
    dnsCache.set(host, pending);
    return pending;
  };

  const addressesOf = async (host: string): Promise<Addresses> => {
    const shape = hostVerdict(host);
    if (!shape.ok) return shape;
    if (isIpLiteral(host)) return { ok: true, addresses: [host.replace(/^\[|\]$/gu, "")] };
    return lookedUp(host);
  };

  const checkHostFull = async (host: string): Promise<Verdict> => {
    const found = await addressesOf(host);
    return found.ok ? OK : refused(found.reason);
  };

  return {
    checkShape(address: string | URL): Verdict {
      return addressVerdict(address).verdict;
    },
    async checkAddress(address: string | URL): Promise<Verdict> {
      const { verdict, host } = addressVerdict(address);
      if (!verdict.ok) return verdict;
      return checkHostFull(host);
    },
    async checkHost(host: string): Promise<Verdict> {
      return checkHostFull(normaliseHost(host));
    },
    async addresses(host: string): Promise<Addresses> {
      return addressesOf(normaliseHost(host));
    },
    checkIp(ip: string): Verdict {
      // An address we cannot parse is not proven public, so it is refused.
      return judgeIpText(ip) ?? NOT_AN_IP;
    },
    checkResponse(serverAddr: { readonly ipAddress: string } | null | undefined): Verdict {
      if (serverAddr === null || serverAddr === undefined) return OK;
      // Same fail-closed rule as checkIp: the browser gave us an address, so it must be public.
      return judgeIpText(serverAddr.ipAddress) ?? NOT_AN_IP;
    },
  };
}
