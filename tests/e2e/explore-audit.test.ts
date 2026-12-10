import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type RunningDemoStore, startDemoStore } from "../../fixtures/demo-store/src/server.js";
import type {
  ElementResult,
  Exploration,
  JourneyWalk,
} from "../../packages/checks/src/report/explore-file.js";
import { type Site, send, startSite } from "../../packages/checks/tests/test-servers.js";
import {
  acceptAll,
  approveJourneys,
  type ExploreRun,
  explore,
  loadsOf,
  newWorkspace,
  readExploration,
  removeWorkspaces,
  type Workspace,
} from "./explore-helpers.js";

const TIMEOUT = 120_000;
/** A beforeAll that explores twice needs more time than one exploration. */
const TWICE = 240_000;

/** The date the audit config's permission is confirmed on: a test config, for one store. */
const PERMISSION_DATE = "2026-12-06";

/**
 * The elements of the pack's cart page and checkout pages (explore.yaml), none of them a link: a cart-only
 * exploration leaves each one out as not looked for, because the cart is not allowed.
 */
const CART_AND_CHECKOUT_ELEMENTS = [
  "cart.checkout",
  "checkout.vat",
  "checkout.total",
  "checkout.items",
  "checkout.shipping",
  "checkout.fees",
  "checkout.discount",
  "payments.mada",
  "checkout.mobile",
  "checkout.building_number",
  "checkout.street",
  "checkout.district",
  "checkout.city",
  "checkout.postal_code",
  "checkout.additional_number",
] as const;

afterAll(() => {
  removeWorkspaces();
});

/**
 * Rewrites the workspace's config as an audit config for the store at `address`: stage live, and the permission
 * a developer confirms with `meyar init` (config/load.ts needs it, since the target is not local).
 */
function writeAuditConfig(ws: Workspace, address: string): void {
  const base = fs
    .readFileSync(ws.config, "utf8")
    .replace(/^mode: .*$/mu, "mode: audit")
    .replace(/^stage: .*$/mu, "stage: live");
  const separator = base.endsWith("\n") ? "" : "\n";
  const block = `target:\n  url: "${address}"\npermission:\n  confirmed: "${PERMISSION_DATE}"\n`;
  fs.writeFileSync(ws.config, `${base}${separator}${block}`);
}

/** The result of one element in an exploration, or undefined when the pack has no such element. */
function resultOf(exploration: Exploration, element: string): ElementResult | undefined {
  return exploration.elements.find((entry) => entry.element === element);
}

/** The walk of one journey in an exploration, or undefined when the journey was not walked at all. */
function walkOf(exploration: Exploration, journey: string): JourneyWalk | undefined {
  return exploration.walks.find((walk) => walk.journey === journey);
}

describe("story 6, scenario 1: an audit on a live store with no cart preference adds nothing to the cart", () => {
  let store: RunningDemoStore;
  let first: ExploreRun;
  let second: ExploreRun;

  beforeAll(async () => {
    store = await startDemoStore();
    const ws = newWorkspace();
    writeAuditConfig(ws, store.address);
    first = await explore(store.address, ws);
    if (first.code !== 0) {
      throw new Error(`the first exploration exited ${first.code}: ${first.err}`);
    }
    await acceptAll(ws);
    await approveJourneys(ws, ["sort-by-price", "product-to-checkout"]);
    second = await explore(store.address, ws, [], "meyar-explore-2");
  }, TWICE);
  afterAll(async () => {
    await store.close();
  });

  it("explores the store, and the cart preference is no by default", () => {
    expect(second.code, second.err).toBe(0);
    expect(readExploration(second.folder).preferences.cart).toEqual({
      value: "no",
      source: "default",
    });
  });

  it("does not walk the journey that adds to the cart, and says why", () => {
    const walk = walkOf(readExploration(second.folder), "product-to-checkout");
    expect(walk?.walked).toBe(false);
    expect(walk?.why_not).toBe("cart_not_allowed");
  });

  it("walks the approved journey that adds nothing to the cart", () => {
    expect(walkOf(readExploration(second.folder), "sort-by-price")?.walked).toBe(true);
  });

  it("presses no add to cart, and sends no POST to the cart", () => {
    expect(readExploration(second.folder).presses.add_to_cart).toBe(0);
    expect(loadsOf(store.state.requestCounts, "/cart", "POST")).toBe(0);
  });

  it("leaves the cart and checkout elements out as not looked for, because the cart is not allowed", () => {
    const exploration = readExploration(second.folder);
    for (const element of CART_AND_CHECKOUT_ELEMENTS) {
      expect(resultOf(exploration, element), element).toMatchObject({
        status: "not_looked_for",
        why: "cart_not_allowed",
      });
    }
  });

  it("the summary says the cart was not allowed", () => {
    expect(second.out).toContain("cart not allowed");
  });
});

describe("story 6: an address other than target.url is refused with exit 2", () => {
  let store: RunningDemoStore;
  let other: RunningDemoStore;
  let run: ExploreRun;

  beforeAll(async () => {
    store = await startDemoStore();
    other = await startDemoStore();
    const ws = newWorkspace();
    writeAuditConfig(ws, store.address);
    run = await explore(other.address, ws);
  }, TIMEOUT);
  afterAll(async () => {
    await Promise.all([store.close(), other.close()]);
  });

  it("exits 2 and names target.url in its error output", () => {
    expect(run.code).toBe(2);
    expect(run.err).toContain("target.url");
  });

  it("writes no explore.json", () => {
    expect(fs.existsSync(path.join(run.folder, "explore.json"))).toBe(false);
  });

  it("opens no page of the other store", () => {
    expect(Object.keys(other.state.requestCounts)).toEqual([]);
  });
});

describe("story 6, scenario 2: a bot challenge on the first page stops the audit and proposes nothing", () => {
  let store: RunningDemoStore;
  let ws: Workspace;
  let run: ExploreRun;

  beforeAll(async () => {
    store = await startDemoStore({ traps: ["bot-wall-everywhere"] });
    ws = newWorkspace();
    writeAuditConfig(ws, store.address);
    run = await explore(store.address, ws);
  }, TIMEOUT);
  afterAll(async () => {
    await store.close();
  });

  it("exits 2 and writes the report", () => {
    expect(run.code, run.err).toBe(2);
    expect(fs.existsSync(path.join(run.folder, "explore.json"))).toBe(true);
    expect(fs.existsSync(path.join(run.folder, "explore.html"))).toBe(true);
  });

  it("names the wall: it stopped there, and the first page shows a bot wall", () => {
    const exploration = readExploration(run.folder);
    expect(exploration.stopped_by).toBe("wall");
    expect(exploration.pages[0]?.wall).toBe("bot");
    expect(run.out).toContain("Stopped at a bot wall");
  });

  it("proposes nothing: no proposed map, no proposed journeys", () => {
    expect(fs.existsSync(ws.mapProposed)).toBe(false);
    expect(fs.existsSync(ws.proposal)).toBe(false);
    expect(run.out).toContain("Nothing proposed");
  });
});

describe("story 6: a robots file that answers 503 closes every link to the explorer", () => {
  /** A page in Arabic, right to left, with two links to other pages of the same site. */
  const PAGE = [
    '<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8">',
    "<title>متجر</title></head><body><h1>متجر</h1>",
    '<a href="/shirts">Shirts</a> <a href="/trousers">Trousers</a>',
    "</body></html>",
  ].join("");
  let site: Site;
  let run: ExploreRun;

  beforeAll(async () => {
    site = await startSite((req, res) => {
      if (req.url === "/robots.txt") {
        send(res, 503, { "content-type": "text/plain; charset=utf-8" }, "Service unavailable\n");
        return;
      }
      if (req.url === "/") {
        send(res, 200, { "content-type": "text/html; charset=utf-8" }, PAGE);
        return;
      }
      send(res, 404, { "content-type": "text/plain; charset=utf-8" }, "Not found\n");
    });
    run = await explore(site.origin, newWorkspace());
  }, TIMEOUT);
  afterAll(async () => {
    await site.close();
  });

  it("opens only the first page", () => {
    expect(run.code, run.err).toBe(0);
    expect(readExploration(run.folder).pages.length).toBe(1);
  });

  it("follows no link: neither linked page is requested", () => {
    const linked = site.hits.filter((hit) => hit.path === "/shirts" || hit.path === "/trousers");
    expect(linked).toEqual([]);
  });

  it("counts the links as skipped for robots", () => {
    expect(readExploration(run.folder).skipped.counts.robots ?? 0).toBeGreaterThanOrEqual(1);
  });
});
