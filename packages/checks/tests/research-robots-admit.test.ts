import { describe, expect, it } from "vitest";
import { loadRobots } from "../src/explore/robots.js";
import { createSiteScope } from "../src/safety/scope.js";
import { startSite } from "./test-servers.js";

/*
 * The robots chain asks the research policy before every request, the first and each redirect, so a
 * redirect to an address the policy refuses is never sent (spec 009, the public-address rule).
 */

const FAR = Date.now() + 60_000;

describe("the robots fetch and the admit hook", () => {
  it("sends nothing when the first address is refused", async () => {
    const site = await startSite((_req, res) => {
      res.writeHead(200, { "content-type": "text/plain" }).end("User-agent: *\nDisallow:");
    });
    try {
      const result = await loadRobots(site.origin, {
        scope: createSiteScope(site.origin),
        userAgent: "Meyar/test",
        deadline: FAR,
        admit: async () => false,
      });
      expect(result.answer).toBe("unreachable");
      expect(site.hits).toHaveLength(0);
    } finally {
      await site.close();
    }
  });

  it("does not follow a redirect to an address the policy refuses", async () => {
    const site = await startSite((req, res) => {
      if (req.url === "/robots.txt") {
        res.writeHead(302, { location: "/internal" }).end();
        return;
      }
      res.writeHead(200, { "content-type": "text/plain" }).end("User-agent: *\nDisallow: /");
    });
    try {
      const result = await loadRobots(site.origin, {
        scope: createSiteScope(site.origin),
        userAgent: "Meyar/test",
        deadline: FAR,
        admit: async (url) => url.pathname !== "/internal",
      });
      expect(result.answer).toBe("unreachable");
      expect(site.hits.map((hit) => hit.path)).not.toContain("/internal");
    } finally {
      await site.close();
    }
  });

  it("reads the file as before when no hook is given or the hook says yes", async () => {
    const site = await startSite((_req, res) => {
      res
        .writeHead(200, { "content-type": "text/plain" })
        .end("User-agent: *\nDisallow: /private/");
    });
    try {
      const base = { scope: createSiteScope(site.origin), userAgent: "Meyar/test", deadline: FAR };
      expect((await loadRobots(site.origin, base)).answer).toBe("found");
      expect((await loadRobots(site.origin, { ...base, admit: async () => true })).answer).toBe(
        "found",
      );
    } finally {
      await site.close();
    }
  });
});
