import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { main } from "../src/cli/main.js";
import { MapFileSchema } from "../src/map/schema.js";
import { parseExplorationFile } from "../src/report/explore-file.js";
import { startEnglishStore } from "./fixtures/explore-en/serve.js";
import type { Site } from "./test-servers.js";

const FIXTURES = path.resolve(import.meta.dirname, "fixtures");
const PACK = path.join(FIXTURES, "packs", "en-explore");
const EXPECTED = path.join(FIXTURES, "explore-en", "expected-map.json");
const TIMEOUT = 120_000;

/** The sorted list is reached by pressing the sort control, which only a second pass does (story 3). */
const SECOND_PASS_ONLY = new Set(["catalogue.prices"]);

/** An English profile with no Arabic in it: the explorer must take its words from the pack alone (SC-009). */
const CONFIG = `version: 1
mode: builder
countries: [GB]
project:
  business_type: store
  customer_type: b2c
languages: [en]
stage: pre_launch
scope: all
`;

describe("meyar explore on the English test store, with the en-explore pack (SC-009)", () => {
  let store: Site;
  let dir: string;
  let code: number;
  let err = "";

  beforeAll(async () => {
    store = await startEnglishStore();
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-explore-en-"));
    fs.writeFileSync(path.join(dir, "meyar.config.yaml"), CONFIG);
    code = await main(
      [
        "explore",
        store.origin,
        "--pack",
        PACK,
        "--config",
        path.join(dir, "meyar.config.yaml"),
        "--map",
        path.join(dir, "meyar.map.json"),
        "--scenarios",
        path.join(dir, "meyar.scenarios.yaml"),
        "--out",
        path.join(dir, "meyar-explore"),
        "--proposal-out",
        path.join(dir, "meyar.scenarios.proposed.yaml"),
        "--no-sandbox",
      ],
      {
        out: () => {},
        err: (text) => {
          err += text;
        },
      },
      { explorePauseMs: 0 },
    );
  }, TIMEOUT);
  afterAll(async () => {
    await store.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("proposes the elements of the hand-built map, each on its page with the same find", () => {
    expect(code, err).toBe(0);
    const expected = MapFileSchema.parse(JSON.parse(fs.readFileSync(EXPECTED, "utf8")));
    const proposed = MapFileSchema.parse(
      JSON.parse(fs.readFileSync(path.join(dir, "meyar.map.proposed.json"), "utf8")),
    );
    const wanted = Object.fromEntries(
      Object.entries(expected.elements).filter(([id]) => !SECOND_PASS_ONLY.has(id)),
    );
    expect(proposed.elements).toEqual(wanted);
  });

  it("proposes the hand-built map's slots, with the same values", () => {
    const expected = MapFileSchema.parse(JSON.parse(fs.readFileSync(EXPECTED, "utf8")));
    const exploration = parseExplorationFile(
      fs.readFileSync(path.join(dir, "meyar-explore", "explore.json"), "utf8"),
    );
    expect(exploration.slots).toMatchObject(expected.slots ?? {});
  });

  it("leaves the sorted list's prices to a second pass", () => {
    const exploration = parseExplorationFile(
      fs.readFileSync(path.join(dir, "meyar-explore", "explore.json"), "utf8"),
    );
    const prices = exploration.elements.find((entry) => entry.element === "catalogue.prices");
    expect(prices?.status).toBe("not_reached");
  });
});
