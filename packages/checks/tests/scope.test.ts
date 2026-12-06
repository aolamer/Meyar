import { describe, expect, it } from "vitest";
import { createSiteScope } from "../src/safety/scope.js";
import { matchSharedHost } from "../src/safety/shared-hosts.js";
import { RunError } from "../src/scan/errors.js";

describe("createSiteScope", () => {
  it("rejects addresses that are not plain http or https", () => {
    for (const storeUrl of [
      "",
      "store.example",
      "ftp://store.example",
      "javascript:alert(1)",
      "https://user@store.example",
      "https://user:secret@store.example",
    ]) {
      expect(() => createSiteScope(storeUrl)).toThrow(RunError);
    }
  });

  it("scopes a normal store to its registrable domain", () => {
    const scope = createSiteScope("https://store.example");
    expect(scope.kind).toBe("registrable-domain");
    expect(scope.value).toBe("store.example");
    expect(scope.extraHost).toBeUndefined();
  });

  it("allows the store host, its ports, its www form and its subdomains", () => {
    const scope = createSiteScope("https://store.example");
    for (const url of [
      "https://store.example/",
      "http://store.example/",
      "https://store.example:8443/category/12",
      "https://www.store.example/",
      "https://cdn.store.example/logo.png",
      "https://STORE.EXAMPLE/Arabic",
      "https://store.example./",
    ]) {
      expect(scope.allows(url), url).toBe(true);
    }
  });

  it("refuses look-alike hosts, other people's subdomains and non-web addresses", () => {
    const scope = createSiteScope("https://store.example");
    for (const url of [
      "https://example.com.evil.net/",
      "https://www.example.com.evil.net/",
      "https://store.example.evil.net/",
      "https://notstore.example/",
      "https://store.example.attacker.test/",
      "https://evil.com/?next=https://store.example/",
      "https://store.example@evil.com/",
      "https://user:secret@store.example/",
      "https://evil.com@store.example/",
      "ftp://store.example/",
      "javascript:store.example",
      "data:text/html,hello",
      "",
      "not a url at all",
    ]) {
      expect(scope.allows(url), url).toBe(false);
    }
  });

  it("treats a Unicode spelling of the store and its punycode form as one site", () => {
    const scope = createSiteScope("https://مثال.إختبار");
    expect(scope.allows("https://xn--mgbh0fb.xn--kgbechtv/")).toBe(true);
    expect(scope.allows(new URL("https://مثال.إختبار/"))).toBe(true);
    expect(scope.allows("https://xn--mgbh0fb.example/")).toBe(false);
  });

  it("honours private suffix lists so one hosted store cannot widen to the host's neighbours", () => {
    const scope = createSiteScope("https://myblog.github.io");
    expect(scope.kind).toBe("registrable-domain");
    expect(scope.value).toBe("myblog.github.io");
    expect(scope.allows("https://myblog.github.io/post")).toBe(true);
    expect(scope.allows("https://other.github.io/")).toBe(false);
    expect(scope.allows("https://myblog.github.io.evil.com/")).toBe(false);
  });

  it("scopes IP and loopback stores to the exact origin", () => {
    const scope = createSiteScope("http://127.0.0.1:8080");
    expect(scope.kind).toBe("exact-origin");
    expect(scope.value).toBe("http://127.0.0.1:8080");
    expect(scope.allows("http://127.0.0.1:8080/product/1")).toBe(true);
    expect(scope.allows("https://127.0.0.1:8080/")).toBe(true);
    for (const url of [
      "http://127.0.0.1:9999/",
      "http://localhost:8080/",
      "http://[::1]:8080/",
      "http://192.168.1.5:8080/",
      "http://127.0.0.1.8080.example.com/",
    ]) {
      expect(scope.allows(url), url).toBe(false);
    }

    const ipv6 = createSiteScope("http://[::1]:4000");
    expect(ipv6.kind).toBe("exact-origin");
    expect(ipv6.allows("http://[::1]:4000/cart")).toBe(true);
    expect(ipv6.allows("http://[::1]:4001/")).toBe(false);

    const loopback = createSiteScope("http://localhost:3000");
    expect(loopback.kind).toBe("exact-origin");
    expect(loopback.allows("http://localhost:3000/")).toBe(true);
    expect(loopback.allows("http://127.0.0.1:3000/")).toBe(false);
    expect(loopback.allows("http://foo.localhost:3000/")).toBe(false);
  });

  it("scopes a single-label host to that host", () => {
    const scope = createSiteScope("http://staging-box:8080");
    expect(scope.allows("http://staging-box:8080/")).toBe(true);
    expect(scope.allows("http://staging-box2:8080/")).toBe(false);
  });
});

describe("shared hosts", () => {
  it("matches salla.sa stores by path prefix only", () => {
    const match = matchSharedHost("salla.sa", "/mystore");
    expect(match).toEqual({ kind: "path-prefix", host: "salla.sa", label: "mystore" });
    expect(matchSharedHost("www.salla.sa", "/mystore")).toEqual({
      kind: "path-prefix",
      host: "salla.sa",
      label: "mystore",
    });
    expect(matchSharedHost("salla.sa", "/")).toEqual({
      kind: "path-prefix",
      host: "salla.sa",
      label: "",
    });
    expect(matchSharedHost("mystore.salla.sa", "/")).toEqual({
      kind: "exact-host",
      host: "mystore.salla.sa",
    });
    expect(matchSharedHost("salla.sa.evil.com", "/mystore")).toBeNull();
    expect(matchSharedHost("evil.com", "/salla.sa/mystore")).toBeNull();
  });

  it("scopes a salla store to its own path and keeps the rest outside", () => {
    const scope = createSiteScope("https://salla.sa/mystore");
    expect(scope.kind).toBe("path-prefix");
    expect(scope.value).toBe("salla.sa/mystore");
    for (const url of [
      "https://salla.sa/mystore",
      "https://salla.sa/mystore/",
      "https://salla.sa/mystore/product/9",
      "http://salla.sa/mystore/cart?ref=x",
      "https://www.salla.sa/mystore/",
    ]) {
      expect(scope.allows(url), url).toBe(true);
    }
    for (const url of [
      "https://salla.sa/",
      "https://salla.sa/mystore2/",
      "https://salla.sa/mystore-others/",
      "https://salla.sa/otherstore",
      "https://salla.sa/MyStore",
      "https://otherstore.salla.sa/",
      "https://salla.sa.evil.com/mystore/",
      "https://evil.com/?url=/mystore",
    ]) {
      expect(scope.allows(url), url).toBe(false);
    }
  });

  it("allows nothing but the home page when the bare salla host is given", () => {
    const scope = createSiteScope("https://salla.sa");
    expect(scope.allows("https://salla.sa/")).toBe(true);
    expect(scope.allows("https://salla.sa/mystore")).toBe(false);
    expect(scope.allows("https://www.salla.sa/")).toBe(true);
  });

  it("matches zid stores as one exact host", () => {
    expect(matchSharedHost("mystore.zid.store", "/")).toEqual({
      kind: "exact-host",
      host: "mystore.zid.store",
    });
    expect(matchSharedHost("zid.store", "/")).toEqual({
      kind: "exact-host",
      host: "zid.store",
    });
    expect(matchSharedHost("mystore.zid.store.evil.com", "/")).toBeNull();
  });

  it("scopes a zid store to its exact host and keeps other stores outside", () => {
    const scope = createSiteScope("https://mystore.zid.store");
    expect(scope.kind).toBe("exact-host");
    expect(scope.value).toBe("mystore.zid.store");
    for (const url of [
      "https://mystore.zid.store/",
      "http://mystore.zid.store:8080/product",
      "https://Mystore.ZID.Store/",
      "https://mystore.zid.store./cart",
    ]) {
      expect(scope.allows(url), url).toBe(true);
    }
    for (const url of [
      "https://otherstore.zid.store/",
      "https://www.mystore.zid.store/",
      "https://zid.store/",
      "https://mystore.zid.store.evil.com/",
      "https://evil.com/?host=mystore.zid.store",
    ]) {
      expect(scope.allows(url), url).toBe(false);
    }
  });
});

describe("extra checkout host", () => {
  it("allows the named host by name, with any port, and nothing else", () => {
    const scope = createSiteScope("https://store.example", "pay.example.com");
    expect(scope.extraHost).toBe("pay.example.com");
    expect(scope.allows("https://store.example/")).toBe(true);
    for (const url of [
      "https://pay.example.com/checkout",
      "http://pay.example.com/",
      "https://pay.example.com:8443/pay",
      "https://www.pay.example.com/",
    ]) {
      expect(scope.allows(url), url).toBe(true);
    }
    for (const url of [
      "https://pay.example.com.evil.net/",
      "https://notpay.example.com/",
      "https://pay.example.org/",
      "https://user@gateway.example.com/",
      "https://gateway.example.com/",
    ]) {
      expect(scope.allows(url), url).toBe(false);
    }
  });

  it("matches the port exactly when the option carries one", () => {
    const scope = createSiteScope("http://127.0.0.1:8080", "pay.example.com:8443");
    expect(scope.extraHost).toBe("pay.example.com:8443");
    expect(scope.allows("https://pay.example.com:8443/pay")).toBe(true);
    expect(scope.allows("https://pay.example.com/pay")).toBe(false);
    expect(scope.allows("https://pay.example.com:9000/pay")).toBe(false);
  });

  it("refuses an extra checkout host that is not a bare host name", () => {
    for (const extra of [
      "https://pay.example.com",
      "pay.example.com/path",
      "not a host at all",
      "",
      "  ",
    ]) {
      expect(() => createSiteScope("https://store.example", extra)).toThrow(RunError);
    }
  });

  it("keeps an exact-origin store strict when an extra host is added", () => {
    const scope = createSiteScope("http://127.0.0.1:8080", "127.0.0.1:9000");
    expect(scope.extraHost).toBe("127.0.0.1:9000");
    expect(scope.allows("http://127.0.0.1:9000/")).toBe(true);
    expect(scope.allows("http://127.0.0.1:8080/")).toBe(true);
    expect(scope.allows("http://127.0.0.1:9021/")).toBe(false);
  });
});

describe("extra checkout host with a port", () => {
  it("allows only that port, including a default one", () => {
    const secure = createSiteScope("https://shop.example.com", "pay.test:443");
    expect(secure.allows("https://pay.test/x")).toBe(true);
    expect(secure.allows("https://pay.test:8443/x")).toBe(false);
    const plain = createSiteScope("https://shop.example.com", "pay.test:80");
    expect(plain.allows("http://pay.test/x")).toBe(true);
    expect(plain.allows("http://pay.test:8080/x")).toBe(false);
  });
});
