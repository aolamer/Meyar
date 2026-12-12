import { describe, expect, it } from "vitest";
import type { AddressReason, Resolver, Verdict } from "../src/research/address-policy.js";
import { createPublicAddressPolicy, defaultResolver } from "../src/research/address-policy.js";

const OK: Verdict = { ok: true };

function refused(reason: AddressReason): Verdict {
  return { ok: false, reason };
}

/** A resolver that answers only for the hosts in its table and counts every question it is asked. */
function fakeResolver(table: Record<string, readonly string[]>): {
  resolve: Resolver;
  calls: () => number;
} {
  let calls = 0;
  const resolve: Resolver = async (host) => {
    calls += 1;
    const answers = table[host];
    if (answers === undefined) throw new Error(`no answer for ${host}`);
    return answers;
  };
  return { resolve, calls: () => calls };
}

describe("checkIp, the refused IPv4 ranges", () => {
  const refusedAddresses = [
    "0.0.0.0",
    "0.255.255.255",
    "10.0.0.0",
    "10.201.3.4",
    "10.255.255.255",
    "100.64.0.0",
    "100.100.1.1",
    "100.127.255.255",
    "127.0.0.0",
    "127.42.42.42",
    "127.255.255.255",
    "169.254.0.0",
    "169.254.169.254",
    "169.254.255.255",
    "172.16.0.0",
    "172.20.1.2",
    "172.31.255.255",
    "192.0.0.0",
    "192.0.0.128",
    "192.0.0.255",
    "192.168.0.0",
    "192.168.1.1",
    "192.168.255.255",
    "198.18.0.0",
    "198.19.44.2",
    "198.19.255.255",
    "224.0.0.0",
    "224.0.0.1",
    "239.255.255.255",
    "240.0.0.0",
    "250.1.2.3",
    "255.255.255.255",
  ];

  it.each(refusedAddresses)("refuses %s", (ip) => {
    const policy = createPublicAddressPolicy();
    expect(policy.checkIp(ip)).toEqual(refused("ip_range"));
  });

  it("passes public addresses, including the first address past each refused range", () => {
    const policy = createPublicAddressPolicy();
    for (const ip of [
      "8.8.8.8",
      "93.184.216.34",
      "100.63.255.255",
      "100.128.0.0",
      "172.15.255.255",
      "172.32.0.1",
      "192.167.255.255",
      "192.169.0.1",
      "198.17.255.255",
      "198.20.0.1",
      "223.255.255.255",
    ]) {
      expect(policy.checkIp(ip)).toEqual(OK);
    }
  });
});

describe("checkIp, the refused IPv6 ranges and forms", () => {
  it("refuses loopback, link-local, unique-local, multicast, documentation and IPv4-mapped forms", () => {
    const policy = createPublicAddressPolicy();
    for (const ip of [
      "::",
      "::1",
      "fe80::1",
      "fe80::",
      "fc00::1",
      "fd12:3456:789a::1",
      "ff02::1",
      "2001:db8::1",
      "::ffff:127.0.0.1",
      "::ffff:7f00:1",
      "::127.0.0.1",
    ]) {
      expect(policy.checkIp(ip)).toEqual(refused("ip_range"));
    }
  });

  it("passes a global unicast address", () => {
    const policy = createPublicAddressPolicy();
    expect(policy.checkIp("2606:2800:220:1:248:1893:25c8:1946")).toEqual(OK);
  });
});

describe("checkShape", () => {
  const policy = createPublicAddressPolicy({ resolve: fakeResolver({}).resolve });

  it("refuses schemes other than http and https", () => {
    expect(policy.checkShape("ftp://shop.example.test/")).toEqual(refused("scheme"));
    expect(policy.checkShape("file:///tmp/x")).toEqual(refused("scheme"));
    expect(policy.checkShape("javascript:alert(1)")).toEqual(refused("scheme"));
    expect(policy.checkShape("data:text/plain,hi")).toEqual(refused("scheme"));
    expect(policy.checkShape("shop.example.test")).toEqual(refused("scheme"));
  });

  it("refuses an address with a user name or a password", () => {
    expect(policy.checkShape("http://user:pass@shop.example.test/")).toEqual(
      refused("credentials"),
    );
    expect(policy.checkShape("http://user@shop.example.test/")).toEqual(refused("credentials"));
  });

  it("refuses a port other than 80 and 443", () => {
    expect(policy.checkShape("http://shop.example.test:8080/")).toEqual(refused("port"));
    expect(policy.checkShape("https://shop.example.test:8443/")).toEqual(refused("port"));
  });

  it("refuses decimal, hex and octal spellings of a loopback address", () => {
    expect(policy.checkShape("http://2130706433/")).toEqual(refused("ip_range"));
    expect(policy.checkShape("http://0x7f.1/")).toEqual(refused("ip_range"));
    expect(policy.checkShape("http://0177.0.0.1/")).toEqual(refused("ip_range"));
    expect(policy.checkShape("http://[::1]/")).toEqual(refused("ip_range"));
  });

  it("refuses internal names", () => {
    for (const host of [
      "localhost",
      "a.localhost",
      "printer.local",
      "db.internal",
      "nas.lan",
      "gateway.home.arpa",
      "server.localdomain",
      "mail.intranet",
      "wiki.corp",
      "router.home",
    ]) {
      expect(policy.checkShape(`http://${host}/`)).toEqual(refused("internal_name"));
    }
  });

  it("refuses a host with no registrable domain, but passes one under an unknown TLD", () => {
    expect(policy.checkShape("http://router/")).toEqual(refused("no_public_suffix"));
    expect(policy.checkShape("http://intranet/")).toEqual(refused("no_public_suffix"));
    expect(policy.checkShape("http://shop.example.test/")).toEqual(OK);
  });

  it("judges a trailing dot and a mixed-case host by the normalised name", () => {
    expect(policy.checkShape("http://localhost./")).toEqual(refused("internal_name"));
    expect(policy.checkShape("HTTP://LocalHost/")).toEqual(refused("internal_name"));
    expect(policy.checkShape("HTTP://Shop.Example.Test./")).toEqual(OK);
  });

  it("passes the default port, 80, 443 and public hosts", () => {
    expect(policy.checkShape("http://shop.example.test:80/")).toEqual(OK);
    expect(policy.checkShape("http://shop.example.test/")).toEqual(OK);
    expect(policy.checkShape("https://shop.example.test/")).toEqual(OK);
    expect(policy.checkShape("https://shop.example.test:443/")).toEqual(OK);
    expect(policy.checkShape("https://93.184.216.34/")).toEqual(OK);
  });

  it("never calls the resolver", () => {
    const fake = fakeResolver({});
    const noDnsPolicy = createPublicAddressPolicy({ resolve: fake.resolve });
    for (const address of [
      "ftp://shop.example.test/",
      "http://user:pass@shop.example.test/",
      "http://shop.example.test:8080/",
      "http://localhost/",
      "http://router/",
      "http://127.0.0.1/",
      "http://[::1]/",
      "https://shop.example.test/",
      "https://93.184.216.34/",
    ]) {
      noDnsPolicy.checkShape(address);
    }
    expect(fake.calls()).toBe(0);
  });
});

describe("checkAddress and checkHost with a fake resolver", () => {
  it("passes when every DNS answer is public", async () => {
    const fake = fakeResolver({
      "shop.example.test": ["93.184.216.34", "2606:2800:220:1:248:1893:25c8:1946"],
    });
    const policy = createPublicAddressPolicy({ resolve: fake.resolve });
    expect(await policy.checkAddress("https://shop.example.test/")).toEqual(OK);
    expect(await policy.checkHost("shop.example.test")).toEqual(OK);
    expect(fake.calls()).toBe(1);
  });

  it("refuses with dns_private when one answer among public ones is private", async () => {
    const fake = fakeResolver({
      "mixed.example.test": ["93.184.216.34", "10.0.0.5", "2606:2800:220:1:248:1893:25c8:1946"],
    });
    const policy = createPublicAddressPolicy({ resolve: fake.resolve });
    expect(await policy.checkAddress("https://mixed.example.test/")).toEqual(
      refused("dns_private"),
    );
    expect(await policy.checkHost("mixed.example.test")).toEqual(refused("dns_private"));
    expect(fake.calls()).toBe(1);
  });

  it("refuses with dns_failed when the resolver rejects", async () => {
    const resolve: Resolver = async () => {
      throw new Error("resolver down");
    };
    const policy = createPublicAddressPolicy({ resolve });
    expect(await policy.checkHost("shop.example.test")).toEqual(refused("dns_failed"));
    expect(await policy.checkHost("shop.example.test")).toEqual(refused("dns_failed"));
  });

  it("refuses with dns_failed when the resolver returns no answer", async () => {
    const resolve: Resolver = async () => [];
    const policy = createPublicAddressPolicy({ resolve });
    expect(await policy.checkAddress("https://shop.example.test/")).toEqual(refused("dns_failed"));
  });

  it("asks the resolver once per host, across checkAddress and checkHost and refused verdicts", async () => {
    const fake = fakeResolver({
      "shop.example.test": ["93.184.216.34"],
      "broken.example.test": [],
    });
    const policy = createPublicAddressPolicy({ resolve: fake.resolve });
    await policy.checkAddress("https://shop.example.test/");
    await policy.checkHost("shop.example.test");
    await policy.checkAddress("http://SHOP.EXAMPLE.TEST/other");
    await policy.checkHost("broken.example.test");
    await policy.checkHost("broken.example.test");
    expect(fake.calls()).toBe(2);
  });

  it("never asks the resolver for an IP literal or a shape failure", async () => {
    const fake = fakeResolver({ "shop.example.test": ["93.184.216.34"] });
    const policy = createPublicAddressPolicy({ resolve: fake.resolve });
    expect(await policy.checkAddress("http://127.0.0.1/")).toEqual(refused("ip_range"));
    expect(await policy.checkAddress("https://93.184.216.34/")).toEqual(OK);
    expect(await policy.checkAddress("https://[::1]/")).toEqual(refused("ip_range"));
    expect(await policy.checkAddress("ftp://shop.example.test/")).toEqual(refused("scheme"));
    expect(fake.calls()).toBe(0);
  });
});

describe("checkResponse", () => {
  const policy = createPublicAddressPolicy({ resolve: fakeResolver({}).resolve });

  it("accepts an unknown server address", () => {
    expect(policy.checkResponse(null)).toEqual(OK);
    expect(policy.checkResponse(undefined)).toEqual(OK);
  });

  it("refuses a server address in a refused range, including the IPv4-mapped form", () => {
    expect(policy.checkResponse({ ipAddress: "10.0.0.5" })).toEqual(refused("ip_range"));
    expect(policy.checkResponse({ ipAddress: "127.0.0.1" })).toEqual(refused("ip_range"));
    expect(policy.checkResponse({ ipAddress: "::ffff:10.0.0.1" })).toEqual(refused("ip_range"));
    expect(policy.checkResponse({ ipAddress: "fe80::1" })).toEqual(refused("ip_range"));
  });

  it("accepts a public server address", () => {
    expect(policy.checkResponse({ ipAddress: "93.184.216.34" })).toEqual(OK);
    expect(policy.checkResponse({ ipAddress: "2606:2800:220:1:248:1893:25c8:1946" })).toEqual(OK);
  });
});

describe("IPv6 forms that carry an IPv4 address", () => {
  const policy = createPublicAddressPolicy();
  it("judges NAT64 and 6to4 by the address they carry", () => {
    expect(policy.checkIp("64:ff9b::7f00:1")).toEqual(refused("ip_range"));
    expect(policy.checkIp("64:ff9b::a00:1")).toEqual(refused("ip_range"));
    expect(policy.checkIp("64:ff9b::5db8:d822")).toEqual(OK);
    expect(policy.checkIp("2002:7f00:1::")).toEqual(refused("ip_range"));
    expect(policy.checkIp("2002:c0a8:101::")).toEqual(refused("ip_range"));
    expect(policy.checkIp("2002:5db8:d822::")).toEqual(OK);
  });
  it("refuses Teredo, which hides the address", () => {
    expect(policy.checkIp("2001:0:4136:e378:8000:63bf:3fff:fdd2")).toEqual(refused("ip_range"));
  });
});

describe("defaultResolver", () => {
  it("answers with addresses for localhost, as the system hosts file resolves it", async () => {
    const answers = await defaultResolver("localhost");
    expect(answers.length).toBeGreaterThan(0);
    expect(answers).toContain("127.0.0.1");
  });
});
