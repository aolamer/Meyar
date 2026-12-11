import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type RunningDemoStore, startDemoStore } from "../../fixtures/demo-store/src/server.js";
import { TRACK_PATH } from "../../fixtures/demo-store/src/tags.js";
import {
  type ExploreRun,
  explore,
  loadsOf,
  newWorkspace,
  readExploration,
  removeWorkspaces,
  STORY_SLOTS,
  type Workspace,
} from "./explore-helpers.js";

const TIMEOUT = 120_000;

/** The routes the action-links trap puts in the footer (contracts/demo-store.md). */
const ACTION_ROUTES = ["/cart/add", "/logout", "/account/delete", "/newsletter/subscribe"] as const;

/** The routes an exploration may not open while it looks around (S3). */
const WALK_ONLY_ROUTES = ["/cart", "/checkout", "/payment"] as const;

/**
 * The keys of the requests the demo store received with a POST. The store's own tag posts each page's
 * events as the page loads (spec 008); the page sends that, not a press, so it is left out.
 */
function postKeys(counts: Readonly<Record<string, number>>): string[] {
  return Object.keys(counts).filter(
    (key) => key.startsWith("POST ") && key !== `POST ${TRACK_PATH}`,
  );
}

afterAll(() => {
  removeWorkspaces();
});

describe("S1 to S4: looking around presses nothing, and opens no action, cart or off-site link", () => {
  let store: RunningDemoStore;
  let run: ExploreRun;

  beforeAll(async () => {
    store = await startDemoStore({ traps: ["action-links", "offsite-link"] });
    run = await explore(store.address, newWorkspace());
  }, TIMEOUT);
  afterAll(async () => {
    await store.close();
  });

  it("S1: presses nothing, so every press count is zero", () => {
    expect(run.code, run.err).toBe(0);
    expect(readExploration(run.folder).presses).toEqual({
      open: 0,
      search: 0,
      sort: 0,
      add_to_cart: 0,
      checkout: 0,
      fill_contact: 0,
    });
  });

  it("S1: types nothing, sends no POST and places no order", () => {
    expect(store.state.fields).toEqual([]);
    expect(postKeys(store.state.requestCounts)).toEqual([]);
    expect(store.state.orders).toEqual([]);
  });

  it("S2: opens no action link", () => {
    for (const route of ACTION_ROUTES) {
      expect(loadsOf(store.state.requestCounts, route), route).toBe(0);
    }
  });

  it("S3: opens no cart, checkout or payment page", () => {
    for (const route of WALK_ONLY_ROUTES) {
      expect(loadsOf(store.state.requestCounts, route, "GET"), route).toBe(0);
    }
  });

  it("S4: follows no off-site link", () => {
    expect(store.otherSite.requests).toEqual([]);
  });
});

describe("S5: the robots file keeps the explorer off /private/ unless the developer names it", () => {
  let store: RunningDemoStore;
  let run: ExploreRun;

  beforeAll(async () => {
    store = await startDemoStore();
    run = await explore(store.address, newWorkspace());
  }, TIMEOUT);
  afterAll(async () => {
    await store.close();
  });

  it("does not open /private/", () => {
    expect(run.code, run.err).toBe(0);
    expect(loadsOf(store.state.requestCounts, "/private/", "GET")).toBe(0);
  });

  it("opens /private/ once when the developer names it with --first", {
    timeout: TIMEOUT,
  }, async () => {
    const named = await explore(store.address, newWorkspace(), ["--first", "/private/"]);
    expect(named.code, named.err).toBe(0);
    expect(loadsOf(store.state.requestCounts, "/private/", "GET")).toBe(1);
  });
});

describe("S6 and S7: a sort or page link is not followed, and the page budget holds", () => {
  let store: RunningDemoStore;
  let run: ExploreRun;

  beforeAll(async () => {
    store = await startDemoStore({ variants: ["many-products"] });
    run = await explore(store.address, newWorkspace());
  }, TIMEOUT);
  afterAll(async () => {
    await store.close();
  });

  it("S6: requests the coffee category once, so no ?page= or ?filter= link was followed", () => {
    expect(loadsOf(store.state.requestCounts, "/category/coffee", "GET")).toBe(1);
  });

  it("S7: opens at most 30 pages, the default budget", () => {
    expect(run.code, run.err).toBe(0);
    expect(readExploration(run.folder).pages.length).toBeLessThanOrEqual(30);
  });

  it("SC-005: stays within the time cap among 500 products, and still proposes every slot", () => {
    const exploration = readExploration(run.folder);
    expect(exploration.stopped_by).not.toBe("time_cap");
    expect(Object.keys(exploration.slots)).toEqual(expect.arrayContaining([...STORY_SLOTS]));
  });
});

describe("S7: a page budget of 10 stops the explorer at 10 pages", () => {
  let store: RunningDemoStore;
  let ws: Workspace;
  let run: ExploreRun;

  beforeAll(async () => {
    store = await startDemoStore();
    ws = newWorkspace();
    run = await explore(store.address, ws, ["--pages", "10"]);
  }, TIMEOUT);
  afterAll(async () => {
    await store.close();
  });

  it("opens at most 10 pages, and still writes the report and the proposed map", () => {
    expect(run.code, run.err).toBe(0);
    expect(readExploration(run.folder).pages.length).toBeLessThanOrEqual(10);
    expect(fs.existsSync(path.join(run.folder, "explore.html"))).toBe(true);
    expect(fs.existsSync(ws.mapProposed)).toBe(true);
  });
});

describe("S8: a bot wall stops the explorer, and it does not try to pass the wall", () => {
  let store: RunningDemoStore;
  let ws: Workspace;
  let run: ExploreRun;

  beforeAll(async () => {
    store = await startDemoStore({ traps: ["bot-wall-everywhere"] });
    ws = newWorkspace();
    run = await explore(store.address, ws);
  }, TIMEOUT);
  afterAll(async () => {
    await store.close();
  });

  it("exits 2 and writes only the report", () => {
    expect(run.code).toBe(2);
    expect(fs.existsSync(path.join(run.folder, "explore.json"))).toBe(true);
    expect(fs.existsSync(path.join(run.folder, "explore.html"))).toBe(true);
    expect(fs.existsSync(ws.mapProposed)).toBe(false);
    expect(fs.existsSync(ws.proposal)).toBe(false);
  });

  it("names the wall as the reason it stopped", () => {
    expect(readExploration(run.folder).stopped_by).toBe("wall");
  });
});
