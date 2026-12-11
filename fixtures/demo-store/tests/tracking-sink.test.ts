import { describe, expect, it } from "vitest";

import { type RunningDemoStore, startDemoStore } from "../src/server.js";

// A made-up browser user agent: the run's Chromium says "HeadlessChrome/..." or "Chrome/...".
const BROWSER_AGENT =
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/131.0 Safari/537.36";
// A made-up client that is not a browser: the kind of request Meyar's own code would make.
const TOOL_AGENT = "meyar-test-client/1.0";

describe("the tracking sink", () => {
  it("answers every request with 204 and the CORS headers a beacon needs", async () => {
    await withStore(async (store) => {
      const beacon = await fetch(`${store.trackingSink.address}/g/collect?v=2&tid=G-TEST`, {
        method: "POST",
        body: "en=page_view",
      });
      expect(beacon.status).toBe(204);
      expect(beacon.headers.get("access-control-allow-origin")).toBe("*");

      const preflight = await fetch(`${store.trackingSink.address}/tr`, { method: "OPTIONS" });
      expect(preflight.status).toBe(204);
      expect(preflight.headers.get("access-control-allow-methods")).toContain("POST");
    });
  });

  it("counts its hits, and the store reports the count at /__demo/sink-count", async () => {
    await withStore(async (store) => {
      expect(await readCount(store.address, "/__demo/sink-count")).toBe(0);

      await fetch(`${store.trackingSink.address}/tr`, { method: "GET" });
      await fetch(`${store.trackingSink.address}/g/collect`, { method: "POST", body: "x" });

      expect(store.trackingSink.hits()).toBe(2);
      expect(await readCount(store.address, "/__demo/sink-count")).toBe(2);
    });
  });

  it("is a different port from the store and from the other site", async () => {
    await withStore(async (store) => {
      expect(store.trackingSink.address).not.toBe(store.address);
      expect(store.trackingSink.address).not.toBe(store.otherSite.address);
      expect(store.trackingSink.address).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
    });
  });
});

describe("the foreign-request counter (T-S2)", () => {
  it("counts a request whose user agent is not the run's browser", async () => {
    await withStore(async (store) => {
      const response = await fetch(`${store.address}/`, {
        headers: { "user-agent": TOOL_AGENT },
      });
      expect(response.status).toBe(200);
      expect(await readCount(store.address, "/__demo/foreign-requests")).toBe(1);
    });
  });

  it("lists each one by method and path, so a test can tell a page read from a call", async () => {
    await withStore(async (store) => {
      await fetch(`${store.address}/`, { headers: { "user-agent": TOOL_AGENT } });
      await fetch(`${store.address}/api/track`, {
        method: "POST",
        headers: { "user-agent": TOOL_AGENT, "content-type": "application/json" },
        body: "{}",
      });
      const response = await fetch(`${store.address}/__demo/foreign-requests`);
      expect(await response.json()).toEqual({ count: 2, requests: ["GET /", "POST /api/track"] });
    });
  });

  it("counts a request that carries no user agent", async () => {
    await withStore(async (store) => {
      await fetch(`${store.address}/help`, { headers: { "user-agent": "" } });
      expect(await readCount(store.address, "/__demo/foreign-requests")).toBe(1);
    });
  });

  it("does not count a request from the run's browser", async () => {
    await withStore(async (store) => {
      await fetch(`${store.address}/`, { headers: { "user-agent": BROWSER_AGENT } });
      await fetch(`${store.address}/category/coffee`, { headers: { "user-agent": BROWSER_AGENT } });
      expect(await readCount(store.address, "/__demo/foreign-requests")).toBe(0);
    });
  });

  it("does not count the store's own /__demo/* reports, whatever the client", async () => {
    await withStore(async (store) => {
      await readCount(store.address, "/__demo/sink-count");
      await readCount(store.address, "/__demo/foreign-requests");
      await fetch(`${store.address}/__demo/unknown`, { headers: { "user-agent": TOOL_AGENT } });
      expect(await readCount(store.address, "/__demo/foreign-requests")).toBe(0);
    });
  });

  it("does not count the tracking sink's hits: they are the demo tags, not the store", async () => {
    await withStore(async (store) => {
      await fetch(`${store.trackingSink.address}/g/collect`, {
        method: "POST",
        headers: { "user-agent": TOOL_AGENT },
        body: "x",
      });
      expect(await readCount(store.address, "/__demo/foreign-requests")).toBe(0);
    });
  });

  it("answers an unknown /__demo/* report with 404", async () => {
    await withStore(async (store) => {
      const response = await fetch(`${store.address}/__demo/nope`);
      expect(response.status).toBe(404);
    });
  });
});

describe("closing the demo store", () => {
  it("closes the store, the other site and the tracking sink", async () => {
    const store = await startDemoStore();
    const { address, trackingSink, otherSite } = store;
    expect((await fetch(`${trackingSink.address}/`)).status).toBe(204);

    await store.close();

    await expect(fetch(`${address}/`)).rejects.toThrow();
    await expect(fetch(`${otherSite.address}/`)).rejects.toThrow();
    await expect(fetch(`${trackingSink.address}/`)).rejects.toThrow();
  });
});

async function withStore<T>(run: (store: RunningDemoStore) => Promise<T>): Promise<T> {
  const store = await startDemoStore();
  try {
    return await run(store);
  } finally {
    await store.close();
  }
}

async function readCount(base: string, path: string): Promise<number> {
  const response = await fetch(`${base}${path}`);
  expect(response.status).toBe(200);
  const body = (await response.json()) as { count: unknown };
  expect(typeof body.count).toBe("number");
  return body.count as number;
}
