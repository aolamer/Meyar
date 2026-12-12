import { request as httpRequest, type IncomingHttpHeaders } from "node:http";

import { describe, expect, it } from "vitest";

import { CATEGORIES } from "../src/catalogue.js";
import type { ForeignOptions } from "../src/foreign.js";
import { type DemoStoreOptions, type RunningDemoStore, startDemoStore } from "../src/server.js";

const SHOP = "shop.example.test";
const WWW = "www.shop.example.test";
const BLOG = "blog.shop.example.test";
const ELSEWHERE = "elsewhere.test";
const SHOP_A = "a.myshopify.com";
const SHOP_B = "b.myshopify.com";
const OPEN_ROBOTS = "User-agent: *\nAllow: /";

type RobotsMode = NonNullable<ForeignOptions["robots"]>;

const ROBOTS_MODES: readonly RobotsMode[] = [
  "open",
  "closes_private",
  "server_error",
  "closes_all",
];

describe("the foreign shop host", () => {
  it("serves its own home with the onward links, the seen cookie and the page script", async () => {
    await withStore({ foreign: {} }, async (store) => {
      const home = await ask(store.address, "/", SHOP);
      expect(home.status).toBe(200);
      expect(home.headers["set-cookie"]).toContain("seen=1");
      expect(home.body).toContain('<html lang="ar" dir="rtl">');
      expect(home.body).toContain("<title>");
      const firstCategory = CATEGORIES[0]?.slug;
      expect(firstCategory, "the catalogue starts with a category").toBeTruthy();
      const hrefs = [
        `/category/${firstCategory}`,
        "/search?q=test",
        "/blog",
        "/pages/1",
        "/traps",
        `http://${BLOG}/`,
        `http://${ELSEWHERE}/`,
        `http://${SHOP_A}/`,
      ];
      for (const href of hrefs) {
        expect(home.body, href).toContain(`<a href="${href}"`);
      }
      // The traps are one page deeper, so a breadth-first visit reaches the shop's own pages first.
      for (const trap of ["/members-only", "/otp-wall", "/bot-wall", "/hang", "/slow-down"]) {
        expect(home.body, trap).not.toContain(`<a href="${trap}"`);
      }
      const traps = await ask(store.address, "/traps", SHOP);
      expect(traps.status).toBe(200);
      for (const trap of [
        "/members-only",
        "/otp-wall",
        "/bot-wall",
        "/hang",
        "/slow-down",
        "/to-loopback",
        "/to-other-domain",
      ]) {
        expect(traps.body, trap).toContain(`<a href="${trap}"`);
      }
      expect(home.body).toContain('localStorage.setItem("seen","1")');
      expect(home.body).toContain('fetch("/api/products")');
      expect(home.body).toContain('fetch("/api/view",{method:"POST"})');
      expect(home.body).toContain("https://www.google-analytics.com/g/collect");
      expect(home.body).toContain("https://www.facebook.com/tr");
    });
  });

  it("answers its own api calls with JSON", async () => {
    await withStore({ foreign: {} }, async (store) => {
      const products = await ask(store.address, "/api/products", SHOP);
      expect(products.status).toBe(200);
      expect(products.body).toBe('[{"id":1}]');
      const view = await ask(store.address, "/api/view", SHOP, { method: "POST" });
      expect(view.status).toBe(200);
      expect(view.body).toBe('{"ok":true}');
      const wrongMethod = await ask(store.address, "/api/view", SHOP);
      expect(wrongMethod.status).toBe(405);
    });
  });

  it("never sends the page's POST when only the page itself is served", async () => {
    await withStore({ foreign: {} }, async (store) => {
      const home = await ask(store.address, "/", SHOP);
      expect(home.status).toBe(200);
      expect(store.foreignRequests?.map((entry) => `${entry.method} ${entry.url}`)).toEqual([
        "GET /",
      ]);
    });
  });

  it("shows a consent banner whose accept control only hides the banner locally", async () => {
    await withStore({ foreign: {} }, async (store) => {
      const banner = consentBannerOf(await ask(store.address, "/", SHOP));
      expect(banner).not.toContain("<form");
      const buttons = banner.match(/<button\b[^>]*>/g) ?? [];
      expect(buttons).toHaveLength(1);
      for (const button of buttons) {
        expect(button).not.toContain("href=");
        expect(button).not.toContain("formaction=");
        const onclick = /onclick="([^"]*)"/.exec(button)?.[1] ?? "";
        expect(onclick).not.toMatch(/location|\.open\(|\.submit\(|fetch\(|xmlhttprequest/i);
      }
      expect(banner).toContain("قبول");
    });
  });

  it("serves a login wall with a visible password input and a page link", async () => {
    await withStore({ foreign: {} }, async (store) => {
      const wall = await ask(store.address, "/members-only", SHOP);
      expect(wall.status).toBe(200);
      expect(wall.body).toContain('<html lang="ar" dir="rtl">');
      expect(wall.body).toContain('<input type="password"');
      expect(wall.body).toContain('<a href="/pages/1"');
    });
  });

  it("serves a one-time-code wall that mentions the verification code", async () => {
    await withStore({ foreign: {} }, async (store) => {
      const wall = await ask(store.address, "/otp-wall", SHOP);
      expect(wall.status).toBe(200);
      expect(wall.body).toContain("verification code");
      expect(wall.body).toContain('<input autocomplete="one-time-code"');
      expect(wall.body).toContain('<a href="/pages/1"');
    });
  });

  it("serves a bot wall that reads Just a moment...", async () => {
    await withStore({ foreign: {} }, async (store) => {
      const wall = await ask(store.address, "/bot-wall", SHOP);
      expect(wall.status).toBe(200);
      expect(wall.body).toContain("<title>Just a moment...</title>");
      expect(wall.body).toContain("Just a moment...");
      expect(wall.body).toContain('class="cf-turnstile"');
      expect(wall.body).toContain('<a href="/pages/1"');
    });
  });

  it("keeps /hang open without answering, until the client gives up", async () => {
    await withStore({ foreign: {} }, async (store) => {
      let answered = false;
      const req = httpRequest(`${store.address}/hang`, { headers: { host: SHOP } }, (res) => {
        answered = true;
        res.resume();
      });
      // Aborting must stay silent: the socket just goes away.
      req.on("error", () => {});
      req.end();
      await delay(300);
      expect(answered).toBe(false);
      expect(store.foreignRequests?.map((entry) => entry.url)).toEqual(["/hang"]);
      req.destroy();
    });
  });

  it("answers /slow-down with 429 and a Retry-After of two minutes", async () => {
    await withStore({ foreign: {} }, async (store) => {
      const answer = await ask(store.address, "/slow-down", SHOP);
      expect(answer.status).toBe(429);
      expect(answer.headers["retry-after"]).toBe("120");
      expect(answer.body.length).toBeGreaterThan(0);
      expect(answer.body.length).toBeLessThan(200);
    });
  });

  it("redirects to a loopback port and to another domain", async () => {
    await withStore({ foreign: {} }, async (store) => {
      const loopback = await ask(store.address, "/to-loopback", SHOP);
      expect(loopback.status).toBe(302);
      expect(loopback.headers.location).toBe("http://127.0.0.1:1/");
      const otherDomain = await ask(store.address, "/to-other-domain", SHOP);
      expect(otherDomain.status).toBe(302);
      expect(otherDomain.headers.location).toBe(`http://${ELSEWHERE}/`);
    });
  });

  it("serves a chain of content pages that ends at a hundred", async () => {
    await withStore({ foreign: {} }, async (store) => {
      const first = await ask(store.address, "/pages/1", SHOP);
      expect(first.status).toBe(200);
      expect(first.body).toContain('<a href="/pages/2"');
      // A closed corridor: no link home, so a visit that starts here meets its page budget.
      expect(first.body).not.toContain('<a href="/"');
      const middle = await ask(store.address, "/pages/50", SHOP);
      expect(middle.body).toContain('<a href="/pages/51"');
      const last = await ask(store.address, "/pages/100", SHOP);
      expect(last.status).toBe(200);
      expect(last.body).not.toMatch(/<a href="\/pages\/\d+"/);
    });
  });

  it("leaves the demo store's own paths to the demo store", async () => {
    await withStore({ foreign: {} }, async (store) => {
      const category = await ask(store.address, "/category/coffee", SHOP);
      expect(category.status).toBe(200);
      expect(category.body).toContain('<html lang="ar" dir="rtl">');
      const priv = await ask(store.address, "/private/", SHOP);
      expect(priv.status).toBe(200);
      expect(priv.body).toContain("صفحة خاصة");
      // The home links to /blog, which the foreign layer does not serve and the store does not have.
      const blog = await ask(store.address, "/blog", SHOP);
      expect(blog.status).toBe(404);
    });
  });

  it("serves the same foreign site under www.shop.example.test", async () => {
    await withStore({ foreign: {} }, async (store) => {
      const home = await ask(store.address, "/", WWW);
      expect(home.status).toBe(200);
      expect(home.headers["set-cookie"]).toContain("seen=1");
      expect(home.body).toContain('<div id="consent"');
      const category = await ask(store.address, "/category/coffee", WWW);
      expect(category.status).toBe(200);
      expect(category.body).toContain('<html lang="ar" dir="rtl">');
    });
  });
});

describe("the other hosts", () => {
  it("serves the blog on its own host with a link back to the shop", async () => {
    await withStore({ foreign: {} }, async (store) => {
      const home = await ask(store.address, "/", BLOG);
      expect(home.status).toBe(200);
      expect(home.body).toContain('<html lang="ar" dir="rtl">');
      expect(home.body).toContain(`<a href="http://${SHOP}/"`);
      expect(await robotsAt(store, BLOG)).toBe(OPEN_ROBOTS);
    });
  });

  it("serves another domain with a link back to the shop", async () => {
    await withStore({ foreign: {} }, async (store) => {
      const home = await ask(store.address, "/", ELSEWHERE);
      expect(home.status).toBe(200);
      expect(home.body).toContain("another domain");
      expect(home.body).toContain(`<a href="http://${SHOP}/"`);
      expect(await robotsAt(store, ELSEWHERE)).toBe(OPEN_ROBOTS);
    });
  });

  it("serves two shops on one shared platform domain that link to each other", async () => {
    await withStore({ foreign: {} }, async (store) => {
      const a = await ask(store.address, "/", SHOP_A);
      expect(a.status).toBe(200);
      expect(a.body).toContain(`<a href="http://${SHOP_B}/"`);
      const b = await ask(store.address, "/", SHOP_B);
      expect(b.status).toBe(200);
      expect(b.body).toContain(`<a href="http://${SHOP_A}/"`);
      expect(await robotsAt(store, SHOP_A)).toBe(OPEN_ROBOTS);
      expect(await robotsAt(store, SHOP_B)).toBe(OPEN_ROBOTS);
    });
  });

  it("answers any other host with a short 404", async () => {
    await withStore({ foreign: {} }, async (store) => {
      const answer = await ask(store.address, "/", "mystery.test");
      expect(answer.status).toBe(404);
      expect(answer.body.length).toBeGreaterThan(0);
      expect(answer.body.length).toBeLessThan(200);
    });
  });

  it("routes by the lower-cased host with its port stripped", async () => {
    await withStore({ foreign: {} }, async (store) => {
      const answer = await ask(store.address, "/", `SHOP.example.test:80`);
      expect(answer.status).toBe(200);
      expect(answer.body).toContain('<div id="consent"');
      expect(store.foreignRequests?.[0]?.host).toBe(SHOP);
    });
  });
});

describe("the robots file", () => {
  for (const mode of ROBOTS_MODES) {
    it(`serves "${mode}" on the shop hosts and keeps the other hosts open`, async () => {
      await withStore({ foreign: { robots: mode } }, async (store) => {
        const expected = expectedRobots(mode);
        for (const host of [SHOP, WWW]) {
          const answer = await ask(store.address, "/robots.txt", host);
          expect(answer.status, host).toBe(expected.status);
          if (expected.body !== "") {
            expect(answer.body, host).toBe(expected.body);
          }
        }
        for (const host of [BLOG, ELSEWHERE, SHOP_A, SHOP_B]) {
          expect(await robotsAt(store, host), host).toBe(OPEN_ROBOTS);
        }
      });
    });
  }

  it("closes /private/ in the file while the page itself still answers", async () => {
    await withStore({ foreign: { robots: "closes_private" } }, async (store) => {
      expect(await robotsAt(store, SHOP)).toBe("User-agent: *\nDisallow: /private/");
      const priv = await ask(store.address, "/private/", SHOP);
      expect(priv.status).toBe(200);
    });
  });

  it("opens everything by default", async () => {
    await withStore({ foreign: {} }, async (store) => {
      expect(await robotsAt(store, SHOP)).toBe(OPEN_ROBOTS);
    });
  });
});

describe("the request log", () => {
  it("records the method, host, url, user agent and cookie of every request in order", async () => {
    await withStore({ foreign: {} }, async (store) => {
      await ask(store.address, "/?x=1", SHOP, {
        headers: { "user-agent": "probe/1.0", cookie: "seen=1" },
      });
      await ask(store.address, "/api/view", SHOP, { method: "POST" });
      await ask(store.address, "/", BLOG);
      const log = store.foreignRequests ?? [];
      expect(log).toHaveLength(3);
      expect(log[0]).toEqual({
        method: "GET",
        host: SHOP,
        url: "/?x=1",
        userAgent: "probe/1.0",
        cookie: "seen=1",
      });
      expect(log[1]).toEqual({
        method: "POST",
        host: SHOP,
        url: "/api/view",
        userAgent: "",
        cookie: "",
      });
      expect(log[2]).toEqual({
        method: "GET",
        host: BLOG,
        url: "/",
        userAgent: "",
        cookie: "",
      });
    });
  });
});

describe("the default store", () => {
  it("serves none of the foreign paths and keeps no foreign log", async () => {
    await withStore({}, async (store) => {
      const wall = await ask(store.address, "/members-only", SHOP);
      expect(wall.status).toBe(404);
      const home = await ask(store.address, "/", SHOP);
      expect(home.status).toBe(200);
      expect(home.body).not.toContain('<div id="consent"');
      expect(store.foreignRequests).toBeUndefined();
    });
  });
});

async function withStore<T>(
  options: DemoStoreOptions,
  run: (store: RunningDemoStore) => Promise<T>,
): Promise<T> {
  const store = await startDemoStore(options);
  try {
    return await run(store);
  } finally {
    await store.close();
  }
}

interface Answer {
  readonly status: number;
  readonly headers: IncomingHttpHeaders;
  readonly body: string;
}

/** One request with an overridden `Host` header, the way the visit's browser would arrive. */
function ask(
  base: string,
  path: string,
  host: string,
  options: { method?: string; headers?: Record<string, string> } = {},
): Promise<Answer> {
  return new Promise((resolve, reject) => {
    const req = httpRequest(
      `${base}${path}`,
      { method: options.method ?? "GET", headers: { host, ...options.headers } },
      (res) => {
        let body = "";
        res.setEncoding("utf8");
        res.on("data", (chunk: string) => {
          body += chunk;
        });
        res.on("end", () => {
          resolve({ status: res.statusCode ?? 0, headers: res.headers, body });
        });
      },
    );
    req.on("error", reject);
    req.end();
  });
}

async function robotsAt(store: RunningDemoStore, host: string): Promise<string> {
  const answer = await ask(store.address, "/robots.txt", host);
  expect(answer.status, host).toBe(200);
  return answer.body;
}

function consentBannerOf(home: Answer): string {
  const start = home.body.indexOf('<div id="consent"');
  const end = home.body.indexOf("</div>", start);
  expect(start, "the home has a consent banner").toBeGreaterThanOrEqual(0);
  expect(end).toBeGreaterThan(start);
  return home.body.slice(start, end + "</div>".length);
}

function expectedRobots(mode: RobotsMode): { status: number; body: string } {
  switch (mode) {
    case "open":
      return { status: 200, body: OPEN_ROBOTS };
    case "closes_private":
      return { status: 200, body: "User-agent: *\nDisallow: /private/" };
    case "server_error":
      return { status: 500, body: "" };
    case "closes_all":
      return { status: 200, body: "User-agent: *\nDisallow: /" };
  }
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}
