import { afterEach, describe, expect, it } from "vitest";
import {
  ALLOW_ALL,
  DISALLOW_ALL,
  loadRobots,
  parseRobots,
  robotsAllows,
} from "../src/explore/robots.js";
import { createSiteScope } from "../src/safety/scope.js";
import { fetchText } from "../src/static/fetch.js";
import { redirect, type Site, send, startSite } from "./test-servers.js";

const sites: Site[] = [];
afterEach(async () => {
  await Promise.all(sites.splice(0).map((site) => site.close()));
});
async function site(handler: Parameters<typeof startSite>[0]): Promise<Site> {
  const started = await startSite(handler);
  sites.push(started);
  return started;
}

const TEXT = { "content-type": "text/plain; charset=utf-8" };
const options = (origin: string) => ({
  scope: createSiteScope(origin),
  userAgent: "meyar/test",
  deadline: Date.now() + 20_000,
});

describe("reading the robots rules", () => {
  it("applies the group for * when no group names meyar", () => {
    const rules = parseRobots("User-agent: *\nDisallow: /private/");
    expect(robotsAllows(rules, "/private/x")).toBe(false);
    expect(robotsAllows(rules, "/shop")).toBe(true);
  });

  it("uses the group that names meyar, in any case, instead of the group for *", () => {
    const text = "User-agent: *\nDisallow: /\n\nUser-agent: MeYaR\nDisallow: /cart";
    const rules = parseRobots(text);
    expect(robotsAllows(rules, "/cart")).toBe(false);
    expect(robotsAllows(rules, "/shop")).toBe(true);
  });

  it("merges several groups for meyar", () => {
    const rules = parseRobots("User-agent: meyar\nDisallow: /a\n\nUser-agent: meyar\nDisallow: /b");
    expect(robotsAllows(rules, "/a")).toBe(false);
    expect(robotsAllows(rules, "/b")).toBe(false);
    expect(robotsAllows(rules, "/c")).toBe(true);
  });

  it("lets a group naming meyar with no rules allow everything, even under a * group", () => {
    const rules = parseRobots("User-agent: *\nDisallow: /\n\nUser-agent: meyar\n");
    expect(robotsAllows(rules, "/anything")).toBe(true);
  });

  it("lets the longest matching rule win, and allow win a tie in either order", () => {
    const rules = parseRobots(
      [
        "User-agent: *",
        "Disallow: /shop",
        "Allow: /shop/sale",
        "Disallow: /tie",
        "Allow: /tie",
        "Allow: /tie2",
        "Disallow: /tie2",
      ].join("\n"),
    );
    expect(robotsAllows(rules, "/shop/sale/x")).toBe(true);
    expect(robotsAllows(rules, "/shop/other")).toBe(false);
    expect(robotsAllows(rules, "/tie")).toBe(true);
    expect(robotsAllows(rules, "/tie2")).toBe(true);
  });

  it("reads * as any run of characters and a final $ as the end of the address", () => {
    const lines = [
      "User-agent: *",
      "Disallow: /*.pdf$",
      "Disallow: /search?*sort=",
      "Disallow: /a$b",
    ];
    const rules = parseRobots(lines.join("\n"));
    expect(robotsAllows(rules, "/files/a.pdf")).toBe(false);
    expect(robotsAllows(rules, "/files/a.pdf?v=1")).toBe(true);
    expect(robotsAllows(rules, "/search?q=1&sort=price")).toBe(false);
    expect(robotsAllows(rules, "/a$b")).toBe(false);
    expect(robotsAllows(rules, "/ab")).toBe(true);
  });

  it("matches the path and the query as a prefix", () => {
    const rules = parseRobots("User-agent: *\nDisallow: /cart");
    expect(robotsAllows(rules, "/cart?x=1")).toBe(false);
    expect(robotsAllows(rules, "/carts")).toBe(false);
    expect(robotsAllows(rules, "/shop/cart")).toBe(true);
  });

  it("reads an empty disallow as allow-all, keys in any case, and drops comments", () => {
    const text = [
      "# the store's file",
      "USER-AGENT: *   # every robot",
      "DISALLOW:",
      "Sitemap: https://example.test/sitemap.xml",
    ].join("\n");
    expect(robotsAllows(parseRobots(text), "/anything")).toBe(true);
    const commented = parseRobots("User-agent: *\nDisallow: /x # not this\r\nDisallow: /y\r\n");
    expect(robotsAllows(commented, "/xy")).toBe(false);
    expect(robotsAllows(commented, "/y")).toBe(false);
    expect(robotsAllows(commented, "/z")).toBe(true);
  });

  it("ignores rules that come before any user-agent line", () => {
    const rules = parseRobots("Disallow: /\nUser-agent: *\nAllow: /");
    expect(robotsAllows(rules, "/anything")).toBe(true);
  });

  it("allows everything when no group applies, and the two fixed values behave as named", () => {
    const rules = parseRobots("User-agent: googlebot\nDisallow: /");
    expect(robotsAllows(rules, "/")).toBe(true);
    expect(robotsAllows(ALLOW_ALL, "/")).toBe(true);
    expect(robotsAllows(DISALLOW_ALL, "/")).toBe(false);
    expect(robotsAllows(DISALLOW_ALL, "/x?y=1")).toBe(false);
  });
});

describe("fetching a text file without a browser", () => {
  it("reads a text file with a plain GET, no cookie, and the answer's status", async () => {
    const store = await site((_req, res) => send(res, 200, TEXT, "User-agent: *"));
    const fetched = await fetchText(new URL(`${store.origin}/robots.txt`), options(store.origin));
    expect(fetched).toEqual({ ok: true, status: 200, text: "User-agent: *", plain: true });
    expect(store.hits.map((hit) => hit.method)).toEqual(["GET"]);
    expect(store.hits[0]?.cookie).toBeUndefined();
  });

  it("returns a 404 with no text, and a file that is not text is not read", async () => {
    const store = await site((req, res) => {
      if (req.url === "/gone") return send(res, 404, TEXT, "gone");
      if (req.url === "/page") return send(res, 200, { "content-type": "text/html" }, "<p>x</p>");
      return send(res, 200, TEXT, "x");
    });
    const gone = await fetchText(new URL(`${store.origin}/gone`), options(store.origin));
    expect(gone).toEqual({ ok: true, status: 404, text: "", plain: true });
    const page = await fetchText(new URL(`${store.origin}/page`), options(store.origin));
    expect(page).toEqual({ ok: true, status: 200, text: "", plain: false });
  });

  it("follows a redirect inside the store and refuses one that leaves it", async () => {
    const other = await site((_req, res) => send(res, 200, TEXT, "User-agent: *"));
    const store = await site((req, res) => {
      if (req.url === "/inside") return redirect(res, "/real.txt");
      if (req.url === "/real.txt") return send(res, 200, TEXT, "User-agent: *");
      return redirect(res, `${other.origin}/robots.txt`);
    });
    const inside = await fetchText(new URL(`${store.origin}/inside`), options(store.origin));
    expect(inside).toEqual({ ok: true, status: 200, text: "User-agent: *", plain: true });
    const away = await fetchText(new URL(`${store.origin}/leave`), options(store.origin));
    expect(away).toEqual({ ok: false, why: "blocked_by_safety" });
    expect(other.hits).toEqual([]);
  });

  it("stops at a file larger than the cap, and does not wait when the run's time is up", async () => {
    const store = await site((_req, res) => send(res, 200, TEXT, "x".repeat(2000)));
    const big = await fetchText(new URL(store.origin), {
      ...options(store.origin),
      maxBytes: 1000,
    });
    expect(big).toEqual({ ok: false, why: "page_not_reached" });
    const late = { ...options(store.origin), deadline: Date.now() - 1 };
    expect(await fetchText(new URL(store.origin), late)).toEqual({
      ok: false,
      why: "page_not_reached",
    });
    expect(store.hits).toHaveLength(1);
  });

  it("gives up on a server that never answers, when the timeout is reached", async () => {
    const silent = await site(() => undefined);
    const fetched = await fetchText(new URL(`${silent.origin}/robots.txt`), {
      ...options(silent.origin),
      timeoutMs: 200,
    });
    expect(fetched).toEqual({ ok: false, why: "page_not_reached" });
  });
});

describe("loading the robots file for meyar", () => {
  it("answers found, with the rules, for a 200", async () => {
    const store = await site((_req, res) =>
      send(res, 200, TEXT, "User-agent: *\nDisallow: /private/"),
    );
    const { rules, answer } = await loadRobots(store.origin, options(store.origin));
    expect(answer).toBe("found");
    expect(robotsAllows(rules, "/private/x")).toBe(false);
    expect(robotsAllows(rules, "/shop")).toBe(true);
  });

  it("answers found for a file with no content type", async () => {
    const store = await site((_req, res) => send(res, 200, {}, "User-agent: *\nDisallow: /p"));
    const { rules, answer } = await loadRobots(store.origin, options(store.origin));
    expect(answer).toBe("found");
    expect(robotsAllows(rules, "/p")).toBe(false);
  });

  it("answers missing, and allows all, for a 404 or a 410", async () => {
    for (const status of [404, 410]) {
      const store = await site((_req, res) => send(res, status, TEXT, "gone"));
      const { rules, answer } = await loadRobots(store.origin, options(store.origin));
      expect(answer).toBe("missing");
      expect(rules).toEqual(ALLOW_ALL);
    }
  });

  it("answers unreachable, and disallows all, for a 503", async () => {
    const store = await site((_req, res) => send(res, 503, TEXT, "busy"));
    const { rules, answer } = await loadRobots(store.origin, options(store.origin));
    expect(answer).toBe("unreachable");
    expect(rules).toEqual(DISALLOW_ALL);
    expect(robotsAllows(rules, "/shop")).toBe(false);
  });

  it("answers unreachable for a file too large, a refused redirect, or no server", async () => {
    const large = await site((_req, res) => send(res, 200, TEXT, `#${"x".repeat(600 * 1024)}`));
    expect((await loadRobots(large.origin, options(large.origin))).answer).toBe("unreachable");

    const other = await site((_req, res) => send(res, 200, TEXT, "User-agent: *"));
    const leaving = await site((_req, res) => redirect(res, `${other.origin}/robots.txt`));
    expect((await loadRobots(leaving.origin, options(leaving.origin))).answer).toBe("unreachable");
    expect(other.hits).toEqual([]);

    const gone = await startSite((_req, res) => send(res, 200, TEXT, ""));
    const goneOrigin = gone.origin;
    await gone.close();
    expect((await loadRobots(goneOrigin, options(goneOrigin))).answer).toBe("unreachable");
  });

  it("answers missing, and allows all, for an HTML page served at the robots address", async () => {
    const store = await site((_req, res) =>
      send(res, 200, { "content-type": "text/html" }, "<!doctype html><p>home</p>"),
    );
    const { rules, answer } = await loadRobots(store.origin, options(store.origin));
    expect(answer).toBe("missing");
    expect(rules).toEqual(ALLOW_ALL);
  });
});
