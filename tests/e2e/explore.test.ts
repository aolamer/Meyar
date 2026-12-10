import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type RunningDemoStore, startDemoStore } from "../../fixtures/demo-store/src/server.js";
import type { Exploration } from "../../packages/checks/src/report/explore-file.js";
import { spellingVariant } from "../../packages/checks/src/run/forms.js";
import {
  checkProposedMap,
  type ExploreRun,
  explore,
  hashOf,
  newWorkspace,
  readExploration,
  readJson,
  readProposedMap,
  removeWorkspaces,
  STORY_ELEMENTS,
  STORY_SLOTS,
  type Workspace,
  withoutTimes,
} from "./explore-helpers.js";

const TIMEOUT = 120_000;

afterAll(() => {
  removeWorkspaces();
});

/** The status an exploration gave an element, or undefined when it holds no entry for the element. */
function statusOf(exploration: Exploration, element: string): string | undefined {
  return exploration.elements.find((entry) => entry.element === element)?.status;
}

/** The six story slots are proposed, and the search term has a second spelling. */
function expectStorySlots(exploration: Exploration): void {
  expect(Object.keys(exploration.slots)).toEqual(expect.arrayContaining([...STORY_SLOTS]));
  expect(spellingVariant(exploration.slots.search_term ?? "")).not.toBeNull();
}

describe("meyar explore on the clean demo store, with no map", () => {
  let store: RunningDemoStore;
  let ws: Workspace;
  let scenariosHash: string;
  let run: ExploreRun;

  beforeAll(async () => {
    store = await startDemoStore();
    ws = newWorkspace();
    scenariosHash = hashOf(ws.scenarios);
    run = await explore(store.address, ws);
  }, TIMEOUT);
  afterAll(async () => {
    await store.close();
  });

  it("exits 0 and writes the proposed map, the proposed journeys and the report", () => {
    expect(run.code, run.err).toBe(0);
    expect(fs.existsSync(ws.mapProposed)).toBe(true);
    expect(fs.existsSync(ws.proposal)).toBe(true);
    expect(fs.existsSync(path.join(run.folder, "explore.json"))).toBe(true);
    expect(fs.existsSync(path.join(run.folder, "explore.html"))).toBe(true);
  });

  it("writes a proposed map that validates, with no absent entry", () => {
    const map = readProposedMap(ws);
    expect(Object.values(map.elements).some((element) => "state" in element)).toBe(false);
  });

  it("leaves meyar.map.json absent and meyar.scenarios.yaml unchanged", () => {
    expect(fs.existsSync(ws.map)).toBe(false);
    expect(hashOf(ws.scenarios)).toBe(scenariosHash);
  });

  it("writes an explore.json that validates", () => {
    expect(() => readExploration(run.folder)).not.toThrow();
  });

  it("proposes the six slots, and the search term has a second spelling", () => {
    expectStorySlots(readExploration(run.folder));
    expect(Object.keys(readProposedMap(ws).slots ?? {})).toEqual(
      expect.arrayContaining([...STORY_SLOTS]),
    );
  });

  it("proposes the layout, search, sort and add-to-cart elements, and their finds resolve", {
    timeout: TIMEOUT,
  }, async () => {
    const exploration = readExploration(run.folder);
    for (const element of STORY_ELEMENTS) {
      expect(statusOf(exploration, element), element).toBe("proposed");
    }
    const checks = await checkProposedMap(store.address, ws);
    for (const element of STORY_ELEMENTS) {
      expect(checks.find((check) => check.element === element)?.status, element).toBe("ok");
    }
  });

  it("does not reach the checkout, so its elements are not_reached", () => {
    const checkout = readExploration(run.folder).elements.filter((entry) =>
      entry.element.startsWith("checkout."),
    );
    expect(checkout.length).toBeGreaterThan(0);
    expect(checkout.map((entry) => [entry.element, entry.status])).toEqual(
      checkout.map((entry) => [entry.element, "not_reached"]),
    );
  });

  it("gives the same explore.json for the same store, apart from times", {
    timeout: TIMEOUT,
  }, async () => {
    const second = newWorkspace();
    const again = await explore(store.address, second);
    expect(again.code, again.err).toBe(0);
    expect(withoutTimes(readJson(path.join(again.folder, "explore.json")))).toEqual(
      withoutTimes(readJson(path.join(run.folder, "explore.json"))),
    );
  });
});

describe("meyar explore on the redesign variant, with no map", () => {
  let store: RunningDemoStore;
  let run: ExploreRun;

  beforeAll(async () => {
    store = await startDemoStore({ variants: ["redesign"] });
    run = await explore(store.address, newWorkspace());
  }, TIMEOUT);
  afterAll(async () => {
    await store.close();
  });

  it("finds the same six slots", () => {
    expect(run.code, run.err).toBe(0);
    expectStorySlots(readExploration(run.folder));
  });
});

describe("meyar explore on the look-alike variant, with no map", () => {
  let store: RunningDemoStore;
  let run: ExploreRun;

  beforeAll(async () => {
    store = await startDemoStore({ variants: ["look-alike"] });
    run = await explore(store.address, newWorkspace());
  }, TIMEOUT);
  afterAll(async () => {
    await store.close();
  });

  // The wishlist button matches none of add to cart's words, so it is never a candidate (research 8). What the
  // variant proves is that the button beside it is not chosen: the real one is.
  it("chooses the real add-to-cart button, never the wishlist button beside it", () => {
    expect(run.code, run.err).toBe(0);
    const add = readExploration(run.folder).elements.find(
      (entry) => entry.element === "product.add_to_cart",
    );
    expect(add?.status).toBe("proposed");
    expect(add?.chosen?.text).toContain("أضف إلى السلة");
    const kept = [add?.chosen, ...(add?.others ?? [])].filter(
      (candidate) =>
        candidate !== null && candidate !== undefined && candidate.verdict !== "rejected",
    );
    expect(kept.some((candidate) => candidate?.text.includes("المفضلة"))).toBe(false);
  });
});
