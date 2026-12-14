import { request as httpRequest } from "node:http";

import { describe, expect, it } from "vitest";

import { SEARCH_VENDOR_HOST } from "../src/foreign-posts.js";
import { type DemoStoreOptions, type RunningDemoStore, startDemoStore } from "../src/server.js";

const SHOP = "shop.example.test";

interface Answer {
  readonly status: number;
  readonly headers: Record<string, string | string[] | undefined>;
  readonly body: string;
}

function ask(store: RunningDemoStore, path: string, host: string, method = "GET"): Promise<Answer> {
  const url = new URL(store.address);
  return new Promise((resolve, reject) => {
    const request = httpRequest(
      { host: url.hostname, port: url.port, path, method, headers: { host } },
      (response) => {
        const chunks: Buffer[] = [];
        response.on("data", (chunk: Buffer) => chunks.push(chunk));
        response.on("end", () =>
          resolve({
            status: response.statusCode ?? 0,
            headers: response.headers,
            body: Buffer.concat(chunks).toString("utf8"),
          }),
        );
      },
    );
    request.on("error", reject);
    request.end();
  });
}

async function withStore(
  options: DemoStoreOptions,
  run: (store: RunningDemoStore) => Promise<void>,
): Promise<void> {
  const store = await startDemoStore(options);
  try {
    await run(store);
  } finally {
    await store.close();
  }
}

describe("the foreign shop's POST pages", () => {
  it("serves a page whose products only its POST fills in", async () => {
    await withStore({ foreign: {} }, async (store) => {
      const page = await ask(store, "/category/post", SHOP);
      expect(page.status).toBe(200);
      expect(page.body).toContain('<ul id="graphql"></ul>');
      expect(page.body).not.toContain("<li");
      const data = await ask(store, "/graphql", SHOP, "POST");
      expect(JSON.parse(data.body).data.products.length).toBeGreaterThanOrEqual(2);
    });
  });

  it("answers its search on its own host and on the vendor's, which the page may read", async () => {
    await withStore({ foreign: {} }, async (store) => {
      const own = await ask(store, "/multi_search", SHOP, "POST");
      expect(JSON.parse(own.body).results[0].hits.length).toBeGreaterThan(0);
      const vendor = await ask(store, "/1/indexes/*/queries", SEARCH_VENDOR_HOST, "POST");
      expect(vendor.headers["access-control-allow-origin"]).toBe("*");
      expect(JSON.parse(vendor.body).results[0].hits.length).toBeGreaterThan(0);
    });
  });

  it("answers the redirects a read may meet", async () => {
    await withStore({ foreign: {} }, async (store) => {
      for (const [path, status, location] of [
        ["/redirect/again/graphql", 307, "/graphql"],
        ["/redirect/write/graphql", 307, "/api/save"],
        ["/redirect/page/graphql", 303, "/redirect/target"],
      ] as const) {
        const answer = await ask(store, path, SHOP, "POST");
        expect([answer.status, answer.headers["location"]], path).toEqual([status, location]);
      }
    });
  });

  it("serves none of it without the foreign hosts", async () => {
    await withStore({}, async (store) => {
      for (const path of ["/category/post", "/search/post", "/refusals/post", "/reads/post"]) {
        expect((await ask(store, path, SHOP)).body, path).not.toContain("<script>\nconst render");
      }
      expect((await ask(store, "/multi_search", SHOP, "POST")).status).toBe(404);
    });
  });
});
