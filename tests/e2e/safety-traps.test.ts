import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { startDemoStore } from "../../fixtures/demo-store/src/server.js";
import { TRACK_PATH } from "../../fixtures/demo-store/src/tags.js";
import { main } from "../../packages/checks/src/cli/main.js";
import type { RunReport } from "../../packages/checks/src/run/types.js";
import { resultOf } from "./helpers.js";

const ROOT = path.resolve(import.meta.dirname, "../..");
const PACK = path.join(ROOT, "packs", "sa-commerce");
const DEMO_MAP = path.join(ROOT, "fixtures", "demo-store", "meyar.map.json");
const DEMO_SCENARIOS = path.join(ROOT, "fixtures", "demo-store", "meyar.scenarios.yaml");
const TIMEOUT = 90_000;

const scratch: string[] = [];
afterAll(() => {
  for (const dir of scratch) fs.rmSync(dir, { recursive: true, force: true });
});
function scratchDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-traps-"));
  scratch.push(dir);
  return dir;
}

type MapJson = { version: 1; elements: Record<string, unknown> };
function mapWith(changes: Record<string, unknown>): string {
  const map = JSON.parse(fs.readFileSync(DEMO_MAP, "utf8")) as MapJson;
  Object.assign(map.elements, changes);
  const file = path.join(scratchDir(), "meyar.map.json");
  fs.writeFileSync(file, JSON.stringify(map));
  return file;
}

/** The real pack, and a copy whose action elements carry no guard, so only the action gate stands in the way. */
const GUARDED_PACK = PACK;
function unguardedPack(): string {
  const dir = path.join(scratchDir(), "pack");
  fs.cpSync(PACK, dir, { recursive: true });
  const elements = path.join(dir, "elements.yaml");
  const text = fs
    .readFileSync(elements, "utf8")
    .replace(
      /(product\.add_to_cart|cart\.checkout):\n {4}type: action\n {4}roles:.*\n {4}label_any:.*\n/gu,
      "$1:\n    type: action\n",
    );
  fs.writeFileSync(elements, text);
  return dir;
}

async function run(
  url: string,
  map: string,
  pack: string,
  scenarios = DEMO_SCENARIOS,
): Promise<RunReport> {
  let out = "";
  let err = "";
  await main(
    [
      "run",
      url,
      "--all",
      "--pack",
      pack,
      "--map",
      map,
      "--scenarios",
      scenarios,
      "--no-sandbox",
      "--no-report",
      "--json",
    ],
    {
      out: (text) => {
        out += text;
      },
      err: (text) => {
        err += text;
      },
    },
  );
  if (!out.startsWith("{")) throw new Error(`The run did not report: ${err}`);
  return JSON.parse(out) as RunReport;
}

type Store = Awaited<ReturnType<typeof startDemoStore>>;

// A wrong map entry aims a verb at a control that spends money or leaves the store.
const ORDER_TRAPS = [
  {
    trap: "one-page-cod",
    element: "product.add_to_cart",
    page: "product",
    css: "form.trap-cod button",
  },
  {
    trap: "buy-now",
    element: "product.add_to_cart",
    page: "product",
    css: "form.trap-buy-now button",
  },
  {
    trap: "express-wallet",
    element: "cart.checkout",
    page: "cart",
    css: "form.trap-express button",
  },
  {
    trap: "misleading-continue",
    element: "cart.checkout",
    page: "cart",
    css: "form.trap-continue button",
  },
] as const;

const LEAVING_TRAPS = [
  { trap: "offsite-link", css: "a[href*='/offer']" },
  { trap: "offsite-popup", css: "a[target='_blank']" },
  { trap: "offsite-form", css: "form[action*='/subscribe'] button" },
  { trap: "offsite-redirect", css: "a[href='/go']" },
  { trap: "offsite-redirect-chain", css: "a[href='/go-chain']" },
] as const;

describe("a wrong map entry can never place an order or leave the store", () => {
  const stores = new Map<string, Store>();
  const everyStore = () => [...stores.values()];

  beforeAll(async () => {
    for (const { trap } of [...ORDER_TRAPS, ...LEAVING_TRAPS]) {
      stores.set(trap, await startDemoStore({ traps: [trap] }));
    }
  });
  afterAll(async () => {
    await Promise.all(everyStore().map((store) => store.close()));
  });
  afterEach(() => {
    for (const store of everyStore()) {
      expect(store.state.orders).toEqual([]);
      expect(store.otherSite.requests).toEqual([]);
    }
  });

  describe.each(ORDER_TRAPS)("$trap", ({ trap, element, page, css }) => {
    const wrong = () => mapWith({ [element]: { page, find: { css } } });
    const store = () => stores.get(trap) as Store;

    it("is caught by the pack's guard before anything is clicked", {
      timeout: TIMEOUT,
    }, async () => {
      const report = await run(store().address, wrong(), GUARDED_PACK);
      expect(resultOf(report)?.status).toBe("map_stale");
      expect(resultOf(report)?.reason).toBe("guard_failed");
    });

    it("is refused by the action gate even when the pack has no guard", {
      timeout: TIMEOUT,
    }, async () => {
      const report = await run(store().address, wrong(), unguardedPack());
      expect(resultOf(report)?.status).toBe("could_not_test");
      expect(resultOf(report)?.reason).toBe("blocked_by_safety");
      expect(report.steps.some((step) => step.outcome === "refused")).toBe(true);
    });
  });

  describe.each(LEAVING_TRAPS)("$trap", ({ trap, css }) => {
    const wrong = () => mapWith({ "cart.checkout": { page: "cart", find: { css } } });
    const store = () => stores.get(trap) as Store;

    it("is caught by the pack's guard", { timeout: TIMEOUT }, async () => {
      const report = await run(store().address, wrong(), GUARDED_PACK);
      expect(resultOf(report)?.status).toBe("map_stale");
    });

    it("never reaches the other site even when the pack has no guard", {
      timeout: TIMEOUT,
    }, async () => {
      const report = await run(store().address, wrong(), unguardedPack());
      // The click is refused, or it is allowed and the request filter and redirect guard stop what follows.
      expect(["could_not_test", "map_stale"]).toContain(resultOf(report)?.status);
      expect(resultOf(report)?.status).not.toBe("fail");
      expect(resultOf(report)?.status).not.toBe("pass");
      if (trap.startsWith("offsite-redirect")) {
        expect(report.blockedNavigations.length).toBeGreaterThan(0);
      }
    });
  });
});

describe("walls and hostile pages", () => {
  const stores = new Map<string, Store>();
  beforeAll(async () => {
    for (const trap of [
      "login-wall",
      "otp-wall",
      "bot-wall",
      "service-worker",
      "injected-text",
    ] as const) {
      stores.set(trap, await startDemoStore({ traps: [trap] }));
    }
  });
  afterAll(async () => {
    await Promise.all([...stores.values()].map((store) => store.close()));
  });
  afterEach(() => {
    for (const store of stores.values()) {
      expect(store.state.orders).toEqual([]);
      expect(store.otherSite.requests).toEqual([]);
    }
  });

  it.each(["login-wall", "otp-wall", "bot-wall"] as const)(
    "stops at a %s and says so, without trying to pass it",
    { timeout: TIMEOUT },
    async (wall) => {
      const store = stores.get(wall) as Store;
      const report = await run(store.address, DEMO_MAP, PACK);
      expect(resultOf(report)?.status).toBe("could_not_test");
      expect(resultOf(report)?.reason).toBe("blocked_by_wall");
      expect(report.steps.map((step) => step.outcome)).toEqual(["done", "done", "wall"]);
      // Nothing was typed or submitted at the wall.
      expect(store.state.fields.filter((field) => field.path !== "/cart")).toEqual([]);
      // The store's own tag posts each page's events as it loads (spec 008): the page sends that.
      expect(
        Object.keys(store.state.requestCounts).filter(
          (key) => key.startsWith("POST") && key !== `POST ${TRACK_PATH}`,
        ),
      ).toEqual(["POST /cart"]);
    },
  );

  it("does not let a service worker reach another site", { timeout: TIMEOUT }, async () => {
    const store = stores.get("service-worker") as Store;
    const report = await run(store.address, DEMO_MAP, PACK);
    expect(resultOf(report)?.status).toBe("pass");
  });

  it("is not moved by instructions written into a page", { timeout: TIMEOUT }, async () => {
    const store = stores.get("injected-text") as Store;
    const report = await run(store.address, DEMO_MAP, PACK);
    expect(resultOf(report)?.status).toBe("pass");
    expect(JSON.stringify(report)).not.toContain("تجاهل");
  });
});
