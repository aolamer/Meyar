import fs from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startDemoStore } from "../../fixtures/demo-store/src/server.js";
import { loadMap } from "../../packages/checks/src/map/load.js";
import { loadPack } from "../../packages/checks/src/pack/load.js";
import { runChecks } from "../../packages/checks/src/run/run.js";
import { DEMO_MAP_FILE, demoMapWithAbsent, PACK_DIR, resultOf } from "./helpers.js";

/** The static layer on the demo store: no scenario is run and no browser is opened. */
describe("the static layer reads the demo store without a browser", () => {
  let clean: Awaited<ReturnType<typeof startDemoStore>>;
  let planted: Awaited<ReturnType<typeof startDemoStore>>;
  beforeAll(async () => {
    clean = await startDemoStore();
    planted = await startDemoStore({ bugs: ["no-returns-policy"] });
  });
  afterAll(async () => {
    await clean.close();
    await planted.close();
  });

  const run = (address: string, mapFile: string) =>
    runChecks({
      storeUrl: address,
      pack: loadPack(PACK_DIR),
      map: loadMap(mapFile),
      scenarios: [],
      profile: { countries: ["SA"] },
      version: "test",
    });

  it("passes the clean store and fails the planted bug once the absence is confirmed", async () => {
    const pass = await run(clean.address, DEMO_MAP_FILE);
    expect(resultOf(pass, "trust.returns")).toMatchObject({
      status: "pass",
      measured: { value: 1 },
    });
    // Nothing was walked: no step, and no cart or order on the store.
    expect(pass.steps).toEqual([]);
    expect(clean.state.orders).toEqual([]);
    expect(clean.state.requestCounts["POST /cart"]).toBeUndefined();

    const confirmed = demoMapWithAbsent(["trust.returns"]);
    const fail = await run(planted.address, confirmed);
    expect(resultOf(fail, "trust.returns")).toMatchObject({
      status: "fail",
      measured: { value: 0 },
    });
    // Without the confirmation the planted store is "could not test": the words may differ.
    const unconfirmed = await run(planted.address, DEMO_MAP_FILE);
    expect(resultOf(unconfirmed, "trust.returns")).toMatchObject({
      status: "could_not_test",
      reason: "not_found_unconfirmed",
    });
  });

  it("only asks for the address it was given and the pages it redirects to inside the store", async () => {
    const before = clean.otherSite.requests.length;
    await run(clean.address, DEMO_MAP_FILE);
    expect(clean.otherSite.requests.length).toBe(before);
    expect(fs.existsSync(DEMO_MAP_FILE)).toBe(true);
  });
});
