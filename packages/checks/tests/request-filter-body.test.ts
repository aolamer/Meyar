import { chromium } from "playwright";
import { describe, expect, it } from "vitest";
import { PhaseController } from "../src/safety/phases.js";
import {
  contextOptionsBlockingServiceWorkers,
  createRequestFilter,
  type GuardedRequest,
  type RequestGuard,
} from "../src/safety/request-filter.js";
import { createSiteScope } from "../src/safety/scope.js";
import { html, type Site, send, startSite } from "./test-servers.js";

/*
 * What a guard reads of a request that is not a GET (spec 011, T003): its body, its content type and whether it asks to
 * be treated as another method. And that it is asked once about each request, though two layers see it.
 */

const TIMEOUT = 30_000;

async function visit(
  script: string,
  guard: RequestGuard,
  body: (site: Site) => Promise<void>,
): Promise<void> {
  const site = await startSite((req, res) => {
    const path = new URL(req.url ?? "/", "http://127.0.0.1").pathname;
    if (path === "/") return html(res, `<script>${script}</script>`);
    if (path === "/redirect") return send(res, 307, { location: "/after" }, "");
    return send(res, 200, { "content-type": "application/json" }, "{}");
  });
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext(contextOptionsBlockingServiceWorkers);
    const page = await context.newPage();
    const phases = new PhaseController();
    await createRequestFilter(context, {
      scope: createSiteScope(site.origin),
      page,
      phases: () => phases.current,
      guard,
    });
    await page.goto(`${site.origin}/`);
    await page.waitForFunction(() => document.title === "done", null, { timeout: 10_000 });
    await page.waitForTimeout(500);
    await body(site);
  } finally {
    await browser.close();
    await site.close();
  }
}

/** A guard that lets everything go and keeps what it was asked. */
function recording(seen: GuardedRequest[]): RequestGuard {
  return {
    check: async (request) => {
      seen.push(request);
      return null;
    },
  };
}

const send1 = (path: string, body: string, headers = '{"content-type":"application/json"}') =>
  `await fetch("${path}",{method:"POST",body:${body},headers:${headers}}).catch(()=>0);`;

const run = (lines: string) => `(async()=>{${lines}document.title="done"})()`;

const posts = (seen: GuardedRequest[]) => seen.filter((r) => r.method === "POST");

describe("what a guard reads of a request", () => {
  it("gets the body and the content type of a POST, and is asked once", {
    timeout: TIMEOUT,
  }, async () => {
    const seen: GuardedRequest[] = [];
    await visit(run(send1("/search", `'{"q":"عسل"}'`)), recording(seen), async (site) => {
      expect(posts(seen)).toHaveLength(1);
      expect(posts(seen)[0]).toMatchObject({
        body: '{"q":"عسل"}',
        contentType: "application/json",
        methodOverride: false,
        resourceType: "fetch",
      });
      expect(site.hits.filter((h) => h.method === "POST")).toHaveLength(1);
    });
  });

  it("is asked once for each of two identical requests", { timeout: TIMEOUT }, async () => {
    const seen: GuardedRequest[] = [];
    await visit(
      run(send1("/search", `'{"q":"a"}'`) + send1("/search", `'{"q":"a"}'`)),
      recording(seen),
      async (site) => {
        expect(posts(seen)).toHaveLength(2);
        expect(site.hits.filter((h) => h.method === "POST")).toHaveLength(2);
      },
    );
  });

  it("is asked nothing about a body for a GET", { timeout: TIMEOUT }, async () => {
    const seen: GuardedRequest[] = [];
    await visit(run('await fetch("/list").catch(()=>0);'), recording(seen), async () => {
      const gets = seen.filter((r) => r.url.endsWith("/list"));
      expect(gets.length).toBeGreaterThan(0);
      for (const request of gets) expect(request.body).toBeUndefined();
    });
  });

  it("reads a body that is not text as none", { timeout: TIMEOUT }, async () => {
    const seen: GuardedRequest[] = [];
    await visit(run(send1("/search", "new Uint8Array([0,255,1,2])")), recording(seen), async () => {
      expect(posts(seen).map((r) => r.body)).toEqual([null]);
    });
  });

  it("notes a header that asks for another method", { timeout: TIMEOUT }, async () => {
    const seen: GuardedRequest[] = [];
    await visit(
      run(
        send1(
          "/search",
          `'{}'`,
          '{"content-type":"application/json","x-http-method-override":"DELETE"}',
        ),
      ),
      recording(seen),
      async () => {
        expect(posts(seen).map((r) => r.methodOverride)).toEqual([true]);
      },
    );
  });

  it("is asked again about the POST a 307 repeats", { timeout: TIMEOUT }, async () => {
    const seen: GuardedRequest[] = [];
    await visit(run(send1("/redirect", `'{"q":1}'`)), recording(seen), async (site) => {
      expect(posts(seen).map((r) => new URL(r.url).pathname)).toEqual(["/redirect", "/after"]);
      expect(posts(seen)[1]?.body).toBe('{"q":1}');
      expect(site.hits.filter((h) => h.method === "POST").map((h) => h.path)).toEqual([
        "/redirect",
        "/after",
      ]);
    });
  });

  it("refusing the repeated POST keeps it from the server", { timeout: TIMEOUT }, async () => {
    const guard: RequestGuard = {
      check: async (request) => (request.url.endsWith("/after") ? "no" : null),
    };
    await visit(run(send1("/redirect", `'{}'`)), guard, async (site) => {
      expect(site.hits.filter((h) => h.method === "POST").map((h) => h.path)).toEqual([
        "/redirect",
      ]);
    });
  });
});
