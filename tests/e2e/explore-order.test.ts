import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type RunningDemoStore, startDemoStore } from "../../fixtures/demo-store/src/server.js";
import {
  type ExploreRun,
  explore,
  newWorkspace,
  readExploration,
  removeWorkspaces,
} from "./explore-helpers.js";

const TIMEOUT = 240_000;

afterAll(() => {
  removeWorkspaces();
});

describe("spec 010 T039: a store with forty categories first still yields a product, a category and a search page", () => {
  let store: RunningDemoStore;
  let first: ExploreRun;
  let second: ExploreRun;

  beforeAll(async () => {
    store = await startDemoStore({ variants: ["category-heavy"] });
    // The default page budget: no --pages or --max-pages is given. Two runs on one store, in one workspace.
    const ws = newWorkspace();
    first = await explore(store.address, ws, [], "first");
    second = await explore(store.address, ws, [], "second");
  }, TIMEOUT);
  afterAll(async () => {
    await store.close();
  });

  it("opens a product page, a category page and a search page", () => {
    expect(first.code, first.err).toBe(0);
    const kinds = new Set(readExploration(first.folder).pages.map((page) => page.kind));
    expect(kinds).toContain("product");
    expect(kinds).toContain("category");
    expect(kinds).toContain("search");
  });

  it("opens the same pages in the same order on a second run of an unchanged store", () => {
    expect(second.code, second.err).toBe(0);
    const addresses = (folder: string) => readExploration(folder).pages.map((page) => page.address);
    expect(addresses(second.folder)).toEqual(addresses(first.folder));
  });

  it("names no kind as not reached that one of its pages was", () => {
    const exploration = readExploration(first.folder);
    const opened = new Set(exploration.pages.map((page) => page.kind));
    for (const kind of exploration.kinds_not_reached ?? []) {
      expect(opened.has(kind), kind).toBe(false);
    }
  });
});
