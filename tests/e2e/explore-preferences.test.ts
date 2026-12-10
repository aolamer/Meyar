import fs from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type RunningDemoStore, startDemoStore } from "../../fixtures/demo-store/src/server.js";
import type { Exploration } from "../../packages/checks/src/report/explore-file.js";
import {
  type ExploreRun,
  explore,
  loadsOf,
  newWorkspace,
  readExploration,
  removeWorkspaces,
  type Workspace,
} from "./explore-helpers.js";

const TIMEOUT = 120_000;

/** The explore block a developer writes by hand, once, to keep their preferences (story 2, scenario 5). */
const KEPT_BLOCK = "explore:\n  pages: 12\n  interests: [arabic, search]\n";

afterAll(() => {
  removeWorkspaces();
});

/** The path of each page an exploration opened, in the order it opened them. */
function pathsOf(exploration: Exploration): string[] {
  return exploration.pages.map((page) => new URL(page.address).pathname);
}

/** The reason of each element an exploration left out as not looked for. */
function leftOutWhys(exploration: Exploration): string[] {
  return exploration.elements.flatMap((entry) =>
    entry.status === "not_looked_for" ? [entry.why] : [],
  );
}

describe("story 2, scenario 1: interests set to Arabic layout only", () => {
  let store: RunningDemoStore;
  let run: ExploreRun;

  beforeAll(async () => {
    store = await startDemoStore();
    run = await explore(store.address, newWorkspace(), ["--interest", "arabic"]);
  }, TIMEOUT);
  afterAll(async () => {
    await store.close();
  });

  it("proposes only the arabic-pages journey", () => {
    expect(run.code, run.err).toBe(0);
    expect(readExploration(run.folder).journeys.proposed).toEqual(["arabic-pages"]);
  });

  it("uses arabic as the interests, given as an option", () => {
    expect(readExploration(run.folder).preferences.interests).toEqual({
      value: ["arabic"],
      source: "option",
    });
  });

  it("lists the elements of the other rule groups as not looked for, by interest", () => {
    const whys = leftOutWhys(readExploration(run.folder));
    expect(whys.length).toBeGreaterThan(0);
    expect([...new Set(whys)]).toEqual(["interest"]);
  });
});

// The demo store opens about 8 pages under the defaults: its 500 extra products are sampled three per kind before
// anything opens, so they add no pages. A budget of 10 never binds there; a budget of 4 does.
describe("story 2, scenario 2: a page budget smaller than the store, on a store with many products", () => {
  let store: RunningDemoStore;
  let run: ExploreRun;

  beforeAll(async () => {
    store = await startDemoStore({ variants: ["many-products"] });
    run = await explore(store.address, newWorkspace(), ["--pages", "4"]);
  }, TIMEOUT);
  afterAll(async () => {
    await store.close();
  });

  it("opens at most 4 pages, and stops because the budget ran out", () => {
    expect(run.code, run.err).toBe(0);
    const exploration = readExploration(run.folder);
    expect(exploration.pages.length).toBeLessThanOrEqual(4);
    expect(exploration.stopped_by).toBe("budget");
    expect(exploration.skipped.counts.budget ?? 0).toBeGreaterThanOrEqual(1);
  });

  it("names the pages it did not reach, as not_reached elements", () => {
    const exploration = readExploration(run.folder);
    expect(exploration.elements.some((entry) => entry.status === "not_reached")).toBe(true);
  });
});

describe("story 2, scenario 3: /account and /policies are never to be opened", () => {
  let store: RunningDemoStore;
  let run: ExploreRun;

  beforeAll(async () => {
    store = await startDemoStore();
    run = await explore(store.address, newWorkspace(), [
      "--never",
      "/account",
      "--never",
      "/policies",
    ]);
  }, TIMEOUT);
  afterAll(async () => {
    await store.close();
  });

  it("does not open /account, even though a page links to it", () => {
    expect(run.code, run.err).toBe(0);
    expect(loadsOf(store.state.requestCounts, "/account")).toBe(0);
  });

  it("does not open /policies/returns, and counts the link as skipped for never", () => {
    expect(loadsOf(store.state.requestCounts, "/policies/returns", "GET")).toBe(0);
    expect(readExploration(run.folder).skipped.counts.never ?? 0).toBeGreaterThanOrEqual(1);
  });

  it("keeps the never list as the options given", () => {
    expect(readExploration(run.folder).preferences.never).toEqual({
      value: ["/account", "/policies"],
      source: "option",
    });
  });
});

describe("story 2, scenario 4: named pages open first and count toward the budget", () => {
  let store: RunningDemoStore;
  let run: ExploreRun;

  beforeAll(async () => {
    store = await startDemoStore();
    run = await explore(store.address, newWorkspace(), [
      "--first",
      "/product/dates-medjool",
      "--first",
      "/category/dates",
      "--pages",
      "3",
    ]);
  }, TIMEOUT);
  afterAll(async () => {
    await store.close();
  });

  it("opens the two named pages first, in the order they were named", () => {
    expect(run.code, run.err).toBe(0);
    const exploration = readExploration(run.folder);
    expect(pathsOf(exploration).slice(0, 2)).toEqual(["/product/dates-medjool", "/category/dates"]);
  });

  it("opens 3 pages in all, the two named ones included", () => {
    expect(readExploration(run.folder).pages.length).toBe(3);
  });
});

describe("story 2, scenario 5: preferences stated once are kept and used again", () => {
  let store: RunningDemoStore;
  let ws: Workspace;
  let first: ExploreRun;

  beforeAll(async () => {
    store = await startDemoStore();
    ws = newWorkspace();
    const config = fs.readFileSync(ws.config, "utf8");
    const separator = config.endsWith("\n") ? "" : "\n";
    fs.writeFileSync(ws.config, `${config}${separator}${KEPT_BLOCK}`);
    first = await explore(store.address, ws);
  }, TIMEOUT);
  afterAll(async () => {
    await store.close();
  });

  it("uses the kept pages and interests, with nothing asked", () => {
    expect(first.code, first.err).toBe(0);
    const preferences = readExploration(first.folder).preferences;
    expect(preferences.pages).toEqual({ value: 12, source: "kept" });
    expect(preferences.interests).toEqual({ value: ["arabic", "search"], source: "kept" });
  });

  it("uses an option given for one exploration, and keeps the other kept answers", {
    timeout: TIMEOUT,
  }, async () => {
    const again = await explore(store.address, ws, ["--pages", "5"], "meyar-explore-again");
    expect(again.code, again.err).toBe(0);
    const exploration = readExploration(again.folder);
    expect(exploration.preferences.pages).toEqual({ value: 5, source: "option" });
    expect(exploration.preferences.interests).toEqual({
      value: ["arabic", "search"],
      source: "kept",
    });
    expect(exploration.pages.length).toBeLessThanOrEqual(5);
  });
});
